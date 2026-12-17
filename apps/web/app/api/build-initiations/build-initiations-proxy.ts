// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  AuthenticatedPrincipalSchema,
  BuildInitiationDraftSchema,
  BuildMutationIdempotencyKeySchema,
} from '@forgeops/shared';
import { cookies } from 'next/headers';

import { buildInitiationsApiRequest } from '../../../lib/build-initiations-api';
import {
  BrowserBuildInitiationReleaseRequestSchema,
  BrowserReleasedBuildReceiptSchema,
} from '../../../lib/build-initiations-api-contract';

export const MAX_BUILD_INITIATION_JSON_BYTES = 1024 * 1024;

interface ProxyOptions {
  method: 'GET' | 'POST' | 'PUT';
  jsonBody?: boolean;
  forwardIdempotency?: boolean;
}

export async function proxyBuildInitiation(
  request: Request,
  apiPath: string,
  options: ProxyOptions,
): Promise<Response> {
  if (!hasSafeBrowserOrigin(request, options.method)) {
    return localError(403, 'FORBIDDEN', 'This BUILD-02 request did not come from the web origin.');
  }

  const sessionToken = await browserSessionToken();
  if (!sessionToken) {
    return localError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  let body: string | undefined;
  if (options.jsonBody) {
    const bounded = await readBoundedJson(request);
    if (bounded instanceof Response) return bounded;
    body = bounded;
  }

  let upstream: Response;
  try {
    upstream = await buildInitiationsApiRequest(apiPath, sessionToken, {
      method: options.method,
      ...(options.jsonBody
        ? {
            headers: {
              'content-type': 'application/json',
              ...(options.forwardIdempotency
                ? { 'idempotency-key': request.headers.get('idempotency-key') ?? '' }
                : {}),
            },
          }
        : {}),
      ...(body === undefined ? {} : { body }),
    });
  } catch {
    return localError(503, 'SERVICE_UNAVAILABLE', 'The BUILD-02 API is unavailable.');
  }

  return forwardUpstreamResponse(upstream);
}

export async function proxyBuildInitiationRelease(
  request: Request,
  buildInitiationId: string,
): Promise<Response> {
  if (!hasSafeBrowserOrigin(request, 'POST')) {
    return localError(403, 'FORBIDDEN', 'This BUILD-02 request did not come from the web origin.');
  }

  const sessionToken = await browserSessionToken();
  if (!sessionToken) {
    return localError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  const selector = BuildInitiationDraftSchema.shape.id.safeParse(buildInitiationId);
  if (!selector.success) {
    return invalidBuildInitiationSelector('Build initiation must be a UUID.');
  }
  const canonicalBuildInitiationId = selector.data.toLowerCase();

  const bounded = await readBoundedJson(request);
  if (bounded instanceof Response) return bounded;
  const requestBody = BrowserBuildInitiationReleaseRequestSchema.safeParse(JSON.parse(bounded));
  if (!requestBody.success) {
    return localError(400, 'BAD_REQUEST', 'The BUILD-02 release request is invalid.');
  }

  const idempotencyKey = BuildMutationIdempotencyKeySchema.safeParse(
    request.headers.get('idempotency-key'),
  );
  if (!idempotencyKey.success) {
    return localError(400, 'BAD_REQUEST', 'A valid BUILD-02 release identity is required.');
  }

  let principalResponse: Response;
  try {
    principalResponse = await buildInitiationsApiRequest('/auth/me', sessionToken, {
      method: 'GET',
    });
  } catch {
    return localError(503, 'SERVICE_UNAVAILABLE', 'The BUILD-02 API is unavailable.');
  }
  if (!principalResponse.ok) return forwardUpstreamResponse(principalResponse);

  const principal = AuthenticatedPrincipalSchema.safeParse(
    await principalResponse.json().catch(() => null),
  );
  if (!principal.success) {
    return localError(
      502,
      'UPSTREAM_CONTRACT_MISMATCH',
      'ForgeOps could not verify the authenticated release principal.',
    );
  }

  let upstream: Response;
  try {
    upstream = await buildInitiationsApiRequest(
      `/build-initiations/${encodeURIComponent(canonicalBuildInitiationId)}/release`,
      sessionToken,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey.data,
        },
        body: bounded,
      },
    );
  } catch {
    return localError(503, 'SERVICE_UNAVAILABLE', 'The BUILD-02 API is unavailable.');
  }
  if (!upstream.ok) return forwardUpstreamResponse(upstream);

  const receipt = BrowserReleasedBuildReceiptSchema.safeParse(
    await upstream.json().catch(() => null),
  );
  if (
    !receipt.success ||
    receipt.data.organizationId !== principal.data.organizationId ||
    receipt.data.releasedByPersonId !== principal.data.personId ||
    receipt.data.buildInitiationId !== canonicalBuildInitiationId ||
    receipt.data.releasedInitiationVersion !== requestBody.data.expectedVersion + 1 ||
    receipt.data.draftDigestSha256 !== requestBody.data.draftDigestSha256 ||
    receipt.data.validationDigestSha256 !== requestBody.data.validationDigestSha256
  ) {
    return localError(
      502,
      'UPSTREAM_CONTRACT_MISMATCH',
      'ForgeOps returned a release receipt outside the authenticated request boundary.',
    );
  }

  return Response.json(receipt.data, {
    status: upstream.status,
    headers: {
      'cache-control': 'private, no-store',
      ...(upstream.headers.get('x-correlation-id')
        ? { 'x-correlation-id': upstream.headers.get('x-correlation-id')! }
        : {}),
    },
  });
}

