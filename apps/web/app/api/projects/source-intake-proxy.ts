// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { cookies } from 'next/headers';

import { sourceIntakeApiRequest } from '../../../lib/source-intake-api';

export async function proxySourceIntake(
  request: Request,
  apiPath: string,
  init: RequestInit & { duplex?: 'half' },
): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json(
      { code: 'FORBIDDEN_ORIGIN', message: 'This request did not come from the web origin.' },
      { status: 403, headers: { 'cache-control': 'no-store' } },
    );
  }
  const sessionToken = (await cookies()).get('forgeops_session')?.value;
  if (!sessionToken) {
    return Response.json(
      { code: 'UNAUTHENTICATED', message: 'Authentication is required.' },
      { status: 401, headers: { 'cache-control': 'no-store' } },
    );
  }
  const upstream = await sourceIntakeApiRequest(apiPath, sessionToken, init);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'cache-control': 'private, no-store',
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      ...(upstream.headers.get('x-correlation-id')
        ? { 'x-correlation-id': upstream.headers.get('x-correlation-id')! }
        : {}),
    },
  });
}
