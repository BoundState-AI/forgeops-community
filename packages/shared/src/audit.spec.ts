// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { ActivityEventSchema, CorrelationIdSchema } from './audit';

const validEvent = {
  id: '0190f000-0000-7000-8000-000000000070',
  organizationId: '0190f000-0000-7000-8000-000000000001',
  occurredAt: '2026-07-24T12:00:00.000Z',
  actorPersonId: '0190f000-0000-7000-8000-000000000020',
  actorSessionId: null,
  action: 'directory.role_assignment.assign',
  objectType: 'RoleAssignment',
  objectId: '0190f000-0000-7000-8000-000000000050',
  correlationId: '0190f000-0000-7000-8000-000000000099',
  summary: 'Synthetic role assignment recorded.',
  details: { fixture: true },
};
const assistantRunId = '0190f000-0000-7000-8000-000000000080';

describe('shared audit contract', () => {
  it('accepts a complete activity event', () => {
    const parsed = ActivityEventSchema.parse(validEvent);

    expect(parsed.action).toBe('directory.role_assignment.assign');
    expect(parsed.assistantRunId).toBeNull();
  });

  it('carries an optional assistant run link without making it a generic detail', () => {
    expect(ActivityEventSchema.parse({ ...validEvent, assistantRunId }).assistantRunId).toBe(
      assistantRunId,
    );
    expect(
      ActivityEventSchema.safeParse({ ...validEvent, assistantRunId: 'not-a-uuid' }).success,
    ).toBe(false);
  });

  it('rejects an event without a correlation identifier', () => {
    expect(ActivityEventSchema.safeParse({ ...validEvent, correlationId: '' }).success).toBe(false);
  });

  it('rejects an event with a blank action or summary', () => {
    expect(ActivityEventSchema.safeParse({ ...validEvent, action: ' ' }).success).toBe(false);
    expect(ActivityEventSchema.safeParse({ ...validEvent, summary: ' ' }).success).toBe(false);
  });

  it('accepts hyphenated and underscored correlation identifiers within bounds', () => {
    expect(CorrelationIdSchema.safeParse('req_A1-b2C3d4').success).toBe(true);
    expect(CorrelationIdSchema.safeParse('short').success).toBe(false);
    expect(CorrelationIdSchema.safeParse('has space in it').success).toBe(false);
    expect(CorrelationIdSchema.safeParse('x'.repeat(65)).success).toBe(false);
  });
});
