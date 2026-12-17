// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type CharacterizationResult,
  type FeedstockContainer,
  type FeedstockLot,
  type FeedstockProduct,
  type CharacterizationMethod,
  type ContainerCustodyEvent,
  type ExposureEvent,
  type PowderSample,
  type FeedstockG1SnapshotContext,
  type GateEvaluationResult,
} from '@forgeops/shared';

import {
  collectAncestorLotIds,
  compareCharacterizationMethods,
  genealogyCreatesCycle,
  isSelfGenealogyEdge,
  mergeG1Evaluation,
  parseChemistryCsv,
  parsePsdCsv,
  buildG1SnapshotFromRecords,
} from './process-assurance-feedstock';

describe('CS2: genealogy self-edge and cycle attempts fail', () => {
  it('rejects a self-edge', () => {
    expect(isSelfGenealogyEdge({ ancestorLotId: 'a', descendantLotId: 'a' })).toBe(true);
  });

  it('detects a cycle when a back-edge is added', () => {
    expect(
      genealogyCreatesCycle(
        [
          { ancestorLotId: 'a', descendantLotId: 'b' },
          { ancestorLotId: 'b', descendantLotId: 'c' },
        ],
        [{ ancestorLotId: 'c', descendantLotId: 'a' }],
      ),
    ).toBe(true);
  });

  it('property: random DAGs stay acyclic until a back-edge is added', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), (count) => {
        const nodes = Array.from({ length: count }, (_, index) => `n${String(index)}`);
        const edges = nodes.slice(1).map((node, index) => ({
          ancestorLotId: nodes[index] ?? 'n0',
          descendantLotId: node,
        }));
        expect(genealogyCreatesCycle(edges, [])).toBe(false);
        expect(
          genealogyCreatesCycle(edges, [
            { ancestorLotId: nodes[nodes.length - 1] ?? 'n1', descendantLotId: nodes[0] ?? 'n0' },
          ]),
        ).toBe(true);
      }),
    );
  });
});

describe('CS2: D50-only data cannot pass', () => {
  it('refuses a D50-only CSV', () => {
    const parsed = parsePsdCsv('# d50=33.1\n33.1');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.code).toBe('PSD_INCOMPLETE');
    }
  });

  it('refuses raw bins plus summary percentiles when no repeat row is present', () => {
    const parsed = parsePsdCsv(`
# basis=volume
# method_key=SYN-PSD-LASER
# d10=10
# d50=20
# d90=30
# lower_tail=0.01
# upper_tail=0.02
# units=um
bin_low,bin_high,fraction
1,10,0.4
10,40,0.6
`);

    expect(parsed).toMatchObject({ ok: false, code: 'PSD_INCOMPLETE' });
  });

  it('accepts a complete raw PSD CSV', () => {
    const parsed = parsePsdCsv(`
# basis=VOLUME
# method_key=ISO-13320
# d10=12
# d50=33
# d90=68
# lower_tail=0.02
# upper_tail=0.03
# units=um
bin_low,bin_high,fraction
1,10,0.1
10,40,0.6
40,90,0.3
repeat_index,d10,d50,d90
1,12,33,68
`);
    expect(parsed.ok).toBe(true);
  });
});

describe('CS2: incompatible characterization methods yield NON_COMPARABLE', () => {
  it('compares ISO 13320 against ASTM B214 as NON_COMPARABLE', () => {
    const left = result({ methodFamily: 'PSD_LASER_DIFFRACTION', basis: 'VOLUME' });
    const right = result({
      id: '0190f000-0000-7000-8000-000000000f02',
      methodFamily: 'PSD_SIEVE',
      basis: 'VOLUME',
    });
    expect(compareCharacterizationMethods(left, right).comparability).toBe('NON_COMPARABLE');
  });

  it('distinguishes domain, basis, units, and fully comparable results', () => {
    const baseline = result();
    expect(
      compareCharacterizationMethods(baseline, result({ domain: 'CHEMISTRY' })).message,
    ).toMatch(/different domains/i);
    expect(compareCharacterizationMethods(baseline, result({ basis: 'MASS' })).message).toMatch(
      /basis or units/i,
    );
    expect(compareCharacterizationMethods(baseline, result({ units: 'nm' })).comparability).toBe(
      'NON_COMPARABLE',
    );
    expect(compareCharacterizationMethods(baseline, result()).comparability).toBe('COMPARABLE');
  });
});

