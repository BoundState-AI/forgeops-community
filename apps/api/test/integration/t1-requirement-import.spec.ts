// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  type AuthenticatedPrincipal,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import type { PlannedRequirement } from '../../src/tailoring/requirement-import';
import { TailoringService } from '../../src/tailoring/tailoring.service';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const importerPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const importerSessionId = uuidv7();

let prisma: PrismaService;
let store: PrismaTailoringStore;
let service: TailoringService;
let releasedRevisionId: string;
let draftRevisionId: string;
const createdDocumentIds: string[] = [];
const createdSetIds: string[] = [];
const importerPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: importerSessionId,
  roleKeys: ['QUALITY_ENGINEER'],
} as AuthenticatedPrincipal;

/**
 * These drive the **real** store against the **real** database, which is the
 * whole point of the file.
 *
 * The unit specs use a fake store, and a fake has no triggers. That is exactly
 * how a store which set `parentId` by post-insert UPDATE passed every unit test
 * while being incapable of importing a single hierarchical file: the table
 * carries a whole-row immutability trigger, so every one of those updates would
 * have aborted the transaction. Two reviewers found it; no test could have.
 */
async function makeRevision(state: 'DRAFT' | 'RELEASED'): Promise<string> {
  const documentId = uuidv7();
  const revisionId = uuidv7();

  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic source standard',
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
      contentHashDigest: 'a'.repeat(64),
      authoredByPersonId: importerPersonId,
    },
  });

  if (state === 'RELEASED') {
    for (const next of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
      await prisma.documentRevision.update({ where: { id: revisionId }, data: { state: next } });
    }
  }

  return revisionId;
}

function planned(
  rows: { tag: string; text: string; parentOrdinal?: number }[],
): PlannedRequirement[] {
  return rows.map((row, ordinal) => ({
    ordinal,
    parentOrdinal: row.parentOrdinal ?? null,
    row: {
      sourceTag: row.tag,
      verbatimText: row.text,
      sourceModality: null,
      page: null,
      section: null,
      parentSourceTag: null,
      additional: {},
    },
  }));
}

function write(documentRevisionId: string, requirements: PlannedRequirement[], digest?: string) {
  return {
    organizationId,
    documentRevisionId,
    sourceFileSha256: digest ?? randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64),
    sourceFileName: 'synthetic-corpus.csv',
    importedByPersonId: importerPersonId,
    actorSessionId: importerSessionId,
    requirements,
  };
}

beforeAll(async () => {
  prisma = new PrismaService();
  store = new PrismaTailoringStore(
    prisma,
    new AuditService(
      () => new Date(),
      () => uuidv7(),
    ),
  );
  service = new TailoringService(store, new PolicyService(DEFAULT_POLICY_ENGINE));
  releasedRevisionId = await makeRevision('RELEASED');
  draftRevisionId = await makeRevision('DRAFT');
});

afterAll(async () => {
  // Clean requirement sets first (they hold FKs to revisions).
  if (createdSetIds.length > 0) {
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          'ALTER TABLE source_requirements DISABLE TRIGGER source_requirements_no_delete',
        );
        await tx.$executeRawUnsafe(
          'DELETE FROM source_requirements WHERE requirement_set_id = ANY($1::uuid[])',
          createdSetIds,
        );
        await tx.$executeRawUnsafe(
          'ALTER TABLE source_requirements ENABLE TRIGGER source_requirements_no_delete',
        );
      },
      { timeout: 60_000 },
    );
    await prisma.requirementSet.deleteMany({ where: { id: { in: createdSetIds } } });
  }
  // Keep temporary trigger suppression transactional. A failed cleanup must
  // roll the ALTER back rather than leave the append-only guard disabled for a
  // subsequent test run.
  if (createdDocumentIds.length > 0) {
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
        );
        await tx.documentRevision.deleteMany({
          where: { documentId: { in: createdDocumentIds } },
        });
        await tx.$executeRawUnsafe(
          'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
        );
      },
      { timeout: 60_000 },
    );
    await prisma.document.deleteMany({ where: { id: { in: createdDocumentIds } } });
  }
  await prisma.$disconnect();
});

