// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { controlledSourceFixture } from './controlled-source-fixture';

import { createHash } from 'node:crypto';

import { SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { ExtractionStore } from '../../src/tailoring/extraction.store';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

function shaFor(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function requiredId(value: string | null): string {
  if (value === null)
    throw new Error('The nonempty synthetic fixture requires its persisted identity.');
  return value;
}

function audit(): AuditService {
  return new AuditService(() => new Date('2026-08-06T15:00:00.000Z'), uuidv7);
}

interface SourceContext {
  author: { sessionId: string | null };
  documentId: string;
  revisionId: string;
  artifactId: string;
  originalSourceFileSha256: string;
  canonicalContentSha256: string;
  canonicalContent: string;
}

interface SucceededRun {
  runId: string;
  revisionId: string;
  originalSourceFileSha256: string;
  candidateId: string | null;
  candidateText: string;
  byteStart: number;
  byteEnd: number;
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

async function createSource(label: string): Promise<SourceContext> {
  return controlledSourceFixture(prisma, SOURCE + '\n' + label);
}

async function seedSucceededRun(
  label: string,
  source: SourceContext | null = null,
  empty = false,
): Promise<SucceededRun> {
  const context = source ?? (await createSource(label));
  const runId = uuidv7();
  const candidateId = empty ? null : uuidv7();
  const candidateText = 'shall meet the threshold of 10 kPa';
  const byteStart = Buffer.from(context.canonicalContent).indexOf(
    Buffer.from(candidateText, 'utf8'),
  );
  const byteEnd = byteStart + Buffer.byteLength(candidateText, 'utf8');

  await prisma.extractionRun.create({
    data: {
      id: runId,
      organizationId,
      documentRevisionId: context.revisionId,
      canonicalSourceArtifactId: context.artifactId,
      originalSourceFileSha256: context.originalSourceFileSha256,
      canonicalContentSha256: context.canonicalContentSha256,
      jobFingerprint: shaFor('t5cd-run-' + label + '-' + runId),
      contractVersion: 'forgeops.oracle-extraction/v1',
      jobType: 'requirement_extraction',
      rulePackName: 'synthetic-t5cd-rules',
      rulePackVersion: '1',
      rulePackDigest: shaFor('t5cd-rules'),
      analysisOptions: {},
      providerKind: 'FAKE',
      state: 'RUNNING',
      requestedByPersonId: actorPersonId,
      requestedSessionId: context.author.sessionId,
    },
  });
  createdRunIds.push(runId);
  if (candidateId !== null) {
    await prisma.requirementCandidate.create({
      data: {
        id: candidateId,
        organizationId,
        extractionRunId: runId,
        ordinal: 0,
        candidateOrigin: 'MODEL_EXTRACTED',
        claimedSourceTag: 'C-1',
        claimedVerbatimText: candidateText,
        byteStart,
        byteEnd,
        sourceModality: 'shall',
        parentSourceTag: null,
        locatorPage: 1,
        locatorSection: '4.1',
        locatorAdditional: {},
        confidence: 0,
        candidateDigest: shaFor('candidate-' + candidateId),
      },
    });
    createdCandidateIds.push(candidateId);
  }
  await prisma.extractionRun.update({
    where: { id: runId },
    data: {
      state: 'SUCCEEDED',
      candidateSetDigest: shaFor('candidate-set-' + runId),
      completedAt: new Date(),
    },
  });
  return {
    runId,
    revisionId: context.revisionId,
    originalSourceFileSha256: context.originalSourceFileSha256,
    candidateId,
    candidateText,
    byteStart,
    byteEnd,
  };
}

async function disposition(
  candidateId: string,
  kind: 'ACCEPT' | 'EDIT' | 'REJECT',
  reason: string | null = null,
): Promise<string> {
  const id = uuidv7();
  await prisma.requirementCandidateDisposition.create({
    data: {
      id,
      organizationId,
      requirementCandidateId: candidateId,
      kind,
      reason,
      disposedByPersonId: actorPersonId,
    },
  });
  createdDispositionIds.push(id);
  return id;
}

interface DirectPromotionOptions {
  run: SucceededRun;
  dispositionId?: string;
  linkCandidateId?: string;
  linkDispositionId?: string;
  linkSourceRequirementId?: string;
  promotionDocumentRevisionId?: string;
  ingestionOrigin?: 'STRUCTURED_IMPORT' | 'EXTRACTION_PROMOTION';
  emptyAttestationId?: string | null;
  includeSource?: boolean;
  includeLink?: boolean;
  promoteRun?: boolean;
  recordAudit?: boolean;
}

function rawPromotionSql(input: {
  promotionId: string;
  run: SucceededRun;
  requirementSetId: string;
  documentRevisionId: string;
  emptyAttestationId: string | null;
}): string {
  const emptyAttestation =
    input.emptyAttestationId === null ? 'NULL' : "'" + input.emptyAttestationId + "'::uuid";
  return [
    'INSERT INTO "extraction_promotions" (',
    '"extraction_promotion_id", "organization_id", "extraction_run_id", ',
    '"requirement_set_id", "document_revision_id", "empty_attestation_id", ',
    '"promoted_by_person_id", "promotion_fingerprint"',
    ') VALUES (',
    "'" + input.promotionId + "'::uuid, ",
    "'" + organizationId + "'::uuid, ",
    "'" + input.run.runId + "'::uuid, ",
    "'" + input.requirementSetId + "'::uuid, ",
    "'" + input.documentRevisionId + "'::uuid, ",
    emptyAttestation + ', ',
    "'" + actorPersonId + "'::uuid, ",
    "'" + shaFor('promotion-' + input.promotionId) + "'",
    ')',
  ].join('');
}

async function directPromotion(options: DirectPromotionOptions): Promise<{
  promotionId: string;
  requirementSetId: string;
  sourceRequirementId: string | null;
}> {
  const promotionId = uuidv7();
  const requirementSetId = uuidv7();
  const sourceRequirementId = options.includeSource === false ? null : uuidv7();
  const candidateId = options.linkCandidateId ?? options.run.candidateId;
  const dispositionId = options.linkDispositionId ?? options.dispositionId;
  const documentRevisionId = options.promotionDocumentRevisionId ?? options.run.revisionId;

  await prisma.$transaction(async (transaction) => {
    await transaction.requirementSet.create({
      data: {
        id: requirementSetId,
        organizationId,
        documentRevisionId: options.run.revisionId,
        sourceFileSha256: options.run.originalSourceFileSha256,
        sourceFileName: 'direct-' + promotionId + '.synthetic',
        ingestionOrigin: options.ingestionOrigin ?? 'EXTRACTION_PROMOTION',
        importedByPersonId: actorPersonId,
        requirementCount: sourceRequirementId === null ? 0 : 1,
      },
    });
    if (sourceRequirementId !== null) {
      await transaction.sourceRequirement.create({
        data: {
          id: sourceRequirementId,
          organizationId,
          requirementSetId,
          documentRevisionId: options.run.revisionId,
          sourceTag: 'C-1',
          verbatimText: options.run.candidateText,
          sourceModality: 'shall',
          locatorPage: 1,
          locatorSection: '4.1',
          locatorAdditional: {},
          parentId: null,
          ordinal: 0,
          provenance: 'MODEL_EXTRACTED',
        },
      });
    }
    // IDs and hashes are test-generated UUID/hex values, not request input.
    await transaction.$executeRawUnsafe(
      rawPromotionSql({
        promotionId,
        run: options.run,
        requirementSetId,
        documentRevisionId,
        emptyAttestationId: options.emptyAttestationId ?? null,
      }),
    );
    if (options.includeLink !== false && sourceRequirementId !== null) {
      if (candidateId === null || dispositionId === undefined) {
        throw new Error('nonempty direct promotion needs a candidate and disposition');
      }
      await transaction.extractionPromotionLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          extractionPromotionId: promotionId,
          extractionRunId: options.run.runId,
          requirementSetId,
          documentRevisionId,
          sourceRequirementId: options.linkSourceRequirementId ?? sourceRequirementId,
          requirementCandidateId: candidateId,
          requirementCandidateDispositionId: dispositionId,
        },
      });
    }
    if (options.promoteRun !== false) {
      await transaction.extractionRun.update({
        where: { id: options.run.runId },
        data: { state: 'PROMOTED' },
      });
    }
    if (options.recordAudit !== false) {
      await audit().record(transaction, {
        organizationId,
        actorPersonId,
        actorSessionId: null,
        action: 'tailoring.extraction_runs.promoted',
        objectType: 'ExtractionRun',
        objectId: options.run.runId,
        summary: 'Direct SQL promotion control',
        details: { promotionId, requirementSetId, directSql: true },
      });
    }
  });

  createdPromotionIds.push(promotionId);
  createdRequirementSetIds.push(requirementSetId);
  return { promotionId, requirementSetId, sourceRequirementId };
}

