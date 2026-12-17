// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { controlledSourceFixture } from './controlled-source-fixture';

import { SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { ExtractionStore } from '../../src/tailoring/extraction.store';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

function shaFor(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

let prisma: PrismaService;
const createdDocumentIds: string[] = [];
const createdArtifactIds: string[] = [];
const createdRunIds: string[] = [];
const createdCandidateIds: string[] = [];
const createdDispositionIds: string[] = [];
const createdRequirementSetIds: string[] = [];
const createdPromotionIds: string[] = [];
const createdAttestationIds: string[] = [];

async function seedSucceededEmptyRun() {
  const { revisionId, artifactId, originalSourceFileSha256, canonical, author } =
    await controlledSourceFixture(prisma, SOURCE);
  const runId = uuidv7();
  const fingerprint = shaFor(`fp-empty-${runId}`);

  createdRunIds.push(runId);
  await prisma.extractionRun.create({
    data: {
      id: runId,
      organizationId,
      documentRevisionId: revisionId,
      canonicalSourceArtifactId: artifactId,
      originalSourceFileSha256,
      canonicalContentSha256: canonical.contentSha256,
      jobFingerprint: fingerprint,
      contractVersion: 'forgeops.oracle-extraction/v1',
      jobType: 'requirement_extraction',
      rulePackName: 'synthetic-rules',
      rulePackVersion: '1',
      rulePackDigest: shaFor('rules'),
      analysisOptions: {},
      providerKind: 'FAKE',
      externalJobId: `fake-${runId.slice(0, 8)}`,
      state: 'SUCCEEDED',
      candidateSetDigest: shaFor(`empty-${runId}`),
      requestedByPersonId: actorPersonId,
      requestedSessionId: author.sessionId,
      completedAt: new Date(),
    },
  });

  return { runId, revisionId, artifactId };
}

beforeAll(async () => {
  prisma = new PrismaService();
  await prisma.$connect();
});

afterAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'ALTER TABLE source_requirements DISABLE TRIGGER source_requirements_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE canonical_source_artifacts DISABLE TRIGGER canonical_source_artifacts_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_runs DISABLE TRIGGER extraction_runs_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidates DISABLE TRIGGER requirement_candidates_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidate_dispositions DISABLE TRIGGER requirement_candidate_dispositions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotions DISABLE TRIGGER extraction_promotions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotion_links DISABLE TRIGGER extraction_promotion_links_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_empty_attestations DISABLE TRIGGER extraction_empty_attestations_no_delete',
    );

    if (createdRunIds.length > 0) {
      await tx.extractionPromotionLink.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
      await tx.extractionPromotion.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
      await tx.extractionEmptyAttestation.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
    }
    if (createdRequirementSetIds.length > 0) {
      await tx.sourceRequirement.deleteMany({
        where: { organizationId, requirementSetId: { in: createdRequirementSetIds } },
      });
      await tx.requirementSet.deleteMany({
        where: { organizationId, id: { in: createdRequirementSetIds } },
      });
    }
    if (createdDispositionIds.length > 0 || createdCandidateIds.length > 0) {
      await tx.requirementCandidateDisposition.deleteMany({
        where: {
          organizationId,
          OR: [
            { id: { in: createdDispositionIds } },
            { requirementCandidateId: { in: createdCandidateIds } },
          ],
        },
      });
    }
    if (createdCandidateIds.length > 0 || createdRunIds.length > 0) {
      await tx.requirementCandidate.deleteMany({
        where: {
          organizationId,
          OR: [{ id: { in: createdCandidateIds } }, { extractionRunId: { in: createdRunIds } }],
        },
      });
    }
    if (createdRunIds.length > 0) {
      await tx.extractionRun.deleteMany({
        where: { organizationId, id: { in: createdRunIds } },
      });
    }
    if (createdArtifactIds.length > 0) {
      await tx.canonicalSourceArtifact.deleteMany({
        where: { organizationId, id: { in: createdArtifactIds } },
      });
    }
    if (createdDocumentIds.length > 0) {
      await tx.documentRevision.deleteMany({
        where: { organizationId, documentId: { in: createdDocumentIds } },
      });
      await tx.document.deleteMany({
        where: { organizationId, id: { in: createdDocumentIds } },
      });
    }

    await tx.$executeRawUnsafe(
      'ALTER TABLE source_requirements ENABLE TRIGGER source_requirements_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE canonical_source_artifacts ENABLE TRIGGER canonical_source_artifacts_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_runs ENABLE TRIGGER extraction_runs_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidates ENABLE TRIGGER requirement_candidates_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidate_dispositions ENABLE TRIGGER requirement_candidate_dispositions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotions ENABLE TRIGGER extraction_promotions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotion_links ENABLE TRIGGER extraction_promotion_links_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_empty_attestations ENABLE TRIGGER extraction_empty_attestations_no_delete',
    );
  });
  await prisma.$disconnect();
});

