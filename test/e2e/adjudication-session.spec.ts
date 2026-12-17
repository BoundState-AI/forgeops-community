// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_PROJECT_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';

import { authenticateE2ePage } from './e2e-auth';

const sourceTag = 'SYN-T2-003';
const sourceVerbatim =
  'The synthetic bench demonstrator shall record an accountable reviewer for a simulated release.';
const claimStatement = 'The synthetic release scope remains subject to documented human review.';
const exactWhitespaceAnswer =
  '  Human review remains required before a release accountability judgment is accepted.  ';

async function loginAsQualityEngineer(page: Page): Promise<void> {
  await authenticateE2ePage(page, SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER);
}

async function loginAsProgramProjectManager(page: Page): Promise<void> {
  await authenticateE2ePage(page, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER);
}

/**
 * Phase 1 browser contract: a Quality Engineer starts a fresh controlled
 * session from the deliberately unassessed fixture, supplies immutable human
 * context, completes the deterministic fake-advisor exchange, and explicitly
 * accepts the separately authoritative human facts. The test deliberately
 * proves that the proposal stays non-authoritative before and after acceptance.
 */
test('Phase 1: a human adjudicator can complete a grounded fake-advisor session without changing its proposal', async ({
  page,
}) => {
  test.setTimeout(90_000);

  await loginAsQualityEngineer(page);
  await page.goto(`/projects/${encodeURIComponent(SYNTHETIC_PROJECT_ID)}/adjudication-sessions`);
  await expect(page.getByRole('heading', { name: 'Adjudication sessions' })).toBeVisible();

  const startForm = page.getByTestId('adjudication-session-start-form');
  await expect(startForm).toBeVisible();
  const sourceSelect = startForm.locator('#adjudication-session-requirement');
  const fixtureOption = sourceSelect.locator('option').filter({ hasText: sourceTag });
  await expect(fixtureOption).toHaveCount(1);
  const sourceRequirementId = await fixtureOption.getAttribute('value');
  expect(
    sourceRequirementId,
    'the unassessed synthetic requirement must be selectable',
  ).toBeTruthy();
  await sourceSelect.selectOption(sourceRequirementId as string);
  await startForm.getByRole('button', { name: 'Open adjudication session' }).click();

  const openNewSession = startForm
    .getByRole('link', { name: 'Open the new session' })
    .or(
      page
        .locator('article')
        .filter({ hasText: sourceTag })
        .getByRole('link', { name: 'Open workbench' }),
    );
  await expect(openNewSession).toBeVisible({ timeout: 15_000 });
  await openNewSession.click();
  await expect(page.getByRole('heading', { name: sourceTag })).toBeVisible();
  const sessionUrl = page.url();

  const frozenSource = page.getByTestId('adjudication-source-verbatim');
  await expect(frozenSource).toHaveText(sourceVerbatim);

  const claimForm = page.locator('#adjudication-claim-statement').locator('xpath=ancestor::form');
  await claimForm.locator('#adjudication-claim-kind').selectOption('CONTEXT');
  await claimForm.locator('#adjudication-claim-confidence').selectOption('TBD');
  await claimForm.locator('#adjudication-claim-statement').fill(claimStatement);
  await claimForm
    .locator('#adjudication-claim-source-label')
    .fill('Synthetic Phase 1 browser walk');
  await claimForm.getByRole('button', { name: 'Record claim' }).click();
  await expect(page.locator('article').filter({ hasText: claimStatement })).toBeVisible({
    timeout: 15_000,
  });

  const askAdvisorForm = page.getByTestId('adjudication-ask-advisor-form');
  await expect(askAdvisorForm).toBeVisible();
  await askAdvisorForm
    .locator('#adjudication-human-question')
    .fill('What human-controlled basis is still needed for this requirement?');
  await askAdvisorForm
    .locator('#adjudication-advisor-context')
    .fill('Use only the retained synthetic session context.');
  await askAdvisorForm.getByRole('button', { name: 'Ask advisor' }).click();

  const focusedQuestion = page.getByTestId('adjudication-advisor-question');
  await expect(focusedQuestion).toBeVisible({ timeout: 20_000 });
  await expect(focusedQuestion).toContainText(
    'Which approved scope basis establishes whether this requirement applies to the current project?',
  );

  const answerForm = page.getByTestId('adjudication-answer-advisor-form');
  await expect(answerForm).toBeVisible();
  const answerInput = answerForm.locator('#adjudication-advisor-answer');
  await answerInput.fill(exactWhitespaceAnswer);
  await expect(answerInput).toHaveValue(exactWhitespaceAnswer);
  await answerForm.getByRole('button', { name: 'Record answer and request proposal' }).click();

  const recordedAnswer = page.getByTestId('adjudication-human-answer');
  await expect(recordedAnswer).toBeVisible({ timeout: 20_000 });
  expect(await recordedAnswer.locator('pre').textContent()).toBe(exactWhitespaceAnswer);

  const proposal = page.getByTestId('adjudication-advisor-proposal');
  await expect(proposal).toBeVisible({ timeout: 20_000 });
  await expect(proposal).toContainText('Advisor proposal · non-authoritative');
  await expect(proposal).toContainText('Confidence never authorizes acceptance');
  await expect(proposal).toContainText(sourceVerbatim);
  await expect(frozenSource).toHaveText(sourceVerbatim);

  const humanJudgmentForm = page.getByTestId('adjudication-human-judgment-form');
  await expect(humanJudgmentForm).toBeVisible();
  const proposedActions = humanJudgmentForm.locator('#adjudication-open-actions option');
  await expect(proposedActions).toHaveCount(1);
  const proposedActionId = await proposedActions.first().getAttribute('value');
  expect(proposedActionId, 'the fake proposal must leave a human-selectable action').toBeTruthy();
  const humanEditedObligatedActor = 'Human owner retained after a page reload';
  await humanJudgmentForm.locator('#adjudication-obligated-actor').fill(humanEditedObligatedActor);
  await humanJudgmentForm
    .locator('#adjudication-open-actions')
    .selectOption(proposedActionId as string);
  await humanJudgmentForm.getByRole('button', { name: 'Record human judgments' }).click();
  await expect(humanJudgmentForm.getByRole('status')).toContainText('Human judgments recorded.', {
    timeout: 20_000,
  });

  const humanAuthority = page
    .getByRole('heading', { name: 'Human authoritative judgments and actions' })
    .locator('xpath=ancestor::section');
  await expect(humanAuthority.locator('article').filter({ hasText: 'Human record' })).toHaveCount(
    3,
  );
  const acceptedAction = humanAuthority
    .locator('article')
    .filter({ hasText: 'Collect adjudication evidence' });
  await expect(acceptedAction).toContainText('accepted');

  // The authoritative human edit must win over proposal-prefilled defaults on
  // a later visit; otherwise an innocent edit-and-accept could regress facts.
  await page.reload();
  const reloadedHumanJudgmentForm = page.getByTestId('adjudication-human-judgment-form');
  await expect(reloadedHumanJudgmentForm.locator('#adjudication-obligated-actor')).toHaveValue(
    humanEditedObligatedActor,
  );
  const reloadedHumanAuthority = page
    .getByRole('heading', { name: 'Human authoritative judgments and actions' })
    .locator('xpath=ancestor::section');
  await expect(reloadedHumanAuthority).toContainText(humanEditedObligatedActor);

  // Project managers retain tenant-scoped visibility, but never receive an
  // affordance that suggests they can bypass the adjudicator policy.
  await loginAsProgramProjectManager(page);
  await page.goto(sessionUrl);
  await expect(page.getByTestId('adjudication-source-verbatim')).toHaveText(sourceVerbatim);
  await expect(page.getByTestId('adjudication-advisor-proposal')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Human authoritative judgments and actions' }),
  ).toBeVisible();
  await expect(page.locator('#adjudication-claim-statement')).toHaveCount(0);
  await expect(page.getByTestId('adjudication-human-judgment-form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Confirm WorkItem link' })).toHaveCount(0);

  await loginAsQualityEngineer(page);
  await page.goto(sessionUrl);
  const refreshedHumanAuthority = page
    .getByRole('heading', { name: 'Human authoritative judgments and actions' })
    .locator('xpath=ancestor::section');
  const refreshedAcceptedAction = refreshedHumanAuthority
    .locator('article')
    .filter({ hasText: 'Collect adjudication evidence' });

  // A human acceptance still cannot create a WorkItem. It can only confirm a
  // durable link to one already owned by the project.
  const confirmationForm = refreshedAcceptedAction.locator('form');
  await expect(confirmationForm).toBeVisible();
  const workItemSelect = confirmationForm.locator('select[name="workItemId"]');
  await expect(workItemSelect).toBeVisible();
  const existingWorkItem = workItemSelect.locator('option').first();
  const workItemId = await existingWorkItem.getAttribute('value');
  expect(
    workItemId,
    'a synthetic project WorkItem must be selectable for confirmation',
  ).toBeTruthy();
  await workItemSelect.selectOption(workItemId as string);
  await confirmationForm.getByRole('button', { name: 'Confirm WorkItem link' }).click();
  await expect(refreshedAcceptedAction).toContainText('confirmed', { timeout: 20_000 });
  await expect(refreshedAcceptedAction).toContainText('linked to');

  // Accepting native human records does not transform or erase the immutable advisor proposal.
  await expect(proposal).toContainText('Advisor proposal · non-authoritative');
  await expect(frozenSource).toHaveText(sourceVerbatim);
});
