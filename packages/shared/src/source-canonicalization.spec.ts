// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  CanonicalizeSourceIntakeRequestSchema,
  CanonicalSourceWorkflowRequestSchema,
  CanonicalSourceWorkflowResponseSchema,
  SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES,
  SOURCE_CANONICALIZATION_PROFILE_DIGEST,
  SOURCE_CANONICALIZATION_PROFILE_MATERIAL,
  SourceCanonicalizationCollectionSchema,
  SourceCanonicalizationListQuerySchema,
  SourceCanonicalizationResultSchema,
} from './source-canonicalization';

const projectId = '018f4d9a-7b2c-7e31-8f43-200000000002';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-200000000003';
const personId = '018f4d9a-7b2c-7e31-8f43-200000000004';
const sha256 = 'a'.repeat(64);

function successfulResult() {
  return {
    outcome: 'SUCCEEDED',
    attempt: {
      id: '018f4d9a-7b2c-7e31-8f43-200000000005',
      projectId,
      sourceIntakeId,
      state: 'SUCCEEDED',
      originalSourceFileSha256: sha256,
      parserId: 'forgeops.tail02.txt',
      parserVersion: '1.0.0',
      failureCode: null,
      artifact: {
        id: '018f4d9a-7b2c-7e31-8f43-200000000006',
        projectId,
        sourceIntakeId,
        documentRevision: {
          id: '018f4d9a-7b2c-7e31-8f43-200000000007',
          documentId: '018f4d9a-7b2c-7e31-8f43-200000000008',
          documentNumber: 'SYNTH-TAIL-02',
          title: 'Synthetic canonicalization source',
          revisionLabel: 'A',
          state: 'DRAFT',
          version: 1,
        },
        originalSourceFileSha256: sha256,
        canonicalContentSha256: sha256,
        parserId: 'forgeops.tail02.txt',
        parserVersion: '1.0.0',
        formatVersion: 'forge-canonical-text/v1',
        encoding: 'UTF-8',
        unicodeNormalization: 'NFC',
        lineEndingRule: 'LF',
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
        accountingKind: 'LINE',
        accountingUnitCount: 1,
        sourceMapSpanCount: 1,
        createdByPersonId: personId,
        createdAt: '2026-08-31T12:00:00.000Z',
      },
      createdByPersonId: personId,
      createdAt: '2026-08-31T12:00:00.000Z',
    },
  } as const;
}

