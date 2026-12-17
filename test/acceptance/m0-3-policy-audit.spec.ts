// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M0.3: policy + audit spine is in place', () => {
  it('enforces append-only ActivityEvent storage in the migration itself', async () => {
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260724203143_m0_3_activity_events/migration.sql',
    );

    expect(migration).toContain('CREATE TABLE "activity_events"');
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON "activity_events"');
    expect(migration).toContain('BEFORE TRUNCATE ON "activity_events"');
    expect(migration).toContain('append-only');
  });

  it('models the ★ ActivityEvent with organization scope and correlation identity', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');

    expect(schema).toMatch(/model\s+ActivityEvent\b/);
    expect(schema).toContain('@map("organization_id")');
    expect(schema).toContain('@map("correlation_id")');
  });

  it('extends the mechanical gauntlet to the new spine', async () => {
    const semgrep = await readRepositoryFile('quality/semgrep.yml');
    const stryker = await readRepositoryFile('stryker.config.mjs');
    const vitestConfig = await readRepositoryFile('vitest.config.ts');
    const packageJson = await readRepositoryFile('package.json');

    expect(semgrep).toContain('upsert');
    expect(semgrep).toContain('forgeops-no-raw-sql-append-only-mutation');
    expect(semgrep).toContain('forgeops-generated-prisma-outside-database-module');
    expect(stryker).toContain('packages/policy/src/policy.ts');
    expect(stryker).toContain('apps/api/src/audit/audit.service.ts');
    expect(packageJson).toContain('"test:coverage": "vitest run --coverage"');
    expect(packageJson).not.toContain('check-coverage-ratchet');
    expect(vitestConfig).toContain('branches: 75');
    expect(vitestConfig).toContain('functions: 75');
    expect(vitestConfig).toContain('lines: 75');
    expect(vitestConfig).toContain('statements: 75');
  });

  it('keeps the named done-when specs in the suite', async () => {
    const policyService = await readRepositoryFile('apps/api/src/policy/policy.service.spec.ts');
    const auditIntegration = await readRepositoryFile(
      'apps/api/test/integration/m0-3-audit-invariants.spec.ts',
    );
    const correlationIntegration = await readRepositoryFile(
      'apps/api/test/integration/m0-3-correlation.spec.ts',
    );

    expect(policyService).toContain("describe('M0.3: policy-service-down yields deny'");
    expect(auditIntegration).toContain(
      "describe('M0.3: a ★ mutation writes its ActivityEvent in the same transaction'",
    );
    expect(auditIntegration).toContain(
      "describe('M0.3: ActivityEvent and AIExecutionRecord have no update or delete path'",
    );
    expect(correlationIntegration).toContain(
      "M0.3: a request's correlation ID appears in the API log, the activity event, and the response header",
    );
  });
});

describe('audit remediation: the API accepts only JSON bodies, so a cross-site form cannot reach it', () => {
  it('registers no urlencoded parser and checks the request origin', async () => {
    const main = await readRepositoryFile('apps/api/src/main.ts');
    const jsonBodyParser = await readRepositoryFile('apps/api/src/common/http/json-body-parser.ts');

    // A cross-site HTML form POST is a CORS *simple* request: it is dispatched
    // with no preflight, so CORS cannot refuse it, and its Set-Cookie is applied
    // to the victim's browser. With Nest's default parsers disabled and only
    // `json()` registered, a form body is no longer something this API can
    // parse — which removes the capability rather than adding a check.
    // Nest's default parsers are off, and exactly one is registered back.
    expect(main).toContain('bodyParser: false');
    expect(main).toContain('configureJsonBodyParser(app)');
    expect(jsonBodyParser).toMatch(/useBodyParser\(\s*'json'/);
    expect(main).toContain('sameOriginMiddleware');

    // Scoped to a call, not to the word: the comment above the fix discusses
    // urlencoded at length, so asserting the word is absent would fail on the
    // explanation while still passing if the parser itself came back.
    expect(main).not.toMatch(/urlencoded\s*\(/);
    expect(main).not.toMatch(/useBodyParser\(\s*'urlencoded'/);
    expect(jsonBodyParser).not.toMatch(/useBodyParser\(\s*'urlencoded'/);

    // Correlation is established before anything that can end a request, or a
    // rejected request produces an untraceable response.
    const correlationAt = main.indexOf('app.use(correlationMiddleware)');
    const originAt = main.indexOf('app.use(sameOriginMiddleware)');
    const parserAt = main.indexOf('configureJsonBodyParser(app)');

    expect(correlationAt).toBeGreaterThan(-1);
    expect(correlationAt).toBeLessThan(originAt);
    expect(correlationAt).toBeLessThan(parserAt);
  });
});
