// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { AuditService } from '../../src/audit/audit.service';
import type { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaSourceIntakeStore } from '../../src/source-intake/prisma-source-intake.store';
import {
  PrismaSourceCanonicalizationStore,
  type BeginCanonicalizationOperation,
} from '../../src/source-canonicalization/prisma-source-canonicalization.store';
import { createSourceCanonicalizationParserRegistry } from '../../src/source-canonicalization/source-canonicalization.registry';
import { CanonicalDocumentPersistence } from '../../src/document-reviews/canonical-document.persistence';
import { PrismaDocumentReviewStore } from '../../src/document-reviews/prisma-document-review.store';
import { DocumentReviewService } from '../../src/document-reviews/document-review.service';
import { PolicyService, DEFAULT_POLICY_ENGINE } from '../../src/policy/policy.service';

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const projectId = SYNTHETIC_PROJECT_ID;
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');

export async function syntheticPrincipal(
  prisma: PrismaService,
  role: keyof typeof SYNTHETIC_ROLE_PEOPLE,
): Promise<AuthenticatedPrincipal> {
  const personId = SYNTHETIC_ROLE_PEOPLE[role].personId;
  const person = await prisma.person.findFirstOrThrow({ where: { organizationId, id: personId } });
  const identity = await prisma.authIdentity.findFirstOrThrow({
    where: { organizationId, personId, active: true },
  });
  const sessionId = uuidv7();
  const expiresAt = new Date(Date.now() + 60 * 60_000);
  await prisma.authSession.create({
    data: {
      id: sessionId,
      organizationId,
      personId,
      identityId: identity.id,
      tokenHash: hash(sessionId),
      expiresAt,
    },
  });
  return {
    organizationId,
    personId,
    sessionId,
    displayName: person.displayName,
    email: person.email,
    roleKeys: [role],
    expiresAt: expiresAt.toISOString(),
  };
}

/** A distinct harmless fixture line prevents original-byte deduplication across independent test cases. */
export async function prepareControlledSource(prisma: PrismaService, text: string) {
  if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true')
    throw new Error('Controlled fixtures require the disposable synthetic database.');
  const audit = new AuditService(() => new Date(), uuidv7);
  const controller = await syntheticPrincipal(prisma, 'DOCUMENT_CONTROLLER_ADMIN');
  const author = await syntheticPrincipal(prisma, 'ENGINEER');
  const reviewer = await syntheticPrincipal(prisma, 'QUALITY_ENGINEER');
  for (const [principal, roleId] of [
    [controller, SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN],
    [author, SYNTHETIC_ROLE_IDS.ENGINEER],
  ] as const) {
    const existing = await prisma.projectMembership.findFirst({
      where: {
        organizationId,
        projectId,
        personId: principal.personId,
        roleId,
      },
    });
    if (!existing)
      await prisma.$transaction(async (tx) => {
        const id = uuidv7();
        const managerId = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId;
        await tx.projectMembership.create({
          data: {
            id,
            organizationId,
            projectId,
            personId: principal.personId,
            roleId,
            assignedByPersonId: managerId,
          },
        });
        await audit.record(tx, {
          organizationId,
          actorPersonId: managerId,
          actorSessionId: null,
          action: 'programs.project_membership.assign',
          objectType: 'ProjectMembership',
          objectId: id,
          summary: 'Assigned the synthetic controlled-source integration fixture.',
          details: { projectId, synthetic: true },
        });
      });
  }
  const sourceId = uuidv7();
  const bytes = new TextEncoder().encode(text + '\nSynthetic fixture ' + sourceId);
  const sha256 = hash(bytes);
  const identity = {
    organizationId,
    projectId,
    actorPersonId: controller.personId,
    actorSessionId: controller.sessionId,
  };
  const intake = new PrismaSourceIntakeStore(prisma, audit);
  await intake.createIntent({
    ...identity,
    id: sourceId,
    governanceClassification: 'SYNTHETIC',
    idempotencyKey: uuidv7(),
    requestFingerprint: hash(sourceId),
    metadata: {
      fileName: 'synthetic.txt',
      mediaType: 'text/plain',
      byteLength: bytes.byteLength,
      clientSha256: null,
      retention: { policy: 'PROJECT_LIFETIME' },
    },
    extension: 'txt',
    sanitizedFileName: 'synthetic.txt',
    bucket: 'synthetic-closeout',
    objectKey: `organizations/${organizationId}/projects/${projectId}/source-intakes/${sourceId}/original`,
    retainedUntil: null,
  });
  const uploadAttemptId = uuidv7();
  const upload = { ...identity, sourceId, uploadAttemptId, idempotencyKey: uuidv7() };
  await intake.beginContent({ ...upload, provisionalFingerprint: hash(uploadAttemptId) });
  await intake.attachMultipart({ ...upload, multipartUploadId: 'synthetic-' + sourceId });
  await intake.prepareContent({
    ...upload,
    finalFingerprint: sha256,
    mediaType: 'text/plain',
    byteLength: bytes.byteLength,
    pageCount: null,
    sha256,
  });
  await intake.recordObjectComplete({
    ...upload,
    objectVersion: 'synthetic-version-1',
    storageEtag: 'synthetic-etag-1',
  });
  const scan = await intake.markScanning(upload);
  await intake.recordScan({
    ...upload,
    scanAttemptId: scan.scanAttemptId,
    scan: { state: 'CLEAN', engine: 'synthetic-only-fixture', signatureVersion: '1' },
  });
  const store = new PrismaSourceCanonicalizationStore(prisma, audit);
  const source = await store.findAcceptedSource({
    organizationId,
    projectId,
    sourceIntakeId: sourceId,
    actorPersonId: controller.personId,
  });
  if (!source) throw new Error('The synthetic accepted source was not readable.');
  const registry = createSourceCanonicalizationParserRegistry();
  const canonical = await registry.canonicalize({
    bytes,
    extension: 'txt',
    mediaType: 'text/plain',
    expectedByteLength: bytes.byteLength,
    expectedSha256: sha256,
    expectedPageCount: null,
  });
  const documentId = uuidv7();
  const revisionId = uuidv7();
  await prisma.$transaction((tx) =>
    new CanonicalDocumentPersistence(audit).resolveRevision(
      tx,
      {
        organizationId,
        actorPersonId: author.personId,
        createdSessionId: author.sessionId,
        source: { sha256 },
        document: {
          kind: 'CREATE',
          documentId,
          documentRevisionId: revisionId,
          documentNumber: 'TAIL02-' + documentId,
          title: 'Synthetic controlled source',
          revisionLabel: 'A',
        },
      },
      { canonicalDocumentRevisionId: null },
    ),
  );
  const begin: BeginCanonicalizationOperation = {
    operationId: uuidv7(),
    organizationId,
    projectId,
    actorPersonId: controller.personId,
    createdSessionId: controller.sessionId,
    idempotencyKey: uuidv7(),
    requestFingerprint: hash(sourceId + revisionId),
    profile: registry.profile,
    parser: registry.parserFor(source),
    startedAt: new Date(),
    source,
  };
  return {
    prisma,
    audit,
    store,
    source,
    canonical,
    begin,
    controller,
    author,
    reviewer,
    documentId,
    revisionId,
    bytes,
  };
}

