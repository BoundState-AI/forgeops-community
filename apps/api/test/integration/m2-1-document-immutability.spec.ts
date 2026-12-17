// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';

// Fixtures now walk the real lifecycle instead of inserting a finished state, so
// a single test can make a dozen round trips to Postgres. Under the full suite
// that exceeds the 5s default. This is an execution budget, not a quality gate —
// no assertion is relaxed and no coverage or mutation threshold is touched.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const authorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;

let prisma: PrismaService;
let workItemId: string;
let secondPersonId: string;
const createdDocumentIds: string[] = [];

/**
 * Every write here goes **straight to Prisma**, deliberately bypassing every
 * service, guard and policy the application has.
 *
 * That is the point. The Done-when says a released revision cannot be mutated
 * "through any API path", and a test that calls the service proves only that the
 * service behaves — which says nothing about a migration, a repair script, an
 * admin console, or the next service that forgets. The seed reached round the
 * work service for weeks before anyone noticed (D-0030); this is the shape of
 * gap that a database constraint closes and a code guard does not.
 */

/**
 * A revision is authored as a DRAFT and reaches any later state by transitioning,
 * because that is now the only way it can happen (D-0039).
 *
 * The previous version of this helper inserted the desired state directly, which
 * is how the audit of 2026-08-01 found that an unauthorized, unreviewed,
 * unaudited release was a single INSERT away. A fixture that can do something the
 * production path cannot is not a shortcut; it is a test of a system nobody ships.
 */
const LIFECYCLE_PATH: Readonly<Record<string, readonly string[]>> = Object.freeze({
  DRAFT: [],
  UNDER_REVIEW: ['UNDER_REVIEW'],
  APPROVED: ['UNDER_REVIEW', 'APPROVED'],
  RELEASED: ['UNDER_REVIEW', 'APPROVED', 'RELEASED'],
  OBSOLETE: ['UNDER_REVIEW', 'APPROVED', 'RELEASED', 'OBSOLETE'],
  ARCHIVED: ['UNDER_REVIEW', 'APPROVED', 'RELEASED', 'OBSOLETE', 'ARCHIVED'],
});

async function makeRevision(state: string, digest = 'a'.repeat(64)) {
  const documentId = uuidv7();
  const revisionId = uuidv7();

  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic fixture document',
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
      authoredByPersonId: authorPersonId,
    },
  });

  for (const next of LIFECYCLE_PATH[state] ?? []) {
    await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { state: next as never },
    });
  }

  return { documentId, revisionId };
}

beforeAll(async () => {
  prisma = new PrismaService();

  const workItem = await prisma.workItem.findFirstOrThrow({ where: { organizationId } });
  workItemId = workItem.id;

  const other = await prisma.person.findFirstOrThrow({
    where: { organizationId, id: { not: authorPersonId } },
  });
  secondPersonId = other.id;
});

afterAll(async () => {
  // One transaction, not three statements.
  //
  // `DISABLE TRIGGER` is transactional in Postgres — verified: the trigger reads
  // `D` inside the transaction and `O` after a rollback. The previous teardown
  // disabled, deleted and re-enabled as three separately committed statements, so
  // a crash between the first and the last left the delete guard **disabled in the
  // database**, and every later run of this suite would have passed without it.
  // An excluded test is a disabled gate (D-0036); a disabled trigger is the same
  // thing one layer down.
  await prisma.$transaction(async (tx) => {
    // Links first: a pinned link references the revision, and that foreign key is
    // now composite and real.
    await tx.workItemDocument.deleteMany({ where: { documentId: { in: createdDocumentIds } } });

    await tx.$executeRawUnsafe(
      'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
    );
    await tx.$executeRawUnsafe(
      'DELETE FROM document_revisions WHERE document_id = ANY($1::uuid[])',
      createdDocumentIds,
    );
    await tx.$executeRawUnsafe(
      'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
    );
  });

  await prisma.document.deleteMany({ where: { id: { in: createdDocumentIds } } });
  await prisma.$disconnect();
}, 60_000);

