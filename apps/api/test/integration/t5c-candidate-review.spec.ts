// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { controlledSourceFixture } from './controlled-source-fixture';

import { SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { ExtractionStore } from '../../src/tailoring/extraction.store';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

let prisma: PrismaService;
const createdDocumentIds: string[] = [];
const createdArtifactIds: string[] = [];
const createdRunIds: string[] = [];
const createdCandidateIds: string[] = [];
const createdDispositionIds: string[] = [];
const createdRequirementSetIds: string[] = [];
const createdPromotionIds: string[] = [];

function integrationAudit(): AuditService {
  return new AuditService(() => new Date('2026-08-06T12:00:00.000Z'), uuidv7);
}

async function seedSucceededRun() {
  const { revisionId, artifactId, originalSourceFileSha256, canonical, author } =
    await controlledSourceFixture(prisma, SOURCE);
  const runId = uuidv7();
  const candidateId = uuidv7();
  const fingerprint = shaFor(`fp-${runId}`);
  const verbatim = 'shall meet the threshold of 10 kPa';
  const byteStart = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
  const byteEnd = byteStart + Buffer.byteLength(verbatim, 'utf8');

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
      rulePackDigest: 'c'.repeat(64),
      analysisOptions: {},
      providerKind: 'FAKE',
      state: 'RUNNING',
      requestedByPersonId: actorPersonId,
      requestedSessionId: author.sessionId,
    },
  });

  createdCandidateIds.push(candidateId);
  await prisma.requirementCandidate.create({
    data: {
      id: candidateId,
      organizationId,
      extractionRunId: runId,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: verbatim,
      byteStart,
      byteEnd,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: shaFor(candidateId),
    },
  });

  await prisma.extractionRun.update({
    where: { id: runId },
    data: {
      state: 'SUCCEEDED',
      candidateSetDigest: shaFor(runId),
      completedAt: new Date(),
    },
  });

  return {
    runId,
    candidateId,
    revisionId,
    artifactId,
    verbatim,
    byteStart,
    byteEnd,
    canonical,
  };
}

function shaFor(seed: string): string {
  // Deterministic 64-hex for uniqueness constraints in synthetic tests.
  return Buffer.from(seed.padEnd(32, '0')).toString('hex').slice(0, 64).padEnd(64, '0');
}

beforeAll(async () => {
  prisma = new PrismaService();
  await prisma.$connect();
});

afterAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotion_links DISABLE TRIGGER extraction_promotion_links_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_promotions DISABLE TRIGGER extraction_promotions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidate_dispositions DISABLE TRIGGER requirement_candidate_dispositions_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE requirement_candidates DISABLE TRIGGER requirement_candidates_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE extraction_runs DISABLE TRIGGER extraction_runs_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE canonical_source_artifacts DISABLE TRIGGER canonical_source_artifacts_no_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE source_requirements DISABLE TRIGGER source_requirements_no_delete',
    );

    if (createdPromotionIds.length > 0 || createdRunIds.length > 0) {
      await tx.extractionPromotionLink.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
      await tx.extractionPromotion.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
    }
    if (createdRequirementSetIds.length > 0) {
      await tx.sourceRequirement.deleteMany({
        where: { organizationId, requirementSetId: { in: createdRequirementSetIds } },
      });
      // requirement_sets has no blanket no-delete trigger; delete by primary key.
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
  });
  await prisma.$disconnect();
});

