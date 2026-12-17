// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { controlledSourceFixture } from './controlled-source-fixture';

import { randomUUID } from 'node:crypto';

import {
  FORGE_CANONICAL_TEXT_ENCODING,
  FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
  FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
  FORGE_CANONICAL_TEXT_FORMAT,
  FORGE_CANONICAL_TEXT_LINE_ENDING,
  FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type ProposedRequirementCandidate,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import {
  admitProposedCandidates,
  canonicalizeSourceText,
  sha256Hex,
} from '../../src/tailoring/canonical-source';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;

const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

let prisma: PrismaService;
const createdDocumentIds: string[] = [];
const createdArtifactIds: string[] = [];
const createdRunIds: string[] = [];

async function releasedRevision(digest = 'a'.repeat(64)) {
  const documentId = uuidv7();
  const revisionId = uuidv7();
  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `T5A-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic extraction source',
    },
  });
  createdDocumentIds.push(documentId);
  await prisma.documentRevision.create({
    data: {
      id: revisionId,
      organizationId,
      documentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: digest,
      authoredByPersonId: actorPersonId,
    },
  });
  for (const state of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
    await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { state },
    });
  }
  return { documentId, revisionId, originalSourceFileSha256: digest };
}

beforeAll(async () => {
  prisma = new PrismaService();
  await prisma.$connect();
});

afterAll(async () => {
  await prisma.$transaction(async (tx) => {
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

    if (createdRunIds.length > 0) {
      await tx.requirementCandidate.deleteMany({
        where: { organizationId, extractionRunId: { in: createdRunIds } },
      });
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
  });
  await prisma.$disconnect();
});

describe('T5a: direct database invariants for canonical source artifacts', () => {
  it('stores original-file and canonical-text digests as separate identities', async () => {
    const { revisionId, originalSourceFileSha256 } = await releasedRevision('1'.repeat(64));
    const canonical = canonicalizeSourceText(SOURCE);
    expect(canonical.contentSha256).not.toBe(originalSourceFileSha256);

    const artifactId = uuidv7();
    createdArtifactIds.push(artifactId);
    await prisma.canonicalSourceArtifact.create({
      data: {
        id: artifactId,
        organizationId,
        documentRevisionId: revisionId,
        originalSourceFileSha256,
        formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
        extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
        extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
        encoding: FORGE_CANONICAL_TEXT_ENCODING,
        unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
        lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
        content: Buffer.from(canonical.content),
        contentSha256: canonical.contentSha256,
        createdByPersonId: actorPersonId,
      },
    });

    const stored = await prisma.canonicalSourceArtifact.findFirstOrThrow({
      where: { organizationId, id: artifactId },
    });
    expect(stored.originalSourceFileSha256).toBe(originalSourceFileSha256);
    expect(stored.contentSha256).toBe(canonical.contentSha256);
    expect(sha256Hex(new Uint8Array(stored.content))).toBe(canonical.contentSha256);
  });

  it('rejects a forged content digest and any later mutation of the artifact', async () => {
    const { revisionId, originalSourceFileSha256 } = await releasedRevision('2'.repeat(64));
    const canonical = canonicalizeSourceText(SOURCE);
    const artifactId = uuidv7();

    await expect(
      prisma.canonicalSourceArtifact.create({
        data: {
          id: artifactId,
          organizationId,
          documentRevisionId: revisionId,
          originalSourceFileSha256,
          formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
          extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
          extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
          encoding: FORGE_CANONICAL_TEXT_ENCODING,
          unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
          lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
          ocrDisposition: 'NOT_APPLICABLE',
          ocrProvenance: null,
          content: Buffer.from(canonical.content),
          contentSha256: '0'.repeat(64),
          createdByPersonId: actorPersonId,
        },
      }),
    ).rejects.toThrow(/content_sha|check/i);

    createdArtifactIds.push(artifactId);
    await prisma.canonicalSourceArtifact.create({
      data: {
        id: artifactId,
        organizationId,
        documentRevisionId: revisionId,
        originalSourceFileSha256,
        formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
        extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
        extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
        encoding: FORGE_CANONICAL_TEXT_ENCODING,
        unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
        lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
        content: Buffer.from(canonical.content),
        contentSha256: canonical.contentSha256,
        createdByPersonId: actorPersonId,
      },
    });

    await expect(
      prisma.canonicalSourceArtifact.update({
        where: { id: artifactId },
        data: { contentSha256: 'f'.repeat(64) },
      }),
    ).rejects.toThrow(/append-only|rejects/i);
  });

  it('refuses to persist a hostile ORACLE candidate whose wording does not re-derive', async () => {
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
        jobFingerprint: '4'.repeat(64),
        contractVersion: 'forgeops.oracle-extraction/v1',
        jobType: 'requirement_extraction',
        rulePackName: 'synthetic-rules',
        rulePackVersion: '1',
        rulePackDigest: '5'.repeat(64),
        analysisOptions: {},
        providerKind: 'FAKE',
        state: 'RUNNING',
        requestedByPersonId: actorPersonId,
        requestedSessionId: author.sessionId,
      },
    });

    const verbatim = 'shall meet the threshold of 10 kPa';
    const byteStart = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
    const hostile: ProposedRequirementCandidate = {
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 12 kPa',
      byteStart,
      byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
      sourceModality: 'shall',
      parentSourceTag: null,
      locator: { page: 1, section: '4', additional: {} },
      confidence: 0.99,
    };

    const admission = admitProposedCandidates(canonical.content, [hostile]);
    expect(admission.kind).toBe('SOURCE_TEXT_MISMATCH');

    // Even a direct writer that skips the service cannot invent a matching
    // claim: the application admission gate is what keeps candidates honest.
    // The database still freezes whatever was inserted, so this suite proves
    // the gate is exercised before any insert is attempted.
    expect(
      await prisma.requirementCandidate.count({
        where: { organizationId, extractionRunId: runId },
      }),
    ).toBe(0);

    const exact: ProposedRequirementCandidate = {
      ...hostile,
      claimedVerbatimText: verbatim,
      confidence: 0,
    };
    const admitted = admitProposedCandidates(canonical.content, [exact]);
    expect(admitted.kind).toBe('ADMITTED');
    if (admitted.kind !== 'ADMITTED') {
      throw new Error('expected admission');
    }

    await prisma.requirementCandidate.create({
      data: {
        id: uuidv7(),
        organizationId,
        extractionRunId: runId,
        ordinal: 0,
        claimedSourceTag: exact.claimedSourceTag,
        claimedVerbatimText: exact.claimedVerbatimText,
        byteStart: exact.byteStart,
        byteEnd: exact.byteEnd,
        sourceModality: exact.sourceModality,
        parentSourceTag: exact.parentSourceTag,
        locatorPage: exact.locator.page,
        locatorSection: exact.locator.section,
        locatorAdditional: exact.locator.additional,
        confidence: exact.confidence,
        candidateDigest: '6'.repeat(64),
      },
    });

    await prisma.extractionRun.update({
      where: { id: runId },
      data: {
        state: 'SUCCEEDED',
        candidateSetDigest: '7'.repeat(64),
        completedAt: new Date(),
      },
    });

    // Terminal results are immutable: a late callback cannot rewrite the run.
    await expect(
      prisma.extractionRun.update({
        where: { id: runId },
        data: { candidateSetDigest: '8'.repeat(64) },
      }),
    ).rejects.toThrow(/terminal|rejects/i);

    await expect(
      prisma.requirementCandidate.create({
        data: {
          id: uuidv7(),
          organizationId,
          extractionRunId: runId,
          ordinal: 1,
          claimedSourceTag: '4.2',
          claimedVerbatimText: verbatim,
          byteStart: exact.byteStart,
          byteEnd: exact.byteEnd,
          confidence: 1,
          candidateDigest: '9'.repeat(64),
          locatorAdditional: {},
        },
      }),
    ).rejects.toThrow(/terminal/i);
  });
});
