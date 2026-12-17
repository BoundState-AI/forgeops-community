// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE, SYNTHETIC_WORK_ITEM_TITLES } from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

/**
 * The M1.2 done-when: "timed e2e test creates a work item in <60s of
 * interaction steps".
 *
 * Measured across the interaction only — the clock starts once the form is
 * interactive and stops when the filed item's display id is on screen. Login,
 * navigation and application boot are excluded because they are not entry, and
 * because `next start` compiles a route on first request, which would measure
 * the bundler rather than the person.
 */
const ENTRY_BUDGET_MS = 60_000;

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

test('M1.2: quick entry files a work item in under sixty seconds of interaction', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);

  // Warm the route first: the first request to a production Next build
  // compiles it, and that cost belongs to the server, not to intake.
  await page.goto('/work');
  await expect(page.getByTestId('quick-entry-title')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('quick-entry-title')).toBeVisible();

  const title = `Synthetic timed intake ${Date.now()}`;
  const startedAt = Date.now();

  await test.step('fill and submit the quick-entry form', async () => {
    await page.getByTestId('quick-entry-title').fill(title);
    await page.getByLabel(/Outcome/).fill('Synthetic outcome captured by the timed intake test.');
    await page.getByTestId('quick-entry-submit').click();
  });

  await test.step('see the filed item confirmed', async () => {
    await expect(page.getByTestId('quick-entry-created')).toBeVisible();
    await expect(page.getByTestId('quick-entry-created')).toContainText(/WORK-\d{6,}/);
  });

  const elapsedMs = Date.now() - startedAt;

  expect(
    elapsedMs,
    `quick entry took ${elapsedMs}ms, over the ${ENTRY_BUDGET_MS}ms interaction budget`,
  ).toBeLessThan(ENTRY_BUDGET_MS);
});

test('M1.2: the queue shows work awaiting triage and names what each is missing', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email);
  await page.goto('/work');

  await expect(page.getByRole('heading', { name: /Awaiting triage/ })).toBeVisible();

  const queue = page.getByTestId('triage-queue');
  await expect(queue).toBeVisible();

  // The seeded pair is filed with neither an owner nor a priority, which is
  // exactly what the queue exists to show.
  await expect(queue.getByText('missing').first()).toBeVisible();
});

test('M1.2: typing a title that already exists surfaces the duplicate before filing', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  await page.goto('/work');

  // The seed carries a deliberate near-duplicate pair; typing one of them must
  // surface the other while the form is still open.
  await page.getByTestId('quick-entry-title').fill(SYNTHETIC_WORK_ITEM_TITLES.NEAR_DUPLICATE);

  await expect(page.getByTestId('duplicate-candidates')).toBeVisible();
  await expect(page.getByTestId('duplicate-candidates')).toContainText(/WORK-\d{6,}/);
  // Advisory, not a gate: the submit control stays available.
  await expect(page.getByTestId('quick-entry-submit')).toBeEnabled();
});

/**
 * Files an item and returns to it on whatever queue page it lands on.
 *
 * The queue is bounded and ordered oldest-first, so on any database with more
 * than a page of untriaged work — which is every database that has been used —
 * a newly filed item is on the last page, not the first. Paging to it is what a
 * person would do, and it is what makes this walk independent of how much
 * history the database already holds.
 */
async function fileAndOpen(page: Page, title: string, outcome: string): Promise<string> {
  await page.getByTestId('quick-entry-title').fill(title);
  await page.getByLabel(/Outcome/).fill(outcome);
  await page.getByTestId('quick-entry-submit').click();

  const created = page.getByTestId('quick-entry-created');
  await expect(created).toBeVisible();

  const displayId = (await created.innerText()).match(/WORK-\d{6,}/)?.[0];
  expect(displayId, 'the filed item reports a display id').toBeTruthy();

  await page.goto('/work');

  const total = Number(await page.getByTestId('triage-total').innerText());
  const lastPageOffset = Math.max(0, Math.floor((total - 1) / 25) * 25);

  if (lastPageOffset > 0) {
    await page.goto(`/work?offset=${String(lastPageOffset)}`);
  }

  await expect(page.getByTestId(`triage-form-${displayId as string}`)).toBeVisible();

  return displayId as string;
}

test('M1.2: the triage queue establishes owner, priority and approver, and moves the item', async ({
  page,
}) => {
  // The Implementation Plan's slice text is "triage queue establishing owner,
  // priority, approver, acceptance criteria" — establishing them, not only
  // reporting them missing. This walks that whole act through the interface.
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email);
  await page.goto('/work');

  const displayId = await fileAndOpen(
    page,
    `Synthetic triage walkthrough ${Date.now()}`,
    'Synthetic item for the triage walk.',
  );
  const form = page.getByTestId(`triage-form-${displayId}`);

  // Owner and priority are what the transition contract requires; approver and
  // acceptance criteria are the rest of what the slice says triage establishes.
  //
  // The owner is somebody else. Per D-0028 an assignment authority may not name
  // themselves into a slot that authorizes a later act, and the person driving
  // this walk is a programme/project manager — so selecting themselves would be
  // refused. Triaging does not require owning: PROGRAM_PROJECT_MANAGER carries
  // the Submitted -> Triaged edge by directory role.
  await form
    .locator('select[name="accountableOwnerPersonId"]')
    .selectOption({ label: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName });
  await form.locator('select[name="priority"]').selectOption('P2');
  await form
    .locator('select[name="approverPersonId"]')
    .selectOption({ label: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName });
  await form.locator('textarea[name="acceptanceCriteria"]').fill('The synthetic walk completes.');

  await form.getByRole('button', { name: 'Complete triage' }).click();

  // Surface the server's reason when this fails, rather than only reporting
  // that a success element never appeared.
  const failure = form.getByTestId('triage-error');

  if (await failure.isVisible().catch(() => false)) {
    throw new Error(`triage was refused: ${await failure.innerText()}`);
  }

  await expect(page.getByTestId(`triage-complete-${displayId}`)).toBeVisible();

  // Triaged work is no longer awaiting triage, so it leaves the queue.
  await page.reload();
  await expect(page.getByTestId(`triage-form-${displayId}`)).toHaveCount(0);
});

test('M1.2: triage refuses to complete without an owner, and says so', async ({ page }) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email);
  await page.goto('/work');

  const displayId = await fileAndOpen(
    page,
    `Synthetic triage refusal ${Date.now()}`,
    'Synthetic item for the refusal walk.',
  );
  const form = page.getByTestId(`triage-form-${displayId}`);
  // Priority only: the server, not the form, is what refuses this.
  await form.locator('select[name="priority"]').selectOption('P3');
  await form.getByRole('button', { name: 'Complete triage' }).click();

  const error = form.getByTestId('triage-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText(/owner/i);

  // The refusal is on the move, not on the edit: what was set is still saved.
  await page.reload();
  await expect(
    page.getByTestId(`triage-form-${displayId}`).locator('select[name="priority"]'),
  ).toHaveValue('P3');
});
