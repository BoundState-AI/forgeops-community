// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import {
  AuthenticatedPrincipalSchema,
  BaselineSnapshotV1Schema,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  Mes3CreateTravelerRequestSchema,
  Mes4bNcrDetailSchema,
  Mes5AsBuiltDocumentSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
  WorkItemDetailSchema,
  hashCanonicalJson,
  type ConfigurationBaseline,
  type EvidenceRecord,
  type EvidenceVerificationEvent,
  type WorkItem,
} from '@forgeops/shared';
import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import { createReleasedControlledSource } from './controlled-source-helper';
import {
  assertConnectedOperationPrerequisites,
  prepareConnectedCompetency,
  prepareConnectedEquipment,
  releaseConnectedMaterial,
} from './connected-prerequisites-helper';
import { authenticateE2ePage } from './e2e-auth';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

interface Operation {
  operation: {
    id: string;
    state: string;
    executionCycle: number;
    reworkOfOperationInstanceId: string | null;
  };
  actuals: Array<{
    id: string;
    numericValue: string;
    actorPersonId: string;
    actorSessionId: string;
  }>;
  buyoffs: Array<{ role: string; actorPersonId: string; actorSessionId: string }>;
}

async function command<T>(page: Page, path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(`${e2eApiOrigin}/api/v1${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { origin: e2eWebOrigin, 'idempotency-key': `connected-${randomUUID()}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBe(true);
  return response.json() as Promise<T>;
}

interface AppendRow {
  id: string;
  organizationId: string;
  projectId: string;
  transactionId: bigint;
}

interface BrowserCommandReceipt {
  label: string;
  objectType: string;
  objectId: string;
  priorIds: string[];
  transactionId: string;
  personId: string;
  sessionId: string;
  auditEventIds: string[];
}

/** Correlate each browser command with its new authoritative row and actual audit. */
function browserCommands(projectId: string, receipts: BrowserCommandReceipt[]) {
  return async <Row extends AppendRow>(
    scope: Page | Locator,
    label: string,
    proof: {
      objectType: string;
      action: string;
      read: (prisma: PrismaService) => Promise<Row[]>;
      verify: (row: Row) => void | Promise<void>;
      rendered?: (row: Row) => Promise<void>;
    },
  ): Promise<Row> => {
    const button = scope.getByRole('button', { name: label, exact: true });
    const page = button.page();
    const principal = AuthenticatedPrincipalSchema.parse(await command(page, '/auth/me'));
    const prisma = new PrismaService();
    try {
      const before = await proof.read(prisma);
      const priorIds = new Set(before.map((row) => row.id));
      const actionPath = new URL(page.url()).pathname;
      const [response] = await Promise.all([
        page.waitForResponse(
          (candidate) =>
            candidate.request().method() === 'POST' &&
            new URL(candidate.url()).pathname === actionPath &&
            Boolean(candidate.request().headers()['next-action']),
          { timeout: 30_000 },
        ),
        button.click({ timeout: 30_000 }),
      ]);
      expect(response.status(), `${label} exact server action transport`).toBe(200);
      // Streamed Next responses may retire their CDP body while rendering. The
      // proof is an exact new command receipt, not transport success or stale UI.
      await expect
        .poll(
          async () => (await proof.read(prisma)).filter((row) => !priorIds.has(row.id)).length,
          { timeout: 30_000, message: `${label} must append exactly one ${proof.objectType}` },
        )
        .toBe(1);
      const after = await proof.read(prisma);
      const byId = (left: Row, right: Row) => left.id.localeCompare(right.id);
      expect(after.filter((row) => priorIds.has(row.id)).sort(byId)).toEqual(before.sort(byId));
      const appended = after.filter((row) => !priorIds.has(row.id));
      expect(appended).toHaveLength(1);
      const row = appended[0]!;
      expect(row).toMatchObject({ organizationId: SYNTHETIC_ORGANIZATION_ID, projectId });
      await proof.verify(row);
      const audits = await prisma.activityEvent.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          objectType: proof.objectType,
          objectId: row.id,
          action: proof.action,
          transactionId: row.transactionId,
        },
      });
      expect(audits.length, `${label} must have a same-transaction creation audit`).toBeGreaterThan(
        0,
      );
      for (const audit of audits) {
        expect(audit).toMatchObject({
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
        });
      }
      const receipt = {
        label,
        objectType: proof.objectType,
        objectId: row.id,
        priorIds: [...priorIds],
        transactionId: row.transactionId.toString(),
        personId: principal.personId,
        sessionId: principal.sessionId,
        auditEventIds: audits.map((audit) => audit.id),
      };
      receipts.push(receipt);
      await test.info().attach(`browser-command-${receipts.length}-${proof.objectType}`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(receipt, null, 2)),
      });
      if (proof.rendered) {
        await proof.rendered(row);
      } else {
        const acknowledgment: Record<string, RegExp> = {
          Capture: /actual-value record was appended immutably/,
          'Record OPERATOR': /OPERATOR buyoff was submitted/,
          'Record INSPECTOR': /INSPECTOR buyoff was submitted/,
          'Raise NCR': /NCR raised from the selected operation actuals/,
          'Place record hold': /NCR record hold place was recorded/,
          'Place physical quarantine': /NCR physical quarantine place was recorded/,
          'Release record hold': /NCR record hold release was recorded/,
          'Release physical quarantine': /NCR physical quarantine release was recorded/,
          'Record scope decision': /NCR affected scope .* by an authorized human/,
          Investigating: /NCR transitioned to INVESTIGATING/,
          'Propose board disposition':
            /Board disposition proposed\. Each assigned reviewer must submit/,
          'Approve disposition':
            /Your decision was recorded for the exact proposal|Your decision was recorded and the independent board quorum is complete/,
          'Append REWORK': /rework operation was appended under the NCR/,
          'Append consume edge': /genealogy edge was appended/,
          'Verify disposition': /NCR transitioned to VERIFIED/,
          'Evaluate MES5 acceptance': /MES5 acceptance passed/,
          'Issue immutable as-built': /Immutable MES5 as-built artifact issued/,
        };
        const expected = acknowledgment[label];
        if (!expected)
          throw new Error(`No rendered command completion proof defined for ${label}.`);
        await expect(scope.getByRole('status').filter({ hasText: expected })).toBeVisible();
      }
      // Next's empty route announcer also has role=alert. Nonempty application
      // refusals remain failures; callers assert the resulting typed/UI state.
      await expect(scope.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
      return row;
    } finally {
      await prisma.$disconnect();
    }
  };
}

function ncrCard(page: Page, displayId: string) {
  return page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: displayId }) });
}

/** Only an empty metadata container is seeded; product/lot/quantity facts use APIs. */
async function registerMaterialPrerequisite(page: Page, projectId: string, runId: string) {
  const prisma = new PrismaService();
  const pilotId = randomUUID();
  let materialIdentityId: string;
  try {
    const material = await prisma.processAssuranceMaterialIdentity.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      orderBy: { identityKey: 'asc' },
    });
    materialIdentityId = material.id;
    await prisma.processAssurancePilot.create({
      data: {
        id: pilotId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId,
        displayKey: `SYNTHETIC-CONNECTED-${runId}`,
        dataClassification: 'SYNTHETIC',
        retentionMethod: 'Disposable synthetic closeout evidence; no authority facts seeded.',
        currentManifestId: null,
      },
    });
    expect(await prisma.processAssuranceAuthoritySeat.count({ where: { pilotId } })).toBe(0);
  } finally {
    await prisma.$disconnect();
  }
  const product = await command<{ id: string }>(page, '/process-assurance/products', {
    projectId,
    pilotId,
    materialIdentityId,
    displayKey: `SYNTHETIC-PRODUCT-${runId}`,
    supplierName: 'Synthetic local material supplier',
    supplierSite: 'Synthetic verification site',
    packaging: 'Synthetic sealed inspection material',
    dataRights: 'Synthetic test data only',
    isCandidate: true,
    isNewProduct: true,
    supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: false },
    fieldClassifications: {},
  });
  const lot = await command<{ id: string }>(page, '/process-assurance/lots', {
    projectId,
    pilotId,
    productId: product.id,
    displayKey: `SYNTHETIC-LOT-${runId}`,
    supplierLotCode: `SYNTHETIC-SUPPLIER-LOT-${runId}`,
    receivedAt: new Date().toISOString(),
  });
  return {
    pilotId,
    materialIdentityId,
    productId: product.id,
    lotId: lot.id,
  };
}

