// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** MES5 genealogy, deterministic as-built, and acceptance integration proof. */

import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  MES0_DISPLAY,
  MES0_FOREIGN_PROJECT_ID,
  MES0_PUMP_COVER_IDS,
  MES4A_SYNTHETIC_VISIBILITY,
  Mes5AsBuiltDocumentSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../src/app.module';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from '../../src/common/http/forgeops-exception.filter';
import { sameOriginMiddleware } from '../../src/common/http/same-origin.middleware';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaMesTravelerStore } from '../../src/mes-traveler/prisma-mes-traveler.store';
import { createIsolatedExecutionTraveler } from '../support/mes-execution-fixture';

type AuthContext = { cookie: string; principal: AuthenticatedPrincipal };
type JsonObject = Record<string, unknown>;

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
const terminalId = `TERM-SYN-MES5-${marker}`;

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES5 integration requires an explicitly disposable database.');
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

async function login(email: string): Promise<AuthContext> {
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
  return { cookie: cookie as string, principal };
}

function request(
  context: AuthContext,
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
  idempotencyKey?: string,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      cookie: context.cookie,
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function json(response: Response): Promise<JsonObject> {
  return (await response.json()) as JsonObject;
}

async function expectConflict(response: Response, detailCode: string): Promise<void> {
  expect(response.status).toBe(409);
  const body = await json(response);
  expect(body.code).toBe('CONFLICT');
  expect((body.details as JsonObject | undefined)?.code).toBe(detailCode);
}

function startBody(revisionId: string): JsonObject {
  return {
    expectedRevisionId: revisionId,
    terminalId,
    equipment: {
      kind: 'MES0_EQUIPMENT_SNAPSHOT',
      equipmentId: MES0_DISPLAY.equipment,
      configurationRevision: 'SYN-MES5-1',
      allowlisted: true,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
    },
    fixture: {
      kind: 'MES0_FIXTURE_SNAPSHOT',
      fixtureId: MES0_DISPLAY.fixture,
      revision: 'SYN-MES5-1',
      allowlisted: true,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
    },
    metrology: {
      kind: 'MES0_METROLOGY_SNAPSHOT',
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC_FIXTURE_METHOD',
      validity: 'VALID',
      allowlisted: true,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
    },
  };
}

async function startOperation(
  context: AuthContext,
  instanceId: string,
  sequence: number,
  revisionId: string,
  idempotencyKey: string,
): Promise<JsonObject> {
  const response = await request(
    context,
    `/mes/instances/${instanceId}/operations/${sequence}/start`,
    'POST',
    startBody(revisionId),
    idempotencyKey,
  );
  expect(response.status).toBe(201);
  return json(response);
}

async function completeOperation(
  context: AuthContext,
  operationId: string,
  key: string,
): Promise<void> {
  const response = await request(
    context,
    `/mes/operations/${operationId}/transitions`,
    'POST',
    { toState: 'COMPLETE', terminalId },
    key,
  );
  expect(response.status).toBe(201);
}

async function registerIdentity(
  context: AuthContext,
  projectId: string,
  body: JsonObject,
  key: string,
): Promise<JsonObject> {
  const response = await request(
    context,
    `/mes/projects/${projectId}/genealogy/identities`,
    'POST',
    body,
    key,
  );
  const responseBody = await json(response);
  expect(response.status, JSON.stringify(responseBody)).toBe(201);
  return responseBody;
}

async function cloneFeedstockLot(sourceLotId: string, suffix: string): Promise<string> {
  const source = await prisma.feedstockLot.findFirstOrThrow({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID, id: sourceLotId },
  });
  const id = randomUUID();
  await prisma.feedstockLot.create({
    data: {
      id,
      organizationId: source.organizationId,
      projectId: source.projectId,
      pilotId: source.pilotId,
      productId: source.productId,
      materialIdentityId: source.materialIdentityId,
      materialIdentityKey: source.materialIdentityKey,
      displayKey: `${source.displayKey}-MES5-${marker}-${suffix}`.slice(0, 120),
      originOperation: source.originOperation,
      originOperationId: source.originOperationId,
      supplierLotCode: `${source.supplierLotCode}-MES5-${marker}-${suffix}`.slice(0, 120),
      receivedAt: source.receivedAt,
    },
  });
  return id;
}

