// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  BuildCompletenessReportSchema,
  BuildInitiationReleaseReceiptSchema,
  BuildInitiationReleaseRequestSchema,
  type BuildCompletenessReport,
  type BuildInitiationReleaseReceipt,
  type BuildInitiationReleaseRequest,
} from '@forgeops/shared';

/** Browser aliases keep UI imports explicit while sharing the exact API contract. */
export const BrowserBuildCompletenessReportSchema = BuildCompletenessReportSchema;
export type BrowserBuildCompletenessReport = BuildCompletenessReport;

export const BrowserBuildInitiationReleaseRequestSchema = BuildInitiationReleaseRequestSchema;
export type BrowserBuildInitiationReleaseRequest = BuildInitiationReleaseRequest;

export const BrowserReleasedBuildReceiptSchema = BuildInitiationReleaseReceiptSchema;
export type BrowserReleasedBuildReceipt = BuildInitiationReleaseReceipt;
