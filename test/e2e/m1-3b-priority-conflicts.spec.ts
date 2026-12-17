// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE, SYNTHETIC_WORK_ITEM_TITLES } from '@forgeops/shared';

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

test('M1.3b: a Functional Manager sees the synthetic competing-priority queue', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email);
  await page.goto('/work');

  await expect(page.getByRole('heading', { level: 2, name: /Competing priorities/ })).toBeVisible();
  const queue = page.getByTestId('priority-conflict-queue');
  await expect(queue).toBeVisible();
  const fixtureConflict = queue
    .locator('li')
    .filter({ hasText: SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_FIRST })
    .first();
  await expect(fixtureConflict).toContainText(/manager:/i);
  await expect(fixtureConflict.getByRole('button', { name: 'Resolve' })).toBeVisible();
});

test('M1.3b: the execution holder sees the escalation without resolution authority', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.email);
  await page.goto('/work');

  const queue = page.getByTestId('priority-conflict-queue');
  await expect(queue).toBeVisible();
  const fixtureConflict = queue
    .locator('li')
    .filter({ hasText: SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_FIRST })
    .first();
  await expect(fixtureConflict).toContainText(/The recorded manager will acknowledge or resolve/);
  await expect(fixtureConflict.getByRole('button', { name: 'Resolve' })).toHaveCount(0);
});
