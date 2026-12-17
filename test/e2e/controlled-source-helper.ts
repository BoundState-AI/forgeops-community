// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  ProgramSetupPortfolioSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import { hashPassword } from '../../apps/api/src/identity/credentials/password-hasher';
import { authenticateE2ePage } from './e2e-auth';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

interface ControlledSourceReceipt {
  projectId: string;
  sourceIntakeId: string;
  documentRevisionId: string;
  artifact: { id: string; contentSha256: string; originalSourceFileSha256: string };
  authorPersonId: string;
  releasePersonId: string;
}

/** Identity is an explicit prerequisite, not a simulated approval or lifecycle seed. */
async function createReleaseIdentity(runId: string) {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
    throw new Error('Controlled-source identity setup requires a confirmed disposable database.');
  }
  const person = {
    personId: randomUUID(),
    displayName: `Synthetic release controller ${runId}`,
    email: `synthetic-release-${runId}@forgeops.test`,
  };
  const identityId = randomUUID();
  const passwordHash = await hashPassword(
    process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me',
  );
  const prisma = new PrismaService();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.person.create({
        data: {
          id: person.personId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          displayName: person.displayName,
          email: person.email,
          normalizedEmail: person.email,
          status: 'ACTIVE',
          skillsAndQualifications: { syntheticPrerequisite: true },
          availabilityRules: { syntheticPrerequisite: true },
        },
      });
      await tx.authIdentity.create({
        data: {
          id: identityId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          provider: 'CREDENTIALS',
          subject: person.email,
          normalizedEmail: person.email,
          active: true,
        },
      });
      await tx.credentialSecret.create({
        data: {
          identityId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          passwordHash,
          requiresReset: false,
        },
      });
    });
  } finally {
    await prisma.$disconnect();
  }
  return person;
}

async function apiJson(page: Page, path: string) {
  const response = await page.request.get(`${e2eApiOrigin}/api/v1${path}`);
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBe(true);
  return response.json() as Promise<unknown>;
}

async function submitProjectForm(page: Page, name: string, updated: string) {
  const button = page.getByRole('button', { name, exact: true });
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === '/projects' &&
        Boolean(candidate.request().headers()['next-action']),
      { timeout: 30_000 },
    ),
    button.click({ timeout: 30_000 }),
  ]);
  // A hydrated Next action can stream the redirect target as a component response.
  // Require the exact redirect instruction and browser destination in both cases.
  if (response.status() === 200) {
    expect(response.headers()['content-type']).toMatch(/^text\/x-component\b/);
  } else {
    expect(response.status(), `${name} must complete its governed server-action redirect`).toBe(
      303,
    );
  }
  expect(response.headers()['x-action-redirect']).toBe(`/projects?updated=${updated};push`);
  await expect(page).toHaveURL(new RegExp(`/projects\\?updated=${updated}$`, 'u'));
  await expect(button).toBeEnabled();
  if (updated === 'membership') {
    // Consecutive assignments share the same redirect URL. Wait for the new form,
    // so its reset cannot erase the next person's selection after this helper returns.
    const membership = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Assign scoped role', exact: true }) });
    await expect(membership.getByRole('combobox', { name: 'Person', exact: true })).toHaveValue('');
    await expect(
      membership.getByRole('combobox', { name: 'Existing role', exact: true }),
    ).toBeDisabled();
  }
}

/**
 * All source/project/review/release mutations use real rendered controls. Each actor
 * has its own browser context. Only the extra unprivileged credential above is seeded.
 * The returned IDs are from this run, never a seeded released revision.
 */