describe('M2.1: a released revision cannot be mutated through any path', () => {
  it('refuses a direct content write to a released revision', async () => {
    const { revisionId } = await makeRevision('RELEASED');

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { contentHashDigest: 'b'.repeat(64) },
      }),
    ).rejects.toThrow(/content is immutable/i);
  });

  it('refuses a direct content write once obsolete or archived, too', async () => {
    // Withdrawal does not unfreeze anything. A revision that governed work has to
    // keep saying what it said while it governed.
    for (const state of ['OBSOLETE', 'ARCHIVED']) {
      const { revisionId } = await makeRevision(state);

      await expect(
        prisma.documentRevision.update({
          where: { id: revisionId },
          data: { revisionLabel: 'B' },
        }),
        state,
      ).rejects.toThrow(/content is immutable/i);
    }
  });

  it('freezes every content column, not the handful anyone thought to list', async () => {
    // The original trigger enumerated the columns it protected, so a column added
    // in some later migration would have defaulted to mutable — a hole that opens
    // itself. The trigger now compares whole rows minus the few fields allowed to
    // move, so this loop is the assertion that the enumeration is gone.
    // Each value must genuinely differ from what is stored: a no-op UPDATE
    // changes no row and is correctly allowed, so listing the current value here
    // would make this loop pass without testing anything. `contentHashAlgorithm`
    // is absent because SHA-256 is its only legal value — the hash CHECK owns it.
    const frozenFields: Record<string, unknown> = {
      revisionLabel: 'ZZ',
      contentHashDigest: 'f'.repeat(64),
      externalReference: 'https://example.invalid/changed',
    };

    for (const [field, value] of Object.entries(frozenFields)) {
      const { revisionId } = await makeRevision('RELEASED');

      await expect(
        prisma.documentRevision.update({ where: { id: revisionId }, data: { [field]: value } }),
        field,
      ).rejects.toThrow(/immutable/i);
    }
  });

  it('refuses to delete a released, obsolete or archived revision', async () => {
    for (const state of ['RELEASED', 'OBSOLETE', 'ARCHIVED']) {
      const { revisionId } = await makeRevision(state);

      await expect(
        prisma.documentRevision.delete({ where: { id: revisionId } }),
        state,
      ).rejects.toThrow(/cannot be deleted/i);
    }
  });

  it('refuses to truncate the table, which no row-level trigger would catch', async () => {
    // A BEFORE DELETE trigger does not fire for TRUNCATE, so the delete guard had
    // a hole exactly one statement wide.
    await makeRevision('RELEASED');

    await expect(prisma.$executeRawUnsafe('TRUNCATE document_revisions CASCADE')).rejects.toThrow(
      /cannot be truncated/i,
    );
  });

  it('still lets the lifecycle move, because only content is frozen', async () => {
    // The half that a blunt "freeze the row" would have broken: superseding
    // requires the old revision to become obsolete, and if that were refused,
    // superseding would have to become an edit — the thing immutability exists to
    // prevent.
    const { revisionId } = await makeRevision('RELEASED');

    const obsolete = await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { state: 'OBSOLETE' },
    });

    expect(obsolete.state).toBe('OBSOLETE');
  });

  it('leaves an unreleased revision fully editable', async () => {
    const { revisionId } = await makeRevision('DRAFT');

    const edited = await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { contentHashDigest: 'c'.repeat(64), revisionLabel: 'B' },
    });

    expect(edited.contentHashDigest).toBe('c'.repeat(64));
    expect(edited.revisionLabel).toBe('B');
  });
});

