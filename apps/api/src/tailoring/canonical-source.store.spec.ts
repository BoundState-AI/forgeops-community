// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { canonicalizeSourceText } from './canonical-source';
import { CanonicalSourceArtifactStore } from './canonical-source.store';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PERSON = '0190f000-0000-7000-8000-000000000021';
const REVISION = '0190f000-0000-7000-8000-0000000000d6';
const ARTIFACT = '0190f000-0000-7000-8000-0000000000e1';
const ORIGINAL_SHA = 'a'.repeat(64);
const FIXED = new Date('2026-08-04T18:00:00.000Z');

function artifactRow(content: Uint8Array, contentSha256: string) {
  return {
    id: ARTIFACT,
    organizationId: ORG,
    documentRevisionId: REVISION,
    originalSourceFileSha256: ORIGINAL_SHA,
    formatVersion: 'forge-canonical-text/v1',
    extractorId: 'forgeops.canonical-text',
    extractorVersion: 'v1',
    encoding: 'UTF-8',
    unicodeNormalization: 'NFC',
    lineEndingRule: 'LF',
    ocrDisposition: 'NOT_APPLICABLE' as const,
    ocrProvenance: null,
    content: Buffer.from(content),
    contentSha256,
    createdByPersonId: PERSON,
    createdAt: FIXED,
  };
}

