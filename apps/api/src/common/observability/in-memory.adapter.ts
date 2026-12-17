// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TelemetrySignal } from '@forgeops/shared/observability';

import type { TelemetrySink } from './telemetry';

export class InMemoryTelemetryAdapter implements TelemetrySink {
  readonly signals: TelemetrySignal[] = [];

  emit(signal: TelemetrySignal): void {
    this.signals.push(signal);
  }

  reset(): void {
    this.signals.length = 0;
  }
}