describe('M2.1: the lifecycle contract is enforced by the database, not only by TypeScript', () => {
  it('refuses to thaw a released revision back to an editable state', async () => {
    // The bypass this closes, reproduced against the live database on 2026-08-01:
    //   UPDATE ... SET state = 'DRAFT'          -- succeeded
    //   UPDATE ... SET content_hash_digest = …  -- succeeded, OLD.state was DRAFT
    //   DELETE  ...                             -- succeeded
    // Content immutability keyed off the *current* state, and state was a field
    // like any other. Two statements walked through the freeze.
    for (const target of ['DRAFT', 'UNDER_REVIEW', 'APPROVED']) {
      const { revisionId } = await makeRevision('RELEASED');

      await expect(
        prisma.documentRevision.update({
          where: { id: revisionId },
          data: { state: target as never },
        }),
        `RELEASED -> ${target}`,
      ).rejects.toThrow(/no such transition/i);
    }
  });

  it('refuses every illegal edge, not merely the thawing ones', async () => {
    const { revisionId } = await makeRevision('DRAFT');

    await expect(
      prisma.documentRevision.update({ where: { id: revisionId }, data: { state: 'RELEASED' } }),
      'DRAFT -> RELEASED',
    ).rejects.toThrow(/no such transition/i);

    await expect(
      prisma.documentRevision.update({ where: { id: revisionId }, data: { state: 'APPROVED' } }),
      'DRAFT -> APPROVED',
    ).rejects.toThrow(/no such transition/i);
  });

  it('refuses a revision created anywhere but DRAFT', async () => {
    // An insert straight into RELEASED is a release nobody authorized, nobody
    // reviewed, and no ActivityEvent records.
    const documentId = uuidv7();
    await prisma.document.create({
      data: {
        id: documentId,
        organizationId,
        documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
        title: 'Synthetic fixture document',
      },
    });
    createdDocumentIds.push(documentId);

    await expect(
      prisma.documentRevision.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentId,
          revisionLabel: 'A',
          state: 'RELEASED',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: 'a'.repeat(64),
          authoredByPersonId: authorPersonId,
        },
      }),
    ).rejects.toThrow(/must be created as DRAFT/i);
  });

  it('stamps release provenance itself and then refuses to let it move', async () => {
    // `released_at` is the durable fact the freeze keys off. If a caller could set
    // or clear it, the freeze would be as soft as the state field it replaced.
    //
    // The provenance trigger owns this column. `content_immutable` deliberately
    // excludes `released_at` from its comparison, because the release transition
    // legitimately sets it — so if provenance did not police it, nothing would.
    //
    // D-0040 deleted that guard as unreachable. The argument held only for rows
    // already released: on a DRAFT, OLD.released_at is NULL, the content guard
    // never fires, and a caller could write provenance onto a draft and freeze
    // it. Restored in the 20260802090000 migration — an unreachability argument
    // has to check both directions, and that one checked only the one it came from.
    const { revisionId } = await makeRevision('RELEASED');

    const stored = await prisma.documentRevision.findUniqueOrThrow({ where: { id: revisionId } });
    expect(stored.releasedAt).not.toBeNull();

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { releasedAt: new Date(0) },
      }),
    ).rejects.toThrow(/release provenance is written by the database alone/i);
  });

  it('refuses release provenance written onto an unreleased revision', async () => {
    // The case the unreachability argument missed entirely.
    const { revisionId } = await makeRevision('DRAFT');

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { releasedAt: new Date() },
      }),
    ).rejects.toThrow(/release provenance is written by the database alone/i);
  });

  it('refuses content changed in the same statement that releases it', async () => {
    // The freeze began one statement too late: it protected what had been
    // released rather than the act of releasing, so a single UPDATE could set
    // state='RELEASED' and a new digest together, releasing content nobody
    // approved.
    const { revisionId } = await makeRevision('APPROVED');

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { state: 'RELEASED', contentHashDigest: 'd'.repeat(64) },
      }),
    ).rejects.toThrow(/content is immutable/i);
  });

  it('refuses to treat an archived draft as ever released', async () => {
    // DRAFT/UNDER_REVIEW/APPROVED may go straight to ARCHIVED without release.
    // The backfill stamped every ARCHIVED row, so an abandoned draft became
    // permanently frozen and undeletable, its trail claiming it had governed work.
    const { revisionId } = await makeRevision('DRAFT');

    await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { state: 'ARCHIVED' },
    });

    const stored = await prisma.documentRevision.findUniqueOrThrow({ where: { id: revisionId } });
    expect(stored.releasedAt, 'an archived draft was never released').toBeNull();

    // And therefore it is still deletable, unlike one that governed work.
    await expect(
      prisma.documentRevision.delete({ where: { id: revisionId } }),
    ).resolves.toBeTruthy();
  });

  it('refuses a revision created with a forged release time', async () => {
    // The reachable half of the provenance guard: release time is stamped by the
    // database on the transition, never accepted from a caller.
    const documentId = uuidv7();
    await prisma.document.create({
      data: {
        id: documentId,
        organizationId,
        documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
        title: 'Synthetic fixture document',
      },
    });
    createdDocumentIds.push(documentId);

    await expect(
      prisma.documentRevision.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentId,
          revisionLabel: 'A',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: 'a'.repeat(64),
          authoredByPersonId: authorPersonId,
          releasedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/cannot be created with a release time/i);
  });
});

