// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('CS3: transfer and process-evidence contracts are in the suite', () => {
  it('keeps the named done-when specs', async () => {
    const policy = await readRepositoryFile(
      'packages/policy/src/process-assurance-process.spec.ts',
    );
    const integration = await readRepositoryFile(
      'apps/api/test/integration/cs3-transfer-process-evidence.spec.ts',
    );
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818200000_cs3_transfer_process_evidence/migration.sql',
    );
    const ui = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/process-assurance/pilots/[pilotId]/process/page.spec.ts',
    );

    expect(policy).toContain(
      "describe('CS3: 4340 recipe copied to 4330 is refused; TransferAssessment only'",
    );
    expect(policy).toContain(
      "describe('CS3: cross-identity 4330 vs 4330M vs 4330V evidence use is refused'",
    );
    expect(policy).toContain("describe('CS3: single coupon creates OBSERVED_POINT only'");
    expect(policy).toContain(
      "describe('CS3: literature, model, and DOE plans are not run authority'",
    );
    expect(policy).toContain(
      "describe('CS3: quoted evidence titles are allowed while generated banned phrases are not'",
    );
    expect(integration).toContain(
      "describe('CS3: cross-tenant process-evidence access is refused'",
    );
    expect(integration).toContain(
      "describe('CS3: direct database fabrication of G2 PASS is rejected'",
    );
    expect(integration).toContain("describe('CS3: single coupon cannot become DEVELOPMENT_REGION'");
    expect(integration).toContain("describe('CS3: late process change invalidates G2'");
    expect(integration).toContain("describe('CS3: no inferred numeric limits are stored'");
    expect(integration).toContain(
      "describe('CS3: test evidence requires independent human review'",
    );
    expect(integration).toContain(
      "describe('CS3: unknown bounds fail G2 and block transfer export without approval'",
    );
    expect(integration).toContain(
      "describe('CS3: late coupon evidence invalidates the dependent envelope and G2'",
    );
    expect(schema).toMatch(/model\s+TransferAssessment\b/);
    expect(schema).toMatch(/model\s+EquipmentConfiguration\b/);
    expect(schema).toMatch(/model\s+ProcessConfiguration\b/);
    expect(schema).toMatch(/model\s+RunRecord\b/);
    expect(schema).toMatch(/model\s+Coupon\b/);
    expect(schema).toMatch(/model\s+TestResult\b/);
    expect(schema).toMatch(/model\s+DoePlan\b/);
    expect(schema).toMatch(/model\s+ProcessEnvelope\b/);
    expect(migration).toContain('A single coupon may create only OBSERVED_POINT');
    expect(migration).toContain('direct database fabrication of G2 PASS is rejected');
    expect(migration).toContain('production_release_state remains NOT_AUTHORIZED');
    expect(ui).toContain("describe('CS3: process evidence workbench page'");
  });
});