describe('CS2: genealogy traversal is deterministic', () => {
  it('collects sorted transitive ancestors without looping', () => {
    expect(
      collectAncestorLotIds(
        [
          { ancestorLotId: 'b', descendantLotId: 'c' },
          { ancestorLotId: 'a', descendantLotId: 'b' },
          { ancestorLotId: 'a', descendantLotId: 'c' },
        ],
        'c',
      ),
    ).toEqual(['a', 'b']);
    expect(collectAncestorLotIds([], 'leaf')).toEqual([]);
  });

  it('detects self edges in existing and incoming edge sets', () => {
    expect(genealogyCreatesCycle([{ ancestorLotId: 'a', descendantLotId: 'a' }], [])).toBe(true);
    expect(genealogyCreatesCycle([], [{ ancestorLotId: 'b', descendantLotId: 'b' }])).toBe(true);
  });
});

describe('CS2: chemistry CSV is typed and fail closed', () => {
  it('rejects empty and incomplete chemistry input', () => {
    expect(parseChemistryCsv('')).toMatchObject({ ok: false, code: 'CHEMISTRY_INCOMPLETE' });
    expect(parseChemistryCsv('# method_key=ICP-OES')).toMatchObject({
      ok: false,
      code: 'CHEMISTRY_INCOMPLETE',
    });
  });

  it('parses analytes with explicit and metadata units', () => {
    const parsed = parseChemistryCsv(`
# method_key=ICP-OES
# unit=wt-percent
analyte,value,unit
Fe,97,
Ni,2,wt-percent
`);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.distribution.analytes).toHaveLength(2);
      expect(parsed.distribution.unitsBasis).toBe('wt-percent');
    }
  });

  it('refuses chemistry CSV without an explicit units basis', () => {
    expect(
      parseChemistryCsv(`
# method_key=ICP-OES
analyte,value,unit
Fe,97,
`),
    ).toMatchObject({ ok: false, code: 'CHEMISTRY_INCOMPLETE' });
  });
});

describe('CS2: merged G1 evaluation preserves deterministic severity', () => {
  it('keeps PROHIBITED and deduplicates builder gaps', () => {
    const merged = mergeG1Evaluation(gateResult('PROHIBITED'), [
      { domain: null, code: 'DEFAULT_DENY', message: 'Denied.' },
      { domain: null, code: 'DEFAULT_DENY', message: 'Duplicate.' },
    ]);
    expect(merged.status).toBe('PROHIBITED');
    expect(merged.gaps).toHaveLength(1);
  });

  it('turns a PASS into FAIL when builder gaps exist and otherwise preserves it', () => {
    expect(
      mergeG1Evaluation(gateResult('PASS'), [
        { domain: 'SAMPLING', code: 'SAMPLING_NOT_REPRESENTATIVE', message: 'Missing.' },
      ]).status,
    ).toBe('FAIL');
    expect(mergeG1Evaluation(gateResult('PASS'), [])).toEqual(gateResult('PASS'));
    expect(mergeG1Evaluation(gateResult('PROHIBITED'), []).gaps).toEqual(
      gateResult('PROHIBITED').gaps,
    );
  });
});

