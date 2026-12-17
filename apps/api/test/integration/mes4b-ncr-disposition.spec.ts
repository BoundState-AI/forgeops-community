// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  AuthenticatedPrincipalSchema,
  MES0_DISPLAY,
  MES0_PUMP_COVER_IDS,
  MES4A_SYNTHETIC_VISIBILITY,
  Mes4bNcrDetailSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type Mes4aExecutionDetail,
  type Mes4bNcrDetail,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AppModule } from '../../src/app.module';
import { AuditService } from '../../src/audit/audit.service';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from '../../src/common/http/forgeops-exception.filter';
import { sameOriginMiddleware } from '../../src/common/http/same-origin.middleware';
import { hashPassword } from '../../src/identity/credentials/password-hasher';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaMesTravelerStore } from '../../src/mes-traveler/prisma-mes-traveler.store';
import { createIsolatedExecutionTraveler } from '../support/mes-execution-fixture';
import {
  proveNcrBoardRefusals,
  proveNcrDispositionProjectionBinding,
} from '../support/mes-ncr-board-refusals';

type AuthContext = {
  cookie: string;
  principal: AuthenticatedPrincipal;
  apiBaseUrl?: string;
};
type JsonRecord = Record<string, unknown>;

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
const terminalId = `TERM-SYN-MES4B-${marker}`;

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES4B integration requires an explicitly disposable database.');
  }
  process.env['FORGEOPS_CREDENTIALS_ENABLED'] = 'true';
  process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'] = 'false';

  app = await createApplication();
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

async function createApplication(organizationId?: string): Promise<NestExpressApplication> {
  const originalOrganization = process.env['FORGEOPS_ORGANIZATION_ID'];
  let application: NestExpressApplication | undefined;
  try {
    if (organizationId) process.env['FORGEOPS_ORGANIZATION_ID'] = organizationId;
    application = await NestFactory.create<NestExpressApplication>(AppModule, {
      abortOnError: true,
      bodyParser: false,
      logger: false,
    });
    application.use(correlationMiddleware);
    application.use(sameOriginMiddleware);
    application.useBodyParser('json');
    application.useGlobalFilters(new ForgeOpsExceptionFilter());
    application.setGlobalPrefix('api/v1');
    await application.listen(0, '127.0.0.1');
    return application;
  } catch (error) {
    await application?.close();
    throw error;
  } finally {
    restoreEnvironment('FORGEOPS_ORGANIZATION_ID', originalOrganization);
  }
}

