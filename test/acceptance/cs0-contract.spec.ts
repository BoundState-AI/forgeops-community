// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('CS0: contract and pilot fixture are in place', () => {
  it('keeps the named done-when specs in the suite', async () => {
    const gates = await readRepositoryFile('packages/policy/src/process-assurance-gates.spec.ts');

    expect(gates).toContain(
      "describe('CS0: unmatched scope and unclassified criticality are PROHIBITED'",
    );
    expect(gates).toContain("describe('CS0: incomplete 4330 snapshot fails G1'");
    expect(gates).toContain(
      "describe('CS0: complete synthetic MEASURED snapshots exercise G1 pass predicates'",
    );
    expect(gates).toContain(
      "describe('CS0: ASSUMED and FIXTURE_ASSUMPTION cannot satisfy required evidence'",
    );
    expect(gates).toContain(
      "describe('CS0: 4340 / 4330 / 4330M / 4330V evidence is not interchangeable'",
    );
    expect(gates).toContain(
      "describe('CS0: matrix publish requires dual review and rejects self-review'",
    );
    expect(gates).toContain("describe('CS0: administrator cannot occupy the TECHNICAL seat'");
    expect(gates).toContain(
      "describe('CS0: intended evidence use is required and a specific-use rule does not match changed or missing context'",
    );
    expect(gates).toContain(
      "describe('CS0: invoked requirements match as an exact order-independent set'",
    );
    expect(gates).toContain(
      "describe('CS0: candidate baseline domains apply to established 4330/4330M/4330V candidates; new-product is additive'",
    );
  });

  it('does not persist powder genealogy in CS0', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260813180000_cs0_process_assurance_contract/migration.sql',
    );
    const cs2Migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818180000_cs2_feedstock_passport/migration.sql',
    );

    expect(schema).toMatch(/model\s+ProcessAssurancePilot\b/);
    expect(schema).toMatch(/model\s+ProcessAssuranceMaterialIdentity\b/);
    expect(schema).toMatch(/model\s+FeedstockLot\b/);
    expect(schema).toMatch(/model\s+FeedstockContainer\b/);
    expect(schema).toMatch(/model\s+PowderSample\b/);
    expect(schema).toMatch(/model\s+EvidenceRecord\b/);
    expect(schema).toMatch(/model\s+ApprovalEvent\b/);
    expect(schema).toContain('evaluatorPersonId');
    expect(schema).toContain('matrixVersion');
    expect(schema).not.toMatch(/model\s+ProcessAssuranceApprovalEvent\b/);
    expect(migration).toContain('No lot, container, sample, exposure, or characterization tables');
    expect(cs2Migration).toContain('CREATE TABLE "feedstock_lots"');
  });

  it('does not encode SAE alloys as a platform enum', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const shared = await readRepositoryFile('packages/shared/src/process-assurance.ts');

    expect(schema).not.toMatch(/enum\s+SaeAlloy/);
    expect(shared).toContain('identityKey');
    expect(shared).not.toContain("z.enum(['SAE_4340'");
  });

  it('keeps one database-authoritative released matrix and immutable evaluation lineage', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260817220000_cs0_single_released_matrix/migration.sql',
    );
    const hardeningMigration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818013000_cs0_g1_pass_policy_hardening/migration.sql',
    );

    expect(schema).toContain('ProcessAssuranceEvaluationMatrix');
    expect(migration).toContain('pa_matrices_one_released_per_pilot_key');
    expect(migration).toContain('WHERE "state" = \'RELEASED\'');
    expect(migration).toContain('pa_evaluations_org_matrix_fkey');
    expect(migration).toContain('pa_evaluations_g1_pass_payload_well_formed');
    expect(hardeningMigration).toContain('FROM unnest(required_domains)');
    expect(hardeningMigration).toContain("NOT IN ('MEASURED', 'HUMAN_APPROVED')");
    expect(hardeningMigration).toMatch(
      /required_domains TEXT\[\] := ARRAY\[\s*'SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY'\s*\]::TEXT\[\]/,
    );
    expect(hardeningMigration).toMatch(
      /required_domains := required_domains \|\| ARRAY\[\s*'MORPHOLOGY', 'DENSITY_FLOW',\s*'INTERSTITIAL_SURFACE_MOISTURE', 'PACKAGING'\s*\]::TEXT\[\]/,
    );
    expect(hardeningMigration).toMatch(
      /required_domains := required_domains \|\| ARRAY\[\s*'MANUFACTURING_ROUTE', 'INTERNAL_STATE', 'PHASES'\s*\]::TEXT\[\]/,
    );
  });

  it('restricts the community workflow to synthetic records without production release', async () => {
    const policy = await readRepositoryFile('docs/workflows.md');
    const source = await readRepositoryFile('packages/shared/src/process-assurance.ts');
    expect(source).toContain("ProductionReleaseStateSchema = z.enum(['NOT_AUTHORIZED'])");
    expect(policy).toContain('`productionReleaseState` remains `NOT_AUTHORIZED`');
    expect(policy).toContain('Missing evidence or');
    expect(policy).toContain('Never infer numerical limits');
    expect(policy).toContain('two distinct authenticated reviewer approvals');
    for (const role of ['TECHNICAL', 'MATERIALS', 'PROCESS', 'QUALITY', 'SAFETY', 'APPLICATION']) {
      expect(policy).toContain(role);
    }
  });
});
