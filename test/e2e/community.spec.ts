// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { SYNTHETIC_ENGINEER_EMAIL } from '@forgeops/shared';

test('the community workshop routes a mobile visitor through sign-in and revokes the session on logout', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Manage engineering work.' })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', { name: /Work queue/ }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fwork/i);
  await page.locator('input[type=email]').fill(SYNTHETIC_ENGINEER_EMAIL);
  await page
    .locator('input[type=password]')
    .fill(process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/work$/);
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  await page.goto('/directory');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/command');
  await expect(page).toHaveURL(/\/login/);
});
