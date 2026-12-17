// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** MES1 supplier quality and receiving integration proof. */

import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  MES0_FOREIGN_PROJECT_ID,
  MES0_PUMP_COVER_IDS,
  MES1_DISPLAY,
  MES1_IDS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  evaluateMes1GenealogyAdmission,
  hashCanonicalJson,
  mes1DefaultVisibility,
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
const digest = 'b'.repeat(64);
const observedAt = '2026-08-29T12:00:00.000Z';

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES1 integration requires an explicitly disposable database.');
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

describe('MES1 supplier quality and receiving', () => {
  it('proves happy path, fail-closed matrix, idempotency, race, and SQL guards', async () => {
    const [quality, operator, viewer] = await Promise.all([
      login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
      login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
      login(SYNTHETIC_ROLE_PEOPLE.ENGINEER.email),
    ]);
    const revision = await prisma.travelerRevision.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        definitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
        state: 'RELEASED',
      },
      orderBy: [{ revisionNumber: 'desc' }, { id: 'desc' }],
    });
    const travelerInstance = await createIsolatedExecutionTraveler({
      store: app.get(PrismaMesTravelerStore),
      revisionId: revision.id,
      actorPersonId: quality.principal.personId,
      actorSessionId: quality.principal.sessionId,
      marker: `MES1-${marker}`,
    });
    const sourceLot = await prisma.feedstockLot.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        id: MES1_IDS.feedstockLotId,
      },
      select: { pilotId: true, productId: true },
    });
    const suiteLotResponse = await request(
      quality,
      '/process-assurance/lots',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: sourceLot.pilotId,
        productId: sourceLot.productId,
        displayKey: `MES1-${marker}-RECEIPT-LOT`,
        supplierLotCode: `MES1-${marker}-RECEIPT-SUPPLIER-LOT`,
        receivedAt: observedAt,
      },
      `mes1-fixture-lot-${marker}`,
    );
    expect(suiteLotResponse.status).toBe(201);
    const suiteLot = await json(suiteLotResponse);
    const suiteContainerResponse = await request(
      quality,
      '/process-assurance/containers',
      'POST',
      {
        lotId: suiteLot.id,
        displayKey: `MES1-${marker}-RECEIPT-CONTAINER`,
        status: 'SEALED',
      },
      `mes1-fixture-container-${marker}`,
    );
    expect(suiteContainerResponse.status).toBe(201);
    const suiteContainer = await json(suiteContainerResponse);
    const controlledLotResponse = await request(
      quality,
      '/process-assurance/lots',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: sourceLot.pilotId,
        productId: sourceLot.productId,
        displayKey: `MES1-${marker}-CONTROLLED-LOT`,
        supplierLotCode: `MES1-${marker}-CONTROLLED-SUPPLIER-LOT`,
        receivedAt: observedAt,
      },
      `mes1-fixture-controlled-lot-${marker}`,
    );
    expect(controlledLotResponse.status).toBe(201);
    const controlledLot = await json(controlledLotResponse);
    const visibility = mes1DefaultVisibility();

    const createSupplierBody = {
      displayId: `SUP-SYN-MES1-${marker}`,
      legalName: `SYN-MES1-SUPPLIER-${marker}`,
      siteName: `SYN-MES1-SITE-${marker}`,
      initialState: 'CANDIDATE',
      markingKnown: true,
      marking: visibility.marking,
    } satisfies JsonObject;
    const createSupplier = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/suppliers`,
      'POST',
      createSupplierBody,
      `mes1-sup-${marker}`,
    );
    expect(createSupplier.status).toBe(201);
    const supplier = await json(createSupplier);
    const supplierRetry = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/suppliers`,
      'POST',
      createSupplierBody,
      `mes1-sup-${marker}`,
    );
    expect(supplierRetry.status).toBe(201);
    expect((await json(supplierRetry)).id).toBe(supplier.id);

    const listed = await request(viewer, '/mes/suppliers', 'GET');
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as JsonObject[];
    expect(listedBody).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: supplier.id })]),
    );

    const approve = await request(
      quality,
      `/mes/suppliers/${String(supplier.id)}/transitions`,
      'POST',
      {
        toState: 'APPROVED',
        rationale: 'Synthetic approval for MES1 integration.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-approve-${marker}`,
    );
    expect(approve.status).toBe(201);

    const scopeBody = {
      displayId: `SCOPE-SYN-MES1-${marker}`,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      conditions: 'Synthetic active scope',
      effectiveAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2027-12-31T23:59:59.000Z',
      authority: 'SYN-MES1-TEST-AUTHORITY',
      activate: true,
    } satisfies JsonObject;
    const scopeResponse = await request(
      quality,
      `/mes/suppliers/${String(supplier.id)}/scopes`,
      'POST',
      scopeBody,
      `mes1-scope-${marker}`,
    );
    expect(scopeResponse.status).toBe(201);
    const scope = await json(scopeResponse);

    const status = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/suppliers/status?commodity=POWDER_FEEDSTOCK&process=COLD_SPRAY&at=${encodeURIComponent(observedAt)}`,
      'GET',
    );
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as JsonObject[];
    expect(statusBody).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          supplierId: supplier.id,
          active: true,
        }),
      ]),
    );

    const expiredScopeResponse = await request(
      quality,
      `/mes/suppliers/${String(supplier.id)}/scopes`,
      'POST',
      {
        displayId: `SCOPE-SYN-MES1-EXP-${marker}`,
        commodity: 'WIRE_FEEDSTOCK',
        processFamily: 'MACHINING',
        conditions: 'Synthetic expired scope',
        effectiveAt: '2025-01-01T00:00:00.000Z',
        expiresAt: '2025-06-01T00:00:00.000Z',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        activate: true,
      },
      `mes1-scope-exp-${marker}`,
    );
    expect(expiredScopeResponse.status).toBe(201);
    const expiredScope = await json(expiredScopeResponse);
    const expiredReceipt = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        displayId: `RCV-SYN-MES1-EXP-${marker}`,
        supplierId: supplier.id,
        scopeId: expiredScope.id,
        commodity: 'WIRE_FEEDSTOCK',
        processFamily: 'MACHINING',
        receivedQuantity: 1,
        quantityUnit: 'EA',
        receivedAt: observedAt,
        markingKnown: true,
        marking: visibility.marking,
        erpInventoryMutation: false,
      },
      `mes1-rcv-exp-${marker}`,
    );
    await expectConflict(expiredReceipt, 'SCOPE_EXPIRED');

    const poBody = {
      displayId: `PO-SYN-MES1-${marker}`,
      sourceSystem: 'SYNTHETIC_FAKE_ERP',
      externalPoId: `EXT-${marker}`,
      externalRevision: 'A',
      supplierId: supplier.id,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      syncStatus: 'CURRENT',
      observedAt,
      markingKnown: true,
      marking: visibility.marking,
      erpInventoryMutation: false,
    } satisfies JsonObject;
    const poResponse = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/po-refs`,
      'POST',
      poBody,
      `mes1-po-${marker}`,
    );
    expect(poResponse.status).toBe(201);
    const po = await json(poResponse);

    const receiptBody = {
      displayId: `RCV-SYN-MES1-${marker}`,
      supplierId: supplier.id,
      scopeId: scope.id,
      purchaseOrderRefId: po.id,
      feedstockLotId: suiteLot.id,
      feedstockContainerId: suiteContainer.id,
      travelerInstanceId: travelerInstance.id,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      receivedQuantity: 25,
      quantityUnit: 'g',
      receivedAt: observedAt,
      markingKnown: true,
      marking: visibility.marking,
      erpInventoryMutation: false,
    } satisfies JsonObject;
    const receiptResponse = await request(
      operator,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      receiptBody,
      `mes1-rcv-${marker}`,
    );
    expect(receiptResponse.status).toBe(201);
    const receipt = await json(receiptResponse);
    expect(receipt.travelerInstanceId).toBe(travelerInstance.id);

    const certResponse = await request(
      quality,
      `/mes/receiving/receipts/${String(receipt.id)}/certificates`,
      'POST',
      {
        displayId: `COC-SYN-MES1-${marker}`,
        certificateType: 'COC',
        state: 'ACCEPTED',
        evidenceDigestSha256: digest,
        rationale: 'Synthetic accepted certificate.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-cert-${marker}`,
    );
    expect(certResponse.status).toBe(201);

    const inspectResponse = await request(
      quality,
      `/mes/receiving/receipts/${String(receipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-${marker}`,
        disposition: 'PASS',
        resultsSummary: 'Synthetic inspection passed.',
        evidenceDigestSha256: digest,
      },
      `mes1-ii-${marker}`,
    );
    expect(inspectResponse.status).toBe(201);

    const releaseBody = {
      displayId: `REL-SYN-MES1-${marker}`,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
      rationale: 'Synthetic authorized release.',
      observedAt,
    } satisfies JsonObject;
    const releaseResponse = await request(
      quality,
      `/mes/receiving/receipts/${String(receipt.id)}/release`,
      'POST',
      releaseBody,
      `mes1-rel-${marker}`,
    );
    expect(releaseResponse.status).toBe(201);
    const released = await json(releaseResponse);
    expect((released.receipt as JsonObject).state).toBe('RELEASED');
    expect((released.releases as JsonObject[])[0]?.disposition).toBe('AUTHORIZED_RELEASE');

    const releaseRetry = await request(
      quality,
      `/mes/receiving/receipts/${String(receipt.id)}/release`,
      'POST',
      releaseBody,
      `mes1-rel-${marker}`,
    );
    expect(releaseRetry.status).toBe(201);
    expect(((await json(releaseRetry)).releases as JsonObject[])[0]?.id).toBe(
      (released.releases as JsonObject[])[0]?.id,
    );

    const admission = evaluateMes1GenealogyAdmission({
      release: (released.releases as never[])[0] ?? null,
      receiptState: 'RELEASED',
      markingKnown: true,
    });
    expect(admission.ok).toBe(true);
    const lotRelease = await prisma.mes1MaterialRelease.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        receiptId: String(receipt.id),
        disposition: 'AUTHORIZED_RELEASE',
      },
    });
    expect(lotRelease).toBeTruthy();

    const controlledLotId = String(controlledLot.id);
    const controlledReceiptResponse = await request(
      operator,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-GENEALOGY-${marker}`,
        feedstockLotId: controlledLotId,
        feedstockContainerId: null,
      },
      `mes1-rcv-genealogy-${marker}`,
    );
    expect(controlledReceiptResponse.status).toBe(201);
    const controlledReceipt = await json(controlledReceiptResponse);
    const controlledIdentityBody = {
      identityKind: 'LOT_CONTROLLED',
      displayId: `MES1-${marker}-CONTROLLED-POWDER`,
      quantityUnit: 'g',
      issuedQuantity: 100,
      feedstockLotId: controlledLotId,
      marking: { lot: controlledLotId, source: 'SYNTHETIC_MES1' },
      markingKnown: true,
    } satisfies JsonObject;
    const blockedGenealogy = await request(
      operator,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/genealogy/identities`,
      'POST',
      controlledIdentityBody,
      `mes1-genealogy-blocked-${marker}`,
    );
    await expectConflict(blockedGenealogy, 'RECEIPT_NOT_RELEASED');

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes5_genealogy_identities" (
          "mes5_genealogy_identity_id", "organization_id", "project_id", "identity_kind",
          "display_id", "quantity_unit", "issued_quantity", "remaining_quantity",
          "feedstock_lot_id", "marking_json", "marking_known", "idempotency_key",
          "request_fingerprint", "created_by_person_id", "created_by_session_id"
        ) VALUES (
          ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROJECT_ID}::uuid, 'LOT_CONTROLLED'::mes5_identity_kind,
          ${`MES1-${marker}-DIRECT-SQL-POWDER`}, 'g', 100, 100, ${controlledLotId}::uuid,
          ${JSON.stringify({ lot: controlledLotId })}::jsonb, TRUE,
          ${`mes1-genealogy-direct-${marker}`}, ${digest},
          ${operator.principal.personId}::uuid, ${operator.principal.sessionId}::uuid
        )
      `,
    ).rejects.toThrow(/MES1-controlled feedstock lot requires authorized release/);

    const controlledCertificate = await request(
      quality,
      `/mes/receiving/receipts/${String(controlledReceipt.id)}/certificates`,
      'POST',
      {
        displayId: `COC-SYN-MES1-GENEALOGY-${marker}`,
        state: 'ACCEPTED',
        evidenceDigestSha256: digest,
        rationale: 'Synthetic certificate for MES1-to-MES5 admission.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-cert-genealogy-${marker}`,
    );
    expect(controlledCertificate.status).toBe(201);
    const controlledInspection = await request(
      quality,
      `/mes/receiving/receipts/${String(controlledReceipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-GENEALOGY-${marker}`,
        disposition: 'PASS',
        resultsSummary: 'Synthetic inspection for MES1-to-MES5 admission.',
      },
      `mes1-inspect-genealogy-${marker}`,
    );
    expect(controlledInspection.status).toBe(201);
    const controlledRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(controlledReceipt.id)}/release`,
      'POST',
      {
        displayId: `REL-SYN-MES1-GENEALOGY-${marker}`,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        rationale: 'Authorize this controlled lot for MES5 genealogy.',
        observedAt,
      },
      `mes1-release-genealogy-${marker}`,
    );
    expect(controlledRelease.status).toBe(201);
    const admittedGenealogy = await request(
      operator,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/genealogy/identities`,
      'POST',
      controlledIdentityBody,
      `mes1-genealogy-admitted-${marker}`,
    );
    expect(admittedGenealogy.status).toBe(201);
    expect((await json(admittedGenealogy)).feedstockLotId).toBe(controlledLotId);

    const seeded = await request(quality, `/mes/suppliers/${MES1_IDS.supplier}`, 'GET');
    expect(seeded.status).toBe(200);
    expect(((await json(seeded)).supplier as JsonObject).displayId).toBe(MES1_DISPLAY.supplier);

    const suspendedSupplier = await request(
      quality,
      `/mes/suppliers/${MES1_IDS.supplierNegative}`,
      'GET',
    );
    expect(suspendedSupplier.status).toBe(200);
    expect(((await json(suspendedSupplier)).supplier as JsonObject).state).toBe('SUSPENDED');

    const suspendedReceipt = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-SUSP-${marker}`,
        supplierId: MES1_IDS.supplierNegative,
        scopeId: MES1_IDS.scopeNegative,
        purchaseOrderRefId: null,
      },
      `mes1-rcv-susp-${marker}`,
    );
    await expectConflict(suspendedReceipt, 'SUPPLIER_SUSPENDED');

    const stalePo = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/po-refs`,
      'POST',
      { ...poBody, displayId: `PO-SYN-MES1-STALE-${marker}`, syncStatus: 'STALE' },
      `mes1-po-stale-${marker}`,
    );
    await expectConflict(stalePo, 'PO_OBSERVATION_UNRESOLVED');

    const holdReceiptCreate = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-HOLD-${marker}`,
        purchaseOrderRefId: po.id,
      },
      `mes1-rcv-hold-${marker}`,
    );
    expect(holdReceiptCreate.status).toBe(201);
    const holdReceipt = await json(holdReceiptCreate);
    await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/certificates`,
      'POST',
      {
        displayId: `COC-SYN-MES1-HOLD-${marker}`,
        state: 'ACCEPTED',
        evidenceDigestSha256: digest,
        rationale: 'Synthetic accepted certificate for hold proof.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-cert-hold-${marker}`,
    );
    await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-HOLD-${marker}`,
        disposition: 'PASS',
        resultsSummary: 'Pass before hold.',
      },
      `mes1-ii-hold-${marker}`,
    );
    const holdPlace = await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/holds`,
      'POST',
      {
        holdKind: 'RECORD_HOLD',
        action: 'PLACE',
        rationale: 'Synthetic open hold blocks release.',
      },
      `mes1-hold-${marker}`,
    );
    expect(holdPlace.status).toBe(201);
    const blockedHoldRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/release`,
      'POST',
      {
        displayId: `REL-SYN-MES1-HOLD-${marker}`,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        rationale: 'Should fail closed on open hold.',
        observedAt,
      },
      `mes1-rel-hold-${marker}`,
    );
    await expectConflict(blockedHoldRelease, 'RECORD_HOLD_OPEN');

    const holdRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/holds`,
      'POST',
      {
        holdKind: 'RECORD_HOLD',
        action: 'RELEASE',
        rationale: 'Release the record hold before proving physical quarantine independently.',
      },
      `mes1-hold-release-${marker}`,
    );
    expect(holdRelease.status).toBe(201);

    const quarantinePlace = await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/holds`,
      'POST',
      {
        holdKind: 'PHYSICAL_QUARANTINE',
        action: 'PLACE',
        rationale: 'Synthetic open quarantine.',
      },
      `mes1-quar-${marker}`,
    );
    expect(quarantinePlace.status).toBe(201);
    const blockedQuarantineRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(holdReceipt.id)}/release`,
      'POST',
      {
        displayId: `REL-SYN-MES1-QUAR-${marker}`,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        rationale: 'Should fail closed on open quarantine.',
        observedAt,
      },
      `mes1-rel-quar-${marker}`,
    );
    await expectConflict(blockedQuarantineRelease, 'PHYSICAL_QUARANTINE_OPEN');

    const failInspectCreate = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-FAIL-${marker}`,
      },
      `mes1-rcv-fail-${marker}`,
    );
    const failReceipt = await json(failInspectCreate);
    await request(
      quality,
      `/mes/receiving/receipts/${String(failReceipt.id)}/certificates`,
      'POST',
      {
        displayId: `COC-SYN-MES1-FAIL-${marker}`,
        state: 'ACCEPTED',
        evidenceDigestSha256: digest,
        rationale: 'Accepted before failed inspection.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-cert-fail-${marker}`,
    );
    await request(
      quality,
      `/mes/receiving/receipts/${String(failReceipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-FAIL-${marker}`,
        disposition: 'FAIL',
        resultsSummary: 'Synthetic failed inspection.',
      },
      `mes1-ii-fail-${marker}`,
    );
    const failedRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(failReceipt.id)}/release`,
      'POST',
      {
        displayId: `REL-SYN-MES1-FAIL-${marker}`,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        rationale: 'Should fail closed on failed inspection.',
        observedAt,
      },
      `mes1-rel-fail-${marker}`,
    );
    await expectConflict(failedRelease, 'INCOMING_INSPECTION_FAIL');

    const missingCertCreate = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-NOCERT-${marker}`,
      },
      `mes1-rcv-nocert-${marker}`,
    );
    const missingCertReceipt = await json(missingCertCreate);
    await request(
      quality,
      `/mes/receiving/receipts/${String(missingCertReceipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-NOCERT-${marker}`,
        disposition: 'PASS',
        resultsSummary: 'Pass without certificate.',
      },
      `mes1-ii-nocert-${marker}`,
    );
    const missingCertRelease = await request(
      quality,
      `/mes/receiving/receipts/${String(missingCertReceipt.id)}/release`,
      'POST',
      {
        displayId: `REL-SYN-MES1-NOCERT-${marker}`,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-TEST-AUTHORITY',
        rationale: 'Should fail closed without certificate.',
        observedAt,
      },
      `mes1-rel-nocert-${marker}`,
    );
    await expectConflict(missingCertRelease, 'CERTIFICATE_INCOMPLETE');

    const unauthorized = await request(
      operator,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/suppliers`,
      'POST',
      createSupplierBody,
      `mes1-unauth-${marker}`,
    );
    expect(unauthorized.status).toBe(403);

    const unknownMarking = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/suppliers`,
      'POST',
      {
        ...createSupplierBody,
        displayId: `SUP-SYN-MES1-MARK-${marker}`,
        markingKnown: false,
      },
      `mes1-mark-${marker}`,
    );
    await expectConflict(unknownMarking, 'UNKNOWN_MARKING');

    const foreignProject = await request(
      quality,
      `/mes/projects/${MES0_FOREIGN_PROJECT_ID}/suppliers`,
      'POST',
      {
        ...createSupplierBody,
        displayId: `SUP-SYN-MES1-XPROJ-${marker}`,
      },
      `mes1-xproj-${marker}`,
    );
    expect([404, 409]).toContain(foreignProject.status);

    const raceCreate = await request(
      quality,
      `/mes/projects/${SYNTHETIC_PROJECT_ID}/receiving/receipts`,
      'POST',
      {
        ...receiptBody,
        displayId: `RCV-SYN-MES1-RACE-${marker}`,
      },
      `mes1-rcv-race-${marker}`,
    );
    const raceReceipt = await json(raceCreate);
    await request(
      quality,
      `/mes/receiving/receipts/${String(raceReceipt.id)}/certificates`,
      'POST',
      {
        displayId: `COC-SYN-MES1-RACE-${marker}`,
        state: 'ACCEPTED',
        evidenceDigestSha256: digest,
        rationale: 'Race certificate.',
        authority: 'SYN-MES1-TEST-AUTHORITY',
      },
      `mes1-cert-race-${marker}`,
    );
    await request(
      quality,
      `/mes/receiving/receipts/${String(raceReceipt.id)}/inspections`,
      'POST',
      {
        displayId: `II-SYN-MES1-RACE-${marker}`,
        disposition: 'PASS',
        resultsSummary: 'Race inspection.',
      },
      `mes1-ii-race-${marker}`,
    );
    const raceBody = {
      displayId: `REL-SYN-MES1-RACE-${marker}`,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
      rationale: 'Concurrent release race.',
      observedAt,
    } satisfies JsonObject;
    const raceResponses = await Promise.all([
      request(
        quality,
        `/mes/receiving/receipts/${String(raceReceipt.id)}/release`,
        'POST',
        raceBody,
        `mes1-rel-race-a-${marker}`,
      ),
      request(
        quality,
        `/mes/receiving/receipts/${String(raceReceipt.id)}/release`,
        'POST',
        { ...raceBody, displayId: `REL-SYN-MES1-RACE-B-${marker}` },
        `mes1-rel-race-b-${marker}`,
      ),
    ]);
    expect(raceResponses.map((response) => response.status).sort()).toEqual([201, 409]);

    const directId = randomUUID();
    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes1_supplier_transitions" (
          "mes1_supplier_transition_id", "organization_id", "project_id", "supplier_id",
          "from_state", "to_state", "rationale", "authority",
          "actor_person_id", "actor_session_id", "idempotency_key", "request_fingerprint"
        ) VALUES (
          ${directId}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid, ${SYNTHETIC_PROJECT_ID}::uuid,
          ${String(supplier.id)}::uuid, 'APPROVED'::mes1_supplier_state, 'SUSPENDED'::mes1_supplier_state,
          'direct sql', 'SYN', ${quality.principal.personId}::uuid, ${quality.principal.sessionId}::uuid,
          ${`mes1-direct-${marker}`}, ${'c'.repeat(64)}
        )
      `,
    ).rejects.toThrow();
    expect(await prisma.mes1SupplierTransition.findUnique({ where: { id: directId } })).toBeNull();

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes1_material_releases" SET "rationale" = 'mutated' WHERE "mes1_material_release_id" = '${String((released.releases as JsonObject[])[0]?.id)}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes1_material_releases" WHERE "mes1_material_release_id" = '${String((released.releases as JsonObject[])[0]?.id)}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes1_quality_receipts" SET "state" = 'REJECTED' WHERE "mes1_quality_receipt_id" = '${String(receipt.id)}'::uuid`,
      ),
    ).rejects.toThrow();

    void hashCanonicalJson({ marker });
  }, 180_000);
});
