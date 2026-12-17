// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { resolveTravelerGenealogyIdentity } from './traveler-genealogy-identity';

const scope = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  projectId: '0190f000-0000-7000-8000-000000000002',
  travelerInstanceId: '0190f000-0000-7000-8000-000000000003',
  serializedUnitIdentityId: '0190f000-0000-7000-8000-000000000004',
};
const ledger = {
  ...scope,
  id: '0190f000-0000-7000-8000-000000000005',
  identityKind: 'SERIALIZED_UNIT' as const,
};
const otherId = '0190f000-0000-7000-8000-000000000099';

describe('MES3 serial to MES5 genealogy binding', () => {
  it('returns the distinct MES5 ledger primary key, never the MES3 serial key', () => {
    const id = resolveTravelerGenealogyIdentity({ ...scope, identities: [ledger] });
    expect(id).toBe(ledger.id);
    expect(id).not.toBe(scope.serializedUnitIdentityId);
  });

  it.each(Object.keys(scope) as Array<keyof typeof scope>)('refuses a mismatched %s', (field) => {
    expect(() =>
      resolveTravelerGenealogyIdentity({
        ...scope,
        identities: [{ ...ledger, [field]: otherId }],
      }),
    ).toThrow('exactly one scoped MES5');
  });

  it('ignores unrelated identities without leaking their identifiers', () => {
    expect(
      resolveTravelerGenealogyIdentity({
        ...scope,
        identities: [{ ...ledger, organizationId: otherId }, ledger],
      }),
    ).toBe(ledger.id);
  });

  it('refuses missing, lot-controlled, unbound, duplicate and ambiguous bindings', () => {
    const cases = [
      [],
      [{ ...ledger, identityKind: 'LOT_CONTROLLED' as const }],
      [{ ...ledger, serializedUnitIdentityId: null }],
      [{ ...ledger, travelerInstanceId: null }],
      [ledger, ledger],
      [ledger, { ...ledger, id: otherId }],
    ];
    for (const identities of cases) {
      expect(() => resolveTravelerGenealogyIdentity({ ...scope, identities })).toThrow(
        'exactly one scoped MES5',
      );
    }
  });
});
