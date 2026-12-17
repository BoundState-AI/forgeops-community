// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps cockpit nav MES1 coverage
 * Purpose: Pins Suppliers and Receiving entries in the MANUFACTURING group.
 */

import { describe, expect, it } from 'vitest';

import { NAV_GROUPS } from './nav-model';

describe('MES1 cockpit navigation', () => {
  it('exposes Suppliers and Receiving under MANUFACTURING', () => {
    const manufacturing = NAV_GROUPS.find((group) => group.id === 'manufacturing');
    expect(manufacturing).toBeDefined();
    const ids = manufacturing?.items.map((item) => item.id) ?? [];
    expect(ids).toContain('suppliers');
    expect(ids).toContain('receiving');
    expect(manufacturing?.items.find((item) => item.id === 'suppliers')?.href).toBe('/suppliers');
    expect(manufacturing?.items.find((item) => item.id === 'receiving')?.href).toBe('/receiving');
  });
});
