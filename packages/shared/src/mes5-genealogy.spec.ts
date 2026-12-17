// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** MES5 conservation and immutable-identity contract properties. */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  MES5_CONTRACT_VERSION,
  Mes5GenealogyEventSchema,
  Mes5GenealogyCommandSchema,
  Mes5IdentityCreateRequestSchema,
  Mes5IdentitySchema,
  Mes5PersistedGenealogyEdgeSchema,
  Mes5QuantitySchema,
  assertMes5QuantityConservation,
  evaluateMes5Genealogy,
  mes5IdentityStatus,
  mes5QuantityNumber,
  mes5QuantityText,
  type Mes5GenealogyEvent,
  type Mes5LedgerIdentity,
  type Mes5QuantityLedger,
} from './mes5-genealogy';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROJECT = '0190f000-0000-7000-8000-000000000002';
const LOT = '0190f000-0000-7000-8000-000000000003';
const OUTPUT = '0190f000-0000-7000-8000-000000000004';
const PERSON = '0190f000-0000-7000-8000-000000000005';
const SESSION = '0190f000-0000-7000-8000-000000000006';
const LOT_TWO = '0190f000-0000-7000-8000-000000000007';

function lotIdentity(id: string, issuedQuantity: number): Mes5LedgerIdentity {
  return {
    id,
    organizationId: ORG,
    projectId: PROJECT,
    identityKind: 'LOT_CONTROLLED',
    quantityUnit: 'GRAM',
    issuedQuantity,
    remainingQuantity: issuedQuantity,
    consumedQuantity: 0,
    transferredQuantity: 0,
    scrappedQuantity: 0,
    quarantinedQuantity: 0,
    serializedUnitIdentityId: null,
    feedstockLotId: id,
    markingKnown: true,
  };
}

function event(overrides: Partial<Mes5GenealogyEvent>): Mes5GenealogyEvent {
  return Mes5GenealogyEventSchema.parse({
    kind: 'MES5_GENEALOGY_EVENT',
    id: SESSION,
    organizationId: ORG,
    projectId: PROJECT,
    edgeType: 'CONSUME',
    ancestorIdentityId: LOT,
    descendantIdentityId: OUTPUT,
    operationInstanceId: null,
    quantity: 1,
    quantityUnit: 'GRAM',
    erpInventoryDecrement: false,
    actorPersonId: PERSON,
    actorSessionId: SESSION,
    commitTime: '2026-08-28T12:00:00.000Z',
    sourceDigestSha256: 'a'.repeat(64),
    ...overrides,
  });
}