async function createOwnedClosureEvidenceAndBaseline(
  manager: Page,
  engineer: Page,
  quality: Page,
  source: Awaited<ReturnType<typeof createReleasedControlledSource>>,
  requirementSetId: string,
  runId: string,
) {
  const title = `Synthetic source closure evidence ${runId}`;
  await engineer.goto('/work');
  const entry = engineer.getByTestId('quick-entry');
  await entry.getByLabel('Title', { exact: true }).fill(title);
  await entry
    .getByLabel('Outcome — what needs to be true when this is done')
    .fill(
      `Retain independently verified evidence for source revision ${source.documentRevisionId} and requirement set ${requirementSetId}. This synthetic task remains owned and TRIAGED; it does not claim physical qualification or completed implementation.`,
    );
  await entry
    .getByRole('combobox', { name: 'Project', exact: true })
    .selectOption(source.projectId);
  await entry.getByRole('button', { name: 'File it', exact: true }).click();
  await expect(engineer.getByTestId('quick-entry-created')).toBeVisible();
  const created = (
    await command<WorkItem[]>(engineer, `/work-items?projectId=${source.projectId}`)
  ).filter((item) => item.title === title);
  expect(created).toHaveLength(1);
  const workItem = created[0]!;
  expect(workItem.state).toBe('SUBMITTED');

  await manager.goto('/work');
  const triage = manager.getByTestId(`triage-form-${workItem.displayId}`);
  for (let page = 0; page < 10 && (await triage.count()) === 0; page += 1) {
    const next = manager.getByTestId('triage-next');
    await expect(next).toBeVisible();
    const href = await next.getAttribute('href');
    if (!href) throw new Error('The next triage page must have a real route.');
    await manager.goto(href);
  }
  await expect(triage).toBeVisible();
  await triage
    .getByRole('combobox', { name: 'Owner', exact: true })
    .selectOption(SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId);
  await triage
    .getByRole('combobox', { name: 'Approver', exact: true })
    .selectOption(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId);
  // Its wrapping label also contains the critical-priority authority help text.
  // Bind the submitted field within this exact work item's triage form.
  const priority = triage.locator('select[name="priority"]');
  await expect(priority).toHaveCount(1);
  await priority.selectOption('P3');
  await triage
    .getByLabel('Acceptance criteria')
    .fill(
      'Preserve the exact controlled source bytes, independent quality verification, and the captured requirement/work/evidence baseline.',
    );
  await triage.getByRole('button', { name: 'Complete triage', exact: true }).click();
  await expect(manager.getByTestId(`triage-complete-${workItem.displayId}`)).toBeVisible();
  const { workItem: owned } = WorkItemDetailSchema.parse(
    await command(manager, `/work-items/${workItem.id}`),
  );
  expect(owned).toMatchObject({
    state: 'TRIAGED',
    accountableOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  });

  // The work-detail form only creates WorkItem-origin relationships. This
  // explicit authenticated command records the supported requirement-origin
  // IMPLEMENTS association; it does not imply the owned task is completed.
  const matrix = await command<Array<{ requirement: { id: string } }>>(
    engineer,
    `/tailoring/projects/${source.projectId}/requirement-sets/${requirementSetId}/matrix`,
  );
  expect(matrix.length).toBeGreaterThan(0);
  const relationshipIds: string[] = [];
  for (const row of matrix) {
    const relationship = await command<{ id: string }>(engineer, '/relationships', {
      type: 'IMPLEMENTS',
      source: { objectType: 'SourceRequirement', objectId: row.requirement.id, revision: null },
      target: {
        objectType: 'WorkItem',
        objectId: owned.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: owned.version },
      },
      sourceRationale:
        'Explicit synthetic closure-work association to this exact source requirement; no completed implementation is inferred.',
    });
    relationshipIds.push(relationship.id);
  }

  const evidenceSystem = `forgeops-connected-${runId}`;
  const dataReference = `synthetic://controlled-source/${source.sourceIntakeId}/revisions/${source.documentRevisionId}`;
  await engineer.goto(`/work/${owned.id}`);
  await engineer.getByRole('button', { name: 'Create evidence record', exact: true }).click();
  const recordForm = engineer
    .locator('form')
    .filter({ has: engineer.getByRole('button', { name: 'Create record', exact: true }) });
  await recordForm.getByLabel('Kind', { exact: true }).fill('SYNTHETIC_CONTROLLED_SOURCE_CLOSURE');
  await recordForm.getByLabel('Content hash').fill(source.artifact.originalSourceFileSha256);
  await recordForm.getByLabel('Originating system').fill(evidenceSystem);
  await recordForm.getByLabel('Data reference').fill(dataReference);
  await recordForm.getByRole('button', { name: 'Create record', exact: true }).click();
  await expect(engineer.getByText(/^Created record [0-9a-f-]{36}$/)).toBeVisible();

  await quality.goto(`/work/${owned.id}`);
  const record = quality
    .getByTestId('ev-linked-records')
    .getByRole('listitem')
    .filter({ hasText: evidenceSystem });
  await expect(record).toContainText(source.artifact.originalSourceFileSha256);
  await record
    .getByLabel('Rationale')
    .fill(
      'Quality independently checked the exact accepted and released synthetic source identity and byte digest; no physical inspection result is asserted by this source record.',
    );
  await record.getByRole('button', { name: 'Record verification', exact: true }).click();
  await expect(record).toContainText('Latest verification: VERIFIED');
  const evidence = (await command<EvidenceRecord[]>(quality, '/evidence/records')).filter(
    (item) => item.originatingSystem === evidenceSystem,
  );
  expect(evidence).toHaveLength(1);
  expect(evidence[0]).toMatchObject({
    linkedWorkItemId: owned.id,
    contentHash: source.artifact.originalSourceFileSha256,
    dataReference,
    capturedByPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  });
  const verified = await command<EvidenceVerificationEvent[]>(
    quality,
    `/evidence/records/${evidence[0]!.id}/verifications`,
  );
  expect(verified).toHaveLength(1);
  expect(verified[0]).toMatchObject({
    outcome: 'VERIFIED',
    verifiedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  });

  await quality.getByRole('button', { name: 'Capture baseline', exact: true }).click();
  const capture = quality
    .locator('form')
    .filter({ has: quality.getByRole('button', { name: 'Capture', exact: true }) });
  await capture.getByLabel('Requirement set id').fill(requirementSetId);
  await capture.getByRole('combobox', { name: 'Purpose', exact: true }).selectOption('RELEASE');
  await capture.getByRole('button', { name: 'Capture', exact: true }).click();
  const captured = quality.getByText(/^Captured [0-9a-f-]{36}$/);
  await expect(captured).toBeVisible();
  const baselineId = (await captured.innerText()).match(/[0-9a-f-]{36}/)?.[0];
  if (!baselineId) throw new Error('The browser must return the captured baseline identity.');
  const baseline = await command<ConfigurationBaseline>(quality, `/baselines/${baselineId}`);
  expect(baseline).toMatchObject({
    purpose: 'RELEASE',
    projectId: source.projectId,
    requirementSetId,
  });
  expect(baseline.snapshot.actions).toContainEqual({
    workItemId: owned.id,
    workItemVersion: owned.version,
    state: 'TRIAGED',
    implementsRelationshipIds: [...relationshipIds].sort(),
  });
  expect(baseline.snapshot.evidence).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        evidenceObjectId: evidence[0]!.id,
        contentSha256: source.artifact.originalSourceFileSha256,
        latestVerificationOutcome: 'VERIFIED',
        latestVerificationEventId: verified[0]!.id,
      }),
    ]),
  );
  await quality
    .getByTestId('base-list')
    .getByRole('button', { name: 'Reproduce', exact: true })
    .click();
  await expect(
    quality.getByText(/Stored hash valid: true.*current state match: true/),
  ).toBeVisible();
  await quality.reload();
  await expect(quality.getByTestId('base-list')).toContainText(baseline.snapshotSha256);
  await expect(record).toContainText('Latest verification: VERIFIED');
  return {
    baseline,
    workItemId: owned.id,
    workItemVersion: owned.version,
    workItemState: owned.state,
    ownerPersonId: owned.accountableOwnerPersonId,
    evidenceRecordId: evidence[0]!.id,
    verificationId: verified[0]!.id,
    relationshipIds,
  };
}

