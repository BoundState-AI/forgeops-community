// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { SYNTHETIC_ROLE_IDS } from '@forgeops/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { SourceCanonicalizationService } from '../../src/source-canonicalization/source-canonicalization.service';
import { SourceCanonicalizationController } from '../../src/source-canonicalization/source-canonicalization.controller';
import { createSourceCanonicalizationParserRegistry } from '../../src/source-canonicalization/source-canonicalization.registry';
import { PolicyService, DEFAULT_POLICY_ENGINE } from '../../src/policy/policy.service';
import type { SourceObjectStore } from '../../src/source-intake/source-intake.ports';
import { prepareControlledSource, completeControlledSource } from './controlled-source-fixture';

describe('TAIL-02: real PostgreSQL controlled-source lifecycle', () => {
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

  it('retrieves an older controlled source after 100 newer intakes while retaining tenant and project scope', async () => {
    const oldest = await prepareControlledSource(
      prisma,
      'Synthetic oldest source beyond the page limit.',
    );
    const completed = await completeControlledSource(oldest);
    for (let index = 0; index < 100; index += 1) {
      const newer = await prepareControlledSource(
        prisma,
        `Synthetic newer source ${String(index)}.`,
      );
      await newer.store.beginOperation(newer.begin);
    }
    const scope = {
      organizationId: oldest.begin.organizationId,
      projectId: oldest.begin.projectId,
      actorPersonId: oldest.begin.actorPersonId,
    };
    const firstPage = await oldest.store.listTerminal(scope);
    expect(firstPage?.complete).toBe(false);
    expect(firstPage?.items).toHaveLength(100);
    expect(firstPage?.items.some((item) => item.sourceIntakeId === oldest.source.id)).toBe(false);
    const filtered = { ...scope, sourceIntakeIds: [oldest.source.id] };
    const result = await oldest.store.listTerminal(filtered);
    expect(result).toMatchObject({
      complete: true,
      items: [
        {
          sourceIntakeId: oldest.source.id,
          artifact: { id: completed.artifactId, documentRevision: { state: 'RELEASED' } },
        },
      ],
    });
    expect(result?.items).toHaveLength(1);
    expect(await oldest.store.listTerminal({ ...filtered, organizationId: uuidv7() })).toBeNull();
    expect(await oldest.store.listTerminal({ ...filtered, projectId: uuidv7() })).toBeNull();
    expect(await oldest.store.listTerminal({ ...filtered, actorPersonId: uuidv7() })).toBeNull();
    expect(await oldest.store.listTerminal({ ...scope, sourceIntakeIds: [uuidv7()] })).toEqual({
      items: [],
      complete: true,
    });
  }, 120_000);

  it('composes the real controller, service, immutable read port and database store with the exact database start time', async () => {
    const fixture = await prepareControlledSource(
      prisma,
      'Synthetic service composition shall preserve database time.',
    );
    const unavailable = async () => {
      throw new Error('This synthetic read-only fixture must not write objects.');
    };
    const objects: SourceObjectStore = {
      begin: unavailable,
      writePart: unavailable,
      complete: unavailable,
      abort: unavailable,
      delete: unavailable,
      reapStaleMultipart: unavailable,
      head: vi.fn(async () => ({
        exists: true,
        byteLength: fixture.bytes.byteLength,
        etag: fixture.source.storageEtag,
        objectVersion: fixture.source.objectVersion,
      })),
      openRead: vi.fn(async () => ({
        async *[Symbol.asyncIterator]() {
          yield fixture.bytes;
        },
      })),
    };
    const controller = new SourceCanonicalizationController(
      new SourceCanonicalizationService(
        fixture.store,
        objects,
        createSourceCanonicalizationParserRegistry(),
        new PolicyService(DEFAULT_POLICY_ENGINE),
      ),
    );
    const key = uuidv7();
    const request = { sourceIntakeId: fixture.source.id, documentRevisionId: fixture.revisionId };
    const result = await controller.create(
      fixture.controller,
      fixture.begin.projectId,
      key,
      request,
    );
    expect(result).toMatchObject({
      outcome: 'SUCCEEDED',
      attempt: { artifact: { documentRevision: { state: 'DRAFT' } } },
    });
    const replay = await controller.create(
      fixture.controller,
      fixture.begin.projectId,
      key,
      request,
    );
    expect(replay).toMatchObject({ outcome: 'REPLAYED', attempt: { id: result.attempt.id } });
    expect(objects.head).toHaveBeenCalledOnce();
    expect(objects.openRead).toHaveBeenCalledOnce();
    const exact = await prisma.$queryRaw<
      { matches: boolean }[]
    >`SELECT operation.started_at=attempt.started_at AS matches FROM source_canonicalization_operations operation JOIN source_canonicalization_attempts attempt ON attempt.operation_id=operation.source_canonicalization_operation_id WHERE attempt.source_canonicalization_attempt_id=${result.attempt.id}::uuid`;
    expect(exact[0]?.matches).toBe(true);
  }, 120_000);

  it('denies current inactive controller roles at read, mutation and database-authority boundaries', async () => {
    const { store, begin } = await prepareControlledSource(
      prisma,
      'Synthetic role revocation source.',
    );
    const id = SYNTHETIC_ROLE_IDS.DOCUMENT_CONTROLLER_ADMIN;
    const previous = await prisma.role.findUniqueOrThrow({ where: { id } });
    try {
      await prisma.role.update({ where: { id }, data: { active: false } });
      await expect(store.beginOperation(begin)).rejects.toBeDefined();
      expect(
        await store.findAcceptedSource({
          organizationId: begin.organizationId,
          projectId: begin.projectId,
          sourceIntakeId: begin.source.id,
          actorPersonId: begin.actorPersonId,
        }),
      ).toBeNull();
      const authorized = await prisma.$queryRaw<
        { authorized: boolean }[]
      >`SELECT forgeops_tail02_actor_authorized(${begin.organizationId}::uuid,${begin.projectId}::uuid,${begin.actorPersonId}::uuid,${begin.createdSessionId}::uuid) AS authorized`;
      expect(authorized[0]?.authorized).toBe(false);
    } finally {
      await prisma.role.update({ where: { id }, data: { active: previous.active } });
    }
  }, 120_000);

  it('serializes duplicate pending requests, persists provenance, reviews/releases independently and replays without another artifact', async () => {
    const fixture = await prepareControlledSource(
      prisma,
      'Materials shall meet the synthetic threshold.',
    );
    const { store, begin } = fixture;
    const starts = await Promise.all([store.beginOperation(begin), store.beginOperation(begin)]);
    expect(starts.map((row) => row.kind).sort()).toEqual(['REPLAYED', 'STARTED']);
    const pending = starts.find((row) => row.kind === 'REPLAYED');
    expect(pending).toMatchObject({ summary: { state: 'PENDING', artifact: null } });
    const collection = await store.listTerminal({
      organizationId: begin.organizationId,
      projectId: begin.projectId,
      actorPersonId: begin.actorPersonId,
    });
    expect(collection?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: begin.operationId, state: 'PENDING' }),
      ]),
    );
    const completed = await completeControlledSource(fixture);
    const source = { ...begin.source, canonicalDocumentRevisionId: completed.revisionId };
    const replay = await store.beginOperation({
      ...begin,
      operationId: uuidv7(),
      idempotencyKey: uuidv7(),
      source,
    });
    expect(replay).toMatchObject({
      kind: 'REPLAYED',
      summary: { state: 'SUCCEEDED', artifact: { documentRevision: { state: 'RELEASED' } } },
    });
    const rows = await prisma.$queryRaw<
      { count: bigint }[]
    >`SELECT COUNT(*) AS count FROM source_canonicalization_attempts WHERE organization_id=${begin.organizationId}::uuid AND source_intake_id=${source.id}::uuid`;
    expect(rows[0]?.count).toBe(1n);
    const proofs = await prisma.$queryRaw<
      { count: bigint }[]
    >`SELECT COUNT(*) AS count FROM source_canonicalization_operations operation JOIN activity_events event ON event.organization_id=operation.organization_id AND event.object_id=operation.source_canonicalization_operation_id AND event.transaction_id=operation.transaction_id WHERE operation.source_canonicalization_operation_id=${begin.operationId}::uuid`;
    expect(Number(proofs[0]?.count)).toBeGreaterThan(0);
    await expect(
      prisma.$executeRaw`UPDATE source_canonicalization_operations SET parser_version='forged' WHERE source_canonicalization_operation_id=${begin.operationId}::uuid`,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`DELETE FROM source_canonicalization_attempts WHERE operation_id=${begin.operationId}::uuid`,
    ).rejects.toThrow();
  }, 120_000);

  it('rejects stale storage identity, foreign tenant/session authority and conflicting pending keys before producing artifacts', async () => {
    const { store, begin, audit } = await prepareControlledSource(
      prisma,
      'Synthetic isolated failure source.',
    );
    const auditFailure = vi
      .spyOn(audit, 'record')
      .mockRejectedValueOnce(new Error('Synthetic audit failure'));
    await expect(store.beginOperation(begin)).rejects.toThrow('Synthetic audit failure');
    auditFailure.mockRestore();
    const rolledBack = await prisma.$queryRaw<
      { count: bigint }[]
    >`SELECT COUNT(*) AS count FROM source_canonicalization_operations WHERE source_canonicalization_operation_id=${begin.operationId}::uuid`;
    expect(rolledBack[0]?.count).toBe(0n);
    await expect(
      store.beginOperation({ ...begin, source: { ...begin.source, objectVersion: 'forged' } }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      store.beginOperation({ ...begin, organizationId: uuidv7() }),
    ).rejects.toBeDefined();
    await expect(
      store.beginOperation({ ...begin, createdSessionId: uuidv7() }),
    ).rejects.toBeDefined();
    const started = await store.beginOperation(begin);
    if (started.kind !== 'STARTED') throw new Error('Expected a new operation.');
    begin.startedAt = started.startedAt;
    await expect(
      store.beginOperation({ ...begin, operationId: uuidv7(), idempotencyKey: uuidv7() }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      store.beginOperation({ ...begin, requestFingerprint: '0'.repeat(64) }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    const result = await store.persistTerminal({
      ...begin,
      attemptId: uuidv7(),
      completedAt: new Date(),
      document: { kind: 'BIND', documentRevisionId: uuidv7() },
      outcome: { state: 'RETRYABLE', failureCode: 'CANONICALIZATION_UNAVAILABLE' },
    });
    expect(result.summary).toMatchObject({ state: 'RETRYABLE', artifact: null });
    const replay = await store.beginOperation(begin);
    expect(replay).toMatchObject({ kind: 'REPLAYED', summary: { state: 'RETRYABLE' } });
    expect(
      await store.findAcceptedSource({
        organizationId: uuidv7(),
        projectId: begin.projectId,
        sourceIntakeId: begin.source.id,
        actorPersonId: begin.actorPersonId,
      }),
    ).toBeNull();
  }, 120_000);
});
