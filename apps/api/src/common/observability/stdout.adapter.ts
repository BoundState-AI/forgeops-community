// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TelemetrySignal } from '@forgeops/shared/observability';

import type { TelemetrySink } from './telemetry';

export class StdoutTelemetryAdapter implements TelemetrySink {
  emit(signal: TelemetrySignal): void {
    process.stdout.write(`${JSON.stringify(signal)}\n`);
  }
}
