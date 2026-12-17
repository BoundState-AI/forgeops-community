// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { MES0_DISPLAY } from './mes0-fixtures';
import { createMes2aPumpCoverMasterBundle, MES2A_DISPLAY } from './mes2a-fixtures';

describe('MES2A pump-cover fixture alignment', () => {
  it('reuses the MES0 equipment, fixture, and instrument display ids', () => {
    expect(MES2A_DISPLAY.equipment).toBe(MES0_DISPLAY.equipment);
    expect(MES2A_DISPLAY.fixture).toBe(MES0_DISPLAY.fixture);
    expect(MES2A_DISPLAY.instrument).toBe(MES0_DISPLAY.instrument);
    expect(MES2A_DISPLAY.workOrder).toBe(MES0_DISPLAY.workOrder);
    expect(MES2A_DISPLAY.run).toBe(MES0_DISPLAY.run);
  });

  it('builds an in-service master bundle for the synthetic cold-spray cell', () => {
    const bundle = createMes2aPumpCoverMasterBundle();
    expect(bundle.equipment.lifecycleState).toBe('IN_SERVICE');
    expect(bundle.gun.equipmentAssetId).toBe(bundle.equipment.id);
    expect(bundle.nozzle.gunAssetId).toBe(bundle.gun.id);
    expect(bundle.fixture.torqueOrientationSensitive).toBe(true);
    expect(bundle.method.state).toBe('RELEASED');
    expect(bundle.calibrations).toHaveLength(2);
    expect(bundle.qualifications).toHaveLength(2);
  });
});
