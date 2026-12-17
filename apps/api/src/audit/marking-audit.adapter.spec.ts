// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { createSyntheticMarking } from '@forgeops/policy';

import { AuditService, type AuditTransaction } from './audit.service';
import { MarkingAuditAdapter } from './marking-audit.adapter';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const objectId = '0190f000-0000-7000-8000-000000000050';
const eventId = '0190f000-0000-7000-8000-000000000070';
const now = new Date('2026-08-16T12:00:00.000Z');
const highlyRestricted = createSyntheticMarking('SYNTHETIC_HIGHLY_RESTRICTED');
const uncontrolled = createSyntheticMarking('SYNTHETIC_UNCONTROLLED');

function makeAdapter() {
  const create = vi.fn().mockResolvedValue(undefined);
  const transaction: AuditTransaction = {
    activityEvent: { create },
  };
  const adapter = new MarkingAuditAdapter(
    new AuditService(
      () => now,
      () => eventId,
    ),
  );

  return { adapter, transaction, create };
}

describe('M4.3: marking audit outcomes retain a fail-closed join', () => {
  it('records a successful propagation with the inherited marking', async () => {
    const { adapter, transaction, create } = makeAdapter();

    const recorded = await adapter.record(transaction, {
      organizationId,
      actorPersonId: '0190f000-0000-7000-8000-000000000020',
      actorSessionId: null,
      objectType: 'AiPrompt',
      objectId,
      operation: 'propagate',
      evaluation: {
        outcome: 'OK',
        reason: 'marking-ok',
        marking: highlyRestricted,
      },
      derivativeKind: 'ai_prompt',
      sourceMarkings: [highlyRestricted],
    });

    expect(recorded.action).toBe('marking.propagate');
    expect(recorded.details).toMatchObject({
      outcome: 'OK',
      retainedMarking: highlyRestricted,
      derivativeKind: 'ai_prompt',
    });
    expect(create).toHaveBeenCalledOnce();
  });

  it('does not retain a parseable source when derivation fails closed', async () => {
    const { adapter, transaction } = makeAdapter();

    const recorded = await adapter.record(transaction, {
      organizationId,
      actorPersonId: null,
      actorSessionId: null,
      objectType: 'Export',
      objectId,
      operation: 'propagate',
      evaluation: {
        outcome: 'UNKNOWN',
        reason: 'marking-unknown',
        marking: null,
      },
      derivativeKind: 'export',
      sourceMarkings: [uncontrolled, 'UNKNOWN_SOURCE'],
    });

    expect(recorded.details).toMatchObject({
      outcome: 'UNKNOWN',
      reason: 'marking-unknown',
      retainedMarking: null,
    });
  });

  it('records a denied downgrade without claiming an OK outcome', async () => {
    const { adapter, transaction } = makeAdapter();

    const recorded = await adapter.record(transaction, {
      organizationId,
      actorPersonId: '0190f000-0000-7000-8000-000000000020',
      actorSessionId: null,
      objectType: 'EvidenceBundle',
      objectId,
      operation: 'downgrade',
      evaluation: {
        outcome: 'DENIED',
        reason: 'marking-downgrade-authority-missing',
        marking: null,
      },
      requestedMarking: createSyntheticMarking('SYNTHETIC_UNCONTROLLED'),
      sourceMarkings: [highlyRestricted],
    });

    expect(recorded.action).toBe('marking.downgrade');
    expect(recorded.details).toMatchObject({
      outcome: 'DENIED',
      retainedMarking: highlyRestricted,
    });
  });

  it('keeps the pre-downgrade marking on an audit event after an authorized downgrade', async () => {
    const { adapter, transaction } = makeAdapter();
    const recorded = await adapter.record(transaction, {
      organizationId,
      actorPersonId: '0190f000-0000-7000-8000-000000000020',
      actorSessionId: null,
      objectType: 'EvidenceBundle',
      objectId,
      operation: 'downgrade',
      evaluation: {
        outcome: 'OK',
        reason: 'marking-ok',
        marking: uncontrolled,
      },
      requestedMarking: uncontrolled,
      sourceMarkings: [highlyRestricted],
    });

    expect(recorded.details).toMatchObject({
      outcome: 'OK',
      retainedMarking: highlyRestricted,
      requestedMarking: uncontrolled,
      sourceCount: 1,
    });
  });
});
