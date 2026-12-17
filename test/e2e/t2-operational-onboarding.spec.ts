// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

async function openSyntheticMatrix(
  page: Page,
  email = SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
): Promise<void> {
  await page.goto('/login?next=/directory');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(seedPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/directory$/);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { name: 'Project view' })).toBeVisible();

  const syntheticProject = page
    .getByRole('listitem')
    .filter({ hasText: 'Synthetic Pilot Project' });
  await expect(syntheticProject).toHaveCount(1);
  await syntheticProject.getByRole('link', { name: 'Tailor requirements' }).click();
  await expect(page.getByRole('heading', { name: 'Select source corpus' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'synthetic-t2-tailoring-requirements.json' }),
  ).toBeVisible();

  await page
    .locator('section[aria-label="Available requirement sets"] article')
    .filter({
      has: page.getByRole('heading', { name: 'synthetic-t2-tailoring-requirements.json' }),
    })
    .getByRole('link', { name: 'Open matrix' })
    .click();
  await expect(page.getByRole('heading', { name: 'Assessment matrix' })).toBeVisible();
}

test('T2: a seeded engineer can reach the synthetic tailoring matrix through the browser', async ({
  page,
}) => {
  await openSyntheticMatrix(page);
  await expect(page.getByText('SYN-T2-001', { exact: true })).toBeVisible();
  const smokeRequirement = page.locator('article').filter({ hasText: 'SYN-T2-001' }).first();
  await expect(
    smokeRequirement.getByText(
      'Ask the assistant for a grounded proposal. It cannot change this assessment.',
    ),
  ).toBeVisible();
});

test('M2.3: a person can inspect parent lineage and all four independent status axes', async ({
  page,
}) => {
  await openSyntheticMatrix(page);

  const childRequirement = page.locator('article').filter({ hasText: 'SYN-M2-3-001(a)' }).first();
  await expect(childRequirement.getByText('Child of SYN-M2-3-001', { exact: true })).toBeVisible();

  const axes = childRequirement.locator('dl[aria-label="Requirement status axes"]');
  await expect(axes.getByText('Applicability', { exact: true })).toBeVisible();
  await expect(axes.getByText('Implementation', { exact: true })).toBeVisible();
  await expect(axes.getByText('Verification', { exact: true })).toBeVisible();
  await expect(axes.getByText('Evidence', { exact: true })).toBeVisible();
  await expect(axes.getByText('UNDETERMINED', { exact: false })).toBeVisible();
  await expect(axes.getByText('NOT_ASSESSED', { exact: false })).toHaveCount(3);
  await expect(axes.getByText('LEGACY_DEFAULT', { exact: false })).toHaveCount(4);
});

test('M2.3: an Engineer records NOT_APPLICABLE only after independent Quality approval', async ({
  page,
  browser,
  baseURL,
}) => {
  await openSyntheticMatrix(page);

  const sourceTag = 'SYN-M2-3-001(b)';
  const engineerRequirement = page.locator('article').filter({ hasText: sourceTag }).first();
  await engineerRequirement.getByRole('link', { name: 'Assess requirement' }).click();

  const engineerForm = page.getByTestId('tailoring-assessment-form');
  await engineerForm.getByLabel('Applicability').selectOption('NOT_APPLICABLE');
  await engineerForm
    .getByLabel('Rationale (optional)')
    .fill('The reviewed project scope excludes the simulated reviewer item.');
  await engineerForm.getByRole('button', { name: 'Create approval request' }).click();
  await expect(engineerForm.getByText('Request created.', { exact: false })).toBeVisible();

  const requestId = await engineerForm.getByLabel('Approval request ID').inputValue();
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);

  if (baseURL === undefined) {
    throw new Error('The ForgeOps browser test requires a configured base URL.');
  }

  const approverContext = await browser.newContext({ baseURL });
  const approverPage = await approverContext.newPage();

  try {
    await openSyntheticMatrix(approverPage, SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email);
    const approverRequirement = approverPage
      .locator('article')
      .filter({ hasText: sourceTag })
      .first();
    await approverRequirement.getByRole('link', { name: 'Assess requirement' }).click();

    const approverForm = approverPage.getByTestId('tailoring-assessment-form');
    await approverForm.getByLabel('Applicability').selectOption('NOT_APPLICABLE');
    await approverForm.getByLabel('Approval request ID').fill(requestId);
    await approverForm.getByRole('button', { name: 'Approve as Quality Engineer' }).click();
    await expect(
      approverForm.getByText('Independent approval recorded.', { exact: false }),
    ).toBeVisible();
  } finally {
    await approverContext.close();
  }

  await engineerForm.getByRole('button', { name: 'Save assessment' }).click();
  await expect(engineerForm.getByText('Assessment saved.', { exact: true })).toBeVisible();
  await expect(
    engineerRequirement
      .locator('dl[aria-label="Requirement status axes"]')
      .getByText('NOT_APPLICABLE', { exact: false }),
  ).toBeVisible();
});