describe('CS2: builder refuses incomplete 4330 and assumed evidence', () => {
  it('does not promote D50-only PSD into G1 evidence', () => {
    const built = buildG1SnapshotFromRecords({
      product: product(),
      lot: lot(),
      container: container({
        custodyHolderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      }),
      sample: sample(),
      exposures: [],
      custodyEvents: [],
      results: [
        result({
          domain: 'PSD_RAW',
          payload: { d50: 33 },
          validity: 'VERIFIED',
        }),
      ],
      methods: methods(),
      criticality: 'DEVELOPMENT',
      intendedEvidenceUse: 'DEVELOPMENT',
      invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
      dataClassification: 'SYNTHETIC',
      governingSpecRevision: 'SYN-ISSUE-TBD',
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: true,
      qualityAuthorityPresent: true,
      asOf: '2026-08-18T00:00:00.000Z',
    });
    expect(built.builderGaps.some((gap) => gap.code === 'PSD_INCOMPLETE')).toBe(true);
    expect(built.snapshot.evidence.some((item) => item.domain === 'PSD_RAW')).toBe(false);
  });

  it('fails closed for a quarantined container even when other records are present', () => {
    const built = buildG1SnapshotFromRecords({
      product: product(),
      lot: lot(),
      container: container({ status: 'QUARANTINE' }),
      sample: sample(),
      exposures: [],
      custodyEvents: [],
      results: [],
      methods: methods(),
      criticality: 'DEVELOPMENT',
      intendedEvidenceUse: 'DEVELOPMENT',
      invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
      dataClassification: 'SYNTHETIC',
      governingSpecRevision: 'SYN-ISSUE-TBD',
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: true,
      qualityAuthorityPresent: true,
      asOf: '2026-08-18T00:00:00.000Z',
    });

    expect(built.builderGaps.map((gap) => gap.code)).toContain('CONTAINER_STATUS_INELIGIBLE');
  });

  it.each([
    ['missing authority pack', { requirementsAuthorityPresent: false }, 'AUTHORITY_PACK_MISSING'],
    ['missing materials seat', { materialsAuthorityPresent: false }, 'AUTHORITY_SEAT_MISSING'],
    ['missing quality seat', { qualityAuthorityPresent: false }, 'AUTHORITY_SEAT_MISSING'],
    [
      'product identity mismatch',
      { product: product({ materialIdentityKey: 'different-identity' }) },
      'EQUIVALENCE_REFUSED',
    ],
    ['missing sample', { sample: null }, 'SAMPLING_NOT_REPRESENTATIVE'],
    [
      'non-representative sample',
      { sample: sample({ representative: false }) },
      'SAMPLING_NOT_REPRESENTATIVE',
    ],
    [
      'sample from another container',
      { sample: sample({ containerId: '0190f000-0000-7000-8000-000000000eee' }) },
      'EQUIVALENCE_REFUSED',
    ],
    [
      'sample from another lot',
      { sample: sample({ lotId: '0190f000-0000-7000-8000-000000000eed' }) },
      'EQUIVALENCE_REFUSED',
    ],
    ['missing sampling method', { methods: [] }, 'SAMPLING_METHOD_INVALID'],
    [
      'wrong sampling family',
      { methods: [samplingMethod({ family: 'PACKAGING_RECORD' })] },
      'SAMPLING_METHOD_INVALID',
    ],
    [
      'wrong sampling domain',
      { methods: [samplingMethod({ domain: 'PACKAGING' })] },
      'SAMPLING_METHOD_INVALID',
    ],
    [
      'missing custody holder',
      { container: governedContainer({ custodyHolderPersonId: null }) },
      'CUSTODY_MISSING',
    ],
    [
      'missing custody timestamp',
      { container: governedContainer({ custodyRecordedAt: null }) },
      'CUSTODY_MISSING',
    ],
    ['missing custody event', { custodyEvents: [] }, 'CUSTODY_HISTORY_MISSING'],
    [
      'custody event mismatch',
      { custodyEvents: [custodyEvent({ custodyLocation: 'OTHER' })] },
      'CUSTODY_HISTORY_MISSING',
    ],
    ['missing exposure', { exposures: [] }, 'EXPOSURE_MISSING'],
  ])('fails closed for %s', (_name, overrides, expectedCode) => {
    const built = buildG1SnapshotFromRecords(context(overrides));
    expect(built.builderGaps.map((gap) => gap.code)).toContain(expectedCode);
  });

  it.each([
    [
      'unregistered method',
      result({ domain: 'PACKAGING', methodId: '0190f000-0000-7000-8000-000000000ffe' }),
      'METHOD_RECORD_MISMATCH',
    ],
    ['method-key substitution', factResult({ methodKey: 'WRONG' }), 'METHOD_RECORD_MISMATCH'],
    [
      'method-family substitution',
      factResult({ methodFamily: 'DENSITY_FLOW_HALL' }),
      'METHOD_RECORD_MISMATCH',
    ],
    ['method-domain substitution', factResult({ domain: 'MORPHOLOGY' }), 'METHOD_RECORD_MISMATCH'],
    [
      'result lot mismatch',
      factResult({ lotId: '0190f000-0000-7000-8000-000000000eed' }),
      'EQUIVALENCE_REFUSED',
    ],
    [
      'result container mismatch',
      factResult({ containerId: '0190f000-0000-7000-8000-000000000eee' }),
      'EQUIVALENCE_REFUSED',
    ],
    [
      'result identity mismatch',
      factResult({ materialIdentityKey: 'different-identity' }),
      'EQUIVALENCE_REFUSED',
    ],
    ['invalid BOK facts', factResult({ payload: {} }), 'BOK_FACT_INCOMPLETE'],
    [
      'BOK method mismatch',
      factResult({ payload: { methodKey: 'WRONG', facts: [typedFact()] } }),
      'BOK_FACT_INCOMPLETE',
    ],
    ['incomplete PSD', psdResult({ payload: { d50: 20 } }), 'PSD_INCOMPLETE'],
    [
      'PSD method mismatch',
      psdResult({ payload: { ...completePsd(), methodKey: 'WRONG' } }),
      'PSD_INCOMPLETE',
    ],
    ['PSD basis mismatch', psdResult({ basis: 'MASS' }), 'PSD_INCOMPLETE'],
    ['PSD units mismatch', psdResult({ units: 'nm' }), 'PSD_INCOMPLETE'],
    ['incomplete chemistry', chemistryResult({ payload: {} }), 'CHEMISTRY_INCOMPLETE'],
    [
      'chemistry method mismatch',
      chemistryResult({ payload: { ...completeChemistry(), methodKey: 'WRONG' } }),
      'CHEMISTRY_INCOMPLETE',
    ],
    ['chemistry unit mismatch', chemistryResult({ units: 'ppm' }), 'CHEMISTRY_INCOMPLETE'],
    [
      'stale exposure evidence',
      exposureResult({ createdAt: '2026-08-01T00:00:00.000Z' }),
      'EXPOSURE_EVIDENCE_STALE',
    ],
    ['non-comparable result', factResult({ validity: 'NON_COMPARABLE' }), 'NON_COMPARABLE'],
  ])('rejects %s', (_name, evidenceResult, expectedCode) => {
    const built = buildG1SnapshotFromRecords(
      context({
        results: [evidenceResult],
        methods:
          expectedCode === 'METHOD_RECORD_MISMATCH'
            ? [samplingMethod(), methodFor(factResult())]
            : [samplingMethod(), methodFor(evidenceResult)],
      }),
    );
    expect(built.builderGaps.map((gap) => gap.code)).toContain(expectedCode);
    expect(built.snapshot.evidence).toHaveLength(0);
  });

  it.each([
    ['assumed evidence', factResult({ evidenceType: 'ASSUMED' })],
    ['fixture evidence', factResult({ pinKind: 'FIXTURE_ASSUMPTION' })],
    ['unverified evidence', factResult({ validity: 'PENDING_REVIEW' })],
    ['unreviewed evidence', factResult({ reviewerPersonId: null })],
    ['another sample', factResult({ sampleId: '0190f000-0000-7000-8000-000000000eef' })],
  ])('does not promote %s', (_name, evidenceResult) => {
    const built = buildG1SnapshotFromRecords(
      context({
        results: [evidenceResult],
        methods: [samplingMethod(), methodFor(evidenceResult)],
      }),
    );
    expect(built.snapshot.evidence).toHaveLength(0);
  });

  it('keeps only the latest result per domain and binds current lineage ids', () => {
    const old = factResult({ createdAt: '2026-08-04T00:00:00.000Z' });
    const current = factResult({
      id: '0190f000-0000-7000-8000-000000000f91',
      createdAt: '2026-08-05T00:00:00.000Z',
    });
    const built = buildG1SnapshotFromRecords(
      context({ results: [old, current], methods: [samplingMethod(), methodFor(current)] }),
    );
    expect(built.evidenceResultIds).toEqual([current.id]);
    expect(built.latestExposureId).toBe(exposure().id);
    expect(built.latestCustodyEventId).toBe(custodyEvent().id);
    expect(built.custodyHolderPersonId).toBe(SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId);
  });

  it('orders backdated exposure records by their effective occurred-or-recorded timestamp', () => {
    const earlierRecordedLaterOccurrence = exposure({
      id: '0190f000-0000-7000-8000-000000000f92',
      occurredAt: '2026-08-10T00:00:00.000Z',
      recordedAt: '2026-08-10T00:00:00.000Z',
    });
    const backdatedRecordedLater = exposure({
      id: '0190f000-0000-7000-8000-000000000f93',
      occurredAt: '2026-08-01T00:00:00.000Z',
      recordedAt: '2026-08-12T00:00:00.000Z',
    });

    const built = buildG1SnapshotFromRecords(
      context({ exposures: [earlierRecordedLaterOccurrence, backdatedRecordedLater] }),
    );

    expect(built.latestExposureId).toBe(backdatedRecordedLater.id);
  });
});

