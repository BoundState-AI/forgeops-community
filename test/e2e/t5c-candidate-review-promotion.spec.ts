// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { authenticateE2ePage } from './e2e-auth';
import { createReleasedControlledSource } from './controlled-source-helper';
import { e2eApiOrigin } from './e2e-origins';

const apiOrigin = e2eApiOrigin;

const T5C_SOURCE = [
  '4.1 Materials shall meet the threshold of 10 kPa before acceptance.',
  '4.2 The coating shall resist corrosion for 1000 hours.',
  '4.3 Documentation should remain under configuration control.',
  '4.4 Operators may pause the process for inspection.',
  '4.5 Extra human miss: the package shall include a lot identifier.',
].join('\n');

async function loginAs(
  page: Page,
  person: (typeof SYNTHETIC_ROLE_PEOPLE)[keyof typeof SYNTHETIC_ROLE_PEOPLE],
): Promise<void> {
  await authenticateE2ePage(page, person);
}

async function api(
  page: Page,
  path: string,
  init?: { method?: string; data?: unknown },
): Promise<unknown> {
  const response = await page.request.fetch(`${apiOrigin}/api/v1${path}`, {
    method: init?.method ?? 'GET',
    ...(init?.data === undefined
      ? {}
      : {
          headers: { 'content-type': 'application/json' },
          data: JSON.stringify(init.data),
        }),
  });
  expect(response.ok(), `API ${path} failed: ${response.status()} ${await response.text()}`).toBe(
    true,
  );
  if (response.status() === 204) {
    return undefined;
  }
  return response.json();
}

/**
 * T5c browser contract: freeze canonical → extract → review dispositions →
 * incomplete promote refused → resolve remaining → one atomic promote →
 * matrix rows carry MODEL_EXTRACTED / HUMAN_ENTERED provenance and lineage.
 */