async function appendGenealogy(
  context: AuthContext,
  projectId: string,
  body: JsonObject,
  key: string,
): Promise<Response> {
  return request(context, `/mes/projects/${projectId}/genealogy/edges`, 'POST', body, key);
}

async function captureActual(
  context: AuthContext,
  operationId: string,
  key: string,
  overrides: JsonObject = {},
): Promise<JsonObject> {
  const response = await request(
    context,
    `/mes/operations/${operationId}/actuals`,
    'POST',
    {
      name: 'synthetic_process_pressure',
      numericValue: '12.1',
      unit: 'kPa',
      qualifier: 'SYNTHETIC_CELL_GAS',
      valueRole: 'MEASURED_ACTUAL',
      captureSource: 'OPERATOR_ENTERED',
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC_FIXTURE_METHOD',
      samplingBasis: 'single operator reading',
      sampleTime: {
        value: new Date(Date.now() - 1_000).toISOString(),
        source: 'OPERATOR_ENTERED',
        role: 'OBSERVATION',
      },
      captureStatus: 'COMPLETE',
      ...overrides,
    },
    key,
  );
  expect(response.status).toBe(201);
  return json(response);
}

async function recordBuyoff(
  context: AuthContext,
  operationId: string,
  role: 'OPERATOR' | 'INSPECTOR',
  key: string,
): Promise<void> {
  const response = await request(
    context,
    `/mes/operations/${operationId}/buyoffs`,
    'POST',
    { role, terminalId, contentDigestSha256: hashCanonicalJson({ operationId, role, marker }) },
    key,
  );
  expect(response.status).toBe(201);
}

async function currentAcceptance(
  context: AuthContext,
  instanceId: string,
  cutoff: string,
  key: string,
): Promise<JsonObject> {
  const response = await request(
    context,
    `/mes/instances/${instanceId}/acceptance/evaluate`,
    'POST',
    { cutoff },
    key,
  );
  expect(response.status).toBe(201);
  return json(response);
}

