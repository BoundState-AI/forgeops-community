// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

const apiOrigin =
  process.env['FORGEOPS_E2E_API_ORIGIN'] ??
  `http://localhost:${process.env['FORGEOPS_E2E_API_PORT'] ?? '4000'}`;
const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

test.setTimeout(120_000);

async function signInAsQuality(page: Page): Promise<void> {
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
}

async function syntheticProjectCard(page: Page): Promise<Locator> {
  await page.goto('/projects');
  const project = page.getByRole('listitem').filter({ hasText: 'Synthetic Pilot Project' });
  await expect(project).toHaveCount(1);
  return project;
}

async function openM25Matrix(page: Page): Promise<string> {
  const project = await syntheticProjectCard(page);
  await project.getByRole('link', { name: 'Tailor requirements' }).click();
  await expect(page.getByRole('heading', { name: 'Select source corpus' })).toBeVisible();

  const requirementSet = page
    .locator('section[aria-label="Available requirement sets"] article')
    .filter({ has: page.getByRole('heading', { name: 'synthetic-m25-pilot-requirements.json' }) });
  await expect(requirementSet).toHaveCount(1);
  await expect(requirementSet).toContainText('24 requirements');
  await requirementSet.getByRole('link', { name: 'Open matrix' }).click();
  await expect(page.getByRole('heading', { name: 'Assessment matrix' })).toBeVisible();
  return page.url();
}

function isValidSynTag(tag: string | null | undefined): tag is string {
  return typeof tag === 'string' && /^SYN-M25-\d{3}$/.test(tag);
}

async function getVisibleSourceTags(page: Page): Promise<string[]> {
  const articles = page.locator('article');
  const count = await articles.count();
  const tags: string[] = [];
  for (let i = 0; i < count; i++) {
    const article = articles.nth(i);
    const candidate = await article
      .getByText(/^SYN-M25-\d{3}$/)
      .first()
      .textContent();
    const t = (candidate ?? '').trim();
    if (isValidSynTag(t)) tags.push(t);
  }
  return tags;
}

async function assertNoSafeErrorAlertSurface(page: Page): Promise<void> {
  // Next's assertive route announcer is an accessibility surface, not an
  // application error. Preserve it while rejecting any non-empty domain alert.
  const alertText = await page
    .locator('[role="alert"]:not(#__next-route-announcer__)')
    .allTextContents();
  expect(alertText.every((text) => text.trim() === '')).toBe(true);
}

