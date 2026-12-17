// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { SYNTHETIC_ROLE_IDS } from '@forgeops/shared';
import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import {
  ExtractionStore,
  type CreateExtractionRunWrite,
} from '../../src/tailoring/extraction.store';
import { controlledSourceFixture } from './controlled-source-fixture';

describe('TAIL-02: extraction commit authority', () => {
  let prisma: PrismaService;
  beforeAll(async () => {
    if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true')
      throw new Error('Explicit disposable synthetic database required.');
    prisma = new PrismaService();
    await prisma.$connect();
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function setup() {
    const source = await controlledSourceFixture(
      prisma,
      'Synthetic extraction shall require current project authority.',
    );
    const write: CreateExtractionRunWrite = {
      organizationId: source.fixture.author.organizationId,
      actorPersonId: source.fixture.author.personId,
      actorSessionId: source.fixture.author.sessionId,
      documentRevisionId: source.revisionId,
      canonicalSourceArtifactId: source.artifactId,
      originalSourceFileSha256: source.originalSourceFileSha256,
      canonicalContentSha256: source.canonicalContentSha256,
      jobFingerprint: source.canonicalContentSha256,
      contractVersion: 'forgeops.oracle-extraction/v1',
      jobType: 'requirement_extraction',
      rulePack: { name: 'synthetic-authority', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: {},
      providerKind: 'FAKE',
    };
    return { source, write, store: new ExtractionStore(prisma, source.fixture.audit) };
  }

  it('creates one audited run under concurrent duplicate requests and rejects unauthorized replay or changed pins', async () => {
    const { source, write, store } = await setup();
    const results = await Promise.all([store.createRun(write), store.createRun(write)]);
    expect(results.map((result) => result.kind).sort()).toEqual(['CREATED', 'EXISTING']);
    expect(results[0]?.run.id).toBe(results[1]?.run.id);
    const runId = results[0]?.run.id;
    if (!runId) throw new Error('Expected one durable extraction run.');
    expect(
      await prisma.activityEvent.count({
        where: {
          organizationId: write.organizationId,
          objectId: runId,
          action: 'tailoring.extraction_runs.requested',
        },
      }),
    ).toBe(1);
    await expect(
      store.createRun({
        ...write,
        actorPersonId: source.fixture.controller.personId,
        actorSessionId: source.fixture.controller.sessionId,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(store.createRun({ ...write, organizationId: uuidv7() })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      store.createRun({ ...write, originalSourceFileSha256: 'f'.repeat(64) }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(store.createRun({ ...write, actorSessionId: null })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  }, 120_000);

  it('rejects revoked sessions for both replay and new raw-SQL admission without another authoritative row', async () => {
    const { write, store } = await setup();
    const created = await store.createRun(write);
    if (!write.actorSessionId) throw new Error('Expected a persisted synthetic session.');
    await prisma.authSession.update({
      where: { id: write.actorSessionId },
      data: { revokedAt: new Date() },
    });
    await expect(store.createRun(write)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const persisted = await prisma.extractionRun.findUniqueOrThrow({
      where: { id: created.run.id },
    });
    await expect(
      prisma.extractionRun.create({
        data: {
          ...persisted,
          analysisOptions: write.analysisOptions,
          id: uuidv7(),
          jobFingerprint: 'd'.repeat(64),
        },
      }),
    ).rejects.toThrow(/current authenticated project authority/iu);
    expect(
      await prisma.extractionRun.count({
        where: {
          organizationId: write.organizationId,
          canonicalSourceArtifactId: write.canonicalSourceArtifactId,
        },
      }),
    ).toBe(1);
  }, 120_000);

  it('rechecks disabled directory roles at the transactional request boundary', async () => {
    const { write, store } = await setup();
    const role = await prisma.role.findUniqueOrThrow({
      where: { id: SYNTHETIC_ROLE_IDS.ENGINEER },
    });
    try {
      await prisma.role.update({ where: { id: role.id }, data: { active: false } });
      await expect(store.createRun(write)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      await prisma.role.update({ where: { id: role.id }, data: { active: role.active } });
    }
    expect(
      await prisma.extractionRun.count({
        where: {
          organizationId: write.organizationId,
          canonicalSourceArtifactId: write.canonicalSourceArtifactId,
        },
      }),
    ).toBe(0);
  }, 120_000);

  it('serializes concurrent session revocation behind the authorized commit then refuses replay', async () => {
    const { source, write, store } = await setup();
    if (!write.actorSessionId) throw new Error('Expected a persisted synthetic session.');
    let entered!: () => void;
    let release!: () => void;
    const auditEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const continueCommit = new Promise<void>((resolve) => {
      release = resolve;
    });
    const heldAudit = {
      record: async (...args: Parameters<AuditService['record']>) => {
        await source.fixture.audit.record(...args);
        entered();
        await continueCommit;
      },
    };
    const creating = new ExtractionStore(prisma, heldAudit as AuditService).createRun(write);
    await Promise.race([
      auditEntered,
      creating.then(() => {
        throw new Error('The controlled audit checkpoint was not held.');
      }),
    ]);
    const sessionId = write.actorSessionId;
    let identifyRevocation!: (pid: number) => void;
    const revocationConnection = new Promise<number>((resolve) => {
      identifyRevocation = resolve;
    });
    const revoking = prisma.$transaction(async (tx) => {
      const connection = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      const pid = connection[0]?.pid;
      if (!pid) throw new Error('Expected the revoking PostgreSQL connection.');
      identifyRevocation(pid);
      await tx.authSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    });
    try {
      const pid = await Promise.race([
        revocationConnection,
        revoking.then(() => {
          throw new Error('Revocation unexpectedly committed before the authorized transaction.');
        }),
      ]);
      let observedDatabaseBlock = false;
      for (let attempt = 0; attempt < 20 && !observedDatabaseBlock; attempt += 1) {
        const blocked = await prisma.$queryRaw<{ blocked: boolean }[]>`
          SELECT cardinality(pg_blocking_pids(${pid}::integer)) > 0 AS blocked
        `;
        observedDatabaseBlock = blocked[0]?.blocked === true;
        if (!observedDatabaseBlock) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(observedDatabaseBlock).toBe(true);
    } finally {
      release();
    }
    await expect(creating).resolves.toMatchObject({ kind: 'CREATED' });
    await revoking;
    await expect(store.createRun(write)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  }, 120_000);
});
