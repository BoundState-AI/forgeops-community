// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('CS2: feedstock passport contracts are in the suite', () => {
  it('keeps the named done-when specs', async () => {
    const policy = await readRepositoryFile(
      'packages/policy/src/process-assurance-feedstock.spec.ts',
    );
    const integration = await readRepositoryFile(
      'apps/api/test/integration/cs2-feedstock-passport.spec.ts',
    );
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818180000_cs2_feedstock_passport/migration.sql',
    );

    expect(policy).toContain("describe('CS2: D50-only data cannot pass'");
    expect(policy).toContain(
      "describe('CS2: incompatible characterization methods yield NON_COMPARABLE'",
    );
    expect(policy).toContain("describe('CS2: genealogy self-edge and cycle attempts fail'");
    expect(integration).toContain("describe('CS2: incomplete 4330 persistent path fails G1'");
    expect(integration).toContain("describe('CS2: late exposure invalidates prior eligibility'");
    expect(integration).toContain(
      "describe('CS2: direct database fabrication of G1 PASS is rejected'",
    );
    expect(integration).toContain("describe('CS2: container status is not inherited from its lot'");
    expect(integration).toContain("describe('CS2: ASSUMED cannot become measured evidence'");
    expect(integration).toContain(
      "describe('CS2: genealogy mutation and identity replacement fail'",
    );
    expect(integration).toContain(
      "describe('CS2: idempotent retry returns the exact prior artifact'",
    );
    expect(schema).toMatch(/model\s+FeedstockLot\b/);
    expect(schema).toMatch(/model\s+FeedstockContainer\b/);
    expect(schema).toMatch(/model\s+PowderSample\b/);
    expect(schema).toMatch(/model\s+ExposureEvent\b/);
    expect(schema).toMatch(/model\s+CharacterizationResult\b/);
    expect(schema).toMatch(/model\s+FeedstockWaiver\b/);
    expect(schema).toMatch(/model\s+FeedstockPassport\b/);
    expect(migration).toContain('genealogy cycle is forbidden');
    expect(migration).toContain('sets_field_verified');
    expect(migration).toContain('issued process-assurance artifact bytes are immutable');
  });
});
