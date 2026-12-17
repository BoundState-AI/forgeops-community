// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  TraceabilityReport,
  TraceabilityReportArtifact,
  TraceabilityReportArtifactFormat,
  TraceabilityReportListItem,
  TraceabilityReportSnapshotV1,
} from '@forgeops/shared';

export const TRACEABILITY_STORE = Symbol('TRACEABILITY_STORE');

export interface TraceabilityArtifactDownload {
  artifact: TraceabilityReportArtifact;
  bytes: Uint8Array;
}

export interface TraceabilityStore {
  captureReport(params: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    snapshot: TraceabilityReportSnapshotV1;
    csvBytes: Uint8Array;
    xlsxBytes: Uint8Array;
  }): Promise<TraceabilityReport>;

  listReports(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
  ): Promise<TraceabilityReportListItem[]>;

  getReport(organizationId: string, reportId: string): Promise<TraceabilityReport | null>;

  getArtifact(
    organizationId: string,
    reportId: string,
    format: TraceabilityReportArtifactFormat,
  ): Promise<TraceabilityArtifactDownload | null>;
}