function gateResult(status: GateEvaluationResult['status']): GateEvaluationResult {
  return {
    gate: 'G1',
    status,
    ruleIds: [],
    gaps:
      status === 'PROHIBITED' ? [{ domain: null, code: 'DEFAULT_DENY', message: 'Denied.' }] : [],
    productionReleaseState: 'NOT_AUTHORIZED',
  };
}

function typedFact() {
  return { factKey: 'packaging-recorded', value: true, unit: 'none', qualifier: null };
}

function completePsd() {
  return {
    bins: [
      { binLow: 1, binHigh: 10, fraction: 0.4 },
      { binLow: 10, binHigh: 40, fraction: 0.6 },
    ],
    basis: 'VOLUME' as const,
    methodKey: 'ISO-13320',
    d10: 10,
    d50: 20,
    d90: 30,
    lowerTailFraction: 0.01,
    upperTailFraction: 0.02,
    repeats: [{ repeatIndex: 1, d10: 10, d50: 20, d90: 30 }],
    units: 'um',
  };
}

function completeChemistry() {
  return {
    methodKey: 'ICP-OES',
    analytes: [{ analyte: 'Fe', value: 97, unit: 'wt-percent' }],
    unitsBasis: 'wt-percent',
  };
}

function product(overrides: Partial<FeedstockProduct> = {}): FeedstockProduct {
  return {
    id: '0190f000-0000-7000-8000-000000000e01',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    materialIdentityId: '0190f000-0000-7000-8000-0000000000b1',
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    designation: '4330',
    displayKey: 'SYN-PROD',
    supplierName: 'SYN',
    supplierSite: 'SYN',
    packaging: 'drum',
    dataRights: 'synthetic',
    isCandidate: true,
    isNewProduct: true,
    supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: false },
    fieldClassifications: { productForm: 'FIXTURE_ASSUMPTION' },
    version: 1,
    createdAt: '2026-08-18T00:00:00.000Z',
    updatedAt: '2026-08-18T00:00:00.000Z',
    ...overrides,
  };
}

