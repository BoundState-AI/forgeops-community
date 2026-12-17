// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import {
  EngagementPackRevisionConfigurationSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';

/** The one deliberately unassessed row selected by D-0054. */
export const SYNTHETIC_ADJUDICATION_PHASE1_SOURCE_TAG = 'SYN-T2-003';
export const SYNTHETIC_ADJUDICATION_PHASE1_PACK_NAME = 'Synthetic Phase 1 adjudication pack';

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        // The database hashes canonical JSON with UTF-8 byte ordering. Locale
        // collation is process-dependent, so it cannot be a provenance hash.
        .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
        .map(([key, child]) => [key, canonicalizeJson(child)]),
    );
  }
  return value;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalizeJson(value)), 'utf8')
    .digest('hex');
}

function assertFixture(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`Synthetic adjudication Phase 1 fixture conflict: ${message}`);
  }
}

/**
 * Server-only fixture bootstrapper. It creates configuration only: the actual
 * session starts through the API and therefore still proves normal tenant,
 * policy, provenance, and audit enforcement. No legacy tailoring assessment is
 * created for SYN-T2-003.
 */
export class AdjudicationDemoFixtureService {
  constructor(
    private readonly database: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async seed(): Promise<void> {
    const requirement = await this.database.sourceRequirement.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        sourceTag: SYNTHETIC_ADJUDICATION_PHASE1_SOURCE_TAG,
      },
    });
    assertFixture(
      requirement !== null,
      'the selected unassessed synthetic requirement is missing.',
    );

    const existingAssessment = await this.database.tailoringAssessment.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceRequirementId: requirement.id,
        supersededAt: null,
      },
      select: { id: true },
    });
    assertFixture(
      existingAssessment === null,
      'SYN-T2-003 must remain without a legacy tailoring assessment for the Phase 1 vertical.',
    );

    const scheme = await this.database.tailoringScheme.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        isActive: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    assertFixture(scheme !== null, 'the synthetic active tailoring scheme is missing.');

    const configuration = EngagementPackRevisionConfigurationSchema.parse({
      tailoringSchemeId: scheme.id,
      // The fixture's selected source is configuration data on the immutable
      // revision. No route, UI, or generic service names SYN-T2-003.
      sourceRequirementIds: [requirement.id],
      terminology: {
        adjudication: 'Synthetic controlled adjudication',
        authority: 'Human judgment only',
      },
      readinessMappings: [
        {
          id: 'synthetic-unready',
          label: 'Synthetic evidence pending',
          definition:
            'Implementation, verification, or evidence facts remain incomplete and require a human-owned follow-up.',
          implementationFacts: ['NOT_STARTED', 'IN_PROGRESS'],
          verificationFacts: ['NOT_STARTED', 'PLANNED'],
          evidenceFacts: ['NOT_COLLECTED', 'COLLECTED'],
          requiresLifecycleTrigger: false,
          requiresOpenAction: true,
        },
        {
          id: 'synthetic-ready',
          label: 'Synthetic evidence accepted',
          definition:
            'Implementation, verification, and evidence facts are complete under the selected synthetic pack.',
          implementationFacts: ['IMPLEMENTED', 'NOT_REQUIRED'],
          verificationFacts: ['VERIFIED', 'NOT_REQUIRED'],
          evidenceFacts: ['ACCEPTED', 'NOT_REQUIRED'],
          requiresLifecycleTrigger: false,
          requiresOpenAction: false,
        },
      ],
      responsibilityRoleNames: ['Human adjudicator', 'Synthetic quality reviewer'],
      outputTemplateId: 'synthetic-adjudication-phase1',
    });
    const contentSha256 = sha256(configuration);
    const actor = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;

    const existingPack = await this.database.engagementPack.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        name: SYNTHETIC_ADJUDICATION_PHASE1_PACK_NAME,
      },
    });
    if (existingPack !== null) {
      const revision = await this.database.engagementPackRevision.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          engagementPackId: existingPack.id,
          revision: 1,
        },
      });
      assertFixture(revision !== null, 'the synthetic pack exists without its immutable revision.');
      assertFixture(
        revision.projectId === SYNTHETIC_PROJECT_ID &&
          revision.requirementSetId === requirement.requirementSetId &&
          revision.sourceDocumentRevisionId === requirement.documentRevisionId &&
          revision.contentSha256 === contentSha256 &&
          JSON.stringify(canonicalizeJson(revision.configuration)) ===
            JSON.stringify(canonicalizeJson(configuration)),
        'the existing synthetic pack revision differs from the Phase 1 fixture configuration.',
      );
      return;
    }

    await this.database.$transaction(async (transaction) => {
      const pack = await transaction.engagementPack.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          name: SYNTHETIC_ADJUDICATION_PHASE1_PACK_NAME,
          description:
            'Synthetic-only engagement-pack fixture for the generic Phase 1 adjudication vertical.',
          createdByPersonId: actor.personId,
          createdSessionId: null,
        },
      });
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: actor.personId,
        actorSessionId: null,
        action: 'adjudication.engagement_pack.created',
        objectType: 'EngagementPack',
        objectId: pack.id,
        summary: 'Created the synthetic Phase 1 adjudication engagement pack.',
        details: { fixture: 'synthetic-adjudication-phase1', projectId: SYNTHETIC_PROJECT_ID },
      });
      const revision = await transaction.engagementPackRevision.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          engagementPackId: pack.id,
          projectId: SYNTHETIC_PROJECT_ID,
          requirementSetId: requirement.requirementSetId,
          sourceDocumentRevisionId: requirement.documentRevisionId,
          revision: 1,
          configuration,
          contentSha256,
          supersedesEngagementPackRevisionId: null,
          createdByPersonId: actor.personId,
          createdSessionId: null,
        },
      });
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: actor.personId,
        actorSessionId: null,
        action: 'adjudication.engagement_pack_revision.created',
        objectType: 'EngagementPackRevision',
        objectId: revision.id,
        summary: 'Created the immutable synthetic Phase 1 engagement-pack revision.',
        details: {
          fixture: 'synthetic-adjudication-phase1',
          engagementPackId: pack.id,
          contentSha256,
        },
      });
    });
  }
}
