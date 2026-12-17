// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { MES2A_IDS, SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { MesEquipmentStore } from './mes-equipment.store';
import { MES2A_SEED_ACTOR, seedMes2aPumpCoverMasters } from './mes2a-seed';

describe('MES2A synthetic seed helpers', () => {
  it('returns the existing seeded equipment asset without recreating masters', async () => {
    const seedPumpCoverMasters = vi.fn().mockResolvedValue({
      seeded: false,
      equipmentAssetId: MES2A_IDS.equipment,
    });
    const store = { seedPumpCoverMasters } as unknown as MesEquipmentStore;

    await expect(seedMes2aPumpCoverMasters({ store })).resolves.toEqual({
      seeded: false,
      equipmentAssetId: MES2A_IDS.equipment,
    });
    expect(seedPumpCoverMasters).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        actorPersonId: MES2A_SEED_ACTOR.personId,
        actorSessionId: MES2A_SEED_ACTOR.sessionId,
      }),
    );
  });

  it('passes explicit seed actors through to the store', async () => {
    const seedPumpCoverMasters = vi.fn().mockResolvedValue({
      seeded: true,
      equipmentAssetId: MES2A_IDS.equipment,
    });
    const store = { seedPumpCoverMasters } as unknown as MesEquipmentStore;

    await seedMes2aPumpCoverMasters({
      store,
      actorPersonId: '0190f0e5-0000-7000-a000-00000000f004',
      actorSessionId: '0190f0e5-0000-7000-a000-00000000f005',
    });
    expect(seedPumpCoverMasters).toHaveBeenCalledWith(
      expect.objectContaining({
        actorPersonId: '0190f0e5-0000-7000-a000-00000000f004',
        actorSessionId: '0190f0e5-0000-7000-a000-00000000f005',
      }),
    );
  });
});
