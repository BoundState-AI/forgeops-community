// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  BaselineImpactBatch,
  BaselineImpactItem,
  BaselinePurpose,
  BaselineSnapshotV1,
  ConfigurationBaseline,
} from '@forgeops/shared';

export const BASELINES_STORE = Symbol('BASELINES_STORE');

export interface StoredBaseline {
  baseline: ConfigurationBaseline;
  snapshotCanonicalJson: string;
}

export interface BaselineImpactInput {
  affectedObjectType: BaselineImpactItem['affectedObjectType'];
  affectedObjectId: string;
  deltaKind: BaselineImpactItem['deltaKind'];
  depth: number;
  reason: string;
}

export interface BaselinesStore {
  capture(params: {
    organizationId: string;
    purpose: BaselinePurpose;
    projectId: string;
    requirementSetId: string;
    capturedByPersonId: string;
    actorSessionId: string | null;
    snapshot: BaselineSnapshotV1;
    snapshotSha256: string;
    snapshotCanonicalJson: string;
  }): Promise<ConfigurationBaseline>;

  load(organizationId: string, id: string): Promise<StoredBaseline | null>;

  listOwned(
    organizationId: string,
    capturedByPersonId: string,
    filters: { projectId?: string; requirementSetId?: string },
  ): Promise<ConfigurationBaseline[]>;

  recordImpactEvaluation(params: {
    organizationId: string;
    baselineId: string;
    ownerPersonId: string;
    actorSessionId: string | null;
    maxDepth: number;
    scopedObjectTypes: string[];
    items: BaselineImpactInput[];
    truncated: boolean;
    truncatedAtDepth: number | null;
  }): Promise<{ batch: BaselineImpactBatch; items: BaselineImpactItem[] }>;

  listImpactBatches(
    organizationId: string,
    baselineId: string,
    ownerPersonId?: string,
  ): Promise<BaselineImpactBatch[]>;
}