async function login(email: string, apiBaseUrl = baseUrl): Promise<AuthContext> {
  const response = await fetch(`${apiBaseUrl}/auth/credentials/login`, {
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
  return { cookie: cookie as string, principal, apiBaseUrl };
}

function command(
  context: AuthContext,
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
  idempotencyKey?: string,
): Promise<Response> {
  return fetch(`${context.apiBaseUrl ?? baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      cookie: context.cookie,
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Use real credentials in another tenant; a random missing NCR cannot prove tenant isolation. */
async function proveExistingForeignNcrIsolation(ncr: Mes4bNcrDetail, owner: AuthContext) {
  const organizationId = uuidv7();
  const personId = uuidv7();
  const roleId = uuidv7();
  const identityId = uuidv7();
  const email = `synthetic-ncr-foreign-${organizationId}@synthetic.invalid`;
  const passwordHash = await hashPassword(
    process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me',
  );
  // Directory/bootstrap fixtures follow the ordinary seed shape. The NCR itself
  // was created through the owner's authenticated HTTP workflow and is never forged.
  await prisma.$transaction(async (tx) => {
    await tx.organization.create({
      data: {
        id: organizationId,
        legalName: 'Synthetic NCR foreign tenant',
        displayName: 'Synthetic NCR foreign tenant',
        timezone: 'UTC',
        dataRetentionPolicy: {},
        securityConfiguration: {},
      },
    });
    await tx.person.create({
      data: {
        id: personId,
        organizationId,
        displayName: 'Synthetic foreign NCR reviewer',
        email,
        normalizedEmail: email,
        skillsAndQualifications: { fixture: true },
        availabilityRules: { fixture: true },
      },
    });
    await tx.role.create({
      data: {
        id: roleId,
        organizationId,
        key: 'QUALITY_ENGINEER',
        name: 'Synthetic quality',
        description: 'Synthetic foreign-tenant NCR regression.',
      },
    });
    await tx.roleAssignment.create({
      data: { id: uuidv7(), organizationId, personId, roleId },
    });
    await tx.authIdentity.create({
      data: {
        id: identityId,
        organizationId,
        personId,
        provider: 'CREDENTIALS',
        subject: email,
        normalizedEmail: email,
      },
    });
    await tx.credentialSecret.create({
      data: { identityId, organizationId, passwordHash },
    });
  });

  // Session resolution is deployment-tenant scoped. A second ordinary app is
  // required to authenticate this actor, rather than inject or mock a principal.
  const foreignApp = await createApplication(organizationId);
  try {
    const address = foreignApp.getHttpServer().address() as AddressInfo;
    const foreign = await login(email, `http://127.0.0.1:${address.port}/api/v1`);
    const me = await command(foreign, '/auth/me', 'GET');
    expect(me.status).toBe(200);
    expect(AuthenticatedPrincipalSchema.parse(await me.json())).toMatchObject({
      organizationId,
      personId,
      sessionId: foreign.principal.sessionId,
      roleKeys: ['QUALITY_ENGINEER'],
    });
    expect(organizationId).not.toBe(ncr.organizationId);
    const ownerRead = await command(owner, `/mes/ncrs/${ncr.id}`, 'GET');
    expect(ownerRead.status).toBe(200);
    expect(Mes4bNcrDetailSchema.parse(await ownerRead.json())).toMatchObject({
      id: ncr.id,
      organizationId: ncr.organizationId,
      projectId: ncr.projectId,
    });
    const key = `mes4b-foreign-containment-${uuidv7()}`;
    const snapshot = async () =>
      Promise.all([
        prisma.mesNcr.findUniqueOrThrow({ where: { id: ncr.id } }),
        prisma.mesNcrContainment.findMany({ where: { ncrId: ncr.id }, orderBy: { id: 'asc' } }),
        prisma.mesNcrTransition.findMany({ where: { ncrId: ncr.id }, orderBy: { id: 'asc' } }),
        prisma.mesNcrBoardVote.findMany({ where: { ncrId: ncr.id }, orderBy: { id: 'asc' } }),
        prisma.approvalEvent.findMany({ where: { targetId: ncr.id }, orderBy: { id: 'asc' } }),
        prisma.activityEvent.findMany({
          where: { OR: [{ objectId: ncr.id }, { details: { path: ['ncrId'], equals: ncr.id } }] },
          orderBy: { id: 'asc' },
        }),
        prisma.idempotencyRecord.findMany({ where: { key }, orderBy: { id: 'asc' } }),
      ]);
    const before = await snapshot();
    const deniedRead = await command(foreign, `/mes/ncrs/${ncr.id}`, 'GET');
    expect(deniedRead.status).toBe(404);
    expect(await deniedRead.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(await snapshot()).toEqual(before);
    const deniedWrite = await command(
      foreign,
      `/mes/ncrs/${ncr.id}/containment`,
      'POST',
      {
        kind: 'RECORD_HOLD',
        action: 'PLACE',
        location: 'SYNTHETIC_FOREIGN_TENANT',
        rationale: 'A real but foreign NCR must remain inaccessible.',
        observedAt: now(),
      },
      key,
    );
    expect(deniedWrite.status).toBe(404);
    expect(await deniedWrite.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(await snapshot()).toEqual(before);
  } finally {
    await foreignApp.close();
  }
}

function now(): string {
  return new Date().toISOString();
}

function startBody(expectedRevisionId: string) {
  return {
    expectedRevisionId,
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

async function expectConflict(response: Response, detailCode: string): Promise<void> {
  expect(response.status).toBe(409);
  const body = (await response.json()) as { code?: string; details?: { code?: string } };
  expect(body.code).toBe('CONFLICT');
  expect(body.details?.code).toBe(detailCode);
}

async function startOperation(
  context: AuthContext,
  travelerInstanceId: string,
  sequence: number,
  revisionId: string,
): Promise<Mes4aExecutionDetail> {
  const response = await command(
    context,
    `/mes/instances/${travelerInstanceId}/operations/${sequence}/start`,
    'POST',
    startBody(revisionId),
    `mes4b-start-${sequence}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
  return (await response.json()) as Mes4aExecutionDetail;
}

async function completeOperation(context: AuthContext, operationId: string): Promise<void> {
  const response = await command(
    context,
    `/mes/operations/${operationId}/transitions`,
    'POST',
    { toState: 'COMPLETE', terminalId },
    `mes4b-complete-${operationId}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
}

async function capturePressure(
  context: AuthContext,
  operationId: string,
  numericValue: string,
): Promise<string> {
  const response = await command(
    context,
    `/mes/operations/${operationId}/actuals`,
    'POST',
    {
      name: 'synthetic_process_pressure',
      numericValue,
      unit: 'kPa',
      qualifier: 'SYNTHETIC_CELL_GAS',
      valueRole: 'MEASURED_ACTUAL',
      captureSource: 'OPERATOR_ENTERED',
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC_FIXTURE_METHOD',
      samplingBasis: 'single synthetic operator reading',
      sampleTime: {
        value: new Date(Date.now() - 1_000).toISOString(),
        source: 'OPERATOR_ENTERED',
        role: 'OBSERVATION',
      },
      captureStatus: 'COMPLETE',
    },
    `mes4b-actual-${operationId}-${numericValue}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
  const detail = (await response.json()) as Mes4aExecutionDetail;
  const actual = detail.actuals.at(-1);
  if (!actual) {
    throw new Error('MES4B test actual capture returned no actual record.');
  }
  return actual.id;
}

async function recordBuyoff(
  context: AuthContext,
  operationId: string,
  role: 'OPERATOR' | 'INSPECTOR',
) {
  const response = await command(
    context,
    `/mes/operations/${operationId}/buyoffs`,
    'POST',
    { role, terminalId, contentDigestSha256: `${role === 'OPERATOR' ? 'a' : 'b'}`.repeat(64) },
    `mes4b-buyoff-${operationId}-${role}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
}

function evidence(reference: string, fill = 'a') {
  return {
    reference,
    digestSha256: fill.repeat(64),
    observedAt: now(),
  };
}

function acceptedUnit(ncr: Mes4bNcrDetail) {
  const unit = ncr.snapshot.unit as JsonRecord;
  return {
    identityId: unit['identityId'] as string,
    identityDisplayId: unit['displayId'] as string,
    unitRevision: null,
    source: 'HUMAN_CONFIRMED',
  };
}

async function containNcr(ncr: Mes4bNcrDetail, quality: AuthContext, operator: AuthContext) {
  const scope = await command(
    quality,
    `/mes/ncrs/${ncr.id}/scope`,
    'POST',
    {
      genealogyRevision: ncr.genealogyRevision,
      decision: 'CONFIRM',
      acceptedItems: [acceptedUnit(ncr)],
      rationale: 'Synthetic quality confirmation of the affected serialized unit.',
      observationTime: now(),
    },
    `mes4b-scope-${ncr.id}-${randomUUID()}`,
  );
  expect(scope.status).toBe(201);

  const hold = await command(
    operator,
    `/mes/ncrs/${ncr.id}/containment`,
    'POST',
    {
      kind: 'RECORD_HOLD',
      action: 'PLACE',
      location: 'SYNTHETIC_RECORD_HOLD',
      rationale: 'Prevent traveler departure while the NCR is investigated.',
      observedAt: now(),
    },
    `mes4b-hold-${ncr.id}-${randomUUID()}`,
  );
  expect(hold.status).toBe(201);

  const quarantine = await command(
    quality,
    `/mes/ncrs/${ncr.id}/containment`,
    'POST',
    {
      kind: 'PHYSICAL_QUARANTINE',
      action: 'PLACE',
      location: 'SYNTHETIC_QUARANTINE-CAGE-A',
      rationale: 'Separate physical quarantine from the record hold.',
      observedAt: now(),
    },
    `mes4b-quarantine-${ncr.id}-${randomUUID()}`,
  );
  expect(quarantine.status).toBe(201);
  const contained = (await quarantine.json()) as Mes4bNcrDetail;
  expect(contained.state).toBe('CONTAINED');
  expect(contained.recordHoldState).toBe('OPEN');
  expect(contained.physicalQuarantineState).toBe('OPEN');
  return contained;
}

async function investigateNcr(ncrId: string, quality: AuthContext): Promise<Mes4bNcrDetail> {
  const response = await command(
    quality,
    `/mes/ncrs/${ncrId}/transitions`,
    'POST',
    {
      toState: 'INVESTIGATING',
      authority: 'QUALITY_ENGINEER',
      rationale: 'Containment and human affected-scope acceptance are complete.',
    },
    `mes4b-investigate-${ncrId}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
  return (await response.json()) as Mes4bNcrDetail;
}

function boardRequest(
  quality: AuthContext,
  manufacturing: AuthContext,
  disposition: 'USE_AS_IS' | 'REWORK' | 'SCRAP',
  boardType: 'MRB' | 'FRB',
) {
  const boardMembers = [
    {
      personId: quality.principal.personId,
      identityLabel: 'Quinn Quality',
      authority: 'QUALITY_ENGINEER',
      role: 'QUALITY',
      independentIdentity: true,
    },
    {
      personId: manufacturing.principal.personId,
      identityLabel: 'Manny Manufacturing',
      authority: 'MANUFACTURING_ENGINEER',
      role: 'MANUFACTURING_ENGINEER',
      independentIdentity: true,
    },
  ];
  return {
    boardType,
    disposition,
    boardMembers,
    quorum: 2,
    votingRule: 'unanimous independent approval',
    rationale: `Synthetic ${disposition} disposition for MES4B proof.`,
    evidence: [evidence(`synthetic://mes4b/${disposition}/board`, 'c')],
    votes: [
      {
        personId: quality.principal.personId,
        sessionId: quality.principal.sessionId,
        vote: 'APPROVE',
        authority: 'QUALITY_ENGINEER',
        rationale: 'Quality authority reviewed the exact snapshot and evidence.',
        evidence: [evidence(`synthetic://mes4b/${disposition}/quality`, 'd')],
      },
      {
        personId: manufacturing.principal.personId,
        sessionId: manufacturing.principal.sessionId,
        vote: 'APPROVE',
        authority: 'MANUFACTURING_ENGINEER',
        rationale: 'Independent technical authority reviewed the exact snapshot.',
        evidence: [evidence(`synthetic://mes4b/${disposition}/manufacturing`, 'e')],
      },
    ],
  };
}

function proposalRequest(request: ReturnType<typeof boardRequest>, expectedVersion: number) {
  return {
    expectedVersion,
    boardType: request.boardType,
    disposition: request.disposition,
    boardMembers: request.boardMembers.map((member) => ({
      personId: member.personId,
      role: member.authority,
    })),
    quorum: request.quorum,
    votingRule: 'UNANIMOUS',
    rationale: request.rationale,
    evidence: request.evidence,
  };
}

async function proposeNcr(
  ncrId: string,
  quality: AuthContext,
  manufacturing: AuthContext,
  disposition: 'USE_AS_IS' | 'REWORK' | 'SCRAP',
  boardType: 'MRB' | 'FRB',
) {
  const current = (await (
    await command(manufacturing, `/mes/ncrs/${ncrId}`, 'GET')
  ).json()) as Mes4bNcrDetail;
  const response = await command(
    manufacturing,
    `/mes/ncrs/${ncrId}/decision`,
    'POST',
    proposalRequest(boardRequest(quality, manufacturing, disposition, boardType), current.version),
    `mes4b-proposal-${randomUUID()}`,
  );
  expect(response.status, await response.clone().text()).toBe(201);
  const ncr = (await response.json()) as Mes4bNcrDetail;
  const proposal = ncr.boardProposals[0];
  expect(proposal?.status).toBe('PENDING');
  if (!proposal) throw new Error('Expected a retained board proposal.');
  expect(proposal.votes).toHaveLength(0);
  expect(ncr.state).toBe('INVESTIGATING');
  return proposal;
}

function voteOnProposal(
  context: AuthContext,
  ncrId: string,
  proposal: Mes4bNcrDetail['boardProposals'][number],
  vote: 'APPROVE' | 'REJECT' = 'APPROVE',
  key = `mes4b-personal-vote-${randomUUID()}`,
) {
  return command(
    context,
    `/mes/ncrs/${ncrId}/board-proposals/${proposal.id}/votes`,
    'POST',
    {
      contentDigestSha256: proposal.contentDigestSha256,
      vote,
      rationale: `Synthetic authenticated ${context.principal.displayName} reviewed this exact proposal.`,
      evidence: proposal.request.evidence,
    },
    key,
  );
}

async function decideNcr(
  ncrId: string,
  quality: AuthContext,
  manufacturing: AuthContext,
  disposition: 'USE_AS_IS' | 'REWORK' | 'SCRAP',
  boardType: 'MRB' | 'FRB',
): Promise<Mes4bNcrDetail> {
  const proposal = await proposeNcr(ncrId, quality, manufacturing, disposition, boardType);
  if (disposition === 'USE_AS_IS') {
    const responses = await Promise.all([
      voteOnProposal(quality, ncrId, proposal),
      voteOnProposal(manufacturing, ncrId, proposal),
    ]);
    for (const response of responses)
      expect(response.status, await response.clone().text()).toBe(201);
  } else {
    const key = `mes4b-vote-replay-${randomUUID()}`;
    const responses = await Promise.all([
      voteOnProposal(quality, ncrId, proposal, 'APPROVE', key),
      voteOnProposal(quality, ncrId, proposal, 'APPROVE', key),
    ]);
    for (const response of responses) {
      expect(response.status, await response.clone().text()).toBe(201);
      const pending = (await response.json()) as Mes4bNcrDetail;
      expect(pending.state).toBe('INVESTIGATING');
      expect(pending.boardProposals[0]?.votes).toHaveLength(1);
    }
    const second = await voteOnProposal(manufacturing, ncrId, proposal);
    expect(second.status, await second.clone().text()).toBe(201);
  }
  const decided = (await (
    await command(manufacturing, `/mes/ncrs/${ncrId}`, 'GET')
  ).json()) as Mes4bNcrDetail;
  expect(decided.state).toBe('DISPOSITIONED');
  expect(decided.disposition).toBe(disposition);
  expect(decided.boardProposals[0]?.status).toBe('APPROVED');
  expect(decided.boardProposals[0]?.votes).toHaveLength(2);
  const approvals = await prisma.approvalEvent.findMany({
    where: {
      organizationId: manufacturing.principal.organizationId,
      targetId: ncrId,
      targetRevision: proposal.revision,
      targetType: 'MES4B_NCR_DISPOSITION',
    },
  });
  expect(new Set(approvals.map((approval) => approval.actorPersonId)).size).toBe(2);
  expect(new Set(approvals.map((approval) => approval.actorSessionId)).size).toBe(2);
  for (const approval of approvals)
    expect(approval.authenticationContext).toMatchObject({
      proposalId: proposal.id,
      contentDigestSha256: proposal.contentDigestSha256,
    });
  return decided;
}

async function releaseContainment(ncrId: string, quality: AuthContext): Promise<Mes4bNcrDetail> {
  const record = await command(
    quality,
    `/mes/ncrs/${ncrId}/containment`,
    'POST',
    {
      kind: 'RECORD_HOLD',
      action: 'RELEASE',
      location: 'SYNTHETIC_RECORD_HOLD',
      rationale: 'Verified disposition authorizes record-hold release.',
      observedAt: now(),
    },
    `mes4b-release-hold-${ncrId}-${randomUUID()}`,
  );
  expect(record.status).toBe(201);
  const physical = await command(
    quality,
    `/mes/ncrs/${ncrId}/containment`,
    'POST',
    {
      kind: 'PHYSICAL_QUARANTINE',
      action: 'RELEASE',
      location: 'SYNTHETIC_QUARANTINE-CAGE-A',
      rationale: 'Verified disposition authorizes physical quarantine release.',
      observedAt: now(),
    },
    `mes4b-release-quarantine-${ncrId}-${randomUUID()}`,
  );
  expect(physical.status).toBe(201);
  return (await physical.json()) as Mes4bNcrDetail;
}

async function closeWithWaiver(ncrId: string, quality: AuthContext): Promise<Mes4bNcrDetail> {
  const response = await command(
    quality,
    `/mes/ncrs/${ncrId}/close`,
    'POST',
    {
      waiver: {
        authority: 'QUALITY_ENGINEER_SCOPED_WAIVER',
        reason: 'Synthetic pilot evidence is sufficient and no external notification is required.',
        evidence: [evidence(`synthetic://mes4b/${ncrId}/waiver`, 'f')],
      },
      effectivenessEvidence: [],
    },
    `mes4b-close-${ncrId}-${randomUUID()}`,
  );
  expect(response.status).toBe(201);
  const closed = (await response.json()) as Mes4bNcrDetail;
  expect(closed.state).toBe('CLOSED');
  expect(closed.packageId).toBeTruthy();
  return closed;
}

async function raiseNcr(
  operator: AuthContext,
  operationId: string,
  actualIds: string[],
  triggerKind: 'OUT_OF_WINDOW' | 'DISAGREEMENT' | 'WORKHOLDING_FAILURE',
  boardClass: 'INTERNAL' | 'FLIGHT',
  exceptionCode: string,
  idempotencyKey = `mes4b-raise-${operationId}-${triggerKind}-${randomUUID()}`,
): Promise<Mes4bNcrDetail> {
  const body = {
    sourceOperationInstanceId: operationId,
    triggerKind,
    exceptionCode,
    sourceActualIds: actualIds,
    boardClass,
    rationale: `Synthetic ${triggerKind} trigger from the exact MES4A operation.`,
    observationTime: now(),
  };
  const response = await command(
    operator,
    `/mes/operations/${operationId}/ncrs`,
    'POST',
    body,
    idempotencyKey,
  );
  expect(response.status).toBe(201);
  return (await response.json()) as Mes4bNcrDetail;
}

describe('MES4B authenticated NCR disposition', () => {
  it("closeout verifier: one caller cannot invent another active session holder's disposition vote", async () => {
    const [operator, quality, manufacturing] = await Promise.all([
      login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
      login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
      login(SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.email),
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
      actorPersonId: quality.principal.personId,
      actorSessionId: quality.principal.sessionId,
      marker: `VOTE-${marker}`,
    });
    const binding = await prisma.travelerInstanceRevisionBinding.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });
    for (const sequence of [1, 2]) {
      const operation = await startOperation(operator, instance.id, sequence, binding.revisionId);
      await completeOperation(operator, operation.operation.id);
    }
    const operation = await startOperation(operator, instance.id, 3, binding.revisionId);
    const actualId = await capturePressure(operator, operation.operation.id, '12.1');
    const ncr = await raiseNcr(
      operator,
      operation.operation.id,
      [actualId],
      'OUT_OF_WINDOW',
      'FLIGHT',
      'SYNTHETIC_CLOSEOUT_OUT_OF_WINDOW_VOTE_AUTHORITY',
    );
    await containNcr(ncr, quality, operator);
    await investigateNcr(ncr.id, quality);

    // The quality session has authenticated and helped contain the NCR, but has
    // never approved this disposition. A session UUID is not a signed vote.
    const before = await prisma.approvalEvent.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, targetId: ncr.id },
    });
    const response = await command(
      manufacturing,
      `/mes/ncrs/${ncr.id}/decision`,
      'POST',
      boardRequest(quality, manufacturing, 'REWORK', 'FRB'),
      `closeout-forged-vote-${marker}`,
    );
    const result = (await response.json()) as JsonRecord;
    const after = await prisma.approvalEvent.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, targetId: ncr.id },
    });
    expect(
      [403, 409, 422],
      `One caller must not create another person's approval: ${JSON.stringify({
        status: response.status,
        state: result['state'],
        createdApprovals: after - before,
      })}`,
    ).toContain(response.status);
    expect(after - before).toBe(0);
    await proveNcrBoardRefusals({
      prisma,
      audit: app.get(AuditService),
      ncrId: ncr.id,
      operator,
      quality,
      manufacturing,
      command,
      loginQuality: () => login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
      propose: () => proposeNcr(ncr.id, quality, manufacturing, 'REWORK', 'FRB'),
    });
  }, 180_000);

  it('proves trigger, FRB rework/re-buyoff, use-as-is, scrap, history, isolation, and SQL gates', async () => {
    const [operator, quality, manufacturing] = await Promise.all([
      login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email),
      login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email),
      login(SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.email),
    ]);
    expect(
      new Set([
        operator.principal.personId,
        quality.principal.personId,
        manufacturing.principal.personId,
      ]).size,
    ).toBe(3);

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
      actorPersonId: quality.principal.personId,
      actorSessionId: quality.principal.sessionId,
      marker: `MES4B-${marker}`,
    });
    const binding = await prisma.travelerInstanceRevisionBinding.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });

    const unauthorizedDecision = await command(
      operator,
      `/mes/ncrs/${randomUUID()}/decision`,
      'POST',
      {},
      `mes4b-unauthorized-${marker}`,
    );
    expect(unauthorizedDecision.status).toBe(403);

    const unknownRead = await command(operator, `/mes/ncrs/${randomUUID()}`, 'GET');
    expect(unknownRead.status).toBe(404);
    expect(await unknownRead.json()).toMatchObject({ code: 'NOT_FOUND' });

    for (const sequence of [1, 2]) {
      const operation = await startOperation(operator, instance.id, sequence, binding.revisionId);
      await completeOperation(operator, operation.operation.id);
    }
    const source = await startOperation(operator, instance.id, 3, binding.revisionId);
    const firstActualId = await capturePressure(operator, source.operation.id, '12.1');
    await recordBuyoff(operator, source.operation.id, 'OPERATOR');
    await recordBuyoff(quality, source.operation.id, 'INSPECTOR');
    await completeOperation(operator, source.operation.id);
    const secondActualId = await capturePressure(operator, source.operation.id, '13.0');

    const first = await raiseNcr(
      operator,
      source.operation.id,
      [firstActualId],
      'OUT_OF_WINDOW',
      'FLIGHT',
      'PUMP_COVER_OUT_OF_WINDOW',
      `mes4b-raise-primary-${marker}`,
    );
    expect(first.boardType).toBe('FRB');
    expect(first.snapshot.unit['identityId']).toBe(instance.serializedUnitIdentityId);
    expect(first.snapshot.operation['id']).toBe(source.operation.id);
    expect(first.snapshot.travelerRevision['id']).toBe(binding.revisionId);
    expect(first.snapshot.actuals).toHaveLength(1);
    expect(first.snapshot.person['id']).toBe(operator.principal.personId);
    expect(first.snapshot.session['id']).toBe(operator.principal.sessionId);
    expect(first.snapshot.equipment).toMatchObject({ equipmentId: MES0_DISPLAY.equipment });
    expect(first.snapshot.workholdingTooling).toMatchObject({ fixtureId: MES0_DISPLAY.fixture });
    expect(first.snapshot.instrument).toMatchObject({ instrumentId: MES0_DISPLAY.instrument });
    expect(first.snapshot.marking).toMatchObject({ level: 'SYNTHETIC_INTERNAL' });
    expect(first.snapshot.sourceDigests.length).toBe(1);
    await proveExistingForeignNcrIsolation(first, quality);
    expect(first.snapshotSha256).toMatch(/^[0-9a-f]{64}$/);

    const prematureContained = await command(
      quality,
      `/mes/ncrs/${first.id}/transitions`,
      'POST',
      { toState: 'CONTAINED', authority: 'QUALITY_ENGINEER', rationale: 'Premature test.' },
      `mes4b-premature-containment-${first.id}`,
    );
    await expectConflict(prematureContained, 'CONTAINMENT_REQUIRED');

    const contained = await containNcr(first, quality, operator);
    expect(contained.acceptedAffectedItems).toHaveLength(1);
    const investigationBody = {
      toState: 'INVESTIGATING',
      authority: 'QUALITY_ENGINEER',
      rationale: 'Containment and human affected-scope acceptance are complete.',
    } as const;
    const raceCommands = [
      { key: `mes4b-race-investigate-a-${first.id}-${marker}` },
      { key: `mes4b-race-investigate-b-${first.id}-${marker}` },
    ].map((entry) => ({
      ...entry,
      response: command(
        quality,
        `/mes/ncrs/${contained.id}/transitions`,
        'POST',
        investigationBody,
        entry.key,
      ),
    }));
    const raceResults = await Promise.all(
      raceCommands.map(async (entry) => ({ ...entry, response: await entry.response })),
    );
    expect(raceResults.map((entry) => entry.response.status).sort()).toEqual([201, 409]);
    const winner = raceResults.find((entry) => entry.response.status === 201);
    const loser = raceResults.find((entry) => entry.response.status === 409);
    expect(winner).toBeTruthy();
    expect(loser).toBeTruthy();
    if (!winner || !loser) {
      throw new Error('MES4B race proof did not produce one winner and one loser.');
    }
    const loserBody = (await loser.response.json()) as { statusCode?: number; code?: string };
    expect(loserBody.statusCode).toBe(409);
    const investigating = (await winner.response.json()) as Mes4bNcrDetail;
    expect(investigating.state).toBe('INVESTIGATING');

    const retryInvestigation = await command(
      quality,
      `/mes/ncrs/${contained.id}/transitions`,
      'POST',
      investigationBody,
      winner.key,
    );
    expect(retryInvestigation.status).toBe(201);
    await expect(retryInvestigation.json()).resolves.toMatchObject({
      id: investigating.id,
      state: 'INVESTIGATING',
    });

    const incompleteBoard = boardRequest(quality, manufacturing, 'REWORK', 'FRB');
    incompleteBoard.quorum = 3;
    const incompleteQuorum = await command(
      manufacturing,
      `/mes/ncrs/${investigating.id}/decision`,
      'POST',
      proposalRequest(incompleteBoard, investigating.version),
      `mes4b-incomplete-quorum-${investigating.id}-${marker}`,
    );
    await expectConflict(incompleteQuorum, 'INCOMPLETE_QUORUM');

    const samePersonBoard = boardRequest(quality, manufacturing, 'REWORK', 'FRB');
    samePersonBoard.boardMembers = samePersonBoard.boardMembers.map((member, index) =>
      index === 1 ? { ...member, personId: quality.principal.personId } : member,
    );
    const samePerson = await command(
      manufacturing,
      `/mes/ncrs/${investigating.id}/decision`,
      'POST',
      proposalRequest(samePersonBoard, investigating.version),
      `mes4b-same-person-${investigating.id}-${marker}`,
    );
    await expectConflict(samePerson, 'INDEPENDENCE_VIOLATION');

    const decided = await decideNcr(investigating.id, quality, manufacturing, 'REWORK', 'FRB');
    await proveNcrDispositionProjectionBinding(prisma, app.get(AuditService), decided, quality);

    const staleAppend = await command(
      operator,
      `/mes/ncrs/${decided.id}/disposition-operations`,
      'POST',
      {
        kind: 'REWORK',
        ...startBody(randomUUID()),
      },
      `mes4b-stale-append-${decided.id}-${marker}`,
    );
    await expectConflict(staleAppend, 'STALE_EVIDENCE');

    const appendResponse = await command(
      operator,
      `/mes/ncrs/${decided.id}/disposition-operations`,
      'POST',
      {
        kind: 'REWORK',
        ...startBody(binding.revisionId),
      },
      `mes4b-append-rework-${decided.id}-${marker}`,
    );
    expect(appendResponse.status).toBe(201);
    const appended = (await appendResponse.json()) as {
      ncr: Mes4bNcrDetail;
      operation: Mes4aExecutionDetail;
    };
    expect(appended.operation.operation.state).toBe('IN_PROGRESS');
    expect(appended.operation.operation.executionCycle).toBeGreaterThan(
      source.operation.executionCycle,
    );
    expect(appended.operation.operation.reworkOfOperationInstanceId).toBe(source.operation.id);
    const competencyDecisionId =
      appended.operation.startChecks[0]?.competencyAuthorizationDecisionId;
    expect(competencyDecisionId).toBeTruthy();
    if (!competencyDecisionId) {
      throw new Error('The rework start check did not retain its MES2 competency decision.');
    }
    const competencyDecision = await prisma.mes2AuthorizationDecision.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        id: competencyDecisionId,
      },
    });
    const appendedOperationRow = await prisma.mesOperationInstance.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: appended.operation.operation.projectId,
        id: appended.operation.operation.id,
      },
      select: { revisionOperationId: true },
    });
    expect(competencyDecision).toMatchObject({
      authorized: true,
      projectId: appended.operation.operation.projectId,
      personId: operator.principal.personId,
      purpose: 'EXECUTION_START',
      travelerRevisionOperationId: appendedOperationRow.revisionOperationId,
    });

    await capturePressure(operator, appended.operation.operation.id, '12.2');
    await recordBuyoff(operator, appended.operation.operation.id, 'OPERATOR');
    await recordBuyoff(quality, appended.operation.operation.id, 'INSPECTOR');
    await completeOperation(operator, appended.operation.operation.id);

    const release = await releaseContainment(decided.id, quality);
    expect(release.recordHoldState).toBe('RELEASED');
    expect(release.physicalQuarantineState).toBe('RELEASED');
    const verifiedResponse = await command(
      quality,
      `/mes/ncrs/${decided.id}/transitions`,
      'POST',
      {
        toState: 'VERIFIED',
        authority: 'QUALITY_ENGINEER',
        rationale: 'Rework is complete and re-buyoffs are independent.',
      },
      `mes4b-verify-rework-${decided.id}-${marker}`,
    );
    expect(verifiedResponse.status).toBe(201);
    const verified = (await verifiedResponse.json()) as Mes4bNcrDetail;
    expect(verified.state).toBe('VERIFIED');
    await proveNcrDispositionProjectionBinding(prisma, app.get(AuditService), verified, quality);
    const closed = await closeWithWaiver(decided.id, quality);
    await proveNcrDispositionProjectionBinding(prisma, app.get(AuditService), closed, quality);

    const packageResponse = await command(
      quality,
      `/mes/ncrs/${decided.id}/disposition-package`,
      'GET',
    );
    expect(packageResponse.status).toBe(200);
    const dispositionPackage = (await packageResponse.json()) as {
      content: string;
      contentSha256: string;
      inputSnapshotSha256: string;
      approvalState: string;
    };
    const packageBytes = Buffer.from(dispositionPackage.content, 'base64');
    expect(createHash('sha256').update(packageBytes).digest('hex')).toBe(
      dispositionPackage.contentSha256,
    );
    expect(dispositionPackage.inputSnapshotSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(dispositionPackage.approvalState).toBe('CLOSED_VERIFIED');

    const reopenResponse = await command(
      quality,
      `/mes/ncrs/${decided.id}/reopen`,
      'POST',
      {
        authority: 'QUALITY_ENGINEER',
        rationale: 'Synthetic effectiveness review reopened the disposition.',
      },
      `mes4b-reopen-${decided.id}-${marker}`,
    );
    expect(reopenResponse.status).toBe(201);
    const reopened = (await reopenResponse.json()) as Mes4bNcrDetail;
    expect(reopened.state).toBe('REOPENED');
    expect(reopened.disposition).toBe(closed.disposition);
    await proveNcrDispositionProjectionBinding(prisma, app.get(AuditService), reopened, quality);
    expect(reopened.packageId).toBe(closed.packageId);
    expect(reopened.transitions.some((transition) => transition.toState === 'CLOSED')).toBe(true);
    expect(reopened.transitions.some((transition) => transition.toState === 'REOPENED')).toBe(true);

    const voidMissingAuthority = await command(
      quality,
      `/mes/ncrs/${decided.id}/void`,
      'POST',
      { rationale: 'A void requires explicit authority.' },
      `mes4b-void-missing-authority-${decided.id}-${marker}`,
    );
    expect(voidMissingAuthority.status).toBe(422);
    await expect(voidMissingAuthority.json()).resolves.toMatchObject({ code: 'VALIDATION' });
    const voidResponse = await command(
      quality,
      `/mes/ncrs/${decided.id}/void`,
      'POST',
      {
        authority: 'QUALITY_ENGINEER',
        rationale: 'Synthetic authority voided the reopened NCR without deleting history.',
      },
      `mes4b-void-${decided.id}-${marker}`,
    );
    expect(voidResponse.status).toBe(201);
    const voided = (await voidResponse.json()) as Mes4bNcrDetail;
    expect(voided.state).toBe('VOIDED');
    expect(voided.transitions.some((transition) => transition.toState === 'CLOSED')).toBe(true);
    expect(voided.transitions.some((transition) => transition.toState === 'REOPENED')).toBe(true);
    expect(voided.transitions.some((transition) => transition.toState === 'VOIDED')).toBe(true);

    const disagreement = await raiseNcr(
      operator,
      source.operation.id,
      [firstActualId, secondActualId],
      'DISAGREEMENT',
      'INTERNAL',
      'PUMP_COVER_MEASUREMENT_DISAGREEMENT',
      `mes4b-raise-use-as-is-${marker}`,
    );
    expect(disagreement.boardType).toBe('MRB');
    const useAsIsContained = await containNcr(disagreement, quality, operator);
    const useAsIsInvestigating = await investigateNcr(useAsIsContained.id, quality);
    const useAsIs = await decideNcr(
      useAsIsInvestigating.id,
      quality,
      manufacturing,
      'USE_AS_IS',
      'MRB',
    );
    await releaseContainment(useAsIs.id, quality);
    const useAsIsVerifiedResponse = await command(
      quality,
      `/mes/ncrs/${useAsIs.id}/transitions`,
      'POST',
      {
        toState: 'VERIFIED',
        authority: 'QUALITY_ENGINEER',
        rationale: 'Independent use-as-is authority path verified.',
      },
      `mes4b-verify-use-as-is-${useAsIs.id}-${marker}`,
    );
    expect(useAsIsVerifiedResponse.status).toBe(201);
    const useAsIsClosed = await closeWithWaiver(useAsIs.id, quality);
    expect(useAsIsClosed.disposition).toBe('USE_AS_IS');

    const escapeResponse = await command(
      quality,
      `/mes/ncrs/${useAsIs.id}/escape`,
      'POST',
      {
        identityId: instance.serializedUnitIdentityId,
        notifiedScope: ['synthetic internal quality scope'],
        authorityRecord: 'QUALITY_ENGINEER_ESCAPE_AUTHORITY',
        rationale: 'Synthetic boundary escape requires internal containment and owned follow-up.',
      },
      `mes4b-escape-${useAsIs.id}-${marker}`,
    );
    expect(escapeResponse.status).toBe(201);
    const escaped = (await escapeResponse.json()) as Mes4bNcrDetail;
    expect(escaped.escaped).toBe(true);
    expect(escaped.acceptanceBlocked).toBe(true);
    const escapeRow = await prisma.mesNcrEscapeRecord.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: useAsIs.id },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
    });
    expect(escapeRow.notifiedScope).toEqual(['synthetic internal quality scope']);
    expect(escapeRow.authorityRecord).toBe('QUALITY_ENGINEER_ESCAPE_AUTHORITY');
    const escapeEvent = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.ncr.escape',
        objectId: escapeRow.id,
      },
    });
    expect((escapeEvent.details as JsonRecord)['notifiedExternally']).toBe(false);

    const scrap = await raiseNcr(
      operator,
      source.operation.id,
      [firstActualId],
      'WORKHOLDING_FAILURE',
      'INTERNAL',
      '304SS_FLANGE_WORKHOLDING_FAILURE',
      `mes4b-raise-scrap-${marker}`,
    );
    const scrapContained = await containNcr(scrap, quality, operator);
    const scrapInvestigating = await investigateNcr(scrapContained.id, quality);
    const scrapDispositioned = await decideNcr(
      scrapInvestigating.id,
      quality,
      manufacturing,
      'SCRAP',
      'MRB',
    );
    const futureOperations = await prisma.mesOperationInstance.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        travelerInstanceId: instance.id,
        sequence: { gt: source.operation.sequence },
      },
      select: { state: true },
    });
    expect(futureOperations.length).toBeGreaterThan(0);
    expect(futureOperations.every((operation) => operation.state === 'SKIPPED')).toBe(true);
    await releaseContainment(scrapDispositioned.id, quality);
    const scrapVerifiedResponse = await command(
      quality,
      `/mes/ncrs/${scrap.id}/transitions`,
      'POST',
      {
        toState: 'VERIFIED',
        authority: 'QUALITY_ENGINEER',
        rationale: 'Scrap termination is reconstructible and verified.',
      },
      `mes4b-verify-scrap-${scrap.id}-${marker}`,
    );
    expect(scrapVerifiedResponse.status).toBe(201);
    await closeWithWaiver(scrap.id, quality);
    const acceptance = await command(quality, `/mes/instances/${instance.id}/acceptance`, 'GET');
    expect(acceptance.status).toBe(200);
    await expect(acceptance.json()).resolves.toMatchObject({ accepted: false });

    const transitionRow = await prisma.mesNcrTransition.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        ncrId: first.id,
        fromState: null,
        toState: 'OPEN',
      },
    });
    const raiseEvent = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.ncr.raise',
        objectId: first.id,
      },
    });
    expect(raiseEvent.transactionId).toBe(transitionRow.transactionId);

    const sourceActual = await prisma.mesProcessValue.findUniqueOrThrow({
      where: { id: firstActualId },
    });
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_process_values" SET "numeric_value" = '99.9' WHERE "mes_process_value_id" = '${sourceActual.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes_process_values" WHERE "mes_process_value_id" = '${sourceActual.id}'::uuid`,
      ),
    ).rejects.toThrow();
    const sourceBuyoff = await prisma.mesOperationBuyoff.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        operationInstanceId: source.operation.id,
        role: 'OPERATOR',
      },
    });
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_operation_buyoffs" SET "terminal_id" = 'SQL_BYPASS' WHERE "mes_operation_buyoff_id" = '${sourceBuyoff.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes_operation_buyoffs" WHERE "mes_operation_buyoff_id" = '${sourceBuyoff.id}'::uuid`,
      ),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_ncrs" SET "exception_code" = 'SQL_BYPASS' WHERE "mes_ncr_id" = '${first.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes_ncrs" SET "state" = 'CLOSED' WHERE "mes_ncr_id" = '${first.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes_ncr_transitions" WHERE "mes_ncr_transition_id" = '${transitionRow.id}'::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(`TRUNCATE TABLE "mes_ncr_disposition_packages"`),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "mes_ncr_containments" ("mes_ncr_containment_id", "organization_id", "project_id", "ncr_id", "kind", "action", "location", "rationale", "actor_person_id", "actor_session_id", "observed_at") VALUES ('${randomUUID()}'::uuid, '${SYNTHETIC_ORGANIZATION_ID}'::uuid, '${first.projectId}'::uuid, '${first.id}'::uuid, 'RECORD_HOLD', 'PLACE', 'SQL', 'SQL', '${quality.principal.personId}'::uuid, '${quality.principal.sessionId}'::uuid, CURRENT_TIMESTAMP)`,
      ),
    ).rejects.toThrow();
  }, 180_000);
});
