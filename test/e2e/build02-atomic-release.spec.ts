// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import {
  BuildInitiationDraftSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type BuildInitiationDraft,
  type BuildInitiationStep,
  type BuildInitiationStepUpdateRequest,
} from '@forgeops/shared';

import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import {
  BrowserBuildCompletenessReportSchema,
  BrowserBuildInitiationReleaseRequestSchema,
  BrowserReleasedBuildReceiptSchema,
  type BrowserReleasedBuildReceipt,
} from '../../apps/web/lib/build-initiations-api-contract';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

async function authenticatedCookie(
  request: APIRequestContext,
  email: string,
): Promise<{ header: string; value: string }> {
  const response = await request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
    data: { email, password: seedPassword },
    headers: { origin: e2eWebOrigin },
  });
  expect(response.status(), `${email} login`).toBe(201);
  const header = response.headers()['set-cookie']?.split(';')[0];
  expect(header, `${email} session cookie`).toBeTruthy();
  const value = header?.split('=').slice(1).join('=');
  expect(value, `${email} session cookie value`).toBeTruthy();
  return { header: header as string, value: value as string };
}

async function installSession(context: BrowserContext, value: string): Promise<void> {
  await context.addCookies([
    {
      name: 'forgeops_session',
      value,
      url: e2eWebOrigin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

async function createReadyDraft(
  request: APIRequestContext,
  sessionCookie: string,
  runId: string,
): Promise<BuildInitiationDraft> {
  const headers = { cookie: sessionCookie, origin: e2eWebOrigin };
  const explicitUnknowns = [
    {
      path: 'product.material' as const,
      reason: 'Synthetic material selection remains controlled but unresolved.',
      resolutionOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      resolutionPlan: 'Resolve the material under the released tailoring and work-plan roots.',
    },
  ];
  const createdResponse = await request.post(`${e2eApiOrigin}/api/v1/build-initiations`, {
    data: {
      scope: {
        programId: SYNTHETIC_PROGRAM_ID,
        projectName: `Synthetic atomic BUILD-02 ${runId}`,
        projectDescription: 'Synthetic atomic release browser proof.',
        customerReference: `SYNTHETIC-CUSTOMER-${runId}`,
        contractReference: `SYNTHETIC-CONTRACT-${runId}`,
        intendedUse: 'Verify controlled project and build creation.',
        criticality: 'HIGH',
      },
      explicitUnknowns,
    },
    headers: {
      ...headers,
      'idempotency-key': `build02:e2e:atomic:create:${runId}`,
    },
  });
  expect(createdResponse.status(), 'create ready release draft').toBe(201);
  let draft = BuildInitiationDraftSchema.parse(await createdResponse.json());

  const saves: ReadonlyArray<{
    step: Exclude<BuildInitiationStep, 'SCOPE'>;
    currentStep: BuildInitiationStep;
    data: BuildInitiationStepUpdateRequest['data'];
  }> = [
    {
      step: 'PRODUCT',
      currentStep: 'CONTROLS',
      data: {
        partNumber: `SYNTHETIC-PART-${runId}`,
        revision: 'A',
        quantity: 2,
        serialLotStrategy: 'SERIALIZED',
        material: null,
        drawingReferences: [`SYNTHETIC-DRAWING-${runId}`],
        specificationReferences: [`SYNTHETIC-SPEC-${runId}`],
      },
    },
    {
      step: 'CONTROLS',
      currentStep: 'TEAM',
      data: {
        governanceClassification: 'SYNTHETIC',
        exportControlStatus: 'NOT_CONTROLLED',
        itarStatus: 'NOT_ITAR',
        qualityRegimes: ['Synthetic AS9100 verification regime'],
        retentionPolicy: 'Synthetic verification records retained for ten years.',
      },
    },
    {
      step: 'TEAM',
      currentStep: 'SOURCES',
      data: {
        responsibleEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        qualityEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        manufacturingEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        materialsEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        approverPersonIds: [SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId],
        deputyPersonIds: [SYNTHETIC_ROLE_PEOPLE.EXECUTIVE.personId],
      },
    },
    {
      step: 'SOURCES',
      currentStep: 'PROCESS',
      data: {
        plannedSources: [
          {
            kind: 'DRAWING',
            title: 'Synthetic controlled drawing',
            reference: `SYNTHETIC-DRAWING-${runId}`,
            notes: 'Synthetic fixture only.',
          },
        ],
      },
    },
    {
      step: 'PROCESS',
      currentStep: 'QUALITY',
      data: {
        routeSummary: 'Synthetic receive, plan, execute, inspect, and close route.',
        coldSprayApplicability: 'NOT_APPLICABLE',
        equipmentFamilies: [],
        outsourcedOperations: ['Synthetic outside review only'],
        integrations: ['Synthetic evidence and MES handoff'],
      },
    },
    {
      step: 'QUALITY',
      currentStep: 'REVIEW_RELEASE',
      data: {
        acceptanceBasis: 'Synthetic drawing and specification acceptance.',
        specialProcesses: ['Synthetic process review'],
        inspectionRequirements: ['Synthetic dimensional inspection'],
        ndtRequirements: ['Synthetic visual examination'],
        metrologyRequirements: ['Synthetic calibrated measurement system'],
        evidenceRequirements: ['Synthetic signed inspection evidence'],
      },
    },
    {
      step: 'REVIEW_RELEASE',
      currentStep: 'REVIEW_RELEASE',
      data: {
        reviewNotes: 'Synthetic atomic release confirmation.',
        acknowledgedUnknownPaths: ['product.material'],
      },
    },
  ];

  for (const [index, save] of saves.entries()) {
    const saveResponse = await request.put(
      `${e2eApiOrigin}/api/v1/build-initiations/${draft.id}/steps/${save.step}`,
      {
        data: {
          step: save.step,
          expectedVersion: draft.version,
          currentStep: save.currentStep,
          explicitUnknowns,
          data: save.data,
        },
        headers: {
          ...headers,
          'idempotency-key': `build02:e2e:atomic:save:${runId}:${String(index + 1)}`,
        },
      },
    );
    expect(saveResponse.status(), `save ready section ${save.step}`).toBe(200);
    draft = BuildInitiationDraftSchema.parse(await saveResponse.json());
  }
  return draft;
}

test('BUILD-02: PPM atomic release survives an ambiguous browser response and denies Engineer mutation', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const runId = Date.now().toString();
  const manager = await authenticatedCookie(
    request,
    SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  );
  const readyDraft = await createReadyDraft(request, manager.header, runId);
  expect(readyDraft).toMatchObject({
    state: 'DRAFT',
    currentStep: 'REVIEW_RELEASE',
    version: 8,
  });

  const managerContext = await browser.newContext({ baseURL: e2eWebOrigin });
  await installSession(managerContext, manager.value);
  const page = await managerContext.newPage();
  await page.goto(`/projects/builds/${readyDraft.id}`);
  await expect(
    page.getByRole('heading', { name: '8. Review and release readiness' }),
  ).toBeVisible();

  const validationResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/build-initiations/${readyDraft.id}/validate` &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Validate readiness' }).click();
  const validationResponse = await validationResponsePromise;
  expect(validationResponse.status()).toBe(200);
  const report = BrowserBuildCompletenessReportSchema.parse(await validationResponse.json());
  expect(report).toMatchObject({
    contractVersion: 1,
    buildInitiationId: readyDraft.id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    programId: SYNTHETIC_PROGRAM_ID,
    validatedVersion: 9,
    validatedByPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    readyForRelease: true,
    releaseAuthorized: true,
    completedSteps: [
      'SCOPE',
      'PRODUCT',
      'CONTROLS',
      'TEAM',
      'SOURCES',
      'PROCESS',
      'QUALITY',
      'REVIEW_RELEASE',
    ],
    explicitUnknownCount: 1,
    acknowledgedUnknownPaths: ['product.material'],
    issues: [],
  });
  await expect(page.getByRole('heading', { name: 'Release this saved build' })).toBeVisible();

  const releasePath = `/api/build-initiations/${readyDraft.id}/release`;
  const releaseKeys: string[] = [];
  let firstReceipt: BrowserReleasedBuildReceipt | undefined;
  let releaseRequestBody: unknown;
  let interceptedAttempts = 0;
  let signalFirstReleaseStarted: (() => void) | undefined;
  let continueFirstRelease: (() => void) | undefined;
  const firstReleaseStarted = new Promise<void>((resolve) => {
    signalFirstReleaseStarted = resolve;
  });
  const firstReleaseMayContinue = new Promise<void>((resolve) => {
    continueFirstRelease = resolve;
  });
  await page.route(`**${releasePath}`, async (route) => {
    interceptedAttempts += 1;
    const key = await route.request().headerValue('idempotency-key');
    expect(key).toBeTruthy();
    releaseKeys.push(key as string);
    releaseRequestBody = route.request().postDataJSON();
    if (interceptedAttempts === 1) {
      signalFirstReleaseStarted?.();
      await firstReleaseMayContinue;
      const upstream = await route.fetch();
      expect(upstream.status(), 'first release reaches the BFF and commits').toBe(200);
      firstReceipt = BrowserReleasedBuildReceiptSchema.parse(await upstream.json());
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });

  await page.getByLabel(/I confirm this exact validated version, both digests/u).check();
  await page.getByRole('button', { name: 'Release build', exact: true }).click();
  await firstReleaseStarted;
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Validate readiness' })).toBeDisabled();
  continueFirstRelease?.();
  await expect(page.getByRole('heading', { name: 'Release outcome not confirmed' })).toBeVisible();
  await expect(page.getByText(/reuse the exact release identity/u)).toBeVisible();

  const replayResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === releasePath && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Release build', exact: true }).click();
  const replayResponse = await replayResponsePromise;
  expect(replayResponse.status(), 'ambiguous retry returns immutable receipt').toBe(200);
  const receipt = BrowserReleasedBuildReceiptSchema.parse(await replayResponse.json());
  expect(firstReceipt).toEqual(receipt);
  expect(new Set(releaseKeys).size, 'browser retry reuses exact Idempotency-Key').toBe(1);
  const releaseKey = releaseKeys[0];
  if (!releaseKey) throw new Error('Expected the browser release Idempotency-Key.');
  expect(BrowserBuildInitiationReleaseRequestSchema.parse(releaseRequestBody)).toEqual({
    contractVersion: 1,
    expectedVersion: report.validatedVersion,
    draftDigestSha256: report.draftDigestSha256,
    validationDigestSha256: report.validationDigestSha256,
    acknowledgedUnknownPaths: ['product.material'],
  });

  await expect(page.getByRole('heading', { name: 'Build released' })).toBeFocused();
  await expect(page.getByText(receipt.buildId, { exact: true })).toBeVisible();
  for (const bindingId of Object.values(receipt.bindings)) {
    await expect(page.getByText(bindingId, { exact: true })).toBeVisible();
  }

  const directReplay = await request.post(
    `${e2eApiOrigin}/api/v1/build-initiations/${readyDraft.id}/release`,
    {
      data: releaseRequestBody,
      headers: {
        cookie: manager.header,
        origin: e2eWebOrigin,
        'idempotency-key': releaseKey,
      },
    },
  );
  expect(directReplay.status(), 'direct API replay is exact and idempotent').toBe(200);
  expect(BrowserReleasedBuildReceiptSchema.parse(await directReplay.json())).toEqual(receipt);

  const prisma = new PrismaService();
  let integrityBaseline:
    | {
        version: number;
        revisionCount: number;
        auditCount: number;
        idempotencyCount: number;
        receiptCount: number;
      }
    | undefined;
  try {
    const persisted = await prisma.buildInitiation.findUniqueOrThrow({
      where: { id: readyDraft.id },
    });
    expect(persisted).toMatchObject({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      programId: SYNTHETIC_PROGRAM_ID,
      state: 'RELEASED',
      version: receipt.releasedInitiationVersion,
    });
    expect(persisted.releasedAt?.toISOString()).toBe(receipt.releasedAt);

    const revisions = await prisma.buildInitiationRevision.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        buildInitiationId: readyDraft.id,
      },
      select: { version: true, state: true, transactionId: true },
      orderBy: { version: 'asc' },
    });
    expect(revisions.map(({ version }) => version)).toEqual(
      Array.from({ length: receipt.releasedInitiationVersion }, (_, index) => index + 1),
    );
    expect(revisions.at(-1)).toMatchObject({
      version: receipt.releasedInitiationVersion,
      state: 'RELEASED',
    });

    const events = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'BuildInitiation',
        objectId: readyDraft.id,
      },
      select: { action: true, transactionId: true, details: true },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    const releaseEvents = events.filter(({ action }) => action === 'build.initiation.released');
    expect(releaseEvents).toHaveLength(1);
    expect(releaseEvents[0]?.transactionId).toBe(revisions.at(-1)?.transactionId);
    expect(releaseEvents[0]?.details).toMatchObject({
      buildId: receipt.buildId,
      projectId: receipt.projectId,
      version: receipt.releasedInitiationVersion,
      draftDigestSha256: receipt.draftDigestSha256,
      validationDigestSha256: receipt.validationDigestSha256,
    });
    const buildEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'Build',
        objectId: receipt.buildId,
        action: 'build.release.created',
      },
      select: { action: true, transactionId: true },
    });
    expect(buildEvents).toEqual([
      {
        action: 'build.release.created',
        transactionId: revisions.at(-1)?.transactionId,
      },
    ]);

    const releaseIdempotency = await prisma.idempotencyRecord.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        scope: 'build.initiation.release',
        key: releaseKey,
      },
      select: { key: true, status: true, resultRef: true, resultState: true },
    });
    expect(releaseIdempotency).toEqual([
      {
        key: releaseKey,
        status: 'COMPLETED',
        resultRef: expect.any(String),
        resultState: String(receipt.releasedInitiationVersion),
      },
    ]);
    const completedReleaseIdentity = releaseIdempotency[0];
    if (!completedReleaseIdentity?.resultRef) {
      throw new Error('Expected the completed release identity to resolve an immutable receipt.');
    }

    const receiptRows = await prisma.$queryRaw<
      Array<{
        build_release_receipt_id: string;
        build_id: string;
        source_set_id: string;
        tailoring_effort_id: string;
        process_assurance_case_id: string;
        work_plan_id: string;
        traveler_draft_revision_id: string;
        acknowledged_unknowns_json: unknown;
      }>
    >`
      SELECT build_release_receipt_id, build_id, source_set_id, tailoring_effort_id,
             process_assurance_case_id, work_plan_id, traveler_draft_revision_id,
             acknowledged_unknowns_json
      FROM build_release_receipts
      WHERE organization_id = ${SYNTHETIC_ORGANIZATION_ID}::uuid
        AND build_id = ${receipt.buildId}::uuid
        AND build_initiation_id = ${readyDraft.id}::uuid
    `;
    expect(receiptRows).toEqual([
      {
        build_release_receipt_id: completedReleaseIdentity.resultRef,
        build_id: receipt.buildId,
        source_set_id: receipt.bindings.sourceSetId,
        tailoring_effort_id: receipt.bindings.tailoringEffortId,
        process_assurance_case_id: receipt.bindings.processAssuranceCaseId,
        work_plan_id: receipt.bindings.workPlanId,
        traveler_draft_revision_id: receipt.bindings.travelerDraftRevisionId,
        acknowledged_unknowns_json: ['product.material'],
      },
    ]);

    const graphCounts = await prisma.$queryRaw<
      Array<{
        build_count: bigint;
        source_set_count: bigint;
        tailoring_effort_count: bigint;
        process_assurance_case_count: bigint;
        work_plan_count: bigint;
        traveler_revision_count: bigint;
      }>
    >`
      SELECT
        (SELECT count(*) FROM builds WHERE build_id = ${receipt.buildId}::uuid) AS build_count,
        (SELECT count(*) FROM build_source_sets WHERE build_source_set_id = ${receipt.bindings.sourceSetId}::uuid) AS source_set_count,
        (SELECT count(*) FROM tailoring_efforts WHERE tailoring_effort_id = ${receipt.bindings.tailoringEffortId}::uuid) AS tailoring_effort_count,
        (SELECT count(*) FROM process_assurance_cases WHERE process_assurance_case_id = ${receipt.bindings.processAssuranceCaseId}::uuid) AS process_assurance_case_count,
        (SELECT count(*) FROM work_plans WHERE work_plan_id = ${receipt.bindings.workPlanId}::uuid) AS work_plan_count,
        (SELECT count(*) FROM traveler_revisions WHERE traveler_revision_id = ${receipt.bindings.travelerDraftRevisionId}::uuid) AS traveler_revision_count
    `;
    expect(graphCounts).toEqual([
      {
        build_count: 1n,
        source_set_count: 1n,
        tailoring_effort_count: 1n,
        process_assurance_case_count: 1n,
        work_plan_count: 1n,
        traveler_revision_count: 1n,
      },
    ]);
    const travelerDefinitionRows = await prisma.$queryRaw<
      Array<{ source_build_id: string; origin_type: string }>
    >`
      SELECT source_build_id, origin_type
      FROM traveler_definitions
      WHERE organization_id = ${SYNTHETIC_ORGANIZATION_ID}::uuid
        AND project_id = ${receipt.projectId}::uuid
        AND source_build_id = ${receipt.buildId}::uuid
    `;
    expect(travelerDefinitionRows).toEqual([
      { source_build_id: receipt.buildId, origin_type: 'BUILD_INITIATION' },
    ]);
    const tailoringRows = await prisma.$queryRaw<Array<{ explicit_unknowns_json: unknown }>>`
      SELECT explicit_unknowns_json
      FROM tailoring_efforts
      WHERE organization_id = ${SYNTHETIC_ORGANIZATION_ID}::uuid
        AND tailoring_effort_id = ${receipt.bindings.tailoringEffortId}::uuid
    `;
    expect(tailoringRows).toEqual([
      {
        explicit_unknowns_json: expect.arrayContaining([
          expect.objectContaining({ path: 'product.material' }),
        ]),
      },
    ]);

    const receiptCount = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count
      FROM build_release_receipts
      WHERE organization_id = ${SYNTHETIC_ORGANIZATION_ID}::uuid
        AND build_initiation_id = ${readyDraft.id}::uuid
    `;
    integrityBaseline = {
      version: persisted.version,
      revisionCount: revisions.length,
      auditCount: events.length,
      idempotencyCount: await prisma.idempotencyRecord.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
      receiptCount: Number(receiptCount[0]?.count ?? 0n),
    };
  } finally {
    await prisma.$disconnect();
  }

  await page.reload();
  await expect(
    page.getByText(
      `Released initiation version ${String(receipt.releasedInitiationVersion)}. This record is read-only.`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText('This build initiation is released and read-only.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Build released' })).toBeVisible();
  await expect(page.getByText(receipt.buildId, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Release build', exact: true })).toHaveCount(0);
  await managerContext.close();

  if (!integrityBaseline) throw new Error('Atomic release integrity baseline was not captured.');
  const engineer = await authenticatedCookie(request, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  const engineerContext = await browser.newContext({ baseURL: e2eWebOrigin });
  await installSession(engineerContext, engineer.value);
  const engineerPage = await engineerContext.newPage();
  await engineerPage.goto('/command');
  const denied = await engineerPage.evaluate(
    async ({ buildInitiationId, expectedVersion, releaseBody }) => {
      const [validation, release] = await Promise.all([
        fetch(`/api/build-initiations/${encodeURIComponent(buildInitiationId)}/validate`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ expectedVersion }),
        }),
        fetch(`/api/build-initiations/${encodeURIComponent(buildInitiationId)}/release`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': `build02:e2e:engineer:release:${String(expectedVersion)}`,
          },
          body: JSON.stringify(releaseBody),
        }),
      ]);
      return { validation: validation.status, release: release.status };
    },
    {
      buildInitiationId: readyDraft.id,
      expectedVersion: receipt.releasedInitiationVersion,
      releaseBody: BrowserBuildInitiationReleaseRequestSchema.parse(releaseRequestBody),
    },
  );
  expect(denied).toEqual({ validation: 403, release: 403 });
  await engineerContext.close();

  const integrityPrisma = new PrismaService();
  try {
    const [afterDraft, revisionCount, auditCount, idempotencyCount, receiptCount] =
      await Promise.all([
        integrityPrisma.buildInitiation.findUniqueOrThrow({
          where: { id: readyDraft.id },
          select: { version: true },
        }),
        integrityPrisma.buildInitiationRevision.count({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            buildInitiationId: readyDraft.id,
          },
        }),
        integrityPrisma.activityEvent.count({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            objectType: 'BuildInitiation',
            objectId: readyDraft.id,
          },
        }),
        integrityPrisma.idempotencyRecord.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
        }),
        integrityPrisma.$queryRaw<Array<{ count: bigint }>>`
          SELECT count(*) AS count
          FROM build_release_receipts
          WHERE organization_id = ${SYNTHETIC_ORGANIZATION_ID}::uuid
            AND build_initiation_id = ${readyDraft.id}::uuid
        `,
      ]);

    expect(afterDraft.version, 'Engineer denials preserve released initiation version').toBe(
      integrityBaseline.version,
    );
    expect(revisionCount, 'Engineer denials append no revision').toBe(
      integrityBaseline.revisionCount,
    );
    expect(auditCount, 'Engineer denials append no audit event').toBe(integrityBaseline.auditCount);
    expect(idempotencyCount, 'Engineer denials create no idempotency completion').toBe(
      integrityBaseline.idempotencyCount,
    );
    expect(Number(receiptCount[0]?.count ?? 0n), 'Engineer denials create no receipt').toBe(
      integrityBaseline.receiptCount,
    );
  } finally {
    await integrityPrisma.$disconnect();
  }
});
