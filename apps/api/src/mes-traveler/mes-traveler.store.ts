// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Mes0Visibility,
  Mes3ErpWorkOrderAssociation,
  Mes3ErpWorkOrderObservation,
  Mes3SupersessionDisposition,
  Mes3SupersessionDispositionKind,
  Mes3TravelerCardinality,
  Mes3TravelerDefinition,
  Mes3TravelerInstance,
  Mes3TravelerInstanceState,
  Mes3TravelerOperationDraft,
  Mes3TravelerRevision,
  Mes3TravelerRevisionBinding,
  Mes3TravelerRevisionState,
} from '@forgeops/shared';

export const MES_TRAVELER_STORE = Symbol('MES_TRAVELER_STORE');

export type MesTravelerDefinitionDetail = {
  definition: Mes3TravelerDefinition;
  revisions: Mes3TravelerRevision[];
};

export type MesTravelerInstanceDetail = {
  instance: Mes3TravelerInstance;
  currentBinding: Mes3TravelerRevisionBinding;
  boundRevision: Mes3TravelerRevision;
  erpAssociation: Mes3ErpWorkOrderAssociation | null;
  associatedObservation: Mes3ErpWorkOrderObservation | null;
  revisionBindings: Mes3TravelerRevisionBinding[];
  erpObservations: Mes3ErpWorkOrderObservation[];
  dispositions: Mes3SupersessionDisposition[];
};

export type MesTravelerDraftSeed = {
  id: string;
  originType: 'MES3' | 'BUILD_INITIATION';
  state: Mes3TravelerRevisionState;
  processFamily: string | null;
  processBaselineId: string | null;
  contentDigestSha256: string;
  operations: Mes3TravelerRevision['operations'];
};

type MutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export interface MesTravelerStore {
  findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null>;

  loadDraftSeed(organizationId: string, revisionId: string): Promise<MesTravelerDraftSeed | null>;

  createDraft(
    params: MutationContext & {
      projectId: string;
      definitionId: string;
      revisionId: string;
      displayId: string;
      processFamily: string;
      processBaselineId: string;
      contentDigestSha256: string;
      operations: readonly (Mes3TravelerOperationDraft & { id: string })[];
      visibility: Mes0Visibility;
    },
  ): Promise<{ definition: Mes3TravelerDefinition; revision: Mes3TravelerRevision }>;

  updateDraftRevision(
    params: MutationContext & {
      revisionId: string;
      processFamily?: string;
      processBaselineId?: string;
      visibility?: Mes0Visibility;
      operations?: readonly (Mes3TravelerOperationDraft & { id: string })[];
      contentDigestSha256: string;
      expectedContentDigestSha256?: string;
    },
  ): Promise<Mes3TravelerRevision | null>;

  releaseRevision(
    params: MutationContext & {
      revisionId: string;
      relationshipId: string;
      relationshipStateEventId: string;
      expectedContentDigestSha256: string;
    },
  ): Promise<Mes3TravelerRevision | null>;

  createSuccessorDraft(
    params: MutationContext & {
      predecessorRevisionId: string;
      newRevisionId: string;
      rationale: string;
      contentDigestSha256: string;
      operations: readonly (Mes3TravelerOperationDraft & { id: string })[];
    },
  ): Promise<{ predecessor: Mes3TravelerRevision; draft: Mes3TravelerRevision } | null>;

  instantiate(
    params: MutationContext & {
      revisionId: string;
      instanceId: string;
      bindingId: string;
      displayId: string;
      cardinality: Mes3TravelerCardinality;
      serializedUnitIdentityId: string;
      serializedUnitDisplayId: string;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes3TravelerInstance | null>;

  observeErp(
    params: MutationContext & {
      instanceId: string;
      observationId: string;
      adapterContractVersion: string;
      sourceShape: 'GENERIC' | 'EPICOR_SHAPED';
      sourceSystem: string;
      externalWorkOrderId: string;
      expectedObservedRevision: string | null;
      observedRevision: string | null;
      observedStatus: string | null;
      observedPartDisplayId: string | null;
      observedQuantity: number | null;
      observedQuantityUnit: string | null;
      observationTime: string;
      observationTimeSource: string;
      forgeopsCommittedAt: string;
      synchronizationStatus: string;
      adapterStatus: string;
      snapshotDigestSha256: string;
      correlationId: string;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes3ErpWorkOrderObservation | null>;

  associateErpObservation(
    params: MutationContext & {
      instanceId: string;
      observationId: string;
      associationId: string;
      expectedExternalWorkOrderId: string;
      expectedObservedRevision: string | null;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes3ErpWorkOrderAssociation | null>;

  recordDisposition(
    params: MutationContext & {
      instanceId: string;
      dispositionId: string;
      migrationBindingId: string | null;
      disposition: Mes3SupersessionDispositionKind;
      fromRevisionId: string;
      targetRevisionId: string | null;
      rationale: string;
      authorityRoleKeys: readonly string[];
      inputDigestSha256: string;
      contentDigestSha256: string;
      visibility: Mes0Visibility;
    },
  ): Promise<{
    disposition: Mes3SupersessionDisposition;
    migrationBinding: Mes3TravelerRevisionBinding | null;
  } | null>;

  loadDefinition(
    organizationId: string,
    definitionId: string,
  ): Promise<MesTravelerDefinitionDetail | null>;

  loadRevision(organizationId: string, revisionId: string): Promise<Mes3TravelerRevision | null>;

  loadErpObservation(
    organizationId: string,
    observationId: string,
  ): Promise<Mes3ErpWorkOrderObservation | null>;

  loadInstance(
    organizationId: string,
    instanceId: string,
  ): Promise<MesTravelerInstanceDetail | null>;

  listInstances(organizationId: string, projectId?: string): Promise<Mes3TravelerInstance[]>;

  assertReleasedRevisionState(
    organizationId: string,
    revisionId: string,
  ): Promise<Mes3TravelerRevisionState | null>;

  assertInstanceState(
    organizationId: string,
    instanceId: string,
  ): Promise<Mes3TravelerInstanceState | null>;
}
