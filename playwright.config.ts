// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const databaseUrl =
  process.env['DATABASE_URL'] ??
  'postgresql://forgeops:forgeops_local_only@127.0.0.1:5432/forgeops?schema=public';
process.env['DATABASE_URL'] ??= databaseUrl;
const seedAdminPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';
// Publish the resolved value for Playwright workers and pass that same value
// to the API server. A parent-provided synthetic fixture password must never
// make the test worker and its server authenticate with different fixtures.
process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] = seedAdminPassword;
const browserExecutablePath = process.env['FORGEOPS_BROWSER_EXECUTABLE_PATH'];

function localTestPort(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!/^\d{4,5}$/.test(value)) {
    throw new Error('ForgeOps e2e ports must be numeric local TCP ports.');
  }
  const port = Number(value);
  if (port < 1024 || port > 65_535) {
    throw new Error('ForgeOps e2e ports must be between 1024 and 65535.');
  }
  return port;
}

const apiPort = localTestPort(process.env['FORGEOPS_E2E_API_PORT'], 4000);
const webPort = localTestPort(process.env['FORGEOPS_E2E_WEB_PORT'], 3000);
const apiOrigin = `http://localhost:${String(apiPort)}`;
const webOrigin = `http://localhost:${String(webPort)}`;
// Explicit test-API configuration only. The application factory remains
// unbound by default and rejects this synthetic profile in production.
const syntheticErpMode = process.env['FORGEOPS_MES_ERP_MODE'] ?? 'synthetic-json';
const syntheticErpSnapshotPath =
  process.env['FORGEOPS_MES_ERP_SNAPSHOT_PATH'] ??
  (process.env['FORGEOPS_E2E_RESOLVED_ERP_SNAPSHOT_PATH'] ??= resolve(
    tmpdir(),
    `forgeops-e2e-synthetic-erp-${randomUUID()}.json`,
  ));
// A passing health check only proves that *some* process owns the port. Reuse
// is opt-in so e2e cannot silently exercise another checkout's stale API or
// web bundle. It remains available for an intentionally started local stack.
const reuseExistingServer = process.env['FORGEOPS_E2E_REUSE_EXISTING_SERVER'] === 'true';
const browserEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'OPENAI_API_KEY'),
);

export default defineConfig({
  testDir: 'test/e2e',
  // Root-level tests consume the same workspace source as Vitest, without
  // depending on an undeclared root package link after a frozen install.
  tsconfig: './test/e2e/tsconfig.json',
  metadata: { syntheticErpMode, syntheticErpSnapshotPath },
  fullyParallel: false,
  // E2E files share one seeded schema and deliberately exercise revocation,
  // lifecycle, and append-only mutations. File-level parallelism lets one
  // scenario revoke or transition fixtures while another still depends on
  // their initial state, so run the shared-schema suite deterministically.
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: webOrigin,
    trace: 'retain-on-failure',
    // Deterministic browser tests never need an API credential. Playwright
    // inherits its parent process environment unless we remove it explicitly.
    launchOptions: {
      env: browserEnvironment,
      ...(browserExecutablePath ? { executablePath: browserExecutablePath } : {}),
    },
  },
  webServer: [
    {
      // `corepack pnpm` resolves in an interactive shell but the Corepack
      // child cannot find its pnpm shim when Playwright starts this process on
      // Windows. Run the already-built entry point directly so the e2e
      // contract is portable and does not depend on a shell-specific shim.
      command: 'node apps/api/dist/main.js',
      url: `${apiOrigin}/api/v1/health/live`,
      reuseExistingServer,
      // Loading the compiled Nest graph can exceed one minute on Windows hosts.
      timeout: 180_000,
      env: {
        API_HOST: '127.0.0.1',
        API_PORT: String(apiPort),
        DATABASE_URL: databaseUrl,
        FORGEOPS_CREDENTIALS_ENABLED: 'true',
        FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS: 'true',
        FORGEOPS_TAILORING_ASSISTANT_PROVIDER: 'fake',
        FORGEOPS_MES_ERP_MODE: syntheticErpMode,
        FORGEOPS_MES_ERP_SNAPSHOT_PATH: syntheticErpSnapshotPath,
        FORGEOPS_SEED_ADMIN_PASSWORD: seedAdminPassword,
        OPENAI_API_KEY: '',
        SOURCE_INTAKE_PUBLIC_API_ORIGIN: apiOrigin,
        WEB_ORIGIN: webOrigin,
        NODE_ENV: 'test',
      },
    },
    {
      // NEXT_PUBLIC_* values are compiled into the client bundle. Build under
      // this webServer environment before starting so an isolated e2e port
      // cannot accidentally send the browser to a stale API on the default
      // port. Passing the app directory explicitly also keeps the runner
      // independent of pnpm's child-process shim on Windows.
      command: `node apps/web/node_modules/next/dist/bin/next build apps/web && node apps/web/node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 --port ${String(webPort)}`,
      url: webOrigin,
      reuseExistingServer,
      // A production Next build runs before the server listens; keep the wait bounded
      // while allowing measured Windows and CI build times to complete.
      timeout: 900_000,
      env: {
        FORGEOPS_API_ORIGIN: apiOrigin,
        FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS: 'true',
        FORGEOPS_CREDENTIALS_ENABLED: 'true',
        NEXT_PUBLIC_API_ORIGIN: apiOrigin,
        SOURCE_INTAKE_PUBLIC_API_ORIGIN: apiOrigin,
        OPENAI_API_KEY: '',
        NODE_ENV: 'test',
      },
    },
  ],
});
