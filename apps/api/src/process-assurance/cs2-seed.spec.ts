// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_FEEDSTOCK_PRODUCT_IDS, SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  characterizationMethods,
  completeChemistry,
  completePsd,
  d50OnlyPayload,
  seedCs2Feedstock,
} from './cs2-seed';
import type { ProcessAssuranceStore } from './process-assurance.store';

function storeDouble(existingProduct: object | null = null): ProcessAssuranceStore {
  return {
    seedCharacterizationMethods: vi.fn().mockResolvedValue(undefined),
    findProduct: vi.fn().mockResolvedValue(existingProduct),
    createProduct: vi.fn().mockResolvedValue(undefined),
    receiveLot: vi.fn().mockResolvedValue(undefined),
    createContainer: vi.fn().mockResolvedValue(undefined),
    recordCustody: vi.fn().mockResolvedValue(undefined),
    recordExposure: vi.fn().mockResolvedValue(undefined),
    createSample: vi.fn().mockResolvedValue(undefined),
    createCharacterizationResult: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProcessAssuranceStore;
}

describe('CS2 synthetic seed', () => {
  it('exposes explicit PSD repeats, chemistry units, and the bounded method registry', () => {
    const psd = completePsd();
    const chemistry = completeChemistry();
    const methods = characterizationMethods();

    expect(psd.bins).toHaveLength(5);
    expect(psd.repeats).toHaveLength(2);
    expect(psd.basis).toBe('VOLUME');
    expect(d50OnlyPayload()).toEqual({ d50: 33.1, units: 'um' });
    expect(chemistry).toEqual(
      expect.objectContaining({ methodKey: 'ICP-OES', unitsBasis: 'wt-percent' }),
    );
    expect(methods).toHaveLength(12);
    expect(new Set(methods.map((method) => method.domain)).size).toBe(11);
    expect(methods.filter((method) => method.domain === 'PSD_RAW')).toHaveLength(2);
    expect(methods.every((method) => method.organizationId === SYNTHETIC_ORGANIZATION_ID)).toBe(
      true,
    );
  });

  it('returns after method reconciliation when the fixture product already exists', async () => {
    const store = storeDouble({ id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330 });

    await seedCs2Feedstock(store);

    expect(store.seedCharacterizationMethods).toHaveBeenCalledOnce();
    expect(store.findProduct).toHaveBeenCalledWith(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
    );
    expect(store.createProduct).not.toHaveBeenCalled();
    expect(store.receiveLot).not.toHaveBeenCalled();
  });

  it('seeds the reference, candidate, new-product, and intentionally incomplete paths', async () => {
    const store = storeDouble();

    await seedCs2Feedstock(store);

    expect(store.createProduct).toHaveBeenCalledTimes(4);
    expect(store.receiveLot).toHaveBeenCalledTimes(3);
    expect(store.createContainer).toHaveBeenCalledTimes(3);
    expect(store.createSample).toHaveBeenCalledTimes(3);
    expect(store.recordCustody).toHaveBeenCalledTimes(2);
    expect(store.recordExposure).toHaveBeenCalledTimes(2);
    expect(store.createCharacterizationResult).toHaveBeenCalledTimes(17);

    const products = vi.mocked(store.createProduct).mock.calls.map(([input]) => input);
    expect(products.filter((product) => product.isCandidate)).toHaveLength(3);
    expect(products.filter((product) => product.isNewProduct)).toHaveLength(1);

    const samples = vi.mocked(store.createSample).mock.calls.map(([input]) => input);
    expect(samples.filter((sample) => sample.representative)).toHaveLength(2);
    expect(samples.filter((sample) => !sample.representative)).toHaveLength(1);

    const results = vi
      .mocked(store.createCharacterizationResult)
      .mock.calls.map(([input]) => input);
    expect(results.filter((result) => result.validity === 'VERIFIED')).toHaveLength(16);
    expect(results.filter((result) => result.validity === 'INVALID')).toHaveLength(1);
    expect(results.filter((result) => result.evidenceType === 'SUPPLIER_DECLARED')).toHaveLength(1);
    expect(results.filter((result) => result.domain === 'PSD_RAW')).toHaveLength(3);
    expect(results.filter((result) => result.domain === 'CHEMISTRY')).toHaveLength(3);
    expect(results.filter((result) => result.domain === 'MANUFACTURING_ROUTE')).toHaveLength(1);
  });
});