async function importAndTrack(...args: Parameters<typeof write>) {
  const payload = write(...args);
  const result = await store.createRequirementSet(payload);
  const set = await store.findRequirementSetByFileHash(
    organizationId,
    payload.documentRevisionId,
    payload.sourceFileSha256,
  );

  if (set !== null) {
    createdSetIds.push(set.id);
  }

  return { result, setId: set?.id ?? null };
}

describe('T1: a hierarchical import actually persists', () => {
  it('links parents at insert time, against the real immutability trigger', async () => {
    // The regression this file exists for. Revert to setting parentId by a
    // post-insert UPDATE and this fails outright, because the trigger refuses
    // any change to a source requirement.
    const { setId } = await importAndTrack(
      releasedRevisionId,
      planned([
        { tag: '4.1', text: 'The coating shall be applied.' },
        { tag: '4.1(a)', text: 'The thickness shall exceed 250 um.', parentOrdinal: 0 },
      ]),
    );

    const rows = await store.listRequirements(organizationId, setId as string);

    expect(rows).toHaveLength(2);
    expect(rows[1]?.parentId).toBe(rows[0]?.id);
  });

  it('resolves a parent that appears after its child in the file', async () => {
    // Ordinary in real corpora, and the case a two-pass insert gets wrong.
    const { setId } = await importAndTrack(
      releasedRevisionId,
      planned([
        { tag: '4.1(a)', text: 'child first', parentOrdinal: 1 },
        { tag: '4.1', text: 'parent second' },
      ]),
    );

    const rows = await store.listRequirements(organizationId, setId as string);

    expect(rows[0]?.parentId).toBe(rows[1]?.id);
    expect(rows[1]?.parentId).toBeNull();
  });

  it('persists a deep chain whose last row is the root', async () => {
    const { setId } = await importAndTrack(
      releasedRevisionId,
      planned([
        { tag: 'D', text: 'd', parentOrdinal: 1 },
        { tag: 'C', text: 'c', parentOrdinal: 2 },
        { tag: 'B', text: 'b', parentOrdinal: 3 },
        { tag: 'A', text: 'a' },
      ]),
    );

    const rows = await store.listRequirements(organizationId, setId as string);

    expect(rows[3]?.parentId).toBeNull();
    expect(rows[2]?.parentId).toBe(rows[3]?.id);
    expect(rows[1]?.parentId).toBe(rows[2]?.id);
    expect(rows[0]?.parentId).toBe(rows[1]?.id);
  });

  it('persists a 5,000-row reverse chain when Prisma batches createMany', async () => {
    // This size exceeds PostgreSQL's bind-parameter limit for one INSERT, so
    // Prisma splits createMany into batches. The physical write order must
    // still put every parent ahead of its child, even though the source file
    // listed every child first.
    const count = 5_000;
    const { result, setId } = await importAndTrack(
      releasedRevisionId,
      planned(
        Array.from({ length: count }, (_, ordinal) => ({
          tag: `REVERSE-${String(ordinal)}`,
          text: `Requirement ${String(ordinal)}`,
          parentOrdinal: ordinal === count - 1 ? undefined : ordinal + 1,
        })),
      ),
    );

    const rows = await store.listRequirements(organizationId, setId as string);

    expect(result.importedCount).toBe(count);
    expect(rows).toHaveLength(count);
    expect(
      rows.every(
        (row, ordinal) =>
          row.ordinal === ordinal &&
          row.parentId === (ordinal === count - 1 ? null : rows[ordinal + 1]?.id),
      ),
    ).toBe(true);
  });

  it('keeps verbatim text byte-for-byte, whitespace included', async () => {
    const padded = '  The part shall be marked.  ';
    const { setId } = await importAndTrack(
      releasedRevisionId,
      planned([{ tag: 'W', text: padded }]),
    );

    const rows = await store.listRequirements(organizationId, setId as string);

    expect(rows[0]?.verbatimText).toBe(padded);
  });

  it('writes the ActivityEvent in the same transaction', async () => {
    const { setId } = await importAndTrack(releasedRevisionId, planned([{ tag: 'E', text: 'e' }]));

    const events = await prisma.activityEvent.findMany({
      where: { organizationId, objectId: setId as string },
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.action).toBe('tailoring.requirements.import');
    expect(events[0]?.actorSessionId).toBe(importerSessionId);
  });

  it('rolls back the requirement set, rows, and audit event when audit recording fails', async () => {
    const sourceFileName = `audit-rollback-${randomUUID()}.csv`;
    const sourceFileSha256 = randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64);
    const sourceTag = `ROLLBACK-${randomUUID()}`;
    const audit = new AuditService(
      () => new Date(),
      () => uuidv7(),
    );
    const originalRecord = audit.record.bind(audit);

    vi.spyOn(audit, 'record').mockImplementation(async (transaction, event) => {
      await originalRecord(transaction, event);
      throw new Error('forced audit failure after event insert');
    });

    const failingStore = new PrismaTailoringStore(prisma, audit);
    const payload = {
      ...write(releasedRevisionId, planned([{ tag: sourceTag, text: 'must not persist' }])),
      sourceFileName,
      sourceFileSha256,
    };

    await expect(failingStore.createRequirementSet(payload)).rejects.toThrow(
      'forced audit failure after event insert',
    );

    const leakedSet = await prisma.requirementSet.findFirst({
      where: { organizationId, documentRevisionId: releasedRevisionId, sourceFileSha256 },
      select: { id: true },
    });

    // Preserve cleanup should a regression make the assertion fail.
    if (leakedSet !== null) {
      createdSetIds.push(leakedSet.id);
    }

    expect(leakedSet).toBeNull();
    expect(
      await prisma.sourceRequirement.count({
        where: { organizationId, documentRevisionId: releasedRevisionId, sourceTag },
      }),
    ).toBe(0);
    expect(
      await prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'tailoring.requirements.import',
          summary: `Imported 1 requirements from ${sourceFileName}`,
        },
      }),
    ).toBe(0);
  });

  it('rejects a direct multi-row parent cycle after every row is visible', async () => {
    const { setId } = await importAndTrack(
      releasedRevisionId,
      planned([{ tag: `CYCLE-ROOT-${randomUUID()}`, text: 'Valid cycle test root.' }]),
    );
    if (setId === null) {
      throw new Error('The cycle guard fixture did not create its requirement set.');
    }

    const firstId = uuidv7();
    const secondId = uuidv7();
    await expect(
      prisma.$executeRaw`
        INSERT INTO source_requirements (
          source_requirement_id, organization_id, requirement_set_id, document_revision_id,
          source_tag, verbatim_text, locator_additional, parent_source_requirement_id,
          ordinal, provenance
        ) VALUES
          (
            ${firstId}::uuid, ${organizationId}::uuid, ${setId}::uuid,
            ${releasedRevisionId}::uuid, ${`CYCLE-A-${randomUUID()}`},
            'Direct cycle member A', '{}'::jsonb, ${secondId}::uuid, 1, 'STRUCTURED_IMPORT'
          ),
          (
            ${secondId}::uuid, ${organizationId}::uuid, ${setId}::uuid,
            ${releasedRevisionId}::uuid, ${`CYCLE-B-${randomUUID()}`},
            'Direct cycle member B', '{}'::jsonb, ${firstId}::uuid, 2, 'STRUCTURED_IMPORT'
          )
      `,
    ).rejects.toThrow(/parent chain contains a cycle/i);
  });
});

