// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { authenticateE2ePage } from './e2e-auth';
import { e2eApiOrigin } from './e2e-origins';

test('MES2: quality engineer sees competency matrix and blocked-work chrome', async ({
  page,
  request,
}) => {
  const unauthenticated = await request.get(`${e2eApiOrigin}/api/v1/mes/competency/skills`);
  expect(unauthenticated.status()).toBe(401);

  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await authenticateE2ePage(page, SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER);

  const portfolioResponse = await page.request.get(`${e2eApiOrigin}/api/v1/programs`);
  expect(portfolioResponse.status()).toBe(200);
  const portfolio = (await portfolioResponse.json()) as {
    programs: Array<{
      name: string;
      projects: Array<{ id: string; name: string; status: 'ACTIVE' | 'INACTIVE' }>;
    }>;
  };
  const projects = portfolio.programs.flatMap((program) =>
    program.projects.map((project) => ({ ...project, programName: program.name })),
  );
  const project = projects.find(({ status }) => status === 'ACTIVE') ?? projects[0];
  expect(project).toBeDefined();

  const directoryResponse = await page.request.get(`${e2eApiOrigin}/api/v1/directory`);
  expect(directoryResponse.status()).toBe(200);
  const directory = (await directoryResponse.json()) as {
    people: Array<{ id: string; displayName: string }>;
  };

  const skillsResponse = await page.request.get(`${e2eApiOrigin}/api/v1/mes/competency/skills`);
  expect(skillsResponse.status()).toBe(200);
  const skills = (await skillsResponse.json()) as Array<{
    id: string;
    displayId: string;
    name: string;
  }>;
  expect(skills.length).toBeGreaterThan(0);

  const certificationsResponse = await page.request.get(
    `${e2eApiOrigin}/api/v1/mes/competency/certifications`,
  );
  expect(certificationsResponse.status()).toBe(200);
  const certifications = (await certificationsResponse.json()) as Array<{
    id: string;
    displayId: string;
    name: string;
  }>;
  expect(certifications.length).toBeGreaterThan(0);

  const matrixResponse = await page.request.get(
    `${e2eApiOrigin}/api/v1/mes/competency/matrix?projectId=${encodeURIComponent(project!.id)}`,
  );
  expect(matrixResponse.status()).toBe(200);
  const matrix = (await matrixResponse.json()) as {
    rows: Array<{
      personId: string;
      scopeRevisionId: string;
      status: string;
      blocked: boolean;
    }>;
  };
  expect(matrix.rows.length).toBeGreaterThan(0);
  const matrixPerson = directory.people.find(({ id }) => id === matrix.rows[0]?.personId);
  expect(matrixPerson).toBeDefined();

  await page.goto(`/competency?projectId=${encodeURIComponent(project!.id)}`);
  await expect(page.getByRole('heading', { name: 'COMPETENCY', exact: true })).toBeVisible();
  await expect(page.getByText('SYNTHETIC · NOT AUTHORIZED FOR PRODUCTION')).toBeVisible();
  await expect(page.getByText('AUTHENTICATED PROJECT SCOPE', { exact: true })).toBeVisible();
  await expect(page.getByText(project!.name).first()).toBeVisible();
  await expect(page.getByText(project!.id).first()).toBeVisible();
  await expect(page.getByText('COMPETENCY MATRIX')).toBeVisible();
  await expect(page.getByText('BLOCKED WORK ALERTS')).toBeVisible();
  await expect(page.getByText(skills[0]!.displayId).first()).toBeVisible();
  await expect(page.getByText(skills[0]!.name).first()).toBeVisible();
  await expect(page.getByText(certifications[0]!.displayId).first()).toBeVisible();
  await expect(page.getByText(certifications[0]!.name).first()).toBeVisible();
  await expect(page.getByText(matrixPerson!.displayName).first()).toBeVisible();

  const skillDisplayId = `SKILL-SYN-E2E-${Date.now()}`;
  const skillWorkflow = page.locator('details').filter({ hasText: 'CATALOG · SKILL' });
  await skillWorkflow.getByText('CATALOG · SKILL').click();
  await skillWorkflow.getByLabel('DISPLAY ID').fill(skillDisplayId);
  await skillWorkflow.getByLabel('NAME').fill('Synthetic Playwright operator skill');
  await skillWorkflow
    .getByLabel('DESCRIPTION')
    .fill('Synthetic MES2 cockpit mutation proof owned by this Playwright run.');
  await skillWorkflow.getByRole('button', { name: 'CREATE SKILL' }).click();
  await expect(skillWorkflow.getByRole('status')).toContainText(
    `Skill ${skillDisplayId} recorded.`,
  );
  await expect(page.getByText(skillDisplayId).first()).toBeVisible();

  const updatedSkillsResponse = await page.request.get(
    `${e2eApiOrigin}/api/v1/mes/competency/skills`,
  );
  expect(updatedSkillsResponse.status()).toBe(200);
  const updatedSkills = (await updatedSkillsResponse.json()) as Array<{ displayId: string }>;
  expect(updatedSkills.some(({ displayId }) => displayId === skillDisplayId)).toBe(true);

  const activeRow = matrix.rows.find(({ status }) => status === 'ACTIVE');
  expect(activeRow).toBeDefined();
  const personResponse = await page.request.get(
    `${e2eApiOrigin}/api/v1/mes/competency/people/${encodeURIComponent(activeRow!.personId)}`,
  );
  expect(personResponse.status()).toBe(200);
  const person = (await personResponse.json()) as {
    qualifications: Array<{
      id: string;
      scopeRevisionId: string;
      status: string;
    }>;
  };
  const activeQualification = person.qualifications.find(
    ({ scopeRevisionId, status }) =>
      scopeRevisionId === activeRow!.scopeRevisionId && status === 'ACTIVE',
  );
  expect(activeQualification).toBeDefined();
  if (!activeQualification) {
    throw new Error('The API-backed matrix row has no active qualification to exercise.');
  }

  try {
    await page.goto(`/competency/people/${encodeURIComponent(activeRow!.personId)}`);
    const qualificationRow = page
      .locator('.fo-row')
      .filter({ hasText: activeQualification.scopeRevisionId })
      .first();
    await expect(qualificationRow).toContainText('ACTIVE');
    await qualificationRow.getByText('Record lifecycle event').click();
    await qualificationRow.getByLabel('ACTION').selectOption('SUSPEND');
    await qualificationRow
      .getByLabel('RATIONALE')
      .fill(`Synthetic Playwright lifecycle proof ${skillDisplayId}.`);
    await qualificationRow.getByRole('button', { name: 'RECORD EVENT' }).click();
    await expect(qualificationRow.getByRole('status')).toContainText('Lifecycle SUSPEND recorded.');
    await expect(qualificationRow).toContainText('SUSPENDED');

    const suspendedPersonResponse = await page.request.get(
      `${e2eApiOrigin}/api/v1/mes/competency/people/${encodeURIComponent(activeRow!.personId)}`,
    );
    expect(suspendedPersonResponse.status()).toBe(200);
    const suspendedPerson = (await suspendedPersonResponse.json()) as {
      qualifications: Array<{ id: string; status: string }>;
    };
    expect(
      suspendedPerson.qualifications.find(({ id }) => id === activeQualification.id)?.status,
    ).toBe('SUSPENDED');

    const lifecycleDetails = qualificationRow.locator('details');
    if (!(await lifecycleDetails.evaluate((details) => details.open))) {
      await qualificationRow.getByText('Record lifecycle event').click();
    }
    await qualificationRow.getByLabel('ACTION').selectOption('REINSTATE');
    await qualificationRow
      .getByLabel('RATIONALE')
      .fill(`Synthetic Playwright lifecycle restore ${skillDisplayId}.`);
    await qualificationRow.getByRole('button', { name: 'RECORD EVENT' }).click();
    await expect(qualificationRow.getByRole('status')).toContainText(
      'Lifecycle REINSTATE recorded.',
    );
    await expect(qualificationRow).toContainText('ACTIVE');

    const restoredPersonResponse = await page.request.get(
      `${e2eApiOrigin}/api/v1/mes/competency/people/${encodeURIComponent(activeRow!.personId)}`,
    );
    expect(restoredPersonResponse.status()).toBe(200);
    const restoredPerson = (await restoredPersonResponse.json()) as {
      qualifications: Array<{ id: string; status: string }>;
    };
    expect(
      restoredPerson.qualifications.find(({ id }) => id === activeQualification.id)?.status,
    ).toBe('ACTIVE');
  } finally {
    const cleanupPersonResponse = await page.request.get(
      `${e2eApiOrigin}/api/v1/mes/competency/people/${encodeURIComponent(activeRow!.personId)}`,
    );
    if (cleanupPersonResponse.status() === 200) {
      const cleanupPerson = (await cleanupPersonResponse.json()) as {
        qualifications: Array<{ id: string; status: string }>;
      };
      const cleanupQualification = cleanupPerson.qualifications.find(
        ({ id }) => id === activeQualification.id,
      );
      if (cleanupQualification?.status === 'SUSPENDED') {
        const cleanupResponse = await page.request.post(
          `${e2eApiOrigin}/api/v1/mes/competency/qualifications/${encodeURIComponent(activeQualification.id)}/lifecycle`,
          {
            headers: { 'idempotency-key': `mes2-e2e-cleanup-${randomUUID()}` },
            data: {
              action: 'REINSTATE',
              effectiveAt: new Date().toISOString(),
              rationale: 'Synthetic Playwright cleanup after interrupted lifecycle proof.',
            },
          },
        );
        expect(cleanupResponse.status()).toBe(201);
      }
    }
  }

  const sessionCookie = (await page.context().cookies()).find(
    ({ name }) => name === 'forgeops_session',
  );
  expect(sessionCookie?.httpOnly).toBe(true);

  expect(consoleErrors).toEqual([]);
});

test('MES2: operator traveler surface shows competency status panel', async ({ page }) => {
  await authenticateE2ePage(page, SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR);
  const instancesResponse = await page.request.get(`${e2eApiOrigin}/api/v1/mes/instances`);
  expect(instancesResponse.status()).toBe(200);
  const instances = (await instancesResponse.json()) as Array<{
    serializedUnitDisplayId: string;
  }>;
  expect(instances.length).toBeGreaterThan(0);

  await page.goto(`/travelers/${encodeURIComponent(instances[0]!.serializedUnitDisplayId)}`);
  await expect(page.getByRole('heading', { name: 'TRAVELER EXECUTION' })).toBeVisible();
  await expect(page.getByText(instances[0]!.serializedUnitDisplayId).first()).toBeVisible();
  await expect(page.getByText('COMPETENCY STATUS')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open competency matrix' })).toBeVisible();
  await expect(page.getByText(/AUTHORIZED|BLOCKED|UNAVAILABLE/u).first()).toBeVisible();
});
