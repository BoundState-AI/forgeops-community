// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

async function signIn(page: Page, email: string): Promise<void> {
  const login = await page.request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
    data: { email, password: seedPassword },
  });
  expect(login.status(), 'login').toBe(201);

  const sessionCookie = login.headers()['set-cookie']?.split(';')[0]?.split('=').slice(1).join('=');
  expect(sessionCookie, 'session cookie').toBeTruthy();

  await page.context().addCookies([
    {
      name: 'forgeops_session',
      value: sessionCookie as string,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/**
 * Quick entry sorts a busy queue oldest-first, so the item just filed can land
 * on its final page. Return that page and its display id instead of assuming a
 * locally used database has fewer than 25 queued records.
 */
async function fileAndOpen(page: Page, requesterUrgency: 'P1' | 'P3'): Promise<string> {
  await page.goto('/work');
  await expect(page.getByTestId('quick-entry-title')).toBeVisible();

  await page.getByTestId('quick-entry-title').fill(`Synthetic M1.3a browser ${Date.now()}`);
  await page.getByLabel(/Outcome/).fill('Synthetic browser verification of requester urgency.');
  await page.getByLabel(/Your urgency/).selectOption(requesterUrgency);
  await page.getByTestId('quick-entry-submit').click();

  const created = page.getByTestId('quick-entry-created');
  await expect(created).toBeVisible();
  const displayId = (await created.innerText()).match(/WORK-\d{6,}/)?.[0];
  expect(displayId, 'the filed work item reports a display id').toBeTruthy();

  await page.goto('/work');
  const total = Number(await page.getByTestId('triage-total').innerText());
  const lastPageOffset = Math.max(0, Math.floor((total - 1) / 25) * 25);

  if (lastPageOffset > 0) {
    await page.goto(`/work?offset=${String(lastPageOffset)}`);
  }

  await expect(page.getByTestId(`triage-form-${displayId as string}`)).toBeVisible();

  return displayId as string;
}

test('M1.3a: an Engineer records P1 requester urgency separately from approved priority', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  const displayId = await fileAndOpen(page, 'P1');
  const form = page.getByTestId(`triage-form-${displayId}`);
  const row = form.locator('xpath=..');

  await expect(row).toContainText(/requester urgency\s+P1/i);
  await expect(row).toContainText(/priority\s+missing/i);
});

test('M1.3a: a programme/project manager sees P0 and P1 unavailable in triage', async ({
  page,
}) => {
  // Use a fresh P3 fixture rather than whatever happens to be first in a
  // developer's queue: a current P0/P1 stays selected (but locked) so a
  // person can save a different field without changing it.
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  const displayId = await fileAndOpen(page, 'P3');
  const queueOffset = new URL(page.url()).searchParams.get('offset') ?? '0';

  await signIn(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email);
  await page.goto(`/work?offset=${queueOffset}`);

  const priority = page.getByTestId(`triage-form-${displayId}`).locator('select[name="priority"]');
  await expect(priority).toBeVisible();
  // Playwright's `toBeDisabled` deliberately targets form controls; an
  // `option` is disabled by its own HTML attribute, which is what a browser
  // honours inside this select.
  await expect(priority.locator('option[value="P0"]')).toHaveAttribute('disabled', '');
  await expect(priority.locator('option[value="P1"]')).toHaveAttribute('disabled', '');
  await expect(
    page.getByText('P0/P1 priority changes require a Functional Manager.').first(),
  ).toBeVisible();
});

test('M1.3a: a Functional Manager can save a P1 approved priority through triage', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  const displayId = await fileAndOpen(page, 'P3');

  // Preserve the queue location while switching identity; a newly filed item
  // remains in the queue because this test deliberately does not assign it an
  // owner or transition it.
  const queueOffset = new URL(page.url()).searchParams.get('offset') ?? '0';
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email);
  await page.goto(`/work?offset=${queueOffset}`);

  const form = page.getByTestId(`triage-form-${displayId}`);
  await expect(form).toBeVisible();
  await form.locator('select[name="priority"]').selectOption('P1');
  await form.getByRole('button', { name: 'Save' }).click();

  await expect(form.getByText(`Saved ${displayId}.`)).toBeVisible();
  await expect(form.locator('select[name="priority"]')).toHaveValue('P1');
});
