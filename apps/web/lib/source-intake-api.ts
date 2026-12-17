// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

export async function sourceIntakeApiRequest(
  path: string,
  sessionToken: string,
  init?: RequestInit & { duplex?: 'half' },
): Promise<Response> {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error('Source-intake API paths must be absolute application paths.');
  }
  const apiOrigin = sourceIntakeApiOrigin();
  return fetch(new URL(`/api/v1${path}`, `${apiOrigin}/`), {
    ...init,
    cache: 'no-store',
    headers: {
      ...init?.headers,
      cookie: `forgeops_session=${sessionToken}`,
    },
  });
}

export function sourceIntakeApiOrigin(): string {
  return exactServerOrigin(
    process.env['FORGEOPS_API_ORIGIN'] ??
      process.env['NEXT_PUBLIC_API_ORIGIN'] ??
      (process.env['NODE_ENV'] === 'production' ? '' : 'http://localhost:4000'),
    'FORGEOPS_API_ORIGIN',
  );
}

export function sourceIntakePublicApiOrigin(): string {
  return exactServerOrigin(
    process.env['SOURCE_INTAKE_PUBLIC_API_ORIGIN'] ??
      (process.env['NODE_ENV'] === 'production' ? '' : 'http://localhost:4000'),
    'SOURCE_INTAKE_PUBLIC_API_ORIGIN',
  );
}

export function sourceIntakePath(projectId: string, suffix = ''): string {
  return `/projects/${encodeURIComponent(projectId)}/source-intakes${suffix}`;
}

function exactServerOrigin(value: string, variable: string): string {
  try {
    const parsed = new URL(value);
    const localHttp =
      process.env['FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS'] === 'true' &&
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (
      (parsed.protocol !== 'https:' && !localHttp) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error('invalid origin');
    }
    return parsed.origin;
  } catch {
    throw new Error(`${variable} must be an exact HTTPS origin.`);
  }
}
