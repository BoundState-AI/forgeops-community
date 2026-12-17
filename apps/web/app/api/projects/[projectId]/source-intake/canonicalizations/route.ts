// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  CanonicalizeSourceIntakeRequestSchema,
  SourceCanonicalizationCollectionSchema,
  SourceCanonicalizationListQuerySchema,
  SourceCanonicalizationIdempotencyKeySchema,
  SourceCanonicalizationResultSchema,
  type SourceCanonicalizationCollection,
  type SourceCanonicalizationResult,
} from '@forgeops/shared';

import { sourceIntakePath } from '../../../../../../lib/source-intake-api';
import { readBoundedSourceIntakeMetadata } from '../../../source-intake-metadata';
import { proxySourceIntake } from '../../../source-intake-proxy';
import { canonicalizationBody } from './canonicalization-body';

type Context = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const query = SourceCanonicalizationListQuerySchema.safeParse(Object.fromEntries(params));
  if (!query.success || params.getAll('sourceIntakeIds').length > 1) {
    return invalidRequest('Invalid canonicalization source filter.');
  }
  const sourceIntakeIds = query.data.sourceIntakeIds;
  const suffix = sourceIntakeIds
    ? `?${new URLSearchParams({ sourceIntakeIds: sourceIntakeIds.join(',') })}`
    : '';
  const { projectId } = await context.params;
  const response = await proxySourceIntake(
    request,
    sourceIntakePath(projectId, `/canonicalizations${suffix}`),
    { method: 'GET', cache: 'no-store' },
  );
  return boundedCanonicalizationResponse(response, SourceCanonicalizationCollectionSchema, {
    projectId,
    ...(sourceIntakeIds ? { sourceIntakeIds } : {}),
  });
}

export async function POST(request: Request, context: Context): Promise<Response> {
  const idempotencyKey = request.headers.get('idempotency-key')?.trim() ?? '';
  if (!SourceCanonicalizationIdempotencyKeySchema.safeParse(idempotencyKey).success) {
    return invalidRequest('A valid Idempotency-Key header is required.');
  }

  const metadata = await readBoundedSourceIntakeMetadata(request);
  if (metadata instanceof Response) return metadata;
  const body = canonicalizationBody(metadata);
  if (body instanceof Response) return body;
  const sourceIntakeId = CanonicalizeSourceIntakeRequestSchema.parse(
    JSON.parse(body),
  ).sourceIntakeId;

  const { projectId } = await context.params;
  const response = await proxySourceIntake(
    request,
    sourceIntakePath(projectId, '/canonicalizations'),
    {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body,
    },
  );
  return boundedCanonicalizationResponse(response, SourceCanonicalizationResultSchema, {
    projectId,
    sourceIntakeId,
  });
}

function invalidRequest(message: string): Response {
  return Response.json(
    { code: 'BAD_REQUEST', message },
    { status: 400, headers: { 'cache-control': 'no-store' } },
  );
}

interface StrictResponseSchema {
  safeParse(
    value: unknown,
  ):
    | { success: true; data: SourceCanonicalizationCollection | SourceCanonicalizationResult }
    | { success: false };
}

async function boundedCanonicalizationResponse(
  response: Response,
  schema: StrictResponseSchema,
  expected: { projectId: string; sourceIntakeId?: string; sourceIntakeIds?: readonly string[] },
): Promise<Response> {
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const record = value && typeof value === 'object' ? value : null;
    const code =
      record && 'code' in record && typeof record.code === 'string' && record.code.length <= 100
        ? record.code
        : 'UPSTREAM_ERROR';
    const message =
      record &&
      'message' in record &&
      typeof record.message === 'string' &&
      record.message.length <= 500
        ? record.message
        : `Canonicalization returned ${String(response.status)}.`;
    return Response.json(
      { code, message },
      { status: response.status, headers: boundedResponseHeaders(response) },
    );
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success || !responseMatchesContext(parsed.data, expected)) {
    return Response.json(
      {
        code: 'UPSTREAM_CONTRACT_ERROR',
        message: 'The canonicalization service returned an invalid bounded response.',
      },
      { status: 502, headers: boundedResponseHeaders(response) },
    );
  }
  return Response.json(parsed.data, {
    status: response.status,
    headers: boundedResponseHeaders(response),
  });
}

function responseMatchesContext(
  value: SourceCanonicalizationCollection | SourceCanonicalizationResult,
  expected: { projectId: string; sourceIntakeId?: string; sourceIntakeIds?: readonly string[] },
): boolean {
  if ('items' in value) {
    return (
      (expected.sourceIntakeIds === undefined || value.complete) &&
      value.items.every(
        (attempt) =>
          attempt.projectId === expected.projectId &&
          (expected.sourceIntakeIds === undefined ||
            expected.sourceIntakeIds.includes(attempt.sourceIntakeId)),
      )
    );
  }
  return (
    value.attempt.projectId === expected.projectId &&
    (expected.sourceIntakeId === undefined ||
      value.attempt.sourceIntakeId === expected.sourceIntakeId)
  );
}

function boundedResponseHeaders(response: Response): Record<string, string> {
  const correlationId = response.headers.get('x-correlation-id');
  return {
    'cache-control': 'private, no-store',
    ...(correlationId && /^[A-Za-z0-9._:-]{1,200}$/u.test(correlationId)
      ? { 'x-correlation-id': correlationId }
      : {}),
  };
}
