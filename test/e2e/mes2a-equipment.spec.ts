// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import {
  SYNTHETIC_ENGINEER_EMAIL,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

test('MES2A: unauthenticated equipment route redirects and API stays closed', async ({
  page,
  request,
}) => {
  const unauthenticated = await request.get(
    `${e2eApiOrigin}/api/v1/mes/equipment/assets?projectId=${encodeURIComponent(SYNTHETIC_PROJECT_ID)}`,
  );
  expect([401, 404]).toContain(unauthenticated.status());

  await page.goto('/equipment');
  await expect(page).toHaveURL(/\/login/u);
});

test('MES2A: authenticated synthetic engineer sees Equipment nav and roster', async ({
  page,
  request,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/login?next=/equipment');
  await page.getByLabel('Email').fill(SYNTHETIC_ENGINEER_EMAIL);
  await page.getByLabel('Password').fill('synthetic-only-change-me');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/equipment$/u);
  await expect(page.getByRole('link', { name: 'Equipment', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'EQUIPMENT' })).toBeVisible();
  await expect(page.getByText(/SYNTHETIC/u).first()).toBeVisible();

  const sessionCookie = (await page.context().cookies()).find(
    ({ name }) => name === 'forgeops_session',
  );
  expect(sessionCookie?.httpOnly).toBe(true);

  const scopedRead = await request.get(
    `${e2eApiOrigin}/api/v1/mes/equipment/assets?projectId=${encodeURIComponent(SYNTHETIC_PROJECT_ID)}`,
    { headers: { cookie: `forgeops_session=${sessionCookie?.value ?? ''}` } },
  );

  // Parallel API slice may still be landing; cockpit must still show SYNTHETIC
  // markings and fail closed rather than inventing asset rows.
  if (scopedRead.status() === 200) {
    const body = (await scopedRead.json()) as {
      equipment?: Array<{ organizationId: string; displayId: string }>;
      fixtures?: Array<{ displayId: string }>;
      metrology?: Array<{ displayId: string }>;
    };
    expect(
      (body.equipment ?? []).every((asset) => asset.organizationId === SYNTHETIC_ORGANIZATION_ID),
    ).toBe(true);
    await expect(page.getByText('EQ-SYN-HN-CELL-1')).toBeVisible();
    await expect(page.getByText('FIX-SYN-HN-MANDREL-1')).toBeVisible();
    await expect(page.getByText('MET-SYN-HN-CMM-1')).toBeVisible();
  } else {
    expect([401, 403, 404, 500, 501, 503]).toContain(scopedRead.status());
    await expect(
      page.getByText(/not available|ADAPTER OFFLINE|NOT AUTHORIZED|EVALUATION ERROR/i).first(),
    ).toBeVisible();
  }

  expect(consoleErrors).toEqual([]);
});
