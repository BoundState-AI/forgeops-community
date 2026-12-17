// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SourceCanonicalizationCollectionSchema,
  SourceCanonicalizationResultSchema,
  SourceIntakeRecordSchema,
  SourceIntakeUploadResponseSchema,
  type SourceCanonicalizationAttemptSummary,
  type SourceCanonicalizationCollection,
  type SourceCanonicalizationResult,
  type SourceIntakeRecord,
  type SourceIntakeUploadResponse,
} from '@forgeops/shared';

export type SourceIntakeView = SourceIntakeRecord;
export type SourceUploadResult = SourceIntakeUploadResponse;

export function parseSourceIntakeCollection(value: unknown): SourceIntakeView[] {
  return SourceIntakeRecordSchema.array().parse(value);
}

export function parseSourceIntakeRecord(value: unknown): SourceIntakeView {
  return SourceIntakeRecordSchema.parse(value);
}

export function parseSourceUploadResult(value: unknown): SourceUploadResult {
  return SourceIntakeUploadResponseSchema.parse(value);
}

export interface SourceUploadCapability {
  uploadUrl: string;
  capability: string;
  expiresAt: string;
}

export type SourceCanonicalizationSummary = SourceCanonicalizationAttemptSummary;

export function parseSourceCanonicalizationSummaries(
  value: unknown,
): SourceCanonicalizationCollection {
  return SourceCanonicalizationCollectionSchema.parse(value);
}

export function parseSourceCanonicalizationResult(value: unknown): SourceCanonicalizationResult {
  return SourceCanonicalizationResultSchema.parse(value);
}
