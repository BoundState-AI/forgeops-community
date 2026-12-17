// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES6 frontend demo E2E
 * Purpose: Verifies that the MES6 cockpit is backed by authenticated API reads
 * and renders the real synthetic traveler surface at desktop and mobile sizes.
 */

import { expect, test } from '@playwright/test';
import { SYNTHETIC_ENGINEER_EMAIL, SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

test('MES6: authenticated command and traveler surfaces stay tenant-scoped and usable', async ({
  page,
  request,
}) => {
  const unauthenticated = await request.get(`${e2eApiOrigin}/api/v1/mes/instances`);
  expect(unauthenticated.status()).toBe(401);

  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/login?next=/command');
  await page.getByLabel('Email').fill(SYNTHETIC_ENGINEER_EMAIL);
  await page.getByLabel('Password').fill('synthetic-only-change-me');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/command$/u);
  await expect(page.getByRole('heading', { name: 'COMMAND' })).toBeVisible();
  await expect(page.getByText('SYNTHETIC · NO LIVE ERP WRITES')).toBeVisible();
  await expect(page.getByText('UNIT-SYN-HN-0001')).toBeVisible();
  await expect(page.getByText('OPTIONAL MES PACKS')).toBeVisible();

  const supplierPackLink = page.locator('a[href="/receiving"]').filter({
    hasText: 'Supplier quality',
  });
  const competencyPackLink = page.getByRole('link', {
    name: /^Competency (?:\d+|—) /u,
  });
  const equipmentPackLink = page.locator('a[href="/equipment"]').filter({
    hasText: 'Equipment / tooling',
  });
  await expect(supplierPackLink).toBeVisible();
  await expect(competencyPackLink).toBeVisible();
  await expect(equipmentPackLink).toBeVisible();

  await supplierPackLink.click();
  await expect(page.getByRole('heading', { name: 'RECEIVING', exact: true })).toBeVisible();
  await page.goto('/command');
  await page.getByRole('link', { name: /^Competency (?:\d+|—) /u }).click();
  await expect(page.getByRole('heading', { name: 'COMPETENCY', exact: true })).toBeVisible();
  await page.goto('/command');
  await page.locator('a[href="/equipment"]').filter({ hasText: 'Equipment / tooling' }).click();
  await expect(page.getByRole('heading', { name: 'EQUIPMENT', exact: true })).toBeVisible();
  await page.goto('/command');

  const sessionCookie = (await page.context().cookies()).find(
    ({ name }) => name === 'forgeops_session',
  );
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe('Lax');

  const scopedRead = await request.get(`${e2eApiOrigin}/api/v1/mes/instances`, {
    headers: { cookie: `forgeops_session=${sessionCookie?.value ?? ''}` },
  });
  expect(scopedRead.status()).toBe(200);
  const instances = (await scopedRead.json()) as Array<{ id: string; organizationId: string }>;
  expect(instances.length).toBeGreaterThan(0);
  expect(instances.every((instance) => instance.organizationId === SYNTHETIC_ORGANIZATION_ID)).toBe(
    true,
  );

  const foreignProjectRead = await request.get(
    `${e2eApiOrigin}/api/v1/mes/instances?projectId=00000000-0000-4000-8000-000000000999`,
    { headers: { cookie: `forgeops_session=${sessionCookie?.value ?? ''}` } },
  );
  expect(foreignProjectRead.status()).toBe(404);

  await page.goto('/travelers');
  await expect(page.getByRole('heading', { name: 'TRAVELERS' })).toBeVisible();
  await expect(page.getByRole('link', { name: /UNIT-SYN-HN-0001/u })).toBeVisible();

  await page.goto('/travelers/UNIT-SYN-HN-0001');
  await expect(page.getByRole('heading', { name: 'TRAVELER EXECUTION' })).toBeVisible();
  await expect(page.getByText('PINNED INSTRUCTION')).toBeVisible();
  await expect(page.getByText('RESOURCE / ADAPTER EVIDENCE')).toBeVisible();
  await expect(page.getByText(/SYNTHETIC · NOT AUTHORIZED FOR PRODUCTION/u)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Evaluate MES5 acceptance' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.mes6-workbench-grid')).toBeVisible();
  const commandLink = page.getByRole('link', { name: 'Command', exact: true });
  await commandLink.focus();
  await expect(commandLink).toBeFocused();

  expect(consoleErrors).toEqual([]);
});