function lot(): FeedstockLot {
  return {
    id: '0190f000-0000-7000-8000-000000000e11',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    productId: product().id,
    materialIdentityId: product().materialIdentityId,
    materialIdentityKey: product().materialIdentityKey,
    displayKey: 'SYN-LOT',
    originOperation: 'RECEIVED',
    originOperationId: '0190f000-0000-7000-8000-000000000e99',
    supplierLotCode: 'SYN-SUP',
    receivedAt: '2026-08-01T00:00:00.000Z',
    version: 1,
    createdAt: '2026-08-01T00:00:00.000Z',
  };
}

function container(overrides: Partial<FeedstockContainer> = {}): FeedstockContainer {
  return {
    id: '0190f000-0000-7000-8000-000000000e21',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    lotId: lot().id,
    displayKey: 'SYN-C',
    status: 'SEALED',
    custodyHolderPersonId: null,
    custodyRecordedAt: null,
    custodyLocation: null,
    version: 1,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function sample(overrides: Partial<PowderSample> = {}): PowderSample {
  return {
    id: '0190f000-0000-7000-8000-000000000e31',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    lotId: lot().id,
    containerId: container().id,
    materialIdentityId: product().materialIdentityId,
    displayKey: 'SYN-S',
    representative: true,
    samplingEventAt: '2026-08-02T00:00:00.000Z',
    methodId: '0190f000-0000-7000-8000-000000000e47',
    sampledByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    createdAt: '2026-08-02T00:00:00.000Z',
    ...overrides,
  };
}

function governedContainer(overrides: Partial<FeedstockContainer> = {}): FeedstockContainer {
  return container({
    custodyHolderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    custodyRecordedAt: '2026-08-03T00:00:00.000Z',
    custodyLocation: 'SYN-LOCKER-01',
    ...overrides,
  });
}

function custodyEvent(overrides: Partial<ContainerCustodyEvent> = {}): ContainerCustodyEvent {
  return {
    id: '0190f000-0000-7000-8000-000000000e32',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    containerId: container().id,
    custodyHolderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    custodyLocation: 'SYN-LOCKER-01',
    recordedAt: '2026-08-03T00:00:00.000Z',
    recordedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    recordedSessionId: '0190f000-0000-7000-8000-0000000000c0',
    ...overrides,
  };
}

function exposure(overrides: Partial<ExposureEvent> = {}): ExposureEvent {
  return {
    id: '0190f000-0000-7000-8000-000000000e33',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    containerId: container().id,
    kind: 'OPENED',
    occurredAt: '2026-08-02T00:00:00.000Z',
    recordedAt: '2026-08-02T00:00:00.000Z',
    details: 'Synthetic exposure record.',
    recordedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    ...overrides,
  };
}

function context(overrides: Partial<FeedstockG1SnapshotContext> = {}): FeedstockG1SnapshotContext {
  return {
    product: product(),
    lot: lot(),
    container: governedContainer(),
    sample: sample(),
    exposures: [exposure()],
    custodyEvents: [custodyEvent()],
    results: [],
    methods: [samplingMethod()],
    criticality: 'DEVELOPMENT',
    intendedEvidenceUse: 'DEVELOPMENT',
    invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
    dataClassification: 'SYNTHETIC',
    governingSpecRevision: 'SYN-ISSUE-TBD',
    requirementsAuthorityPresent: true,
    materialsAuthorityPresent: true,
    qualityAuthorityPresent: true,
    asOf: '2026-08-18T00:00:00.000Z',
    ...overrides,
  };
}

function result(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return {
    id: '0190f000-0000-7000-8000-000000000f01',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    methodId: '0190f000-0000-7000-8000-000000000e40',
    methodKey: 'ISO-13320',
    methodFamily: 'PSD_LASER_DIFFRACTION',
    sampleId: sample().id,
    containerId: container().id,
    lotId: lot().id,
    materialIdentityId: product().materialIdentityId,
    materialIdentityKey: product().materialIdentityKey,
    domain: 'PSD_RAW',
    evidenceType: 'MEASURED',
    pinKind: 'SYNTHETIC_IDENTITY',
    validity: 'VERIFIED',
    dataClassification: 'SYNTHETIC',
    sourcePath: 'MANUAL',
    rawAssetSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    instrumentId: 'SYN-INST-PSD-01',
    laboratoryId: 'SYN-LAB-01',
    payload: {},
    basis: 'VOLUME',
    units: 'um',
    confidence: 0.4,
    reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    reviewedAt: '2026-08-02T00:00:00.000Z',
    createdByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    createdSessionId: '0190f000-0000-7000-8000-0000000000c0',
    realWorldAuthority: false,
    createdAt: '2026-08-02T00:00:00.000Z',
    ...overrides,
  };
}

function factResult(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return result({
    methodId: '0190f000-0000-7000-8000-000000000e48',
    methodKey: 'PKG-REC',
    methodFamily: 'PACKAGING_RECORD',
    domain: 'PACKAGING',
    payload: { methodKey: 'PKG-REC', facts: [typedFact()] },
    basis: null,
    units: 'none',
    createdAt: '2026-08-04T00:00:00.000Z',
    ...overrides,
  });
}

function psdResult(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return result({ payload: completePsd(), ...overrides });
}

function chemistryResult(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return result({
    methodId: '0190f000-0000-7000-8000-000000000e49',
    methodKey: 'ICP-OES',
    methodFamily: 'CHEMISTRY_ICP',
    domain: 'CHEMISTRY',
    payload: completeChemistry(),
    basis: null,
    units: 'wt-percent',
    ...overrides,
  });
}

function exposureResult(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return result({
    methodId: '0190f000-0000-7000-8000-000000000e4a',
    methodKey: 'EXP-REC',
    methodFamily: 'PACKAGING_RECORD',
    domain: 'EXPOSURE_CUSTODY',
    payload: { methodKey: 'EXP-REC', facts: [typedFact()] },
    basis: null,
    units: 'none',
    createdAt: '2026-08-04T00:00:00.000Z',
    ...overrides,
  });
}

function samplingMethod(overrides: Partial<CharacterizationMethod> = {}): CharacterizationMethod {
  return {
    id: sample().methodId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    methodKey: 'SYN-SAMPLING-RECORD',
    family: 'SAMPLING_RECORD',
    domain: 'SAMPLING',
    displayName: 'Synthetic sampling record',
    defaultUnits: 'record',
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function methodFor(evidenceResult: CharacterizationResult): CharacterizationMethod {
  return {
    id: evidenceResult.methodId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    methodKey: evidenceResult.methodKey,
    family: evidenceResult.methodFamily,
    domain: evidenceResult.domain,
    displayName: 'Synthetic characterization method',
    defaultUnits: evidenceResult.units ?? 'none',
    createdAt: '2026-08-01T00:00:00.000Z',
  };
}

function methods(): CharacterizationMethod[] {
  return [
    samplingMethod(),
    {
      id: result().methodId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      methodKey: result().methodKey,
      family: result().methodFamily,
      domain: result().domain,
      displayName: 'Synthetic ISO 13320',
      defaultUnits: 'um',
      createdAt: '2026-08-01T00:00:00.000Z',
    },
  ];
}
