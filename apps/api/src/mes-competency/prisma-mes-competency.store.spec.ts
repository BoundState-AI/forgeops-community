// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { MES2_SYNTHETIC_VISIBILITY } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { PrismaMesCompetencyStore } from './prisma-mes-competency.store';

const organizationId = '0190f0e5-0000-7000-a000-00000000e101';
const projectId = '0190f0e5-0000-7000-a000-00000000e102';
const personId = '0190f0e5-0000-7000-a000-00000000e103';
const sessionId = '0190f0e5-0000-7000-a000-00000000e104';
const qualificationId = '0190f0e5-0000-7000-a000-00000000e105';
const scopeRevisionId = '0190f0e5-0000-7000-a000-00000000e106';
const suspendEventId = '0190f0e5-0000-7000-a000-00000000e107';
const reinstateEventId = '0190f0e5-0000-7000-a000-00000000e108';

type LifecycleParams = {
  idempotencyKey: string;
  requestFingerprint: string;
};

type TestableStore = {
  withIdempotency: (
    params: LifecycleParams,
    scope: string,
    execute: (tx: unknown) => Promise<string | null>,
  ) => Promise<string>;
};

describe('PrismaMesCompetencyStore lifecycle replay', () => {
  it('returns suspend event A after reinstate event B when idempotency key A is replayed', async () => {
    const qualification: Record<string, unknown> = {
      id: qualificationId,
      organizationId,
      projectId,
      personId,
      scopeRevisionId,
      skillId: null,
      certificationId: null,
      status: 'ACTIVE',
      effectiveAt: new Date('2026-01-01T00:00:00.000Z'),
      expiresAt: null,
      evidenceRequired: false,
      evidenceSatisfied: false,
      visibilityJson: MES2_SYNTHETIC_VISIBILITY,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const events = new Map<string, Record<string, unknown>>();
    const lifecycleFindFirst = vi.fn(
      async (args: { where: { id: string } }) => events.get(args.where.id) ?? null,
    );
    const prisma = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      mes2PersonQualification: {
        findFirst: vi.fn(async (args: { where: { id: string } }) =>
          args.where.id === qualificationId ? qualification : null,
        ),
        update: vi.fn(async (args: { data: { status: string; expiresAt?: Date | null } }) => {
          qualification['status'] = args.data.status;
          if ('expiresAt' in args.data) qualification['expiresAt'] = args.data.expiresAt ?? null;
          return qualification;
        }),
      },
      mes2QualificationLifecycleEvent: {
        create: vi.fn(async (args: { data: Record<string, unknown> }) => {
          const event = {
            ...args.data,
            createdAt: new Date(),
          };
          events.set(String(args.data['id']), event);
          return event;
        }),
        findFirst: lifecycleFindFirst,
      },
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const store = new PrismaMesCompetencyStore(prisma as never, audit as never);
    const idempotencyResults = new Map<string, string>();
    (store as unknown as TestableStore).withIdempotency = async (params, _scope, execute) => {
      const replayed = idempotencyResults.get(params.idempotencyKey);
      if (replayed) return replayed;
      const result = await execute(prisma);
      if (!result) throw new Error('Expected a lifecycle result reference.');
      idempotencyResults.set(params.idempotencyKey, result);
      return result;
    };

    const common = {
      organizationId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      qualificationId,
      requestFingerprint: 'a'.repeat(64),
    };
    const suspended = await store.applyLifecycle({
      ...common,
      eventId: suspendEventId,
      idempotencyKey: 'mes2-lifecycle-suspend-a',
      request: {
        action: 'SUSPEND',
        effectiveAt: '2026-08-30T12:00:00.000Z',
        rationale: 'Synthetic suspend event A.',
      },
    });
    expect(suspended.event.id).toBe(suspendEventId);
    expect(suspended.qualification.status).toBe('SUSPENDED');

    const reinstated = await store.applyLifecycle({
      ...common,
      eventId: reinstateEventId,
      idempotencyKey: 'mes2-lifecycle-reinstate-b',
      requestFingerprint: 'b'.repeat(64),
      request: {
        action: 'REINSTATE',
        effectiveAt: '2026-08-30T12:01:00.000Z',
        rationale: 'Synthetic reinstate event B.',
      },
    });
    expect(reinstated.event.id).toBe(reinstateEventId);
    expect(reinstated.qualification.status).toBe('ACTIVE');

    const replayedSuspend = await store.applyLifecycle({
      ...common,
      eventId: '0190f0e5-0000-7000-a000-00000000e109',
      idempotencyKey: 'mes2-lifecycle-suspend-a',
      request: {
        action: 'SUSPEND',
        effectiveAt: '2026-08-30T12:00:00.000Z',
        rationale: 'Synthetic suspend event A.',
      },
    });
    expect(replayedSuspend.event.id).toBe(suspendEventId);
    expect(replayedSuspend.qualification.id).toBe(qualificationId);
    expect(replayedSuspend.qualification.status).toBe('ACTIVE');
    expect(lifecycleFindFirst).toHaveBeenLastCalledWith({
      where: { organizationId, id: suspendEventId },
    });
  });
});
