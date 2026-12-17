// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';
import {
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_WORK_ITEM_TITLES,
  type WorkItem,
} from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

const apiOrigin = e2eApiOrigin;
const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

test.setTimeout(120_000);

async function signInAsQuality(page: Page): Promise<string> {
  const login = await page.request.post(`${apiOrigin}/api/v1/auth/credentials/login`, {
    data: { email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email, password: seedPassword },
  });
  expect(login.status(), 'login').toBe(201);
  const sessionToken = login.headers()['set-cookie']?.split(';')[0]?.split('=').slice(1).join('=');
  expect(sessionToken, 'session cookie').toBeTruthy();
  await page.context().addCookies([
    {
      name: 'forgeops_session',
      value: sessionToken as string,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  return sessionToken as string;
}

async function loadSyntheticWorkItems(page: Page, sessionToken: string): Promise<WorkItem[]> {
  const response = await page.request.get(
    `${apiOrigin}/api/v1/work-items?projectId=${encodeURIComponent(SYNTHETIC_PROJECT_ID)}`,
    { headers: { cookie: `forgeops_session=${sessionToken}` } },
  );
  expect(response.status(), 'work item list').toBe(200);
  return (await response.json()) as WorkItem[];
}

async function openForm(page: Page, buttonName: string, fieldLabel: string): Promise<void> {
  const field = page.getByLabel(fieldLabel);
  await expect(async () => {
    if (!(await field.isVisible())) {
      await page.getByRole('button', { name: buttonName }).click();
    }
    await expect(field).toBeVisible();
  }).toPass({ timeout: 10_000 });
}

test('M2.4: quality can operate relationships, evidence, and baselines from a work item', async ({
  page,
}, testInfo) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const sessionToken = await signInAsQuality(page);
  const workItems = await loadSyntheticWorkItems(page, sessionToken);
  const workItem = workItems.find((item) => item.title === SYNTHETIC_WORK_ITEM_TITLES.TRIAGED);
  expect(workItem, 'seeded triaged work item').toBeTruthy();

  await page.goto(`/work/${workItem!.id}`);
  await expect(page.getByRole('heading', { name: workItem!.title })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Relationships' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Evidence', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Baselines' })).toBeVisible();
  await expect(page.locator('[data-nextjs-dialog]')).toHaveCount(0);

  const uniqueSuffix = `${String(Date.now())}-${testInfo.workerIndex}`;
  const relationshipRationale = `M2.4 browser relationship ${uniqueSuffix}`;

  const evidenceSystem = `forgeops-browser-${uniqueSuffix}`;
  const evidenceHash = createHash('sha256').update(evidenceSystem).digest('hex');
  await openForm(page, 'Create evidence record', 'Kind');
  const recordForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Create record' }) });
  await recordForm.getByLabel('Kind').fill('M24_BROWSER_REPORT');
  await recordForm.getByLabel('Content hash').fill(evidenceHash);
  await recordForm.getByLabel('Originating system').fill(evidenceSystem);
  await recordForm.getByLabel('Data reference').fill(`synthetic://m24/browser/${uniqueSuffix}`);
  await recordForm.getByRole('button', { name: 'Create record' }).click();
  const recordCreated = page.getByText(/^Created record [0-9a-f-]{36}$/);
  await expect(recordCreated).toBeVisible();
  const recordId = (await recordCreated.innerText()).match(/[0-9a-f-]{36}/)?.[0];
  expect(recordId, 'created evidence record id').toBeTruthy();

  const evidenceRecord = page
    .getByTestId('ev-linked-records')
    .getByRole('listitem')
    .filter({ hasText: evidenceSystem });
  await expect(evidenceRecord).toContainText(evidenceHash);

  await openForm(page, 'Create relationship', 'Target object id');
  const relationshipForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Create', exact: true }) });
  await relationshipForm.locator('select[name="type"]').selectOption('RELATES_TO');
  await relationshipForm.locator('select[name="targetObjectType"]').selectOption('EvidenceRecord');
  await relationshipForm.getByLabel('Target object id').fill(recordId!);
  await relationshipForm.getByLabel('Rationale').fill(relationshipRationale);
  await relationshipForm.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(/^Created [0-9a-f-]{36}$/)).toBeVisible();

  const relationship = page
    .getByTestId('rel-list')
    .getByRole('listitem')
    .filter({ hasText: relationshipRationale });
  await expect(relationship).toContainText('RELATES_TO');
  await relationship.getByLabel('Retire rationale').fill('M2.4 browser retirement');
  await relationship.getByRole('button', { name: 'Retire' }).click();
  await expect(page.getByText('Relationship retired.')).toBeVisible();
  await expect(relationship).toContainText('RETIRED');

  await evidenceRecord.getByLabel('Rationale').fill('M2.4 browser verification');
  await evidenceRecord.getByRole('button', { name: 'Record verification' }).click();
  await expect(evidenceRecord).toContainText('Latest verification: VERIFIED');

  await openForm(page, 'Create bundle revision', 'Completeness');
  const bundleForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Create revision' }) });
  await bundleForm.getByLabel('Completeness').selectOption('COMPLETE');
  await bundleForm.getByLabel('Originating system').fill(evidenceSystem);
  await bundleForm.getByRole('button', { name: 'Create revision' }).click();
  const bundleCreated = page.getByText(/^Created bundle [0-9a-f-]{36}, revision [0-9a-f-]{36}$/);
  await expect(bundleCreated).toBeVisible();
  const bundleId = (await bundleCreated.innerText()).match(/bundle ([0-9a-f-]{36})/)?.[1];
  expect(bundleId, 'created evidence bundle id').toBeTruthy();

  const evidenceBundle = page
    .getByTestId('ev-linked-bundles')
    .getByRole('listitem')
    .filter({ hasText: bundleId! })
    .first();
  await expect(evidenceBundle).toContainText('Revision 1');
  await expect(evidenceBundle).toContainText(`WorkItem ${workItem!.id}`);
  await evidenceBundle.getByLabel('Rationale').fill('M2.4 bundle verification');
  await evidenceBundle.getByRole('button', { name: 'Record verification' }).click();
  await expect(evidenceBundle).toContainText('Latest verification: VERIFIED');

  const requirementSetText = await page
    .getByTestId('base-list')
    .getByText(/^requirement set [0-9a-f-]{36}$/)
    .first()
    .innerText();
  const requirementSetId = requirementSetText.match(/[0-9a-f-]{36}/)?.[0];
  expect(requirementSetId, 'seeded requirement set id').toBeTruthy();

  await openForm(page, 'Capture baseline', 'Requirement set id');
  const captureForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Capture', exact: true }) });
  await captureForm.getByLabel('Requirement set id').fill(requirementSetId!);
  await captureForm.getByRole('button', { name: 'Capture', exact: true }).click();
  await expect(page.getByText(/^Captured [0-9a-f-]{36}$/)).toBeVisible();

  const newestBaseline = page.getByTestId('base-list').getByRole('listitem').first();
  await newestBaseline.getByLabel('evaluate bounded impact').check();
  await newestBaseline.getByRole('button', { name: 'Reproduce' }).click();
  await expect(page.getByText(/Stored hash valid: true/)).toBeVisible();
  await expect(page.getByText(/Impact batch items: \d+/)).toBeVisible();
  await expect(newestBaseline).toContainText(/COMPLETE|TRUNCATED/);

  await page.screenshot({ path: testInfo.outputPath('m2-4-work-item.png'), fullPage: true });
  expect(pageErrors).toEqual([]);
});