test('connected synthetic lifecycle: new source through independent rework and exact issued artifact', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  expect(process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE']).toBe('true');
  expect(test.info().config.metadata['syntheticErpMode']).toBe('synthetic-json');
  const snapshotPath: unknown = test.info().config.metadata['syntheticErpSnapshotPath'];
  if (typeof snapshotPath !== 'string' || !isAbsolute(snapshotPath))
    throw new Error(
      'Configure a fresh absolute synthetic ERP snapshot path for this disposable test.',
    );
  // MES display identifiers require the explicit uppercase SYN vocabulary.
  const runId = randomUUID().toUpperCase();
  const source =
    await test.step('Browser kickoff, exact source upload and independent controlled release', () =>
      createReleasedControlledSource(
        browser,
        // The development provider has an explicit synthetic vocabulary, not
        // general-purpose extraction. Upload a new source using that vocabulary.
        '4.1 The synthetic inspection pressure shall meet the threshold of 10 kPa; readings above this maximum require rework.\n',
        'connected-inspection',
      ));
  const browserCommandReceipts: BrowserCommandReceipt[] = [];
  const submit = browserCommands(source.projectId, browserCommandReceipts);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () => browser.newContext({ baseURL: e2eWebOrigin })),
  );
  const [manager, engineer, operator, quality] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  if (!manager || !engineer || !operator || !quality)
    throw new Error('Four independent actor contexts are required.');
  const manufacturingContext = await browser.newContext({ baseURL: e2eWebOrigin });
  const manufacturing = await manufacturingContext.newPage();
  let ownsSnapshot = false;
  try {
    await Promise.all([
      authenticateE2ePage(manager, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER),
      authenticateE2ePage(engineer, SYNTHETIC_ROLE_PEOPLE.ENGINEER),
      authenticateE2ePage(operator, SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR),
      authenticateE2ePage(quality, SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER),
      authenticateE2ePage(manufacturing, SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER),
    ]);
    for (const role of ['TECHNICIAN_OPERATOR', 'MANUFACTURING_ENGINEER'] as const) {
      await command(manager, `/programs/projects/${source.projectId}/memberships`, {
        personId: SYNTHETIC_ROLE_PEOPLE[role].personId,
        roleId: SYNTHETIC_ROLE_IDS[role],
      });
    }
    const principal = AuthenticatedPrincipalSchema.parse(await command(operator, '/auth/me'));
    const qualityPrincipal = AuthenticatedPrincipalSchema.parse(await command(quality, '/auth/me'));
    const manufacturingPrincipal = AuthenticatedPrincipalSchema.parse(
      await command(manufacturing, '/auth/me'),
    );
    expect(principal.personId).not.toBe(qualityPrincipal.personId);
    expect(principal.sessionId).not.toBe(qualityPrincipal.sessionId);
    expect(qualityPrincipal.personId).toBe(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId);
    expect(manufacturingPrincipal.personId).toBe(
      SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
    );
    expect(qualityPrincipal.roleKeys).toContain('QUALITY_ENGINEER');
    expect(manufacturingPrincipal.roleKeys).toContain('MANUFACTURING_ENGINEER');
    expect(qualityPrincipal.personId).not.toBe(manufacturingPrincipal.personId);
    expect(qualityPrincipal.sessionId).not.toBe(manufacturingPrincipal.sessionId);

    const requirementSetId =
      await test.step('Extraction candidates receive actual browser dispositions and promotion', async () => {
        let run = await command<{
          id: string;
          state: string;
          candidates: Array<{ id: string; claimedVerbatimText: string }>;
        }>(engineer, '/tailoring/extraction-runs', {
          documentRevisionId: source.documentRevisionId,
          canonicalSourceArtifactId: source.artifact.id,
          rulePack: {
            name: 'synthetic-connected-inspection',
            version: '1',
            digest: 'c'.repeat(64),
          },
          analysisOptions: {},
          deliberateRerunKey: runId,
        });
        for (let hop = 0; hop < 4 && run.state !== 'SUCCEEDED'; hop += 1) {
          run = await command(engineer, `/tailoring/extraction-runs/${run.id}/refresh`, {});
        }
        expect(run.state).toBe('SUCCEEDED');
        expect(run.candidates.length).toBeGreaterThan(0);
        expect(run.candidates.map((candidate) => candidate.claimedVerbatimText)).toEqual([
          'shall meet the threshold of 10 kPa',
        ]);
        await engineer.goto(`/extraction-runs/${run.id}`);
        for (const candidate of run.candidates) {
          const card = engineer
            .locator('article')
            .filter({ hasText: candidate.claimedVerbatimText });
          await card.getByRole('button', { name: 'Accept', exact: true }).click();
          await expect(
            engineer.getByRole('status').filter({ hasText: 'Recorded ACCEPT' }).first(),
          ).toBeVisible();
        }
        await engineer.getByRole('button', { name: 'Promote reviewed candidates' }).click();
        await expect(engineer.getByRole('status').filter({ hasText: 'Promoted' })).toBeVisible();
        const review = await command<{ promotion: { requirementSetId: string } }>(
          engineer,
          `/tailoring/extraction-runs/${run.id}/review`,
        );
        return review.promotion.requirementSetId;
      });

    await test.step('Quality assesses the new requirements with the actual released source citation', async () => {
      await quality.goto(`/projects/${source.projectId}/tailoring`);
      // New projects have no active vocabulary. Create the governed scheme
      // through the existing quality UI; do not inherit a seeded project's codes.
      await quality.getByRole('link', { name: 'Schemes', exact: true }).click();
      await expect(quality.getByRole('heading', { name: 'Tailoring schemes' })).toBeVisible();
      await quality.getByLabel('Scheme name').fill(`Synthetic pressure assessment ${runId}`);
      await quality.getByLabel('Code ID').fill('APPLY_AS_WRITTEN');
      await quality.getByLabel('Label', { exact: true }).fill('Apply as written');
      await quality
        .getByLabel('Definition', { exact: true })
        .fill(
          'Apply the exact released synthetic pressure requirement, with artifact-bound evidence.',
        );
      await quality.getByLabel('Requires artifact-bound evidence').check();
      await quality.getByRole('button', { name: 'Create scheme', exact: true }).click();
      await expect(quality.getByRole('status')).toContainText(
        'Scheme created. It is ready for use.',
      );
      await quality.getByRole('link', { name: 'Tailoring matrix', exact: true }).click();
      const matrixPath = `/projects/${source.projectId}/tailoring/${requirementSetId}`;
      const matrixLink = quality
        .getByRole('link', { name: 'Open matrix', exact: true })
        .and(quality.locator(`a[href="${matrixPath}"]`));
      await expect(matrixLink).toHaveCount(1);
      await matrixLink.click();
      await expect(quality).toHaveURL(matrixPath);
      await expect(
        quality.getByRole('link', { name: 'Assess requirement', exact: true }),
      ).toHaveCount(1);
      while (await quality.getByRole('link', { name: 'Assess requirement', exact: true }).count()) {
        await quality
          .getByRole('link', { name: 'Assess requirement', exact: true })
          .first()
          .click();
        const form = quality.getByTestId('tailoring-assessment-form');
        await expect(form).toBeVisible();
        await form.locator('#tailoring-applicability').selectOption('APPLICABLE');
        const codeSelect = form.locator('#tailoring-code');
        const applyCode = await codeSelect
          .locator('option')
          .evaluateAll((options) =>
            options
              .find((option) => option.textContent?.startsWith('APPLY_AS_WRITTEN'))
              ?.getAttribute('value'),
          );
        expect(applyCode, 'The explicit apply-as-written vocabulary must exist').toBeTruthy();
        await codeSelect.selectOption(applyCode!);
        await form
          .locator('#tailoring-rationale')
          .fill(
            'Synthetic human assessment: apply the exact released inspection requirement as written.',
          );
        await form
          .locator('select[name="evidenceArtifactDocumentRevisionId"]')
          .selectOption(source.documentRevisionId);
        await form
          .locator('textarea[name="evidenceSummary"]')
          .fill(
            'The uploaded and independently released source defines this synthetic inspection limit; no physical qualification is claimed.',
          );
        await form
          .locator('input[name="evidenceSourceLabel"]')
          .fill('Actual controlled synthetic source');
        await form.getByRole('button', { name: 'Save assessment' }).click();
        await expect(form.getByRole('status')).toContainText('Assessment saved.');
        await quality.getByRole('link', { name: 'Close editor' }).click();
      }
      await expect(
        quality.getByRole('link', { name: 'Revise assessment', exact: true }),
      ).toHaveCount(1);
    });

    const closure =
      await test.step('Owned closure work, independent evidence verification, and exact browser baseline', () =>
        createOwnedClosureEvidenceAndBaseline(
          manager,
          engineer,
          quality,
          source,
          requirementSetId,
          runId,
        ));
    const { baseline } = closure;
    const prisma = new PrismaService();
    let instructionDocumentId: string;
    try {
      const revision = await prisma.documentRevision.findUniqueOrThrow({
        where: { id: source.documentRevisionId },
      });
      instructionDocumentId = revision.documentId;
    } finally {
      await prisma.$disconnect();
    }
    const created = await command<{ revision: { id: string; contentDigestSha256: string } }>(
      quality,
      '/mes/travelers',
      Mes3CreateTravelerRequestSchema.parse({
        projectId: source.projectId,
        displayId: `TRV-SYN-${runId}`,
        processFamily: 'Synthetic generic inspection',
        processBaselineId: baseline.id,
        operations: [
          {
            sequence: 1,
            operationKind: 'INSPECTION',
            displayId: 'OP-SYN-INSPECT-1',
            instructionDocumentId,
            instructionRevisionId: source.documentRevisionId,
            mandatory: true,
            predecessorSequences: [],
            processBaseline: null,
            executionContract: {
              requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
              requiredActualNames: ['synthetic_inspection_pressure'],
              disagreementTolerance: { amount: 0.1, unit: 'kPa' },
            },
          },
        ],
      }),
    );
    const prerequisiteSource = {
      projectId: source.projectId,
      documentRevisionId: source.documentRevisionId,
      evidenceRecordId: closure.evidenceRecordId,
      contentSha256: source.artifact.originalSourceFileSha256,
      runId,
    };
    const competency =
      await test.step('Pin actual project qualifications to the new traveler and refuse missing or expired evidence', () =>
        prepareConnectedCompetency(quality, operator, prerequisiteSource, created.revision.id));
    await command(quality, `/mes/travelers/revisions/${created.revision.id}/release`, {
      expectedContentDigestSha256: created.revision.contentDigestSha256,
    });
    const unitId = randomUUID();
    const unitDisplayId = `UNIT-SYN-${runId}`;
    const instance = await command<{ id: string }>(
      quality,
      `/mes/travelers/revisions/${created.revision.id}/instances`,
      {
        displayId: `TRV-SYN-INSTANCE-${runId}`,
        serializedUnitIdentityId: unitId,
        serializedUnitDisplayId: unitDisplayId,
        cardinality: 'SERIALIZED_UNIT',
      },
    );
    const materialMetadata = await registerMaterialPrerequisite(quality, source.projectId, runId);
    const supplier =
      await test.step('Release the same traveler material through supplier receiving and refuse premature genealogy admission', () =>
        releaseConnectedMaterial(quality, operator, prerequisiteSource, {
          lotId: materialMetadata.lotId,
          travelerInstanceId: instance.id,
        }));
    const material = { ...materialMetadata, identityId: supplier.identityId };
    const equipment =
      await test.step('Activate candidate identities and establish actual calibrated and qualified equipment readiness', () =>
        prepareConnectedEquipment(quality, prerequisiteSource, instance.id));
    const travelerPath = `/travelers/${unitDisplayId}`;
    const execution = () =>
      command<Operation[]>(quality, `/mes/instances/${instance.id}/execution`);
    await operator.goto(travelerPath);
    await operator.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(operator.getByRole('alert').filter({ hasText: /\S/ })).toContainText(
      'ERP-associated',
    );
    expect(await execution()).toHaveLength(0);

    await test.step('Explicit configured synthetic ERP observation and human association', async () => {
      const externalWorkOrderId = `WO-SYN-${runId}`;
      await writeFile(
        snapshotPath,
        JSON.stringify({
          profile: 'SYNTHETIC_ONLY',
          contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
          snapshots: [
            {
              externalWorkOrderId,
              organizationId: SYNTHETIC_ORGANIZATION_ID,
              projectId: source.projectId,
              observedRevision: 'SYNTHETIC-1',
              observedStatus: 'RELEASED',
              partDisplayId: unitDisplayId,
              quantity: 1,
              quantityUnit: 'EA',
              sourceClock: 'ERP_SOURCE',
              sampleTime: new Date().toISOString(),
            },
          ],
        }),
        { flag: 'wx' },
      );
      ownsSnapshot = true;
      const observation = await command<{ id: string; adapterStatus: string }>(
        quality,
        `/mes/instances/${instance.id}/erp-observations`,
        {
          sourceShape: 'GENERIC',
          expectedExternalWorkOrderId: externalWorkOrderId,
          expectedObservedRevision: 'SYNTHETIC-1',
        },
      );
      expect(observation.adapterStatus).toBe('OK');
      await command(quality, `/mes/instances/${instance.id}/erp-associations`, {
        observationId: observation.id,
        expectedExternalWorkOrderId: externalWorkOrderId,
        expectedObservedRevision: 'SYNTHETIC-1',
      });
    });
    await operator.reload();
    const startReceipt = await submit(operator, 'Start', {
      objectType: 'MesOperationStartCheck',
      action: 'mes.execution.start',
      read: async (db) => {
        // Start creates its execution instance. Scope both pre/post reads to
        // this traveler and its exact already-authored revision operation.
        const operations = await db.mesOperationInstance.findMany({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: source.projectId,
            travelerInstanceId: instance.id,
            revisionId: created.revision.id,
            revisionOperationId: competency.revisionOperationId,
            executionCycle: 1,
          },
        });
        expect(operations.length).toBeLessThanOrEqual(1);
        return db.mesOperationStartCheck.findMany({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            operationInstanceId: { in: operations.map((operation) => operation.id) },
          },
        });
      },
      verify: (row) => {
        expect(row).toMatchObject({
          expectedRevisionId: created.revision.id,
          personId: principal.personId,
          sessionId: principal.sessionId,
          status: 'PASS',
        });
        expect(row.competencyAuthorizationDecisionId).toBeTruthy();
      },
      rendered: async () => {
        await expect(operator.locator('a[aria-current="true"][href*="?op="]')).toContainText(
          'IN_PROGRESS',
        );
        await expect(operator.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
      },
    });
    const initialExecution = await execution();
    expect(initialExecution).toHaveLength(1);
    const initial = initialExecution[0]!;
    expect(startReceipt.operationInstanceId).toBe(initial.operation.id);
    expect(initial.operation.state).toBe('IN_PROGRESS');

    const unitLedger = await command<{ id: string }>(
      quality,
      `/mes/projects/${source.projectId}/genealogy/identities`,
      {
        identityKind: 'SERIALIZED_UNIT',
        displayId: unitDisplayId,
        quantityUnit: 'EA',
        issuedQuantity: 1,
        serializedUnitIdentityId: unitId,
        travelerInstanceId: instance.id,
        markingKnown: true,
      },
    );
    expect(unitLedger.id).not.toBe(unitId);
    await command(quality, `/mes/projects/${source.projectId}/genealogy/edges`, {
      edgeType: 'CONSUME',
      ancestorIdentityId: material.identityId,
      descendantIdentityId: unitLedger.id,
      quantity: 0.25,
      quantityUnit: 'g',
      operationInstanceId: initial.operation.id,
      evidenceRecordIds: [],
    });
    await operator.reload();
    await operator
      .getByRole('combobox', { name: 'Genealogy ancestor identity', exact: true })
      .selectOption(material.identityId);
    await operator.getByLabel('Genealogy quantity').fill('0.75');
    await operator.getByLabel('Genealogy unit').fill('g');
    await submit(operator, 'Append consume edge', {
      objectType: 'Mes5GenealogyEdge',
      action: 'mes.genealogy.write',
      read: (db) =>
        db.mes5GenealogyEdge.findMany({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            operationInstanceId: initial.operation.id,
          },
        }),
      verify: (row) => {
        expect(row).toMatchObject({
          edgeType: 'CONSUME',
          ancestorIdentityId: material.identityId,
          descendantIdentityId: unitLedger.id,
          quantityUnit: 'g',
          erpInventoryDecrement: false,
        });
        expect(row.quantity.toString()).toBe('0.75');
      },
    });
    await expect(operator.getByText(/CONSUME.*0\.75 g/)).toBeVisible();
    const genealogy = await command<{
      edges: Array<{ ancestorIdentityId: string; descendantIdentityId: string }>;
    }>(quality, `/mes/instances/${instance.id}/genealogy`);
    expect(
      genealogy.edges.filter(
        (edge) =>
          edge.ancestorIdentityId === material.identityId &&
          edge.descendantIdentityId === unitLedger.id,
      ),
    ).toHaveLength(2);

    const executionPrerequisites: Array<
      Awaited<ReturnType<typeof assertConnectedOperationPrerequisites>>
    > = [];
    const inspectAndComplete = async (value: string) => {
      const active = (await execution()).at(-1)!;
      expect(active.operation.state).toBe('IN_PROGRESS');
      const operationInstanceId = active.operation.id;
      await operator.reload();
      await operator.getByLabel('Measured value').fill(value);
      await operator.getByLabel('Unit', { exact: true }).fill('kPa');
      await submit(operator, 'Capture', {
        objectType: 'MesProcessValue',
        action: 'mes.execution.actual',
        read: (db) =>
          db.mesProcessValue.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
          }),
        verify: (row) => {
          expect(row).toMatchObject({
            operationInstanceId,
            numericValue: value,
            unit: 'kPa',
            actorPersonId: principal.personId,
            actorSessionId: principal.sessionId,
          });
        },
      });
      await submit(operator, 'Record OPERATOR', {
        objectType: 'MesOperationBuyoff',
        action: 'mes.execution.buyoff',
        read: (db) =>
          db.mesOperationBuyoff.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
          }),
        verify: (row) => {
          expect(row).toMatchObject({
            operationInstanceId,
            role: 'OPERATOR',
            actorPersonId: principal.personId,
            actorSessionId: principal.sessionId,
          });
          expect(row.competencyAuthorizationDecisionId).toBeTruthy();
        },
      });
      await quality.goto(travelerPath);
      await submit(quality, 'Record INSPECTOR', {
        objectType: 'MesOperationBuyoff',
        action: 'mes.execution.buyoff',
        read: (db) =>
          db.mesOperationBuyoff.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
          }),
        verify: (row) => {
          expect(row).toMatchObject({
            operationInstanceId,
            role: 'INSPECTOR',
            actorPersonId: qualityPrincipal.personId,
            actorSessionId: qualityPrincipal.sessionId,
          });
          expect(row.competencyAuthorizationDecisionId).toBeTruthy();
        },
      });
      await operator.reload();
      await submit(operator, 'Complete', {
        objectType: 'MesOperationTransition',
        action: 'mes.execution.transition',
        read: (db) =>
          db.mesOperationTransition.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, operationInstanceId },
          }),
        verify: (row) => {
          expect(row).toMatchObject({
            operationInstanceId,
            fromState: 'IN_PROGRESS',
            toState: 'COMPLETE',
          });
        },
        rendered: async () => {
          await expect(operator.locator('a[aria-current="true"][href*="?op="]')).toContainText(
            'COMPLETE',
          );
          await expect(operator.getByRole('button', { name: 'Complete', exact: true })).toHaveCount(
            0,
          );
        },
      });
      const latest = (await execution()).at(-1)!;
      expect(latest.operation.state).toBe('COMPLETE');
      expect(latest.actuals.at(-1)).toMatchObject({
        numericValue: value,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
      });
      expect(new Set(latest.buyoffs.map((buyoff) => buyoff.actorPersonId)).size).toBe(2);
      expect(latest.buyoffs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: 'OPERATOR',
            actorPersonId: principal.personId,
            actorSessionId: principal.sessionId,
          }),
          expect.objectContaining({
            role: 'INSPECTOR',
            actorPersonId: qualityPrincipal.personId,
            actorSessionId: qualityPrincipal.sessionId,
          }),
        ]),
      );
      executionPrerequisites.push(
        await assertConnectedOperationPrerequisites(latest.operation.id, competency, {
          operator: { personId: principal.personId, sessionId: principal.sessionId },
          quality: { personId: qualityPrincipal.personId, sessionId: qualityPrincipal.sessionId },
        }),
      );
      return latest;
    };
    const original = await inspectAndComplete('12.1');
    await operator
      .getByRole('combobox', { name: 'NCR trigger', exact: true })
      .selectOption('OTHER');
    await operator
      .getByLabel('NCR rationale')
      .fill(
        `Synthetic human source-criterion finding: recorded 12.1 kPa exceeds the 10 kPa maximum in released source revision ${source.documentRevisionId}. This generic inspection has no automated process-window determination. Preserve completed history and reinspect after rework.`,
      );
    await submit(operator, 'Raise NCR', {
      objectType: 'MesNcr',
      action: 'mes.ncr.raise',
      read: (db) =>
        db.mesNcr.findMany({
          where: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            sourceTravelerInstanceId: instance.id,
          },
        }),
      verify: (row) => {
        expect(row).toMatchObject({
          state: 'OPEN',
          triggerKind: 'OTHER',
          exceptionCode: 'MES6_OPERATOR_REVIEW',
          sourceTravelerInstanceId: instance.id,
          sourceOperationInstanceId: original.operation.id,
        });
      },
    });
    const ncr = z
      .array(Mes4bNcrDetailSchema)
      .parse(await command(quality, `/mes/ncrs?projectId=${source.projectId}`))
      .find((item) => item.sourceTravelerInstanceId === instance.id)!;
    expect(ncr).toBeTruthy();
    expect(ncr).toMatchObject({
      triggerKind: 'OTHER',
      exceptionCode: 'MES6_OPERATOR_REVIEW',
      sourceOperationInstanceId: original.operation.id,
      sourceTravelerInstanceId: instance.id,
    });
    const readNcr = async () =>
      Mes4bNcrDetailSchema.parse(await command(quality, `/mes/ncrs/${ncr.id}`));
    const containment = async (
      scope: Locator,
      label: string,
      kind: 'RECORD_HOLD' | 'PHYSICAL_QUARANTINE',
      action: 'PLACE' | 'RELEASE',
    ) => {
      await submit(scope, label, {
        objectType: 'MesNcrContainment',
        action: 'mes.ncr.containment',
        read: (db) =>
          db.mesNcrContainment.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: ncr.id },
          }),
        verify: (row) => {
          expect(row).toMatchObject({ ncrId: ncr.id, kind, action });
        },
      });
      const expected = action === 'PLACE' ? 'OPEN' : 'RELEASED';
      const current = await readNcr();
      expect(
        kind === 'RECORD_HOLD' ? current.recordHoldState : current.physicalQuarantineState,
      ).toBe(expected);
      const gateLabel = kind === 'RECORD_HOLD' ? 'Record hold' : 'Physical quarantine';
      await expect(scope.getByText(gateLabel, { exact: true }).locator('..')).toContainText(
        expected,
      );
    };
    const transition = async (
      scope: Locator,
      label: string,
      fromState: 'CONTAINED' | 'DISPOSITIONED' | 'VERIFIED',
      toState: 'INVESTIGATING' | 'VERIFIED' | 'CLOSED',
    ) => {
      expect((await readNcr()).state).toBe(fromState);
      await submit(scope, label, {
        objectType: 'MesNcrTransition',
        action: 'mes.ncr.transition',
        read: (db) =>
          db.mesNcrTransition.findMany({
            where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: ncr.id },
          }),
        verify: (row) => {
          expect(row).toMatchObject({ ncrId: ncr.id, fromState, toState });
        },
        ...(toState === 'CLOSED'
          ? {
              rendered: async () => {
                await expect(scope.locator('summary')).toContainText('CLOSED');
                await expect(scope).toHaveJSProperty('open', false);
              },
            }
          : {}),
      });
      expect((await readNcr()).state).toBe(toState);
      await expect(scope.locator('summary')).toContainText(toState);
    };
    await quality.reload();
    let card = ncrCard(quality, ncr.displayId);
    await containment(card, 'Place record hold', 'RECORD_HOLD', 'PLACE');
    await containment(card, 'Place physical quarantine', 'PHYSICAL_QUARANTINE', 'PLACE');
    await card
      .getByLabel('Scope rationale')
      .fill(
        'Confirm the exact synthetic unit and its stored quality genealogy; no inferred production scope.',
      );
    const scopeReceipt = await submit(card, 'Record scope decision', {
      objectType: 'MesNcrAffectedScope',
      action: 'mes.ncr.scope',
      read: (db) =>
        db.mesNcrAffectedScope.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: ncr.id },
        }),
      verify: (row) => {
        expect(row).toMatchObject({ ncrId: ncr.id, decision: 'CONFIRM' });
        expect(ncr.sourceIdentityId).toBe(unitId);
        expect(row.acceptedItems).toEqual([
          {
            identityId: unitId,
            identityDisplayId: unitDisplayId,
            unitRevision: null,
            source: 'HUMAN_CONFIRMED',
          },
        ]);
      },
    });
    expect((await readNcr()).acceptedAffectedItems).toEqual(scopeReceipt.acceptedItems);
    await expect(
      card.getByText('No human-confirmed set. Genealogy proposal does not authorize scope.', {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(card.getByRole('listitem').filter({ hasText: unitDisplayId })).toBeVisible();
    await card
      .getByLabel('Investigating rationale')
      .fill('Investigate the captured pressure exception before requesting a board decision.');
    await transition(card, 'Investigating', 'CONTAINED', 'INVESTIGATING');
    const investigatingNcr = await readNcr();
    expect(investigatingNcr.state).toBe('INVESTIGATING');
    expect(investigatingNcr.boardProposals).toHaveLength(0);
    const boardRationale =
      'Synthetic REWORK proposal: retain the first measurement and append an independent inspection cycle.';
    const qualityReviewRationale =
      'Quality independently approves this exact synthetic rework proposal and frozen evidence.';
    const manufacturingReviewRationale =
      'Manufacturing independently approves the displayed rework proposal after reviewing its exact digest.';
    await card.getByRole('combobox', { name: 'Disposition', exact: true }).selectOption('REWORK');
    await card
      .getByRole('combobox', { name: 'Quality reviewer', exact: true })
      .selectOption(qualityPrincipal.personId);
    await card
      .getByRole('combobox', { name: 'Technical reviewer', exact: true })
      .selectOption(`${manufacturingPrincipal.personId}:MANUFACTURING_ENGINEER`);
    await card.getByLabel('Board rationale').fill(boardRationale);
    await submit(card, 'Propose board disposition', {
      objectType: 'MesNcrBoardProposal',
      action: 'mes.ncr.decision',
      read: (db) =>
        db.mesNcrBoardProposal.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: ncr.id },
        }),
      verify: (row) => {
        expect(row).toMatchObject({ ncrId: ncr.id, expectedNcrVersion: investigatingNcr.version });
        expect(row.request).toMatchObject({ disposition: 'REWORK', rationale: boardRationale });
      },
    });
    const proposedNcr = await readNcr();
    expect(proposedNcr.state).toBe('INVESTIGATING');
    expect(proposedNcr.boardProposals).toHaveLength(1);
    const pendingProposal = proposedNcr.boardProposals[0]!;
    expect(pendingProposal.status).toBe('PENDING');
    expect(pendingProposal.votes).toEqual([]);
    // Freeze the actual proposal before either reviewer signs. Later reads must
    // preserve this request/digest and add only the separately authenticated votes.
    expect(pendingProposal.request).toEqual({
      expectedVersion: investigatingNcr.version,
      boardType: investigatingNcr.boardType,
      disposition: 'REWORK',
      boardMembers: [
        { personId: qualityPrincipal.personId, role: 'QUALITY_ENGINEER' },
        { personId: manufacturingPrincipal.personId, role: 'MANUFACTURING_ENGINEER' },
      ],
      quorum: 2,
      votingRule: 'UNANIMOUS',
      rationale: boardRationale,
      evidence: [
        {
          reference: `mes-ncr://${ncr.id}/snapshot`,
          digestSha256: investigatingNcr.snapshotSha256,
          observedAt: investigatingNcr.snapshot.capturedAt,
        },
      ],
    });
    expect(pendingProposal.contentDigestSha256).toBe(
      hashCanonicalJson({
        contractVersion: investigatingNcr.contractVersion,
        proposalId: pendingProposal.id,
        organizationId: investigatingNcr.organizationId,
        projectId: investigatingNcr.projectId,
        ncrId: ncr.id,
        revision: pendingProposal.revision,
        expectedNcrVersion: investigatingNcr.version,
        snapshotSha256: investigatingNcr.snapshotSha256,
        request: pendingProposal.request,
        boardMembers: pendingProposal.boardMembers,
      }),
    );
    const proposalRegion = (scope: Locator) =>
      scope.getByRole('region', {
        name: `Board proposal ${pendingProposal.revision}`,
        exact: true,
      });
    const qualityProposal = proposalRegion(card);
    await expect(qualityProposal).toContainText(pendingProposal.contentDigestSha256);
    await expect(qualityProposal).toContainText(boardRationale);
    await expect(qualityProposal).toContainText('0 recorded decisions');
    await qualityProposal.getByLabel('Your review rationale').fill(qualityReviewRationale);
    const voteReceipt = (personId: string, sessionId: string, rationale: string) => ({
      objectType: 'MesNcrBoardVote',
      action: 'mes.ncr.decision',
      read: (db: PrismaService) =>
        db.mesNcrBoardVote.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, proposalId: pendingProposal.id },
        }),
      verify: (row: Awaited<ReturnType<PrismaService['mesNcrBoardVote']['findFirstOrThrow']>>) => {
        expect(row).toMatchObject({
          ncrId: ncr.id,
          proposalId: pendingProposal.id,
          personId,
          sessionId,
          rationale,
          vote: 'APPROVE',
          evidence: pendingProposal.request.evidence,
        });
      },
    });
    await submit(
      qualityProposal,
      'Approve disposition',
      voteReceipt(qualityPrincipal.personId, qualityPrincipal.sessionId, qualityReviewRationale),
    );
    const qualityVotedNcr = await readNcr();
    expect(qualityVotedNcr.state).toBe('INVESTIGATING');
    expect(qualityVotedNcr.boardProposals).toEqual([
      {
        ...pendingProposal,
        votes: [
          expect.objectContaining({
            personId: qualityPrincipal.personId,
            sessionId: qualityPrincipal.sessionId,
            role: 'QUALITY_ENGINEER',
            vote: 'APPROVE',
            rationale: qualityReviewRationale,
            evidence: pendingProposal.request.evidence,
          }),
        ],
      },
    ]);
    const qualityVote = qualityVotedNcr.boardProposals[0]!.votes[0]!;
    await manufacturing.goto(travelerPath);
    const manufacturingCard = ncrCard(manufacturing, ncr.displayId);
    const manufacturingProposal = proposalRegion(manufacturingCard);
    await expect(manufacturingProposal).toContainText(pendingProposal.contentDigestSha256);
    await expect(manufacturingProposal).toContainText(boardRationale);
    await expect(manufacturingProposal).toContainText('1 recorded decisions');
    await manufacturingProposal
      .getByLabel('Your review rationale')
      .fill(manufacturingReviewRationale);
    await submit(
      manufacturingProposal,
      'Approve disposition',
      voteReceipt(
        manufacturingPrincipal.personId,
        manufacturingPrincipal.sessionId,
        manufacturingReviewRationale,
      ),
    );
    const dispositionedNcr = await readNcr();
    expect(dispositionedNcr.state).toBe('DISPOSITIONED');
    expect(dispositionedNcr.boardProposals).toEqual([
      {
        ...pendingProposal,
        status: 'APPROVED',
        votes: [
          qualityVote,
          expect.objectContaining({
            personId: manufacturingPrincipal.personId,
            sessionId: manufacturingPrincipal.sessionId,
            role: 'MANUFACTURING_ENGINEER',
            vote: 'APPROVE',
            rationale: manufacturingReviewRationale,
            evidence: pendingProposal.request.evidence,
          }),
        ],
      },
    ]);
    const approvedProposal = dispositionedNcr.boardProposals[0]!;
    expect(new Set(approvedProposal.votes.map((vote) => vote.personId)).size).toBe(2);
    expect(new Set(approvedProposal.votes.map((vote) => vote.sessionId)).size).toBe(2);
    expect(new Set(approvedProposal.votes.map((vote) => vote.approvalEventId)).size).toBe(2);
    await quality.reload();
    await expect(qualityProposal).toContainText('APPROVED');
    await expect(qualityProposal).toContainText('2 recorded decisions');
    await expect(qualityProposal).toContainText(pendingProposal.contentDigestSha256);
    await operator.reload();
    await submit(ncrCard(operator, ncr.displayId), 'Append REWORK', {
      objectType: 'MesNcrDispositionOperation',
      action: 'mes.ncr.disposition_operation',
      read: (db) =>
        db.mesNcrDispositionOperation.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, ncrId: ncr.id },
        }),
      verify: (row) => {
        expect(row).toMatchObject({
          ncrId: ncr.id,
          sourceOperationId: original.operation.id,
          dispositionKind: 'REWORK',
          requiredRebuyoff: true,
        });
        expect(row.operationInstanceId).not.toBe(original.operation.id);
      },
    });
    const reworked = await inspectAndComplete('9.5');
    expect(reworked.operation.id).not.toBe(original.operation.id);
    expect(reworked.operation.reworkOfOperationInstanceId).toBe(original.operation.id);
    expect(reworked.operation.executionCycle).toBeGreaterThan(original.operation.executionCycle);
    expect(
      (await execution()).find((item) => item.operation.id === original.operation.id)?.actuals,
    ).toEqual(original.actuals);
    await quality.reload();
    card = ncrCard(quality, ncr.displayId);
    await containment(card, 'Release record hold', 'RECORD_HOLD', 'RELEASE');
    await containment(card, 'Release physical quarantine', 'PHYSICAL_QUARANTINE', 'RELEASE');
    await card
      .getByLabel('Verify disposition rationale')
      .fill(
        'The new 9.5 kPa inspection and independent buyoffs satisfy this synthetic rework disposition.',
      );
    await transition(card, 'Verify disposition', 'DISPOSITIONED', 'VERIFIED');
    await card
      .getByLabel('Closure waiver reason')
      .fill(
        'Bounded synthetic demonstration only: quality waives a separate corrective-action work item while retaining the disposition and completed reinspection evidence.',
      );
    await transition(card, 'Close NCR', 'VERIFIED', 'CLOSED');
    const closedNcr = await readNcr();
    expect(closedNcr.state).toBe('CLOSED');
    expect(closedNcr.boardProposals).toEqual([approvedProposal]);
    await submit(quality, 'Evaluate MES5 acceptance', {
      objectType: 'Mes5AcceptanceEvaluation',
      action: 'mes.acceptance.evaluate',
      read: (db) =>
        db.mes5AcceptanceEvaluation.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
        }),
      verify: (row) => {
        expect(row).toMatchObject({ travelerInstanceId: instance.id, accepted: true, reasons: [] });
      },
    });
    await expect(
      quality.getByRole('status').filter({ hasText: 'MES5 acceptance passed' }),
    ).toBeVisible();
    const issuedReceipt = await submit(quality, 'Issue immutable as-built', {
      objectType: 'Mes5AsBuiltArtifact',
      action: 'mes.as-built.export',
      read: (db) =>
        db.mes5AsBuiltArtifact.findMany({
          where: { organizationId: SYNTHETIC_ORGANIZATION_ID, travelerInstanceId: instance.id },
        }),
      verify: (row) => {
        expect(row.travelerInstanceId).toBe(instance.id);
        expect(row.manifest).toMatchObject({ acceptance: { accepted: true } });
        expect(createHash('sha256').update(row.content).digest('hex')).toBe(row.contentSha256);
      },
    });
    const artifact = await command<{
      id: string;
      contentSha256: string;
      manifest: { acceptance: { accepted: boolean } };
    }>(quality, `/mes/instances/${instance.id}/as-built`);
    expect(artifact.manifest.acceptance.accepted).toBe(true);
    expect(artifact).toMatchObject({
      id: issuedReceipt.id,
      contentSha256: issuedReceipt.contentSha256,
    });
    const downloadPromise = quality.waitForEvent('download');
    await quality.getByRole('link', { name: 'DOWNLOAD EXACT ISSUED JSON' }).click();
    const downloadPath = await (await downloadPromise).path();
    if (!downloadPath) throw new Error('The exact issued JSON download was not retained.');
    const bytes = await readFile(downloadPath);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(artifact.contentSha256);
    const issued = Mes5AsBuiltDocumentSchema.parse(JSON.parse(bytes.toString('utf8')));
    const issuedPrerequisites = z
      .object({
        startChecks: z.array(
          z.object({ id: z.string(), competencyAuthorizationDecisionId: z.string() }).passthrough(),
        ),
        buyoffs: z.array(z.object({ competencyAuthorizationDecisionId: z.string() }).passthrough()),
      })
      .parse(issued.execution);
    for (const operationProof of executionPrerequisites) {
      expect(issuedPrerequisites.startChecks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: operationProof.startCheckId,
            competencyAuthorizationDecisionId: operationProof.decisions.find(
              (row) => row.purpose === 'EXECUTION_START',
            )!.id,
          }),
        ]),
      );
      for (const decision of operationProof.decisions.filter((row) => row.purpose === 'BUYOFF')) {
        expect(issuedPrerequisites.buyoffs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ competencyAuthorizationDecisionId: decision.id }),
          ]),
        );
      }
    }
    const issuedGenealogy = z
      .object({
        identities: z.array(
          z.object({ id: z.string(), feedstockLotId: z.string().nullable() }).passthrough(),
        ),
      })
      .parse(issued.genealogy);
    expect(issuedGenealogy.identities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: material.identityId, feedstockLotId: material.lotId }),
      ]),
    );
    expect(issued.manifest).toMatchObject({
      travelerInstanceId: instance.id,
      projectId: source.projectId,
      acceptance: { accepted: true },
    });
    const issuedTraveler = z
      .object({
        instance: z.object({ id: z.string() }),
        revision: z.object({ id: z.string(), processBaselineId: z.string() }),
        instructionRevisions: z.array(
          z.object({ id: z.string(), contentHashDigest: z.string() }).passthrough(),
        ),
        baselines: z.array(
          z
            .object({
              id: z.string(),
              snapshotSha256: z.string(),
              snapshotCanonicalJson: z.string(),
            })
            .passthrough(),
        ),
      })
      .parse(issued.traveler);
    expect(issuedTraveler.instance.id).toBe(instance.id);
    expect(issuedTraveler.revision).toEqual({
      id: created.revision.id,
      processBaselineId: baseline.id,
    });
    const issuedInstruction = issuedTraveler.instructionRevisions.find(
      (revision) => revision.id === source.documentRevisionId,
    );
    expect(issuedInstruction).toMatchObject({
      contentHashDigest: source.artifact.originalSourceFileSha256,
    });
    const issuedBaseline = issuedTraveler.baselines.find((row) => row.id === baseline.id);
    if (!issuedInstruction || !issuedBaseline)
      throw new Error('Issued bytes must contain this run’s exact source revision and baseline.');
    expect(issuedBaseline.snapshotSha256).toBe(baseline.snapshotSha256);
    expect(
      createHash('sha256').update(issuedBaseline.snapshotCanonicalJson, 'utf8').digest('hex'),
    ).toBe(baseline.snapshotSha256);
    expect(
      BaselineSnapshotV1Schema.parse(JSON.parse(issuedBaseline.snapshotCanonicalJson)),
    ).toEqual(baseline.snapshot);
    expect(issued.manifest.sourceRecords).toEqual(
      expect.arrayContaining([
        {
          sourceType: 'DocumentRevision',
          sourceId: source.documentRevisionId,
          sourceDigestSha256: hashCanonicalJson(issuedInstruction),
        },
        {
          sourceType: 'ConfigurationBaseline',
          sourceId: baseline.id,
          sourceDigestSha256: hashCanonicalJson(issuedBaseline),
        },
      ]),
    );
    await quality.reload();
    await expect(quality.getByRole('link', { name: 'DOWNLOAD EXACT ISSUED JSON' })).toBeVisible();
    const issuedScreenshot = test.info().outputPath('connected-issued-as-built.png');
    await quality.screenshot({ path: issuedScreenshot, fullPage: true });
    await test
      .info()
      .attach('issued-as-built-ui', { path: issuedScreenshot, contentType: 'image/png' });

    await test.step('Later owned-work drift preserves the captured baseline and issued bytes', async () => {
      const changed = await engineer.request.patch(
        `${e2eApiOrigin}/api/v1/work-items/${closure.workItemId}`,
        {
          headers: { origin: e2eWebOrigin, 'idempotency-key': `connected-drift-${runId}` },
          data: {
            expectedVersion: closure.workItemVersion,
            description:
              'Synthetic follow-up after immutable capture: this owned task remains TRIAGED and is not completed implementation.',
          },
        },
      );
      expect(changed.ok(), `owned work update: ${changed.status()} ${await changed.text()}`).toBe(
        true,
      );
      expect(await changed.json()).toMatchObject({
        id: closure.workItemId,
        version: closure.workItemVersion + 1,
        state: 'TRIAGED',
      });
      await quality.goto(`/work/${closure.workItemId}`);
      await quality
        .getByTestId('base-list')
        .getByRole('button', { name: 'Reproduce', exact: true })
        .click();
      await expect(
        quality.getByText(/Stored hash valid: true.*current state match: false/),
      ).toBeVisible();
      expect(
        (await command<ConfigurationBaseline>(quality, `/baselines/${baseline.id}`)).snapshot,
      ).toEqual(baseline.snapshot);
      const retained = await command<{ id: string; contentSha256: string; content: string }>(
        quality,
        `/mes/instances/${instance.id}/as-built`,
      );
      expect(retained).toMatchObject({ id: artifact.id, contentSha256: artifact.contentSha256 });
      expect(Buffer.from(retained.content, 'base64')).toEqual(bytes);
    });
    expect(browserCommandReceipts).toHaveLength(25);
    expect(new Set(browserCommandReceipts.map((receipt) => receipt.objectId)).size).toBe(25);
    await test.info().attach('connected-synthetic-lifecycle-receipt', {
      contentType: 'application/json',
      body: Buffer.from(
        JSON.stringify(
          {
            scope: 'SYNTHETIC_GENERIC_INSPECTION',
            productionAuthorization: 'NOT_AUTHORIZED',
            source,
            requirementSetId,
            closure,
            baselineId: baseline.id,
            travelerInstanceId: instance.id,
            material,
            prerequisites: { supplier, competency, equipment, execution: executionPrerequisites },
            browserCommandReceipts,
            unitLedgerId: unitLedger.id,
            originalOperationId: original.operation.id,
            reworkOperationId: reworked.operation.id,
            ncrId: ncr.id,
            ncrBoardApproval: {
              principals: {
                quality: {
                  personId: qualityPrincipal.personId,
                  sessionId: qualityPrincipal.sessionId,
                },
                manufacturing: {
                  personId: manufacturingPrincipal.personId,
                  sessionId: manufacturingPrincipal.sessionId,
                },
              },
              pendingProposal,
              qualityVotedProposal: qualityVotedNcr.boardProposals[0],
              approvedProposal,
            },
            artifactId: artifact.id,
            artifactSha256: artifact.contentSha256,
            simulatedPrerequisites: [
              'synthetic credential directory',
              'metadata-only pilot',
              'existing synthetic material catalogue',
              'CANDIDATE-only fixture/metrology identity bootstrap with actual creation audit; no public create endpoints',
              'configured JSON ERP observation',
            ],
            apiOnlyCommands: [
              'additional project memberships',
              'extraction request/refresh',
              'explicit requirement-to-work IMPLEMENTS associations',
              'later governed work-version change to challenge immutable baseline reproduction',
              'traveler definition/release/instantiate',
              'ERP observation/association',
              'product/lot/ledger registration',
              'supplier approval, receiving certificate/inspection, and same-traveler material release',
              'personnel qualification/evidence, operation requirements, and recorded missing/expired refusals',
              'equipment activation, method release, calibration, qualification, and refused/passing readiness',
              'initial material association',
            ],
          },
          null,
          2,
        ),
      ),
    });
  } finally {
    if (ownsSnapshot) await unlink(snapshotPath);
    await Promise.all([...contexts, manufacturingContext].map((context) => context.close()));
  }
});
