// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES2A_DISPLAY,
  MES2A_IDS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  hashCanonicalJson,
} from '@forgeops/shared';

import type { MesEquipmentStore } from './mes-equipment.store';

export const MES2A_SEED_ACTOR = Object.freeze({
  personId: '0190f0e5-0000-7000-a000-0000000000a1',
  sessionId: '0190f0e5-0000-7000-a000-0000000000a2',
});

export async function seedMes2aPumpCoverMasters(input: {
  store: MesEquipmentStore;
  actorPersonId?: string;
  actorSessionId?: string;
}): Promise<{ seeded: boolean; equipmentAssetId: string }> {
  return input.store.seedPumpCoverMasters({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    actorPersonId: input.actorPersonId ?? MES2A_SEED_ACTOR.personId,
    actorSessionId: input.actorSessionId ?? MES2A_SEED_ACTOR.sessionId,
    idempotencyKey: 'mes2a-seed-pump-cover-masters',
    requestFingerprint: hashCanonicalJson({
      equipmentId: MES2A_IDS.equipment,
      displayId: MES2A_DISPLAY.equipment,
    }),
  });
}
