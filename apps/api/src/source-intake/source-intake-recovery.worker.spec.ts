// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SourceIntakeAdmission } from './source-intake-admission';
import { SourceIntakeRecoveryWorker } from './source-intake-recovery.worker';
import type { SourceIntakeService } from './source-intake.service';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('SourceIntakeRecoveryWorker', () => {
  it('does not start recovery when source intake is unavailable', async () => {
    vi.stubEnv('SOURCE_INTAKE_RECOVERY_ENABLED', 'true');
    const sourceIntake = {
      reapStaleMultipart: vi.fn(),
      reconcileInterruptedUploads: vi.fn(),
    };
    const admission: SourceIntakeAdmission = {
      isAvailable: () => false,
      assertAvailable: vi.fn(),
    };
    const worker = new SourceIntakeRecoveryWorker(
      sourceIntake as unknown as SourceIntakeService,
      admission,
    );

    worker.onModuleInit();
    await worker.onModuleDestroy();

    expect(sourceIntake.reapStaleMultipart).not.toHaveBeenCalled();
    expect(sourceIntake.reconcileInterruptedUploads).not.toHaveBeenCalled();
  });

  it('preserves the explicit recovery disable switch when intake is available', async () => {
    vi.stubEnv('SOURCE_INTAKE_RECOVERY_ENABLED', 'false');
    const sourceIntake = {
      reapStaleMultipart: vi.fn(),
      reconcileInterruptedUploads: vi.fn(),
    };
    const admission: SourceIntakeAdmission = {
      isAvailable: () => true,
      assertAvailable: vi.fn(),
    };
    const worker = new SourceIntakeRecoveryWorker(
      sourceIntake as unknown as SourceIntakeService,
      admission,
    );

    worker.onModuleInit();
    await worker.onModuleDestroy();

    expect(sourceIntake.reapStaleMultipart).not.toHaveBeenCalled();
    expect(sourceIntake.reconcileInterruptedUploads).not.toHaveBeenCalled();
  });
});
