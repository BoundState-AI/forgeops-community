// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

async function repositoryFile(path: string): Promise<string> {
  return readFile(join(process.cwd(), path), 'utf8');
}

describe('M3.4: suggestions appear as proposals and confirm with provenance', () => {
  it('Given generation, When AI module is inspected, Then no authoritative relationship write path exists', async () => {
    const [interactionStore, relationshipsService, suggestions] = await Promise.all([
      repositoryFile('apps/api/src/ai/prisma-ai-interaction.store.ts'),
      repositoryFile('apps/api/src/relationships/relationships.service.ts'),
      repositoryFile('apps/api/src/ai/suggestions-ai.service.ts'),
    ]);
    expect(interactionStore).toContain('recordRelationshipProposals');
    expect(interactionStore).not.toContain('relationship.create');
    expect(relationshipsService).toContain('createFromValidatedAiSuggestion');
    expect(relationshipsService).toContain('originatingAiProposalId');
    expect(relationshipsService).toContain('editedPayload?.rationale');
    expect(relationshipsService).not.toContain('AI_INTERACTION_STORE');
    expect(suggestions).toContain('async accept(');
    expect(suggestions).toContain('authorized candidate set');
    expect(suggestions).toContain('DUPLICATE_WORK');
    expect(suggestions).toContain('LIKELY_REVIEWER');
    expect(suggestions).toContain('AFFECTED_DOCUMENT');
    expect(suggestions).toContain('RELATED_PRIOR_DECISION');
    expect(suggestions).toContain('POSSIBLE_RESOURCE_CONFLICT');
  });

  it('Given acceptance or rejection, When disposition races occur, Then PostgreSQL serializes one immutable human outcome', async () => {
    const migration = await repositoryFile(
      'apps/api/prisma/migrations/20260816140000_m3_4_suggestions_operational_analysis/migration.sql',
    );
    expect(migration).toContain('relationships_validate_ai_provenance');
    expect(migration).toContain('Relationship AI proposal citation is stale');
    expect(migration).toContain('Relationship does not match its immutable AI proposal');
    expect(migration).toContain("citation_kind = 'DECISION'");
    expect(migration).toContain('relationships_org_ai_proposal_unique');
    expect(migration).toContain('RELATIONSHIP_SUGGESTION');
    expect(migration).not.toContain('OPERATIONAL_ANALYSIS');
    expect(migration).toContain('FOR UPDATE');
  });
});

describe('M3.4: no analysis metric exists without clickable source records', () => {
  it('Given architecture, When analysis module is inspected, Then it uses public services not foreign Prisma stores', async () => {
    const [service, moduleFile, aiModule, reviewPage] = await Promise.all([
      repositoryFile('apps/api/src/operational-analysis/operational-analysis.service.ts'),
      repositoryFile('apps/api/src/operational-analysis/operational-analysis.module.ts'),
      repositoryFile('apps/api/src/ai/ai.module.ts'),
      repositoryFile('apps/web/app/document-reviews/page.tsx'),
    ]);
    expect(service).toContain('WorkService');
    expect(service).toContain('RelationshipsService');
    expect(service).toContain('DocumentReviewService');
    expect(service).toContain('openPath');
    expect(service).not.toContain('PrismaService');
    expect(moduleFile).toContain('WorkModule');
    expect(moduleFile).toContain('RelationshipsModule');
    expect(aiModule).not.toContain('OperationalAnalysis');
    expect(service).toContain('/document-reviews#review-');
    expect(reviewPage).toContain('id={`review-${review.id}`}');
  });

  it('Given manager dashboard, When page is inspected, Then operational analysis is rendered with source links', async () => {
    const [page, api, pageSpec] = await Promise.all([
      repositoryFile('apps/web/app/work/dashboard/page.tsx'),
      repositoryFile('apps/web/lib/forgeops-api.ts'),
      repositoryFile('apps/web/app/work/dashboard/page.spec.ts'),
    ]);
    expect(api).toContain('fetchOperationalAnalysis');
    expect(api).toContain('/analysis/operational');
    expect(page).toContain('fetchOperationalAnalysis');
    expect(page).toContain('source.openPath');
    expect(page).toContain('operational-analysis');
    expect(pageSpec).toContain('openable source links');
  });
});