beforeAll(async () => {
  prisma = new PrismaService();
  await prisma.$connect();
});

afterAll(async () => {
  await prisma.$transaction(async (transaction) => {
    const disabled = [
      ['extraction_promotion_links', 'extraction_promotion_links_no_delete'],
      ['extraction_promotions', 'extraction_promotions_no_delete'],
      ['extraction_empty_attestations', 'extraction_empty_attestations_no_delete'],
      ['source_requirements', 'source_requirements_no_delete'],
      ['requirement_candidate_dispositions', 'requirement_candidate_dispositions_no_delete'],
      ['requirement_candidates', 'requirement_candidates_no_delete'],
      ['extraction_runs', 'extraction_runs_no_delete'],
      ['canonical_source_artifacts', 'canonical_source_artifacts_no_delete'],
      ['document_revisions', 'document_revisions_no_released_delete'],
    ];
    for (const [table, trigger] of disabled) {
      await transaction.$executeRawUnsafe('ALTER TABLE ' + table + ' DISABLE TRIGGER ' + trigger);
    }
    await transaction.extractionPromotionLink.deleteMany({
      where: { organizationId, extractionRunId: { in: createdRunIds } },
    });
    await transaction.extractionPromotion.deleteMany({
      where: { organizationId, extractionRunId: { in: createdRunIds } },
    });
    await transaction.extractionEmptyAttestation.deleteMany({
      where: { organizationId, extractionRunId: { in: createdRunIds } },
    });
    await transaction.sourceRequirement.deleteMany({
      where: { organizationId, requirementSetId: { in: createdRequirementSetIds } },
    });
    await transaction.requirementSet.deleteMany({
      where: { organizationId, id: { in: createdRequirementSetIds } },
    });
    await transaction.requirementCandidateDisposition.deleteMany({
      where: { organizationId, requirementCandidateId: { in: createdCandidateIds } },
    });
    await transaction.requirementCandidate.deleteMany({
      where: { organizationId, extractionRunId: { in: createdRunIds } },
    });
    await transaction.extractionRun.deleteMany({
      where: { organizationId, id: { in: createdRunIds } },
    });
    await transaction.canonicalSourceArtifact.deleteMany({
      where: { organizationId, id: { in: createdArtifactIds } },
    });
    await transaction.documentRevision.deleteMany({
      where: { organizationId, documentId: { in: createdDocumentIds } },
    });
    await transaction.document.deleteMany({
      where: { organizationId, id: { in: createdDocumentIds } },
    });
    for (const [table, trigger] of disabled) {
      await transaction.$executeRawUnsafe('ALTER TABLE ' + table + ' ENABLE TRIGGER ' + trigger);
    }
  });
  await prisma.$disconnect();
});

