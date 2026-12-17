// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** MES2 competency and authorization integration proof (TRN-01..05). */

import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  MES0_DISPLAY,
  MES0_FOREIGN_ORGANIZATION_ID,
  MES0_FOREIGN_PROJECT_ID,
  MES2_DISPLAY,
  MES2_PUMP_COVER_IDS,
  MES4A_SYNTHETIC_VISIBILITY,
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

const originalCredentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED'];
const originalWorkerEnabled = process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED'];
const issuedSessionIds: string[] = [];
const marker = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;

beforeAll(async () => {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('MES2 integration requires an explicitly disposable database.');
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
  const setCookie = response.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  const principal = (await response.json()) as AuthenticatedPrincipal;
  issuedSessionIds.push(principal.sessionId);
  return { cookie, principal };
}

function startBody(revisionId: string) {
  return {
    expectedRevisionId: revisionId,
    terminalId: `TERM-MES2-${marker}`,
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

async function command(
  ctx: AuthContext,
  path: string,
  method: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      cookie: ctx.cookie,
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

describe('MES2: competency authorization HTTP/Prisma/SQL proof', () => {
  it('creates masters, attains, authorizes, suspends, rejects cross-tenant and SQL mutation', async () => {
    const quality = await login(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email);
    const operator = await login(SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email);

    const forbiddenSkill = await command(
      operator,
      '/mes/competency/skills',
      'POST',
      {
        displayId: `SKL-MES2-FORBIDDEN-${marker}`,
        name: 'Forbidden synthetic skill',
        description: 'Technicians cannot mutate the controlled competency catalog.',
      },
      `mes2-forbidden-skill-${marker}`,
    );
    expect(forbiddenSkill.status).toBe(403);

    const skillKey = `mes2-skill-${marker}`;
    const skill = await command(
      quality,
      '/mes/competency/skills',
      'POST',
      {
        displayId: `${MES2_DISPLAY.spraySkill}-${marker}`,
        name: 'Synthetic spray operate',
        description: 'Synthetic cold-spray operate skill for MES2 proof.',
      },
      skillKey,
    );
    expect(skill.status).toBe(201);
    const skillId = (skill.json as { id: string }).id;

    const cert = await command(
      quality,
      '/mes/competency/certifications',
      'POST',
      {
        displayId: `${MES2_DISPLAY.operatorCert}-${marker}`,
        name: 'Synthetic operator cert',
        issuingBody: MES2_DISPLAY.issuingBody,
        description: 'Synthetic operator certification for MES2 proof.',
      },
      `mes2-cert-${marker}`,
    );
    expect(cert.status).toBe(201);

    const scope = await command(
      quality,
      '/mes/competency/scopes',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        displayId: `${MES2_DISPLAY.sprayScope}-${marker}`,
        name: 'Synthetic spray scope',
      },
      `mes2-scope-${marker}`,
    );
    expect(scope.status).toBe(201);
    const scopeId = (scope.json as { id: string }).id;

    const revision = await command(
      quality,
      `/mes/competency/scopes/${scopeId}/revisions`,
      'POST',
      {
        operationKinds: ['COLD_SPRAY'],
        processFamily: MES2_DISPLAY.processFamily,
        buyoffRoles: ['OPERATOR'],
        skillIds: [skillId],
        certificationIds: [],
        requiresEvidence: true,
        effectiveAt: '2026-01-01T00:00:00.000Z',
      },
      `mes2-scope-rev-${marker}`,
    );
    expect(revision.status).toBe(201);
    const scopeRevisionId = (revision.json as { id: string }).id;

    const attain = await command(
      quality,
      '/mes/competency/qualifications',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        scopeRevisionId,
        skillId,
        effectiveAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2027-12-31T00:00:00.000Z',
        evidenceRequired: true,
      },
      `mes2-attain-${marker}`,
    );
    expect(attain.status).toBe(201);
    const qualificationId = (attain.json as { id: string }).id;

    const [instruction, templateOperation] = await Promise.all([
      prisma.documentRevision.findFirstOrThrow({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID, state: 'RELEASED' },
        orderBy: [{ releasedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.travelerRevisionOperation.findFirstOrThrow({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          operationKind: 'COLD_SPRAY',
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const requirementSetId = randomUUID();
    await prisma.requirementSet.create({
      data: {
        id: requirementSetId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentRevisionId: instruction.id,
        sourceFileSha256: hashCanonicalJson({ suite: 'MES2', marker, requirementSetId }),
        sourceFileName: `mes2-competency-${marker}.json`,
        importedByPersonId: quality.principal.personId,
        requirementCount: 0,
      },
    });
    const releaseBaselineResponse = await command(
      quality,
      '/baselines',
      'POST',
      {
        purpose: 'RELEASE',
        projectId: SYNTHETIC_PROJECT_ID,
        requirementSetId,
      },
      `mes2-baseline-${marker}`,
    );
    expect(
      releaseBaselineResponse.status,
      `baseline capture failed: ${JSON.stringify(releaseBaselineResponse.json)}`,
    ).toBe(201);
    const releaseBaseline = releaseBaselineResponse.json as { id: string };
    const draftResponse = await command(
      quality,
      '/mes/travelers',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        displayId: `TRV-SYN-MES2-${marker}`,
        processFamily: MES2_DISPLAY.processFamily,
        processBaselineId: releaseBaseline.id,
        operations: [
          {
            sequence: 1,
            operationKind: 'COLD_SPRAY',
            displayId: `OP-SYN-MES2-${marker}-001`,
            instructionDocumentId: instruction.documentId,
            instructionRevisionId: instruction.id,
            mandatory: true,
            predecessorSequences: [],
            processBaseline: templateOperation.processBaselineJson,
          },
          {
            sequence: 2,
            operationKind: 'COLD_SPRAY',
            displayId: `OP-SYN-MES2-${marker}-002`,
            instructionDocumentId: instruction.documentId,
            instructionRevisionId: instruction.id,
            mandatory: true,
            predecessorSequences: [1],
            processBaseline: templateOperation.processBaselineJson,
          },
        ],
      },
      `mes2-traveler-${marker}`,
    );
    expect(draftResponse.status).toBe(201);
    const draft = (draftResponse.json as { revision: { id: string; contentDigestSha256: string } })
      .revision;
    const releasedResponse = await command(
      quality,
      `/mes/travelers/revisions/${draft.id}/release`,
      'POST',
      { expectedContentDigestSha256: draft.contentDigestSha256 },
      `mes2-traveler-release-${marker}`,
    );
    expect(
      releasedResponse.status,
      `traveler release failed: ${JSON.stringify(releasedResponse.json)}`,
    ).toBe(201);
    const releasedRevisionId = (releasedResponse.json as { id: string }).id;
    const revisionOperation = await prisma.travelerRevisionOperation.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        revisionId: releasedRevisionId,
        sequence: 1,
      },
    });

    const requirement = await command(
      quality,
      `/mes/competency/operations/${revisionOperation.id}/requirements`,
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        operationKind: 'COLD_SPRAY',
        purpose: 'EXECUTION_START',
        requiredScopeRevisionIds: [scopeRevisionId],
        allowDeputy: false,
        independenceRequired: true,
      },
      `mes2-req-${marker}`,
    );
    expect(requirement.status).toBe(201);

    const missingEvidence = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-authz-missing-evidence-${marker}`,
    );
    expect(missingEvidence.status).toBe(201);
    expect(missingEvidence.json).toMatchObject({
      authorized: false,
      refusalCode: 'EVIDENCE_REQUIRED',
    });

    const evidenceRecord = await prisma.evidenceRecord.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      orderBy: [{ capturedAt: 'asc' }, { id: 'asc' }],
    });
    const wrongEvidence = await command(
      quality,
      `/mes/competency/qualifications/${qualificationId}/evidence`,
      'POST',
      { evidenceRecordId: evidenceRecord.id, contentDigestSha256: '0'.repeat(64) },
      `mes2-evidence-wrong-${marker}`,
    );
    expect(wrongEvidence.status).toBe(409);
    expect(wrongEvidence.json).toMatchObject({ details: { code: 'EVIDENCE_MISMATCH' } });

    const boundEvidence = await command(
      quality,
      `/mes/competency/qualifications/${qualificationId}/evidence`,
      'POST',
      { evidenceRecordId: evidenceRecord.id, contentDigestSha256: evidenceRecord.contentHash },
      `mes2-evidence-${marker}`,
    );
    expect(boundEvidence.status).toBe(201);

    const authorized = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-authz-${marker}`,
    );
    expect(authorized.status).toBe(201);
    expect((authorized.json as { authorized: boolean }).authorized).toBe(true);

    const replay = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-authz-${marker}`,
    );
    expect(replay.status).toBe(201);
    expect((replay.json as { id: string }).id).toBe((authorized.json as { id: string }).id);

    const conflictingReplay = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        purpose: 'EXECUTION_START',
        operationKind: 'INSPECTION',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-authz-${marker}`,
    );
    expect(conflictingReplay.status).toBe(409);

    const buyoffRequirement = await command(
      quality,
      `/mes/competency/operations/${revisionOperation.id}/requirements`,
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        operationKind: 'COLD_SPRAY',
        purpose: 'BUYOFF',
        buyoffRole: 'OPERATOR',
        requiredScopeRevisionIds: [scopeRevisionId],
        allowDeputy: false,
        independenceRequired: true,
      },
      `mes2-buyoff-req-${marker}`,
    );
    expect(buyoffRequirement.status).toBe(201);

    const assignmentRequirement = await command(
      quality,
      `/mes/competency/operations/${revisionOperation.id}/requirements`,
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        operationKind: 'COLD_SPRAY',
        purpose: 'ASSIGNMENT_PREVIEW',
        requiredScopeRevisionIds: [scopeRevisionId],
        allowDeputy: true,
        independenceRequired: true,
      },
      `mes2-assignment-req-${marker}`,
    );
    expect(assignmentRequirement.status).toBe(201);

    const decisionCountBeforeInvalidPayloads = await prisma.mes2AuthorizationDecision.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
    });
    const [buyoffWithoutRole, startWithRole] = await Promise.all([
      command(
        operator,
        '/mes/competency/authorize',
        'POST',
        {
          projectId: SYNTHETIC_PROJECT_ID,
          personId: operator.principal.personId,
          purpose: 'BUYOFF',
          operationKind: 'COLD_SPRAY',
          travelerRevisionOperationId: revisionOperation.id,
        },
        `mes2-invalid-buyoff-role-${marker}`,
      ),
      command(
        operator,
        '/mes/competency/authorize',
        'POST',
        {
          projectId: SYNTHETIC_PROJECT_ID,
          personId: operator.principal.personId,
          purpose: 'EXECUTION_START',
          operationKind: 'COLD_SPRAY',
          travelerRevisionOperationId: revisionOperation.id,
          buyoffRole: 'OPERATOR',
        },
        `mes2-invalid-start-role-${marker}`,
      ),
    ]);
    expect(buyoffWithoutRole.status).toBe(422);
    expect(startWithRole.status).toBe(422);
    expect(
      await prisma.mes2AuthorizationDecision.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
    ).toBe(decisionCountBeforeInvalidPayloads);

    const eligibility = await command(
      quality,
      '/mes/competency/assignments/eligibility',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: operator.principal.personId,
        travelerRevisionOperationId: revisionOperation.id,
        requirementId: (assignmentRequirement.json as { id: string }).id,
      },
      `mes2-eligibility-${marker}`,
    );
    expect(eligibility.status).toBe(201);
    expect(eligibility.json).toMatchObject({ authorized: true });

    const otherPersonAuthorization = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: quality.principal.personId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-other-person-${marker}`,
    );
    expect(otherPersonAuthorization.status).toBe(403);

    const delegation = await command(
      quality,
      '/mes/competency/delegations',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        principalPersonId: operator.principal.personId,
        deputyPersonId: quality.principal.personId,
        scopeRevisionId,
        effectiveAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2027-12-31T00:00:00.000Z',
        rationale: 'Synthetic deputy coverage for the isolated MES2 traveler operation.',
      },
      `mes2-delegation-${marker}`,
    );
    expect(delegation.status).toBe(201);
    const delegationId = (delegation.json as { id: string }).id;

    const deputyAuthorization = await command(
      quality,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: quality.principal.personId,
        purpose: 'ASSIGNMENT_PREVIEW',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
        actingAsDeputyForPersonId: operator.principal.personId,
      },
      `mes2-deputy-authz-${marker}`,
    );
    expect(deputyAuthorization.status).toBe(201);
    expect(deputyAuthorization.json).toMatchObject({
      authorized: true,
      deputyDelegationId: delegationId,
    });

    const independence = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: operator.principal.personId,
        purpose: 'BUYOFF',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
        buyoffRole: 'OPERATOR',
        priorBuyoffPersonIds: [operator.principal.personId],
      },
      `mes2-independence-${marker}`,
    );
    expect(independence.status).toBe(201);
    expect(independence.json).toMatchObject({
      authorized: false,
      refusalCode: 'INDEPENDENCE_VIOLATION',
    });

    const firstInstance = await createIsolatedExecutionTraveler({
      store: app.get(PrismaMesTravelerStore),
      revisionId: releasedRevisionId,
      actorPersonId: quality.principal.personId,
      actorSessionId: quality.principal.sessionId,
      marker: `MES2-${marker}-A`,
    });
    const started = await command(
      operator,
      `/mes/instances/${firstInstance.id}/operations/1/start`,
      'POST',
      startBody(releasedRevisionId),
      `mes2-start-${marker}`,
    );
    expect(started.status).toBe(201);
    const execution = started.json as {
      operation: { id: string };
      startChecks: { competencyAuthorizationDecisionId: string | null }[];
    };
    expect(execution.startChecks[0]?.competencyAuthorizationDecisionId).toBeTruthy();

    const actual = await command(
      operator,
      `/mes/operations/${execution.operation.id}/actuals`,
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
        samplingBasis: 'single synthetic integration reading',
        sampleTime: {
          value: new Date(Date.now() - 1_000).toISOString(),
          source: 'OPERATOR_ENTERED',
          role: 'OBSERVATION',
        },
        captureStatus: 'COMPLETE',
      },
      `mes2-actual-${marker}`,
    );
    expect(actual.status).toBe(201);

    const boughtOff = await command(
      operator,
      `/mes/operations/${execution.operation.id}/buyoffs`,
      'POST',
      {
        role: 'OPERATOR',
        terminalId: `TERM-MES2-${marker}`,
        contentDigestSha256: hashCanonicalJson({ operationId: execution.operation.id, marker }),
      },
      `mes2-buyoff-${marker}`,
    );
    expect(boughtOff.status).toBe(201);
    expect(
      (
        boughtOff.json as {
          buyoffs: { competencyAuthorizationDecisionId: string | null }[];
        }
      ).buyoffs[0]?.competencyAuthorizationDecisionId,
    ).toBeTruthy();
    const inspected = await command(
      quality,
      `/mes/operations/${execution.operation.id}/buyoffs`,
      'POST',
      {
        role: 'INSPECTOR',
        terminalId: `TERM-MES2-${marker}`,
        contentDigestSha256: hashCanonicalJson({
          operationId: execution.operation.id,
          marker,
          role: 'INSPECTOR',
        }),
      },
      `mes2-buyoff-inspector-${marker}`,
    );
    expect(inspected.status).toBe(201);
    const completed = await command(
      operator,
      `/mes/operations/${execution.operation.id}/transitions`,
      'POST',
      { toState: 'COMPLETE', terminalId: `TERM-MES2-${marker}` },
      `mes2-complete-${marker}`,
    );
    expect(completed).toMatchObject({ status: 201 });

    const [startCheck, operationBuyoff] = await Promise.all([
      prisma.mesOperationStartCheck.findFirstOrThrow({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationInstanceId: execution.operation.id,
        },
      }),
      prisma.mesOperationBuyoff.findFirstOrThrow({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationInstanceId: execution.operation.id,
          role: 'OPERATOR',
        },
      }),
    ]);
    expect(startCheck.competencyAuthorizationDecisionId).toBeTruthy();
    expect(operationBuyoff.competencyAuthorizationDecisionId).toBeTruthy();

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_buyoffs" (
          "mes_operation_buyoff_id", "organization_id", "project_id", "operation_instance_id",
          "competency_authorization_decision_id", "role", "approval_event_id",
          "actor_person_id", "actor_session_id", "terminal_id", "capture_mode", "override_kind",
          "content_digest_sha256", "commit_time", "visibility_json"
        )
        SELECT
          ${randomUUID()}::uuid, source."organization_id", source."project_id",
          source."operation_instance_id", source."competency_authorization_decision_id",
          source."role", ${randomUUID()}::uuid, source."actor_person_id",
          source."actor_session_id", source."terminal_id", source."capture_mode",
          source."override_kind", source."content_digest_sha256", CURRENT_TIMESTAMP,
          source."visibility_json"
        FROM "mes_operation_buyoffs" source
        WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
          AND source."mes_operation_buyoff_id" = ${operationBuyoff.id}::uuid
      `,
    ).rejects.toThrow(/independent buyoff cannot reuse a prior buyoff actor/i);

    const authorizedDecisionId = (authorized.json as { id: string }).id;
    expect(startCheck.competencyAuthorizationDecisionId).not.toBe(authorizedDecisionId);

    const fallbackStarted = await command(
      operator,
      `/mes/instances/${firstInstance.id}/operations/2/start`,
      'POST',
      startBody(releasedRevisionId),
      `mes2-start-fallback-${marker}`,
    );
    expect(fallbackStarted.status).toBe(201);
    const fallbackExecution = fallbackStarted.json as {
      operation: { id: string };
      startChecks: { competencyAuthorizationDecisionId: string | null }[];
    };
    expect(fallbackExecution.startChecks[0]?.competencyAuthorizationDecisionId).toBeNull();
    const [requiredOperation, fallbackOperation, fallbackStartCheck] = await Promise.all([
      prisma.mesOperationInstance.findUniqueOrThrow({ where: { id: execution.operation.id } }),
      prisma.mesOperationInstance.findUniqueOrThrow({
        where: { id: fallbackExecution.operation.id },
      }),
      prisma.mesOperationStartCheck.findFirstOrThrow({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationInstanceId: fallbackExecution.operation.id,
        },
      }),
    ]);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_start_checks" (
          "mes_operation_start_check_id", "organization_id", "project_id",
          "operation_instance_id", "competency_authorization_decision_id", "person_id",
          "session_id", "terminal_id", "expected_revision_id", "traveler_revision_current",
          "marking_known", "equipment_json", "fixture_json", "metrology_json", "status",
          "commit_time", "visibility_json"
        )
        SELECT
          ${randomUUID()}::uuid, source."organization_id", source."project_id",
          ${requiredOperation.id}::uuid, NULL::uuid, source."person_id", source."session_id",
          source."terminal_id", source."expected_revision_id", source."traveler_revision_current",
          source."marking_known", source."equipment_json", source."fixture_json",
          source."metrology_json", source."status", CURRENT_TIMESTAMP, source."visibility_json"
        FROM "mes_operation_start_checks" source
        WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
          AND source."mes_operation_start_check_id" = ${startCheck.id}::uuid
      `,
    ).rejects.toThrow(/decision is required for this operation start/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_buyoffs" (
          "mes_operation_buyoff_id", "organization_id", "project_id", "operation_instance_id",
          "competency_authorization_decision_id", "role", "approval_event_id",
          "actor_person_id", "actor_session_id", "terminal_id", "capture_mode", "override_kind",
          "content_digest_sha256", "commit_time", "visibility_json"
        )
        SELECT
          ${randomUUID()}::uuid, source."organization_id", source."project_id",
          ${requiredOperation.id}::uuid, NULL::uuid, source."role", ${randomUUID()}::uuid,
          source."actor_person_id", source."actor_session_id", source."terminal_id",
          source."capture_mode", source."override_kind", source."content_digest_sha256",
          CURRENT_TIMESTAMP, source."visibility_json"
        FROM "mes_operation_buyoffs" source
        WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
          AND source."mes_operation_buyoff_id" = ${operationBuyoff.id}::uuid
      `,
    ).rejects.toThrow(/decision is required for this operation buyoff/i);

    const fabricatedDecisionId = randomUUID();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          INSERT INTO "mes2_authorization_decisions" (
            "mes2_authorization_decision_id", "organization_id", "project_id", "person_id",
            "purpose", "operation_kind", "traveler_revision_operation_id",
            "operation_instance_id", "buyoff_role", "as_of", "authorized", "refusal_code",
            "refusal_message", "qualification_ids", "deputy_delegation_id", "requirement_ids",
            "actor_person_id", "actor_session_id", "idempotency_key", "request_fingerprint"
          )
          SELECT
            ${fabricatedDecisionId}::uuid, source."organization_id", source."project_id",
            source."person_id", source."purpose", source."operation_kind",
            source."traveler_revision_operation_id", source."operation_instance_id",
            source."buyoff_role", source."as_of", source."authorized", source."refusal_code",
            source."refusal_message", '{}'::uuid[], source."deputy_delegation_id", '{}'::uuid[],
            source."actor_person_id", source."actor_session_id",
            ${`mes2-fabricated-${marker}`}, source."request_fingerprint"
          FROM "mes2_authorization_decisions" source
          WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
            AND source."mes2_authorization_decision_id" = ${authorizedDecisionId}::uuid
        `;
        await transaction.$executeRaw`
          INSERT INTO "mes_operation_start_checks" (
            "mes_operation_start_check_id", "organization_id", "project_id",
            "operation_instance_id", "competency_authorization_decision_id", "person_id",
            "session_id", "terminal_id", "expected_revision_id", "traveler_revision_current",
            "marking_known", "equipment_json", "fixture_json", "metrology_json", "status",
            "commit_time", "visibility_json"
          )
          SELECT
            ${randomUUID()}::uuid, source."organization_id", source."project_id",
            ${requiredOperation.id}::uuid, ${fabricatedDecisionId}::uuid, source."person_id",
            source."session_id", source."terminal_id", source."expected_revision_id",
            source."traveler_revision_current", source."marking_known", source."equipment_json",
            source."fixture_json", source."metrology_json", source."status", CURRENT_TIMESTAMP,
            source."visibility_json"
          FROM "mes_operation_start_checks" source
          WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
            AND source."mes_operation_start_check_id" = ${startCheck.id}::uuid
        `;
      }),
    ).rejects.toThrow(/invalid execution reference arrays/i);

    expect(
      await prisma.mes2OperationCompetencyRequirement.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          travelerRevisionOperationId: fallbackOperation.revisionOperationId,
        },
      }),
    ).toBe(0);
    expect(fallbackStartCheck).toMatchObject({
      operationInstanceId: fallbackOperation.id,
      competencyAuthorizationDecisionId: null,
    });
    const fallbackStartAudit = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.execution.start',
        objectType: 'MesOperationStartCheck',
        objectId: fallbackStartCheck.id,
      },
    });
    expect(fallbackStartAudit.transactionId).toBe(fallbackStartCheck.transactionId);

    const revokedDelegation = await command(
      quality,
      `/mes/competency/delegations/${delegationId}/revoke`,
      'POST',
      {
        revokedAt: new Date().toISOString(),
        rationale: 'Synthetic revocation proves stale deputy authority fails closed.',
      },
      `mes2-delegation-revoke-${marker}`,
    );
    expect(revokedDelegation.status).toBe(201);
    const revokedDeputyAuthorization = await command(
      quality,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: quality.principal.personId,
        purpose: 'ASSIGNMENT_PREVIEW',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
        actingAsDeputyForPersonId: operator.principal.personId,
      },
      `mes2-deputy-revoked-${marker}`,
    );
    expect(revokedDeputyAuthorization.status).toBe(201);
    expect(revokedDeputyAuthorization.json).toMatchObject({
      authorized: false,
      refusalCode: 'DEPUTY_REVOKED',
    });

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT set_config('forgeops.mes2_projection', 'on', true)`;
        await transaction.$executeRaw`UPDATE "mes2_person_qualifications" SET "status" = 'SUSPENDED'::mes2_qualification_status WHERE "mes2_person_qualification_id" = ${qualificationId}::uuid`;
      }),
    ).rejects.toThrow(/lifecycle|MES2/i);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT set_config('forgeops.mes2_projection', 'on', true)`;
        await transaction.$executeRaw`
          INSERT INTO "mes2_qualification_lifecycle_events" (
            "mes2_qualification_lifecycle_event_id", "organization_id", "project_id",
            "qualification_id", "action", "effective_at", "rationale",
            "authority_person_id", "authority_session_id"
          ) VALUES (
            ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
            ${SYNTHETIC_PROJECT_ID}::uuid, ${qualificationId}::uuid,
            'SUSPEND'::mes2_lifecycle_action, CURRENT_TIMESTAMP,
            'Forged lifecycle row without its atomic ActivityEvent',
            ${quality.principal.personId}::uuid, ${quality.principal.sessionId}::uuid
          )
        `;
        await transaction.$executeRaw`UPDATE "mes2_person_qualifications" SET "status" = 'SUSPENDED'::mes2_qualification_status WHERE "mes2_person_qualification_id" = ${qualificationId}::uuid`;
      }),
    ).rejects.toThrow(/ActivityEvent|audit|atomic/i);

    const suspensionAt = new Date().toISOString();
    const suspensionRace = await Promise.all([
      command(
        quality,
        `/mes/competency/qualifications/${qualificationId}/lifecycle`,
        'POST',
        {
          action: 'SUSPEND',
          effectiveAt: suspensionAt,
          rationale: 'Synthetic suspension race winner.',
        },
        `mes2-suspend-a-${marker}`,
      ),
      command(
        quality,
        `/mes/competency/qualifications/${qualificationId}/lifecycle`,
        'POST',
        {
          action: 'SUSPEND',
          effectiveAt: suspensionAt,
          rationale: 'Synthetic suspension race loser must fail closed.',
        },
        `mes2-suspend-b-${marker}`,
      ),
    ]);
    expect(suspensionRace.map((response) => response.status).sort()).toEqual([201, 409]);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes_operation_start_checks" (
          "mes_operation_start_check_id", "organization_id", "project_id",
          "operation_instance_id", "competency_authorization_decision_id", "person_id",
          "session_id", "terminal_id", "expected_revision_id", "traveler_revision_current",
          "marking_known", "equipment_json", "fixture_json", "metrology_json", "status",
          "commit_time", "visibility_json"
        )
        SELECT
          ${randomUUID()}::uuid, source."organization_id", source."project_id",
          ${requiredOperation.id}::uuid, ${authorizedDecisionId}::uuid, source."person_id",
          source."session_id", source."terminal_id", source."expected_revision_id",
          source."traveler_revision_current", source."marking_known", source."equipment_json",
          source."fixture_json", source."metrology_json", source."status", CURRENT_TIMESTAMP,
          source."visibility_json"
        FROM "mes_operation_start_checks" source
        WHERE source."organization_id" = ${SYNTHETIC_ORGANIZATION_ID}::uuid
          AND source."mes_operation_start_check_id" = ${startCheck.id}::uuid
      `,
    ).rejects.toThrow(/qualification.*no longer current/i);

    const refused = await command(
      operator,
      '/mes/competency/authorize',
      'POST',
      {
        projectId: SYNTHETIC_PROJECT_ID,
        personId: MES2_PUMP_COVER_IDS.operatorPersonId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: revisionOperation.id,
      },
      `mes2-authz-suspended-${marker}`,
    );
    expect(refused.status).toBe(201);
    expect(refused.json).toMatchObject({
      authorized: false,
      refusalCode: 'QUALIFICATION_SUSPENDED',
    });

    const secondInstance = await createIsolatedExecutionTraveler({
      store: app.get(PrismaMesTravelerStore),
      revisionId: releasedRevisionId,
      actorPersonId: quality.principal.personId,
      actorSessionId: quality.principal.sessionId,
      marker: `MES2-${marker}-B`,
    });
    const staleExecution = await command(
      operator,
      `/mes/instances/${secondInstance.id}/operations/1/start`,
      'POST',
      startBody(releasedRevisionId),
      `mes2-start-suspended-${marker}`,
    );
    expect(staleExecution.status).toBe(409);
    expect(staleExecution.json).toMatchObject({
      details: { code: 'QUALIFICATION_SUSPENDED' },
    });

    const foreign = await command(
      quality,
      '/mes/competency/scopes',
      'POST',
      {
        projectId: MES0_FOREIGN_PROJECT_ID,
        displayId: `SCOPE-FOREIGN-${marker}`,
        name: 'Foreign scope',
      },
      `mes2-foreign-${marker}`,
    );
    expect(foreign.status).toBeGreaterThanOrEqual(400);

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "mes2_skills" SET "name" = 'tampered' WHERE "organization_id" = $1::uuid AND "mes2_skill_id" = $2::uuid`,
        SYNTHETIC_ORGANIZATION_ID,
        skillId,
      ),
    ).rejects.toThrow(/immutable|append-only|MES2/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "mes2_qualification_scopes" (
          "mes2_qualification_scope_id", "organization_id", "project_id", "display_id", "name",
          "visibility_json", "created_by_person_id", "created_by_session_id"
        ) VALUES (
          ${randomUUID()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${MES0_FOREIGN_PROJECT_ID}::uuid, ${`SQL-FOREIGN-${marker}`}, 'Foreign SQL scope',
          ${JSON.stringify(MES4A_SYNTHETIC_VISIBILITY)}::jsonb,
          ${quality.principal.personId}::uuid, ${quality.principal.sessionId}::uuid
        )
      `,
    ).rejects.toThrow();

    const skillRow = await prisma.mes2Skill.findUniqueOrThrow({ where: { id: skillId } });
    const skillAudit = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'mes.competency.manage',
        objectType: 'Mes2Skill',
        objectId: skillId,
      },
    });
    expect(skillAudit.transactionId).toBe(skillRow.transactionId);
    expect(skillAudit.actorPersonId).toBe(quality.principal.personId);
    expect(skillAudit.actorSessionId).toBe(quality.principal.sessionId);

    const lifecycleEvent = await prisma.mes2QualificationLifecycleEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        qualificationId,
        action: 'SUSPEND',
      },
      orderBy: { createdAt: 'desc' },
    });
    const lifecycleAudit = await prisma.activityEvent.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'Mes2QualificationLifecycleEvent',
        objectId: lifecycleEvent.id,
      },
    });
    expect(lifecycleAudit.transactionId).toBe(lifecycleEvent.transactionId);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "mes2_skills" WHERE "organization_id" = $1::uuid AND "mes2_skill_id" = $2::uuid`,
        SYNTHETIC_ORGANIZATION_ID,
        skillId,
      ),
    ).rejects.toThrow(/immutable|append-only|MES2/i);

    const matrix = await command(
      quality,
      `/mes/competency/matrix?projectId=${SYNTHETIC_PROJECT_ID}`,
      'GET',
    );
    expect(matrix.status).toBe(200);
    expect(Array.isArray((matrix.json as { rows: unknown[] }).rows)).toBe(true);
    expect((matrix.json as { rows: { personId: string; blocked: boolean }[] }).rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ personId: operator.principal.personId, blocked: true }),
      ]),
    );

    const foreignPersonId = randomUUID();
    const foreignPersonEmail = `mes2-foreign-${foreignPersonId}@synthetic.invalid`;
    if (
      !(await prisma.organization.findUnique({
        where: { id: MES0_FOREIGN_ORGANIZATION_ID },
      }))
    ) {
      await prisma.organization.create({
        data: {
          id: MES0_FOREIGN_ORGANIZATION_ID,
          legalName: 'Synthetic MES2 foreign organization',
          displayName: 'Synthetic MES2 foreign organization',
          status: 'ACTIVE',
          timezone: 'UTC',
          dataRetentionPolicy: { fixture: true },
          securityConfiguration: { fixture: true, controlledDataAdmitted: false },
        },
      });
    }
    await prisma.person.create({
      data: {
        id: foreignPersonId,
        organizationId: MES0_FOREIGN_ORGANIZATION_ID,
        displayName: 'Synthetic MES2 foreign qualified-person fixture',
        email: foreignPersonEmail,
        normalizedEmail: foreignPersonEmail,
        skillsAndQualifications: { fixture: true, classification: 'FOREIGN_TENANT' },
        availabilityRules: { fixture: true },
      },
    });
    const [foreignPersonRead, missingPersonRead] = await Promise.all([
      command(quality, `/mes/competency/people/${foreignPersonId}`, 'GET'),
      command(quality, `/mes/competency/people/${randomUUID()}`, 'GET'),
    ]);
    expect(foreignPersonRead.status).toBe(404);
    expect(missingPersonRead.status).toBe(404);
    expect(foreignPersonRead.json).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'The person was not found.',
    });
    expect(missingPersonRead.json).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'The person was not found.',
    });
    expect(JSON.stringify(foreignPersonRead.json)).not.toContain(foreignPersonId);
    expect(JSON.stringify(foreignPersonRead.json)).not.toContain(foreignPersonEmail);

    const person = await command(
      quality,
      `/mes/competency/people/${MES2_PUMP_COVER_IDS.operatorPersonId}`,
      'GET',
    );
    expect(person.status).toBe(200);
    expect(
      (person.json as { qualifications: { id: string }[] }).qualifications.map((row) => row.id),
    ).toContain(qualificationId);
    expect(MES0_FOREIGN_ORGANIZATION_ID).not.toEqual(SYNTHETIC_ORGANIZATION_ID);
    expect(hashCanonicalJson({ marker })).toMatch(/^[0-9a-f]{64}$/);
  }, 120_000);
});