describe('MES5 genealogy conservation properties', () => {
  it('normalizes bounded quantities and rejects invalid database precision', () => {
    expect(Mes5QuantitySchema.parse('1.250000')).toBe('1.250000');
    expect(Mes5QuantitySchema.safeParse('0').success).toBe(false);
    expect(mes5QuantityNumber('1.250000')).toBe(1.25);
    expect(() => mes5QuantityNumber(0 as never)).toThrow(/finite and positive/);
    expect(mes5QuantityText(0)).toBe('0');
    expect(mes5QuantityText(1.25)).toBe('1.25');
    for (const invalid of [Number.NaN, -1, 100_000_000_000_000, 1.0000001]) {
      expect(() => mes5QuantityText(invalid)).toThrow(/NUMERIC/);
    }

    expect(
      Mes5IdentityCreateRequestSchema.parse({
        identityKind: 'LOT_CONTROLLED',
        displayId: 'LOT-SYN-OUTPUT',
        quantityUnit: 'GRAM',
        issuedQuantity: '0',
        markingKnown: true,
      }).issuedQuantity,
    ).toBe(0);
  });

  it('enforces serialized, lot, output, and persisted-edge schemas fail closed', () => {
    const identityBase = {
      kind: 'MES5_IDENTITY' as const,
      contractVersion: MES5_CONTRACT_VERSION,
      id: LOT,
      organizationId: ORG,
      projectId: PROJECT,
      displayId: 'LOT-SYN-SCHEMA',
      identityKind: 'LOT_CONTROLLED' as const,
      quantityUnit: 'GRAM',
      issuedQuantity: 1,
      remainingQuantity: 1,
      consumedQuantity: 0,
      transferredQuantity: 0,
      scrappedQuantity: 0,
      quarantinedQuantity: 0,
      status: 'AVAILABLE' as const,
      serializedUnitIdentityId: null,
      travelerInstanceId: null,
      feedstockLotId: LOT,
      marking: { taxonomyVersion: 'synthetic/1' },
      markingKnown: true,
      derivedFromGenealogy: false,
      visibility: { productionReleaseState: 'NOT_AUTHORIZED' },
    };
    expect(Mes5IdentitySchema.safeParse(identityBase).success).toBe(true);
    expect(
      Mes5IdentitySchema.safeParse({
        ...identityBase,
        identityKind: 'SERIALIZED_UNIT',
        issuedQuantity: 2,
        remainingQuantity: 3,
        serializedUnitIdentityId: null,
        feedstockLotId: null,
      }).success,
    ).toBe(false);
    expect(Mes5IdentitySchema.safeParse({ ...identityBase, feedstockLotId: null }).success).toBe(
      false,
    );
    expect(
      Mes5IdentitySchema.safeParse({
        ...identityBase,
        feedstockLotId: null,
        derivedFromGenealogy: true,
      }).success,
    ).toBe(true);

    const validSerialRequest = {
      identityKind: 'SERIALIZED_UNIT' as const,
      displayId: 'UNIT-SYN-SCHEMA',
      quantityUnit: 'EACH',
      issuedQuantity: 1,
      serializedUnitIdentityId: LOT,
      travelerInstanceId: OUTPUT,
      markingKnown: true,
    };
    expect(Mes5IdentityCreateRequestSchema.safeParse(validSerialRequest).success).toBe(true);
    expect(
      Mes5IdentityCreateRequestSchema.safeParse({
        ...validSerialRequest,
        serializedUnitIdentityId: undefined,
        travelerInstanceId: undefined,
      }).success,
    ).toBe(false);
    expect(
      Mes5IdentityCreateRequestSchema.safeParse({ ...validSerialRequest, issuedQuantity: 2 })
        .success,
    ).toBe(false);
    expect(
      Mes5IdentityCreateRequestSchema.safeParse({
        identityKind: 'LOT_CONTROLLED',
        displayId: 'LOT-SYN-MISSING-SOURCE',
        quantityUnit: 'GRAM',
        issuedQuantity: 1,
      }).success,
    ).toBe(false);
    expect(
      Mes5IdentityCreateRequestSchema.safeParse({
        identityKind: 'LOT_CONTROLLED',
        displayId: 'LOT-SYN-UNKNOWN-MARKING',
        quantityUnit: 'GRAM',
        issuedQuantity: 0,
        markingKnown: false,
      }).success,
    ).toBe(false);

    expect(Mes5PersistedGenealogyEdgeSchema.safeParse(event({})).success).toBe(true);
    expect(
      Mes5PersistedGenealogyEdgeSchema.safeParse({
        ...event({}),
        edgeType: 'ISSUE',
      }).success,
    ).toBe(false);
  });

  it('validates command cardinality, ancestors, and quantity alignment before persistence', () => {
    const command = {
      edgeType: 'CONSUME' as const,
      ancestorIdentityId: LOT,
      descendantIdentityId: OUTPUT,
      quantity: '1.000000',
      quantityUnit: 'GRAM',
    };
    expect(Mes5GenealogyCommandSchema.safeParse(command).success).toBe(true);
    expect(
      Mes5GenealogyCommandSchema.safeParse({ ...command, ancestorIdentityId: undefined }).success,
    ).toBe(false);
    expect(Mes5GenealogyCommandSchema.safeParse({ ...command, edgeType: 'ISSUE' }).success).toBe(
      false,
    );
    expect(Mes5GenealogyCommandSchema.safeParse({ ...command, edgeType: 'MERGE' }).success).toBe(
      false,
    );
    expect(
      Mes5GenealogyCommandSchema.safeParse({
        ...command,
        ancestorIdentityId: undefined,
        ancestorIdentityIds: [LOT, LOT_TWO],
      }).success,
    ).toBe(false);
    expect(
      Mes5GenealogyCommandSchema.safeParse({
        ...command,
        edgeType: 'MERGE',
        ancestorIdentityId: undefined,
        ancestorIdentityIds: [LOT, LOT_TWO],
        ancestorQuantities: [1, 2, 3],
      }).success,
    ).toBe(false);
    expect(
      Mes5GenealogyCommandSchema.safeParse({
        ...command,
        edgeType: 'MERGE',
        ancestorIdentityId: undefined,
        ancestorIdentityIds: [LOT, LOT],
      }).success,
    ).toBe(false);
  });

  it('preserves conservation for every valid lot consumption', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), (issuedQuantity) => {
        const ledger: Mes5QuantityLedger = {
          [LOT]: lotIdentity(LOT, issuedQuantity),
          [OUTPUT]: lotIdentity(OUTPUT, 1),
        };
        const result = evaluateMes5Genealogy(ledger, event({ quantity: issuedQuantity }));
        expect(result.ok).toBe(true);
        if (result.ok) expect(assertMes5QuantityConservation(result.value).ok).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('refuses every over-consumption without changing the ledger', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), (issuedQuantity) => {
        const ledger: Mes5QuantityLedger = {
          [LOT]: lotIdentity(LOT, issuedQuantity),
          [OUTPUT]: lotIdentity(OUTPUT, 1),
        };
        const result = evaluateMes5Genealogy(ledger, event({ quantity: issuedQuantity + 1 }));
        expect(result).toMatchObject({ ok: false, code: 'QUANTITY_CONSERVATION' });
        expect(ledger[LOT]?.remainingQuantity).toBe(issuedQuantity);
      }),
      { numRuns: 100 },
    );
  });

  it('refuses a serialized identity twice even when the second request races', () => {
    const serial = {
      ...lotIdentity(LOT, 1),
      identityKind: 'SERIALIZED_UNIT' as const,
      serializedUnitIdentityId: LOT,
      feedstockLotId: null,
    };
    const output = lotIdentity(OUTPUT, 1);
    const ledger: Mes5QuantityLedger = { [LOT]: serial, [OUTPUT]: output };
    const first = evaluateMes5Genealogy(ledger, event({ quantity: 1 }));
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = evaluateMes5Genealogy(first.value, event({ id: PERSON, quantity: 1 }));
    expect(second).toMatchObject({ ok: false, code: 'DOUBLE_CONSUME' });
  });

  it('refuses scrapped, quarantined, and unissued identities', () => {
    for (const field of ['scrappedQuantity', 'quarantinedQuantity'] as const) {
      const identity = { ...lotIdentity(LOT, 1), [field]: 1, remainingQuantity: 0 };
      const result = evaluateMes5Genealogy(
        { [LOT]: identity, [OUTPUT]: lotIdentity(OUTPUT, 1) },
        event({ quantity: 1 }),
      );
      expect(result.ok).toBe(false);
    }
    const unissued = { ...lotIdentity(LOT, 0), remainingQuantity: 0 };
    const result = evaluateMes5Genealogy(
      { [LOT]: unissued, [OUTPUT]: lotIdentity(OUTPUT, 1) },
      event({ quantity: 1 }),
    );
    expect(result).toMatchObject({ ok: false, code: 'UNISSUED_IDENTITY' });
  });

  it('conserves every multi-source merge and assemble', () => {
    const mergeOutput = lotIdentity(OUTPUT, 0);
    const mergeEvent = event({
      edgeType: 'MERGE',
      ancestorIdentityId: LOT,
      ancestorIdentityIds: [LOT, LOT_TWO],
      ancestorQuantities: [3, 7],
      descendantIdentityId: OUTPUT,
      quantity: 3,
    });
    const merged = evaluateMes5Genealogy(
      { [LOT]: lotIdentity(LOT, 10), [LOT_TWO]: lotIdentity(LOT_TWO, 20), [OUTPUT]: mergeOutput },
      mergeEvent,
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.value[LOT]?.remainingQuantity).toBe(7);
    expect(merged.value[LOT_TWO]?.remainingQuantity).toBe(13);
    expect(merged.value[OUTPUT]?.issuedQuantity).toBe(10);
    expect(assertMes5QuantityConservation(merged.value).ok).toBe(true);

    const serialOutput = {
      ...lotIdentity(OUTPUT, 1),
      identityKind: 'SERIALIZED_UNIT' as const,
      serializedUnitIdentityId: OUTPUT,
      feedstockLotId: null,
    };
    const assembled = evaluateMes5Genealogy(
      { [LOT]: lotIdentity(LOT, 4), [LOT_TWO]: lotIdentity(LOT_TWO, 6), [OUTPUT]: serialOutput },
      event({
        edgeType: 'ASSEMBLE',
        ancestorIdentityId: LOT,
        ancestorIdentityIds: [LOT, LOT_TWO],
        ancestorQuantities: [4, 6],
        descendantIdentityId: OUTPUT,
        quantity: 4,
      }),
    );
    expect(assembled.ok).toBe(true);
    if (assembled.ok) expect(assertMes5QuantityConservation(assembled.value).ok).toBe(true);
  });

  it('refuses duplicate multi-source ancestors before mutation', () => {
    const result = Mes5GenealogyEventSchema.safeParse({
      ...event({
        edgeType: 'MERGE',
        ancestorIdentityId: LOT,
        ancestorIdentityIds: [LOT, LOT_TWO],
        descendantIdentityId: OUTPUT,
        quantity: 1,
      }),
      ancestorIdentityIds: [LOT, LOT],
    });
    expect(result.success).toBe(false);
  });

  it('issues, splits, transforms, scraps, and quarantines without losing quantity', () => {
    const issued = evaluateMes5Genealogy(
      { [OUTPUT]: lotIdentity(OUTPUT, 0) },
      event({
        edgeType: 'ISSUE',
        ancestorIdentityId: null,
        descendantIdentityId: OUTPUT,
        quantity: '2.5',
      }),
    );
    expect(issued.ok).toBe(true);
    if (issued.ok) {
      expect(issued.value[OUTPUT]?.issuedQuantity).toBe(2.5);
      expect(
        evaluateMes5Genealogy(
          issued.value,
          event({
            id: PERSON,
            edgeType: 'ISSUE',
            ancestorIdentityId: null,
            descendantIdentityId: OUTPUT,
          }),
        ),
      ).toMatchObject({ ok: false, code: 'IDENTITY_REUSE' });
    }

    const split = evaluateMes5Genealogy(
      { [LOT]: lotIdentity(LOT, 10), [OUTPUT]: lotIdentity(OUTPUT, 0) },
      event({ edgeType: 'SPLIT', quantity: 4 }),
    );
    expect(split.ok).toBe(true);
    if (split.ok) {
      expect(split.value[LOT]).toMatchObject({ remainingQuantity: 6, transferredQuantity: 4 });
      expect(split.value[OUTPUT]).toMatchObject({ issuedQuantity: 4, remainingQuantity: 4 });
    }

    const transformed = evaluateMes5Genealogy(
      { [LOT]: lotIdentity(LOT, 3), [OUTPUT]: lotIdentity(OUTPUT, 0) },
      event({ edgeType: 'TRANSFORM', quantity: 3 }),
    );
    expect(transformed.ok).toBe(true);

    for (const edgeType of ['SCRAP', 'QUARANTINE'] as const) {
      const result = evaluateMes5Genealogy(
        { [LOT]: lotIdentity(LOT, 5) },
        event({ edgeType, descendantIdentityId: null, quantity: 5 }),
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(assertMes5QuantityConservation(result.value).ok).toBe(true);
    }
  });

  it('returns typed failures for malformed, unknown, incompatible, reused, and unsafe identities', () => {
    expect(evaluateMes5Genealogy({}, event({}))).toMatchObject({
      ok: false,
      code: 'UNKNOWN_IDENTITY',
    });
    expect(
      evaluateMes5Genealogy({ [LOT]: lotIdentity(LOT, 2), [OUTPUT]: lotIdentity(OUTPUT, 1) }, {
        ...event({}),
        quantity: 0,
      } as Mes5GenealogyEvent),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_IDENTITY' });
    expect(
      evaluateMes5Genealogy({ [LOT]: lotIdentity(LOT, 2) }, event({ descendantIdentityId: LOT })),
    ).toMatchObject({ ok: false, code: 'QUANTITY_CONSERVATION' });
    expect(
      evaluateMes5Genealogy(
        { [LOT]: lotIdentity(LOT, 2), [OUTPUT]: lotIdentity(OUTPUT, 1) },
        event({ quantityUnit: 'KILOGRAM' }),
      ),
    ).toMatchObject({ ok: false, code: 'INCOMPATIBLE_UNITS' });
    expect(
      evaluateMes5Genealogy(
        {
          [LOT]: { ...lotIdentity(LOT, 2), markingKnown: false },
          [OUTPUT]: lotIdentity(OUTPUT, 1),
        },
        event({}),
      ),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_MARKING' });
    expect(
      evaluateMes5Genealogy(
        { [LOT]: lotIdentity(LOT, 2), [OUTPUT]: lotIdentity(OUTPUT, 0) },
        event({ edgeType: 'CONSUME' }),
      ),
    ).toMatchObject({ ok: false, code: 'UNISSUED_IDENTITY' });
    expect(
      evaluateMes5Genealogy(
        {
          [LOT]: lotIdentity(LOT, 2),
          [OUTPUT]: { ...lotIdentity(OUTPUT, 1), markingKnown: false },
        },
        event({}),
      ),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_MARKING' });
    expect(
      evaluateMes5Genealogy(
        { [LOT]: lotIdentity(LOT, 2), [OUTPUT]: lotIdentity(OUTPUT, 1) },
        event({ edgeType: 'SPLIT' }),
      ),
    ).toMatchObject({ ok: false, code: 'INVALID_SPLIT' });
    expect(
      evaluateMes5Genealogy(
        { [LOT]: lotIdentity(LOT, 2), [OUTPUT]: lotIdentity(OUTPUT, 1) },
        event({ edgeType: 'TRANSFORM' }),
      ),
    ).toMatchObject({ ok: false, code: 'IDENTITY_REUSE' });
  });

  it('classifies every immutable identity state and detects corrupt ledgers', () => {
    expect(mes5IdentityStatus(lotIdentity(LOT, 0))).toBe('UNISSUED');
    expect(
      mes5IdentityStatus({ ...lotIdentity(LOT, 1), remainingQuantity: 0, scrappedQuantity: 1 }),
    ).toBe('SCRAPPED');
    expect(
      mes5IdentityStatus({
        ...lotIdentity(LOT, 1),
        remainingQuantity: 0,
        quarantinedQuantity: 1,
      }),
    ).toBe('QUARANTINED');
    expect(mes5IdentityStatus({ ...lotIdentity(LOT, 1), remainingQuantity: 0 })).toBe('CONSUMED');
    expect(mes5IdentityStatus({ ...lotIdentity(LOT, 2), remainingQuantity: 1 })).toBe(
      'PARTIALLY_CONSUMED',
    );
    expect(mes5IdentityStatus(lotIdentity(LOT, 1))).toBe('AVAILABLE');

    expect(
      assertMes5QuantityConservation({
        [LOT]: { ...lotIdentity(LOT, 1), remainingQuantity: -1 },
      }),
    ).toMatchObject({ ok: false, code: 'NEGATIVE_REMAINDER' });
    expect(
      assertMes5QuantityConservation({
        [LOT]: { ...lotIdentity(LOT, 2), remainingQuantity: 1 },
      }),
    ).toMatchObject({ ok: false, code: 'QUANTITY_CONSERVATION' });
    expect(
      assertMes5QuantityConservation({
        [LOT]: {
          ...lotIdentity(LOT, 1),
          identityKind: 'SERIALIZED_UNIT',
          serializedUnitIdentityId: LOT,
          feedstockLotId: null,
          remainingQuantity: 0.5,
          consumedQuantity: 0.5,
        },
      }),
    ).toMatchObject({ ok: false, code: 'CARDINALITY_VIOLATION' });
  });
});
