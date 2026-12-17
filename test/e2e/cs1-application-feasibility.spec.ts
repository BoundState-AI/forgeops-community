// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';
const apiOrigin = `http://localhost:${process.env['FORGEOPS_E2E_API_PORT'] ?? '4000'}`;
const webOrigin = `http://localhost:${process.env['FORGEOPS_E2E_WEB_PORT'] ?? '3000'}`;

test('CS1: engineer can open the process-assurance pilot page', async ({ browser, request }) => {
  const person = SYNTHETIC_ROLE_PEOPLE.ENGINEER;
  const login = await request.post(`${apiOrigin}/api/v1/auth/credentials/login`, {
    data: {
      email: person.email,
      password: seedPassword,
    },
  });
  expect(login.status()).toBe(201);

  const sessionCookie = login.headers()['set-cookie']?.split(';')[0]?.split('=').slice(1).join('=');
  expect(sessionCookie).toBeTruthy();

  const context = await browser.newContext({ baseURL: webOrigin });
  await context.addCookies([
    {
      name: 'forgeops_session',
      value: sessionCookie ?? '',
      url: webOrigin,
    },
  ]);
  const page = await context.newPage();
  await page.goto(
    `/projects/${SYNTHETIC_PROJECT_ID}/process-assurance/pilots/${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}`,
  );
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'SYN-PILOT-CS-4340-4330-01',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText(`AI role ${PROCESS_ASSURANCE_AI_ROLE}`)).toBeVisible();
  await expect(page.getByText(PILOT_NOT_PRODUCTION_RELEASE_LABEL)).toBeVisible();
  await context.close();
});
