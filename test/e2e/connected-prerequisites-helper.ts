// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import {
  AuthenticatedPrincipalSchema,
  MES0_DISPLAY,
  MES2A_DISPLAY,
  MES2A_SYNTHETIC_VISIBILITY,
  Mes1ReceiptDetailSchema,
  Mes2AuthorizationDecisionSchema,
  Mes2LifecycleEventSchema,
  Mes2PersonQualificationSchema,
  Mes2aOperationReadinessSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  hashCanonicalJson,
} from '@forgeops/shared';
import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

// The documented API build is required: Playwright cannot transform Nest parameter decorators.
// Load that exact compiled implementation while retaining its source-derived TypeScript contract.
const apiRequire = createRequire(resolve(__dirname, '../../apps/api/package.json'));
const { AuditService, SYSTEM_AUDIT_CLOCK, UUID_V7_AUDIT_ID_FACTORY } = apiRequire(
  './dist/audit/audit.service.js',
) as typeof import('../../apps/api/src/audit/audit.service');

async function command<T>(page: Page, path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(`${e2eApiOrigin}/api/v1${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { origin: e2eWebOrigin, 'idempotency-key': `connected-prerequisite-${randomUUID()}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBe(true);
  return response.json() as Promise<T>;
}

interface SourceEvidence {
  projectId: string;
  documentRevisionId: string;
  evidenceRecordId: string;
  contentSha256: string;
  runId: string;
}

const instant = (offset: number) => new Date(Date.now() + offset).toISOString();
const day = 86_400_000;

export async function prepareConnectedCompetency(
  quality: Page,
  operator: Page,
  source: SourceEvidence,
  travelerRevisionId: string,
) {
  const prisma = new PrismaService();
  let revisionOperationId: string;
  try {
    const operations = await prisma.travelerRevisionOperation.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: source.projectId,
        revisionId: travelerRevisionId,
      },
    });
    expect(operations).toHaveLength(1);
    revisionOperationId = operations[0]!.id;
  } finally {
    await prisma.$disconnect();
  }
  const skill = await command<{ id: string }>(quality, '/mes/competency/skills', {
    displayId: `SKL-SYN-CONNECTED-${source.runId}`,
    name: 'Synthetic connected inspection skill',
    description: 'Synthetic software demonstration only; no physical qualification is claimed.',
  });
  const scope = await command<{ id: string }>(quality, '/mes/competency/scopes', {
    projectId: source.projectId,
    displayId: `SCOPE-SYN-CONNECTED-${source.runId}`,
    name: 'Synthetic connected inspection scope',
  });
  const revision = await command<{ id: string }>(
    quality,
    `/mes/competency/scopes/${scope.id}/revisions`,
    {
      operationKinds: ['INSPECTION'],
      processFamily: 'Synthetic generic inspection',
      buyoffRoles: ['OPERATOR', 'INSPECTOR'],
      skillIds: [skill.id],
      certificationIds: [],
      requiresEvidence: true,
      effectiveAt: instant(-2 * day),
    },
  );
  const requirements = [];
  for (const boundary of [
    { purpose: 'EXECUTION_START' },
    { purpose: 'BUYOFF', buyoffRole: 'OPERATOR' },
    { purpose: 'BUYOFF', buyoffRole: 'INSPECTOR' },
  ] as const) {
    requirements.push(
      await command<{ id: string }>(
        quality,
        `/mes/competency/operations/${revisionOperationId}/requirements`,
        {
          projectId: source.projectId,
          operationKind: 'INSPECTION',
          ...boundary,
          requiredScopeRevisionIds: [revision.id],
          allowDeputy: false,
          independenceRequired: true,
        },
      ),
    );
  }
  const qualifications = [];
  for (const person of [
    SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR,
    SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER,
  ]) {
    qualifications.push(
      Mes2PersonQualificationSchema.parse(
        await command(quality, '/mes/competency/qualifications', {
          projectId: source.projectId,
          personId: person.personId,
          scopeRevisionId: revision.id,
          skillId: skill.id,
          effectiveAt: instant(-2 * day),
          expiresAt: instant(day),
          evidenceRequired: true,
        }),
      ),
    );
  }
  const authorize = async () =>
    Mes2AuthorizationDecisionSchema.parse(
      await command(operator, '/mes/competency/authorize', {
        projectId: source.projectId,
        personId: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
        purpose: 'EXECUTION_START',
        operationKind: 'INSPECTION',
        travelerRevisionOperationId: revisionOperationId,
      }),
    );
  const missingEvidence = await authorize();
  expect(missingEvidence).toMatchObject({ authorized: false, refusalCode: 'EVIDENCE_REQUIRED' });
  const boundEvidence = [];
  for (const qualification of qualifications) {
    boundEvidence.push(
      await command<{ id: string }>(
        quality,
        `/mes/competency/qualifications/${qualification.id}/evidence`,
        {
          evidenceRecordId: source.evidenceRecordId,
          contentDigestSha256: source.contentSha256,
        },
      ),
    );
  }
  const operatorQualification = qualifications.find(
    (row) => row.personId === SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
  )!;
  const expiredAt = instant(-day);
  const expiryResult = await command<{ qualification: unknown; event: unknown }>(
    quality,
    `/mes/competency/qualifications/${operatorQualification.id}/lifecycle`,
    {
      action: 'CORRECT_EXPIRY',
      effectiveAt: instant(0),
      correctedExpiresAt: expiredAt,
      rationale:
        'Synthetic expiry challenge: retain this explicit expired prerequisite and prove authorization refuses it.',
    },
  );
  const expiryEvent = Mes2LifecycleEventSchema.parse(expiryResult.event);
  expect(expiryEvent).toMatchObject({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: source.projectId,
    qualificationId: operatorQualification.id,
    action: 'CORRECT_EXPIRY',
    correctedExpiresAt: expiredAt,
  });
  expect(Mes2PersonQualificationSchema.parse(expiryResult.qualification)).toMatchObject({
    id: operatorQualification.id,
    expiresAt: expiredAt,
  });
  const expired = await authorize();
  expect(expired).toMatchObject({ authorized: false, refusalCode: 'QUALIFICATION_EXPIRED' });
  const correctedExpiresAt = instant(day);
  const correctionResult = await command<{ qualification: unknown; event: unknown }>(
    quality,
    `/mes/competency/qualifications/${operatorQualification.id}/lifecycle`,
    {
      action: 'CORRECT_EXPIRY',
      effectiveAt: instant(0),
      correctedExpiresAt,
      rationale:
        'Synthetic expiry correction after the refused demonstration attempt; append history rather than rewriting authority.',
    },
  );
  const correction = Mes2LifecycleEventSchema.parse(correctionResult.event);
  expect(correction).toMatchObject({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: source.projectId,
    qualificationId: operatorQualification.id,
    action: 'CORRECT_EXPIRY',
    correctedExpiresAt,
  });
  expect(correction.id).not.toBe(expiryEvent.id);
  expect(Mes2PersonQualificationSchema.parse(correctionResult.qualification)).toMatchObject({
    id: operatorQualification.id,
    expiresAt: correctedExpiresAt,
  });
  const authorized = await authorize();
  expect(authorized).toMatchObject({
    authorized: true,
    refusalCode: null,
    qualificationIds: [operatorQualification.id],
    requirementIds: [requirements[0]!.id],
  });
  const currentQualifications = [];
  for (const qualification of qualifications) {
    const current = await command<{ qualifications: unknown[] }>(
      quality,
      `/mes/competency/people/${qualification.personId}`,
    );
    const retained = current.qualifications
      .map((row) => Mes2PersonQualificationSchema.parse(row))
      .find((row) => row.id === qualification.id);
    expect(retained).toMatchObject({
      id: qualification.id,
      status: 'ACTIVE',
      evidenceSatisfied: true,
    });
    if (!retained) throw new Error('The exact current qualification must remain readable.');
    currentQualifications.push(retained);
  }
  return {
    skillId: skill.id,
    scopeId: scope.id,
    scopeRevisionId: revision.id,
    revisionOperationId,
    qualifications: currentQualifications,
    requirementIds: requirements.map((row) => row.id),
    boundEvidenceIds: boundEvidence.map((row) => row.id),
    missingEvidenceDecision: missingEvidence,
    expiredDecision: expired,
    expiryEventId: expiryEvent.id,
    correctionEventId: correction.id,
    authorizedDecision: authorized,
  };
}