describe('T1: a source must be frozen before it can be imported against', () => {
  it('refuses a draft revision', async () => {
    // A draft's content is still editable, so requirements frozen against one
    // could diverge from the document they claim to quote with nothing
    // recording that it happened.
    const found = await store.findDocumentRevision(organizationId, draftRevisionId);

    expect(found).toBeNull();
  });

  it('accepts a released one', async () => {
    const found = await store.findDocumentRevision(organizationId, releasedRevisionId);

    expect(found?.id).toBe(releasedRevisionId);
  });
});

describe('T1: importing the same bytes twice is idempotent, even concurrently', () => {
  it('reports exactly one concurrent import as already imported rather than failing', async () => {
    // The pre-transaction probe cannot serialize two racing callers, so the
    // loser hits the unique key. It must be told what the winner did rather
    // than handed a constraint error.
    const digest = 'c'.repeat(64);
    const payload = write(releasedRevisionId, planned([{ tag: 'R', text: 'r' }]), digest);
    const attempts = await Promise.all([
      store.createRequirementSet(payload),
      store.createRequirementSet(payload),
    ]);
    const set = await store.findRequirementSetByFileHash(
      organizationId,
      releasedRevisionId,
      digest,
    );

    if (set !== null) {
      createdSetIds.push(set.id);
    }

    expect(set).not.toBeNull();
    expect(attempts.filter((attempt) => !attempt.alreadyImported)).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.alreadyImported)).toHaveLength(1);
    expect(attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accepted: true, importedCount: 1, alreadyImported: false }),
        expect.objectContaining({ accepted: true, importedCount: 1, alreadyImported: true }),
      ]),
    );
  });
});

