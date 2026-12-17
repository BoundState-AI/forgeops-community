// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { authenticateE2ePage } from './e2e-auth';
import { createReleasedControlledSource } from './controlled-source-helper';
import { e2eApiOrigin } from './e2e-origins';

const apiOrigin = e2eApiOrigin;

/**
 * Source with no FAKE honest-candidate needles so the run completes with
 * zero candidates — the empty-corpus attestation path (Track B).
 */
const T5B_EMPTY_SOURCE =
  'Synthetic empty-corpus source. No shall/should/may requirement needles for FAKE extraction.';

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
 * Track B browser contract: zero-candidate SUCCEEDED run → promote blocked
 * without empty attestation → nonblank rationale required → attest freezes
 * review controls → direct post-attestation mutation refused → empty promote
 * imports zero requirements and references the attestation.
 */
test('T5b: empty-corpus attestation gates zero-requirement promotion', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const { projectId, documentRevisionId, artifact } = await createReleasedControlledSource(
    browser,
    T5B_EMPTY_SOURCE,
    't5b-empty',
  );
  await loginAs(page, SYNTHETIC_ROLE_PEOPLE.ENGINEER);

  let run = (await api(page, '/tailoring/extraction-runs', {
    method: 'POST',
    data: {
      documentRevisionId,
      canonicalSourceArtifactId: artifact.id,
      rulePack: {
        name: 'synthetic-t5b-empty-rules',
        version: '1',
        digest: 'e'.repeat(64),
      },
      analysisOptions: {},
      deliberateRerunKey: `t5b-empty-e2e-${Date.now()}`,
    },
  })) as {
    id: string;
    state: string;
    candidates: unknown[];
  };

  for (let hop = 0; hop < 4 && run.state !== 'SUCCEEDED' && run.state !== 'FAILED'; hop += 1) {
    run = (await api(page, `/tailoring/extraction-runs/${encodeURIComponent(run.id)}/refresh`, {
      method: 'POST',
    })) as typeof run;
  }
  expect(run.state).toBe('SUCCEEDED');
  expect(run.candidates).toHaveLength(0);

  await page.goto(`/extraction-runs/${encodeURIComponent(run.id)}`);
  await expect(page.getByRole('heading', { name: 'Candidate dispositions' })).toBeVisible();
  await expect(page.getByText(/unresolved 0/i)).toBeVisible();
  await expect(
    page.getByText('Empty/all-rejected promotion requires empty-corpus attestation.'),
  ).toBeVisible();

  const promoteButton = page.getByRole('button', { name: 'Promote reviewed candidates' });
  await expect(promoteButton).toBeDisabled();

  // Direct promote without attestation is refused (server gate).
  const blockedPromote = await page.request.fetch(
    `${apiOrigin}/api/v1/tailoring/extraction-runs/${encodeURIComponent(run.id)}/promote`,
    { method: 'POST' },
  );
  expect(blockedPromote.status()).toBe(409);
  const blockedBody = (await blockedPromote.json()) as { message?: string };
  expect(blockedBody.message ?? '').toMatch(/empty-corpus attestation|attestation/i);

  // Nonblank rationale is required before attestation can complete.
  const attestButton = page.getByRole('button', { name: 'Attest empty corpus' });
  await expect(attestButton).toBeVisible();
  const rationale = page.getByPlaceholder(
    'Why this extraction corpus has no promoteable requirements',
  );
  await expect(rationale).toBeVisible();
  // Empty submit is blocked by the required attribute (HTML constraint).
  await expect(rationale).toHaveAttribute('required', '');
  await attestButton.click();
  // Still on the page without success status; promote remains blocked.
  await expect(
    page.getByRole('status').filter({ hasText: /terminal empty-corpus attestation/i }),
  ).toHaveCount(0);
  await expect(promoteButton).toBeDisabled();

  // Human-add is still available before attestation (empty SUCCEEDED run).
  await expect(page.getByRole('heading', { name: 'Add human miss' })).toBeVisible();

  await rationale.fill('Browser proof: synthetic empty corpus has no promoteable requirements.');
  await attestButton.click();
  await expect(
    page.getByRole('status').filter({ hasText: /terminal empty-corpus attestation/i }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/empty-attested/i)).toBeVisible();

  // Disposition/human-add controls are hidden after terminal attestation.
  await expect(page.getByRole('heading', { name: 'Add human miss' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Attest empty corpus' })).toHaveCount(0);

  // Direct post-attestation mutation is refused (human-add API).
  const lateHuman = await page.request.fetch(
    `${apiOrigin}/api/v1/tailoring/extraction-runs/${encodeURIComponent(run.id)}/human-candidates`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      data: JSON.stringify({
        claimedSourceTag: 'H-LATE',
        byteStart: 0,
        byteEnd: Math.min(8, Buffer.byteLength(T5B_EMPTY_SOURCE, 'utf8') || 1),
      }),
    },
  );
  expect(lateHuman.status()).toBe(409);
  const lateBody = (await lateHuman.json()) as { message?: string };
  expect(lateBody.message ?? '').toMatch(/attestation is terminal|empty-corpus attestation/i);

  await expect(promoteButton).toBeEnabled();
  await promoteButton.click();
  await expect(
    page.getByRole('status').filter({ hasText: /Promoted 0 requirements/i }),
  ).toBeVisible({
    timeout: 20_000,
  });

  const review = (await api(
    page,
    `/tailoring/extraction-runs/${encodeURIComponent(run.id)}/review`,
  )) as {
    run: { state: string };
    promotion: {
      requirementSetId: string;
      emptyAttestationId: string | null;
    } | null;
    emptyAttestation: { id: string; rationale: string } | null;
  };
  expect(review.run.state).toBe('PROMOTED');
  expect(review.emptyAttestation?.id).toBeTruthy();
  expect(review.emptyAttestation?.rationale).toMatch(/Browser proof/i);
  expect(review.promotion?.requirementSetId).toBeTruthy();
  expect(review.promotion?.emptyAttestationId).toBe(review.emptyAttestation!.id);

  const matrixRows = (await api(
    page,
    `/tailoring/projects/${encodeURIComponent(projectId)}/requirement-sets/${encodeURIComponent(review.promotion!.requirementSetId)}/matrix`,
  )) as unknown[];
  expect(matrixRows).toHaveLength(0);
});