describe('T5c: direct-write disposition and promotion invariants', () => {
  it('refuses candidate UPDATE/DELETE and disposition UPDATE/DELETE', async () => {
    const seeded = await seedSucceededRun();
    const dispositionId = uuidv7();
    createdDispositionIds.push(dispositionId);

    await prisma.requirementCandidateDisposition.create({
      data: {
        id: dispositionId,
        organizationId,
        requirementCandidateId: seeded.candidateId,
        kind: 'ACCEPT',
        disposedByPersonId: actorPersonId,
      },
    });

    await expect(
      prisma.requirementCandidate.update({
        where: { id: seeded.candidateId },
        data: { claimedVerbatimText: 'rewritten wording must never stick' },
      }),
    ).rejects.toThrow(/append-only|rejects|mutation/i);

    await expect(
      prisma.requirementCandidate.delete({ where: { id: seeded.candidateId } }),
    ).rejects.toThrow(/append-only|rejects|mutation/i);

    await expect(
      prisma.requirementCandidateDisposition.update({
        where: { id: dispositionId },
        data: { reason: 'cannot rewrite disposition' },
      }),
    ).rejects.toThrow(/append-only|rejects|mutation/i);

    await expect(
      prisma.requirementCandidateDisposition.delete({ where: { id: dispositionId } }),
    ).rejects.toThrow(/append-only|rejects|mutation/i);
  });

  it('refuses REJECT without reason and requires rederived text for corrected spans', async () => {
    const seeded = await seedSucceededRun();

    await expect(
      prisma.requirementCandidateDisposition.create({
        data: {
          id: uuidv7(),
          organizationId,
          requirementCandidateId: seeded.candidateId,
          kind: 'REJECT',
          reason: null,
          disposedByPersonId: actorPersonId,
        },
      }),
    ).rejects.toThrow(/reject|reason|check/i);

    await expect(
      prisma.requirementCandidateDisposition.create({
        data: {
          id: uuidv7(),
          organizationId,
          requirementCandidateId: seeded.candidateId,
          kind: 'EDIT',
          selectedByteStart: seeded.byteStart,
          selectedByteEnd: seeded.byteEnd,
          rederivedVerbatimText: null,
          disposedByPersonId: actorPersonId,
        },
      }),
    ).rejects.toThrow(/span_rederived|check/i);

    const dispositionId = uuidv7();
    createdDispositionIds.push(dispositionId);
    await prisma.requirementCandidateDisposition.create({
      data: {
        id: dispositionId,
        organizationId,
        requirementCandidateId: seeded.candidateId,
        kind: 'EDIT',
        selectedByteStart: seeded.byteStart,
        selectedByteEnd: seeded.byteEnd,
        rederivedVerbatimText: seeded.verbatim,
        disposedByPersonId: actorPersonId,
      },
    });
  });

  it('allows HUMAN_ENTERED only on SUCCEEDED and freezes dispositions after PROMOTED', async () => {
    const seeded = await seedSucceededRun();
    const humanId = uuidv7();
    createdCandidateIds.push(humanId);

    await prisma.requirementCandidate.create({
      data: {
        id: humanId,
        organizationId,
        extractionRunId: seeded.runId,
        ordinal: 1,
        candidateOrigin: 'HUMAN_ENTERED',
        claimedSourceTag: 'H-1',
        claimedVerbatimText: seeded.verbatim,
        byteStart: seeded.byteStart,
        byteEnd: seeded.byteEnd,
        sourceModality: 'shall',
        parentSourceTag: null,
        locatorPage: null,
        locatorSection: null,
        locatorAdditional: {},
        confidence: 0,
        candidateDigest: shaFor(humanId),
      },
    });

    const acceptModel = uuidv7();
    const acceptHuman = uuidv7();
    createdDispositionIds.push(acceptModel, acceptHuman);
    await prisma.requirementCandidateDisposition.create({
      data: {
        id: acceptModel,
        organizationId,
        requirementCandidateId: seeded.candidateId,
        kind: 'ACCEPT',
        disposedByPersonId: actorPersonId,
      },
    });
    await prisma.requirementCandidateDisposition.create({
      data: {
        id: acceptHuman,
        organizationId,
        requirementCandidateId: humanId,
        kind: 'ACCEPT',
        disposedByPersonId: actorPersonId,
      },
    });

    // SUCCEEDED → PROMOTED is the only post-success state flip.
    const promoted = await new ExtractionStore(prisma, integrationAudit()).promoteRun({
      organizationId,
      extractionRunId: seeded.runId,
      actorPersonId,
      actorSessionId: null,
    });
    expect(promoted.kind).toBe('PROMOTED');
    if (promoted.kind === 'PROMOTED') {
      createdRequirementSetIds.push(promoted.requirementSetId);
      createdPromotionIds.push(promoted.promotion.id);
    }

    await expect(
      prisma.requirementCandidateDisposition.create({
        data: {
          id: uuidv7(),
          organizationId,
          requirementCandidateId: seeded.candidateId,
          kind: 'ACCEPT',
          disposedByPersonId: actorPersonId,
        },
      }),
    ).rejects.toThrow(/SUCCEEDED|promoted|reviewable/i);

    await expect(
      prisma.requirementCandidate.create({
        data: {
          id: uuidv7(),
          organizationId,
          extractionRunId: seeded.runId,
          ordinal: 2,
          candidateOrigin: 'HUMAN_ENTERED',
          claimedSourceTag: 'H-2',
          claimedVerbatimText: seeded.verbatim,
          byteStart: seeded.byteStart,
          byteEnd: seeded.byteEnd,
          confidence: 0,
          candidateDigest: shaFor(`${seeded.runId}-late`),
          locatorAdditional: {},
        },
      }),
    ).rejects.toThrow(/HUMAN_ENTERED|SUCCEEDED|promoted/i);

    await expect(
      prisma.extractionRun.update({
        where: { id: seeded.runId },
        data: { state: 'SUCCEEDED' },
      }),
    ).rejects.toThrow(/promoted|rejects|mutation/i);
  });

  it('locks the reviewed set so a concurrent disposition cannot race promotion', async () => {
    const seeded = await seedSucceededRun();
    const dispositionId = uuidv7();
    createdDispositionIds.push(dispositionId);
    await prisma.requirementCandidateDisposition.create({
      data: {
        id: dispositionId,
        organizationId,
        requirementCandidateId: seeded.candidateId,
        kind: 'ACCEPT',
        disposedByPersonId: actorPersonId,
      },
    });

    const store = new ExtractionStore(prisma, integrationAudit());

    // Hold the extraction-run row lock the same way promote does, then start a
    // disposition that must wait on FOR UPDATE. After promotion commits as
    // PROMOTED, the waiting disposition must refuse rather than mutate lineage.
    let releaseLock: (() => void) | undefined;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    const lockPromise = prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        SELECT extraction_run_id
          FROM extraction_runs
         WHERE organization_id = ${organizationId}::uuid
           AND extraction_run_id = ${seeded.runId}::uuid
         FOR UPDATE
      `;
      // Signal that the lock is held, then wait until promote has been started
      // and we intentionally release after a brief race window.
      const signal = releaseLock;
      if (signal) {
        signal();
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    });

    await lockHeld;

    const dispositionRace = store.recordDisposition({
      organizationId,
      requirementCandidateId: seeded.candidateId,
      kind: 'EDIT',
      selectedByteStart: null,
      selectedByteEnd: null,
      sourceTag: 'RACE-TAG',
      sourceModality: null,
      parentSourceTag: null,
      locator: null,
      reason: null,
      rederivedVerbatimText: null,
      actorPersonId: actorPersonId,
      actorSessionId: null,
    });

    // While the outer lock is held, promote will also wait; release the outer
    // lock by letting the 250ms sleep finish, then race promote vs disposition.
    await lockPromise;

    const [promoteResult, dispositionResult] = await Promise.all([
      store.promoteRun({
        organizationId,
        extractionRunId: seeded.runId,
        actorPersonId: actorPersonId,
        actorSessionId: null,
      }),
      dispositionRace,
    ]);

    // Exactly one authoritative promotion result; disposition either recorded
    // before promote took the lock, or refused after PROMOTED.
    expect(['PROMOTED', 'ALREADY_PROMOTED']).toContain(promoteResult.kind);
    if (promoteResult.kind === 'PROMOTED' || promoteResult.kind === 'ALREADY_PROMOTED') {
      createdRequirementSetIds.push(promoteResult.requirementSetId);
      createdPromotionIds.push(promoteResult.promotion.id);
    }

    if (dispositionResult.kind === 'RECORDED') {
      createdDispositionIds.push(dispositionResult.disposition.id);
      // If the disposition landed, it must have been before promote flipped the
      // run — re-promote is still a single set (idempotent).
      const second = await store.promoteRun({
        organizationId,
        extractionRunId: seeded.runId,
        actorPersonId: actorPersonId,
        actorSessionId: null,
      });
      expect(second.kind).toBe('ALREADY_PROMOTED');
      if (second.kind === 'ALREADY_PROMOTED') {
        expect(second.requirementSetId).toBe(
          promoteResult.kind === 'PROMOTED' || promoteResult.kind === 'ALREADY_PROMOTED'
            ? promoteResult.requirementSetId
            : '',
        );
      }
    } else {
      expect(dispositionResult.kind).toBe('RUN_NOT_REVIEWABLE');
      if (dispositionResult.kind === 'RUN_NOT_REVIEWABLE') {
        expect(dispositionResult.runState).toBe('PROMOTED');
      }
    }

    const promotions = await prisma.extractionPromotion.count({
      where: { organizationId, extractionRunId: seeded.runId },
    });
    expect(promotions).toBe(1);

    const run = await prisma.extractionRun.findFirstOrThrow({
      where: { organizationId, id: seeded.runId },
    });
    expect(run.state).toBe('PROMOTED');
  });

  it('promotes accepted candidates into SourceRequirement rows with lineage', async () => {
    const seeded = await seedSucceededRun();
    const dispositionId = uuidv7();
    createdDispositionIds.push(dispositionId);
    await prisma.requirementCandidateDisposition.create({
      data: {
        id: dispositionId,
        organizationId,
        requirementCandidateId: seeded.candidateId,
        kind: 'ACCEPT',
        disposedByPersonId: actorPersonId,
      },
    });

    const store = new ExtractionStore(prisma, integrationAudit());
    const first = await store.promoteRun({
      organizationId,
      extractionRunId: seeded.runId,
      actorPersonId: actorPersonId,
      actorSessionId: null,
    });
    expect(first.kind).toBe('PROMOTED');
    if (first.kind !== 'PROMOTED') {
      throw new Error('expected first promote to create the set');
    }
    createdRequirementSetIds.push(first.requirementSetId);
    createdPromotionIds.push(first.promotion.id);

    const requirements = await prisma.sourceRequirement.findMany({
      where: { organizationId, requirementSetId: first.requirementSetId },
    });
    expect(requirements).toHaveLength(1);
    expect(requirements[0]?.provenance).toBe('MODEL_EXTRACTED');
    expect(requirements[0]?.verbatimText).toBe(seeded.verbatim);

    const links = await prisma.extractionPromotionLink.findMany({
      where: { organizationId, extractionRunId: seeded.runId },
    });
    expect(links).toHaveLength(1);
    expect(links[0]?.requirementCandidateId).toBe(seeded.candidateId);
    expect(links[0]?.requirementCandidateDispositionId).toBe(dispositionId);

    const second = await store.promoteRun({
      organizationId,
      extractionRunId: seeded.runId,
      actorPersonId: actorPersonId,
      actorSessionId: null,
    });
    expect(second.kind).toBe('ALREADY_PROMOTED');
    if (second.kind === 'ALREADY_PROMOTED') {
      expect(second.requirementSetId).toBe(first.requirementSetId);
    }
  });
});
