// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  DataClassification,
  G3GateSnapshot,
  GateEvaluationResult,
  ReadinessBinding,
  ReadinessItem,
  ReadinessItemDefinition,
  ReadinessItemInput,
  ReadinessPolicy,
  ReadinessReview,
  ReadinessResult,
} from '@forgeops/shared';

import type { StoredGap, StoredGapWorkItem, StoredIssuedArtifact } from './process-assurance.store';

export interface StoredReadinessPolicy extends ReadinessPolicy {
  itemDefinitions: ReadinessItemDefinition[];
}

export interface StoredReadinessReview extends ReadinessReview {
  items: ReadinessItem[];
}

export interface StoredReadinessEvaluation {
  id: string;
  organizationId: string;
  pilotId: string;
  readinessReviewId: string;
  evaluatorPersonId: string;
  snapshot: G3GateSnapshot;
  snapshotSha256: string;
  result: GateEvaluationResult;
  validity: 'VALID' | 'INVALIDATED' | 'SUPERSEDED';
  createdAt: string;
}

export interface ReadinessStore {
  findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null>;
  createPolicy(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    sourceCitation: string;
    sourceIssue: string | null;
    sourceIssueVerified: boolean;
    requiredSeats: string[];
    snapshotSha256: string;
    definitions: Array<ReadinessItemDefinition>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredReadinessPolicy>;
  freezePolicy(input: {
    organizationId: string;
    policyId: string;
    expectedRevision: number;
    snapshotSha256: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredReadinessPolicy | null>;
  findPolicy(organizationId: string, policyId: string): Promise<StoredReadinessPolicy | null>;
  listPolicies(organizationId: string, pilotId: string): Promise<StoredReadinessPolicy[]>;
  createReview(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    policyId: string;
    policyRevision: number;
    displayKey: string;
    binding: ReadinessBinding;
    snapshotSha256: string;
    items: Array<ReadinessItemInput & { id: string; definition: ReadinessItemDefinition }>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredReadinessReview>;
  findReview(organizationId: string, reviewId: string): Promise<StoredReadinessReview | null>;
  listReviews(organizationId: string, pilotId: string): Promise<StoredReadinessReview[]>;
  persistEvaluation(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    reviewId: string;
    expectedRevision: number;
    evaluatorPersonId: string;
    evaluatorSessionId: string;
    snapshot: G3GateSnapshot;
    snapshotSha256: string;
    result: GateEvaluationResult;
    readinessResult: ReadinessResult;
    gapOwners: Record<string, { seat: string; personId: string | null }>;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    review: StoredReadinessReview;
    evaluation: StoredReadinessEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  findEvaluation(
    organizationId: string,
    reviewId: string,
    evaluationId?: string,
  ): Promise<StoredReadinessEvaluation | null>;
  listGaps(organizationId: string, reviewId: string): Promise<StoredGap[]>;
  listGapWorkItems(organizationId: string, reviewId: string): Promise<StoredGapWorkItem[]>;
  issueArtifact(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    reviewId: string;
    passportId: string;
    containerId: string;
    envelopeId: string;
    runId: string | null;
    generatorVersion: string;
    content: Uint8Array;
    contentSha256: string;
    inputSnapshot: Record<string, unknown>;
    inputSnapshotSha256: string;
    approvalState: string;
    dataClassification: DataClassification;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredIssuedArtifact>;
  findArtifact(organizationId: string, reviewId: string): Promise<StoredIssuedArtifact | null>;
}

export const READINESS_STORE = Symbol('READINESS_STORE');
