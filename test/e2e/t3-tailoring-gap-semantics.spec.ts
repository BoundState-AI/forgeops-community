// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

function seededCorpusCard(page: import('@playwright/test').Page) {
  return page.locator('section[aria-label="Available requirement sets"] article').filter({
    has: page.getByRole('heading', { name: 'synthetic-t2-tailoring-requirements.json' }),
  });
}

/**
 * T3's browser contract: a quality engineer configures an immutable vocabulary,
 * records the human assessment it governs with frozen-artifact evidence, and
 * sees the resulting durable gap and typed closure-action guard. No model call
 * is involved: the model remains advisory and this is a human authority path.
 */
test('T3: given a semantic gap code, when a quality engineer adjudicates through the browser, then evidence and closure actions remain durable', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const nonce = `${Date.now()}`;
  const schemeName = `Synthetic T3 browser scheme ${nonce}`;
  const codeId = `T3_BROWSER_GAP_${nonce}`;

  await page.goto('/login?next=/directory');
  await page.getByLabel('Email').fill(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email);
  await page.getByLabel('Password').fill(seedPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/directory$/);

  await page.getByRole('link', { name: 'Projects' }).click();
  const syntheticProject = page
    .getByRole('listitem')
    .filter({ hasText: 'Synthetic Pilot Project' });
  await expect(syntheticProject).toHaveCount(1);
  await syntheticProject.getByRole('link', { name: 'Tailor requirements' }).click();
  await page.getByRole('link', { name: 'Schemes' }).click();
  await expect(page.getByRole('heading', { name: 'Tailoring schemes' })).toBeVisible();

  await page.getByLabel('Scheme name').fill(schemeName);
  await page.getByLabel('Code ID').fill(codeId);
  await page.getByLabel('Label').fill('Synthetic browser gap');
  await page
    .getByLabel('Definition')
    .fill('A synthetic browser-only code that requires evidence and opens a durable gap.');
  await page.getByLabel('Requires artifact-bound evidence').check();
  await page.getByLabel('Creates a gap from a human assessment').check();
  await page.getByLabel('Requires external acceptance to close its gap').check();
  await page.getByRole('button', { name: 'Create scheme' }).click();
  await expect(page.getByRole('status')).toContainText('Scheme created. It is ready for use.');

  await page.getByRole('link', { name: 'Tailoring matrix' }).click();
  await seededCorpusCard(page).getByRole('link', { name: 'Open matrix' }).click();
  await expect(page.getByRole('heading', { name: 'Assessment matrix' })).toBeVisible();

  let requirement = page.locator('article').filter({ hasText: 'SYN-T2-001' }).first();
  // A full suite may follow another valid T3 walk against the same seeded
  // database. Reassessment is the real history-preserving product path, so
  // accept either initial adjudication or deliberate revision.
  await requirement.getByRole('link', { name: /^(Assess requirement|Revise assessment)$/ }).click();
  const assessment = page.getByTestId('tailoring-assessment-form');
  await expect(assessment).toBeVisible();
  const codeSelect = assessment.locator('#tailoring-code');
  const selectedCodeValue = await codeSelect
    .locator('option')
    .evaluateAll(
      (options, targetCode) =>
        options.find((option) => option.textContent?.startsWith(targetCode))?.value,
      codeId,
    );
  expect(selectedCodeValue, 'the active semantic code must be selectable').toBeTruthy();
  await codeSelect.selectOption(selectedCodeValue as string);
  await assessment
    .locator('#tailoring-rationale')
    .fill('The synthetic browser walk records the unresolved condition as a human judgement.');
  const evidenceArtifactSelect = assessment.locator(
    'select[name="evidenceArtifactDocumentRevisionId"]',
  );
  const selectedArtifact = await evidenceArtifactSelect
    .locator('option')
    .nth(1)
    .evaluate((option) => ({ id: (option as HTMLOptionElement).value, label: option.textContent }));
  expect(selectedArtifact.id, 'a seeded frozen artifact must be selectable').toBeTruthy();
  expect(selectedArtifact.label, 'a selected artifact must identify its revision').toBeTruthy();
  await evidenceArtifactSelect.selectOption(selectedArtifact.id);
  await assessment
    .locator('textarea[name="evidenceSummary"]')
    .fill('The released synthetic source revision is deliberately cited as frozen evidence.');
  await assessment.locator('input[name="evidenceSourceLabel"]').fill('Synthetic released source');
  await assessment.getByRole('button', { name: 'Save assessment' }).click();
  await expect(assessment.getByRole('status')).toContainText('Assessment saved.');

  await page.getByRole('link', { name: 'Close editor' }).click();
  requirement = page.locator('article').filter({ hasText: 'SYN-T2-001' }).first();
  await expect(requirement).toContainText(codeId);
  const evidence = requirement.getByLabel('Assessment evidence');
  await expect(evidence).toContainText(selectedArtifact.id);
  await expect(evidence).toContainText('SHA-256');
  await expect(evidence).toContainText(selectedArtifact.label as string);
  const gap = requirement.getByLabel('Gap closure');
  await expect(gap).toContainText('External acceptance: required before closure');
  await expect(gap).toContainText('No typed closure action is linked yet.');

  await page.getByRole('link', { name: 'Gap history' }).click();
  await expect(page.getByRole('heading', { name: 'Gap history' })).toBeVisible();
  await expect(
    page
      .locator('article')
      .filter({
        hasText:
          'The synthetic browser walk records the unresolved condition as a human judgement.',
      })
      .first(),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Tailoring matrix' }).click();
  await seededCorpusCard(page).getByRole('link', { name: 'Open matrix' }).click();

  await page.getByRole('link', { name: 'gaps', exact: true }).click();
  await expect(page.locator('article').filter({ hasText: codeId })).toHaveCount(1);
  requirement = page.locator('article').filter({ hasText: codeId }).first();
  const filteredGap = requirement.getByLabel('Gap closure');
  await filteredGap.locator('select[name="workItemId"]').selectOption({ index: 1 });
  await filteredGap.getByRole('button', { name: 'Link closure action' }).click();
  await expect(filteredGap.getByRole('status')).toContainText('Closure action linked.');

  await filteredGap
    .getByLabel('Closure rationale')
    .fill('The browser correctly asks the server to evaluate closure preconditions.');
  await filteredGap.getByLabel('External acceptance reference').fill(`SYN-T3-${nonce}`);
  await filteredGap.getByLabel('External acceptance time').fill('2026-08-03T12:00');
  await filteredGap.getByRole('button', { name: 'Close gap' }).click();
  await expect(filteredGap.getByRole('alert')).toContainText('remains open');
});
