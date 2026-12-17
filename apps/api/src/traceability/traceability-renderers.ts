// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TraceabilityReportSnapshotV1 } from '@forgeops/shared';

import {
  renderTraceabilityReportCsv,
  renderTraceabilityReportXlsx,
} from './traceability-artifacts';

export const TRACEABILITY_RENDERERS = Symbol('TRACEABILITY_RENDERERS');

export interface TraceabilityRenderers {
  csv(snapshot: TraceabilityReportSnapshotV1): Uint8Array;
  xlsx(snapshot: TraceabilityReportSnapshotV1): Uint8Array;
}

export const SYSTEM_TRACEABILITY_RENDERERS: TraceabilityRenderers = Object.freeze({
  csv: renderTraceabilityReportCsv,
  xlsx: renderTraceabilityReportXlsx,
});
