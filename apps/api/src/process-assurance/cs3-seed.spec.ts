// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { seedCs3ProcessEvidence } from './cs3-seed';
import { createCs0Identities } from './pilot-fixture';
import type { ProcessAssuranceStore } from './process-assurance.store';

function storeDouble(existingEquipment: object | null = null): ProcessAssuranceStore {
  return {
    findEquipmentConfiguration: vi.fn().mockResolvedValue(existingEquipment),
    findTransferAssessment: vi
      .fn()
      .mockResolvedValue(existingEquipment ? { id: 'transfer' } : null),
    findProcessEnvelope: vi.fn().mockResolvedValue(existingEquipment ? { id: 'envelope' } : null),
    createEquipmentConfiguration: vi.fn().mockResolvedValue(undefined),
    createProcessConfiguration: vi.fn().mockResolvedValue(undefined),
    createRunRecord: vi.fn().mockResolvedValue(undefined),
    createCoupon: vi.fn().mockResolvedValue(undefined),
    createTestResult: vi.fn().mockImplementation(async (input) => ({
      id: input.id,
      validity: 'PENDING_REVIEW',
    })),
    recordApproval: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-0000000007f0' }),
    applyTestResultReview: vi.fn().mockResolvedValue(undefined),
    listMaterialIdentities: vi
      .fn()
      .mockResolvedValue(createCs0Identities(SYNTHETIC_ORGANIZATION_ID)),
    createDoePlan: vi.fn().mockResolvedValue(undefined),
    createTransferAssessment: vi.fn().mockResolvedValue(undefined),
    createProcessEnvelope: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProcessAssuranceStore;
}

describe('CS3 synthetic seed', () => {
  it('returns when the fixture equipment already exists', async () => {
    const store = storeDouble({ id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID });
    await seedCs3ProcessEvidence(store);
    expect(store.findEquipmentConfiguration).toHaveBeenCalledWith(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    );
    expect(store.createEquipmentConfiguration).not.toHaveBeenCalled();
    expect(store.createTransferAssessment).not.toHaveBeenCalled();
  });

  it('continues an incomplete seed even when the fixture equipment already exists', async () => {
    const store = storeDouble({ id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID });
    vi.mocked(store.findTransferAssessment).mockResolvedValue(null);
    await seedCs3ProcessEvidence(store);
    expect(store.createEquipmentConfiguration).toHaveBeenCalledOnce();
    expect(store.createTransferAssessment).toHaveBeenCalledOnce();
    expect(store.createProcessEnvelope).toHaveBeenCalledTimes(2);
  });

  it('seeds transfer, run, coupons, tests, DOE, and observed envelopes without inferred limits', async () => {
    const store = storeDouble();
    await seedCs3ProcessEvidence(store);
    expect(store.createEquipmentConfiguration).toHaveBeenCalledOnce();
    expect(store.createProcessConfiguration).toHaveBeenCalledOnce();
    expect(store.createRunRecord).toHaveBeenCalledOnce();
    expect(store.createCoupon).toHaveBeenCalledTimes(3);
    expect(store.createTestResult).toHaveBeenCalledTimes(3);
    expect(store.createDoePlan).toHaveBeenCalledOnce();
    expect(store.createTransferAssessment).toHaveBeenCalledOnce();
    expect(store.createProcessEnvelope).toHaveBeenCalledTimes(2);

    const processConfig = vi.mocked(store.createProcessConfiguration).mock.calls[0]?.[0];
    expect(processConfig?.materialIdentityKey).toBe(SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330);
    expect(processConfig?.parameters.every((parameter) => parameter.value === null)).toBe(true);
    expect(processConfig?.parameters.every((parameter) => parameter.inferred === false)).toBe(true);

    const doe = vi.mocked(store.createDoePlan).mock.calls[0]?.[0];
    expect(doe?.literatureOrModelOnly).toBe(true);

    const envelopes = vi.mocked(store.createProcessEnvelope).mock.calls.map(([input]) => input);
    expect(envelopes.every((envelope) => envelope.state === 'OBSERVED_POINT')).toBe(true);
    expect(envelopes.some((envelope) => envelope.couponIds.length === 1)).toBe(true);
    expect(envelopes.some((envelope) => envelope.couponIds.length === 2)).toBe(true);

    const transfer = vi.mocked(store.createTransferAssessment).mock.calls[0]?.[0];
    expect(transfer?.referenceMaterialIdentityKey).toBe(SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340);
    expect(transfer?.candidateMaterialIdentityKey).toBe(SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330);
    expect(transfer?.conclusion).toBe('DEVELOPMENT_REQUIRED');
    expect(transfer?.generatedNarrative.toLowerCase()).not.toContain('equivalent to 4340');
  });
});