export async function releaseConnectedMaterial(
  quality: Page,
  operator: Page,
  source: SourceEvidence,
  input: { lotId: string; travelerInstanceId: string },
) {
  const authority = 'Synthetic authenticated connected quality review';
  const supplier = await command<{ id: string }>(
    quality,
    `/mes/projects/${source.projectId}/suppliers`,
    {
      displayId: `SUP-SYN-CONNECTED-${source.runId}`,
      legalName: 'Synthetic connected material supplier',
      siteName: 'Synthetic local verification site',
      initialState: 'CANDIDATE',
      markingKnown: true,
    },
  );
  await command(quality, `/mes/suppliers/${supplier.id}/transitions`, {
    toState: 'APPROVED',
    rationale: 'Synthetic software fixture supplier approval only.',
    authority,
  });
  const scope = await command<{ id: string }>(quality, `/mes/suppliers/${supplier.id}/scopes`, {
    displayId: `SCOPE-SYN-MATERIAL-${source.runId}`,
    commodity: 'POWDER_FEEDSTOCK',
    processFamily: 'INSPECTION',
    conditions: 'Synthetic material admission for generic inspection; no process qualification.',
    effectiveAt: instant(-day),
    expiresAt: instant(day),
    authority,
    activate: true,
  });
  const po = await command<{ id: string }>(
    quality,
    `/mes/projects/${source.projectId}/receiving/po-refs`,
    {
      displayId: `PO-SYN-CONNECTED-${source.runId}`,
      sourceSystem: 'SYNTHETIC_FAKE_ERP',
      externalPoId: `EXT-SYN-${source.runId}`,
      externalRevision: 'A',
      supplierId: supplier.id,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'INSPECTION',
      syncStatus: 'CURRENT',
      observedAt: instant(0),
      markingKnown: true,
      erpInventoryMutation: false,
    },
  );
  const receipt = await command<{ id: string }>(
    operator,
    `/mes/projects/${source.projectId}/receiving/receipts`,
    {
      displayId: `RCV-SYN-CONNECTED-${source.runId}`,
      supplierId: supplier.id,
      scopeId: scope.id,
      purchaseOrderRefId: po.id,
      feedstockLotId: input.lotId,
      travelerInstanceId: input.travelerInstanceId,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'INSPECTION',
      receivedQuantity: 10,
      quantityUnit: 'g',
      receivedAt: instant(0),
      markingKnown: true,
      erpInventoryMutation: false,
    },
  );
  const identityBody = {
    identityKind: 'LOT_CONTROLLED',
    displayId: `SYNTHETIC-TRACE-LOT-${source.runId}`,
    quantityUnit: 'g',
    issuedQuantity: 10,
    feedstockLotId: input.lotId,
    markingKnown: true,
  };
  const blocked = await operator.request.post(
    `${e2eApiOrigin}/api/v1/mes/projects/${source.projectId}/genealogy/identities`,
    {
      headers: { origin: e2eWebOrigin, 'idempotency-key': `connected-unreleased-${source.runId}` },
      data: identityBody,
    },
  );
  expect(blocked.status(), await blocked.text()).toBe(409);
  expect(await blocked.json()).toMatchObject({ details: { code: 'RECEIPT_NOT_RELEASED' } });
  const certificateDetail = Mes1ReceiptDetailSchema.parse(
    await command(quality, `/mes/receiving/receipts/${receipt.id}/certificates`, {
      displayId: `COC-SYN-CONNECTED-${source.runId}`,
      certificateType: 'COC',
      state: 'ACCEPTED',
      evidenceRecordId: source.evidenceRecordId,
      documentRevisionId: source.documentRevisionId,
      evidenceDigestSha256: source.contentSha256,
      rationale: 'Synthetic exact-source-bound certificate review.',
      authority,
    }),
  );
  expect(certificateDetail.receipt.id).toBe(receipt.id);
  expect(certificateDetail.certificates).toHaveLength(1);
  const certificate = certificateDetail.certificates[0]!;
  expect(certificate).toMatchObject({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: source.projectId,
    receiptId: receipt.id,
    state: 'ACCEPTED',
    evidenceRecordId: source.evidenceRecordId,
    documentRevisionId: source.documentRevisionId,
    evidenceDigestSha256: source.contentSha256,
  });
  const inspectionDetail = Mes1ReceiptDetailSchema.parse(
    await command(quality, `/mes/receiving/receipts/${receipt.id}/inspections`, {
      displayId: `II-SYN-CONNECTED-${source.runId}`,
      disposition: 'PASS',
      evidenceRecordId: source.evidenceRecordId,
      evidenceDigestSha256: source.contentSha256,
      resultsSummary:
        'Synthetic receiving inspection attestation; no physical inspection is claimed.',
    }),
  );
  expect(inspectionDetail.receipt.id).toBe(receipt.id);
  expect(inspectionDetail.inspections).toHaveLength(1);
  const inspection = inspectionDetail.inspections[0]!;
  expect(inspection).toMatchObject({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: source.projectId,
    receiptId: receipt.id,
    disposition: 'PASS',
    evidenceRecordId: source.evidenceRecordId,
    evidenceDigestSha256: source.contentSha256,
  });
  expect(inspectionDetail.certificates).toEqual(certificateDetail.certificates);
  const release = Mes1ReceiptDetailSchema.parse(
    await command(quality, `/mes/receiving/receipts/${receipt.id}/release`, {
      displayId: `REL-SYN-CONNECTED-${source.runId}`,
      disposition: 'AUTHORIZED_RELEASE',
      authority,
      rationale: 'Synthetic quality release of this exact lot and traveler receipt.',
      observedAt: instant(0),
    }),
  );
  expect(release.receipt).toMatchObject({
    id: receipt.id,
    state: 'RELEASED',
    feedstockLotId: input.lotId,
    travelerInstanceId: input.travelerInstanceId,
  });
  expect(release.releases).toHaveLength(1);
  expect(release.releases[0]!.approvalSnapshot).toMatchObject({
    supplierId: supplier.id,
    feedstockLotId: input.lotId,
    travelerInstanceId: input.travelerInstanceId,
    certificateState: 'ACCEPTED',
    inspectionDisposition: 'PASS',
    erpInventoryMutation: false,
  });
  expect(release.releases[0]!.approvalSnapshotSha256).toBe(
    hashCanonicalJson(release.releases[0]!.approvalSnapshot),
  );
  const identity = await command<{ id: string }>(
    operator,
    `/mes/projects/${source.projectId}/genealogy/identities`,
    identityBody,
  );
  const prisma = new PrismaService();
  try {
    expect(
      await prisma.mes5GenealogyIdentity.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: source.projectId,
          feedstockLotId: input.lotId,
        },
      }),
    ).toBe(1);
  } finally {
    await prisma.$disconnect();
  }
  return {
    supplierId: supplier.id,
    scopeId: scope.id,
    purchaseOrderId: po.id,
    receiptId: receipt.id,
    certificateId: certificate.id,
    inspectionId: inspection.id,
    materialRelease: release.releases[0]!,
    identityId: identity.id,
    blockedUnreleasedAdmission: { status: 409, code: 'RECEIPT_NOT_RELEASED' },
  };
}

