// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';

import { PrismaService } from '../../apps/api/src/infrastructure/database/prisma.service';
import { e2eApiOrigin, e2eWebOrigin } from './e2e-origins';

const seedPassword = process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me';

interface UploadCapability {
  readonly uploadUrl: string;
  readonly capability: string;
  readonly expiresAt: string;
}

async function loginCookie(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.post(`${e2eApiOrigin}/api/v1/auth/credentials/login`, {
    data: { email, password: seedPassword },
    headers: { origin: e2eWebOrigin },
  });
  expect(response.status(), `${email} login`).toBe(201);
  const cookie = response.headers()['set-cookie']?.split(';')[0];
  expect(cookie, `${email} session cookie`).toBeTruthy();
  return cookie as string;
}

test('Wave 1 TAIL-01: browser direct upload preserves governed object and audit lineage', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const runId = Date.now().toString();
  const managerCookie = await loginCookie(
    request,
    SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  );
  const projectResponse = await request.post(
    `${e2eApiOrigin}/api/v1/programs/${SYNTHETIC_PROGRAM_ID}/projects`,
    {
      data: {
        name: `Synthetic TAIL-01 browser proof ${runId}`,
        description: 'Synthetic browser-to-object source-intake verification.',
        leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
        customerReference: null,
        contractReference: null,
        governanceClassification: 'SYNTHETIC',
      },
      headers: {
        cookie: managerCookie,
        origin: e2eWebOrigin,
        'idempotency-key': `tail01-project-${runId}`,
      },
    },
  );
  expect(projectResponse.status()).toBe(201);
  const project = (await projectResponse.json()) as { id: string; name: string };
  const unscopedProjectResponse = await request.post(
    `${e2eApiOrigin}/api/v1/programs/${SYNTHETIC_PROGRAM_ID}/projects`,
    {
      data: {
        name: `Synthetic TAIL-01 unscoped control ${runId}`,
        description: 'Synthetic control project without source-intake membership.',
        leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
        customerReference: null,
        contractReference: null,
        governanceClassification: 'SYNTHETIC',
      },
      headers: {
        cookie: managerCookie,
        origin: e2eWebOrigin,
        'idempotency-key': `tail01-unscoped-project-${runId}`,
      },
    },
  );
  expect(unscopedProjectResponse.status()).toBe(201);
  const unscopedProject = (await unscopedProjectResponse.json()) as { id: string; name: string };
  const membershipResponse = await request.post(
    `${e2eApiOrigin}/api/v1/programs/projects/${project.id}/memberships`,
    {
      data: {
        personId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        roleId: SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN,
      },
      headers: {
        cookie: managerCookie,
        origin: e2eWebOrigin,
        'idempotency-key': `tail01-membership-${runId}`,
      },
    },
  );
  expect(membershipResponse.status()).toBe(201);

  await page.goto('/login?next=/projects');
  await page.getByLabel('Email').fill(SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email);
  await page.getByLabel('Password').fill(seedPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/projects$/u);

  const unscopedProjectRow = page.locator('li').filter({ hasText: unscopedProject.name });
  await expect(unscopedProjectRow.getByRole('link', { name: 'Source intake' })).toHaveCount(0);
  const projectRow = page.locator('li').filter({ hasText: project.name });
  const intakeLink = projectRow.getByRole('link', { name: 'Source intake' });
  await expect(intakeLink).toHaveAttribute(
    'href',
    `/projects/${encodeURIComponent(project.id)}/source-intake`,
  );
  await intakeLink.click();

  await expect(page.getByRole('heading', { name: 'Document intake' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Controlled source intake' })).toBeVisible();
  await expect(page.getByText(/^Loading source intake/u)).toHaveCount(0);

  const bytes = Buffer.from('Synthetic TAIL-01 browser-to-object proof. No private corpus.\n');
  const fileName = `synthetic-tail01-browser-proof-${runId}.txt`;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const contentDigest = `sha-256=:${createHash('sha256').update(bytes).digest('base64')}:`;
  let legacyByteProxyUsed = false;
  page.on('request', (browserRequest) => {
    const url = new URL(browserRequest.url());
    if (
      url.origin === e2eWebOrigin &&
      url.pathname.endsWith('/content') &&
      url.pathname.includes('/source-intake/')
    ) {
      legacyByteProxyUsed = true;
    }
  });

  const collectionPath = `/api/projects/${project.id}/source-intake`;
  const intentPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === collectionPath && response.request().method() === 'POST',
  );
  const capabilityPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.startsWith(`${collectionPath}/`) &&
      new URL(response.url()).pathname.endsWith('/upload-capability') &&
      response.request().method() === 'POST',
  );
  const directPromise = page.waitForResponse(
    (response) =>
      response.url().startsWith(`${e2eApiOrigin}/api/v1/source-intake-uploads/`) &&
      response.url().endsWith('/content') &&
      response.request().method() === 'PUT',
  );
  const refreshPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === collectionPath && response.request().method() === 'GET',
  );

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose source files' }).click();
  await (await chooser).setFiles({ name: fileName, mimeType: 'text/plain', buffer: bytes });

  const intentResponse = await intentPromise;
  expect(intentResponse.status()).toBe(201);
  const [capabilityResponse, directResponse, refreshResponse] = await Promise.all([
    capabilityPromise,
    directPromise,
    refreshPromise,
  ]);
  expect(capabilityResponse.status()).toBe(201);
  const capability = (await capabilityResponse.json()) as UploadCapability;
  const preflightResponse = await request.fetch(capability.uploadUrl, {
    method: 'OPTIONS',
    headers: {
      origin: e2eWebOrigin,
      'access-control-request-method': 'PUT',
      'access-control-request-headers': 'authorization,content-digest,idempotency-key',
    },
  });
  expect(preflightResponse.status()).toBe(204);
  expect(preflightResponse.headers()['access-control-allow-origin']).toBe(e2eWebOrigin);
  expect(preflightResponse.headers()['access-control-allow-methods']).toContain('PUT');
  expect(preflightResponse.headers()['access-control-allow-headers']).toContain('authorization');
  expect(directResponse.status()).toBe(200);
  expect(refreshResponse.status()).toBe(200);

  const sourceIntent = (await intentResponse.json()) as { id: string; projectId: string };
  const directResult = (await directResponse.json()) as {
    outcome: string;
    source: {
      id: string;
      projectId: string;
      status: string;
      uploadState: string;
      scanState: string;
      sha256: string | null;
      byteLength: number | null;
    };
  };
  const directRequest = directResponse.request();
  const directHeaders = await directRequest.allHeaders();
  const directIdempotencyKey = directHeaders['idempotency-key'];
  const directAuthorization = directHeaders['authorization'];

  expect(sourceIntent.projectId).toBe(project.id);
  expect(directRequest.url()).toBe(capability.uploadUrl);
  expect(directHeaders['cookie']).toBeUndefined();
  expect(directHeaders['content-digest']).toBe(contentDigest);
  expect(Boolean(directIdempotencyKey)).toBe(true);
  expect(Boolean(directAuthorization?.startsWith('Bearer fo1.'))).toBe(true);
  expect(directAuthorization === `Bearer ${capability.capability}`).toBe(true);
  expect(directResponse.headers()['access-control-allow-origin']).toBe(e2eWebOrigin);
  expect(legacyByteProxyUsed).toBe(false);
  expect(directResult).toMatchObject({
    outcome: 'STORED',
    source: {
      id: sourceIntent.id,
      projectId: project.id,
      status: 'ACCEPTED',
      uploadState: 'COMPLETED',
      scanState: 'CLEAN',
      sha256,
      byteLength: bytes.byteLength,
    },
  });

  const batch = page.getByLabel('Current upload batch');
  await expect(
    batch.getByRole('progressbar', { name: `${fileName} upload progress` }),
  ).toHaveAttribute('aria-valuenow', '100');
  await expect(batch).toContainText('COMPLETE');
  await expect(batch).toContainText('Completed: STORED.');
  const lineage = page
    .getByRole('heading', { name: 'Project intake lineage' })
    .locator('xpath=ancestor::section');
  const row = lineage.locator('li').filter({ hasText: fileName });
  await expect(row).toContainText(/ACCEPTED.*COMPLETED.*scan CLEAN/u);
  await expect(row).toContainText(`SHA-256 ${sha256}`);

  const replay = await page.evaluate(
    async (input) => {
      const response = await fetch(input.uploadUrl, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${input.capability}`,
          'content-type': 'application/octet-stream',
          'content-digest': input.contentDigest,
          'idempotency-key': input.idempotencyKey,
        },
        body: new Uint8Array(input.bytes),
      });
      return { status: response.status, body: (await response.json()) as unknown };
    },
    {
      uploadUrl: capability.uploadUrl,
      capability: capability.capability,
      contentDigest,
      idempotencyKey: directIdempotencyKey as string,
      bytes: [...bytes],
    },
  );
  expect(replay).toMatchObject({
    status: 401,
    body: {
      code: 'UNAUTHENTICATED',
      message: 'The upload capability is invalid or expired.',
    },
  });

  const prisma = new PrismaService();
  try {
    const stored = await prisma.sourceIntake.findUniqueOrThrow({
      where: { id: sourceIntent.id },
    });
    expect(stored).toMatchObject({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: project.id,
      status: 'ACCEPTED',
      uploadState: 'COMPLETED',
      scanState: 'CLEAN',
      mediaType: 'text/plain',
      sha256,
      storageBucket: 'forgeops-source-intake-test',
      storageObjectVersion: `local-${sha256}`,
      storageEtag: sha256,
    });
    expect(stored.byteLength).toBe(BigInt(bytes.byteLength));

    const idempotency = await prisma.idempotencyRecord.findMany({
      where: { organizationId: stored.organizationId, resultRef: stored.id },
      select: { scope: true, key: true, status: true, resultState: true },
    });
    expect(idempotency).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scope: 'tailoring.source_intake.upload_capability',
          status: 'COMPLETED',
          resultState: 'CONSUMED',
        }),
        expect.objectContaining({
          scope: 'tailoring.source_intake.content',
          key: directIdempotencyKey,
          status: 'COMPLETED',
          resultState: 'CLEAN',
        }),
      ]),
    );

    const events = await prisma.activityEvent.findMany({
      where: {
        organizationId: stored.organizationId,
        objectType: 'SourceIntake',
        objectId: stored.id,
      },
      select: { action: true },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    expect(events.map(({ action }) => action)).toEqual([
      'tailoring.source_intake.create',
      'tailoring.source_intake.content.started',
      'tailoring.source_intake.content.validated',
      'tailoring.source_intake.object.completed',
      'tailoring.source_intake.scan.started',
      'tailoring.source_intake.scan.completed',
    ]);

    const objectPath = resolve(
      process.env['SOURCE_INTAKE_LOCAL_ROOT'] ?? resolve(process.cwd(), '.data/source-intake'),
      stored.storageBucket,
      stored.storageObjectKey,
    );
    expect(await readFile(objectPath)).toEqual(bytes);
    expect(JSON.parse(await readFile(`${objectPath}.lineage.json`, 'utf8'))).toEqual({
      objectVersion: `local-${sha256}`,
      etag: sha256,
    });
  } finally {
    await prisma.$disconnect();
  }
});
