// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import {
  BuildCompletenessReportSchema,
  BuildInitiationDraftSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';

import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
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

test('BUILD-02: PPM can start, close, reopen, edit, and validate an audited draft', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const runId = Date.now().toString();
  const projectName = `Synthetic BUILD-02 browser proof ${runId}`;
  const editedDescription = `Synthetic resumable draft edit ${runId}.`;
  const manager = await authenticatedCookie(
    request,
    SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  );
  const managerContext = await browser.newContext({ baseURL: e2eWebOrigin });
  await installSession(managerContext, manager.value);
  const page = await managerContext.newPage();

  await page.goto('/command');
  await expect(page.getByRole('link', { name: 'Start Build', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Start Build', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Build initiation', exact: true })).toBeVisible();

  await page.getByLabel('Program').selectOption(SYNTHETIC_PROGRAM_ID);
  await page.getByLabel('Project name').fill(projectName);
  await page.getByLabel('Project description').fill('Synthetic initial BUILD-02 scope.');
  await page.getByLabel('Intended use').fill('Browser-to-audit acceptance proof.');
  await page.getByLabel('Criticality').selectOption('HIGH');

  const createResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/build-initiations' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start resumable draft' }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const created = BuildInitiationDraftSchema.parse(await createResponse.json());
  expect(created).toMatchObject({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    programId: SYNTHETIC_PROGRAM_ID,
    state: 'DRAFT',
    currentStep: 'SCOPE',
    version: 1,
    sections: { scope: { projectName } },
  });
  await expect(page).toHaveURL(`/projects/builds/${created.id}`);
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible();

  await page.getByLabel('Project description').fill(editedDescription);
  const closeSavePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/build-initiations/${created.id}/steps/SCOPE` &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  expect((await closeSavePromise).status()).toBe(200);
  await expect(page).toHaveURL('/projects/builds');

  const draftRow = page.locator('li').filter({ hasText: projectName });
  await expect(draftRow).toContainText('version 2');
  await draftRow.getByRole('link', { name: 'Resume draft' }).click();
  await expect(page.getByLabel('Project description')).toHaveValue(editedDescription);

  const reviewNavigationSavePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/build-initiations/${created.id}/steps/SCOPE` &&
      response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: /Step 8.*Review/u }).click();
  expect((await reviewNavigationSavePromise).status()).toBe(200);
  await expect(
    page.getByRole('heading', { name: '8. Review and release readiness' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Release build', exact: true })).toHaveCount(0);

  const reviewSavePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/build-initiations/${created.id}/steps/REVIEW_RELEASE` &&
      response.request().method() === 'PUT',
  );
  const validationPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/build-initiations/${created.id}/validate` &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Validate readiness' }).click();
  expect((await reviewSavePromise).status()).toBe(200);
  const validationResponse = await validationPromise;
  expect(validationResponse.status()).toBe(200);
  const report = BuildCompletenessReportSchema.parse(await validationResponse.json());
  expect(report).toMatchObject({
    buildInitiationId: created.id,
    validatedVersion: 4,
    readyForRelease: false,
    releaseAuthorized: true,
  });
  expect(report.issues.some(({ code }) => code === 'MISSING_SECTION')).toBe(true);
  await expect(page.getByText('Not ready for release', { exact: true })).toBeVisible();

  let authorizationBaseline:
    | {
        draftCount: number;
        version: number;
        revisionCount: number;
        auditCount: number;
        idempotencyCount: number;
      }
    | undefined;
  const prisma = new PrismaService();
  try {
    const persisted = await prisma.buildInitiation.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(persisted).toMatchObject({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      programId: SYNTHETIC_PROGRAM_ID,
      state: 'DRAFT',
      currentStep: 'REVIEW_RELEASE',
      version: 4,
      releasedAt: null,
    });
    expect(persisted.draftJson).toMatchObject({
      scope: { projectName, projectDescription: editedDescription },
    });

    const revisions = await prisma.buildInitiationRevision.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, buildInitiationId: created.id },
      select: { version: true, transactionId: true },
      orderBy: { version: 'asc' },
    });
    expect(revisions.map(({ version }) => version)).toEqual([1, 2, 3, 4]);

    const events = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'BuildInitiation',
        objectId: created.id,
      },
      select: { action: true, details: true, transactionId: true },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    expect(events.map(({ action }) => action)).toEqual([
      'build.initiation.created',
      'build.initiation.saved',
      'build.initiation.saved',
      'build.initiation.saved',
    ]);
    for (const revision of revisions) {
      const event = events.find(
        ({ details }) =>
          typeof details === 'object' &&
          details !== null &&
          !Array.isArray(details) &&
          (details as Record<string, unknown>)['version'] === revision.version,
      );
      expect(event?.transactionId, `audit transaction for version ${revision.version}`).toBe(
        revision.transactionId,
      );
    }

    const idempotency = await prisma.idempotencyRecord.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, resultRef: created.id },
      select: { scope: true, status: true, resultState: true },
      orderBy: { resultState: 'asc' },
    });
    expect(idempotency).toHaveLength(4);
    expect(idempotency.map(({ resultState }) => resultState)).toEqual(['1', '2', '3', '4']);
    expect(idempotency.every(({ status }) => status === 'COMPLETED')).toBe(true);
    expect(idempotency.map(({ scope }) => scope)).toEqual([
      'build.initiation.create',
      'build.initiation.update',
      'build.initiation.update',
      'build.initiation.update',
    ]);
    authorizationBaseline = {
      draftCount: await prisma.buildInitiation.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
      version: persisted.version,
      revisionCount: revisions.length,
      auditCount: events.length,
      idempotencyCount: await prisma.idempotencyRecord.count({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      }),
    };
  } finally {
    await prisma.$disconnect();
  }

  await managerContext.close();

  const engineer = await authenticatedCookie(request, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  const forbiddenApi = await request.get(`${e2eApiOrigin}/api/v1/build-initiations`, {
    headers: { cookie: engineer.header, origin: e2eWebOrigin },
  });
  expect(forbiddenApi.status()).toBe(403);
  const forbiddenDraftApi = await request.get(
    `${e2eApiOrigin}/api/v1/build-initiations/${created.id}`,
    { headers: { cookie: engineer.header, origin: e2eWebOrigin } },
  );
  expect(forbiddenDraftApi.status()).toBe(403);

  const engineerHeaders = { cookie: engineer.header, origin: e2eWebOrigin };
  const engineerCreate = await request.post(`${e2eApiOrigin}/api/v1/build-initiations`, {
    data: {
      scope: {
        ...created.sections.scope,
        projectName: `Synthetic denied engineer build ${runId}`,
      },
      explicitUnknowns: created.explicitUnknowns,
    },
    headers: {
      ...engineerHeaders,
      'idempotency-key': `build02:e2e:engineer:create:${runId}`,
    },
  });
  expect(engineerCreate.status(), 'Engineer direct create denial').toBe(403);

  const engineerUpdate = await request.put(
    `${e2eApiOrigin}/api/v1/build-initiations/${created.id}/steps/SCOPE`,
    {
      data: {
        step: 'SCOPE',
        expectedVersion: 4,
        currentStep: 'REVIEW_RELEASE',
        explicitUnknowns: created.explicitUnknowns,
        data: {
          ...created.sections.scope,
          projectDescription: 'Synthetic denied engineer mutation.',
        },
      },
      headers: {
        ...engineerHeaders,
        'idempotency-key': `build02:e2e:engineer:update:${runId}`,
      },
    },
  );
  expect(engineerUpdate.status(), 'Engineer direct update denial').toBe(403);

  const engineerValidate = await request.post(
    `${e2eApiOrigin}/api/v1/build-initiations/${created.id}/validate`,
    {
      data: { expectedVersion: 4 },
      headers: engineerHeaders,
    },
  );
  expect(engineerValidate.status(), 'Engineer direct validation denial').toBe(403);

  // The synthetic seed has one tenant. Exercise the equivalent concealed-ID
  // boundary with the authorized PPM role instead of inventing a second tenant.
  const concealedBuildInitiationId = '0190f000-0000-7000-8000-00000000fffe';
  const concealedUpdate = await request.put(
    `${e2eApiOrigin}/api/v1/build-initiations/${concealedBuildInitiationId}/steps/SCOPE`,
    {
      data: {
        step: 'SCOPE',
        expectedVersion: 1,
        currentStep: 'PRODUCT',
        explicitUnknowns: created.explicitUnknowns,
        data: created.sections.scope,
      },
      headers: {
        cookie: manager.header,
        origin: e2eWebOrigin,
        'idempotency-key': `build02:e2e:ppm:concealed:${runId}`,
      },
    },
  );
  expect(concealedUpdate.status(), 'PPM concealed-ID update denial').toBe(404);

  if (!authorizationBaseline) {
    throw new Error('BUILD-02 authorization integrity baseline was not captured.');
  }
  const integrityPrisma = new PrismaService();
  try {
    const [afterDraft, draftCount, revisionCount, auditCount, idempotencyCount] = await Promise.all(
      [
        integrityPrisma.buildInitiation.findUniqueOrThrow({
          where: { id: created.id },
          select: { version: true },
        }),
        integrityPrisma.buildInitiation.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
        }),
        integrityPrisma.buildInitiationRevision.count({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            buildInitiationId: created.id,
          },
        }),
        integrityPrisma.activityEvent.count({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            objectType: 'BuildInitiation',
            objectId: created.id,
          },
        }),
        integrityPrisma.idempotencyRecord.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
        }),
      ],
    );

    expect(afterDraft.version, 'denied mutations preserve draft version').toBe(
      authorizationBaseline.version,
    );
    expect(draftCount, 'denied create does not persist a draft').toBe(
      authorizationBaseline.draftCount,
    );
    expect(revisionCount, 'denied mutations do not append revisions').toBe(
      authorizationBaseline.revisionCount,
    );
    expect(auditCount, 'denied mutations do not append build audit events').toBe(
      authorizationBaseline.auditCount,
    );
    expect(idempotencyCount, 'denied mutations do not complete idempotency records').toBe(
      authorizationBaseline.idempotencyCount,
    );
  } finally {
    await integrityPrisma.$disconnect();
  }

  const engineerContext = await browser.newContext({ baseURL: e2eWebOrigin });
  await installSession(engineerContext, engineer.value);
  const engineerPage = await engineerContext.newPage();
  await engineerPage.goto('/command');
  await expect(engineerPage.getByRole('link', { name: 'Start Build', exact: true })).toHaveCount(0);
  await engineerPage.goto('/projects/builds');
  await expect(
    engineerPage.getByRole('heading', { name: 'Program manager authority required' }),
  ).toBeVisible();
  await expect(engineerPage.getByText(projectName, { exact: true })).toHaveCount(0);
  await engineerPage.goto(`/projects/builds/${created.id}`);
  // Next can commit a streamed document response before a server component
  // calls notFound(). The browser concealment contract is the rendered generic
  // 404 state; the authoritative API denial above proves the policy boundary.
  await expect(engineerPage.getByRole('heading', { name: '404', exact: true })).toBeVisible();
  await expect(
    engineerPage.getByRole('heading', { name: 'This page could not be found.' }),
  ).toBeVisible();
  await expect(engineerPage.getByText(projectName, { exact: true })).toHaveCount(0);
  await engineerContext.close();
});
