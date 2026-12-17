// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  DataClassification,
  G4GateSnapshot,
  GateEvaluationResult,
  QualificationBinding,
  QualificationDeviation,
  QualificationEvidenceLink,
  QualificationPackage,
  QualificationPackageState,
  QualificationRequirement,
  QualificationRequirementInput,
  RequalificationTrigger,
  RequalificationTriggerInput,
} from '@forgeops/shared';

import type { StoredGap, StoredGapWorkItem, StoredIssuedArtifact } from './process-assurance.store';

export interface StoredQualificationPackage extends QualificationPackage {
  requirements: QualificationRequirement[];
  triggers: RequalificationTrigger[];
}

export interface StoredQualificationEvaluation {
  id: string;
  organizationId: string;
  pilotId: string;
  qualificationPackageId: string;
  evaluatorPersonId: string;
  snapshot: G4GateSnapshot;
  snapshotSha256: string;
  result: GateEvaluationResult;
  validity: 'VALID' | 'INVALIDATED' | 'SUPERSEDED';
  createdAt: string;
}

export interface QualificationStore {
  findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null>;
  createPackage(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    scope: string;
    limits: string[];
    approvalMethod: string;
    binding: QualificationBinding;
    requiredSeats: string[];
    snapshotSha256: string;
    powderQualificationState: QualificationPackageState;
    processQualificationState: QualificationPackageState;
    applicationQualificationState: QualificationPackageState;
    requirements: Array<
      QualificationRequirementInput & {
        id: string;
        ordinal: number;
        evidenceLinks: Array<QualificationEvidenceLink>;
        deviation: QualificationDeviation | null;
      }
    >;
    triggers: Array<RequalificationTriggerInput & { id: string }>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredQualificationPackage>;
  findPackage(
    organizationId: string,
    packageId: string,
  ): Promise<StoredQualificationPackage | null>;
  listPackages(organizationId: string, pilotId: string): Promise<StoredQualificationPackage[]>;
  approveDeviation(input: {
    organizationId: string;
    packageId: string;
    deviationId: string;
    expectedRevision: number;
    snapshotSha256: string;
    approvedByPersonId: string;
    approvalEventId: string;
  }): Promise<void>;
  persistEvaluation(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    packageId: string;
    expectedRevision: number;
    evaluatorPersonId: string;
    evaluatorSessionId: string;
    snapshot: G4GateSnapshot;
    snapshotSha256: string;
    result: GateEvaluationResult;
    packageState: QualificationPackageState;
    domainStates: {
      powder: QualificationPackageState;
      process: QualificationPackageState;
      application: QualificationPackageState;
    };
    gapOwners: Record<string, { seat: string; personId: string | null }>;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    package: StoredQualificationPackage;
    evaluation: StoredQualificationEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  findEvaluation(
    organizationId: string,
    packageId: string,
    evaluationId?: string,
  ): Promise<StoredQualificationEvaluation | null>;
  listGaps(organizationId: string, packageId: string): Promise<StoredGap[]>;
  listGapWorkItems(organizationId: string, packageId: string): Promise<StoredGapWorkItem[]>;
  issueArtifact(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    packageId: string;
    passportId: string;
    envelopeId: string;
    readinessReviewId: string;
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
  findArtifact(organizationId: string, packageId: string): Promise<StoredIssuedArtifact | null>;
}

export const QUALIFICATION_STORE = Symbol('QUALIFICATION_STORE');
