// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ADMIN_IDENTITY_ID,
  SYNTHETIC_ADMIN_PERSON_ID,
  SYNTHETIC_ENGINEER_PERSON_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_IDS,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaIdentityStore } from '../../src/identity/prisma-identity.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

const organizationId = SYNTHETIC_ORGANIZATION_ID;
// Random per run: activity events are append-only, so a constant id would
// collide with the previous run's un-deletable event.
const fixedEventId = randomUUID();
const fixedAiExecutionId = randomUUID();
const fixedAiAssistantRunId = randomUUID();

let prisma: PrismaService;

beforeAll(() => {
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma.roleAssignment.deleteMany({
    where: {
      organizationId,
      personId: SYNTHETIC_ENGINEER_PERSON_ID,
      roleId: {
        in: [SYNTHETIC_ROLE_IDS.TECHNICIAN_OPERATOR, SYNTHETIC_ROLE_IDS.FUNCTIONAL_MANAGER],
      },
    },
  });
  await prisma.authSession.deleteMany({
    where: { organizationId, tokenHash: { startsWith: 'synthetic-' } },
  });
  await prisma.$disconnect();
});

describe('M0.3: a ★ mutation writes its ActivityEvent in the same transaction', () => {
  it('persists the permission change and its audit event atomically', async () => {
    const store = new PrismaDirectoryStore(
      prisma,
      new AuditService(
        () => new Date(),
        () => fixedEventId,
      ),
    );

    const assignment = await store.assignRole({
      organizationId,
      personId: SYNTHETIC_ENGINEER_PERSON_ID,
      roleId: SYNTHETIC_ROLE_IDS.TECHNICIAN_OPERATOR,
      assignedByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      actorSessionId: null,
    });

    expect(assignment).not.toBeNull();

    const event = await prisma.activityEvent.findUnique({
      where: {
        id: fixedEventId,
      },
    });

    expect(event).toMatchObject({
      organizationId,
      action: 'directory.role_assignment.assign',
      objectType: 'RoleAssignment',
      objectId: assignment?.id,
      actorPersonId: SYNTHETIC_ADMIN_PERSON_ID,
    });
  });

  it('rolls the permission change back when the audit write fails', async () => {
    // Reusing the fixed event id forces a primary-key violation on the audit
    // insert inside the transaction; the assignment must not survive it.
    const store = new PrismaDirectoryStore(
      prisma,
      new AuditService(
        () => new Date(),
        () => fixedEventId,
      ),
    );

    await expect(
      store.assignRole({
        organizationId,
        personId: SYNTHETIC_ENGINEER_PERSON_ID,
        roleId: SYNTHETIC_ROLE_IDS.FUNCTIONAL_MANAGER,
        assignedByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
      }),
    ).rejects.toThrow();

    const orphaned = await prisma.roleAssignment.findFirst({
      where: {
        organizationId,
        personId: SYNTHETIC_ENGINEER_PERSON_ID,
        roleId: SYNTHETIC_ROLE_IDS.FUNCTIONAL_MANAGER,
      },
    });

    expect(orphaned).toBeNull();
  });
});