describe('M2.1: authorship is fixed at creation, not at release', () => {
  it('refuses to reassign the author of a draft', async () => {
    // The laundering path: an author hands the revision to somebody else, then
    // releases it as a non-author and separation of duties sees nothing. The edge
    // was guarded; the field that decides who may take it was not. That is
    // D-0023, D-0028 and D-0031 in their fourth appearance, which is why this is
    // enforced from creation rather than from release.
    const { revisionId } = await makeRevision('DRAFT');

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { authoredByPersonId: secondPersonId },
      }),
    ).rejects.toThrow(/identity and authorship are immutable/i);
  });

  it('refuses to move a revision to another document or tenant', async () => {
    const { revisionId } = await makeRevision('DRAFT');
    const { documentId: otherDocumentId } = await makeRevision('DRAFT');

    await expect(
      prisma.documentRevision.update({
        where: { id: revisionId },
        data: { documentId: otherDocumentId },
      }),
    ).rejects.toThrow(/identity and authorship are immutable/i);
  });
});

describe('M2.1: content hashes are verifiable at rest, not only in Zod', () => {
  it('refuses a malformed digest even though Prisma never ran the schema', async () => {
    const documentId = uuidv7();
    await prisma.document.create({
      data: {
        id: documentId,
        organizationId,
        documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
        title: 'Synthetic fixture document',
      },
    });
    createdDocumentIds.push(documentId);

    for (const [algorithm, digest] of [
      ['SHA-256', 'A'.repeat(64)],
      ['SHA-256', 'z'.repeat(64)],
      ['SHA-256', 'a'.repeat(63)],
      ['MD5', 'a'.repeat(64)],
    ]) {
      await expect(
        prisma.documentRevision.create({
          data: {
            id: uuidv7(),
            organizationId,
            documentId,
            revisionLabel: `L-${randomUUID().slice(0, 6)}`,
            contentHashAlgorithm: algorithm as string,
            contentHashDigest: digest as string,
            authoredByPersonId: authorPersonId,
          },
        }),
        `${algorithm}/${digest.slice(0, 4)}`,
      ).rejects.toThrow(/content_hash_wellformed/i);
    }
  });
});

describe('M2.1: a projection freshness contract is complete or absent', () => {
  it('refuses a half-configured projection', async () => {
    // A source with no TTL cannot be evaluated, and would evaluate as CURRENT —
    // silently showing a stale effective revision, which is the one outcome §13
    // forbids.
    await expect(
      prisma.document.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
          title: 'Half-configured projection',
          sourceSystem: 'Synthetic source',
        },
      }),
    ).rejects.toThrow(/projection_contract_complete/i);
  });

  it('accepts a complete one', async () => {
    const documentId = uuidv7();

    await prisma.document.create({
      data: {
        id: documentId,
        organizationId,
        documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
        title: 'Projected document',
        sourceSystem: 'Synthetic source',
        freshnessServiceLevel: 'synthetic-hourly',
        maximumStalenessSeconds: 3600,
        lastSynchronizedAt: new Date(),
      },
    });
    createdDocumentIds.push(documentId);

    const stored = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
    expect(stored.sourceSystem).toBe('Synthetic source');
    expect(stored.freshnessServiceLevel).toBe('synthetic-hourly');
    expect(stored.maximumStalenessSeconds).toBe(3600);
    expect(stored.lastSynchronizedAt).not.toBeNull();
  });

  it('refuses a non-positive or absurd staleness window', async () => {
    // Named exactly, so that removing `documents_staleness_positive` cannot be
    // masked by the completeness constraint firing instead.
    for (const seconds of [0, -1, 31536001]) {
      await expect(
        prisma.document.create({
          data: {
            id: uuidv7(),
            organizationId,
            documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
            title: 'Bad TTL',
            sourceSystem: 'Synthetic source',
            freshnessServiceLevel: 'synthetic',
            maximumStalenessSeconds: seconds,
            lastSynchronizedAt: new Date(),
          },
        }),
        String(seconds),
      ).rejects.toThrow(/documents_staleness_positive/i);
    }
  });

  it('refuses a blank source or service level, which is as unevaluable as a null one', async () => {
    await expect(
      prisma.document.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentNumber: `SYN-${randomUUID().slice(0, 8)}`,
          title: 'Blank source',
          sourceSystem: '   ',
          freshnessServiceLevel: 'synthetic',
          maximumStalenessSeconds: 3600,
          lastSynchronizedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/projection_fields_meaningful/i);
  });
});

