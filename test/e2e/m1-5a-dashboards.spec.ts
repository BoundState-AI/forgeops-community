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

test('M1.5a: a member can open a personal dashboard with bounded drill-down cards', async ({
  page,
}) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  await page.goto('/work/dashboard');

  await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible();
  await expect(page.getByTestId('dashboard-metrics')).toBeVisible();
  await expect(page.getByText(/Every number is a bounded/)).toBeVisible();
});

test('M1.5a: a manager sees team dashboard groups and a member does not', async ({ page }) => {
  await signIn(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email);
  await page.goto('/work/dashboard');

  await expect(page.getByRole('heading', { name: 'Manager view' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Team workload' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Priority distribution' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Blocked by cause' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Operational analysis' })).toBeVisible();
  const analysis = page.getByTestId('operational-analysis');
  await expect(analysis).toBeVisible();
  await expect(analysis.locator('[data-testid^="analysis-metric-"]')).toHaveCount(9);
  const firstSource = analysis.getByRole('link').first();
  await expect(firstSource).toBeVisible();
  await expect(firstSource).toHaveAttribute('href', /^\/(?!\/)/);

  await signIn(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER.email);
  await page.goto('/work/dashboard');
  await expect(page.getByRole('heading', { name: 'Manager view' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Operational analysis' })).toHaveCount(0);
});
