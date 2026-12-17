// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { eligibleClosureActionWorkItems } from './gap-closure-actions';

describe('eligibleClosureActionWorkItems', () => {
  it('keeps work that can still establish or has established closure, excluding cancelled actions', () => {
    const draft = { id: 'draft', state: 'DRAFT' as const };
    const closed = { id: 'closed', state: 'CLOSED' as const };
    const cancelled = { id: 'cancelled', state: 'CANCELLED' as const };

    expect(eligibleClosureActionWorkItems([draft, closed, cancelled])).toEqual([draft, closed]);
  });
});
