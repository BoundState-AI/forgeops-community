// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  ProcessAssurancePilotFixtureService,
  createCs0Identities,
  createCs0Pins,
} from './pilot-fixture';
import type { ProcessAssuranceService } from './process-assurance.service';
import type { ProcessAssuranceStore } from './process-assurance.store';

describe('ProcessAssurancePilotFixtureService', () => {
  it.each([
    ['DRAFT', 2, 1],
    ['RELEASED', 0, 0],
  ] as const)(
    'seeds all governed fixture data when the matrix is %s',
    async (state, expectedReviews, expectedPublishes) => {
      const store = {
        seedContract: vi.fn(),
        findMatrix: vi.fn().mockResolvedValue({ state }),
        seedCharacterizationMethods: vi.fn(),
        findProduct: vi.fn().mockResolvedValue({ id: 'existing' }),
        findEquipmentConfiguration: vi.fn().mockResolvedValue({ id: 'existing' }),
        findTransferAssessment: vi.fn().mockResolvedValue({ id: 'existing' }),
        findProcessEnvelope: vi.fn().mockResolvedValue({ id: 'existing' }),
      } as unknown as ProcessAssuranceStore;
      const service = {
        reviewMatrix: vi.fn(),
        publishMatrix: vi.fn(),
        assignSeat: vi.fn(),
      } as unknown as ProcessAssuranceService;

      await new ProcessAssurancePilotFixtureService(store, service).seed();

      expect(store.seedContract).toHaveBeenCalledWith(
        expect.objectContaining({
          pins: createCs0Pins(),
          identities: createCs0Identities(SYNTHETIC_ORGANIZATION_ID),
        }),
      );
      expect(service.reviewMatrix).toHaveBeenCalledTimes(expectedReviews);
      expect(service.publishMatrix).toHaveBeenCalledTimes(expectedPublishes);
      expect(service.assignSeat).toHaveBeenCalledTimes(6);
    },
  );
});
