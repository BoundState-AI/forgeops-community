// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { sourceIntakePath } from '../../../../../lib/source-intake-api';
import { readBoundedSourceIntakeMetadata } from '../../source-intake-metadata';
import { proxySourceIntake } from '../../source-intake-proxy';

type Context = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: Context): Promise<Response> {
  const { projectId } = await context.params;
  return proxySourceIntake(request, sourceIntakePath(projectId), { method: 'GET' });
}

export async function POST(request: Request, context: Context): Promise<Response> {
  const { projectId } = await context.params;
  const body = await readBoundedSourceIntakeMetadata(request);
  if (body instanceof Response) return body;
  return proxySourceIntake(request, sourceIntakePath(projectId), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': request.headers.get('idempotency-key') ?? '',
    },
    body,
  });
}
