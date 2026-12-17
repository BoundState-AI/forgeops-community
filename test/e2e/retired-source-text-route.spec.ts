// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { test } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import {
  assertRetiredSourceTextRoute,
  createReleasedControlledSource,
} from './controlled-source-helper';
import { authenticateE2ePage } from './e2e-auth';
import { e2eWebOrigin } from './e2e-origins';

test('retired caller-supplied source route refuses an authenticated scoped revision without creating artifacts', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const source = await createReleasedControlledSource(
    browser,
    '1.1 The synthetic article shall retain its controlled source.\n',
    'retired-route',
  );
  const context = await browser.newContext({ baseURL: e2eWebOrigin });
  try {
    const author = await context.newPage();
    await authenticateE2ePage(author, SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN);
    await assertRetiredSourceTextRoute(author, source);
  } finally {
    await context.close();
  }
});
