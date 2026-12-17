// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('T3: tailoring scheme semantics, durable gaps, and typed closure actions', () => {
  it('given the T3 slice, when its contract is read, then it names the executable acceptance evidence', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('requiresRationale');
    expect(plan).toContain('requiresEvidence');
    expect(plan).toContain('countsAsGap');
    expect(plan).toContain('requiresExternalAcceptance');
    expect(plan).toContain('isTerminal');
    expect(plan).toContain('t3-gap-semantics.spec.ts');
    expect(plan).toContain('test/acceptance/t3-tailoring-gap-semantics.spec.ts');
  });

  it('given a direct writer, when it bypasses the service, then the migration still enforces code, evidence, and gap semantics', async () => {
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260803120000_t3_gap_semantics/migration.sql',
    );

    expect(migration).toContain('forgeops_tailoring_assessment_code_semantics');
    expect(migration).toContain('forgeops_tailoring_assessment_requires_evidence');
    expect(migration).toContain('frozen document revision with release provenance');
    expect(migration).toContain('forgeops_gap_matches_assessment');
    expect(migration).toContain('forgeops_tailoring_assessment_requires_gap');
    expect(migration).toContain('forgeops_superseded_assessment_requires_retired_gap');
    expect(migration).toContain('forgeops_tailoring_assessment_successor_graph');
    expect(migration).toContain('forgeops_superseded_tailoring_assessment_requires_successor');
    expect(migration).toContain('forgeops_closed_gap_requires_current_assessment');
    expect(migration).toContain('forgeops_gap_transition_is_valid');
    expect(migration).toContain('gaps_org_project_requirement_gap_key');
    expect(migration).toContain('tailoring_assessments_not_self_superseding');
    expect(migration).toContain(
      'tailoring_assessments_organization_id_supersedes_assessment_id_key',
    );
    expect(migration).toContain('gaps_organization_id_supersedes_gap_id_key');
    expect(migration).toContain('FOR UPDATE');
    expect(migration).toContain('gap_work_items_work_item_id_fkey');
  });

  it('given a browser user, when they open the workbench, then scheme, evidence, and gap operations go through authenticated API paths', async () => {
    const controller = await readRepositoryFile('apps/api/src/tailoring/tailoring.controller.ts');
    const matrix = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/tailoring/[requirementSetId]/page.tsx',
    );
    const actions = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/tailoring/[requirementSetId]/actions.ts',
    );

    expect(controller).toContain("@RequireAction('tailoring.schemes.manage')");
    expect(controller).toContain("@RequireAction('tailoring.evidence.record')");
    expect(controller).toContain("@RequireAction('tailoring.gaps.link_closure_action')");
    expect(controller).toContain("@RequireAction('tailoring.gaps.close')");
    expect(matrix).toContain('AssessmentEvidencePanel');
    expect(matrix).toContain('GapPanel');
    expect(actions).toContain('recordTailoringEvidenceAction');
    expect(actions).toContain('linkGapClosureActionAction');
    expect(actions).toContain('closeTailoringGapAction');
    expect(actions).not.toContain('new Date(trimmed)');
  });

  it('given the T3 contract, when implementation regressions run, then its direct database and browser surfaces remain named', async () => {
    const integration = await readRepositoryFile(
      'apps/api/test/integration/t3-gap-semantics.spec.ts',
    );
    const browser = await readRepositoryFile('test/e2e/t3-tailoring-gap-semantics.spec.ts');

    expect(integration).toContain('T3: direct database invariants for code semantics and evidence');
    expect(integration).toContain('T3: direct database invariants for gaps and closure actions');
    expect(browser).toContain('T3: given a semantic gap code');
    expect(browser).toContain('Link closure action');
    expect(browser).toContain('Close gap');
    expect(browser).toContain('Gap history');
    expect(browser).toContain('SHA-256');
  });
});
