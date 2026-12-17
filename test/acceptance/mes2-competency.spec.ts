// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('MES2: plan and shared contracts are in place', () => {
  it('keeps the MES2 competency plan file present', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');
    expect(plan).toContain('# MES2 — Competency and Authorization');
    expect(plan).toContain('TRN-01');
    expect(plan).toContain('TRN-05');
    expect(plan).toContain('evaluateMes2Authorization');
    expect(plan).toContain('productionReleaseState');
  });

  it('exports MES2 contracts and the synthetic deployment profile from shared', async () => {
    const sharedIndex = await readRepositoryFile('packages/shared/src/index.ts');
    const contracts = await readRepositoryFile('packages/shared/src/mes2-competency.ts');
    const syntheticProfile = await readRepositoryFile(
      'packages/shared/src/mes2-synthetic-profile.ts',
    );

    expect(sharedIndex).toContain("export * from './mes2-competency'");
    expect(sharedIndex).toContain("export * from './mes2-synthetic-profile'");
    expect(sharedIndex).not.toContain("export * from './mes2-fixtures'");
    expect(contracts).toContain('MES2_CONTRACT_VERSION');
    expect(contracts).toContain('evaluateMes2Authorization');
    expect(contracts).toContain('deriveMes2CompetencyMatrix');
    expect(syntheticProfile).toContain('MES2_DISPLAY');
    expect(syntheticProfile).toContain('SKILL-SYN-HN-SPRAY');
  });
});

describe('TRN-01: competency definitions and attainments extend Person/Role without overloading collisions', () => {
  it('keeps MES2 masters separate from directory skills JSON and WorkItem.requiredSkills', async () => {
    const contracts = await readRepositoryFile('packages/shared/src/mes2-competency.ts');
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(contracts).toContain('Mes2SkillSchema');
    expect(contracts).toContain('Mes2CertificationSchema');
    expect(contracts).toContain('Mes2PersonQualificationSchema');
    expect(plan).toContain('Person.skillsAndQualifications');
    expect(plan).toContain('WorkItem.requiredSkills');
    expect(plan).toContain('Never write TRN state into');
  });
});

describe('TRN-02: deterministic expiry and append-only lifecycle events', () => {
  it('keeps lifecycle actions and point-in-time qualification evaluation', async () => {
    const contracts = await readRepositoryFile('packages/shared/src/mes2-competency.ts');

    expect(contracts).toContain('Mes2LifecycleActionSchema');
    expect(contracts).toContain('SUSPEND');
    expect(contracts).toContain('REVOKE');
    expect(contracts).toContain('REINSTATE');
    expect(contracts).toContain('CORRECT_EXPIRY');
    expect(contracts).toContain('evaluateMes2QualificationAt');
    expect(contracts).toContain('QUALIFICATION_EXPIRED');
    expect(contracts).toContain('applyMes2LifecycleStatus');
  });
});

describe('TRN-03: authorization is a pure fail-closed function of person, operation, and attainments', () => {
  it('keeps the shared authorize evaluator and typed refusal codes', async () => {
    const contracts = await readRepositoryFile('packages/shared/src/mes2-competency.ts');

    expect(contracts).toContain('evaluateMes2Authorization');
    expect(contracts).toContain('Mes2AuthorizeRequestSchema');
    expect(contracts).toContain('INDEPENDENCE_VIOLATION');
    expect(contracts).toContain('REQUIREMENT_UNSATISFIED');
    expect(contracts).toContain('DEPUTY_INVALID');
    expect(contracts).toContain('NOT_AUTHORIZED');
  });
});

describe('TRN-04: execution and buyoff boundaries consume TRN-03', () => {
  it('documents composition at start and buyoff without inventing MES evidence stores', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('TRN-04');
    expect(plan).toContain('mes-execution');
    expect(plan).toContain('buyoff');
    expect(plan).toContain('EvidenceRecord');
    expect(plan).toContain('Snapshots ≠ authorization');
  });
});

describe('TRN-05: competency matrix and blocked-work alerts are derived cockpit views', () => {
  it('keeps registry-owned navigation and an API-scoped cockpit matrix surface', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');
    const mesApi = await readRepositoryFile('apps/web/lib/mes-api.ts');
    const nav = await readRepositoryFile('apps/web/components/cockpit/nav-model.ts');
    const surfaceRegistry = await readRepositoryFile(
      'apps/web/components/cockpit/surface-registry.ts',
    );
    const page = await readRepositoryFile('apps/web/app/(cockpit)/competency/page.tsx');
    const commandPanel = await readRepositoryFile(
      'apps/web/app/(cockpit)/competency/competency-command-panel.tsx',
    );

    expect(plan).toContain('Competency matrix + blocked-work alerts');
    expect(mesApi).toContain('fetchMes2CompetencyMatrix');
    expect(mesApi).toContain('/mes/competency/matrix');
    expect(mesApi).toContain('authorizeMes2Competency');
    expect(nav).toContain('NAVIGATION_SURFACES');
    expect(surfaceRegistry).toContain("id: 'competency'");
    expect(surfaceRegistry).toContain("route: '/competency'");
    expect(surfaceRegistry).toContain("owningSlice: 'MES2'");
    expect(surfaceRegistry).toContain("'/mes/competency/matrix'");
    expect(nav).toContain("from './surface-registry'");
    expect(nav).toContain('NAVIGATION_SURFACES.filter');
    expect(nav).not.toContain("id: 'competency'");
    expect(page).toContain('COMPETENCY MATRIX');
    expect(page).toContain('BLOCKED WORK ALERTS');
    expect(page).toContain('fetchProgramPortfolio');
    expect(page).toContain('fetchDirectory');
    expect(page).toContain('AUTHENTICATED PROJECT SCOPE');
    expect(page).not.toContain('SYNTHETIC_PROJECT_ID');
    expect(page).not.toContain('MES2_DISPLAY');
    expect(commandPanel).not.toContain('SYNTHETIC_PROJECT_ID');
    expect(commandPanel).not.toContain('MES2_DISPLAY');
  });
});
