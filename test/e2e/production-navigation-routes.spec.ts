// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { expect, test } from '@playwright/test';

import { NAV_GROUPS, NAV_PINNED } from '../../apps/web/components/cockpit/nav-model';
import {
  productionRouteObservationViolations,
  productionRouteRegistrationViolations,
  type RegisteredProductionRoute,
} from '../support/production-route-contract';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';
const registeredRoutes: readonly RegisteredProductionRoute[] = [
  NAV_PINNED,
  ...NAV_GROUPS.flatMap((group) => group.items),
];
const uniqueRoutes = [...new Map(registeredRoutes.map((route) => [route.href, route])).values()];

test('every registered production navigation route is live and substantive', async ({ page }) => {
  test.setTimeout(180_000);

  expect(productionRouteRegistrationViolations(registeredRoutes)).toEqual([]);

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
      url: e2eWebOrigin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);

  for (const route of uniqueRoutes) {
    await test.step(`${route.label} (${route.href})`, async () => {
      const response = await page.goto(route.href, { waitUntil: 'domcontentloaded' });
      const main = page.locator('main').first();
      const mainCount = await page.locator('main').count();
      const mainText = mainCount > 0 ? await main.innerText() : '';
      const headingCount = mainCount > 0 ? await main.getByRole('heading').count() : 0;
      const placeholderMarkerCount =
        mainCount > 0
          ? await main
              .locator('[data-forgeops-route-state="placeholder"], [data-placeholder-only="true"]')
              .count()
          : 0;

      const violations = productionRouteObservationViolations(route, {
        status: response?.status() ?? 0,
        finalPath: new URL(page.url()).pathname,
        mainText,
        headingCount,
        placeholderMarkerCount,
      });

      expect(violations, violations.join('\n')).toEqual([]);
    });
  }
});