export async function createReleasedControlledSource(
  browser: Browser,
  sourceText: string,
  label: string,
): Promise<ControlledSourceReceipt> {
  const runId = randomUUID();
  const releasePerson = await createReleaseIdentity(runId);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () => browser.newContext({ baseURL: e2eWebOrigin })),
  );
  const [manager, author, quality, releaser] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  if (!manager || !author || !quality || !releaser)
    throw new Error('Four actor pages are required.');
  try {
    await Promise.all([
      authenticateE2ePage(manager, SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER),
      authenticateE2ePage(author, SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN),
      authenticateE2ePage(quality, SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER),
    ]);
    await author.goto('/directory');
    await author
      .getByRole('combobox', { name: 'Person', exact: true })
      .selectOption(releasePerson.personId);
    await author
      .getByRole('combobox', { name: 'Role', exact: true })
      .selectOption(SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN);
    await author.getByRole('button', { name: 'Assign role', exact: true }).click();
    await expect(author).toHaveURL(/\/directory\?updated=role-assignment$/u);
    await authenticateE2ePage(releaser, releasePerson);
    const principals = await Promise.all(
      [manager, author, quality, releaser].map(
        async (page) =>
          (await apiJson(page, '/auth/me')) as { personId: string; sessionId: string },
      ),
    );
    expect(new Set(principals.map((principal) => principal.personId)).size).toBe(4);
    expect(new Set(principals.map((principal) => principal.sessionId)).size).toBe(4);

    const projectName = `Synthetic ${label} ${runId}`;
    await manager.goto('/projects');
    const projectForm = manager
      .locator('article')
      .filter({ has: manager.getByRole('heading', { name: 'Create project', exact: true }) });
    await projectForm
      .getByRole('combobox', { name: 'Program', exact: true })
      .selectOption(SYNTHETIC_PROGRAM_ID);
    await projectForm.getByLabel('Project name', { exact: true }).fill(projectName);
    await projectForm
      .getByLabel('Description', { exact: true })
      .fill('Synthetic connected intake and independent document release proof.');
    await projectForm
      .getByRole('combobox', { name: 'Project lead', exact: true })
      .selectOption(SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId);
    await projectForm
      .getByRole('combobox', { name: 'Initial classification', exact: true })
      .selectOption('SYNTHETIC');
    await submitProjectForm(manager, 'Create project', 'project');
    const portfolio = ProgramSetupPortfolioSchema.parse(await apiJson(manager, '/programs/setup'));
    const project = portfolio.programs
      .flatMap((program) => program.projects)
      .find((item) => item.name === projectName);
    if (!project) throw new Error('Browser-created project must be persisted.');
    const members = [
      [
        SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN,
      ],
      [releasePerson.personId, SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN],
      [SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId, SYNTHETIC_ROLE_IDS.QUALITY_ENGINEER],
      [SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId, SYNTHETIC_ROLE_IDS.ENGINEER],
    ];
    for (const [personId, roleId] of members) {
      const membership = manager
        .locator('article')
        .filter({ has: manager.getByRole('heading', { name: 'Assign scoped role', exact: true }) });
      await membership
        .getByRole('combobox', { name: 'Project', exact: true })
        .selectOption(project.id);
      await membership
        .getByRole('combobox', { name: 'Person', exact: true })
        .selectOption(personId!);
      await membership
        .getByRole('combobox', { name: 'Existing role', exact: true })
        .selectOption(roleId!);
      await submitProjectForm(manager, 'Assign scoped role', 'membership');
      await expect
        .poll(async () => {
          const persisted = ProgramSetupPortfolioSchema.parse(
            await apiJson(manager, '/programs/setup'),
          );
          return persisted.programs
            .flatMap((program) => program.projects)
            .find((item) => item.id === project.id)
            ?.memberships.filter(
              (member) => member.personId === personId && member.roleId === roleId,
            ).length;
        })
        .toBe(1);
    }

    const intakePath = `/projects/${project.id}/source-intake`;
    const collectionPath = `/api${intakePath}`;
    await author.goto(intakePath);
    await expect(author.getByRole('heading', { name: 'Controlled source intake' })).toBeVisible();
    const bytes = Buffer.from(sourceText, 'utf8');
    const originalSha256 = createHash('sha256').update(bytes).digest('hex');
    const fileName = `synthetic-${label}-${runId}.txt`;
    const directPromise = author.waitForResponse(
      (response) =>
        response.url().startsWith(`${e2eApiOrigin}/api/v1/source-intake-uploads/`) &&
        response.url().endsWith('/content') &&
        response.request().method() === 'PUT',
    );
    const statusPromise = author.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${collectionPath}/canonicalizations` &&
        response.request().method() === 'GET',
    );
    const chooser = author.waitForEvent('filechooser');
    await author.getByRole('button', { name: 'Choose source files' }).click();
    await (await chooser).setFiles({ name: fileName, mimeType: 'text/plain', buffer: bytes });
    const direct = await directPromise;
    expect(direct.status(), await direct.text()).toBe(200);
    const upload = (await direct.json()) as {
      source: { id: string; sha256: string; scanState: string; uploadState: string };
    };
    expect(upload.source).toMatchObject({
      sha256: originalSha256,
      scanState: 'CLEAN',
      uploadState: 'COMPLETED',
    });
    const status = await statusPromise;
    expect(status.ok(), `Canonicalization collection: ${await status.text()}`).toBe(true);
    // Creation fields are replaced by the review/release workflow after a
    // successful canonicalization. Keep the row bound to its persistent panel
    // and unique source filename, not to an input that legitimately unmounts.
    const row = author
      .getByRole('region', { name: 'Canonical source control', exact: true })
      .getByRole('listitem')
      .filter({ hasText: fileName });
    await expect(row).toHaveCount(1);
    await expect(row.getByLabel('Document number', { exact: true })).toBeEnabled();
    await row.getByLabel('Document number', { exact: true }).fill(`SYNTHETIC-${label}-${runId}`);
    await row.getByLabel('Revision label', { exact: true }).fill('A');
    await row
      .getByLabel('Document title', { exact: true })
      .fill(`Synthetic ${label} controlled source`);
    const canonicalPromise = author.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${collectionPath}/canonicalizations` &&
        response.request().method() === 'POST',
    );
    await row.getByRole('button', { name: 'Create revision and canonicalize' }).click();
    const canonical = await canonicalPromise;
    expect(canonical.ok(), await canonical.text()).toBe(true);
    const result = (await canonical.json()) as {
      attempt: {
        state: string;
        artifact: {
          id: string;
          originalSourceFileSha256: string;
          canonicalContentSha256: string;
          documentRevision: { id: string; state: string };
        };
      };
    };
    expect(result.attempt.state).toBe('SUCCEEDED');
    const artifact = result.attempt.artifact;
    expect(artifact.originalSourceFileSha256).toBe(originalSha256);
    expect(artifact.documentRevision.state).toBe('DRAFT');
    const workflowPath = `${collectionPath}/canonicalizations/${upload.source.id}/workflow`;
    const reviewPromise = author.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === workflowPath && response.request().method() === 'POST',
    );
    await row.getByRole('button', { name: 'Request quality review' }).click();
    const reviewResponse = await reviewPromise;
    expect(reviewResponse.ok(), await reviewResponse.text()).toBe(true);
    const prisma = new PrismaService();
    try {
      const review = await prisma.documentReview.findFirstOrThrow({
        where: { documentRevisionId: artifact.documentRevision.id },
        orderBy: { createdAt: 'desc' },
      });
      await quality.goto('/document-reviews');
      const reviewCard = quality.getByTestId(`document-review-${review.id}`);
      await reviewCard.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(reviewCard.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
      const decisions = await prisma.documentReviewDecision.findMany({
        where: { reviewId: review.id },
      });
      expect(decisions).toHaveLength(1);
      expect(decisions[0]).toMatchObject({
        reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        decision: 'APPROVE',
        reviewedDocumentVersion: review.targetDocumentVersion,
        authenticationContext: { sessionId: principals[2]!.sessionId },
      });
      await releaser.goto(intakePath);
      const releaseRow = releaser
        .locator('li')
        .filter({ hasText: fileName })
        .filter({ has: releaser.getByRole('button', { name: 'Release approved revision' }) });
      const releasePromise = releaser.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === workflowPath &&
          response.request().method() === 'POST',
      );
      await releaseRow.getByRole('button', { name: 'Release approved revision' }).click();
      const release = await releasePromise;
      expect(release.ok(), await release.text()).toBe(true);
      const revision = await prisma.documentRevision.findUniqueOrThrow({
        where: { id: artifact.documentRevision.id },
      });
      expect(revision.state).toBe('RELEASED');
      expect(revision.authoredByPersonId).toBe(
        SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
      );
      expect(releasePerson.personId).not.toBe(revision.authoredByPersonId);
      const releaseEvents = await prisma.activityEvent.findMany({
        where: { objectId: artifact.documentRevision.id, actorPersonId: releasePerson.personId },
      });
      expect(
        releaseEvents.length,
        'Independent release must leave its actual actor audit',
      ).toBeGreaterThan(0);
      for (const event of releaseEvents) {
        expect(event.actorSessionId).toBe(principals[3]!.sessionId);
        const session = await prisma.authSession.findUniqueOrThrow({
          where: { id: event.actorSessionId! },
        });
        expect(session.personId).toBe(releasePerson.personId);
      }
    } finally {
      await prisma.$disconnect();
    }
    const receipt: ControlledSourceReceipt = {
      projectId: project.id,
      sourceIntakeId: upload.source.id,
      documentRevisionId: artifact.documentRevision.id,
      artifact: {
        id: artifact.id,
        contentSha256: artifact.canonicalContentSha256,
        originalSourceFileSha256: artifact.originalSourceFileSha256,
      },
      authorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
      releasePersonId: releasePerson.personId,
    };
    await releaser.reload();
    const reloadedSource = releaser
      .getByRole('region', { name: 'Canonical source control', exact: true })
      .getByRole('listitem')
      .filter({ hasText: fileName });
    await expect(reloadedSource).toHaveCount(1);
    await expect(reloadedSource).toContainText('RELEASED');
    await expect(reloadedSource).toContainText(artifact.documentRevision.id);
    await test.info().attach('controlled-source-released-ui', {
      body: await releaser.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    await test.info().attach('controlled-source-lineage', {
      body: Buffer.from(JSON.stringify(receipt, null, 2)),
      contentType: 'application/json',
    });
    return receipt;
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

/** Separately selected negative assertion; never implicit in ordinary source setup. */
export async function assertRetiredSourceTextRoute(page: Page, source: ControlledSourceReceipt) {
  const prisma = new PrismaService();
  try {
    // A real scoped revision and formerly valid request shape distinguish a
    // retired endpoint from a missing-record or unauthenticated 404.
    const where = {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      documentRevisionId: source.documentRevisionId,
    };
    const before = await prisma.canonicalSourceArtifact.count({ where });
    const response = await page.request.post(
      `${e2eApiOrigin}/api/v1/tailoring/canonical-source-artifacts`,
      {
        headers: { origin: e2eWebOrigin, 'idempotency-key': `retired-source-${randomUUID()}` },
        data: {
          documentRevisionId: source.documentRevisionId,
          originalSourceFileSha256: source.artifact.originalSourceFileSha256,
          sourceText: 'Caller-supplied replacement text must never become controlled source.',
        },
      },
    );
    expect(response.status(), 'Caller-supplied canonical source HTTP route is retired').toBe(404);
    expect(await prisma.canonicalSourceArtifact.count({ where })).toBe(before);
    await test.info().attach('retired-source-text-route', {
      contentType: 'application/json',
      body: Buffer.from(
        JSON.stringify({
          documentRevisionId: source.documentRevisionId,
          status: 404,
          artifactCountUnchanged: true,
        }),
      ),
    });
  } finally {
    await prisma.$disconnect();
  }
}