/** Only CANDIDATE identity metadata is bootstrapped; its actual creation audit is retained. */
export async function prepareConnectedEquipment(
  quality: Page,
  source: SourceEvidence,
  travelerInstanceId: string,
) {
  expect(process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE']).toBe('true');
  const principal = AuthenticatedPrincipalSchema.parse(await command(quality, '/auth/me'));
  expect(principal.organizationId).toBe(SYNTHETIC_ORGANIZATION_ID);
  expect(principal.personId).toBe(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId);
  const fixtureId = randomUUID();
  const instrumentId = randomUUID();
  const prisma = new PrismaService();
  const audit = new AuditService(SYSTEM_AUDIT_CLOCK, UUID_V7_AUDIT_ID_FACTORY);
  const creationAuditIds: string[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      const session = await tx.authSession.findUniqueOrThrow({
        where: { id: principal.sessionId! },
      });
      expect(session).toMatchObject({
        organizationId: principal.organizationId,
        personId: principal.personId,
        revokedAt: null,
      });
      expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
      const common = {
        organizationId: principal.organizationId,
        projectId: source.projectId,
        lifecycleState: 'CANDIDATE' as const,
        visibilityJson: MES2A_SYNTHETIC_VISIBILITY,
        createdByPersonId: principal.personId,
        createdBySessionId: principal.sessionId!,
      };
      await tx.mes2aFixtureAsset.create({
        data: {
          ...common,
          id: fixtureId,
          displayId: MES0_DISPLAY.fixture,
          name: 'Synthetic connected candidate fixture',
          revision: 'A',
          setupInstructions:
            'Synthetic identity metadata only; qualification and activation are pending.',
          applicableOperationKinds: ['INSPECTION'],
          torqueOrientationSensitive: false,
          idempotencyKey: `connected-bootstrap-fixture-${source.runId}`,
        },
      });
      await tx.mes2aMetrologyAsset.create({
        data: {
          ...common,
          id: instrumentId,
          displayId: MES0_DISPLAY.instrument,
          name: 'Synthetic connected candidate metrology',
          units: 'kPa',
          resolution: null,
          uncertainty: null,
          currentMethodRevisionId: null,
          idempotencyKey: `connected-bootstrap-metrology-${source.runId}`,
        },
      });
      for (const [objectType, objectId] of [
        ['Mes2aFixtureAsset', fixtureId],
        ['Mes2aMetrologyAsset', instrumentId],
      ] as const) {
        const event = await audit.record(tx, {
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
          action: 'mes.equipment.manage',
          objectType,
          objectId,
          summary:
            'Created CANDIDATE identity metadata for the explicitly synthetic connected test bootstrap.',
          details: {
            syntheticFixtureBootstrap: true,
            projectId: source.projectId,
            lifecycleState: 'CANDIDATE',
            limitation:
              'No public fixture/metrology master-create endpoint; no qualification, calibration, method, approval or readiness authority seeded.',
          },
        });
        creationAuditIds.push(event.id);
      }
    });
    for (const [model, id] of [
      ['fixture', fixtureId],
      ['metrology', instrumentId],
    ] as const) {
      const row =
        model === 'fixture'
          ? await prisma.mes2aFixtureAsset.findUniqueOrThrow({ where: { id } })
          : await prisma.mes2aMetrologyAsset.findUniqueOrThrow({ where: { id } });
      expect(row.lifecycleState).toBe('CANDIDATE');
      expect(
        await prisma.activityEvent.count({
          where: {
            objectId: id,
            transactionId: row.transactionId,
            actorPersonId: principal.personId,
            actorSessionId: principal.sessionId,
          },
        }),
      ).toBe(1);
    }
  } finally {
    await prisma.$disconnect();
  }
  const equipment = await command<{ id: string }>(
    quality,
    `/mes/equipment/assets?projectId=${source.projectId}`,
    {
      displayId: MES0_DISPLAY.equipment,
      name: 'Synthetic connected equipment',
      location: 'Synthetic local site',
      ownerPersonId: principal.personId,
      lifecycleState: 'CANDIDATE',
      configurationRevision: 'A',
      effectiveFrom: instant(-day),
    },
  );
  const evaluate = async () =>
    Mes2aOperationReadinessSchema.parse(
      await command(quality, `/mes/equipment/readiness/evaluate?projectId=${source.projectId}`, {
        travelerInstanceId,
        operationKind: 'INSPECTION',
        equipmentDisplayId: MES0_DISPLAY.equipment,
        fixtureDisplayId: MES0_DISPLAY.fixture,
        instrumentDisplayId: MES0_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        evaluatedAt: instant(0),
      }),
    );
  const candidateReadiness = await evaluate();
  expect(candidateReadiness.status).toBe('REFUSED');
  expect(candidateReadiness.refusals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: 'LIFECYCLE_NOT_IN_SERVICE' }),
      expect.objectContaining({ code: 'CALIBRATION_MISSING' }),
      expect.objectContaining({ code: 'QUALIFICATION_MISSING' }),
    ]),
  );
  const lifecycle = [];
  for (const id of [equipment.id, fixtureId, instrumentId]) {
    lifecycle.push(
      await command(quality, `/mes/equipment/assets/${id}/lifecycle`, {
        toState: 'IN_SERVICE',
        reason: 'Synthetic identity activation through the authenticated quality command.',
        effectiveTime: instant(0),
      }),
    );
  }
  const method = await command<{ id: string }>(
    quality,
    `/mes/equipment/methods?projectId=${source.projectId}`,
    {
      metrologyDisplayId: MES0_DISPLAY.instrument,
      displayId: MES2A_DISPLAY.method,
      methodName: 'Synthetic pressure inspection',
      revision: 'A',
      state: 'RELEASED',
      requiredQualifiers: [],
      units: 'kPa',
    },
  );
  const expiredCalibration = await command<{ id: string }>(
    quality,
    `/mes/equipment/calibrations?projectId=${source.projectId}`,
    {
      assetKind: 'METROLOGY',
      assetDisplayId: MES0_DISPLAY.instrument,
      calibratedAt: instant(-2 * day),
      expiresAt: instant(-day),
      validity: 'VALID',
      evidenceRecordIds: [source.evidenceRecordId],
    },
  );
  const expiredReadiness = await evaluate();
  expect(expiredReadiness.status).toBe('REFUSED');
  expect(expiredReadiness.refusals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: 'CALIBRATION_EXPIRED',
        assetDisplayId: MES0_DISPLAY.instrument,
      }),
    ]),
  );
  const calibrations = [];
  for (const [assetKind, assetDisplayId] of [
    ['EQUIPMENT', MES0_DISPLAY.equipment],
    ['METROLOGY', MES0_DISPLAY.instrument],
  ] as const) {
    calibrations.push(
      await command<{ id: string }>(
        quality,
        `/mes/equipment/calibrations?projectId=${source.projectId}`,
        {
          assetKind,
          assetDisplayId,
          calibratedAt: instant(-60_000),
          expiresAt: instant(day),
          validity: 'VALID',
          evidenceRecordIds: [source.evidenceRecordId],
        },
      ),
    );
  }
  const qualification = await command<{ id: string }>(
    quality,
    `/mes/equipment/qualifications?projectId=${source.projectId}`,
    {
      assetKind: 'FIXTURE',
      assetDisplayId: MES0_DISPLAY.fixture,
      status: 'QUALIFIED',
      qualifiedAt: instant(-60_000),
      expiresAt: instant(day),
      evidenceRecordIds: [source.evidenceRecordId],
    },
  );
  const readiness = await evaluate();
  expect(readiness.status).toBe('PASS');
  expect(readiness.refusals).toEqual([]);
  expect(readiness.travelerInstanceId).toBe(travelerInstanceId);
  return {
    equipmentId: equipment.id,
    fixtureId,
    instrumentId,
    methodId: method.id,
    bootstrap: {
      kind: 'CANDIDATE_IDENTITY_METADATA_ONLY',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      creationAuditIds,
      missingPublicCreateEndpoints: ['FIXTURE', 'METROLOGY'],
    },
    candidateReadiness,
    lifecycle,
    expiredCalibrationId: expiredCalibration.id,
    expiredReadiness,
    calibrationIds: calibrations.map((row) => row.id),
    qualificationId: qualification.id,
    readiness,
  };
}