describe('CanonicalSourceArtifactStore', () => {
  it('keeps legacy history readable but refuses it as input to a new extraction', async () => {
    const canonical = canonicalizeSourceText('Synthetic historical source.');
    const row = {
      ...artifactRow(canonical.content, canonical.contentSha256),
      provenanceState: 'LEGACY_UNVERIFIED',
    };
    const prisma = {
      canonicalSourceArtifact: { findFirst: vi.fn().mockResolvedValue(row) },
      documentRevision: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ contentHashAlgorithm: 'SHA-256', contentHashDigest: ORIGINAL_SHA }),
      },
      $queryRaw: vi.fn(),
    };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );
    expect((await store.findContent(ORG, ARTIFACT))?.content).toEqual(canonical.content);
    await expect(
      store.findContent(ORG, ARTIFACT, { actorPersonId: PERSON, actorSessionId: REVISION }),
    ).resolves.toBeNull();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'requires current project/session authority and controlled provenance: %s',
    async (allowed) => {
      const canonical = canonicalizeSourceText('Synthetic controlled source.');
      const row = {
        ...artifactRow(canonical.content, canonical.contentSha256),
        provenanceState: 'CONTROLLED_SOURCE_INTAKE',
        sourceProjectId: REVISION,
      };
      const prisma = {
        canonicalSourceArtifact: { findFirst: vi.fn().mockResolvedValue(row) },
        documentRevision: {
          findFirst: vi.fn().mockResolvedValue({
            contentHashAlgorithm: 'SHA-256',
            contentHashDigest: ORIGINAL_SHA,
          }),
        },
        $queryRaw: vi.fn().mockResolvedValue([{ allowed }]),
      };
      const store = new CanonicalSourceArtifactStore(
        prisma as unknown as PrismaService,
        { record: vi.fn() } as unknown as AuditService,
      );
      const result = await store.findContent(ORG, ARTIFACT, {
        actorPersonId: PERSON,
        actorSessionId: ARTIFACT,
      });
      expect(result !== null).toBe(allowed);
      expect(prisma.$queryRaw).toHaveBeenCalledOnce();
      const sql = prisma.$queryRaw.mock.calls[0]?.[0];
      expect(sql.sql).toContain('forgeops_tail02_artifact_is_extraction_eligible');
      expect(sql.sql).toContain('project_memberships');
      expect(sql.sql).toContain('revoked_at');
      expect(sql.values).toContain(PERSON);
      expect(sql.values).toContain(ORG);
    },
  );

  it('reads artifacts by id and content, including the null path', async () => {
    const canonical = canonicalizeSourceText('shall meet the threshold of 10 kPa');
    const row = artifactRow(canonical.content, canonical.contentSha256);
    const prisma = {
      canonicalSourceArtifact: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(row)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(row)
          .mockResolvedValueOnce(null),
      },
      documentRevision: {
        findFirst: vi.fn().mockResolvedValue({
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: ORIGINAL_SHA,
        }),
      },
    };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    await expect(store.findById(ORG, ARTIFACT)).resolves.toMatchObject({
      id: ARTIFACT,
      contentSha256: canonical.contentSha256,
    });
    await expect(store.findById(ORG, ARTIFACT)).resolves.toBeNull();
    const withContent = await store.findContent(ORG, ARTIFACT);
    expect(withContent?.content).toEqual(canonical.content);

    prisma.canonicalSourceArtifact.findFirst.mockResolvedValueOnce(null);
    await expect(store.findContent(ORG, ARTIFACT)).resolves.toBeNull();
  });

  it('returns NOT_FOUND when the document revision is absent', async () => {
    const prisma = {
      documentRevision: { findFirst: vi.fn().mockResolvedValue(null) },
      canonicalSourceArtifact: { findFirst: vi.fn() },
      $transaction: vi.fn(),
    };
    const audit = { record: vi.fn() };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.freeze({
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: null,
        request: {
          documentRevisionId: REVISION,
          originalSourceFileSha256: ORIGINAL_SHA,
          sourceText: 'shall meet the threshold of 10 kPa',
          ocrDisposition: 'NOT_APPLICABLE',
          ocrProvenance: null,
        },
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns EXISTING when the same canonical freeze is already stored', async () => {
    const canonical = canonicalizeSourceText('shall meet the threshold of 10 kPa');
    const row = artifactRow(canonical.content, canonical.contentSha256);
    const prisma = {
      documentRevision: {
        findFirst: vi.fn().mockResolvedValue({
          id: REVISION,
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: ORIGINAL_SHA,
        }),
      },
      canonicalSourceArtifact: { findFirst: vi.fn().mockResolvedValue(row) },
      $transaction: vi.fn(),
    };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    const result = await store.freeze({
      organizationId: ORG,
      actorPersonId: PERSON,
      actorSessionId: null,
      request: {
        documentRevisionId: REVISION,
        originalSourceFileSha256: ORIGINAL_SHA,
        sourceText: 'shall meet the threshold of 10 kPa',
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
      },
    });

    expect(result.kind).toBe('EXISTING');
    if (result.kind === 'EXISTING') {
      expect(result.artifact.contentSha256).toBe(canonical.contentSha256);
      expect(result.artifact.originalSourceFileSha256).toBe(ORIGINAL_SHA);
      expect(result.artifact.originalSourceFileSha256).not.toBe(result.artifact.contentSha256);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a source digest that is not bound to the document revision', async () => {
    const prisma = {
      documentRevision: {
        findFirst: vi.fn().mockResolvedValue({
          id: REVISION,
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: 'b'.repeat(64),
        }),
      },
      canonicalSourceArtifact: { findFirst: vi.fn() },
      $transaction: vi.fn(),
    };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    await expect(
      store.freeze({
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: null,
        request: {
          documentRevisionId: REVISION,
          originalSourceFileSha256: ORIGINAL_SHA,
          sourceText: 'untrusted source text',
          ocrDisposition: 'NOT_APPLICABLE',
          ocrProvenance: null,
        },
      }),
    ).resolves.toEqual({ kind: 'SOURCE_MISMATCH' });
    expect(prisma.canonicalSourceArtifact.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('freezes new canonical bytes with audit in one transaction', async () => {
    const canonical = canonicalizeSourceText('shall meet the threshold of 10 kPa');
    const row = artifactRow(canonical.content, canonical.contentSha256);
    const create = vi.fn().mockResolvedValue(row);
    const transaction = { canonicalSourceArtifact: { create } };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const prisma = {
      documentRevision: {
        findFirst: vi.fn().mockResolvedValue({
          id: REVISION,
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: ORIGINAL_SHA,
        }),
      },
      canonicalSourceArtifact: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new CanonicalSourceArtifactStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    const result = await store.freeze({
      organizationId: ORG,
      actorPersonId: PERSON,
      actorSessionId: null,
      request: {
        documentRevisionId: REVISION,
        originalSourceFileSha256: ORIGINAL_SHA,
        sourceText: 'shall meet the threshold of 10 kPa',
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
      },
    });

    expect(result.kind).toBe('FROZEN');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORG,
        documentRevisionId: REVISION,
        originalSourceFileSha256: ORIGINAL_SHA,
        contentSha256: canonical.contentSha256,
        encoding: 'UTF-8',
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'tailoring.canonical_source_artifacts.frozen',
        objectType: 'CanonicalSourceArtifact',
      }),
    );
  });
});
