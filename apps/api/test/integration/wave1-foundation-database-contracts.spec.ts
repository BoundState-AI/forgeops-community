// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService, type Prisma } from '../../src/infrastructure/database/prisma.service';

const describeWithDatabase = process.env['DATABASE_URL'] ? describe : describe.skip;

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const projectId = SYNTHETIC_PROJECT_ID;
const managerPersonId = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId;
const managerRoleId = SYNTHETIC_ROLE_IDS.PROGRAM_PROJECT_MANAGER;
const administratorPersonId = SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId;
const administratorSessionId = '0190f000-0000-7000-8000-0000000000a4';

let prisma: PrismaService;
let governanceClassification: 'UNKNOWN' | 'SYNTHETIC';
let persistedMembershipId: string;
let persistedSourceIntakeId: string;

type Transaction = Prisma.TransactionClient;

interface AuditInput {
  action: string;
  objectType: 'ProjectMembership' | 'SourceIntake';
  objectId: string;
  actorPersonId: string;
  actorSessionId?: string;
}

interface SourceIntakeInput {
  id: string;
  projectId?: string;
  governanceClassification?: 'UNKNOWN' | 'SYNTHETIC';
}

async function rowExists(table: 'project_memberships' | 'source_intakes', id: string) {
  const identifierColumn =
    table === 'project_memberships' ? 'project_membership_id' : 'source_intake_id';
  const rows = await prisma.$queryRawUnsafe<Array<{ present: boolean }>>(
    `SELECT EXISTS (SELECT 1 FROM "${table}" WHERE "${identifierColumn}" = $1::uuid) AS "present"`,
    id,
  );
  return rows[0]?.present ?? false;
}

async function insertActivityEvent(transaction: Transaction, input: AuditInput): Promise<string> {
  const eventId = randomUUID();
  const correlationId = `wave1-db-${randomUUID()}`;
  const details = JSON.stringify({ fixture: true, synthetic: true });

  await transaction.$executeRaw`
    INSERT INTO "activity_events" (
      "activity_event_id",
      "organization_id",
      "actor_person_id",
      "actor_session_id",
      "action",
      "object_type",
      "object_id",
      "correlation_id",
      "summary",
      "details"
    ) VALUES (
      CAST(${eventId} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${input.actorPersonId} AS uuid),
      CAST(${input.actorSessionId ?? null} AS uuid),
      ${input.action},
      ${input.objectType},
      CAST(${input.objectId} AS uuid),
      ${correlationId},
      ${`Synthetic Wave 1 database-contract audit for ${input.objectType}.`},
      CAST(${details} AS jsonb)
    )
  `;

  return eventId;
}

async function insertProjectMembership(
  transaction: Transaction,
  membershipId: string,
  input: { personId?: string; roleId?: string; projectId?: string } = {},
): Promise<void> {
  await transaction.$executeRaw`
    INSERT INTO "project_memberships" (
      "project_membership_id",
      "organization_id",
      "project_id",
      "person_id",
      "role_id",
      "assigned_by_person_id"
    ) VALUES (
      CAST(${membershipId} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${input.projectId ?? projectId} AS uuid),
      CAST(${input.personId ?? managerPersonId} AS uuid),
      CAST(${input.roleId ?? managerRoleId} AS uuid),
      CAST(${managerPersonId} AS uuid)
    )
  `;
}

