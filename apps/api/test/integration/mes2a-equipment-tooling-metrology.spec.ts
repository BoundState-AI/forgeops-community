// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  MES2A_DISPLAY,
  MES2A_IDS,
  MES2A_SYNTHETIC_VISIBILITY,
  MES0_FOREIGN_PROJECT_ID,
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

type AuthContext = { cookie: string; principal: AuthenticatedPrincipal };
type JsonObject = Record<string, unknown>;

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;
let qualityAuth: AuthContext;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES2A integration requires an explicitly disposable database.');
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
  qualityAuth = await login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email);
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
  const setCookie = response.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  const principal = (await response.json()) as AuthenticatedPrincipal;
  issuedSessionIds.push(principal.sessionId);
  return { cookie: setCookie!.split(';')[0]!, principal };
}

async function api(
  auth: AuthContext,
  method: string,
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<{ status: number; json: JsonObject }> {
  const headers: Record<string, string> = {
    cookie: auth.cookie,
    'content-type': 'application/json',
  };
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as JsonObject;
  return { status: response.status, json };
}

describe('MES2A equipment tooling metrology integration', () => {
  it('lists seeded pump-cover masters for the synthetic project', async () => {
    const { status, json } = await api(
      qualityAuth,
      'GET',
      `/mes/equipment/assets?projectId=${SYNTHETIC_PROJECT_ID}`,
    );
    expect(status).toBe(200);
    const equipment = json['equipment'] as JsonObject[] | undefined;
    expect(equipment?.some((row) => row['displayId'] === MES2A_DISPLAY.equipment)).toBe(true);
  });

  it('evaluates readiness PASS for the seeded cold-spray configuration', async () => {
    const key = `mes2a-ready-pass-${marker}`;
    const { status, json } = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: MES2A_DISPLAY.equipment,
        gunDisplayId: MES2A_DISPLAY.gun,
        nozzleDisplayId: MES2A_DISPLAY.nozzle,
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        toolingDisplayId: MES2A_DISPLAY.tooling,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        requireSetupVerification: false,
        requireAdapterObservation: false,
        evaluatedAt: '2026-08-29T15:00:00.000Z',
      },
      key,
    );
    expect(status).toBe(201);
    expect(json['status']).toBe('PASS');
  });

  it('fails closed on unknown equipment identity', async () => {
    const key = `mes2a-ready-unknown-${marker}`;
    const { status, json } = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: 'EQ-SYN-UNKNOWN-99',
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        requireSetupVerification: false,
        requireAdapterObservation: false,
        evaluatedAt: '2026-08-29T15:00:00.000Z',
      },
      key,
    );
    expect([201, 422, 409, 400]).toContain(status);
    if (status === 201) {
      expect(json['status']).toBe('REFUSED');
      const refusals = json['refusals'] as JsonObject[];
      expect(refusals.some((row) => row['code'] === 'UNKNOWN_IDENTITY')).toBe(true);
    }
  });

  it('fails closed when cited adapter evidence is missing or outside tenant scope', async () => {
    const missingObservationId = randomUUID();
    const { status, json } = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: MES2A_DISPLAY.equipment,
        gunDisplayId: MES2A_DISPLAY.gun,
        nozzleDisplayId: MES2A_DISPLAY.nozzle,
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        toolingDisplayId: MES2A_DISPLAY.tooling,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        requireSetupVerification: false,
        requireAdapterObservation: true,
        adapterObservationIds: [missingObservationId],
        evaluatedAt: '2026-08-29T15:00:00.000Z',
      },
      `mes2a-ready-missing-adapter-${marker}`,
    );
    expect(status).toBe(201);
    expect(json['status']).toBe('REFUSED');
    expect(json['refusals']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'EVIDENCE_GAP', assetDisplayId: missingObservationId }),
        expect.objectContaining({ code: 'ADAPTER_UNAVAILABLE' }),
      ]),
    );
  });

  it('derives calibration expiry at the requested readiness time and fails closed', async () => {
    const displayId = `EQ-SYN-MES2A-EXPIRED-${marker}`;
    const created = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/assets?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        displayId,
        name: 'Synthetic expired-calibration equipment',
        location: 'Synthetic calibration cell',
        lifecycleState: 'IN_SERVICE',
        configurationRevision: 'R1',
        effectiveFrom: '2026-08-27T15:00:00.000Z',
      },
      `mes2a-expired-create-${marker}`,
    );
    expect(created.status).toBe(201);

    const calibration = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/calibrations?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        assetKind: 'EQUIPMENT',
        assetDisplayId: displayId,
        calibratedAt: '2026-08-27T15:00:00.000Z',
        expiresAt: '2026-08-28T15:00:00.000Z',
        evidenceRecordIds: [MES2A_IDS.evidenceCalibrationEquipment],
        validity: 'VALID',
      },
      `mes2a-expired-calibration-${marker}`,
    );
    expect(calibration.status).toBe(201);

    const readiness = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: displayId,
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        requireSetupVerification: false,
        requireAdapterObservation: false,
        evaluatedAt: '2026-08-29T15:00:00.000Z',
      },
      `mes2a-expired-readiness-${marker}`,
    );
    expect(readiness.status).toBe(201);
    expect(readiness.json['status']).toBe('REFUSED');
    expect(readiness.json['refusals']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'CALIBRATION_EXPIRED', assetDisplayId: displayId }),
      ]),
    );
  });

  it('uses the latest append-only maintenance event to block and then restore readiness', async () => {
    const displayId = `EQ-SYN-MES2A-MAINT-${marker}`;
    const created = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/assets?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        displayId,
        name: 'Synthetic maintenance-state equipment',
        location: 'Synthetic maintenance cell',
        lifecycleState: 'IN_SERVICE',
        configurationRevision: 'R1',
        effectiveFrom: '2026-08-27T15:00:00.000Z',
      },
      `mes2a-maint-create-${marker}`,
    );
    expect(created.status).toBe(201);
    const calibration = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/calibrations?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        assetKind: 'EQUIPMENT',
        assetDisplayId: displayId,
        calibratedAt: '2026-08-27T15:00:00.000Z',
        expiresAt: '2027-08-27T15:00:00.000Z',
        evidenceRecordIds: [MES2A_IDS.evidenceCalibrationEquipment],
        validity: 'VALID',
      },
      `mes2a-maint-calibration-${marker}`,
    );
    expect(calibration.status).toBe(201);
    const due = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/maintenance?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        assetKind: 'EQUIPMENT',
        assetDisplayId: displayId,
        maintenanceKind: 'DUE',
        dueAt: '2026-08-28T15:00:00.000Z',
        evidenceRecordIds: [],
      },
      `mes2a-maint-due-${marker}`,
    );
    expect(due.status).toBe(201);

    const readinessBody = {
      operationKind: 'COLD_SPRAY',
      equipmentDisplayId: displayId,
      fixtureDisplayId: MES2A_DISPLAY.fixture,
      instrumentDisplayId: MES2A_DISPLAY.instrument,
      methodDisplayId: MES2A_DISPLAY.method,
      requireSetupVerification: false,
      requireAdapterObservation: false,
      evaluatedAt: '2026-08-29T15:00:00.000Z',
    };
    const blocked = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      readinessBody,
      `mes2a-maint-blocked-${marker}`,
    );
    expect(blocked.status).toBe(201);
    expect(blocked.json['refusals']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'MAINTENANCE_DUE', assetDisplayId: displayId }),
      ]),
    );

    const performed = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/maintenance?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        assetKind: 'EQUIPMENT',
        assetDisplayId: displayId,
        maintenanceKind: 'PERFORMED',
        performedAt: '2026-08-29T14:00:00.000Z',
        evidenceRecordIds: [],
      },
      `mes2a-maint-performed-${marker}`,
    );
    expect(performed.status).toBe(201);
    const restored = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/readiness/evaluate?projectId=${SYNTHETIC_PROJECT_ID}`,
      readinessBody,
      `mes2a-maint-restored-${marker}`,
    );
    expect(restored.status).toBe(201);
    expect(restored.json).toMatchObject({ status: 'PASS', refusals: [] });
  });

  it('persists a read-only simulated SprayManager-shaped observation without commands', async () => {
    const key = `mes2a-adapter-spray-${marker}`;
    const digest = hashCanonicalJson({
      externalId: MES2A_DISPLAY.run,
      marker,
      kind: 'SPRAYMANAGER_SHAPED',
    });
    const { status, json } = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/adapters/observe?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        adapterKind: 'PROCESS_CONTROLLER',
        sourceShape: 'SPRAYMANAGER_SHAPED',
        externalId: MES2A_DISPLAY.run,
        externalSessionId: 'SESS-SYN-HN-0001',
        equipmentDisplayId: MES2A_DISPLAY.equipment,
        observedAt: '2026-08-29T15:00:01.000Z',
        status: 'OK',
        fallbackMode: 'SIMULATED',
        snapshotDigestSha256: digest,
        provenanceJson: { fixture: 'mes2a-integration', marker },
      },
      key,
    );
    expect(status).toBe(201);
    expect(json['controllerCommandIssued']).toBe(false);
    expect(json['erpInventoryMutated']).toBe(false);
    expect(json['fallbackMode']).toBe('SIMULATED');
  });

  it('replays an idempotent adapter observation without duplicating rows', async () => {
    const key = `mes2a-adapter-idem-${marker}`;
    const digest = hashCanonicalJson({ externalId: 'RUN-SYN-HN-IDEM', marker });
    const body = {
      adapterKind: 'PROCESS_CONTROLLER' as const,
      sourceShape: 'SPRAYMANAGER_SHAPED' as const,
      externalId: 'RUN-SYN-HN-IDEM',
      observedAt: '2026-08-29T15:00:02.000Z',
      status: 'STALE' as const,
      fallbackMode: 'SIMULATED' as const,
      snapshotDigestSha256: digest,
      provenanceJson: { marker },
    };
    const first = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/adapters/observe?projectId=${SYNTHETIC_PROJECT_ID}`,
      body,
      key,
    );
    const second = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/adapters/observe?projectId=${SYNTHETIC_PROJECT_ID}`,
      body,
      key,
    );
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.json['id']).toBe(first.json['id']);
    const count = await prisma.mes2aAdapterObservation.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        externalId: 'RUN-SYN-HN-IDEM',
      },
    });
    expect(count).toBe(1);
  });

  it('rejects cross-tenant project access', async () => {
    const { status } = await api(
      qualityAuth,
      'GET',
      `/mes/equipment/assets?projectId=${MES0_FOREIGN_PROJECT_ID}`,
    );
    expect([404, 403]).toContain(status);
  });

  it('rejects cross-tenant mutation through the HTTP boundary', async () => {
    const { status } = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/assets?projectId=${MES0_FOREIGN_PROJECT_ID}`,
      {
        displayId: `EQ-SYN-MES2A-FOREIGN-${marker}`,
        name: 'Synthetic foreign-tenant equipment',
        location: 'Synthetic foreign cell',
        lifecycleState: 'CANDIDATE',
        configurationRevision: 'R1',
        effectiveFrom: '2026-08-29T15:00:00.000Z',
      },
      `mes2a-foreign-create-${marker}`,
    );
    expect(status).toBeGreaterThanOrEqual(400);
  });

  it('allows exactly one lifecycle transition winner under a concurrent race', async () => {
    const created = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/assets?projectId=${SYNTHETIC_PROJECT_ID}`,
      {
        displayId: `EQ-SYN-MES2A-RACE-${marker}`,
        name: 'Synthetic MES2A race equipment',
        location: 'Synthetic race cell',
        lifecycleState: 'CANDIDATE',
        configurationRevision: 'R1',
        effectiveFrom: '2026-08-29T15:00:00.000Z',
      },
      `mes2a-race-create-${marker}`,
    );
    expect(created.status).toBe(201);
    const assetId = String(created.json['id']);
    expect(assetId).toMatch(/^[0-9a-f-]{36}$/i);

    const transition = {
      toState: 'APPROVED',
      reason: 'Synthetic concurrent lifecycle transition.',
      effectiveTime: '2026-08-29T15:05:00.000Z',
    };
    const results = await Promise.all([
      api(
        qualityAuth,
        'POST',
        `/mes/equipment/assets/${assetId}/lifecycle`,
        transition,
        `mes2a-race-transition-a-${marker}`,
      ),
      api(
        qualityAuth,
        'POST',
        `/mes/equipment/assets/${assetId}/lifecycle`,
        transition,
        `mes2a-race-transition-b-${marker}`,
      ),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);

    const lifecycleEvents = await prisma.mes2aLifecycleEvent.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, assetId },
    });
    expect(lifecycleEvents).toHaveLength(1);
    const lifecycleAudit = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'Mes2aLifecycleEvent',
        objectId: lifecycleEvents[0]!.id,
      },
    });
    expect(lifecycleAudit.transactionId).toBe(lifecycleEvents[0]!.transactionId);
  });

  it('records an immutable same-kind substitution with baseline impact and idempotent replay', async () => {
    const createAsset = async (suffix: string) => {
      const response = await api(
        qualityAuth,
        'POST',
        `/mes/equipment/assets?projectId=${SYNTHETIC_PROJECT_ID}`,
        {
          displayId: `EQ-SYN-MES2A-SUB-${suffix}-${marker}`,
          name: `Synthetic MES2A substitution equipment ${suffix}`,
          location: 'Synthetic substitution cell',
          lifecycleState: 'APPROVED',
          configurationRevision: 'R1',
          effectiveFrom: '2026-08-29T15:00:00.000Z',
        },
        `mes2a-sub-create-${suffix.toLowerCase()}-${marker}`,
      );
      expect(response.status).toBe(201);
      return response.json;
    };
    const [original, replacement] = await Promise.all([createAsset('A'), createAsset('B')]);
    const body = {
      original: {
        assetKind: 'EQUIPMENT',
        assetId: String(original['id']),
        displayId: String(original['displayId']),
      },
      replacement: {
        assetKind: 'EQUIPMENT',
        assetId: String(replacement['id']),
        displayId: String(replacement['displayId']),
      },
      reason: 'Synthetic controlled substitution proof.',
      baselineImpactRef: `BL-IMPACT-MES2A-${marker}`,
      effectiveTime: '2026-08-29T15:10:00.000Z',
    };
    const key = `mes2a-substitution-${marker}`;
    const first = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/substitutions?projectId=${SYNTHETIC_PROJECT_ID}`,
      body,
      key,
    );
    const replay = await api(
      qualityAuth,
      'POST',
      `/mes/equipment/substitutions?projectId=${SYNTHETIC_PROJECT_ID}`,
      body,
      key,
    );
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.json['id']).toBe(first.json['id']);

    await expect(
      prisma.mes2aSubstitutionDisposition.update({
        where: { id: String(first.json['id']) },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow(/immutable|append-only|MES2A/i);
  });

  it('rejects projection bypass both without the service guard and without exact atomic audit', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes2a_equipment_assets" SET "lifecycle_state" = 'SUSPENDED' WHERE "mes2a_equipment_asset_id" = $1::uuid`,
        MES2A_IDS.equipment,
      ),
    ).rejects.toThrow(/controlled service|projection|MES2A/i);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT set_config('forgeops.mes2a_projection', 'on', true)`;
        await transaction.$executeRaw`UPDATE "mes2a_equipment_assets" SET "lifecycle_state" = 'SUSPENDED'::mes2a_lifecycle_state WHERE "mes2a_equipment_asset_id" = ${MES2A_IDS.equipment}::uuid`;
      }),
    ).rejects.toThrow(/ActivityEvent|authenticated|same transaction/i);

    const equipment = await prisma.mes2aEquipmentAsset.findUniqueOrThrow({
      where: { id: MES2A_IDS.equipment },
    });
    expect(equipment.lifecycleState).toBe('IN_SERVICE');
  });

  it('rolls back a forged governed row that omits its exact same-transaction ActivityEvent', async () => {
    const forgedId = randomUUID();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          INSERT INTO "mes2a_calibration_records" (
            "mes2a_calibration_record_id", "organization_id", "project_id",
            "asset_kind", "asset_id", "asset_display_id", "validity",
            "calibrated_at", "expires_at", "evidence_record_ids",
            "actor_person_id", "actor_session_id", "commit_time",
            "visibility_json", "idempotency_key"
          ) VALUES (
            ${forgedId}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
            ${SYNTHETIC_PROJECT_ID}::uuid, 'EQUIPMENT'::mes2a_asset_kind,
            ${MES2A_IDS.equipment}::uuid, ${MES2A_DISPLAY.equipment},
            'VALID'::mes2a_calibration_validity,
            '2026-08-29T15:00:00.000Z'::timestamptz,
            '2027-08-29T15:00:00.000Z'::timestamptz,
            ${JSON.stringify([MES2A_IDS.evidenceCalibrationEquipment])}::jsonb,
            ${qualityAuth.principal.personId}::uuid,
            ${qualityAuth.principal.sessionId}::uuid,
            CURRENT_TIMESTAMP,
            ${JSON.stringify(MES2A_SYNTHETIC_VISIBILITY)}::jsonb,
            ${`mes2a-forged-calibration-${marker}`}
          )
        `;
      }),
    ).rejects.toThrow(/ActivityEvent|authenticated|same transaction/i);

    expect(await prisma.mes2aCalibrationRecord.count({ where: { id: forgedId } })).toBe(0);
  });

  it('rejects a direct-SQL polymorphic asset reference with mismatched identity', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes2a_maintenance_records" (
          "mes2a_maintenance_record_id", "organization_id", "project_id",
          "asset_kind", "asset_id", "asset_display_id", "maintenance_kind",
          "due_at", "performed_at", "evidence_record_ids", "actor_person_id",
          "actor_session_id", "commit_time", "visibility_json", "idempotency_key"
        ) VALUES (
          ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROJECT_ID}::uuid, 'EQUIPMENT'::mes2a_asset_kind,
          ${MES2A_IDS.equipment}::uuid, ${MES2A_DISPLAY.instrument},
          'DUE'::mes2a_maintenance_kind,
          '2026-08-29T15:00:00.000Z'::timestamptz, NULL, '[]'::jsonb,
          ${qualityAuth.principal.personId}::uuid,
          ${qualityAuth.principal.sessionId}::uuid, CURRENT_TIMESTAMP,
          ${JSON.stringify(MES2A_SYNTHETIC_VISIBILITY)}::jsonb,
          ${`mes2a-mismatched-asset-${marker}`}
        )
      `,
    ).rejects.toThrow(/asset reference|tenant|project|identity/i);
  });

  it('rejects direct SQL mutation of immutable calibration history', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes2a_calibration_records" SET "validity" = 'EXPIRED' WHERE "mes2a_calibration_record_id" = $1`,
        MES2A_IDS.equipmentCalibration,
      ),
    ).rejects.toThrow(/immutable|append-only|MES2A/i);
  });

  it('rejects direct SQL delete of adapter observations', async () => {
    const row = await prisma.mes2aAdapterObservation.findFirst({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      select: { id: true },
    });
    expect(row).toBeTruthy();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes2a_adapter_observations" WHERE "mes2a_adapter_observation_id" = $1`,
        row!.id,
      ),
    ).rejects.toThrow(/immutable|append-only|MES2A/i);
  });

  it('rejects direct SQL truncate of governed readiness history', async () => {
    await expect(
      prisma.$executeRawUnsafe(`TRUNCATE TABLE "mes2a_operation_readiness"`),
    ).rejects.toThrow(/immutable|append-only|MES2A/i);
  });
});
