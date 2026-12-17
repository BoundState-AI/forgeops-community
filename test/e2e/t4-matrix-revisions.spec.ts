// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function downloadStoredArtifact(
  page: Page,
  link: Locator,
  expectedFilename: RegExp,
  hashSource: Locator = link,
): Promise<Buffer> {
  const hashText = await hashSource.textContent();
  const displayedHash = hashText?.match(/[a-f0-9]{64}/i)?.[0];

  expect(displayedHash, 'the frozen report must disclose its stored artifact SHA-256').toBeTruthy();

  const downloadPromise = page.waitForEvent('download');
  await link.click();
  const download: Download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(expectedFilename);

  const downloadedPath = await download.path();
  expect(downloadedPath, 'the browser must receive the stored artifact bytes').not.toBeNull();
  const bytes = await readFile(downloadedPath as string);

  expect(sha256(bytes)).toBe(displayedHash);

  return bytes;
}

/**
 * T4 browser contract: freezing is an honest status report, so a permitted
 * engineer sees unresolved work survive the freeze. Downloads are checked
 * against the SHA-256 displayed for the exact stored bytes, covering the CSV,
 * XLSX, and non-compliance closure plan DOCX artifacts stored at freeze time.
 */
test('T4: an engineer can freeze an unresolved matrix and verify its stored exports', async ({
  page,
}) => {
  test.setTimeout(60_000);

  await page.goto('/login?next=/directory');
  await page.getByLabel('Email').fill(SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  await page.getByLabel('Password').fill(seedPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/directory$/);

  await page.getByRole('link', { name: 'Projects' }).click();
  const syntheticProject = page
    .getByRole('listitem')
    .filter({ hasText: 'Synthetic Pilot Project' });
  await expect(syntheticProject).toHaveCount(1);
  await syntheticProject.getByRole('link', { name: 'Tailor requirements' }).click();
  const syntheticRequirementSet = page
    .locator('article')
    .filter({ hasText: 'synthetic-t2-tailoring-requirements.json' });
  await expect(syntheticRequirementSet).toHaveCount(1);
  await syntheticRequirementSet.getByRole('link', { name: 'Open matrix' }).click();
  await expect(page.getByRole('heading', { name: 'Assessment matrix' })).toBeVisible();

  const freezePanel = page.getByLabel('Freeze matrix status report');
  await expect(freezePanel).toContainText(
    'Undecided requirements, open gaps, and open closure actions remain visible in the report; freezing does not assert completion.',
  );
  await freezePanel.getByRole('button', { name: 'Freeze status report' }).click();
  await expect(freezePanel.getByRole('status')).toContainText('Status report frozen.');
  await freezePanel.getByRole('link', { name: 'View stored report' }).click();

  await expect(page.getByRole('heading', { name: 'Matrix revision' })).toBeVisible();
  await expect(
    page.getByText('truthful record of the selected matrix at that instant'),
  ).toBeVisible();
  const frozenStatus = page.getByLabel('Frozen report status');
  const undecidedMetric = frozenStatus.locator('div').filter({ hasText: 'Undecided' });
  await expect(undecidedMetric).toHaveCount(1);
  await expect(undecidedMetric).toHaveText(/Undecided[1-9]\d*/);

  const csvBytes = await downloadStoredArtifact(
    page,
    page.getByRole('link', { name: 'Download CSV' }),
    /^forgeops-matrix-revision-.+\.csv$/,
  );
  expect(csvBytes.toString('utf8')).toContain('SYN-T2-001');

  const xlsxBytes = await downloadStoredArtifact(
    page,
    page.getByRole('link', { name: 'Download XLSX' }),
    /^forgeops-matrix-revision-.+\.xlsx$/,
  );
  expect(xlsxBytes.subarray(0, 2).toString('ascii')).toBe('PK');

  const docxBytes = await downloadStoredArtifact(
    page,
    page.getByRole('link', { name: 'Closure plan (DOCX)' }),
    /^forgeops-matrix-revision-.+\.docx$/,
  );
  expect(docxBytes.subarray(0, 2).toString('ascii')).toBe('PK');
});