export async function completeControlledSource(
  fixture: Awaited<ReturnType<typeof prepareControlledSource>>,
  release = true,
) {
  const {
    prisma,
    audit,
    store,
    source,
    canonical,
    begin,
    controller,
    author,
    reviewer,
    documentId,
    revisionId,
  } = fixture;
  const begun = await store.beginOperation(begin);
  begin.startedAt = begun.kind === 'STARTED' ? begun.startedAt : new Date(begun.summary.createdAt);
  const artifactId = uuidv7();
  const completed = await store.persistTerminal({
    ...begin,
    attemptId: uuidv7(),
    completedAt: new Date(),
    document: { kind: 'BIND', documentRevisionId: revisionId },
    outcome: { state: 'SUCCEEDED', canonicalSourceArtifactId: artifactId, canonical },
  });
  if (release) {
    const reviews = new DocumentReviewService(
      new PrismaDocumentReviewStore(prisma, audit),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    const review = await reviews.create(author, {
      documentRevisionId: revisionId,
      mode: 'PARALLEL',
      assignments: [{ personId: reviewer.personId, sequence: 1 }],
    });
    await reviews.decide(reviewer, review.id, {
      expectedReviewVersion: review.version,
      decision: 'APPROVE',
    });
    const currentSource = { ...source, canonicalDocumentRevisionId: revisionId };
    await store.release({
      organizationId,
      projectId,
      actorPersonId: controller.personId,
      createdSessionId: controller.sessionId,
      source: currentSource,
      canonicalSourceArtifactId: artifactId,
      expectedDocumentVersion: 1,
      idempotencyKey: uuidv7(),
      requestFingerprint: hash(artifactId + 'release'),
    });
  }
  return {
    documentId,
    revisionId,
    artifactId,
    originalSourceFileSha256: source.sha256,
    canonicalContentSha256: canonical.canonicalContentSha256,
    canonicalContent: canonical.canonicalText,
    canonical: {
      content: canonical.canonicalBytes,
      contentSha256: canonical.canonicalContentSha256,
    },
    completed,
    fixture,
    author,
  };
}

export async function controlledSourceFixture(prisma: PrismaService, text: string) {
  return completeControlledSource(await prepareControlledSource(prisma, text));
}