describe('D-0020: a session cannot exist without its authentication event', () => {
  const sessionId = randomUUID();

  it('persists the session and its issued event atomically', async () => {
    const store = new PrismaIdentityStore(
      prisma,
      new AuditService(
        () => new Date(),
        () => randomUUID(),
      ),
    );

    await store.createSession({
      id: sessionId,
      organizationId,
      personId: SYNTHETIC_ADMIN_PERSON_ID,
      identityId: SYNTHETIC_ADMIN_IDENTITY_ID,
      tokenHash: `synthetic-${sessionId}`,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const event = await prisma.activityEvent.findFirst({
      where: { organizationId, action: 'identity.session.issued', objectId: sessionId },
    });

    expect(event).not.toBeNull();
    expect(event?.actorPersonId).toBe(SYNTHETIC_ADMIN_PERSON_ID);
    // The token never reaches the trail — only the fact a session was issued.
    expect(JSON.stringify(event?.details)).not.toContain('synthetic-');
  });

  it('rolls the session back when the audit write fails', async () => {
    const orphanId = randomUUID();
    // The fixed id collides with the event written above, failing the audit
    // insert inside the transaction; the session must not survive it.
    const store = new PrismaIdentityStore(
      prisma,
      new AuditService(
        () => new Date(),
        () => fixedEventId,
      ),
    );

    await expect(
      store.createSession({
        id: orphanId,
        organizationId,
        personId: SYNTHETIC_ADMIN_PERSON_ID,
        identityId: SYNTHETIC_ADMIN_IDENTITY_ID,
        tokenHash: `synthetic-${orphanId}`,
        expiresAt: new Date(Date.now() + 3_600_000),
      }),
    ).rejects.toThrow();

    const orphaned = await prisma.authSession.findFirst({ where: { id: orphanId } });

    expect(orphaned).toBeNull();
  });
});

describe('M0.3: ActivityEvent and AIExecutionRecord have no update or delete path', () => {
  it('rejects raw UPDATE and DELETE at the database layer', async () => {
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
      await transaction.$executeRawUnsafe(`
        INSERT INTO assistant_runs (
          assistant_run_id,
          organization_id,
          program_id,
          project_id,
          requirement_set_id,
          source_requirement_id,
          tailoring_scheme_id,
          actor_person_id,
          model,
          reasoning_level,
          prompt_template_version,
          input_snapshot,
          input_sha256
        ) VALUES (
          '${fixedAiAssistantRunId}'::uuid,
          '${organizationId}'::uuid,
          '${randomUUID()}'::uuid,
          '${randomUUID()}'::uuid,
          '${randomUUID()}'::uuid,
          '${randomUUID()}'::uuid,
          '${randomUUID()}'::uuid,
          '${SYNTHETIC_ADMIN_PERSON_ID}'::uuid,
          'fake-deterministic',
          'high',
          'tailoring-assist/v2',
          '{
            "organizationId": "synthetic",
            "programId": "synthetic",
            "projectId": "synthetic",
            "requirementSetId": "synthetic",
            "sourceRequirementId": "synthetic",
            "requirement": {},
            "currentAssessment": null,
            "tailoringScheme": {},
            "scopeClaims": [],
            "evidenceSummaries": [],
            "humanQuestion": null,
            "additionalContext": null
          }'::jsonb,
          '${'a'.repeat(64)}'
        )
      `);
    });
    const recordData = {
      id: fixedAiExecutionId,
      organizationId,
      actorPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      actorSessionId: null,
      correlationId: fixedAiExecutionId,
      task: 'TAILORING_PROPOSAL',
      providerKind: 'fake',
      model: 'fake-deterministic',
      engine: 'in-process',
      promptTemplateVersion: 'tailoring-assist/v2',
      inputReference: {
        assistantRunId: fixedAiAssistantRunId,
        inputSha256: 'a'.repeat(64),
      },
      retrievalScope: { kind: 'NONE' },
      policyContext: {
        action: 'tailoring.assistant.request',
        roles: ['ADMIN'],
        permissionVersion: null,
      },
      outputHash: 'b'.repeat(64),
      citations: [],
      latencyMs: 1,
      limitations: 'Synthetic append-only integration fixture.',
      outcome: 'SUCCEEDED',
      failureCode: null,
      assistantRunId: fixedAiAssistantRunId,
      extractionRunId: null,
    };

    await expect(
      prisma.aiExecutionRecord.create({
        data: { ...recordData, id: randomUUID(), model: 'forged-model' },
      }),
    ).rejects.toThrow(/provenance must match/i);
    await expect(
      prisma.aiExecutionRecord.create({
        data: {
          ...recordData,
          id: randomUUID(),
          inputReference: {
            ...recordData.inputReference,
            inputSha256: 'd'.repeat(64),
          },
        },
      }),
    ).rejects.toThrow(/provenance must match/i);
    await expect(
      prisma.aiExecutionRecord.create({
        data: {
          ...recordData,
          id: randomUUID(),
          task: 'ORACLE_EXTRACTION_RESULT',
          model: null,
        },
      }),
    ).rejects.toThrow();

    await prisma.aiExecutionRecord.create({
      data: recordData,
    });

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE activity_events SET summary = 'tampered' WHERE activity_event_id = '${fixedEventId}'`,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM activity_events WHERE activity_event_id = '${fixedEventId}'`,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE ai_execution_records SET outcome = 'FAILED_PROVIDER' WHERE ai_execution_record_id = '${fixedAiExecutionId}'`,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM ai_execution_records WHERE ai_execution_record_id = '${fixedAiExecutionId}'`,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(prisma.$executeRawUnsafe('TRUNCATE ai_execution_records')).rejects.toThrow(
      /append-only|referenced in a foreign key constraint/,
    );

    const survivor = await prisma.activityEvent.findUnique({
      where: {
        id: fixedEventId,
      },
    });

    expect(survivor?.summary).not.toBe('tampered');

    const aiSurvivor = await prisma.aiExecutionRecord.findUnique({
      where: { id: fixedAiExecutionId },
    });
    expect(aiSurvivor?.outcome).toBe('SUCCEEDED');
  });
});
