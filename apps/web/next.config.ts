// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

/**
 * The pnpm workspace root.
 *
 * Stated rather than inferred. Next infers a workspace root by walking up for a
 * lockfile, and in this repository that inference lands somewhere it cannot
 * resolve `next` from, which fails the production build. It is also the value a
 * monorepo host needs when it builds this package from the repository root, so
 * pinning it here keeps local and hosted builds resolving identically instead of
 * differing by whatever each one happened to infer.
 */
const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function apiProxyOrigin(): string | null {
  const raw = process.env['FORGEOPS_BROWSER_API_PROXY_ORIGIN']?.trim();

  if (!raw) {
    return null;
  }

  const parsed = new URL(raw);
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== '/'
  ) {
    throw new Error('FORGEOPS_BROWSER_API_PROXY_ORIGIN must be a credential-free origin.');
  }
  if (process.env['NODE_ENV'] === 'production' && parsed.protocol !== 'https:') {
    throw new Error('FORGEOPS_BROWSER_API_PROXY_ORIGIN must use https in production.');
  }

  return parsed.origin;
}

const proxyOrigin = apiProxyOrigin();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@forgeops/shared'],
  turbopack: { root: workspaceRoot },
  async rewrites() {
    if (proxyOrigin === null) {
      return [];
    }

    return [
      {
        source: '/api/v1/:path*',
        destination: `${proxyOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
