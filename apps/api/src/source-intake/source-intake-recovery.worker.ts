// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { getTelemetryRuntime } from '../common/observability/telemetry.runtime';
import { SOURCE_INTAKE_ADMISSION, type SourceIntakeAdmission } from './source-intake-admission';
import { SourceIntakeService } from './source-intake.service';

const DEFAULT_INTERVAL_MS = 30_000;
const DEFAULT_STALE_MS = 15 * 60_000;

@Injectable()
export class SourceIntakeRecoveryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SourceIntakeRecoveryWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    @Inject(SourceIntakeService) private readonly sourceIntake: SourceIntakeService,
    @Inject(SOURCE_INTAKE_ADMISSION) private readonly admission: SourceIntakeAdmission,
  ) {}

  onModuleInit(): void {
    if (!this.admission.isAvailable()) {
      this.logger.log(
        'Source intake recovery worker disabled because source intake is unavailable.',
      );
      return;
    }
    if (process.env['SOURCE_INTAKE_RECOVERY_ENABLED']?.toLowerCase() === 'false') {
      this.logger.log('Source intake recovery worker disabled by configuration.');
      return;
    }

    void this.tick();
    this.timer = setInterval(
      () => void this.tick(),
      positiveMilliseconds('SOURCE_INTAKE_RECOVERY_INTERVAL_MS', DEFAULT_INTERVAL_MS),
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.inFlight;
  }

  private tick(): Promise<void> {
    if (this.inFlight) return this.inFlight;

    this.inFlight = (async () => {
      const telemetry = getTelemetryRuntime();
      const staleMs = positiveMilliseconds('SOURCE_INTAKE_RECOVERY_STALE_MS', DEFAULT_STALE_MS);
      try {
        const before = new Date(Date.now() - staleMs);
        const reapedMultipart = await this.sourceIntake.reapStaleMultipart(before);
        const reconciled = await this.sourceIntake.reconcileInterruptedUploads(before);
        telemetry.gauge('forgeops.source_intake.reconciled', reconciled, {
          jobName: 'source_intake_recovery',
        });
        telemetry.gauge('forgeops.source_intake.multipart_reaped', reapedMultipart, {
          jobName: 'source_intake_recovery',
        });
        if (reconciled > 0 || reapedMultipart > 0) {
          this.logger.log(
            JSON.stringify({ event: 'source_intake_recovery', reconciled, reapedMultipart }),
          );
        }
      } catch (error: unknown) {
        const errorClass = error instanceof Error ? error.name : 'Error';
        telemetry.increment('forgeops.job.failures', 1, {
          jobName: 'source_intake_recovery',
          errorClass,
        });
        this.logger.error('Source intake recovery failed.');
      } finally {
        this.inFlight = undefined;
      }
    })();

    return this.inFlight;
  }
}

function positiveMilliseconds(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1_000 || value > 86_400_000) {
    throw new Error(`${name} must be an integer from 1000 through 86400000.`);
  }
  return value;
}
