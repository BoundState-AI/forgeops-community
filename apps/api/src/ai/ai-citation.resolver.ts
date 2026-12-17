// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type {
  AuthenticatedPrincipal,
  RetrievalCitation,
  RetrievalRecordKind,
} from '@forgeops/shared';
import type { PolicyAction } from '@forgeops/policy';

import { PrismaService } from '../infrastructure/database/prisma.service';
import { PolicyService } from '../policy/policy.service';

export const AI_CITATION_RESOLVER = Symbol('AI_CITATION_RESOLVER');

export type CitationResolution = 'AUTHORIZED' | 'DENIED' | 'STALE' | 'UNAVAILABLE';

export interface AiCitationResolver {
  resolveAndCheck(
    principal: AuthenticatedPrincipal,
    citation: RetrievalCitation,
  ): Promise<CitationResolution>;
}

@Injectable()
export class PrismaAiCitationResolver implements AiCitationResolver {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async resolveAndCheck(
    principal: AuthenticatedPrincipal,
    citation: RetrievalCitation,
  ): Promise<CitationResolution> {
    const decision = this.policy.decide({
      principal,
      action: actionFor(citation.recordKind),
      resource: { organizationId: principal.organizationId },
    });

    if (decision.effect !== 'ALLOW') {
      return decision.reason === 'policy-service-unavailable' ? 'UNAVAILABLE' : 'DENIED';
    }

    try {
      if (citation.recordKind === 'WORK_ITEM') {
        const [snapshot, workItem] = await Promise.all([
          this.prisma.workItemVersionSnapshot.findFirst({
            where: {
              id: citation.revisionId,
              organizationId: principal.organizationId,
              workItemId: citation.recordId,
            },
            select: { version: true },
          }),
          this.prisma.workItem.findFirst({
            where: { id: citation.recordId, organizationId: principal.organizationId },
            select: { version: true },
          }),
        ]);
        return snapshot && workItem?.version === snapshot.version ? 'AUTHORIZED' : 'STALE';
      }

      if (citation.recordKind === 'SOURCE_REQUIREMENT') {
        const requirement = await this.prisma.sourceRequirement.findFirst({
          where: {
            id: citation.recordId,
            organizationId: principal.organizationId,
            documentRevisionId: citation.revisionId,
          },
          select: { id: true },
        });
        return requirement ? 'AUTHORIZED' : 'STALE';
      }

      const [artifact, draft] = await Promise.all([
        this.prisma.narrativeDocumentArtifact.findFirst({
          where: {
            id: citation.revisionId,
            organizationId: principal.organizationId,
            narrativeDocumentDraftId: citation.recordId,
          },
          select: { version: true },
        }),
        this.prisma.narrativeDocumentDraft.findFirst({
          where: { id: citation.recordId, organizationId: principal.organizationId },
          select: { version: true },
        }),
      ]);
      return artifact && draft?.version === artifact.version ? 'AUTHORIZED' : 'STALE';
    } catch {
      return 'UNAVAILABLE';
    }
  }
}

export function actionFor(kind: RetrievalRecordKind): PolicyAction {
  switch (kind) {
    case 'WORK_ITEM':
      return 'work.item.read';
    case 'SOURCE_REQUIREMENT':
      return 'tailoring.requirements.read';
    case 'NARRATIVE_DOCUMENT':
      return 'tailoring.narrative_documents.read';
  }
}