describe('T5b: empty-corpus attestation and empty promotion', () => {
  it('blocks empty promote without attestation, then attests and promotes zero lineage', async () => {
    const { runId } = await seedSucceededEmptyRun();
    const store = new ExtractionStore(
      prisma,
      new AuditService(() => new Date('2026-08-06T12:00:00.000Z'), uuidv7),
    );

    await expect(
      store.promoteRun({
        organizationId,
        extractionRunId: runId,
        actorPersonId,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'EMPTY_ATTESTATION_REQUIRED' });

    const attested = await store.attestEmptyRun({
      organizationId,
      extractionRunId: runId,
      rationale: 'Synthetic empty corpus for Track B integration proof.',
      actorPersonId,
      actorSessionId: null,
    });
    expect(attested.kind).toBe('ATTESTED');
    if (attested.kind === 'ATTESTED') {
      createdAttestationIds.push(attested.attestation.id);
    }

    const duplicate = await store.attestEmptyRun({
      organizationId,
      extractionRunId: runId,
      rationale: 'duplicate must not create a second row',
      actorPersonId,
      actorSessionId: null,
    });
    expect(duplicate.kind).toBe('ALREADY_ATTESTED');

    // Review writes freeze after attestation.
    const human = await store.addHumanCandidate({
      organizationId,
      extractionRunId: runId,
      proposal: {
        claimedSourceTag: 'H-1',
        claimedVerbatimText: 'shall meet the threshold of 10 kPa',
        byteStart: 10,
        byteEnd: 44,
        sourceModality: 'shall',
        parentSourceTag: null,
        locator: { page: 1, section: '4.1', additional: {} },
        confidence: 0,
      },
      actorPersonId,
      actorSessionId: null,
    });
    expect(human.kind).toBe('ATTESTED_TERMINAL');

    const promoted = await store.promoteRun({
      organizationId,
      extractionRunId: runId,
      actorPersonId,
      actorSessionId: null,
    });
    expect(promoted.kind).toBe('PROMOTED');
    if (promoted.kind !== 'PROMOTED') {
      return;
    }
    createdPromotionIds.push(promoted.promotion.id);
    createdRequirementSetIds.push(promoted.requirementSetId);
    expect(promoted.importedCount).toBe(0);
    expect(promoted.promotion.emptyAttestationId).not.toBeNull();

    const sourceRows = await prisma.sourceRequirement.count({
      where: { organizationId, requirementSetId: promoted.requirementSetId },
    });
    const links = await prisma.extractionPromotionLink.count({
      where: { organizationId, extractionRunId: runId },
    });
    expect(sourceRows).toBe(0);
    expect(links).toBe(0);

    const auditActions = await prisma.activityEvent.findMany({
      where: {
        organizationId,
        objectId: {
          in: [...(attested.kind === 'ATTESTED' ? [attested.attestation.id] : []), runId],
        },
      },
      select: { action: true, objectType: true },
      orderBy: { occurredAt: 'asc' },
    });
    expect(auditActions.some((e) => e.action === 'tailoring.extraction_runs.empty_attested')).toBe(
      true,
    );
    expect(auditActions.some((e) => e.action === 'tailoring.extraction_runs.promoted')).toBe(true);

    // Immutability of attestation
    if (attested.kind === 'ATTESTED') {
      await expect(
        prisma.extractionEmptyAttestation.update({
          where: { id: attested.attestation.id },
          data: { rationale: 'must not rewrite' },
        }),
      ).rejects.toThrow(/append-only|rejects|mutation/i);
    }

    // Idempotent re-promote
    const again = await store.promoteRun({
      organizationId,
      extractionRunId: runId,
      actorPersonId,
      actorSessionId: null,
    });
    expect(again.kind).toBe('ALREADY_PROMOTED');
  });

  it('refuses attestation on non-SUCCEEDED runs', async () => {
    const { revisionId, artifactId, originalSourceFileSha256, canonical, author } =
      await controlledSourceFixture(prisma, SOURCE);
    const runId = uuidv7();
    createdRunIds.push(runId);
    await prisma.extractionRun.create({
      data: {
        id: runId,
        organizationId,
        documentRevisionId: revisionId,
        canonicalSourceArtifactId: artifactId,
        originalSourceFileSha256,
        canonicalContentSha256: canonical.contentSha256,
        jobFingerprint: shaFor(`fp-failed-${runId}`),
        contractVersion: 'forgeops.oracle-extraction/v1',
        jobType: 'requirement_extraction',
        rulePackName: 'synthetic-rules',
        rulePackVersion: '1',
        rulePackDigest: shaFor('rules'),
        analysisOptions: {},
        providerKind: 'FAKE',
        state: 'FAILED',
        failureCode: 'PROVIDER_REJECTED',
        requestedByPersonId: actorPersonId,
        requestedSessionId: author.sessionId,
        completedAt: new Date(),
      },
    });

    const store = new ExtractionStore(
      prisma,
      new AuditService(() => new Date('2026-08-06T12:00:00.000Z'), uuidv7),
    );
    await expect(
      store.attestEmptyRun({
        organizationId,
        extractionRunId: runId,
        rationale: 'cannot attest failed run',
        actorPersonId,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RUN_NOT_ATTESTABLE', runState: 'FAILED' });
  });
});
