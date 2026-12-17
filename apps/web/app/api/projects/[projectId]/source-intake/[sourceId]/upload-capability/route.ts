// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  sourceIntakePath,
  sourceIntakePublicApiOrigin,
} from '../../../../../../../lib/source-intake-api';
import { readBoundedSourceIntakeMetadata } from '../../../../source-intake-metadata';
import { proxySourceIntake } from '../../../../source-intake-proxy';

type Context = { params: Promise<{ projectId: string; sourceId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { projectId, sourceId } = await context.params;
  const body = await readBoundedSourceIntakeMetadata(request);
  if (body instanceof Response) return body;
  const upstream = await proxySourceIntake(
    request,
    sourceIntakePath(projectId, `/${encodeURIComponent(sourceId)}/upload-capability`),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': request.headers.get('idempotency-key') ?? '',
      },
      body,
    },
  );
  if (!upstream.ok) return upstream;
  const correlationId = upstream.headers.get('x-correlation-id');
  try {
    const text = await upstream.text();
    if (new TextEncoder().encode(text).byteLength > 8 * 1024) throw new Error('oversized');
    const capability = readSourceUploadCapability(
      JSON.parse(text) as unknown,
      sourceId,
      sourceIntakePublicApiOrigin(),
    );
    return Response.json(capability, {
      status: upstream.status,
      headers: {
        'cache-control': 'private, no-store',
        ...(correlationId ? { 'x-correlation-id': correlationId } : {}),
      },
    });
  } catch {
    return Response.json(
      {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'The source upload service returned an invalid capability.',
        correlationId,
      },
      {
        status: 503,
        headers: {
          'cache-control': 'private, no-store',
          ...(correlationId ? { 'x-correlation-id': correlationId } : {}),
        },
      },
    );
  }
}

export function readSourceUploadCapability(
  value: unknown,
  sourceId: string,
  expectedOrigin: string,
  now = Date.now(),
): { uploadUrl: string; capability: string; expiresAt: string } {
  if (!isRecord(value) || !hasExactKeys(value, ['uploadUrl', 'capability', 'expiresAt'])) {
    throw new Error('invalid capability');
  }
  const { uploadUrl, capability, expiresAt } = value;
  if (
    typeof uploadUrl !== 'string' ||
    uploadUrl.length > 2_048 ||
    typeof capability !== 'string' ||
    capability.length > 4_096 ||
    !/^fo1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(capability) ||
    typeof expiresAt !== 'string'
  ) {
    throw new Error('invalid capability');
  }
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now + 5_000 || expiry > now + 330_000) {
    throw new Error('invalid capability');
  }
  const parsed = new URL(uploadUrl);
  if (
    parsed.origin !== expectedOrigin ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !==
      `/api/v1/source-intake-uploads/${encodeURIComponent(sourceId).toLowerCase()}/content`
  ) {
    throw new Error('invalid capability');
  }
  return { uploadUrl: parsed.href, capability, expiresAt };
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return (
    keys.length === sortedExpected.length &&
    keys.every((key, index) => key === sortedExpected[index])
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
