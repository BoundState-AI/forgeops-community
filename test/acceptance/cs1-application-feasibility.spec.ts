// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('CS1: Application Feasibility (G0) acceptance contracts', () => {
  it('keeps the named G0 and disposition fail-closed specs in the suite', async () => {
    const gates = await readRepositoryFile('packages/policy/src/process-assurance-gates.spec.ts');
    const transitions = await readRepositoryFile(
      'packages/policy/src/process-assurance-transitions.spec.ts',
    );

    expect(gates).toContain('fails G0 when intake is incomplete or analogues are not recorded');
    expect(gates).toContain('fails FEASIBLE G0 when a cited fixture assumption is unverified');
    expect(transitions).toContain(
      "describe('CS1: FEASIBLE cannot rest on vacant seats or unverified assumptions'",
    );
    expect(transitions).toContain("describe('CS1: AI cannot create an authoritative gap'");
  });

  it('persists ApplicationCase, FeasibilityDisposition, generic ApprovalEvent, and issued artifacts', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260818140000_cs1_application_feasibility/migration.sql',
    );

    expect(schema).toMatch(/model\s+ProcessAssuranceApplicationCase\b/);
    expect(schema).toMatch(/model\s+ProcessAssuranceFeasibilityDisposition\b/);
    expect(schema).toMatch(/model\s+ProcessAssuranceGap\b/);
    expect(schema).toMatch(/model\s+ProcessAssuranceIssuedArtifact\b/);
    expect(schema).toMatch(/model\s+ApprovalEvent\b/);
    expect(schema).not.toMatch(/model\s+ProcessAssuranceApprovalEvent\b/);
    expect(migration).toContain('PILOT / NOT PRODUCTION RELEASE');
    expect(migration).toContain("production_release_state\" = 'NOT_AUTHORIZED'");
  });

  it('exposes the CS1 API and UI surfaces', async () => {
    const controller = await readRepositoryFile(
      'apps/api/src/process-assurance/process-assurance.controller.ts',
    );
    const page = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/process-assurance/pilots/[pilotId]/page.tsx',
    );

    expect(controller).toContain("@Post('cases')");
    expect(controller).toContain("@Patch('cases/:id')");
    expect(controller).toContain("@Post('cases/:id/freeze')");
    expect(controller).toContain("@Post('cases/:id/g0')");
    expect(controller).toContain("@Post('cases/:id/dispositions')");
    expect(page).toContain('PROCESS_ASSURANCE_AI_ROLE');
    expect(page).toContain('PILOT_NOT_PRODUCTION_RELEASE_LABEL');
  });
});
