// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { AuthenticatedPrincipal, RetrievalResult } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AiCitationResolver } from '../../apps/api/src/ai/ai-citation.resolver';
import type { AiInteractionStore } from '../../apps/api/src/ai/ai-interaction.store';
import type { AiProviderGateway } from '../../apps/api/src/ai/ai-provider.gateway';
import type { AiRetrievalService } from '../../apps/api/src/ai/ai-retrieval.service';
import { ConversationalAiService } from '../../apps/api/src/ai/conversational-ai.service';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const WORK_ID = '0190f000-0000-7000-8000-000000000004';
const REVISION_ID = '0190f000-0000-7000-8000-000000000005';

const principal: AuthenticatedPrincipal = {
  organizationId: ORGANIZATION_ID,
  personId: PERSON_ID,
  sessionId: SESSION_ID,
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const assignedResult: RetrievalResult = {
  organizationId: ORGANIZATION_ID,
  availability: 'READY',
  disclaimer: 'Results are limited to your authorized data.',
  limit: 50,
  offset: 0,
  total: 1,
  hasMore: false,
  items: [
    {
      recordKind: 'WORK_ITEM',
      recordId: WORK_ID,
      revisionId: REVISION_ID,
      displayId: 'WORK-000001',
      title: 'Synthetic assigned evidence follow-up',
      snippet: 'State: OPEN',
      rank: 1,
    },
  ],
  citations: [{ recordKind: 'WORK_ITEM', recordId: WORK_ID, revisionId: REVISION_ID }],
};

async function repositoryFile(path: string): Promise<string> {
  return readFile(join(process.cwd(), path), 'utf8');
}

describe('M3.3: conversational retrieval and proposal-only drafting', () => {
  it('Given linked work assigned to the caller, When asked what is waiting on me, Then the answer contains only cited authoritative facts', async () => {
    const retrieval = { retrieve: vi.fn().mockResolvedValue(assignedResult) };
    const gateway = { answerConversation: vi.fn(), draftDecision: vi.fn() };
    const interactions = {
      createRun: vi.fn(),
      recordAnswer: vi.fn(),
      recordDecisionProposal: vi.fn(),
      loadDecisionProposal: vi.fn(),
      rejectDecisionProposal: vi.fn(),
    };
    const service = new ConversationalAiService(
      retrieval as unknown as AiRetrievalService,
      gateway as unknown as AiProviderGateway,
      interactions as unknown as AiInteractionStore,
      { resolveAndCheck: vi.fn() } as unknown as AiCitationResolver,
    );

    await expect(service.answer(principal, { q: "What's waiting on me?" })).resolves.toEqual({
      queryClass: 'WHAT_IS_WAITING_ON_ME',
      claims: [
        {
          category: 'AUTHORITATIVE_FACT',
          text: 'WORK-000001: Synthetic assigned evidence follow-up is assigned to you and remains open.',
          citations: assignedResult.citations,
        },
      ],
      citations: assignedResult.citations,
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      aiExecutionRecordId: null,
    });
    expect(retrieval.retrieve).toHaveBeenCalledWith(
      principal,
      expect.objectContaining({ kinds: ['WORK_ITEM'], workAssignment: 'CALLER' }),
    );
    expect(gateway.answerConversation).not.toHaveBeenCalled();
  });

  it('Given a generated decision draft, When no human accepts it, Then no authoritative decision write path exists in the AI module', async () => {
    const [interactionStore, decisionService] = await Promise.all([
      repositoryFile('apps/api/src/ai/prisma-ai-interaction.store.ts'),
      repositoryFile('apps/api/src/decisions/decisions.service.ts'),
    ]);

    expect(interactionStore).toContain('aiDraftProposal.create');
    expect(interactionStore).not.toContain('decisionRevision.create');
    expect(interactionStore).not.toContain('decision.create');
    expect(decisionService).toContain('acceptAiDraftProposal');
    expect(decisionService).toContain('originatingAiExecutionRecordId');
    expect(decisionService).toContain('originatingAiProposalId');
  });

  it('Given acceptance or rejection, When disposition races occur, Then PostgreSQL serializes one immutable human outcome', async () => {
    const migration = await repositoryFile(
      'apps/api/prisma/migrations/20260816120000_m3_3_conversational_retrieval_drafting/migration.sql',
    );

    expect(migration).toContain('FOR UPDATE');
    expect(migration).toContain('decision_revisions_validate_ai_provenance');
    expect(migration).toContain('ai_draft_proposal_rejections_validate_disposition');
    expect(migration).toContain('decision_revisions_org_ai_proposal_unique');
    expect(migration).toContain('jsonb_array_elements(proposal_citations)');
    expect(migration).toContain('FOR SHARE OF current_work, cited_snapshot');
    expect(migration).toContain('FOR SHARE OF current_draft, cited_artifact');
    expect(migration).toContain('DecisionRevision AI proposal citation is stale');
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON "ai_draft_proposals"');
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON "ai_draft_proposal_rejections"');
  });

  it('Given a feature module, When architecture gates run, Then only the narrow proposal validator crosses the AI boundary', async () => {
    const [dependencyCruiser, semgrep, decisions] = await Promise.all([
      repositoryFile('.dependency-cruiser.cjs'),
      repositoryFile('quality/semgrep.yml'),
      repositoryFile('apps/api/src/decisions/decisions.service.ts'),
    ]);

    expect(dependencyCruiser).toContain('ai-interaction-internals-private-to-ai-module');
    expect(semgrep).toContain('forgeops-no-raw-ai-interaction-internals-outside-ai-module');
    expect(decisions).toContain("from '../ai/ai-proposal.validator'");
    expect(decisions).not.toContain('ai-interaction.store');
    expect(decisions).not.toContain('ai-citation.resolver');
  });
});