async function insertPendingSourceIntake(
  transaction: Transaction,
  input: SourceIntakeInput,
): Promise<void> {
  const intakeProjectId = input.projectId ?? projectId;
  const fileName = `synthetic-wave1-${input.id}.txt`;
  const objectKey =
    `organizations/${organizationId}/projects/${intakeProjectId}` +
    `/source-intakes/${input.id}/original`;

  await transaction.$executeRaw`
    INSERT INTO "source_intakes" (
      "source_intake_id",
      "organization_id",
      "project_id",
      "governance_classification",
      "file_name",
      "sanitized_file_name",
      "extension",
      "declared_media_type",
      "declared_byte_length",
      "retention_policy",
      "storage_bucket",
      "storage_object_key",
      "created_by_person_id",
      "actor_session_id",
      "updated_at"
    ) VALUES (
      CAST(${input.id} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${intakeProjectId} AS uuid),
      CAST(${input.governanceClassification ?? governanceClassification} AS "project_governance_classification"),
      ${fileName},
      ${fileName},
      'txt',
      'text/plain',
      64,
      CAST('PROJECT_LIFETIME' AS "source_intake_retention_policy"),
      'synthetic-wave1-quarantine',
      ${objectKey},
      CAST(${administratorPersonId} AS uuid),
      CAST(${administratorSessionId} AS uuid),
      CURRENT_TIMESTAMP
    )
  `;
}

async function insertSyntheticForeignTenantProgram(
  transaction: Transaction,
): Promise<{ organizationId: string; programId: string }> {
  const foreignOrganizationId = randomUUID();
  const foreignProgramId = randomUUID();

  await transaction.$executeRaw`
    INSERT INTO "organizations" (
      "organization_id",
      "legal_name",
      "display_name",
      "status",
      "timezone",
      "data_retention_policy",
      "security_configuration",
      "updated_at"
    ) VALUES (
      CAST(${foreignOrganizationId} AS uuid),
      'Synthetic Foreign Wave 1 Organization',
      'Synthetic Foreign Wave 1',
      'ACTIVE',
      'UTC',
      CAST('{"fixture":true,"synthetic":true}' AS jsonb),
      CAST('{"fixture":true,"controlledDataAdmitted":false}' AS jsonb),
      CURRENT_TIMESTAMP
    )
  `;

  await transaction.$executeRaw`
    INSERT INTO "programs" (
      "program_id",
      "organization_id",
      "name",
      "description",
      "status",
      "updated_at"
    ) VALUES (
      CAST(${foreignProgramId} AS uuid),
      CAST(${foreignOrganizationId} AS uuid),
      ${`Synthetic foreign program ${foreignProgramId}`},
      'Synthetic cross-tenant database-contract fixture.',
      'ACTIVE',
      CURRENT_TIMESTAMP
    )
  `;

  return { organizationId: foreignOrganizationId, programId: foreignProgramId };
}

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error(
      'Wave 1 database-contract integration requires FORGEOPS_TEST_DATABASE_DISPOSABLE=true.',
    );
  }

  prisma = new PrismaService();
  await prisma.$connect();

  const [fixture] = await prisma.$queryRaw<
    Array<{
      governanceClassification: 'UNKNOWN' | 'SYNTHETIC';
      managerAssignmentPresent: boolean;
      administratorSessionPresent: boolean;
    }>
  >`
    SELECT
      project."governance_classification"::text AS "governanceClassification",
      EXISTS (
        SELECT 1
        FROM "role_assignments" assignment
        WHERE assignment."organization_id" = CAST(${organizationId} AS uuid)
          AND assignment."person_id" = CAST(${managerPersonId} AS uuid)
          AND assignment."role_id" = CAST(${managerRoleId} AS uuid)
      ) AS "managerAssignmentPresent",
      EXISTS (
        SELECT 1
        FROM "auth_sessions" session
        WHERE session."organization_id" = CAST(${organizationId} AS uuid)
          AND session."person_id" = CAST(${administratorPersonId} AS uuid)
          AND session."auth_session_id" = CAST(${administratorSessionId} AS uuid)
      ) AS "administratorSessionPresent"
    FROM "projects" project
    WHERE project."organization_id" = CAST(${organizationId} AS uuid)
      AND project."project_id" = CAST(${projectId} AS uuid)
  `;

  if (!fixture?.managerAssignmentPresent || !fixture.administratorSessionPresent) {
    throw new Error('Wave 1 database-contract integration requires the synthetic seed fixture.');
  }
  governanceClassification = fixture.governanceClassification;
});

