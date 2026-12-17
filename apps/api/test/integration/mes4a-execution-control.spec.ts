// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  hashCanonicalJson,
  MES0_DISPLAY,
  MES0_FOREIGN_ORGANIZATION_ID,
  MES0_FOREIGN_PROJECT_ID,
  MES0_PUMP_COVER_IDS,
  MES4A_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type Mes4aExecutionDetail,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../src/app.module';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from '../../src/common/http/forgeops-exception.filter';
import { sameOriginMiddleware } from '../../src/common/http/same-origin.middleware';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaMesExecutionStore } from '../../src/mes-execution/prisma-mes-execution.store';
import { PrismaMesTravelerStore } from '../../src/mes-traveler/prisma-mes-traveler.store';
import { createIsolatedExecutionTraveler } from '../support/mes-execution-fixture';

type AuthContext = { cookie: string; principal: AuthenticatedPrincipal };

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
const terminalId = `TERM-SYN-MES4A-${marker}`;

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;
let executionStore: PrismaMesExecutionStore;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES4A integration requires an explicitly disposable database.');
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
  executionStore = app.get(PrismaMesExecutionStore);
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

function command(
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

function startBody() {
  return {
    expectedRevisionId: '',
    terminalId,
    equipment: {
      kind: 'MES0_EQUIPMENT_SNAPSHOT',
      equipmentId: MES0_DISPLAY.equipment,
      configurationRevision: 'SYN-1',
      allowlisted: true,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
    },
    fixture: {
      kind: 'MES0_FIXTURE_SNAPSHOT',
      fixtureId: MES0_DISPLAY.fixture,
      revision: 'SYN-1',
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
  travelerInstanceId: string,
  sequence: number,
  revisionId: string,
  idempotencyKey: string,
): Promise<Mes4aExecutionDetail> {
  const body = startBody();
  body.expectedRevisionId = revisionId;
  const response = await command(
    context,
    `/mes/instances/${travelerInstanceId}/operations/${sequence}/start`,
    'POST',
    body,
    idempotencyKey,
  );
  expect(response.status).toBe(201);
  return (await response.json()) as Mes4aExecutionDetail;
}

async function expectConflict(response: Response, detailCode: string): Promise<void> {
  expect(response.status).toBe(409);
  const body = (await response.json()) as { code?: string; details?: { code?: string } };
  expect(body.code).toBe('CONFLICT');
  expect(body.details?.code).toBe(detailCode);
}

describe('MES4A authenticated execution control', () => {
  it('enforces HTTP/Prisma gates, tenant isolation, immutability, audit, and atomicity', async () => {
    const [operator, inspector] = await Promise.all([
      login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
      login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
    ]);
    expect(operator.principal.personId).not.toBe(inspector.principal.personId);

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
      marker: `MES4A-${marker}`,
    });
    const binding = await prisma.travelerInstanceRevisionBinding.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        travelerInstanceId: instance.id,
      },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });
    expect(
      await prisma.mesOperationInstance.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
      }),
    ).toBe(0);

    const foreignOperationRead = await command(
      operator,
      `/mes/operations/${randomUUID()}/execution`,
      'GET',
    );
    expect(foreignOperationRead.status).toBe(404);
    const foreignInstanceRead = await command(
      operator,
      `/mes/instances/${randomUUID()}/execution`,
      'GET',
    );
    expect(foreignInstanceRead.status).toBe(404);

    const first = await startOperation(
      operator,
      instance.id,
      1,
      binding.revisionId,
      `mes4a-gate-start-1-${marker}`,
    );
    expect(first.operation.state).toBe('IN_PROGRESS');
    expect(first.executionContract.requiredBuyoffRoles).toEqual([]);

    const startCheck = await prisma.mesOperationStartCheck.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId: first.operation.id },
    });
    const firstTransitions = await prisma.mesOperationTransition.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId: first.operation.id },
      orderBy: { commitTime: 'asc' },
    });
    const startEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: { in: ['mes.execution.start', 'mes.execution.transition'] },
        objectId: {
          in: [first.operation.id, startCheck.id, ...firstTransitions.map((row) => row.id)],
        },
      },
    });
    expect(startEvents.length).toBeGreaterThanOrEqual(6);
    expect(
      startEvents.some(
        (event) =>
          event.action === 'mes.execution.start' &&
          event.objectType === 'MesOperationInstance' &&
          event.objectId === first.operation.id,
      ),
    ).toBe(true);
    expect(
      startEvents.some(
        (event) =>
          event.action === 'mes.execution.start' &&
          event.objectType === 'MesOperationStartCheck' &&
          event.objectId === startCheck.id,
      ),
    ).toBe(true);
    const startTransactionId = startCheck.transactionId;
    expect(new Set(firstTransitions.map((row) => row.transactionId))).toEqual(
      new Set([startTransactionId]),
    );
    expect(new Set(startEvents.map((event) => event.transactionId))).toEqual(
      new Set([startTransactionId]),
    );

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_transitions" (
          "mes_operation_transition_id", "organization_id", "project_id", "operation_instance_id",
          "from_state", "to_state", "contract_version", "terminal_id", "session_id", "person_id",
          "capture_mode", "override_kind", "commit_time", "visibility_json"
        ) VALUES (
          ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid, ${MES0_FOREIGN_PROJECT_ID}::uuid,
          ${first.operation.id}::uuid, 'IN_PROGRESS'::mes_operation_state, 'HELD'::mes_operation_state,
          'forgeops-mes0/1.0.0', ${terminalId}, ${operator.principal.sessionId}::uuid,
          ${operator.principal.personId}::uuid, 'ONLINE'::mes_execution_capture_mode,
          'NONE'::mes_execution_override_kind, CURRENT_TIMESTAMP,
          ${JSON.stringify(MES4A_SYNTHETIC_VISIBILITY)}::jsonb
        )
      `,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_transitions" (
          "mes_operation_transition_id", "organization_id", "project_id", "operation_instance_id",
          "from_state", "to_state", "contract_version", "terminal_id", "session_id", "person_id",
          "capture_mode", "override_kind", "commit_time", "visibility_json"
        ) VALUES (
          ${randomUUID()}::uuid, ${MES0_FOREIGN_ORGANIZATION_ID}::uuid, ${instance.projectId}::uuid,
          ${first.operation.id}::uuid, 'IN_PROGRESS'::mes_operation_state, 'HELD'::mes_operation_state,
          'forgeops-mes0/1.0.0', ${terminalId}, ${operator.principal.sessionId}::uuid,
          ${operator.principal.personId}::uuid, 'ONLINE'::mes_execution_capture_mode,
          'NONE'::mes_execution_override_kind, CURRENT_TIMESTAMP,
          ${JSON.stringify(MES4A_SYNTHETIC_VISIBILITY)}::jsonb
        )
      `,
    ).rejects.toThrow();

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRawUnsafe(
          `UPDATE "mes_operation_instances" SET "state" = 'HELD', "updated_at" = CURRENT_TIMESTAMP WHERE "mes_operation_instance_id" = '${first.operation.id}'::uuid`,
        );
      }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_operation_instances" SET "display_id" = 'SQL-BYPASS' WHERE "mes_operation_instance_id" = '${first.operation.id}'::uuid`,
      ),
    ).rejects.toThrow();
    expect(
      (await prisma.mesOperationInstance.findUniqueOrThrow({ where: { id: first.operation.id } }))
        .state,
    ).toBe('IN_PROGRESS');

    const firstComplete = await command(
      operator,
      `/mes/operations/${first.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId },
      `mes4a-gate-complete-1-${marker}`,
    );
    expect(firstComplete.status).toBe(201);

    const second = await startOperation(
      operator,
      instance.id,
      2,
      binding.revisionId,
      `mes4a-gate-start-2-${marker}`,
    );
    const secondComplete = await command(
      operator,
      `/mes/operations/${second.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId },
      `mes4a-gate-complete-2-${marker}`,
    );
    expect(secondComplete.status).toBe(201);

    const third = await startOperation(
      operator,
      instance.id,
      3,
      binding.revisionId,
      `mes4a-gate-start-3-${marker}`,
    );
    expect(third.executionContract).toMatchObject({
      requiredActualNames: ['synthetic_process_pressure'],
      requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
      disagreementTolerance: { amount: 0.5, unit: 'kPa' },
    });

    const incompleteCompletion = await command(
      operator,
      `/mes/operations/${third.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId },
      `mes4a-gate-incomplete-${marker}`,
    );
    await expectConflict(incompleteCompletion, 'GATE_OPEN_ITEM');

    const incompleteActual = await command(
      operator,
      `/mes/operations/${third.operation.id}/actuals`,
      'POST',
      {
        name: 'synthetic_process_pressure',
        numericValue: '12.1',
        unit: 'kPa',
        qualifier: 'SYNTHETIC_CELL_GAS',
        valueRole: 'MEASURED_ACTUAL',
        captureSource: 'OPERATOR_ENTERED',
        sampleTime: {
          value: new Date(Date.now() - 1_000).toISOString(),
          source: 'OPERATOR_ENTERED',
          role: 'OBSERVATION',
        },
      },
      `mes4a-gate-incomplete-actual-${marker}`,
    );
    expect(incompleteActual.status).toBe(422);
    await expect(incompleteActual.json()).resolves.toMatchObject({ code: 'VALIDATION' });

    const actualResponse = await command(
      operator,
      `/mes/operations/${third.operation.id}/actuals`,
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
      },
      `mes4a-gate-actual-${marker}`,
    );
    expect(actualResponse.status).toBe(201);
    const withActual = (await actualResponse.json()) as Mes4aExecutionDetail;
    const actualId = withActual.actuals[0]?.id;
    expect(actualId).toBeTruthy();

    const stillMissingBuyoff = await command(
      operator,
      `/mes/operations/${third.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId },
      `mes4a-gate-missing-buyoff-${marker}`,
    );
    await expectConflict(stillMissingBuyoff, 'GATE_OPEN_ITEM');

    const operatorBuyoffResponse = await command(
      operator,
      `/mes/operations/${third.operation.id}/buyoffs`,
      'POST',
      { role: 'OPERATOR', terminalId, contentDigestSha256: 'a'.repeat(64) },
      `mes4a-gate-buyoff-operator-${marker}`,
    );
    expect(operatorBuyoffResponse.status).toBe(201);

    await expect(
      executionStore.recordBuyoff({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: third.operation.projectId,
        actorPersonId: operator.principal.personId,
        actorSessionId: operator.principal.sessionId,
        operationInstanceId: third.operation.id,
        competencyAuthorizationDecisionId: null,
        buyoffId: randomUUID(),
        approvalEventId: randomUUID(),
        role: 'INSPECTOR',
        terminalId,
        contentDigestSha256: 'c'.repeat(64),
        visibility: MES4A_SYNTHETIC_VISIBILITY,
        idempotencyKey: `mes4a-gate-independent-${marker}`,
        requestFingerprint: hashCanonicalJson({ samePerson: true, role: 'INSPECTOR' }),
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'INDEPENDENCE_VIOLATION' },
    });

    const inspectorBuyoffResponse = await command(
      inspector,
      `/mes/operations/${third.operation.id}/buyoffs`,
      'POST',
      { role: 'INSPECTOR', terminalId, contentDigestSha256: 'b'.repeat(64) },
      `mes4a-gate-buyoff-inspector-${marker}`,
    );
    expect(inspectorBuyoffResponse.status).toBe(201);

    const completedResponse = await command(
      operator,
      `/mes/operations/${third.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId },
      `mes4a-gate-complete-3-${marker}`,
    );
    expect(completedResponse.status).toBe(201);
    const completed = (await completedResponse.json()) as Mes4aExecutionDetail;
    expect(completed.operation.state).toBe('COMPLETE');
    expect(completed.actuals).toHaveLength(1);
    expect(completed.buyoffs.map((buyoff) => buyoff.role).sort()).toEqual([
      'INSPECTOR',
      'OPERATOR',
    ]);

    const actualRow = await prisma.mesProcessValue.findUniqueOrThrow({
      where: { id: actualId as string },
    });
    const actualEvent = await prisma.activityEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.execution.actual',
        objectType: 'MesProcessValue',
        objectId: actualRow.id,
      },
    });
    expect(actualEvent?.transactionId).toBe(actualRow.transactionId);

    const buyoffRows = await prisma.mesOperationBuyoff.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId: third.operation.id },
    });
    expect(buyoffRows).toHaveLength(2);
    for (const buyoffRow of buyoffRows) {
      const event = await prisma.activityEvent.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          action: 'mes.execution.buyoff',
          objectType: 'MesOperationBuyoff',
          objectId: buyoffRow.id,
        },
      });
      expect(event?.transactionId).toBe(buyoffRow.transactionId);
    }

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_process_values" SET "numeric_value" = '99.9' WHERE "mes_process_value_id" = '${actualRow.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes_process_values" WHERE "mes_process_value_id" = '${actualRow.id}'::uuid`,
      ),
    ).rejects.toThrow();
    for (const buyoffRow of buyoffRows) {
      await expect(
        prisma.$executeRawUnsafe(
          `UPDATE "mes_operation_buyoffs" SET "content_digest_sha256" = repeat('d', 64) WHERE "mes_operation_buyoff_id" = '${buyoffRow.id}'::uuid`,
        ),
      ).rejects.toThrow();
      await expect(
        prisma.$executeRawUnsafe(
          `DELETE FROM "mes_operation_buyoffs" WHERE "mes_operation_buyoff_id" = '${buyoffRow.id}'::uuid`,
        ),
      ).rejects.toThrow();
    }
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes_operation_instances" WHERE "mes_operation_instance_id" = '${third.operation.id}'::uuid`,
      ),
    ).rejects.toThrow();
    expect(await prisma.mesProcessValue.findUnique({ where: { id: actualRow.id } })).not.toBeNull();
    expect(
      await prisma.mesOperationBuyoff.count({ where: { operationInstanceId: third.operation.id } }),
    ).toBe(2);

    const finalOperation = await prisma.mesOperationInstance.findUniqueOrThrow({
      where: { id: third.operation.id },
    });
    const finalTransition = await prisma.mesOperationTransition.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        operationInstanceId: third.operation.id,
        toState: 'COMPLETE',
      },
      orderBy: { commitTime: 'desc' },
    });
    const finalTransitionEvent = await prisma.activityEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.execution.transition',
        objectType: 'MesOperationTransition',
        objectId: finalTransition.id,
      },
    });
    expect(finalTransitionEvent?.transactionId).toBe(finalTransition.transactionId);
    expect(finalOperation.transactionId).toBe(finalTransition.transactionId);
  }, 120_000);
});