describe('T5 C/D: provenance and database-sealed promotion lineage', () => {
  it('preserves original source identity across deliberate extraction reruns and keeps structured imports content-idempotent', async () => {
    const source = await createSource('rerun');
    const firstRun = await seedSucceededRun('rerun-one', source);
    const secondRun = await seedSucceededRun('rerun-two', source);
    await disposition(requiredId(firstRun.candidateId), 'ACCEPT');
    await disposition(requiredId(secondRun.candidateId), 'ACCEPT');

    const store = new ExtractionStore(prisma, audit());
    const first = await store.promoteRun({
      organizationId,
      extractionRunId: firstRun.runId,
      actorPersonId,
      actorSessionId: null,
    });
    const second = await store.promoteRun({
      organizationId,
      extractionRunId: secondRun.runId,
      actorPersonId,
      actorSessionId: null,
    });
    expect(first.kind).toBe('PROMOTED');
    expect(second.kind).toBe('PROMOTED');
    if (first.kind !== 'PROMOTED' || second.kind !== 'PROMOTED') {
      throw new Error('deliberate reruns must promote independently');
    }
    createdPromotionIds.push(first.promotion.id, second.promotion.id);
    createdRequirementSetIds.push(first.requirementSetId, second.requirementSetId);
    expect(first.requirementSetId).not.toBe(second.requirementSetId);

    const promotedSets = await prisma.requirementSet.findMany({
      where: { organizationId, id: { in: [first.requirementSetId, second.requirementSetId] } },
      select: { id: true, sourceFileSha256: true, ingestionOrigin: true },
    });
    expect(promotedSets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.requirementSetId,
          sourceFileSha256: source.originalSourceFileSha256,
          ingestionOrigin: 'EXTRACTION_PROMOTION',
        }),
        expect.objectContaining({
          id: second.requirementSetId,
          sourceFileSha256: source.originalSourceFileSha256,
          ingestionOrigin: 'EXTRACTION_PROMOTION',
        }),
      ]),
    );
    expect(first.promotion.promotionFingerprint).not.toBe(source.originalSourceFileSha256);

    const structuredSetId = uuidv7();
    await prisma.requirementSet.create({
      data: {
        id: structuredSetId,
        organizationId,
        documentRevisionId: source.revisionId,
        sourceFileSha256: source.originalSourceFileSha256,
        sourceFileName: 'same-source.csv',
        importedByPersonId: actorPersonId,
        requirementCount: 0,
      },
    });
    createdRequirementSetIds.push(structuredSetId);
    await expect(
      new PrismaTailoringStore(prisma, audit()).findRequirementSetByFileHash(
        organizationId,
        source.revisionId,
        source.originalSourceFileSha256,
      ),
    ).resolves.toMatchObject({ id: structuredSetId });
    // The original file hash is also an authority for a structured import.
    // This direct SQL write must not be able to rewrite its identity after
    // the import has committed.
    await expect(
      prisma.$executeRaw`
        UPDATE "requirement_sets"
           SET "source_file_sha256" = ${shaFor('rewritten-structured-source-' + structuredSetId)}
         WHERE "requirement_set_id" = ${structuredSetId}
      `,
    ).rejects.toThrow(/append-only|immutable/i);
    await expect(
      prisma.requirementSet.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentRevisionId: source.revisionId,
          sourceFileSha256: source.originalSourceFileSha256,
          sourceFileName: 'duplicate-structured.csv',
          importedByPersonId: actorPersonId,
          requirementCount: 0,
        },
      }),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('accepts complete direct-SQL nonempty and empty promotion controls', async () => {
    const nonempty = await seedSucceededRun('direct-nonempty');
    const acceptedId = await disposition(requiredId(nonempty.candidateId), 'ACCEPT');
    const promoted = await directPromotion({ run: nonempty, dispositionId: acceptedId });
    const [promotion, link, requirement] = await Promise.all([
      prisma.extractionPromotion.findFirstOrThrow({
        where: { organizationId, id: promoted.promotionId },
      }),
      prisma.extractionPromotionLink.findFirstOrThrow({
        where: { organizationId, extractionPromotionId: promoted.promotionId },
      }),
      prisma.sourceRequirement.findFirstOrThrow({
        where: { organizationId, id: requiredId(promoted.sourceRequirementId) },
      }),
    ]);
    expect(promotion.documentRevisionId).toBe(nonempty.revisionId);
    expect(link.documentRevisionId).toBe(nonempty.revisionId);
    expect(link.requirementCandidateDispositionId).toBe(acceptedId);
    expect(requirement.requirementSetId).toBe(promoted.requirementSetId);

    // The seal is not merely an insert-time convention. A direct writer cannot
    // rewrite the promoted set's source identity, actor, count, or origin after
    // the promotion transaction has committed.
    await expect(
      prisma.requirementSet.update({
        where: { id: promoted.requirementSetId },
        data: { sourceFileSha256: shaFor('tampered-source-' + promoted.requirementSetId) },
      }),
    ).rejects.toThrow(/append-only|immutable|source provenance|ExtractionPromotion/i);
    await expect(
      prisma.requirementSet.update({
        where: { id: promoted.requirementSetId },
        data: { importedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId },
      }),
    ).rejects.toThrow(/append-only|immutable|source provenance|ExtractionPromotion/i);
    await expect(
      prisma.requirementSet.update({
        where: { id: promoted.requirementSetId },
        data: { requirementCount: 2 },
      }),
    ).rejects.toThrow(/append-only|immutable|requirement_count|SourceRequirement/i);
    await expect(
      prisma.requirementSet.update({
        where: { id: promoted.requirementSetId },
        data: { ingestionOrigin: 'STRUCTURED_IMPORT' },
      }),
    ).rejects.toThrow(
      /append-only|immutable|STRUCTURED_IMPORT|origin|source provenance|ExtractionPromotion/i,
    );

    const empty = await seedSucceededRun('direct-empty', null, true);
    const attested = await new ExtractionStore(prisma, audit()).attestEmptyRun({
      organizationId,
      extractionRunId: empty.runId,
      rationale: 'Synthetic direct SQL empty control.',
      actorPersonId,
      actorSessionId: null,
    });
    expect(attested.kind).toBe('ATTESTED');
    if (attested.kind !== 'ATTESTED') {
      throw new Error('expected a terminal empty attestation');
    }
    createdAttestationIds.push(attested.attestation.id);
    const emptyPromotion = await directPromotion({
      run: empty,
      emptyAttestationId: attested.attestation.id,
      includeSource: false,
      includeLink: false,
    });
    await expect(
      prisma.sourceRequirement.count({
        where: { organizationId, requirementSetId: emptyPromotion.requirementSetId },
      }),
    ).resolves.toBe(0);
    await expect(
      prisma.extractionPromotionLink.count({
        where: { organizationId, extractionPromotionId: emptyPromotion.promotionId },
      }),
    ).resolves.toBe(0);
  });

  it('rejects direct writes with wrong run, disposition, source requirement, or revision linkage', async () => {
    const primary = await seedSucceededRun('wrong-link-primary');
    const foreign = await seedSucceededRun('wrong-link-foreign');
    const primaryDisposition = await disposition(requiredId(primary.candidateId), 'ACCEPT');
    const foreignDisposition = await disposition(requiredId(foreign.candidateId), 'ACCEPT');

    await expect(
      directPromotion({
        run: primary,
        dispositionId: primaryDisposition,
        linkCandidateId: requiredId(foreign.candidateId),
        linkDispositionId: foreignDisposition,
      }),
    ).rejects.toThrow(/foreign key|constraint|candidate/i);
    await expect(
      directPromotion({
        run: primary,
        dispositionId: foreignDisposition,
      }),
    ).rejects.toThrow(/foreign key|constraint|disposition/i);

    const foreignSetId = uuidv7();
    const foreignRequirementId = uuidv7();
    await prisma.requirementSet.create({
      data: {
        id: foreignSetId,
        organizationId,
        documentRevisionId: primary.revisionId,
        sourceFileSha256: shaFor('foreign-set-' + foreignSetId),
        sourceFileName: 'foreign-source.csv',
        importedByPersonId: actorPersonId,
        requirementCount: 1,
      },
    });
    createdRequirementSetIds.push(foreignSetId);
    await prisma.sourceRequirement.create({
      data: {
        id: foreignRequirementId,
        organizationId,
        requirementSetId: foreignSetId,
        documentRevisionId: primary.revisionId,
        sourceTag: 'F-1',
        verbatimText: primary.candidateText,
        sourceModality: 'shall',
        locatorPage: 1,
        locatorSection: 'foreign',
        locatorAdditional: {},
        parentId: null,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
      },
    });
    await expect(
      directPromotion({
        run: primary,
        dispositionId: primaryDisposition,
        linkSourceRequirementId: foreignRequirementId,
      }),
    ).rejects.toThrow(/foreign key|constraint|source/i);
    await expect(
      directPromotion({
        run: primary,
        dispositionId: primaryDisposition,
        promotionDocumentRevisionId: foreign.revisionId,
      }),
    ).rejects.toThrow(/foreign key|constraint|revision/i);
  });

  it('rejects stale, orphaned, partial, mislabeled, and unaudited promotion attempts at commit', async () => {
    const stale = await seedSucceededRun('stale');
    const oldAccept = await disposition(requiredId(stale.candidateId), 'ACCEPT');
    await disposition(requiredId(stale.candidateId), 'REJECT', 'Later human review rejected it.');
    await expect(directPromotion({ run: stale, dispositionId: oldAccept })).rejects.toThrow(
      /latest|ACCEPT|EDIT|lineage/i,
    );

    const orphan = await seedSucceededRun('orphan');
    await expect(
      prisma.requirementSet.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentRevisionId: orphan.revisionId,
          sourceFileSha256: orphan.originalSourceFileSha256,
          sourceFileName: 'orphan-extraction.synthetic',
          ingestionOrigin: 'EXTRACTION_PROMOTION',
          importedByPersonId: actorPersonId,
          requirementCount: 0,
        },
      }),
    ).rejects.toThrow(/exactly one ExtractionPromotion|origin/i);

    const partial = await seedSucceededRun('partial');
    const partialDisposition = await disposition(requiredId(partial.candidateId), 'ACCEPT');
    await expect(
      directPromotion({ run: partial, dispositionId: partialDisposition, includeLink: false }),
    ).rejects.toThrow(/lineage|SourceRequirement|link/i);

    const mislabeled = await seedSucceededRun('mislabeled');
    const mislabeledDisposition = await disposition(requiredId(mislabeled.candidateId), 'ACCEPT');
    await expect(
      directPromotion({
        run: mislabeled,
        dispositionId: mislabeledDisposition,
        ingestionOrigin: 'STRUCTURED_IMPORT',
      }),
    ).rejects.toThrow(/STRUCTURED_IMPORT|origin|promotion/i);

    const unaudited = await seedSucceededRun('unaudited');
    const unauditedDisposition = await disposition(requiredId(unaudited.candidateId), 'ACCEPT');
    await expect(
      directPromotion({
        run: unaudited,
        dispositionId: unauditedDisposition,
        recordAudit: false,
      }),
    ).rejects.toThrow(/ActivityEvent|same transaction/i);
  });

  it('serializes terminal attestation and human-add writes on one extraction run', async () => {
    const empty = await seedSucceededRun('attestation-race', null, true);
    const store = new ExtractionStore(prisma, audit());
    const [attestation, human] = await Promise.all([
      store.attestEmptyRun({
        organizationId,
        extractionRunId: empty.runId,
        rationale: 'Concurrent attestation proof.',
        actorPersonId,
        actorSessionId: null,
      }),
      store.addHumanCandidate({
        organizationId,
        extractionRunId: empty.runId,
        proposal: {
          claimedSourceTag: 'H-RACE',
          claimedVerbatimText: empty.candidateText,
          byteStart: empty.byteStart,
          byteEnd: empty.byteEnd,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: 1, section: '4.1', additional: {} },
          confidence: 0,
        },
        actorPersonId,
        actorSessionId: null,
      }),
    ]);

    const storedAttestation = await prisma.extractionEmptyAttestation.findFirst({
      where: { organizationId, extractionRunId: empty.runId },
    });
    const humanCount = await prisma.requirementCandidate.count({
      where: { organizationId, extractionRunId: empty.runId },
    });
    if (attestation.kind === 'ATTESTED') {
      createdAttestationIds.push(attestation.attestation.id);
      expect(human.kind).toBe('ATTESTED_TERMINAL');
      expect(storedAttestation?.id).toBe(attestation.attestation.id);
      expect(humanCount).toBe(0);
      return;
    }
    expect(attestation.kind).toBe('NOT_EMPTY_CORPUS');
    expect(human.kind).toBe('CREATED');
    expect(storedAttestation).toBeNull();
    expect(humanCount).toBe(1);
  });
});