afterAll(async () => {
  await prisma?.$disconnect();
});

describeWithDatabase('Wave 1 foundation PostgreSQL contracts', () => {
  it('rejects a project whose program belongs to another organization', async () => {
    const forgedProjectId = randomUUID();

    await expect(
      prisma.$transaction(async (transaction) => {
        const foreign = await insertSyntheticForeignTenantProgram(transaction);
        await transaction.$executeRaw`
          INSERT INTO "projects" (
            "project_id",
            "organization_id",
            "program_id",
            "name",
            "description",
            "status",
            "updated_at"
          ) VALUES (
            CAST(${forgedProjectId} AS uuid),
            CAST(${organizationId} AS uuid),
            CAST(${foreign.programId} AS uuid),
            ${`Synthetic cross-tenant project ${forgedProjectId}`},
            'Must be refused by the organization/program composite foreign key.',
            'ACTIVE',
            CURRENT_TIMESTAMP
          )
        `;
      }),
    ).rejects.toThrow(/projects_organization_id_program_id_fkey|foreign key/iu);
  });

  it('rejects project membership that would mint a role assignment', async () => {
    const membershipId = randomUUID();

    await expect(
      prisma.$transaction((transaction) =>
        insertProjectMembership(transaction, membershipId, {
          personId: administratorPersonId,
          roleId: managerRoleId,
        }),
      ),
    ).rejects.toThrow(/project_memberships_organization_id_person_id_role_id_fkey|foreign key/iu);
    expect(await rowExists('project_memberships', membershipId)).toBe(false);
  });

  it('rolls back a ProjectMembership insert without a same-transaction ActivityEvent', async () => {
    const membershipId = randomUUID();

    await expect(
      prisma.$transaction((transaction) => insertProjectMembership(transaction, membershipId)),
    ).rejects.toThrow(/project_memberships.*ActivityEvent.*same transaction/iu);
    expect(await rowExists('project_memberships', membershipId)).toBe(false);
  });

  it('permits an audited ProjectMembership insert and stamps the same transaction', async () => {
    persistedMembershipId = randomUUID();
    let activityEventId = '';

    await prisma.$transaction(async (transaction) => {
      await insertProjectMembership(transaction, persistedMembershipId);
      activityEventId = await insertActivityEvent(transaction, {
        action: 'programs.project_membership.assign',
        objectType: 'ProjectMembership',
        objectId: persistedMembershipId,
        actorPersonId: managerPersonId,
      });
    });

    const [pair] = await prisma.$queryRaw<Array<{ sameTransaction: boolean }>>`
      SELECT membership."transaction_id" = event."transaction_id" AS "sameTransaction"
      FROM "project_memberships" membership
      JOIN "activity_events" event
        ON event."organization_id" = membership."organization_id"
       AND event."activity_event_id" = CAST(${activityEventId} AS uuid)
      WHERE membership."project_membership_id" = CAST(${persistedMembershipId} AS uuid)
    `;
    expect(pair?.sameTransaction).toBe(true);
  });

  it('rejects ProjectMembership UPDATE and DELETE', async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "project_memberships"
        SET "assigned_at" = CURRENT_TIMESTAMP
        WHERE "project_membership_id" = CAST(${persistedMembershipId} AS uuid)
      `,
    ).rejects.toThrow(/project memberships are append-only/iu);

    await expect(
      prisma.$executeRaw`
        DELETE FROM "project_memberships"
        WHERE "project_membership_id" = CAST(${persistedMembershipId} AS uuid)
      `,
    ).rejects.toThrow(/project memberships are append-only/iu);
    expect(await rowExists('project_memberships', persistedMembershipId)).toBe(true);
  });

  it('rolls back a valid PENDING SourceIntake without a same-transaction ActivityEvent', async () => {
    const sourceIntakeId = randomUUID();

    await expect(
      prisma.$transaction((transaction) =>
        insertPendingSourceIntake(transaction, { id: sourceIntakeId }),
      ),
    ).rejects.toThrow(/source intake transition requires an ActivityEvent.*same transaction/iu);
    expect(await rowExists('source_intakes', sourceIntakeId)).toBe(false);
  });

  it('permits an audited PENDING SourceIntake insert and stamps the same transaction', async () => {
    persistedSourceIntakeId = randomUUID();
    let activityEventId = '';

    await prisma.$transaction(async (transaction) => {
      await insertPendingSourceIntake(transaction, { id: persistedSourceIntakeId });
      activityEventId = await insertActivityEvent(transaction, {
        action: 'tailoring.source_intake.create',
        objectType: 'SourceIntake',
        objectId: persistedSourceIntakeId,
        actorPersonId: administratorPersonId,
        actorSessionId: administratorSessionId,
      });
    });

    const [pair] = await prisma.$queryRaw<Array<{ sameTransaction: boolean }>>`
      SELECT intake."transaction_id" = event."transaction_id" AS "sameTransaction"
      FROM "source_intakes" intake
      JOIN "activity_events" event
        ON event."organization_id" = intake."organization_id"
       AND event."activity_event_id" = CAST(${activityEventId} AS uuid)
      WHERE intake."source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
    `;
    expect(pair?.sameTransaction).toBe(true);
  });

  it('rolls back a legal protected transition without a same-transaction ActivityEvent', async () => {
    const uploadAttemptId = randomUUID();

    await expect(
      prisma.$transaction(
        (transaction) => transaction.$executeRaw`
        UPDATE "source_intakes"
        SET
          "upload_state" = CAST('UPLOADING' AS "source_intake_upload_state"),
          "upload_attempt_id" = CAST(${uploadAttemptId} AS uuid),
          "multipart_upload_id" = ${`synthetic-multipart-${uploadAttemptId}`},
          "upload_started_at" = CURRENT_TIMESTAMP,
          "updated_at" = CURRENT_TIMESTAMP
        WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
      `,
      ),
    ).rejects.toThrow(/source intake transition requires an ActivityEvent.*same transaction/iu);

    const [state] = await prisma.$queryRaw<Array<{ uploadState: string }>>`
      SELECT "upload_state"::text AS "uploadState"
      FROM "source_intakes"
      WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
    `;
    expect(state?.uploadState).toBe('PENDING');
  });

  it('rolls back a direct scan-attempt timestamp mutation without a same-transaction ActivityEvent', async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "source_intakes"
        SET "scan_started_at" = CURRENT_TIMESTAMP
        WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
      `,
    ).rejects.toThrow(/source intake transition requires an ActivityEvent.*same transaction/iu);

    const [state] = await prisma.$queryRaw<Array<{ scanStartedAt: Date | null }>>`
      SELECT "scan_started_at" AS "scanStartedAt"
      FROM "source_intakes"
      WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
    `;
    expect(state?.scanStartedAt).toBeNull();
  });

  it('rejects an illegal SourceIntake lifecycle transition and DELETE', async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "source_intakes"
        SET
          "upload_state" = CAST('COMPLETED' AS "source_intake_upload_state"),
          "status" = CAST('ACCEPTED' AS "source_intake_status"),
          "updated_at" = CURRENT_TIMESTAMP
        WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
      `,
    ).rejects.toThrow(/illegal source intake upload-state transition/iu);

    await expect(
      prisma.$executeRaw`
        DELETE FROM "source_intakes"
        WHERE "source_intake_id" = CAST(${persistedSourceIntakeId} AS uuid)
      `,
    ).rejects.toThrow(/source intakes cannot be deleted/iu);
    expect(await rowExists('source_intakes', persistedSourceIntakeId)).toBe(true);
  });
});