test('T5c: review dispositions promote once with provenance and lineage', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const { projectId, documentRevisionId, artifact } = await createReleasedControlledSource(
    browser,
    T5C_SOURCE,
    't5c-review',
  );

  // Plain UTF-8/LF text can have equal source and canonical digests. Their identities
  // remain separate, and now both derive from the actual uploaded source bytes.
  expect(artifact.contentSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(artifact.originalSourceFileSha256).toMatch(/^[0-9a-f]{64}$/);
  await loginAs(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER);

  let run = (await api(page, '/tailoring/extraction-runs', {
    method: 'POST',
    data: {
      documentRevisionId,
      canonicalSourceArtifactId: artifact.id,
      rulePack: {
        name: 'synthetic-t5c-rules',
        version: '1',
        digest: 'd'.repeat(64),
      },
      analysisOptions: {},
      deliberateRerunKey: `t5c-e2e-${Date.now()}`,
    },
  })) as {
    id: string;
    state: string;
    candidates: Array<{
      id: string;
      claimedSourceTag: string | null;
      claimedVerbatimText: string;
      byteStart: number;
      byteEnd: number;
      confidence: number;
    }>;
  };

  // Durable polling: request returns nonterminal; successive refresh walks FAKE lifecycle.
  expect(run.state).not.toBe('SUCCEEDED');
  for (let hop = 0; hop < 4 && run.state !== 'SUCCEEDED' && run.state !== 'FAILED'; hop += 1) {
    run = (await api(page, `/tailoring/extraction-runs/${encodeURIComponent(run.id)}/refresh`, {
      method: 'POST',
    })) as typeof run;
  }
  expect(run.state).toBe('SUCCEEDED');
  expect(run.candidates.length).toBeGreaterThanOrEqual(4);

  await page.goto(`/extraction-runs/${encodeURIComponent(run.id)}`);
  await expect(page.getByRole('heading', { name: 'Candidate dispositions' })).toBeVisible();
  await expect(page.getByText(`unresolved ${String(run.candidates.length)}`)).toBeVisible();

  // Leave the last model candidate unresolved for incomplete-promote refusal.
  const [first, second, third, fourth, ...rest] = run.candidates;
  expect(first && second && third && fourth).toBeTruthy();

  // Accept first via UI
  const firstCard = page.locator('article').filter({ hasText: first!.claimedVerbatimText });
  await firstCard.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded ACCEPT' })).toBeVisible({
    timeout: 15_000,
  });

  // Metadata edit on second
  const secondCard = page.locator('article').filter({ hasText: second!.claimedVerbatimText });
  await secondCard.getByPlaceholder('Tag overlay').fill('4.2-EDITED');
  await secondCard.getByRole('button', { name: 'Edit metadata' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded EDIT' }).first()).toBeVisible({
    timeout: 15_000,
  });

  // Correct span on third — re-select the same offsets (server re-derives)
  const thirdCard = page.locator('article').filter({ hasText: third!.claimedVerbatimText });
  await thirdCard.getByPlaceholder('Corrected byte start').fill(String(third!.byteStart));
  await thirdCard.getByPlaceholder('Corrected byte end').fill(String(third!.byteEnd));
  await thirdCard.getByRole('button', { name: 'Correct span (re-derive)' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded EDIT' }).first()).toBeVisible({
    timeout: 15_000,
  });

  // Reject fourth
  const fourthCard = page.locator('article').filter({ hasText: fourth!.claimedVerbatimText });
  await fourthCard.getByPlaceholder('Rejection reason (required)').fill('Out of scope for pilot.');
  await fourthCard.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded REJECT' })).toBeVisible({
    timeout: 15_000,
  });

  // Accept any remaining model candidates except we leave none of rest if empty;
  // add human miss and leave one unresolved for incomplete promote.
  for (const leftover of rest) {
    const card = page.locator('article').filter({ hasText: leftover.claimedVerbatimText });
    await card.getByRole('button', { name: 'Accept' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Recorded ACCEPT' }).first(),
    ).toBeVisible({ timeout: 15_000 });
  }

  // Human miss — span for "shall include a lot identifier"
  const missNeedle = 'shall include a lot identifier';
  const missStart = Buffer.byteLength(T5C_SOURCE.slice(0, T5C_SOURCE.indexOf(missNeedle)), 'utf8');
  const missEnd = missStart + Buffer.byteLength(missNeedle, 'utf8');
  const missSection = page.getByRole('heading', { name: 'Add human miss' }).locator('..');
  await missSection.getByPlaceholder('Source tag').fill('H-MISS-1');
  await missSection.getByPlaceholder('Byte start', { exact: true }).fill(String(missStart));
  await missSection.getByPlaceholder('Byte end', { exact: true }).fill(String(missEnd));
  await missSection.getByRole('button', { name: 'Add miss' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added human-entered' })).toBeVisible({
    timeout: 15_000,
  });

  // Incomplete promote: UI keeps promote disabled; API refuses unresolved set.
  const promoteButton = page.getByRole('button', { name: 'Promote reviewed candidates' });
  await expect(promoteButton).toBeDisabled();
  await expect(
    page.getByText('Promotion blocked until every candidate has a disposition.'),
  ).toBeVisible();

  const incomplete = await page.request.fetch(
    `${apiOrigin}/api/v1/tailoring/extraction-runs/${encodeURIComponent(run.id)}/promote`,
    { method: 'POST' },
  );
  expect(incomplete.status()).toBe(409);
  const incompleteBody = (await incomplete.json()) as { message?: string };
  expect(incompleteBody.message ?? '').toMatch(/unresolved/i);

  // Resolve the human miss
  const humanCard = page.locator('article').filter({ hasText: missNeedle });
  await humanCard.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recorded ACCEPT' }).first()).toBeVisible(
    { timeout: 15_000 },
  );
  await expect(page.getByText(/unresolved 0/i)).toBeVisible({ timeout: 15_000 });
  await expect(promoteButton).toBeEnabled();

  await promoteButton.click();
  await expect(page.getByRole('status').filter({ hasText: /Promoted/i })).toBeVisible({
    timeout: 20_000,
  });

  const review = (await api(
    page,
    `/tailoring/extraction-runs/${encodeURIComponent(run.id)}/review`,
  )) as {
    run: { state: string };
    promotion: { requirementSetId: string } | null;
  };
  expect(review.run.state).toBe('PROMOTED');
  expect(review.promotion?.requirementSetId).toBeTruthy();
  const requirementSetId = review.promotion!.requirementSetId;

  // Idempotent re-promote via API
  const again = (await api(
    page,
    `/tailoring/extraction-runs/${encodeURIComponent(run.id)}/promote`,
    {
      method: 'POST',
    },
  )) as { alreadyPromoted: boolean; requirementSetId: string };
  expect(again.alreadyPromoted).toBe(true);
  expect(again.requirementSetId).toBe(requirementSetId);

  const promotedMatrix = (await api(
    page,
    `/tailoring/projects/${encodeURIComponent(projectId)}/requirement-sets/${encodeURIComponent(requirementSetId)}/matrix`,
  )) as Array<{
    requirement: { provenance: string; verbatimText: string; sourceTag: string };
  }>;

  const provenances = new Set(promotedMatrix.map((row) => row.requirement.provenance));
  expect(provenances.has('MODEL_EXTRACTED')).toBe(true);
  expect(provenances.has('HUMAN_ENTERED')).toBe(true);
  // Rejected fourth candidate must not appear
  expect(
    promotedMatrix.some((row) => row.requirement.verbatimText === fourth!.claimedVerbatimText),
  ).toBe(false);
  expect(promotedMatrix.some((row) => row.requirement.verbatimText.includes(missNeedle))).toBe(
    true,
  );
  // Confidence must not appear as authority on matrix rows
  for (const row of promotedMatrix) {
    expect(row.requirement).not.toHaveProperty('confidence');
  }
});

// Keep request context typing referenced for future API-only helpers.
export type _T5cRequest = APIRequestContext;