describe('TAIL-02 shared canonicalization contract', () => {
  it('accepts bounded unique source lookups and rejects malformed or excessive filters', () => {
    expect(SourceCanonicalizationListQuerySchema.parse({})).toEqual({});
    expect(
      SourceCanonicalizationListQuerySchema.parse({
        sourceIntakeIds: sourceIntakeId.toUpperCase(),
      }),
    ).toEqual({ sourceIntakeIds: [sourceIntakeId] });
    for (const query of [
      { sourceIntakeIds: '' },
      { sourceIntakeIds: 'not-a-uuid' },
      { sourceIntakeIds: [sourceIntakeId] },
      { sourceIntakeIds: `${sourceIntakeId},${sourceIntakeId.toUpperCase()}` },
      { sourceIntakeIds: Array.from({ length: 101 }, () => sourceIntakeId).join(',') },
      { sourceIntakeIds: sourceIntakeId, organizationId: projectId },
    ]) {
      expect(SourceCanonicalizationListQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it.each(['PENDING', 'RETRYABLE', 'FAILED', 'QUARANTINED'] as const)(
    'retains reload-safe %s state without inventing an artifact',
    (state) => {
      const attempt = {
        ...successfulResult().attempt,
        state,
        artifact: null,
        failureCode: state === 'PENDING' ? null : 'CANONICALIZATION_UNAVAILABLE',
      };
      expect(
        SourceCanonicalizationResultSchema.safeParse({ outcome: state, attempt }).success,
      ).toBe(true);
      expect(
        SourceCanonicalizationResultSchema.safeParse({
          outcome: state,
          attempt: { ...attempt, artifact: successfulResult().attempt.artifact },
        }).success,
      ).toBe(false);
    },
  );

  it('pins workflow commands to a revision version and rejects fabricated authority', () => {
    const command = {
      action: 'RELEASE',
      canonicalSourceArtifactId: sourceIntakeId,
      expectedDocumentVersion: 1,
    };
    expect(CanonicalSourceWorkflowRequestSchema.safeParse(command).success).toBe(true);
    for (const extra of [
      { actorPersonId: personId },
      { approved: true },
      { sourceText: 'untrusted' },
    ]) {
      expect(CanonicalSourceWorkflowRequestSchema.safeParse({ ...command, ...extra }).success).toBe(
        false,
      );
    }
    expect(
      CanonicalSourceWorkflowRequestSchema.safeParse({ ...command, expectedDocumentVersion: 0 })
        .success,
    ).toBe(false);
    expect(
      CanonicalSourceWorkflowResponseSchema.safeParse({ nextPath: 'https://attacker.invalid' })
        .success,
    ).toBe(false);
    expect(
      CanonicalSourceWorkflowResponseSchema.safeParse({
        nextPath: `/extraction-runs/${sourceIntakeId}`,
      }).success,
    ).toBe(true);
  });

  it('pins a reproducible profile and the 100 MiB canonical-output ceiling', () => {
    expect(
      createHash('sha256').update(SOURCE_CANONICALIZATION_PROFILE_MATERIAL).digest('hex'),
    ).toBe(SOURCE_CANONICALIZATION_PROFILE_DIGEST);
    expect(SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES).toBe(104_857_600);
  });

  it('accepts only an existing controlled revision or explicit create metadata', () => {
    expect(
      CanonicalizeSourceIntakeRequestSchema.parse({
        sourceIntakeId,
        documentRevisionId: '018f4d9a-7b2c-7e31-8f43-200000000007',
      }),
    ).toBeDefined();
    expect(
      CanonicalizeSourceIntakeRequestSchema.parse({
        sourceIntakeId,
        document: {
          documentNumber: 'SYNTH-TAIL-02',
          title: 'Synthetic canonicalization source',
          revisionLabel: 'A',
        },
      }),
    ).toBeDefined();
  });

  it('rejects caller-owned source, parser, storage, and OCR claims', () => {
    expect(
      CanonicalizeSourceIntakeRequestSchema.safeParse({
        sourceIntakeId,
        documentRevisionId: '018f4d9a-7b2c-7e31-8f43-200000000007',
        sourceText: 'untrusted',
        originalSourceFileSha256: sha256,
        parserId: 'caller.parser',
        storageObjectKey: 'private/source.txt',
        ocrDisposition: 'OCR_APPLIED',
      }).success,
    ).toBe(false);
    expect(CanonicalizeSourceIntakeRequestSchema.safeParse({ sourceIntakeId }).success).toBe(false);
  });

  it('accepts a bounded browser-safe terminal projection', () => {
    const result = successfulResult();
    expect(SourceCanonicalizationResultSchema.parse(result)).toEqual(result);
    expect(
      SourceCanonicalizationCollectionSchema.parse({ items: [result.attempt], complete: true }),
    ).toEqual({ items: [result.attempt], complete: true });
    expect(
      SourceCanonicalizationResultSchema.safeParse({
        outcome: 'QUARANTINED',
        attempt: result.attempt,
      }).success,
    ).toBe(false);
  });

  it('rejects storage, session, request fingerprint, idempotency, and content leakage', () => {
    const result = successfulResult();
    const unsafe = {
      ...result,
      attempt: {
        ...result.attempt,
        sourceObjectVersion: 'private-version',
        storageObjectKey: 'organizations/private/source.txt',
        createdSessionId: '018f4d9a-7b2c-7e31-8f43-200000000099',
        requestFingerprint: 'b'.repeat(64),
        idempotencyKey: 'private-idempotency-key',
        content: 'not browser safe',
      },
    };
    expect(SourceCanonicalizationResultSchema.safeParse(unsafe).success).toBe(false);
  });

  it('rejects mismatched parser lineage and duplicate source summaries', () => {
    const result = successfulResult();
    expect(
      SourceCanonicalizationResultSchema.safeParse({
        ...result,
        attempt: {
          ...result.attempt,
          parserVersion: '2.0.0',
        },
      }).success,
    ).toBe(false);
    expect(
      SourceCanonicalizationCollectionSchema.safeParse({
        items: [result.attempt, { ...result.attempt, id: projectId }],
        complete: true,
      }).success,
    ).toBe(false);
  });
});
