// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import {
  SYNTHETIC_ADMIN_EMAIL,
  SYNTHETIC_ENGINEER_PERSON_ID,
  SYNTHETIC_ROLE_IDS,
} from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

test.describe.serial('M0.2 Identity + directory', () => {
  test('M0.2: unauthenticated API access is denied', async ({ request }) => {
    const response = await request.get(`${e2eApiOrigin}/api/v1/auth/me`);

    expect(response.status()).toBe(401);
  });

  test('M0.2: credentials login, role assignment, and revocation work', async ({
    page,
    request,
  }) => {
    await page.goto('/login?next=/directory');
    await page.getByLabel('Email').fill(SYNTHETIC_ADMIN_EMAIL);
    await page.getByLabel('Password').fill('synthetic-only-change-me');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/directory$/);
    await expect(page.getByRole('heading', { name: 'Identity directory' })).toBeVisible();
    await expect(page.getByRole('table').getByText('Alex Admin', { exact: true })).toBeVisible();
    await expect(page.getByRole('table').getByText('Erin Engineer', { exact: true })).toBeVisible();

    const sessionCookie = (await page.context().cookies()).find(
      ({ name }) => name === 'forgeops_session',
    );
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.sameSite).toBe('Lax');

    await page.getByLabel('Person').selectOption(SYNTHETIC_ENGINEER_PERSON_ID);
    await page.getByLabel('Role').selectOption(SYNTHETIC_ROLE_IDS.QUALITY_ENGINEER);
    await page.getByRole('button', { name: 'Assign role' }).click();

    // A successful action redirects to a distinct, non-sensitive marker URL
    // and renders a fresh server snapshot. This checks the authoritative
    // directory state rather than a client-side success message.
    await expect(page).toHaveURL(/\/directory\?updated=role-assignment/);
    await expect(page.getByRole('row', { name: /Erin Engineer/ })).toContainText(
      'QUALITY_ENGINEER',
    );
    await expect(page.getByText('could not be saved')).toHaveCount(0);
    await expect(page.getByText('cannot administer assignments')).toHaveCount(0);

    const bearer = sessionCookie?.value;
    expect(bearer).toBeTruthy();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    const revokedResponse = await request.get(`${e2eApiOrigin}/api/v1/auth/me`, {
      headers: {
        cookie: `forgeops_session=${bearer}`,
      },
    });
    expect(revokedResponse.status()).toBe(401);
  });
});
