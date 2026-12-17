// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('CS5: qualification pack contracts are in the suite', () => {
  it('keeps the named done-when specs and production-release boundary', async () => {
    const shared = await readRepositoryFile(
      'packages/shared/src/process-assurance-qualification.spec.ts',
    );
    const policy = await readRepositoryFile(
      'packages/policy/src/process-assurance-qualification.spec.ts',
    );
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818220000_cs5_qualification_pack/migration.sql',
    );
    const governance = await readRepositoryFile('docs/workflows.md');
    const ui = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/process-assurance/pilots/[pilotId]/qualification/[packageId]/page.spec.ts',
    );

    expect(shared).toContain('productionReleaseState');
    expect(shared).toContain('NOT_AUTHORIZED');
    expect(policy).toContain('G4_NDT_ONLY_CANNOT_CLOSE');
    expect(policy).toContain('G4_REQUIREMENT_OPEN');
    expect(policy).toContain('G4_DEVIATION_BINDING_MISMATCH');
    expect(policy).toContain('PRODUCTION_RELEASE_NOT_AUTHORIZED');
    expect(schema).toContain('model QualificationPackage');
    expect(schema).toContain('QUALIFICATION_CLAIM');
    expect(migration).toContain('qualification_packages');
    expect(migration).toContain("ADD VALUE IF NOT EXISTS 'QUALIFICATION_CLAIM'");
    expect(governance).toContain('production release is permanently');
    expect(ui).toContain('qualification');
  });
});
