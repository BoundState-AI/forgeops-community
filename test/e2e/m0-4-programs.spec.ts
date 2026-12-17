// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { INITIAL_ROLE_DEFINITIONS, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

test('M0.4: seeded environment demos login → project view for each role with correct visibility', async ({
  browser,
  request,
}) => {
  for (const definition of INITIAL_ROLE_DEFINITIONS) {
    const person = SYNTHETIC_ROLE_PEOPLE[definition.key];

    const login = await request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
      data: {
        email: person.email,
        password: seedPassword,
      },
    });
    expect(login.status(), `${definition.key} login`).toBe(201);

    const sessionCookie = login
      .headers()
      ['set-cookie']?.split(';')[0]
      ?.split('=')
      .slice(1)
      .join('=');
    expect(sessionCookie, `${definition.key} session cookie`).toBeTruthy();

    const context = await browser.newContext({ baseURL: e2eWebOrigin });
    await context.addCookies([
      {
        name: 'forgeops_session',
        value: sessionCookie as string,
        domain: 'localhost',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);

    const page = await context.newPage();
    await page.goto('/projects');

    await expect(
      page.getByRole('heading', { name: 'Project view' }),
      `${definition.key} project view`,
    ).toBeVisible();
    const projectHeader = page
      .getByRole('heading', { name: 'Project view' })
      .locator('xpath=ancestor::header');
    await expect(
      projectHeader.getByText(person.displayName, { exact: true }),
      `${definition.key} identity`,
    ).toBeVisible();
    await expect(
      projectHeader.getByText(definition.key, { exact: false }).first(),
      `${definition.key} role label`,
    ).toBeVisible();
    const programHeading = page.getByRole('heading', { name: 'Synthetic Forgeworks Program' });
    await expect(programHeading, `${definition.key} program`).toBeVisible();
    const programCard = programHeading.locator('xpath=ancestor::article');
    await expect(
      programCard.getByText('Synthetic Pilot Project', { exact: true }),
      `${definition.key} pilot project`,
    ).toBeVisible();

    await context.close();
  }
});
