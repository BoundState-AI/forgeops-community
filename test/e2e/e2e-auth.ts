// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, type Page } from '@playwright/test';

import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

/**
 * Authenticates through the real credentials endpoint and installs its issued
 * cookie on the isolated browser origin. Tests that exercise login UI keep
 * doing so separately; governed workflow suites use this helper so a client
 * router transition cannot race the next server-rendered page request.
 */
export async function authenticateE2ePage(
  page: Page,
  person: { readonly email: string },
): Promise<void> {
  await page.context().clearCookies();

  const login = await page.request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
    data: {
      email: person.email,
      password: seedPassword,
    },
  });
  expect(login.status(), `${person.email} synthetic login`).toBe(201);

  const sessionCookie = login.headers()['set-cookie']?.split(';')[0]?.split('=').slice(1).join('=');
  expect(sessionCookie, `${person.email} authenticated session cookie`).toBeTruthy();

  await page.context().addCookies([
    {
      name: 'forgeops_session',
      value: sessionCookie as string,
      url: e2eWebOrigin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}
