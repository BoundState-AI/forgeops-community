// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import { correlationStorage } from '../common/correlation/correlation-context';
import { AuditService, type AuditTransaction, type NewActivityEvent } from './audit.service';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const eventId = '0190f000-0000-7000-8000-000000000070';
const assistantRunId = '0190f000-0000-7000-8000-000000000080';
const correlationId = '0190f000-0000-7000-8000-000000000099';
const now = new Date('2026-07-24T12:00:00.000Z');

function newEvent(overrides: Partial<NewActivityEvent> = {}): NewActivityEvent {
  return {
    organizationId,
    actorPersonId: '0190f000-0000-7000-8000-000000000020',
    actorSessionId: null,
    action: 'directory.role_assignment.assign',
    objectType: 'RoleAssignment',
    objectId: '0190f000-0000-7000-8000-000000000050',
    summary: 'Synthetic role assignment recorded.',
    details: { fixture: true },
    ...overrides,
  };
}

function makeService() {
  const create = vi.fn().mockResolvedValue(undefined);
  const transaction: AuditTransaction = {
    activityEvent: {
      create,
    },
  };
  const service = new AuditService(
    () => now,
    () => eventId,
  );

  return { service, transaction, create };
}

describe('M0.3: audit events write through the ambient transaction', () => {
  it('records a validated event with the ambient correlation identifier', async () => {
    const { service, transaction, create } = makeService();

    const recorded = await correlationStorage.run({ correlationId }, () =>
      service.record(transaction, newEvent()),
    );

    expect(recorded.correlationId).toBe(correlationId);
    expect(create).toHaveBeenCalledWith({
      data: {
        ...recorded,
        occurredAt: now,
      },
    });
    expect(create.mock.calls[0]?.[0]?.data?.id).toBe(eventId);
    expect(recorded.assistantRunId).toBeNull();
  });

  it('records an explicit assistant-run link in the same transaction', async () => {
    const { service, transaction, create } = makeService();

    const recorded = await service.record(transaction, newEvent({ assistantRunId }));

    expect(recorded.assistantRunId).toBe(assistantRunId);
    expect(create).toHaveBeenCalledWith({
      data: {
        ...recorded,
        occurredAt: now,
      },
    });
  });

  it('prefers an explicit correlation identifier and generates one as a last resort', async () => {
    const { service, transaction } = makeService();

    const explicit = await service.record(
      transaction,
      newEvent({ correlationId: 'explicit-correlation-1' }),
    );
    const generated = await service.record(transaction, newEvent());

    expect(explicit.correlationId).toBe('explicit-correlation-1');
    expect(generated.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects an event that fails the shared schema before touching storage', async () => {
    const { service, transaction, create } = makeService();

    await expect(service.record(transaction, newEvent({ summary: ' ' }))).rejects.toThrow();
    await expect(
      service.record(transaction, newEvent({ assistantRunId: 'not-a-uuid' })),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
