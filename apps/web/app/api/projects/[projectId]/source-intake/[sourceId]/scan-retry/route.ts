// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { sourceIntakePath } from '../../../../../../../lib/source-intake-api';
import { proxySourceIntake } from '../../../../source-intake-proxy';

type Context = { params: Promise<{ projectId: string; sourceId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { projectId, sourceId } = await context.params;
  return proxySourceIntake(
    request,
    sourceIntakePath(projectId, `/${encodeURIComponent(sourceId)}/scan-retry`),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': request.headers.get('idempotency-key') ?? '',
      },
      body: '{}',
    },
  );
}
