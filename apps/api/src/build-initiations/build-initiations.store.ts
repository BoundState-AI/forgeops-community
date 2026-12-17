// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  BuildCompletenessReport,
  BuildInitiationCreateRequest,
  BuildInitiationDraft,
  BuildInitiationReleaseReceipt,
  BuildInitiationReleaseRequest,
  BuildInitiationStepUpdateRequest,
} from '@forgeops/shared';

export const BUILD_INITIATIONS_STORE = Symbol('BUILD_INITIATIONS_STORE');

export interface BuildInitiationMutationContext {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
}

export interface CreateBuildInitiationInput extends BuildInitiationMutationContext {
  buildInitiationId: string;
  request: BuildInitiationCreateRequest;
}

export interface UpdateBuildInitiationStepInput extends BuildInitiationMutationContext {
  buildInitiationId: string;
  request: BuildInitiationStepUpdateRequest;
}

export type UpdateBuildInitiationStepResult =
  | { status: 'UPDATED'; draft: BuildInitiationDraft }
  | { status: 'NOT_FOUND' }
  | { status: 'VERSION_CONFLICT'; currentVersion: number }
  | { status: 'NOT_DRAFT' };

export interface ReleaseBuildInitiationInput extends BuildInitiationMutationContext {
  buildInitiationId: string;
  request: BuildInitiationReleaseRequest;
}

export type ReleaseBuildInitiationResult =
  | { status: 'RELEASED'; receipt: BuildInitiationReleaseReceipt }
  | { status: 'NOT_FOUND' }
  | { status: 'NOT_DRAFT' }
  | { status: 'PROJECT_CONFLICT' }
  | { status: 'VERSION_CONFLICT'; currentVersion: number }
  | { status: 'NOT_READY'; report: BuildCompletenessReport }
  | {
      status: 'DIGEST_MISMATCH';
      digest: 'DRAFT' | 'VALIDATION' | 'ACKNOWLEDGED_UNKNOWNS';
    }
  | { status: 'IDEMPOTENCY_MISMATCH' }
  | { status: 'IDEMPOTENCY_INCOMPLETE' };

export interface BuildInitiationReferenceAvailabilityInput {
  organizationId: string;
  programId: string;
  personIds: readonly string[];
}

export interface BuildInitiationReferenceAvailability {
  programAvailable: boolean;
  availablePersonIds: readonly string[];
}

export interface BuildInitiationsStore {
  list(organizationId: string): Promise<BuildInitiationDraft[]>;
  get(organizationId: string, buildInitiationId: string): Promise<BuildInitiationDraft | null>;
  getReleaseReceipt(
    organizationId: string,
    buildInitiationId: string,
  ): Promise<BuildInitiationReleaseReceipt | null>;
  getReferenceAvailability(
    input: BuildInitiationReferenceAvailabilityInput,
  ): Promise<BuildInitiationReferenceAvailability>;
  /** Returns null when the requested program is missing or belongs to another organization. */
  create(input: CreateBuildInitiationInput): Promise<BuildInitiationDraft | null>;
  /** Missing and cross-tenant identifiers are deliberately indistinguishable. */
  updateStep(input: UpdateBuildInitiationStepInput): Promise<UpdateBuildInitiationStepResult>;
  /**
   * Atomically re-evaluates readiness, persists the five downstream bindings,
   * releases the initiation, and records audit/idempotency state.
   */
  release(input: ReleaseBuildInitiationInput): Promise<ReleaseBuildInitiationResult>;
}
