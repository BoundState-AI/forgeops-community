// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import {
  ProgramSchema,
  ProgramSetupPortfolioSchema,
  ProjectMembershipSchema,
  ProjectSetupSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';

import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import { authenticateE2ePage } from './e2e-auth';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

async function submitSetupForm(
  page: Page,
  buttonName: 'Create program' | 'Create project' | 'Assign scoped role',
  updated: 'program' | 'project' | 'membership',
): Promise<void> {
  const responsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/projects' && response.request().method() === 'POST';
  });

  await page.getByRole('button', { name: buttonName, exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), `${buttonName} browser form response`).toBeLessThan(400);
  await expect(page).toHaveURL(new RegExp(`/projects\\?updated=${updated}$`, 'u'));
}

function errorCode(body: unknown): string | null {
  return body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
    ? body.code
    : null;
}

async function expectSetupControlsContained(page: Page, hasScopedProject = false): Promise<void> {
  const setup = page.getByRole('region', { name: 'Project setup', exact: true });
  // A fresh manager has no scoped project until the creation below succeeds.
  // The role-assignment card must then appear, while the creation cards are
  // always required. Inspect every currently rendered card for overflow.
  for (const name of [
    'Create program',
    'Create project',
    ...(hasScopedProject ? ['Assign scoped role'] : []),
  ]) {
    await expect(setup.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () =>
          setup.evaluate((section) => {
            const failures: string[] = [];
            const sectionBox = section.getBoundingClientRect();
            for (const card of section.querySelectorAll('article')) {
              const cardBox = card.getBoundingClientRect();
              const title = card.querySelector('h3')?.textContent ?? 'Setup card';
              if (cardBox.left < sectionBox.left || cardBox.right > sectionBox.right) {
                failures.push(`${title} extends outside the setup grid`);
              }
              for (const control of card.querySelectorAll(
                'input:not([type="hidden"]), select, button',
              )) {
                const box = control.getBoundingClientRect();
                if (
                  box.width <= 0 ||
                  box.height <= 0 ||
                  box.left < cardBox.left ||
                  box.right > cardBox.right ||
                  box.top < cardBox.top ||
                  box.bottom > cardBox.bottom
                ) {
                  failures.push(`${title}: ${control.getAttribute('name') ?? control.textContent}`);
                }
              }
            }
            return failures;
          }),
        { message: `Setup controls stay inside their cards at ${width}px` },
      )
      .toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test('BUILD-01: PPM creates governed setup in browser and Engineer mutations fail closed', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const runId = randomUUID().slice(0, 12);
  // Keep the seeded Forgeworks program first for downstream suites that
  // deliberately exercise its MES competency fixture.
  const programName = `ZZZ Synthetic BUILD-01 program for controlled source inspection and immutable engineering evidence ${runId}`;
  const programDescription = 'Synthetic browser acceptance program.';
  const projectName = `Synthetic BUILD-01 project for dimensional inspection source review and independently verified closure ${runId}`;
  const projectDescription = 'Synthetic governed project created through the React form.';
  const customerReference = `SYNTHETIC-CUSTOMER-${runId}`;
  const contractReference = `SYNTHETIC-CONTRACT-${runId}`;

  const managerContext = await browser.newContext({
    baseURL: e2eWebOrigin,
    viewport: { width: 1280, height: 900 },
  });
  const managerPage = await managerContext.newPage();
  await authenticateE2ePage(managerPage, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER);
  await managerPage.goto('/projects');
  await expect(
    managerPage.getByRole('heading', { name: 'Project view', exact: true }),
  ).toBeVisible();

  const programForm = managerPage.locator('article').filter({
    has: managerPage.getByRole('heading', { name: 'Create program', exact: true }),
  });
  await programForm.getByLabel('Program name', { exact: true }).fill(programName);
  await programForm.getByLabel('Description', { exact: true }).fill(programDescription);
  const programIdempotencyKey = await programForm
    .locator('input[name="idempotencyKey"]')
    .inputValue();
  await submitSetupForm(managerPage, 'Create program', 'program');

  const createdProgram = managerPage.locator('article').filter({
    has: managerPage.getByRole('heading', { name: programName, exact: true }),
  });
  await expect(createdProgram).toBeVisible();
  await expect(createdProgram.getByText(programDescription, { exact: true })).toBeVisible();

  const projectForm = managerPage.locator('article').filter({
    has: managerPage.getByRole('heading', { name: 'Create project', exact: true }),
  });
  await projectForm
    .getByRole('combobox', { name: 'Program', exact: true })
    .selectOption({ label: programName });
  await projectForm.getByLabel('Project name', { exact: true }).fill(projectName);
  await projectForm.getByLabel('Description', { exact: true }).fill(projectDescription);
  await projectForm
    .getByRole('combobox', { name: 'Project lead', exact: true })
    .selectOption({ label: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName });
  await projectForm.getByLabel('Customer reference', { exact: true }).fill(customerReference);
  await projectForm.getByLabel('Contract reference', { exact: true }).fill(contractReference);
  await projectForm
    .getByRole('combobox', { name: 'Initial classification', exact: true })
    .selectOption('SYNTHETIC');
  const projectIdempotencyKey = await projectForm
    .locator('input[name="idempotencyKey"]')
    .inputValue();
  await expectSetupControlsContained(managerPage);
  await submitSetupForm(managerPage, 'Create project', 'project');

  const membershipForm = managerPage.locator('article').filter({
    has: managerPage.getByRole('heading', { name: 'Assign scoped role', exact: true }),
  });
  await membershipForm
    .getByRole('combobox', { name: 'Project', exact: true })
    .selectOption({ label: projectName });
  await membershipForm
    .getByRole('combobox', { name: 'Person', exact: true })
    .selectOption({ label: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName });
  await expect(
    membershipForm.getByRole('combobox', { name: 'Existing role', exact: true }),
  ).toBeEnabled();
  await membershipForm
    .getByRole('combobox', { name: 'Existing role', exact: true })
    .selectOption({ label: 'Engineer' });
  const membershipIdempotencyKey = await membershipForm
    .locator('input[name="idempotencyKey"]')
    .inputValue();
  await expectSetupControlsContained(managerPage, true);
  await submitSetupForm(managerPage, 'Assign scoped role', 'membership');

  async function expectDurablePortfolio(): Promise<void> {
    const programArticle = managerPage.locator('article').filter({
      has: managerPage.getByRole('heading', { name: programName, exact: true }),
    });
    const projectRow = programArticle.locator('li').filter({
      has: managerPage.getByText(projectName, { exact: true }),
    });

    await expect(programArticle).toBeVisible();
    await expect(projectRow.getByText(projectDescription, { exact: true })).toBeVisible();
    await expect(projectRow.getByText(customerReference, { exact: false })).toBeVisible();
    await expect(projectRow.getByText(contractReference, { exact: false })).toBeVisible();
    await expect(projectRow.getByText(/SYNTHETIC$/u)).toBeVisible();
    const memberships = projectRow.getByRole('list', { name: `${projectName} memberships` });
    await expect(
      memberships.getByText(
        `${SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName} · Program or project manager`,
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      memberships.getByText(`${SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName} · Engineer`, {
        exact: true,
      }),
    ).toBeVisible();
  }

  await expectDurablePortfolio();
  await managerPage.reload();
  await expect(
    managerPage.getByRole('heading', { name: 'Project view', exact: true }),
  ).toBeVisible();
  await expectDurablePortfolio();

  const setupResponse = await managerPage.evaluate(async (apiOrigin) => {
    const response = await fetch(`${apiOrigin}/api/v1/programs/setup`, {
      credentials: 'include',
    });
    return { status: response.status, body: await response.json() };
  }, e2eApiOrigin);
  expect(setupResponse.status, 'authenticated setup projection').toBe(200);
  const setupPortfolio = ProgramSetupPortfolioSchema.parse(setupResponse.body);
  const programProjection = setupPortfolio.programs.find(({ name }) => name === programName);
  const projectProjection = programProjection?.projects.find(({ name }) => name === projectName);
  const membershipProjection = projectProjection?.memberships.find(
    ({ personId, roleId }) =>
      personId === SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId &&
      roleId === SYNTHETIC_ROLE_IDS.ENGINEER,
  );
  if (!programProjection || !projectProjection || !membershipProjection) {
    throw new Error('Expected the browser-created BUILD-01 setup projection.');
  }
  const programId = programProjection.id;
  const projectId = projectProjection.id;

  const replayResults = await managerPage.evaluate(
    async ({
      apiOrigin,
      programId,
      projectId,
      programName,
      programDescription,
      projectName,
      projectDescription,
      customerReference,
      contractReference,
      managerPersonId,
      engineerPersonId,
      engineerRoleId,
      qualityEngineerPersonId,
      qualityEngineerRoleId,
      keys,
    }) => {
      async function post(path: string, data: unknown, idempotencyKey: string) {
        const response = await fetch(`${apiOrigin}/api/v1${path}`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': idempotencyKey,
          },
          body: JSON.stringify(data),
        });
        return { status: response.status, body: await response.json() };
      }

      const projectRequest = {
        name: projectName,
        description: projectDescription,
        leadPersonId: managerPersonId,
        customerReference,
        contractReference,
        governanceClassification: 'SYNTHETIC',
      };
      const exact = {
        program: await post(
          '/programs',
          { name: programName, description: programDescription },
          keys.program,
        ),
        project: await post(
          `/programs/${encodeURIComponent(programId)}/projects`,
          projectRequest,
          keys.project,
        ),
        membership: await post(
          `/programs/projects/${encodeURIComponent(projectId)}/memberships`,
          { personId: engineerPersonId, roleId: engineerRoleId },
          keys.membership,
        ),
      };
      const mismatch = {
        program: await post(
          '/programs',
          { name: programName, description: `${programDescription} changed` },
          keys.program,
        ),
        project: await post(
          `/programs/${encodeURIComponent(programId)}/projects`,
          { ...projectRequest, name: `${projectName} changed` },
          keys.project,
        ),
        membership: await post(
          `/programs/projects/${encodeURIComponent(projectId)}/memberships`,
          { personId: qualityEngineerPersonId, roleId: qualityEngineerRoleId },
          keys.membership,
        ),
      };
      return { exact, mismatch };
    },
    {
      apiOrigin: e2eApiOrigin,
      programId,
      projectId,
      programName,
      programDescription,
      projectName,
      projectDescription,
      customerReference,
      contractReference,
      managerPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
      engineerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      engineerRoleId: SYNTHETIC_ROLE_IDS.ENGINEER,
      qualityEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      qualityEngineerRoleId: SYNTHETIC_ROLE_IDS.QUALITY_ENGINEER,
      keys: {
        program: programIdempotencyKey,
        project: projectIdempotencyKey,
        membership: membershipIdempotencyKey,
      },
    },
  );
  expect({
    program: replayResults.exact.program.status,
    project: replayResults.exact.project.status,
    membership: replayResults.exact.membership.status,
  }).toEqual({ program: 201, project: 201, membership: 201 });
  expect(ProgramSchema.parse(replayResults.exact.program.body).id).toBe(programId);
  expect(ProjectSetupSchema.parse(replayResults.exact.project.body).id).toBe(projectId);
  expect(ProjectMembershipSchema.parse(replayResults.exact.membership.body).id).toBe(
    membershipProjection.id,
  );
  expect({
    program: replayResults.mismatch.program.status,
    project: replayResults.mismatch.project.status,
    membership: replayResults.mismatch.membership.status,
  }).toEqual({ program: 409, project: 409, membership: 409 });
  expect({
    program: errorCode(replayResults.mismatch.program.body),
    project: errorCode(replayResults.mismatch.project.body),
    membership: errorCode(replayResults.mismatch.membership.body),
  }).toEqual({
    program: 'IDEMPOTENCY_KEY_REUSED',
    project: 'IDEMPOTENCY_KEY_REUSED',
    membership: 'IDEMPOTENCY_KEY_REUSED',
  });

  const prisma = new PrismaService();
  let membershipCountBeforeDenials = 0;
  let governedMutationAuditCountBeforeDenials = 0;
  try {
    const program = await prisma.program.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, name: programName },
    });
    expect(program.id).toBe(programId);
    const project = await prisma.project.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        programId: program.id,
        name: projectName,
      },
    });
    expect(project.id).toBe(projectId);
    expect(project).toMatchObject({
      description: projectDescription,
      leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
      customerReference,
      contractReference,
      governanceClassification: 'SYNTHETIC',
      status: 'ACTIVE',
    });

    const memberships = await prisma.projectMembership.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, projectId: project.id },
      orderBy: [{ personId: 'asc' }, { roleId: 'asc' }],
    });
    membershipCountBeforeDenials = memberships.length;
    expect(memberships).toHaveLength(2);
    const managerMembership = memberships.find(
      ({ personId, roleId }) =>
        personId === SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId &&
        roleId === SYNTHETIC_ROLE_IDS.PROGRAM_PROJECT_MANAGER,
    );
    const engineerMembership = memberships.find(
      ({ personId, roleId }) =>
        personId === SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId &&
        roleId === SYNTHETIC_ROLE_IDS.ENGINEER,
    );
    if (!managerMembership || !engineerMembership) {
      throw new Error('Expected the creator and Engineer project memberships.');
    }
    expect(managerMembership.assignedByPersonId).toBe(
      SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    );
    expect(engineerMembership.assignedByPersonId).toBe(
      SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    );

    const programEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'programs.program.create',
        objectType: 'Program',
        objectId: program.id,
      },
    });
    const projectEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'programs.project.create',
        objectType: 'Project',
        objectId: project.id,
      },
    });
    const managerMembershipEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'programs.project_membership.assign',
        objectType: 'ProjectMembership',
        objectId: managerMembership.id,
      },
    });
    const engineerMembershipEvents = await prisma.activityEvent.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'programs.project_membership.assign',
        objectType: 'ProjectMembership',
        objectId: engineerMembership.id,
      },
    });
    expect(programEvents).toHaveLength(1);
    expect(projectEvents).toHaveLength(1);
    expect(managerMembershipEvents).toHaveLength(1);
    expect(engineerMembershipEvents).toHaveLength(1);
    const governedEvents = [
      ...programEvents,
      ...projectEvents,
      ...managerMembershipEvents,
      ...engineerMembershipEvents,
    ];
    expect(governedEvents.map(({ actorPersonId }) => actorPersonId)).toEqual(
      Array.from({ length: 4 }, () => SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId),
    );
    const actorSessionIds = new Set(governedEvents.map(({ actorSessionId }) => actorSessionId));
    expect(actorSessionIds.size).toBe(1);
    expect([...actorSessionIds][0]).toEqual(expect.any(String));
    expect(projectEvents[0]?.transactionId).toBe(project.transactionId);
    expect(managerMembershipEvents[0]?.transactionId).toBe(managerMembership.transactionId);
    expect(managerMembership.transactionId).toBe(project.transactionId);
    expect(engineerMembershipEvents[0]?.transactionId).toBe(engineerMembership.transactionId);
    expect(projectEvents[0]?.details).toMatchObject({
      programId: program.id,
      leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
      governanceClassification: 'SYNTHETIC',
      customerReferencePresent: true,
      contractReferencePresent: true,
    });
    expect(projectEvents[0]?.details).not.toHaveProperty('customerReference');
    expect(projectEvents[0]?.details).not.toHaveProperty('contractReference');

    const idempotencyRows = await prisma.idempotencyRecord.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        key: {
          in: [programIdempotencyKey, projectIdempotencyKey, membershipIdempotencyKey],
        },
      },
      select: {
        scope: true,
        key: true,
        requestFingerprint: true,
        status: true,
        resultRef: true,
        completedAt: true,
      },
      orderBy: { scope: 'asc' },
    });
    expect(idempotencyRows).toEqual([
      {
        scope: 'build.program.create',
        key: programIdempotencyKey,
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
        status: 'COMPLETED',
        resultRef: program.id,
        completedAt: expect.any(Date),
      },
      {
        scope: 'build.project.create',
        key: projectIdempotencyKey,
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
        status: 'COMPLETED',
        resultRef: project.id,
        completedAt: expect.any(Date),
      },
      {
        scope: 'build.project_membership.assign',
        key: membershipIdempotencyKey,
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
        status: 'COMPLETED',
        resultRef: engineerMembership.id,
        completedAt: expect.any(Date),
      },
    ]);

    governedMutationAuditCountBeforeDenials = await prisma.activityEvent.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: {
          in: [
            'programs.program.create',
            'programs.project.create',
            'programs.project_membership.assign',
          ],
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }

  await managerContext.close();

  const deniedProgramName = `Synthetic denied BUILD-01 program ${runId}`;
  const deniedProjectName = `Synthetic denied BUILD-01 project ${runId}`;
  const deniedKeys = [
    `build01-denied-program-${runId}`,
    `build01-denied-project-${runId}`,
    `build01-denied-membership-${runId}`,
  ];
  const engineerContext = await browser.newContext({ baseURL: e2eWebOrigin });
  const engineerPage = await engineerContext.newPage();
  await authenticateE2ePage(engineerPage, SYNTHETIC_ROLE_PEOPLE.ENGINEER);
  await engineerPage.goto('/projects');
  await expect(
    engineerPage.getByRole('heading', { name: 'Project view', exact: true }),
  ).toBeVisible();
  await expect(
    engineerPage.getByRole('heading', { name: 'Create program', exact: true }),
  ).toHaveCount(0);
  await expect(
    engineerPage.getByRole('heading', { name: 'Create project', exact: true }),
  ).toHaveCount(0);
  await expect(
    engineerPage.getByRole('heading', { name: 'Assign scoped role', exact: true }),
  ).toHaveCount(0);

  const deniedResponses = await engineerPage.evaluate(
    async ({
      apiOrigin,
      programId,
      projectId,
      qualityEngineerPersonId,
      qualityEngineerRoleId,
      deniedProgramName,
      deniedProjectName,
      deniedKeys,
    }) => {
      async function post(
        path: string,
        data: unknown,
        idempotencyKey: string,
      ): Promise<{ status: number; code: string | null }> {
        const response = await fetch(`${apiOrigin}/api/v1${path}`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': idempotencyKey,
          },
          body: JSON.stringify(data),
        });
        const body = (await response.json().catch(() => null)) as unknown;
        const code =
          body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
            ? body.code
            : null;
        return { status: response.status, code };
      }

      return {
        program: await post(
          '/programs',
          {
            name: deniedProgramName,
            description: 'Synthetic unauthorized program mutation proof.',
          },
          deniedKeys[0] as string,
        ),
        project: await post(
          `/programs/${encodeURIComponent(programId)}/projects`,
          {
            name: deniedProjectName,
            description: 'Synthetic unauthorized project mutation proof.',
            leadPersonId: null,
            customerReference: null,
            contractReference: null,
            governanceClassification: 'SYNTHETIC',
          },
          deniedKeys[1] as string,
        ),
        membership: await post(
          `/programs/projects/${encodeURIComponent(projectId)}/memberships`,
          {
            personId: qualityEngineerPersonId,
            roleId: qualityEngineerRoleId,
          },
          deniedKeys[2] as string,
        ),
      };
    },
    {
      apiOrigin: e2eApiOrigin,
      programId,
      projectId,
      qualityEngineerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      qualityEngineerRoleId: SYNTHETIC_ROLE_IDS.QUALITY_ENGINEER,
      deniedProgramName,
      deniedProjectName,
      deniedKeys,
    },
  );
  expect(deniedResponses).toEqual({
    program: { status: 403, code: 'FORBIDDEN' },
    project: { status: 403, code: 'FORBIDDEN' },
    membership: { status: 403, code: 'FORBIDDEN' },
  });
  await engineerContext.close();

  const integrityPrisma = new PrismaService();
  try {
    const [deniedProgramCount, deniedProjectCount, membershipCount, deniedIdempotencyCount] =
      await Promise.all([
        integrityPrisma.program.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, name: deniedProgramName },
        }),
        integrityPrisma.project.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, name: deniedProjectName },
        }),
        integrityPrisma.projectMembership.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, projectId },
        }),
        integrityPrisma.idempotencyRecord.count({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, key: { in: deniedKeys } },
        }),
      ]);
    const governedMutationAuditCountAfterDenials = await integrityPrisma.activityEvent.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: {
          in: [
            'programs.program.create',
            'programs.project.create',
            'programs.project_membership.assign',
          ],
        },
      },
    });
    expect({
      deniedProgramCount,
      deniedProjectCount,
      membershipCount,
      deniedIdempotencyCount,
      governedMutationAuditCountAfterDenials,
    }).toEqual({
      deniedProgramCount: 0,
      deniedProjectCount: 0,
      membershipCount: membershipCountBeforeDenials,
      deniedIdempotencyCount: 0,
      governedMutationAuditCountAfterDenials: governedMutationAuditCountBeforeDenials,
    });
  } finally {
    await integrityPrisma.$disconnect();
  }
});
