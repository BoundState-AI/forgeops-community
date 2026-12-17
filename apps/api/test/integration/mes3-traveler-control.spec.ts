// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type Mes3TravelerRevision,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../src/app.module';
import { AuditService } from '../../src/audit/audit.service';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from '../../src/common/http/forgeops-exception.filter';
import { sameOriginMiddleware } from '../../src/common/http/same-origin.middleware';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;
let audit: AuditService;
let draftSequence = 0;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES3 integration requires an explicitly disposable database.');
  }
  process.env['FORGEOPS_CREDENTIALS_ENABLED'] = 'true';
  process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'] = 'false';
  const nestApp = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: true,
    bodyParser: false,
    logger: false,
  });
  nestApp.use(correlationMiddleware);
  nestApp.use(sameOriginMiddleware);
  nestApp.useBodyParser('json');
  nestApp.useGlobalFilters(new ForgeOpsExceptionFilter());
  nestApp.setGlobalPrefix('api/v1');
  await nestApp.listen(0, '127.0.0.1');
  app = nestApp;
  prisma = app.get(PrismaService);
  audit = app.get(AuditService);
  const address = app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
}, 60_000);

afterAll(async () => {
  try {
    if (prisma && issuedSessionIds.length > 0) {
      await prisma.authSession.updateMany({
        where: { id: { in: issuedSessionIds } },
        data: { revokedAt: new Date() },
      });
    }
  } finally {
    try {
      await app?.close();
    } finally {
      restoreEnvironment('FORGEOPS_CREDENTIALS_ENABLED', originalCredentialsEnabled);
      restoreEnvironment('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED', originalWorkerEnabled);
    }
  }
}, 60_000);

function restoreEnvironment(key: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, key);
  else process.env[key] = value;
}