describe('MES5 genealogy, as-built, and acceptance', () => {
  it('proves conservation, deterministic acceptance/export, correction impact, and SQL guard rails', async () => {
    const [operator, inspector] = await Promise.all([
      login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
      login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
    ]);
    const sourceBinding = await prisma.travelerInstanceRevisionBinding.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
      },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });
    const instance = await createIsolatedExecutionTraveler({
      store: app.get(PrismaMesTravelerStore),
      revisionId: sourceBinding.revisionId,
      actorPersonId: inspector.principal.personId,
      actorSessionId: inspector.principal.sessionId,
      marker: `MES5-${marker}`,
    });
    const binding = await prisma.travelerInstanceRevisionBinding.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });
    const evidenceRecords = await prisma.evidenceRecord.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const verifiedEvidence = (
      await Promise.all(
        evidenceRecords.map(async (record) => {
          const latest = await prisma.evidenceVerificationEvent.findFirst({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, evidenceObjectId: record.id },
            orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }],
          });
          return latest?.outcome === 'VERIFIED' ? record : null;
        }),
      )
    ).find((record): record is (typeof evidenceRecords)[number] => record !== null);
    expect(verifiedEvidence).toBeTruthy();

    const [lotFeedstockId, raceFeedstockId] = await Promise.all([
      cloneFeedstockLot('0190f000-0000-7000-8000-000000000e10', 'PRIMARY'),
      cloneFeedstockLot('0190f000-0000-7000-8000-000000000e11', 'RACE'),
    ]);

    const serializedBody = {
      identityKind: 'SERIALIZED_UNIT',
      displayId: `MES5-${marker}-PUMP_COVER`,
      quantityUnit: 'EACH',
      issuedQuantity: 1,
      serializedUnitIdentityId: instance.serializedUnitIdentityId,
      travelerInstanceId: instance.id,
      marking: { serial: instance.serializedUnitDisplayId, markingSource: 'SYNTHETIC' },
      markingKnown: true,
    } satisfies JsonObject;
    const serialized = await registerIdentity(
      operator,
      SYNTHETIC_PROJECT_ID,
      serializedBody,
      `mes5-serial-${marker}`,
    );
    const serializedRetry = await registerIdentity(
      operator,
      SYNTHETIC_PROJECT_ID,
      serializedBody,
      `mes5-serial-${marker}`,
    );
    expect(serializedRetry.id).toBe(serialized.id);

    const lot = await registerIdentity(
      operator,
      SYNTHETIC_PROJECT_ID,
      {
        identityKind: 'LOT_CONTROLLED',
        displayId: `MES5-${marker}-POWDER`,
        quantityUnit: 'g',
        issuedQuantity: 500,
        feedstockLotId: lotFeedstockId,
        marking: {
          lot: '0190f000-0000-7000-8000-000000000e10',
          qualification: 'SYNTHETIC_QUALIFIED',
        },
        markingKnown: true,
      },
      `mes5-lot-${marker}`,
    );

    const first = await startOperation(
      operator,
      instance.id,
      1,
      binding.revisionId,
      `mes5-start-1-${marker}`,
    );
    await completeOperation(
      operator,
      String((first.operation as JsonObject).id),
      `mes5-complete-1-${marker}`,
    );
    const second = await startOperation(
      operator,
      instance.id,
      2,
      binding.revisionId,
      `mes5-start-2-${marker}`,
    );
    await completeOperation(
      operator,
      String((second.operation as JsonObject).id),
      `mes5-complete-2-${marker}`,
    );
    const third = await startOperation(
      operator,
      instance.id,
      3,
      binding.revisionId,
      `mes5-start-3-${marker}`,
    );
    const thirdOperationId = String((third.operation as JsonObject).id);
    const actualDetail = await captureActual(operator, thirdOperationId, `mes5-actual-${marker}`);
    const actualId = String(((actualDetail.actuals as JsonObject[])[0] as JsonObject).id);

    const consumeBody = {
      edgeType: 'CONSUME',
      ancestorIdentityId: lot.id,
      descendantIdentityId: serialized.id,
      quantity: 120,
      quantityUnit: 'g',
      operationInstanceId: thirdOperationId,
      evidenceRecordIds: verifiedEvidence ? [verifiedEvidence.id] : [],
    } satisfies JsonObject;
    const consumeResponse = await appendGenealogy(
      operator,
      SYNTHETIC_PROJECT_ID,
      consumeBody,
      `mes5-consume-${marker}`,
    );
    expect(consumeResponse.status).toBe(201);
    const consumeResult = await json(consumeResponse);
    const consumeRetry = await appendGenealogy(
      operator,
      SYNTHETIC_PROJECT_ID,
      consumeBody,
      `mes5-consume-${marker}`,
    );
    expect(consumeRetry.status).toBe(201);
    expect((await json(consumeRetry)).operationId).toBe(consumeResult.operationId);

    const overConsume = await appendGenealogy(
      operator,
      SYNTHETIC_PROJECT_ID,
      {
        ...consumeBody,
        quantity: 1_000,
      },
      `mes5-overconsume-${marker}`,
    );
    await expectConflict(overConsume, 'QUANTITY_CONSERVATION');
    const crossProject = await appendGenealogy(
      operator,
      MES0_FOREIGN_PROJECT_ID,
      consumeBody,
      `mes5-cross-project-${marker}`,
    );
    await expectConflict(crossProject, 'SCOPE_MISMATCH');

    await recordBuyoff(operator, thirdOperationId, 'OPERATOR', `mes5-buyoff-operator-${marker}`);
    await recordBuyoff(inspector, thirdOperationId, 'INSPECTOR', `mes5-buyoff-inspector-${marker}`);
    await completeOperation(operator, thirdOperationId, `mes5-complete-3-${marker}`);
    const fourth = await startOperation(
      operator,
      instance.id,
      4,
      binding.revisionId,
      `mes5-start-4-${marker}`,
    );
    await completeOperation(
      operator,
      String((fourth.operation as JsonObject).id),
      `mes5-complete-4-${marker}`,
    );
    const fifth = await startOperation(
      inspector,
      instance.id,
      5,
      binding.revisionId,
      `mes5-start-5-${marker}`,
    );
    const fifthOperationId = String((fifth.operation as JsonObject).id);

    const incomplete = await currentAcceptance(
      inspector,
      instance.id,
      new Date().toISOString(),
      `mes5-accept-incomplete-${marker}`,
    );
    expect(
      (incomplete.reasons as JsonObject[]).some((reason) => reason.code === 'OPERATION_INCOMPLETE'),
    ).toBe(true);

    await completeOperation(operator, fifthOperationId, `mes5-complete-5-${marker}`);
    const acceptanceCutoff = new Date().toISOString();
    const accepted = await currentAcceptance(
      inspector,
      instance.id,
      acceptanceCutoff,
      `mes5-accept-complete-${marker}`,
    );
    expect(accepted.accepted).toBe(true);
    expect(accepted.reasons).toEqual([]);

    const exportRequest = { cutoff: acceptanceCutoff };
    const exportResponse = await request(
      inspector,
      `/mes/instances/${instance.id}/as-built/export`,
      'POST',
      exportRequest,
      `mes5-export-a-${marker}`,
    );
    expect(exportResponse.status).toBe(201);
    const artifact = await json(exportResponse);
    const retryExport = await request(
      inspector,
      `/mes/instances/${instance.id}/as-built/export`,
      'POST',
      exportRequest,
      `mes5-export-b-${marker}`,
    );
    expect(retryExport.status).toBe(201);
    const retryArtifact = await json(retryExport);
    expect(retryArtifact.id).toBe(artifact.id);
    expect(retryArtifact.contentSha256).toBe(artifact.contentSha256);
    expect(retryArtifact.content).toBe(artifact.content);
    const artifactId = String(artifact.id);
    const issuedContent = String(artifact.content);
    const issued = Mes5AsBuiltDocumentSchema.parse(
      JSON.parse(Buffer.from(issuedContent, 'base64').toString('utf8')),
    );
    expect(issued.manifest).toEqual(artifact.manifest);
    // New platform records use UUIDv7. The issued index must retain those
    // database identities so an exported reference resolves to the actual row.
    expect(thirdOperationId.split('-')[2]).toMatch(/^7/);
    for (const [sourceType, sourceId] of [
      ['TravelerInstance', instance.id],
      ['TravelerInstanceRevisionBinding', binding.id],
      ['TravelerRevision', binding.revisionId],
      ['MesOperationInstance', thirdOperationId],
      ['MesOperationInstance', fifthOperationId],
    ]) {
      expect(issued.manifest.sourceRecords).toEqual(
        expect.arrayContaining([expect.objectContaining({ sourceType, sourceId })]),
      );
    }

    const directOperationId = randomUUID();
    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes5_genealogy_operations" (
          "mes5_genealogy_operation_id", "organization_id", "project_id", "operation_type",
          "source_snapshot", "source_snapshot_sha256", "idempotency_key", "request_fingerprint",
          "created_by_person_id", "created_by_session_id"
        ) VALUES (
          ${directOperationId}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid, ${SYNTHETIC_PROJECT_ID}::uuid,
          'CONSUME'::mes5_genealogy_edge_type, '{}'::jsonb, ${'a'.repeat(64)},
          ${`mes5-direct-sql-${marker}`}, ${'b'.repeat(64)},
          ${operator.principal.personId}::uuid, ${operator.principal.sessionId}::uuid
        )
      `,
    ).rejects.toThrow();
    expect(
      await prisma.mes5GenealogyOperation.findUnique({ where: { id: directOperationId } }),
    ).toBeNull();

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes5_genealogy_identities" SET "remaining_quantity" = "remaining_quantity" - 1, "consumed_quantity" = "consumed_quantity" + 1 WHERE "mes5_genealogy_identity_id" = '${String(lot.id)}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes5_genealogy_edges" WHERE "mes5_genealogy_edge_id" = '${String((consumeResult.edge as JsonObject).id)}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes5_as_built_artifacts" SET "content" = decode('00', 'hex') WHERE "mes5_as_built_artifact_id" = '${artifactId}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes5_as_built_artifacts" WHERE "mes5_as_built_artifact_id" = '${artifactId}'::uuid`,
      ),
    ).rejects.toThrow();
    const unchangedArtifact = await prisma.mes5AsBuiltArtifact.findUniqueOrThrow({
      where: { id: artifactId },
    });
    expect(Buffer.from(unchangedArtifact.content).toString('base64')).toBe(issuedContent);

    const raceLot = await registerIdentity(
      operator,
      SYNTHETIC_PROJECT_ID,
      {
        identityKind: 'LOT_CONTROLLED',
        displayId: `MES5-${marker}-RACE-LOT`,
        quantityUnit: 'g',
        issuedQuantity: 100,
        feedstockLotId: raceFeedstockId,
        marking: { lot: 'SYNTHETIC-RACE' },
        markingKnown: true,
      },
      `mes5-race-lot-${marker}`,
    );
    const raceBody = {
      edgeType: 'CONSUME',
      ancestorIdentityId: raceLot.id,
      descendantIdentityId: serialized.id,
      quantity: 60,
      quantityUnit: 'g',
      operationInstanceId: thirdOperationId,
    } satisfies JsonObject;
    const raceResponses = await Promise.all([
      appendGenealogy(operator, SYNTHETIC_PROJECT_ID, raceBody, `mes5-race-a-${marker}`),
      appendGenealogy(operator, SYNTHETIC_PROJECT_ID, raceBody, `mes5-race-b-${marker}`),
    ]);
    expect(raceResponses.map((response) => response.status).sort()).toEqual([201, 409]);

    const splitResponses = await Promise.all(
      (
        [
          [2, 'a'],
          [3, 'b'],
        ] as const
      ).map(async ([quantity, suffix]) => {
        const split = await appendGenealogy(
          operator,
          SYNTHETIC_PROJECT_ID,
          {
            edgeType: 'SPLIT',
            ancestorIdentityId: lot.id,
            quantity,
            quantityUnit: 'g',
            outputIdentity: {
              identityKind: 'LOT_CONTROLLED',
              displayId: `MES5-${marker}-MERGE-${suffix}`,
              quantityUnit: 'g',
              issuedQuantity: 0,
              markingKnown: true,
            },
          },
          `mes5-split-${suffix}-${marker}`,
        );
        expect(split.status).toBe(201);
        const splitBody = await json(split);
        return {
          id: (splitBody.edge as JsonObject).descendantIdentityId as string,
        };
      }),
    );
    const [mergeA, mergeB] = splitResponses;
    const merge = await appendGenealogy(
      operator,
      SYNTHETIC_PROJECT_ID,
      {
        edgeType: 'MERGE',
        ancestorIdentityIds: [mergeA.id, mergeB.id],
        ancestorQuantities: [2, 3],
        quantity: 2,
        quantityUnit: 'g',
        outputIdentity: {
          identityKind: 'LOT_CONTROLLED',
          displayId: `MES5-${marker}-MERGED`,
          quantityUnit: 'g',
          issuedQuantity: 0,
          markingKnown: true,
        },
      },
      `mes5-merge-${marker}`,
    );
    expect(merge.status).toBe(201);
    expect((await json(merge)).edges).toHaveLength(2);

    const correction = await captureActual(
      operator,
      thirdOperationId,
      `mes5-correction-${marker}`,
      {
        numericValue: '12.15',
        supersedesId: actualId,
        correctionRationale: 'Synthetic correction retained as an append-only impact record.',
      },
    );
    expect(
      (correction.actuals as JsonObject[]).some((actual) => actual.supersedesId === actualId),
    ).toBe(true);
    const laterAcceptance = await currentAcceptance(
      inspector,
      instance.id,
      new Date().toISOString(),
      `mes5-accept-correction-${marker}`,
    );
    expect(laterAcceptance.sourceDigestSha256).not.toBe(accepted.sourceDigestSha256);
    expect(
      (laterAcceptance.reasons as JsonObject[]).some(
        (reason) => reason.code === 'CORRECTION_IMPACT_UNRESOLVED',
      ),
    ).toBe(false);
    const afterCorrectionArtifact = await prisma.mes5AsBuiltArtifact.findUniqueOrThrow({
      where: { id: artifactId },
    });
    expect(Buffer.from(afterCorrectionArtifact.content).toString('base64')).toBe(issuedContent);
  }, 180_000);
});