describe('T1: reads are scoped to the caller tenant', () => {
  it('returns nothing for a revision belonging to another organization', async () => {
    const otherOrganizationId = '0190f000-0000-7000-8000-0000000000b2';

    expect(await store.findDocumentRevision(otherOrganizationId, releasedRevisionId)).toBeNull();
  });

  it('returns no requirements when the set is read under another organization', async () => {
    const { setId } = await importAndTrack(releasedRevisionId, planned([{ tag: 'T', text: 't' }]));
    const otherOrganizationId = '0190f000-0000-7000-8000-0000000000b2';

    expect(await store.listRequirements(otherOrganizationId, setId as string)).toEqual([]);
    expect(await store.listRequirements(organizationId, setId as string)).toHaveLength(1);
  });
});

describe('M2.3: structural source sections preserve exact text, order, and addressable locators', () => {
  it('M2.3: structural source sections preserve exact text, order, and addressable locators', async () => {
    const digest = randomUUID().replaceAll('-', '').padEnd(64, 'e').slice(0, 64);
    const result = await service.importRequirements(importerPrincipal, {
      documentRevisionId: releasedRevisionId,
      sourceFileSha256: digest,
      sourceFileName: 'm2-3-structural-source.json',
      rows: [
        {
          sourceTag: 'S-1',
          verbatimText: 'The assembly shall be verified.',
          sourceModality: 'shall',
          page: 12,
          section: '4.2',
          structuralKind: 'CLAUSE',
          offsetStart: 100,
          offsetEnd: 145,
          lineStart: 12,
          lineEnd: 12,
          parentSourceTag: null,
          additional: { para: '2' },
        },
        {
          sourceTag: 'S-1(a)',
          verbatimText: 'Torque shall be 12 Nm \u00b1 0.5 Nm.',
          sourceModality: 'shall',
          page: 12,
          section: '4.2',
          structuralKind: 'LIST_ITEM',
          offsetStart: 146,
          offsetEnd: 190,
          lineStart: 13,
          lineEnd: 13,
          parentSourceTag: 'S-1',
          additional: {},
        },
      ],
    });
    expect(result.accepted).toBe(true);
    expect(result.importedCount).toBe(2);

    const set = await store.findRequirementSetByFileHash(
      organizationId,
      releasedRevisionId,
      digest,
    );
    if (set === null) {
      throw new Error('The structural import did not create its requirement set.');
    }
    createdSetIds.push(set.id);

    const rows = await store.listRequirements(organizationId, set.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.sourceTag).toBe('S-1');
    expect(rows[0]?.verbatimText).toBe('The assembly shall be verified.');
    expect(rows[0]?.locator).toMatchObject({
      page: 12,
      section: '4.2',
      structuralKind: 'CLAUSE',
      offsetStart: 100,
      offsetEnd: 145,
      lineStart: 12,
      lineEnd: 12,
      additional: { para: '2' },
    });
    expect(rows[1]?.parentId).toBe(rows[0]?.id);
    expect(rows[1]?.locator.structuralKind).toBe('LIST_ITEM');
    expect(rows[1]?.locator.offsetStart).toBe(146);
  });
});

