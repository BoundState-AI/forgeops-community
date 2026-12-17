// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  PsdDistributionSchema,
  isCompleteChemistryDistribution,
  isCompletePsdDistribution,
  selectCurrentPowderSample,
  type PowderSample,
} from './process-assurance-feedstock';

function validPsd() {
  return {
    bins: [
      { binLow: 1, binHigh: 10, fraction: 0.4 },
      { binLow: 10, binHigh: 40, fraction: 0.6 },
    ],
    basis: 'VOLUME' as const,
    methodKey: 'ISO-13320',
    d10: 12,
    d50: 33,
    d90: 68,
    lowerTailFraction: 0.02,
    upperTailFraction: 0.03,
    repeats: [{ repeatIndex: 1, d10: 12, d50: 33, d90: 68 }],
    units: 'um',
  };
}

describe('CS2 feedstock evidence type guards', () => {
  it('accepts only complete PSD and chemistry payloads', () => {
    expect(isCompletePsdDistribution(validPsd())).toBe(true);
    expect(isCompletePsdDistribution({ d50: 33, units: 'um' })).toBe(false);
    expect(
      isCompleteChemistryDistribution({
        methodKey: 'ICP-OES',
        analytes: [{ analyte: 'Ni', value: 2, unit: 'wt-percent' }],
        unitsBasis: 'wt-percent',
      }),
    ).toBe(true);
    expect(isCompleteChemistryDistribution({ methodKey: 'ICP-OES', analytes: [] })).toBe(false);
  });

  it('rejects unordered percentiles and non-increasing raw bins', () => {
    expect(
      PsdDistributionSchema.safeParse({
        ...validPsd(),
        d10: 40,
        d50: 30,
        d90: 20,
      }).success,
    ).toBe(false);
    expect(
      PsdDistributionSchema.safeParse({
        ...validPsd(),
        bins: [
          { binLow: 10, binHigh: 1, fraction: 0.4 },
          { binLow: 10, binHigh: 40, fraction: 0.6 },
        ],
      }).success,
    ).toBe(false);
  });

  it('selects the newest representative sample deterministically', () => {
    const base: Omit<PowderSample, 'id' | 'representative' | 'createdAt'> = {
      organizationId: '0190f000-0000-7000-8000-000000000001',
      projectId: '0190f000-0000-7000-8000-000000000002',
      pilotId: '0190f000-0000-7000-8000-000000000003',
      lotId: '0190f000-0000-7000-8000-000000000004',
      containerId: '0190f000-0000-7000-8000-000000000005',
      materialIdentityId: '0190f000-0000-7000-8000-000000000006',
      displayKey: 'SYN-SAMPLE',
      samplingEventAt: '2026-08-18T00:00:00.000Z',
      methodId: '0190f000-0000-7000-8000-000000000007',
      sampledByPersonId: '0190f000-0000-7000-8000-000000000008',
    };
    const older = {
      ...base,
      id: '0190f000-0000-7000-8000-000000000010',
      representative: true,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    const newer = {
      ...base,
      id: '0190f000-0000-7000-8000-000000000011',
      representative: true,
      createdAt: '2026-08-18T00:00:01.000Z',
    };
    const latestNonRepresentative = {
      ...base,
      id: '0190f000-0000-7000-8000-000000000012',
      representative: false,
      createdAt: '2026-08-18T00:00:02.000Z',
    };

    expect(selectCurrentPowderSample([newer, older])).toBe(newer);
    expect(selectCurrentPowderSample([latestNonRepresentative, older])).toBe(older);
    expect(selectCurrentPowderSample([latestNonRepresentative])).toBe(latestNonRepresentative);
  });
});
