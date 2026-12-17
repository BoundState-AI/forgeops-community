// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { RetrievalAvailability, RetrievalRecordKind, RetrievalScope } from '@forgeops/shared';

export const AI_RETRIEVAL_STORE = Symbol('AI_RETRIEVAL_STORE');

export interface RetrievalCandidateRef {
  recordKind: RetrievalRecordKind;
  recordId: string;
  revisionId: string;
  revisionVersion: number;
  organizationId: string;
  permissionVersion: number;
  securityClassification: string;
  sourceVersion: string;
}

export interface RetrievalCatalog {
  availability: RetrievalAvailability;
  permissionVersion: number;
  refs: RetrievalCandidateRef[];
}

export interface RetrievalAuthorizedCandidate {
  recordKind: RetrievalRecordKind;
  recordId: string;
  revisionId: string;
  organizationId: string;
  displayId: string;
  title: string;
  text: string;
}

export interface RetrievalAuthorizedBatch {
  availability: RetrievalAvailability;
  candidates: RetrievalAuthorizedCandidate[];
}

export interface AiRetrievalStore {
  listCandidateRefs(params: {
    organizationId: string;
    kinds: readonly RetrievalRecordKind[];
    scope: RetrievalScope;
    candidateLimit: number;
    includeControlled: boolean;
    workAssigneePersonId?: string;
  }): Promise<RetrievalCatalog>;

  fetchAuthorized(params: {
    organizationId: string;
    permissionVersion: number;
    refs: readonly RetrievalCandidateRef[];
  }): Promise<RetrievalAuthorizedBatch>;
}