describe('M2.3: notes, examples, and captions do not fabricate requirements', () => {
  it('M2.3: notes, examples, and captions do not fabricate requirements', async () => {
    const digest = randomUUID().replaceAll('-', '').padEnd(64, 'b').slice(0, 64);
    const rows = [
      {
        sourceTag: 'N-1',
        verbatimText: 'The coating shall be applied.',
        structuralKind: 'NOTE' as const,
      },
      {
        sourceTag: 'E-1',
        verbatimText: 'Example: the part may be blue.',
        structuralKind: 'EXAMPLE' as const,
      },
      {
        sourceTag: 'C-1',
        verbatimText: 'Figure 3: cross section.',
        structuralKind: 'CAPTION' as const,
      },
      {
        sourceTag: 'REQ-9',
        verbatimText: 'The housing shall be sealed.',
        structuralKind: 'CLAUSE' as const,
      },
    ];
    const result = await service.importRequirements(importerPrincipal, {
      documentRevisionId: releasedRevisionId,
      sourceFileSha256: digest,
      sourceFileName: 'm2-3-non-requirement-structure.json',
      rows,
    });

    expect(result.accepted).toBe(false);
    expect(result.problems.map((problem) => problem.problem)).toEqual([
      'NON_REQUIREMENT_STRUCTURE',
      'NON_REQUIREMENT_STRUCTURE',
      'NON_REQUIREMENT_STRUCTURE',
    ]);
    await expect(
      prisma.requirementSet.count({
        where: { organizationId, documentRevisionId: releasedRevisionId, sourceFileSha256: digest },
      }),
    ).resolves.toBe(0);
    await expect(
      prisma.sourceRequirement.count({
        where: {
          organizationId,
          documentRevisionId: releasedRevisionId,
          sourceTag: { in: ['N-1', 'E-1', 'C-1', 'REQ-9'] },
        },
      }),
    ).resolves.toBe(0);
  });
});

describe('M2.3: the same prepared source batch is idempotent and a malformed batch is atomic', () => {
  it('M2.3: the same prepared source batch is idempotent and a malformed batch is atomic', async () => {
    const digest = randomUUID().replaceAll('-', '').padEnd(64, 'c').slice(0, 64);
    const malformedDigest = randomUUID().replaceAll('-', '').padEnd(64, 'd').slice(0, 64);
    const good = {
      documentRevisionId: releasedRevisionId,
      sourceFileSha256: digest,
      sourceFileName: 'm2-3-idempotent.json',
      rows: [{ sourceTag: 'IDEM-1', verbatimText: 'Idempotent parent.' }],
    };

    const first = await service.importRequirements(importerPrincipal, good);
    const second = await service.importRequirements(importerPrincipal, good);

    expect(first.accepted).toBe(true);
    expect(second.accepted).toBe(true);
    expect(second.alreadyImported).toBe(true);
    expect(second.importedCount).toBe(first.importedCount);

    const set = await store.findRequirementSetByFileHash(
      organizationId,
      releasedRevisionId,
      digest,
    );
    if (set === null) {
      throw new Error('The idempotent import did not create its requirement set.');
    }
    createdSetIds.push(set.id);

    const malformed = await service.importRequirements(importerPrincipal, {
      ...good,
      sourceFileSha256: malformedDigest,
      sourceFileName: 'm2-3-malformed.json',
      rows: [
        { sourceTag: 'BAD-1', verbatimText: 'Parent' },
        { sourceTag: 'BAD-2', verbatimText: 'Child of missing', parentSourceTag: 'MISSING' },
      ],
    });
    expect(malformed).toMatchObject({ accepted: false, importedCount: 0, alreadyImported: false });
    await expect(
      prisma.requirementSet.count({
        where: {
          organizationId,
          documentRevisionId: releasedRevisionId,
          sourceFileSha256: { in: [digest, malformedDigest] },
        },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.sourceRequirement.count({
        where: { organizationId, sourceTag: { in: ['BAD-1', 'BAD-2'] } },
      }),
    ).resolves.toBe(0);
  });
});
