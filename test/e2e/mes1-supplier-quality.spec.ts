// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 supplier-quality E2E
 * Purpose: Verifies authenticated supplier/receiving cockpit surfaces render
 * synthetic fixtures or fail-closed empty states at desktop and mobile sizes.
 */

import { expect, test } from '@playwright/test';
import { MES1_DISPLAY, SYNTHETIC_ENGINEER_EMAIL } from '@forgeops/shared';

import { e2eApiOrigin } from './e2e-origins';

test('MES1: authenticated supplier and receiving surfaces stay usable', async ({
  page,
  request,
}) => {
  const unauthenticatedSuppliers = await request.get(`${e2eApiOrigin}/api/v1/mes/suppliers`);
  expect(unauthenticatedSuppliers.status()).toBe(401);

  const unauthenticatedReceipts = await request.get(
    `${e2eApiOrigin}/api/v1/mes/projects/0190f000-0000-7000-8000-000000000090/receiving/receipts`,
  );
  expect(unauthenticatedReceipts.status()).toBe(401);

  await page.goto('/suppliers');
  await expect(page).toHaveURL(/\/login/u);

  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/login?next=/suppliers');
  await page.getByLabel('Email').fill(SYNTHETIC_ENGINEER_EMAIL);
  await page.getByLabel('Password').fill('synthetic-only-change-me');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/suppliers$/u);
  await expect(page.getByRole('heading', { name: 'SUPPLIERS' })).toBeVisible();
  await expect(page.getByText(/SYNTHETIC · NOT AUTHORIZED/u).first()).toBeVisible();

  const supplierFixture = page.getByText(MES1_DISPLAY.supplier, { exact: true });
  const supplierEmpty = page.getByText(/No suppliers in readable scope|ADAPTER OFFLINE/u);
  await expect(supplierFixture.or(supplierEmpty).first()).toBeVisible();

  await page.goto('/receiving');
  await expect(page.getByRole('heading', { name: 'RECEIVING' })).toBeVisible();
  await expect(page.getByText(/SYNTHETIC · NOT AUTHORIZED/u).first()).toBeVisible();

  const receiptFixture = page.getByText(MES1_DISPLAY.receipt, { exact: true });
  const receiptEmpty = page.getByText(/No quality receipts in readable scope|ADAPTER OFFLINE/u);
  await expect(receiptFixture.or(receiptEmpty).first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'RECEIVING' })).toBeVisible();
  const suppliersNav = page.getByRole('link', { name: 'Suppliers', exact: true });
  await suppliersNav.focus();
  await expect(suppliersNav).toBeFocused();

  expect(consoleErrors).toEqual([]);
});
