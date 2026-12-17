// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Global, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { OperationalTelemetryCollector } from './operational.collector';
import { StdoutTelemetryAdapter } from './stdout.adapter';
import { TELEMETRY_SINK } from './telemetry';
import {
  ForgeOpsTelemetryRuntime,
  installTelemetryRuntime,
  resetTelemetryRuntime,
} from './telemetry.runtime';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [
    {
      provide: TELEMETRY_SINK,
      useClass: StdoutTelemetryAdapter,
    },
    ForgeOpsTelemetryRuntime,
    OperationalTelemetryCollector,
  ],
  exports: [ForgeOpsTelemetryRuntime],
})
export class ObservabilityModule implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly runtime: ForgeOpsTelemetryRuntime) {}

  onModuleInit(): void {
    installTelemetryRuntime(this.runtime);
  }

  onModuleDestroy(): void {
    resetTelemetryRuntime();
  }
}
