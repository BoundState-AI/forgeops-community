// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  WORK_TRANSITION_CONTRACT_VERSION,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { EvidenceService } from '../../src/evidence/evidence.service';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaRelationshipsStore } from '../../src/relationships/prisma-relationships.store';
import { RelationshipsService } from '../../src/relationships/relationships.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';

let prisma: PrismaService;
let evidence: EvidenceService;
let work: WorkService;

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const requesterPerson = SYNTHETIC_ROLE_PEOPLE.ENGINEER;
const managerPerson = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER;
const reviewerPerson = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
const requester: AuthenticatedPrincipal = {
  organizationId,
  personId: requesterPerson.personId,
  sessionId: randomUUID(),
  displayName: requesterPerson.displayName,
  email: requesterPerson.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};
const manager: AuthenticatedPrincipal = {
  ...requester,
  personId: managerPerson.personId,
  displayName: managerPerson.displayName,
  email: managerPerson.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
};
const reviewer: AuthenticatedPrincipal = {
  ...requester,
  personId: reviewerPerson.personId,
  displayName: reviewerPerson.displayName,
  email: reviewerPerson.email,
  roleKeys: ['QUALITY_ENGINEER'],
};

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const relationships = new RelationshipsService(
    new PrismaRelationshipsStore(prisma, audit),
    policy,
  );
  evidence = new EvidenceService(new PrismaEvidenceStore(prisma, audit), policy, relationships);
  work = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
    evidence,
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('M2.4: database authority contract', () => {
  it('keeps every authoritative M2.4 row append-only', async () => {
    const tables = [
      'relationships',
      'relationship_state_events',
      'evidence_records',
      'evidence_bundles',
      'evidence_bundle_revisions',
      'evidence_bundle_members',
      'evidence_verification_events',
      'configuration_baselines',
      'baseline_impact_batches',
      'baseline_impact_items',
    ];
    const rows = await prisma.$queryRawUnsafe<Array<{ table_name: string; trigger_name: string }>>(
      `SELECT table_class.relname AS table_name, trigger.tgname AS trigger_name
         FROM pg_trigger trigger
         JOIN pg_class table_class ON table_class.oid=trigger.tgrelid
        WHERE NOT trigger.tgisinternal
          AND table_class.relname=ANY($1::text[])`,
      tables,
    );

    for (const table of tables) {
      expect(
        rows.some(
          (row) => row.table_name === table && row.trigger_name.endsWith('_no_update_delete'),
        ),
      ).toBe(true);
      expect(
        rows.some((row) => row.table_name === table && row.trigger_name.endsWith('_no_truncate')),
      ).toBe(true);
    }
  });

  it('uses deferred exact-transaction audit guards rather than time windows', async () => {
    const triggers = await prisma.$queryRawUnsafe<
      Array<{ trigger_name: string; deferred: boolean; initially_deferred: boolean }>
    >(
      `SELECT tgname AS trigger_name, tgdeferrable AS deferred, tginitdeferred AS initially_deferred
         FROM pg_trigger
        WHERE tgname LIKE 'm24\\_%\\_require_activity' ESCAPE '\\'`,
    );
    const functionRows = await prisma.$queryRawUnsafe<Array<{ definition: string }>>(
      `SELECT pg_get_functiondef(oid) AS definition
         FROM pg_proc
        WHERE proname='m24_require_activity_event'`,
    );
    const definition = functionRows[0]?.definition ?? '';

    expect(triggers).toHaveLength(10);
    expect(triggers.every((trigger) => trigger.deferred && trigger.initially_deferred)).toBe(true);
    expect(definition).toContain('transaction_id');
    expect(definition).toContain('actor_session_id');
    expect(definition).not.toMatch(/interval|occurred_at|best effort/i);
  });

  it('prevents bundle forks and keeps active cardinality and cycles trigger-owned', async () => {
    const indexes = await prisma.$queryRawUnsafe<Array<{ index_name: string; definition: string }>>(
      `SELECT indexname AS index_name, indexdef AS definition
         FROM pg_indexes
        WHERE schemaname='public'
          AND tablename IN ('relationships','evidence_bundle_revisions')`,
    );
    const triggers = await prisma.$queryRawUnsafe<Array<{ trigger_name: string }>>(
      `SELECT tgname AS trigger_name FROM pg_trigger WHERE NOT tgisinternal AND tgrelid='relationships'::regclass`,
    );

    expect(
      indexes.find((index) => index.index_name === 'evidence_bundle_revisions_one_successor_key')
        ?.definition,
    ).toMatch(/organization_id.*previous_revision_id.*WHERE.*previous_revision_id IS NOT NULL/i);
    expect(indexes.some((index) => index.index_name === 'rel_requested_by_one_active')).toBe(false);
    expect(triggers.map((trigger) => trigger.trigger_name)).toEqual(
      expect.arrayContaining(['m24_b_rel_cardinality_validate', 'm24_rel_cycle_check']),
    );
  });

  it('keeps both work evidence guards authoritative and free of unconditional bypasses', async () => {
    const functions = await prisma.$queryRawUnsafe<Array<{ name: string; definition: string }>>(
      `SELECT proname AS name, pg_get_functiondef(oid) AS definition
         FROM pg_proc
        WHERE proname IN (
          'm24_work_item_evidence_gate_satisfied',
          'm24_evidence_gate_required_for_verification',
          'm24_evidence_gate_retractable'
        )`,
    );
    const combined = functions.map((row) => row.definition).join('\n');

    expect(functions).toHaveLength(3);
    expect(combined).toContain('REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION');
    expect(combined).toContain('VERIFICATION_RETRACTABLE');
    expect(combined).not.toMatch(/prior_ok\s*:=\s*true|conservative|simplified projection/i);
  });

  it('keeps a decision-time bundle pin effective until genuine later WorkItem drift', async () => {
    const created = await work.create(requester, {
      title: `M2.4 evidence pin ${randomUUID().slice(0, 8)}`,
      description: 'Exercises bundle-pin evidence across the verification version increment.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
    });
    const executing = await prisma.workItem.update({
      where: { id: created.id },
      data: {
        state: 'IN_PROGRESS',
        accountableOwnerPersonId: manager.personId,
        acceptanceCriteria: 'The bundle pin remains effective across verification.',
        version: { increment: 1 },
      },
    });
    const completed = await work.transition(manager, created.id, {
      to: 'COMPLETE',
      expectedVersion: executing.version,
      idempotencyKey: `m2-4-complete-${randomUUID()}`,
    });
    const staged = await work.transition(manager, created.id, {
      to: 'IN_REVIEW',
      expectedVersion: completed.version,
      idempotencyKey: `m2-4-review-${randomUUID()}`,
    });
    const createdBundle = await evidence.createBundleWithRevision(
      { ...requester, sessionId: null },
      {
        linkedWorkItemId: created.id,
        revision: {
          completeness: 'COMPLETE',
          originatingSystem: 'M2.4 database contract',
          members: [
            {
              memberObjectType: 'WorkItem',
              memberObjectId: created.id,
              pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: staged.version },
              memberContentHash: null,
            },
          ],
        },
      },
    );
    await evidence.verify(
      { ...reviewer, sessionId: null },
      'EvidenceBundleRevision',
      createdBundle.revision.id,
      {
        outcome: 'VERIFIED',
        rationale: 'The captured WorkItem version is accepted for this decision.',
      },
    );

    const verified = await work.transition(reviewer, created.id, {
      to: 'VERIFIED',
      expectedVersion: staged.version,
      idempotencyKey: `m2-4-verify-${randomUUID()}`,
    });
    await expect(
      work.transition(reviewer, created.id, {
        to: 'IN_REVIEW',
        expectedVersion: verified.version,
        idempotencyKey: `m2-4-retract-${randomUUID()}`,
        rationale: 'Immediate retraction must remain blocked.',
      }),
    ).rejects.toMatchObject({
      code: 'TRANSITION_GUARD_FAILED',
      details: { guard: 'VERIFICATION_RETRACTABLE' },
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO "work_item_transitions" (
          "work_item_transition_id", "organization_id", "work_item_id",
          "from_state", "to_state", "actor_person_id", "contract_version",
          "rationale", "correlation_id", "work_item_version"
        ) VALUES (
          ${randomUUID()}::uuid, ${organizationId}::uuid, ${created.id}::uuid,
          'VERIFIED'::"work_item_state", 'IN_REVIEW'::"work_item_state", ${reviewer.personId}::uuid,
          ${WORK_TRANSITION_CONTRACT_VERSION}, 'Direct trigger regression', ${randomUUID()},
          ${verified.version + 1}
        )
      `,
    ).rejects.toThrow(/VERIFICATION_RETRACTABLE/);

    const drifted = await prisma.workItem.update({
      where: { id: created.id },
      data: { version: { increment: 1 } },
    });
    await expect(
      work.transition(reviewer, created.id, {
        to: 'IN_REVIEW',
        expectedVersion: drifted.version,
        idempotencyKey: `m2-4-retract-drift-${randomUUID()}`,
        rationale: 'The captured WorkItem pin is now stale.',
      }),
    ).resolves.toMatchObject({ state: 'IN_REVIEW', version: drifted.version + 1 });
  });
});
