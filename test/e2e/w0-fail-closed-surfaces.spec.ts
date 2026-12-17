// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { expect, test } from '@playwright/test';

import { e2eApiOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

test.beforeEach(async ({ page }) => {
  const login = await page.request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
    data: {
      email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
      password: seedPassword,
    },
  });
  expect(login.status(), 'synthetic engineer login').toBe(201);
  const sessionCookie = login.headers()['set-cookie']?.split(';')[0]?.split('=').slice(1).join('=');
  expect(sessionCookie, 'authenticated session cookie').toBeTruthy();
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
});

test('registry navigation exposes MES6 and omits the unavailable knowledge surface', async ({
  page,
}) => {
  await page.goto('/command');

  await expect(page.getByRole('link', { name: 'Travelers', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'NCR Workspace', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'External Knowledge', exact: true })).toHaveCount(0);
});

test('traveler routes render authenticated MES projections instead of local fixture modules', async ({
  page,
}) => {
  await page.goto('/travelers');
  await expect(page.getByRole('heading', { name: 'TRAVELERS' })).toBeVisible();
  await expect(page.getByText('UNIT-SYN-HN-0001', { exact: true })).toBeVisible();

  await page.goto('/travelers/UNIT-SYN-HN-0001');
  await expect(page.getByRole('heading', { name: 'TRAVELER EXECUTION' })).toBeVisible();
  await expect(page.getByText('TRV-SYN-HN-PUMP-COVER-INST-0001', { exact: true })).toBeVisible();
});

test('an unavailable module returns 404 without serving a fixture', async ({ page }) => {
  expect((await page.goto('/unavailable-module'))?.status()).toBe(404);
});
