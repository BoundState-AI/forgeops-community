// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('D-0054: adjudication-session Phase 1 remains a controlled synthetic vertical', () => {
  it('documents the workflow in the community guide', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('SYN-T2-003');
    expect(plan).toMatch(/does \*\*not\*\* create\s+a\s+WorkItem/);
    expect(plan).toContain('three independently authoritative native judgments');
  });

  it('keeps a distinct generic session boundary instead of extending the legacy matrix row', async () => {
    const shared = await readRepositoryFile('packages/shared/src/adjudication.ts');
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');

    expect(shared).toContain('AdjudicationSessionSchema');
    expect(shared).toContain("'CONTRACT_DISPOSITION'");
    expect(shared).toContain("'EXECUTION_READINESS'");
    expect(shared).toContain("'RESPONSIBILITY_AUTHORITY'");
    expect(schema).toMatch(/model\s+AdjudicationSession\b/);
    expect(schema).toMatch(/model\s+RequirementJudgment\b/);
    expect(schema).toMatch(/model\s+AdvisorTurn\b/);
    expect(schema).toMatch(/model\s+ActionRecordConfirmationLink\b/);
  });

  it('makes direct database bypasses fail through the Phase 1 migration rules', async () => {
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260807210000_adjudication_session_phase1/migration.sql',
    );

    expect(migration).toContain('adjudication_sessions');
    expect(migration).toContain('session_claims');
    expect(migration).toContain('advisor_turns');
    expect(migration).toContain('requirement_judgments');
    expect(migration).toContain('action_record_confirmation_links');
    expect(migration).toContain('no_dual_contract_authority');
    expect(migration).toContain('append-only');
    expect(migration).toContain('activity_events');
  });

  it('uses a tenant-scoped, policy-protected API and never keeps a transaction open for the provider', async () => {
    const controller = await readRepositoryFile(
      'apps/api/src/adjudication/adjudication.controller.ts',
    );
    const service = await readRepositoryFile('apps/api/src/adjudication/adjudication.service.ts');
    const provider = await readRepositoryFile(
      'apps/api/src/tailoring/tailoring-assistant.provider.ts',
    );
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');

    expect(controller).toContain("@Controller('adjudication-sessions')");
    expect(controller).toContain("@RequireAction('adjudication.advisor.request')");
    expect(service).toContain("this.authorize(principal, 'adjudication.judgments.record')");
    expect(service.indexOf('await this.createQuestionRun')).toBeLessThan(
      service.indexOf('await this.ai.askAdjudicationQuestion'),
    );
    expect(provider).toContain('model: TERRA_HIGH_MODEL');
    expect(provider).toContain('store: false');
    expect(provider).toContain('reasoning: { effort: TERRA_HIGH_REASONING_LEVEL }');
    expect(policy).toContain("'adjudication.judgments.record'");
  });

  it('keeps the browser workbench visibly separate from model advice and immutable source text', async () => {
    const workbench = await readRepositoryFile(
      'apps/web/app/projects/[projectId]/adjudication-sessions/[sessionId]/session-workbench.tsx',
    );

    expect(workbench).toContain('adjudication-source-verbatim');
    expect(workbench).toContain('Advisor proposal · non-authoritative');
    expect(workbench).toContain('Confidence never authorizes acceptance');
    expect(workbench).toContain('adjudication-advisor-failure');
  });
});