export async function assertConnectedOperationPrerequisites(
  operationInstanceId: string,
  competency: Awaited<ReturnType<typeof prepareConnectedCompetency>>,
  expectedPeople: {
    operator: { personId: string; sessionId: string };
    quality: { personId: string; sessionId: string };
  },
) {
  const prisma = new PrismaService();
  try {
    const startChecks = await prisma.mesOperationStartCheck.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
    });
    expect(startChecks).toHaveLength(1);
    expect(startChecks[0]!.equipmentJson).toMatchObject({ equipmentId: MES0_DISPLAY.equipment });
    expect(startChecks[0]!.fixtureJson).toMatchObject({ fixtureId: MES0_DISPLAY.fixture });
    expect(startChecks[0]!.metrologyJson).toMatchObject({ instrumentId: MES0_DISPLAY.instrument });
    const buyoffs = await prisma.mesOperationBuyoff.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
    });
    expect(buyoffs).toHaveLength(2);
    const bound = [
      {
        id: startChecks[0]!.competencyAuthorizationDecisionId,
        purpose: 'EXECUTION_START',
        person: expectedPeople.operator,
        role: null,
      },
      ...buyoffs.map((row) => ({
        id: row.competencyAuthorizationDecisionId,
        purpose: 'BUYOFF',
        person: row.role === 'OPERATOR' ? expectedPeople.operator : expectedPeople.quality,
        role: row.role,
      })),
    ];
    const decisions = [];
    for (const item of bound) {
      expect(item.id, 'Mastered start and buyoffs must retain competency decisions').toBeTruthy();
      const decision = await prisma.mes2AuthorizationDecision.findUniqueOrThrow({
        where: { id: item.id! },
      });
      expect(decision).toMatchObject({
        authorized: true,
        purpose: item.purpose,
        buyoffRole: item.role,
        personId: item.person.personId,
        actorPersonId: item.person.personId,
        actorSessionId: item.person.sessionId,
        travelerRevisionOperationId: competency.revisionOperationId,
      });
      expect(decision.qualificationIds).toEqual([
        competency.qualifications.find((row) => row.personId === item.person.personId)!.id,
      ]);
      expect(decision.requirementIds).toHaveLength(1);
      expect(competency.requirementIds).toContain(decision.requirementIds[0]);
      const audit = await prisma.activityEvent.findMany({
        where: { objectId: decision.id, transactionId: decision.transactionId },
      });
      expect(audit.length).toBeGreaterThan(0);
      decisions.push({
        id: decision.id,
        purpose: decision.purpose,
        buyoffRole: decision.buyoffRole,
        personId: decision.personId,
        sessionId: decision.actorSessionId,
        qualificationIds: decision.qualificationIds,
        requirementIds: decision.requirementIds,
        auditIds: audit.map((row) => row.id),
      });
    }
    return { operationInstanceId, startCheckId: startChecks[0]!.id, decisions };
  } finally {
    await prisma.$disconnect();
  }
}