describe('M2.1: a link pins a revision only when it is a pinned link', () => {
  /**
   * These use a **real** work item.
   *
   * The previous versions used a freshly generated `workItemId` that was never
   * inserted, and asserted `/pin_matches_kind|foreign key/i`. Both errors matched,
   * so deleting the CHECK constraint left the tests green — proven by dropping it
   * and watching them pass. The alternation was written to accommodate the broken
   * fixture instead of fixing it, which turned two guards into decoration.
   */
  it('refuses a tracking link that carries a pinned revision', async () => {
    const { documentId, revisionId } = await makeRevision('RELEASED');

    await expect(
      prisma.workItemDocument.create({
        data: {
          id: uuidv7(),
          organizationId,
          workItemId,
          documentId,
          linkKind: 'TRACKING',
          pinnedRevisionId: revisionId,
        },
      }),
    ).rejects.toThrow(/pin_matches_kind/i);
  });

  it('refuses a pinned link that carries no revision', async () => {
    const { documentId } = await makeRevision('RELEASED');

    await expect(
      prisma.workItemDocument.create({
        data: {
          id: uuidv7(),
          organizationId,
          workItemId,
          documentId,
          linkKind: 'PINNED',
        },
      }),
    ).rejects.toThrow(/pin_matches_kind/i);
  });

  it('refuses a pin naming a revision of a different document', async () => {
    // Nothing tied `pinned_revision_id` to `document_id`, so a link could pin a
    // revision of an entirely unrelated document and read as perfectly valid.
    const { documentId } = await makeRevision('RELEASED');
    const { revisionId: foreignRevisionId } = await makeRevision('RELEASED');

    await expect(
      prisma.workItemDocument.create({
        data: {
          id: uuidv7(),
          organizationId,
          workItemId,
          documentId,
          linkKind: 'PINNED',
          pinnedRevisionId: foreignRevisionId,
        },
      }),
    ).rejects.toThrow(/foreign key|pinned_revision_id_fkey/i);
  });

  it('accepts the two shapes that are actually legal', async () => {
    // Negative tests alone cannot tell "correctly rejected" from "rejects
    // everything", so both positive shapes are stated.
    const pinned = await makeRevision('RELEASED');
    const tracking = await makeRevision('RELEASED');

    const pinnedLink = await prisma.workItemDocument.create({
      data: {
        id: uuidv7(),
        organizationId,
        workItemId,
        documentId: pinned.documentId,
        linkKind: 'PINNED',
        pinnedRevisionId: pinned.revisionId,
      },
    });
    expect(pinnedLink.pinnedRevisionId).toBe(pinned.revisionId);

    const trackingLink = await prisma.workItemDocument.create({
      data: {
        id: uuidv7(),
        organizationId,
        workItemId,
        documentId: tracking.documentId,
        linkKind: 'TRACKING',
      },
    });
    expect(trackingLink.pinnedRevisionId).toBeNull();
  });
});