test('M2.5: Quality Engineer follows matrix View trace for SYN-M25-001 and sees full deterministic chain', async ({
  page,
}) => {
  await signInAsQuality(page);
  await openM25Matrix(page);

  const completeRequirement = page.locator('article').filter({ hasText: 'SYN-M25-001' }).first();
  await expect(completeRequirement).toBeVisible();
  await completeRequirement.getByRole('link', { name: 'View trace' }).click();

  await expect(page.getByRole('heading', { name: 'Trace · SYN-M25-001' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Source wording' })).toContainText(
    'complete verification chain for traceability demonstration',
  );
  await expect(
    page.getByRole('region', { name: 'Interpretation and applicability' }),
  ).toContainText('APPLICABLE');
  await expect(
    page.getByRole('region', { name: 'Implementation actions and owners' }),
  ).toContainText('M25-PILOT-COMPLETE-CHAIN');
  await expect(
    page.getByRole('region', { name: 'Verification methods and results' }),
  ).toContainText('VERIFIED');
  const evidence = page.getByRole('region', { name: 'Evidence' });
  await expect(evidence).toContainText('SUPPORTED');
  await expect(evidence).toContainText('Latest verification: VERIFIED');
  const governanceContext = page.getByRole('region', { name: 'Decision and risk context' });
  await expect(governanceContext).toContainText(/DEC-\d{6,}/);
  await expect(governanceContext).toContainText('Pinned decision revision');
  await expect(page.getByRole('region', { name: 'Derived gaps' })).toContainText(
    'No derived gaps for this requirement.',
  );
  await assertNoSafeErrorAlertSurface(page);
});

test('M2.5: View trace affordance works for every seeded matrix row in one bounded authenticated flow', async ({
  page,
}) => {
  await signInAsQuality(page);
  const matrixUrl = await openM25Matrix(page);

  const tags = await getVisibleSourceTags(page);
  expect(tags.length).toBe(24);
  expect(new Set(tags).size).toBe(24);
  expect(tags[0]).toBe('SYN-M25-001');
  expect(tags[tags.length - 1]).toBe('SYN-M25-024');

  for (const tag of tags) {
    const articleForTag = page.locator('article').filter({ hasText: tag }).first();
    await expect(articleForTag).toBeVisible();
    await articleForTag.getByRole('link', { name: 'View trace' }).click();

    await expect(page.getByRole('heading', { name: `Trace · ${tag}` })).toBeVisible({
      timeout: 10_000,
    });
    await assertNoSafeErrorAlertSurface(page);

    await page.goto(matrixUrl);
    await expect(page.getByRole('heading', { name: 'Assessment matrix' })).toBeVisible();
  }
});

test('M2.5: Traceability gap filters, immutable capture, and authenticated download work', async ({
  page,
}) => {
  await signInAsQuality(page);
  await openM25Matrix(page);
  const matrixTraceabilityLink = page.locator('a[href*="/tailoring/"][href$="/traceability"]');
  await expect(matrixTraceabilityLink).toHaveAccessibleName('Traceability');
  await matrixTraceabilityLink.click();
  await expect(page.getByRole('heading', { name: 'Traceability' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'All (24)' })).toBeVisible();

  const gapCases = [
    { label: 'Missing owner', code: 'MISSING_OWNER', sourceTag: 'SYN-M25-002' },
    { label: 'Missing method', code: 'MISSING_METHOD', sourceTag: 'SYN-M25-003' },
    { label: 'Missing result', code: 'MISSING_RESULT', sourceTag: 'SYN-M25-004' },
    { label: 'Missing evidence', code: 'MISSING_EVIDENCE', sourceTag: 'SYN-M25-005' },
  ] as const;

  for (const gapCase of gapCases) {
    const filter = page.getByRole('link', {
      name: new RegExp(`^${gapCase.label} \\(([1-9]\\d*)\\)$`),
    });
    await expect(filter).toBeVisible();
    await filter.click();
    await expect(page).toHaveURL(new RegExp(`filter=${gapCase.code}$`));
    await expect(page.getByRole('row').filter({ hasText: gapCase.sourceTag })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Capture traceability report' }).click();
  await expect(page.getByRole('status')).toHaveText('Report captured.');

  const reports = page.getByRole('region', { name: 'Captured reports' });
  const csvLink = reports.getByRole('link', { name: 'CSV' }).first();
  await expect(csvLink).toBeVisible();
  const href = await csvLink.getAttribute('href');
  expect(href, 'captured CSV proxy href').toBeTruthy();

  const response = await page.request.get(href as string);
  expect(response.status(), 'authenticated artifact download').toBe(200);
  expect(response.headers()['content-type'] ?? '').toMatch(/text\/csv|application\/octet-stream/);
  expect((await response.body()).length).toBeGreaterThan(100);
});

test('M2.5: Governance exposes seeded decision and risk revision pins', async ({ page }) => {
  await signInAsQuality(page);
  const project = await syntheticProjectCard(page);
  await project.getByRole('link', { name: 'Governance' }).click();
  await expect(page.getByRole('heading', { name: 'Governance' })).toBeVisible();

  const decisionLink = page.getByRole('link', { name: 'DEC-000001' });
  await expect(decisionLink).toBeVisible();
  await decisionLink.click();
  await expect(page.getByRole('heading', { name: /^DEC-\d{6,}$/ })).toBeVisible();
  const affected = page.getByRole('heading', { name: 'Active affected links' }).locator('..');
  await expect(affected).toContainText('AFFECTS');
  await expect(affected).toContainText('DECISION_REVISION');
  await expect(affected).toContainText('WorkItem');
  await expect(affected).toContainText('WORK_ITEM_VERSION');
  await expect(affected).toContainText('Document');
  await expect(affected).toContainText('DOCUMENT_REVISION');

  await page.getByRole('link', { name: 'Back to list' }).click();
  const riskLink = page.getByRole('link', { name: 'RISK-000001' });
  await expect(riskLink).toBeVisible();
  await riskLink.click();
  await expect(page.getByRole('heading', { name: /^RISK-\d{6,}$/ })).toBeVisible();
  await expect(page.locator('div').filter({ hasText: /^Current score:\s*4$/ })).toBeVisible();
  await expect(page.locator('div').filter({ hasText: /^Residual score:\s*1$/ })).toBeVisible();
  const mitigation = page
    .getByRole('heading', { name: 'Active mitigation links (WorkItem MITIGATES)' })
    .locator('..');
  await expect(mitigation).toContainText('MITIGATES');
  await expect(mitigation).toContainText('WORK_ITEM_VERSION');
  await expect(mitigation).toContainText('RISK_REVISION');
});