async function login(email: string): Promise<string> {
  const response = await fetch(`${baseUrl}/auth/credentials/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      password: process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me',
    }),
  });
  expect(response.status).toBe(201);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  const principal = (await response.json()) as AuthenticatedPrincipal;
  expect(cookie).toBeTruthy();
  issuedSessionIds.push(principal.sessionId);
  return cookie as string;
}

function command(
  cookie: string | null,
  path: string,
  method: 'GET' | 'POST' | 'PATCH',
  body?: unknown,
  idempotencyKey?: string,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createDraft(
  cookie: string,
  processBaselineId: string,
  instruction: {
    documentId: string;
    revisionId: string;
  },
): Promise<Mes3TravelerRevision> {
  draftSequence += 1;
  const sequence = String(draftSequence);
  const response = await command(
    cookie,
    '/mes/travelers',
    'POST',
    {
      projectId: SYNTHETIC_PROJECT_ID,
      displayId: `TRV-SYN-MES3-${marker}-${sequence}`,
      processFamily: 'synthetic MES3 integration fixture',
      processBaselineId,
      operations: [
        {
          sequence: 1,
          operationKind: 'KITTING',
          displayId: `OP-SYN-${marker}-001`,
          instructionDocumentId: instruction.documentId,
          instructionRevisionId: instruction.revisionId,
          mandatory: true,
          predecessorSequences: [],
          processBaseline: null,
        },
      ],
    },
    `mes3-int-create-${marker}-${sequence}`,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { revision: Mes3TravelerRevision }).revision;
}

describe('MES3 authenticated traveler control', () => {
  it('Given a released synthetic baseline, When the full HTTP lifecycle races and retries, Then pins, cardinality, dispositions, audit, and SQL immutability remain fail-closed', async () => {
    const [qualityCookie, technicianCookie, releaseBaseline, verificationBaseline, instruction] =
      await Promise.all([
        login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
        login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
        prisma.configurationBaseline.findFirstOrThrow({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: SYNTHETIC_PROJECT_ID,
            purpose: 'RELEASE',
          },
          orderBy: { capturedAt: 'desc' },
        }),
        prisma.configurationBaseline.findFirstOrThrow({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: SYNTHETIC_PROJECT_ID,
            purpose: 'VERIFICATION',
          },
          orderBy: { capturedAt: 'desc' },
        }),
        prisma.documentRevision.findFirstOrThrow({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, state: 'RELEASED' },
          orderBy: [{ releasedAt: 'desc' }, { createdAt: 'desc' }],
        }),
      ]);

    const invalidDraft = await createDraft(qualityCookie, verificationBaseline.id, {
      documentId: instruction.documentId,
      revisionId: instruction.id,
    });
    const invalidRelease = await command(
      qualityCookie,
      `/mes/travelers/revisions/${invalidDraft.id}/release`,
      'POST',
      { expectedContentDigestSha256: invalidDraft.contentDigestSha256 },
      `mes3-int-invalid-release-${marker}`,
    );
    expect(invalidRelease.status).toBe(409);
    await expect(invalidRelease.json()).resolves.toMatchObject({ code: 'CONFLICT' });

    const correctedDraftResponse = await command(
      qualityCookie,
      `/mes/travelers/revisions/${invalidDraft.id}`,
      'PATCH',
      {
        processBaselineId: releaseBaseline.id,
        expectedContentDigestSha256: invalidDraft.contentDigestSha256,
      },
      `mes3-int-correct-draft-${marker}`,
    );
    expect(correctedDraftResponse.status).toBe(200);
    const correctedDraft = (await correctedDraftResponse.json()) as Mes3TravelerRevision;
    expect(correctedDraft.processBaselineId).toBe(releaseBaseline.id);

    const authenticatedRevisionRead = await command(
      qualityCookie,
      `/mes/travelers/revisions/${correctedDraft.id}`,
      'GET',
    );
    expect(authenticatedRevisionRead.status).toBe(200);
    const authenticatedDefinitionRead = await command(
      qualityCookie,
      `/mes/travelers/${correctedDraft.definitionId}`,
      'GET',
    );
    expect(authenticatedDefinitionRead.status).toBe(200);
    await expect(authenticatedDefinitionRead.json()).resolves.toMatchObject({
      definition: { id: correctedDraft.definitionId },
      revisions: [expect.objectContaining({ id: correctedDraft.id })],
    });

    const draft = await createDraft(qualityCookie, releaseBaseline.id, {
      documentId: instruction.documentId,
      revisionId: instruction.id,
    });
    const releaseBody = { expectedContentDigestSha256: draft.contentDigestSha256 };
    const releaseKeys = [`mes3-int-release-a-${marker}`, `mes3-int-release-b-${marker}`];
    const releases = await Promise.all(
      releaseKeys.map((key) =>
        command(
          qualityCookie,
          `/mes/travelers/revisions/${draft.id}/release`,
          'POST',
          releaseBody,
          key,
        ),
      ),
    );
    expect(releases.map((response) => response.status).sort()).toEqual([201, 409]);
    const winningIndex = releases.findIndex((response) => response.status === 201);
    const released = (await releases[winningIndex]!.json()) as Mes3TravelerRevision;
    const relationshipCount = await prisma.relationship.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        sourceObjectType: 'TravelerRevision',
        sourceObjectId: released.id,
        type: 'DERIVES_FROM',
      },
    });
    const auditBeforeReplay = await prisma.activityEvent.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, objectId: released.id },
    });
    const replay = await command(
      qualityCookie,
      `/mes/travelers/revisions/${draft.id}/release`,
      'POST',
      releaseBody,
      releaseKeys[winningIndex]!,
    );
    expect(replay.status).toBe(201);
    expect(
      await prisma.relationship.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          sourceObjectType: 'TravelerRevision',
          sourceObjectId: released.id,
          type: 'DERIVES_FROM',
        },
      }),
    ).toBe(relationshipCount);
    expect(
      await prisma.activityEvent.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID, objectId: released.id },
      }),
    ).toBe(auditBeforeReplay);

    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_revisions"
           SET "process_family" = 'forbidden released rewrite'
         WHERE "organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
           AND "traveler_revision_id" = ${released.id}::uuid
      `,
    ).rejects.toThrow(/immutable|released/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "relationships" (
          "relationship_id", "organization_id", "type",
          "source_object_type", "source_object_id",
          "target_object_type", "target_object_id", "target_revision_kind", "target_revision_ref",
          "created_by_person_id", "valid_from"
        ) VALUES (
          ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid, 'DERIVES_FROM',
          'TravelerRevision', ${released.id}::uuid,
          'Document', ${instruction.documentId}::uuid, 'DOCUMENT_REVISION',
          jsonb_build_object('kind', 'DOCUMENT_REVISION', 'revisionId', ${instruction.id}::text),
          ${SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId}::uuid, CURRENT_TIMESTAMP
        )
      `,
    ).rejects.toThrow(/disallowed endpoint pair/i);

    const forbiddenRelease = await command(
      technicianCookie,
      `/mes/travelers/revisions/${randomUUID()}/release`,
      'POST',
      { expectedContentDigestSha256: 'a'.repeat(64) },
      `mes3-int-forbidden-${marker}`,
    );
    expect(forbiddenRelease.status).toBe(403);
    const unauthenticatedRead = await command(
      null,
      `/mes/travelers/revisions/${released.id}`,
      'GET',
    );
    expect(unauthenticatedRead.status).toBe(401);

    const forgedSerialDisplayId = `UNIT-SYN-${marker}-FORGED`;
    const auditBeforeForgedRequest = await prisma.activityEvent.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
    });
    const forgedActorRequest = await command(
      qualityCookie,
      `/mes/travelers/revisions/${released.id}/instances`,
      'POST',
      {
        displayId: `TRV-SYN-${marker}-INST-FORGED`,
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: randomUUID(),
        serializedUnitDisplayId: forgedSerialDisplayId,
        actorPersonId: randomUUID(),
        actorSessionId: randomUUID(),
      },
      `mes3-int-forged-actor-${marker}`,
    );
    expect(forgedActorRequest.status).toBe(422);
    await expect(forgedActorRequest.json()).resolves.toMatchObject({ code: 'VALIDATION' });
    expect(
      await prisma.travelerInstance.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          serializedUnitDisplayId: forgedSerialDisplayId,
        },
      }),
    ).toBe(0);
    expect(
      await prisma.activityEvent.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
    ).toBe(auditBeforeForgedRequest);

    const serialIdentityId = randomUUID();
    const instanceRequests = ['A', 'B'].map((suffix) =>
      command(
        qualityCookie,
        `/mes/travelers/revisions/${released.id}/instances`,
        'POST',
        {
          displayId: `TRV-SYN-${marker}-INST-${suffix}`,
          cardinality: 'SERIALIZED_UNIT',
          serializedUnitIdentityId: serialIdentityId,
          serializedUnitDisplayId: `UNIT-SYN-${marker}`,
        },
        `mes3-int-instance-${suffix}-${marker}`,
      ),
    );
    const instances = await Promise.all(instanceRequests);
    expect(instances.map((response) => response.status).sort()).toEqual([201, 409]);
    const instance = (await instances.find((response) => response.status === 201)!.json()) as {
      id: string;
    };
    expect(
      await prisma.travelerInstance.count({
        where: { serializedUnitIdentityId: serialIdentityId },
      }),
    ).toBe(1);

    const reusedVisibleSerial = await command(
      qualityCookie,
      `/mes/travelers/revisions/${released.id}/instances`,
      'POST',
      {
        displayId: `TRV-SYN-${marker}-INST-REUSED-SERIAL`,
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: randomUUID(),
        serializedUnitDisplayId: `UNIT-SYN-${marker}`,
      },
      `mes3-int-visible-serial-reuse-${marker}`,
    );
    expect(reusedVisibleSerial.status).toBe(409);
    expect(
      await prisma.travelerInstance.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          serializedUnitDisplayId: `UNIT-SYN-${marker}`,
        },
      }),
    ).toBe(1);

    const secondInstanceResponse = await command(
      qualityCookie,
      `/mes/travelers/revisions/${released.id}/instances`,
      'POST',
      {
        displayId: `TRV-SYN-${marker}-INST-C`,
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: randomUUID(),
        serializedUnitDisplayId: `UNIT-SYN-${marker}-C`,
      },
      `mes3-int-instance-c-${marker}`,
    );
    expect(secondInstanceResponse.status).toBe(201);
    const secondInstance = (await secondInstanceResponse.json()) as { id: string };

    const successorResponse = await command(
      qualityCookie,
      `/mes/travelers/revisions/${released.id}/supersede`,
      'POST',
      { rationale: 'Synthetic integration successor.' },
      `mes3-int-successor-${marker}`,
    );
    expect(successorResponse.status).toBe(201);
    const successor = ((await successorResponse.json()) as { draft: Mes3TravelerRevision }).draft;
    const successorRelease = await command(
      qualityCookie,
      `/mes/travelers/revisions/${successor.id}/release`,
      'POST',
      { expectedContentDigestSha256: successor.contentDigestSha256 },
      `mes3-int-successor-release-${marker}`,
    );
    expect(successorRelease.status).toBe(201);

    const completeResponses = await Promise.all(
      ['a', 'b'].map((suffix) =>
        command(
          qualityCookie,
          `/mes/instances/${instance.id}/supersession-dispositions`,
          'POST',
          {
            disposition: 'COMPLETE_UNDER_OLD_REVISION',
            fromRevisionId: released.id,
            rationale: 'Synthetic explicit complete-under-old decision.',
            inputDigestSha256: 'b'.repeat(64),
          },
          `mes3-int-complete-${suffix}-${marker}`,
        ),
      ),
    );
    expect(completeResponses.map((response) => response.status).sort()).toEqual([201, 409]);

    const migrateResponses = await Promise.all(
      ['a', 'b'].map((suffix) =>
        command(
          qualityCookie,
          `/mes/instances/${secondInstance.id}/supersession-dispositions`,
          'POST',
          {
            disposition: 'MIGRATE_TO_NEW_REVISION',
            fromRevisionId: released.id,
            targetRevisionId: successor.id,
            rationale: 'Synthetic explicit migration decision.',
            inputDigestSha256: 'c'.repeat(64),
          },
          `mes3-int-migrate-${suffix}-${marker}`,
        ),
      ),
    );
    expect(migrateResponses.map((response) => response.status).sort()).toEqual([201, 409]);
    const migrated = await command(qualityCookie, `/mes/instances/${secondInstance.id}`, 'GET');
    expect(migrated.status).toBe(200);
    await expect(migrated.json()).resolves.toMatchObject({
      currentBinding: { travelerRevisionId: successor.id, bindingKind: 'MIGRATION' },
    });

    const observationCountBeforeForgedTime = await prisma.travelerErpWorkOrderObservation.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
    });
    const forgedCommitTimeResponse = await command(
      qualityCookie,
      `/mes/instances/${instance.id}/erp-observations`,
      'POST',
      {
        sourceShape: 'EPICOR_SHAPED',
        expectedExternalWorkOrderId: `WO-SYN-${marker}-MISSING`,
        expectedObservedRevision: '999',
        forgeopsCommitTime: '2026-08-27T12:00:00.000Z',
      },
      `mes3-int-erp-forged-time-${marker}`,
    );
    expect(forgedCommitTimeResponse.status).toBe(422);
    await expect(forgedCommitTimeResponse.json()).resolves.toMatchObject({ code: 'VALIDATION' });
    expect(
      await prisma.travelerErpWorkOrderObservation.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
    ).toBe(observationCountBeforeForgedTime);

    const invalidObservationResponse = await command(
      qualityCookie,
      `/mes/instances/${instance.id}/erp-observations`,
      'POST',
      {
        sourceShape: 'EPICOR_SHAPED',
        expectedExternalWorkOrderId: `WO-SYN-${marker}-MISSING`,
        expectedObservedRevision: '999',
      },
      `mes3-int-erp-invalid-${marker}`,
    );
    expect(invalidObservationResponse.status).toBe(201);
    const invalidObservation = (await invalidObservationResponse.json()) as {
      id: string;
      adapterStatus: string;
    };
    expect(invalidObservation.adapterStatus).not.toBe('OK');
    const invalidAssociation = await command(
      qualityCookie,
      `/mes/instances/${instance.id}/erp-associations`,
      'POST',
      {
        observationId: invalidObservation.id,
        expectedExternalWorkOrderId: `WO-SYN-${marker}-MISSING`,
        expectedObservedRevision: '999',
      },
      `mes3-int-associate-invalid-${marker}`,
    );
    expect(invalidAssociation.status).toBe(409);
    expect(
      await prisma.travelerErpWorkOrderObservation.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID, id: invalidObservation.id },
      }),
    ).toBe(1);
    expect(
      await prisma.travelerErpWorkOrderAssociation.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID, observationId: invalidObservation.id },
      }),
    ).toBe(0);

    const pendingImpactDraft = await createDraft(qualityCookie, releaseBaseline.id, {
      documentId: instruction.documentId,
      revisionId: instruction.id,
    });
    const pendingImpactBatchId = randomUUID();
    await prisma.$transaction(async (transaction) => {
      await transaction.baselineImpactBatch.create({
        data: {
          id: pendingImpactBatchId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          baselineId: releaseBaseline.id,
          ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          ownerSessionId: null,
          maxDepth: 1,
          scopedObjectTypes: ['TravelerRevision'],
          status: 'PENDING',
          itemCount: 0,
          truncatedAtDepth: null,
          createdAt: new Date(),
          evaluatedAt: null,
        },
      });
      await audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        actorSessionId: null,
        action: 'baseline.impact.evaluate',
        objectType: 'ConfigurationBaseline',
        objectId: releaseBaseline.id,
        summary: 'Recorded synthetic pending baseline impact evaluation.',
        details: { batchId: pendingImpactBatchId, status: 'PENDING' },
      });
    });
    const pendingImpactRelease = await command(
      qualityCookie,
      `/mes/travelers/revisions/${pendingImpactDraft.id}/release`,
      'POST',
      { expectedContentDigestSha256: pendingImpactDraft.contentDigestSha256 },
      `mes3-int-pending-impact-release-${marker}`,
    );
    expect(pendingImpactRelease.status).toBe(409);
    await expect(pendingImpactRelease.json()).resolves.toMatchObject({ code: 'CONFLICT' });
    await expect(
      prisma.travelerRevision.findUniqueOrThrow({ where: { id: pendingImpactDraft.id } }),
    ).resolves.toMatchObject({ state: 'DRAFT' });
  }, 120_000);
});