export function invalidBuildInitiationSelector(message: string): Response {
  return localError(400, 'BAD_REQUEST', message);
}

async function readBoundedJson(request: Request): Promise<string | Response> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') {
    return localError(415, 'BAD_REQUEST', 'BUILD-02 requests require application/json.');
  }

  const declared = request.headers.get('content-length');
  if (
    declared !== null &&
    (!/^[0-9]+$/u.test(declared) || Number(declared) > MAX_BUILD_INITIATION_JSON_BYTES)
  ) {
    return localError(413, 'BAD_REQUEST', 'BUILD-02 JSON exceeds the 1 MiB limit.');
  }
  if (!request.body) return localError(400, 'BAD_REQUEST', 'BUILD-02 JSON is required.');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    byteLength += result.value.byteLength;
    if (byteLength > MAX_BUILD_INITIATION_JSON_BYTES) {
      await reader.cancel();
      return localError(413, 'BAD_REQUEST', 'BUILD-02 JSON exceeds the 1 MiB limit.');
    }
    chunks.push(result.value);
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    JSON.parse(text);
    return text;
  } catch {
    return localError(400, 'BAD_REQUEST', 'BUILD-02 requests require valid UTF-8 JSON.');
  }
}

function hasSafeBrowserOrigin(request: Request, method: ProxyOptions['method']): boolean {
  const origin = request.headers.get('origin');
  const requestOrigin = new URL(request.url).origin;
  return !(
    (method !== 'GET' && origin !== requestOrigin) ||
    (origin !== null && origin !== requestOrigin)
  );
}

async function browserSessionToken(): Promise<string | undefined> {
  return (await cookies()).get('forgeops_session')?.value;
}

function forwardUpstreamResponse(upstream: Response): Response {
  const correlationId = upstream.headers.get('x-correlation-id');
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'cache-control': 'private, no-store',
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      ...(correlationId ? { 'x-correlation-id': correlationId } : {}),
    },
  });
}

function localError(status: number, code: string, message: string): Response {
  return Response.json(
    { statusCode: status, code, message, correlationId: null },
    { status, headers: { 'cache-control': 'private, no-store' } },
  );
}
