// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';

import { e2eApiOrigin } from './e2e-origins';

test('M0.1: the seeded application exposes its web shell and API health', async ({ request }) => {
  const apiResponse = await request.get(`${e2eApiOrigin}/api/v1/health/live`);

  expect(apiResponse.ok()).toBe(true);
  expect(apiResponse.headers()['x-correlation-id']).toBeTruthy();
  await expect(apiResponse.json()).resolves.toMatchObject({
    service: 'forgeops-api',
    status: 'ok',
  });

  const readinessResponse = await request.get(`${e2eApiOrigin}/api/v1/health/ready`);

  expect(readinessResponse.ok()).toBe(true);
  await expect(readinessResponse.json()).resolves.toMatchObject({
    service: 'forgeops-api',
    status: 'ok',
    checks: {
      database: 'ok',
    },
  });

  const webResponse = await request.get('/');
  const webMarkup = await webResponse.text();

  expect(webResponse.ok()).toBe(true);
  expect(webMarkup).toContain('Manage engineering work.');
  expect(webMarkup).toContain('All records fictitious · Not production released');
});
