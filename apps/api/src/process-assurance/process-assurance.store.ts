// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  ApplicabilityRule,
  ApplicationAnalogue,
  ApplicationAssumption,
  ApplicationCaseState,
  ApplicationCriticality,
  ApprovalDecision,
  AuthoritySeatKey,
  CharacterizationMethod,
  CharacterizationResult,
  CharacterizationSourcePath,
  ContainerCustodyEvent,
  Coupon,
  DataClassification,
  DoePlan,
  EquipmentConfiguration,
  EvidenceDomain,
  EvidenceType,
  EvidenceValidity,
  ExposureEvent,
  ExposureEventKind,
  FeasibilityClaim,
  FeasibilityLimit,
  FeasibilityOutcome,
  FeedstockContainer,
  FeedstockContainerStatus,
  FeedstockGenealogyEdge,
  FeedstockLot,
  FeedstockPassport,
  FeedstockProduct,
  FeedstockWaiver,
  FixturePin,
  G2GateSnapshot,
  GateEvaluationResult,
  GateSnapshot,
  GenealogyOperationType,
  IssuedArtifactKind,
  PinKind,
  PowderSample,
  ProcessAssuranceGapOrigin,
  ProcessAssuranceGapState,
  ProcessAssuranceValidity,
  ProcessConfiguration,
  ProcessEnvelope,
  ProcessEnvelopeState,
  ProcessParameter,
  PsdBasis,
  RunRecord,
  TestResult,
  TransferAssessment,
  TransferAssumption,
  TransferConclusion,
  TransferDomainComparison,
  TransferEvidenceItem,
  TransferEvaluationResult,
} from '@forgeops/shared';

export interface StoredPilot {
  id: string;
  organizationId: string;
  projectId: string;
  displayKey: string;
  dataClassification: 'SYNTHETIC' | 'APPROVED_NON_CONTROLLED';
  retentionMethod: string;
  currentManifestId: string | null;
  version: number;
}

export interface StoredMaterialIdentity {
  id: string;
  organizationId: string;
  identityKey: string;
  designationSystem: string;
  designation: string;
  gradeVariant: string | null;
  governingSpecFamily: string | null;
  governingSpecRevision: string;
  productForm: string | null;
  condition: string | null;
  manufacturingRoute: string | null;
  fieldClassifications: Record<string, string>;
  revision: number;
}

export interface StoredMatrix {
  id: string;
  organizationId: string;
  pilotId: string;
  version: number;
  reviewRevision: number;
  state: 'DRAFT' | 'IN_REVIEW' | 'RELEASED' | 'SUPERSEDED';
  ownerPersonId: string;
  firstReviewerPersonId: string | null;
  secondReviewerPersonId: string | null;
  rules: ApplicabilityRule[];
}

export interface StoredApproval {
  id: string;
  actorPersonId: string;
  actorSessionId: string | null;
  seat: AuthoritySeatKey | null;
  roleContext: string | null;
  decision: ApprovalDecision;
  targetRevision: number;
}

export interface StoredApplicationCase {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  displayKey: string;
  function: string;
  criticality: ApplicationCriticality;
  substrate: string;
  substrateCondition: string;
  geometryAccess: string;
  environment: string;
  requiredProperties: string;
  finishingInspection: string;
  assumptions: ApplicationAssumption[];
  analogues: ApplicationAnalogue[];
  requirementsBaselineRevisionId: string;
  state: ApplicationCaseState;
  revision: number;
  frozenSnapshot: Record<string, unknown> | null;
  frozenSnapshotSha256: string | null;
  frozenAt: string | null;
  frozenByPersonId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredDisposition {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  caseId: string;
  caseRevision: number;
  outcome: FeasibilityOutcome;
  analogueLinks: ApplicationAnalogue[];
  claims: FeasibilityClaim[];
  limits: FeasibilityLimit[];
  validity: ProcessAssuranceValidity;
  invalidationTriggers: string[];
  invalidationReason: string | null;
  invalidatedAt: string | null;
  gateEvaluationId: string;
  technicalApprovalEventId: string | null;
  productionReleaseState: 'NOT_AUTHORIZED';
  createdByPersonId: string;
  createdSessionId: string;
  createdAt: string;
}

export interface StoredGap {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  caseId: string | null;
  lotId?: string | null;
  containerId?: string | null;
  passportId?: string | null;
  transferAssessmentId?: string | null;
  envelopeId?: string | null;
  runId?: string | null;
  readinessReviewId?: string | null;
  qualificationPackageId?: string | null;
  dispositionId: string | null;
  gateEvaluationId: string | null;
  origin: ProcessAssuranceGapOrigin;
  domain: string | null;
  code: string;
  message: string;
  ownerSeat: AuthoritySeatKey;
  ownerPersonId: string | null;
  state: ProcessAssuranceGapState;
  createdAt: string;
}

export interface StoredGapWorkItem {
  id: string;
  organizationId: string;
  projectId: string;
  gapId: string;
  workItemId: string;
  workItemDisplayId: string;
  linkType: 'CLOSURE_ACTION';
  createdAt: string;
}

export interface StoredIssuedArtifact {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  caseId: string | null;
  dispositionId: string | null;
  passportId?: string | null;
  lotId?: string | null;
  containerId?: string | null;
  transferAssessmentId?: string | null;
  envelopeId?: string | null;
  runId?: string | null;
  readinessReviewId?: string | null;
  qualificationPackageId?: string | null;
  kind: IssuedArtifactKind;
  generatorVersion: string;
  content: Uint8Array;
  contentSha256: string;
  inputSnapshot: Record<string, unknown>;
  inputSnapshotSha256: string;
  approvalState: string;
  dataClassification: DataClassification;
  productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE';
  productionReleaseState: 'NOT_AUTHORIZED';
  createdAt: string;
}

export interface StoredBaselineRevision {
  id: string;
  organizationId: string;
  documentId: string;
  state: string;
  releasedAt: Date | null;
}

export interface StoredEvaluation {
  id: string;
  organizationId: string;
  pilotId: string;
  caseId: string | null;
  caseRevision: number | null;
  lotId?: string | null;
  containerId?: string | null;
  sampleId?: string | null;
  transferAssessmentId?: string | null;
  envelopeId?: string | null;
  runId?: string | null;
  readinessReviewId?: string | null;
  qualificationPackageId?: string | null;
  validity?: ProcessAssuranceValidity;
  matrixId: string | null;
  matrixVersion: number | null;
  manifestId: string | null;
  evaluatorPersonId: string;
  snapshot: GateSnapshot;
  snapshotSha256: string;
  result: GateEvaluationResult;
}

export interface ProcessAssuranceStore {
  findPilot(organizationId: string, pilotId: string): Promise<StoredPilot | null>;
  listPilots(organizationId: string, projectId: string): Promise<StoredPilot[]>;
  listMaterialIdentities(organizationId: string): Promise<StoredMaterialIdentity[]>;
  findMatrix(organizationId: string, matrixId: string): Promise<StoredMatrix | null>;
  findReleasedMatrix(organizationId: string, pilotId: string): Promise<StoredMatrix | null>;
  findReleasedBaseline(
    organizationId: string,
    revisionId: string,
  ): Promise<StoredBaselineRevision | null>;
  findNewerReleasedBaseline(
    organizationId: string,
    documentId: string,
    currentRevisionId: string,
  ): Promise<StoredBaselineRevision | null>;
  recordApproval(input: {
    id: string;
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string;
    seat?: AuthoritySeatKey | null;
    roleContext?: string | null;
    authenticationContext?: Record<string, unknown> | null;
    targetType: string;
    targetId: string;
    targetRevision: number;
    decision: ApprovalDecision;
    auditAction?: string;
    idempotencyKey?: string;
    requestFingerprint?: string;
    idempotencyScope?: string;
  }): Promise<StoredApproval>;
  listApprovals(
    organizationId: string,
    targetType: string,
    targetId: string,
    targetRevision: number,
  ): Promise<StoredApproval[]>;
  publishMatrix(input: {
    organizationId: string;
    pilotId: string;
    matrixId: string;
    actorPersonId: string;
    actorSessionId: string;
    firstReviewerPersonId: string;
    secondReviewerPersonId: string;
    publishedAt: Date;
  }): Promise<StoredMatrix>;
  upsertSeat(input: {
    id: string;
    organizationId: string;
    pilotId: string;
    seat: AuthoritySeatKey;
    holderPersonId: string;
    deputyPersonId: string;
    actorPersonId: string;
    actorSessionId: string;
  }): Promise<void>;
  findSeat(
    organizationId: string,
    pilotId: string,
    seat: AuthoritySeatKey,
  ): Promise<{ holderPersonId: string; deputyPersonId: string } | null>;
  createEvaluation(input: {
    id: string;
    organizationId: string;
    pilotId: string;
    caseId?: string | null;
    caseRevision?: number | null;
    matrixId: string | null;
    matrixVersion: number | null;
    manifestId: string | null;
    evaluatorPersonId: string;
    evaluatorSessionId: string;
    snapshot: GateSnapshot;
    snapshotSha256: string;
    result: GateEvaluationResult;
  }): Promise<StoredEvaluation>;
  findEvaluation(
    organizationId: string,
    pilotId: string,
    evaluationId: string,
  ): Promise<StoredEvaluation | null>;
  createCase(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    function: string;
    criticality: ApplicationCriticality;
    substrate: string;
    substrateCondition: string;
    geometryAccess: string;
    environment: string;
    requiredProperties: string;
    finishingInspection: string;
    assumptions: ApplicationAssumption[];
    analogues: ApplicationAnalogue[];
    requirementsBaselineRevisionId: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredApplicationCase>;
  updateCase(input: {
    organizationId: string;
    caseId: string;
    expectedRevision: number;
    changes: Partial<{
      displayKey: string;
      function: string;
      criticality: ApplicationCriticality;
      substrate: string;
      substrateCondition: string;
      geometryAccess: string;
      environment: string;
      requiredProperties: string;
      finishingInspection: string;
      assumptions: ApplicationAssumption[];
      analogues: ApplicationAnalogue[];
      requirementsBaselineRevisionId: string;
    }>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredApplicationCase>;
  freezeCase(input: {
    organizationId: string;
    caseId: string;
    expectedRevision: number;
    frozenSnapshot: Record<string, unknown>;
    frozenSnapshotSha256: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredApplicationCase>;
  invalidateCase(input: {
    organizationId: string;
    caseId: string;
    reason: string;
    triggers: string[];
    actorPersonId: string;
    actorSessionId: string;
  }): Promise<StoredApplicationCase>;
  findCase(organizationId: string, caseId: string): Promise<StoredApplicationCase | null>;
  listCases(
    organizationId: string,
    projectId: string,
    pilotId: string,
  ): Promise<StoredApplicationCase[]>;
  persistG0Result(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string;
    caseRevision: number;
    evaluation: {
      id: string;
      matrixId: string | null;
      matrixVersion: number | null;
      manifestId: string | null;
      evaluatorPersonId: string;
      evaluatorSessionId: string;
      snapshot: GateSnapshot;
      snapshotSha256: string;
      result: GateEvaluationResult;
    };
    persistGaps: boolean;
    gapOwnerPersonIds: Partial<Record<AuthoritySeatKey, string | null>>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  createDisposition(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string;
    caseRevision: number;
    outcome: FeasibilityOutcome;
    analogueLinks: ApplicationAnalogue[];
    claims: FeasibilityClaim[];
    limits: FeasibilityLimit[];
    invalidationTriggers: string[];
    gateEvaluationId: string;
    technicalApprovalEventId: string | null;
    actorPersonId: string;
    actorSessionId: string;
    actorRoleContext: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<StoredDisposition>;
  createHumanGap(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string;
    code: string;
    message: string;
    ownerSeat: AuthoritySeatKey;
    domain: string | null;
    ownerPersonId: string | null;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{ gap: StoredGap; workItem: StoredGapWorkItem }>;
  issueFeasibilityArtifact(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string;
    dispositionId: string;
    kind: IssuedArtifactKind;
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
  listDispositions(organizationId: string, caseId: string): Promise<StoredDisposition[]>;
  listGaps(organizationId: string, caseId: string): Promise<StoredGap[]>;
  listGapWorkItems(organizationId: string, caseId: string): Promise<StoredGapWorkItem[]>;
  listArtifacts(organizationId: string, caseId: string): Promise<StoredIssuedArtifact[]>;
  findArtifact(organizationId: string, artifactId: string): Promise<StoredIssuedArtifact | null>;
  findLatestEvaluationForCase(
    organizationId: string,
    caseId: string,
    caseRevision: number,
  ): Promise<StoredEvaluation | null>;
  findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null>;
  seedContract(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    manifestId: string;
    manifestVersion: number;
    manifestFormat: string;
    contentSha256: string;
    pins: FixturePin[];
    identities: StoredMaterialIdentity[];
    matrixId: string;
    matrixVersion: number;
    matrixOwnerPersonId: string;
    rules: ApplicabilityRule[];
  }): Promise<void>;
  listCharacterizationMethods(organizationId: string): Promise<CharacterizationMethod[]>;
  seedCharacterizationMethods(
    organizationId: string,
    methods: CharacterizationMethod[],
  ): Promise<void>;
  createProduct(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    designation: string;
    displayKey: string;
    supplierName: string;
    supplierSite: string;
    packaging: string;
    dataRights: string;
    isCandidate: boolean;
    isNewProduct: boolean;
    supplierChanged: boolean;
    manufacturingRouteChanged: boolean;
    fieldClassifications: Record<string, PinKind>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockProduct>;
  findProduct(organizationId: string, productId: string): Promise<FeedstockProduct | null>;
  listProducts(organizationId: string, pilotId: string): Promise<FeedstockProduct[]>;
  receiveLot(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    productId: string;
    displayKey: string;
    supplierLotCode: string;
    receivedAt: Date;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockLot>;
  findLot(organizationId: string, lotId: string): Promise<FeedstockLot | null>;
  listLots(organizationId: string, pilotId: string): Promise<FeedstockLot[]>;
  listGenealogyEdges(organizationId: string, lotId: string): Promise<FeedstockGenealogyEdge[]>;
  mintGenealogyLots(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    operationType: GenealogyOperationType;
    operationId: string;
    operationPayload: Record<string, unknown>;
    inputLotIds: string[];
    outputLots: Array<{
      id: string;
      productId: string;
      materialIdentityId: string;
      materialIdentityKey: string;
      displayKey: string;
      supplierLotCode: string;
      receivedAt: Date;
    }>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockLot[]>;
  createContainer(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string;
    displayKey: string;
    status: FeedstockContainerStatus;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockContainer>;
  findContainer(organizationId: string, containerId: string): Promise<FeedstockContainer | null>;
  listContainers(organizationId: string, pilotId: string): Promise<FeedstockContainer[]>;
  recordCustody(input: {
    eventId: string;
    organizationId: string;
    containerId: string;
    expectedRevision: number;
    custodyHolderPersonId: string;
    custodyLocation: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockContainer>;
  listCustodyEvents(organizationId: string, containerId: string): Promise<ContainerCustodyEvent[]>;
  recordExposure(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    containerId: string;
    kind: ExposureEventKind;
    occurredAt: Date;
    details: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<ExposureEvent>;
  listExposures(organizationId: string, containerId: string): Promise<ExposureEvent[]>;
  createSample(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    containerId: string;
    displayKey: string;
    representative: boolean;
    samplingEventAt: Date;
    methodId: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<PowderSample>;
  findSample(organizationId: string, sampleId: string): Promise<PowderSample | null>;
  listSamples(organizationId: string, containerId: string): Promise<PowderSample[]>;
  createCharacterizationResult(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    methodId: string;
    sampleId: string;
    domain: EvidenceDomain;
    evidenceType: EvidenceType;
    pinKind: PinKind;
    validity: EvidenceValidity;
    sourcePath: CharacterizationSourcePath;
    rawAssetSha256: string;
    instrumentId: string;
    laboratoryId: string;
    payload: Record<string, unknown>;
    basis: PsdBasis | null;
    units: string | null;
    confidence: number | null;
    reviewerPersonId: string | null;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<CharacterizationResult>;
  findResult(organizationId: string, resultId: string): Promise<CharacterizationResult | null>;
  listResults(organizationId: string, sampleId: string): Promise<CharacterizationResult[]>;
  persistG1Result(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string;
    containerId: string;
    sampleId: string | null;
    evaluation: {
      id: string;
      matrixId: string | null;
      matrixVersion: number | null;
      manifestId: string | null;
      evaluatorPersonId: string;
      evaluatorSessionId: string;
      snapshot: GateSnapshot;
      snapshotSha256: string;
      result: GateEvaluationResult;
    };
    persistGaps: boolean;
    gapOwnerPersonIds: Partial<Record<AuthoritySeatKey, string | null>>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  createWaiver(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string | null;
    containerId: string | null;
    sampleId: string | null;
    domain: EvidenceDomain;
    rationale: string;
    residualRisk: string;
    expiry: Date;
    reopeningTriggers: string[];
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<FeedstockWaiver>;
  issuePassport(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    productId: string;
    lotId: string;
    containerId: string;
    sampleId: string | null;
    evaluationId: string;
    displayKey: string;
    snapshot: Record<string, unknown>;
    snapshotSha256: string;
    artifactId: string;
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
  }): Promise<{ passport: FeedstockPassport; artifact: StoredIssuedArtifact }>;
  findPassport(organizationId: string, passportId: string): Promise<FeedstockPassport | null>;
  listPassports(organizationId: string, pilotId: string): Promise<FeedstockPassport[]>;
  listGapsForContainer(organizationId: string, containerId: string): Promise<StoredGap[]>;
  listGapWorkItemsForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredGapWorkItem[]>;
  findPassportArtifact(
    organizationId: string,
    passportId: string,
  ): Promise<StoredIssuedArtifact | null>;
  findLatestG1ForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredEvaluation | null>;
  findCurrentPassportedG1ForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredEvaluation | null>;
  createEquipmentConfiguration(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    cellId: string;
    machineId: string;
    gunId: string;
    nozzleId: string;
    nozzleRevision: string;
    feederId: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<EquipmentConfiguration>;
  findEquipmentConfiguration(
    organizationId: string,
    equipmentId: string,
  ): Promise<EquipmentConfiguration | null>;
  listEquipmentConfigurations(
    organizationId: string,
    pilotId: string,
  ): Promise<EquipmentConfiguration[]>;
  createProcessConfiguration(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    equipmentConfigurationId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    parameters: ProcessParameter[];
    copiedFromMaterialIdentityKey: string | null;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<ProcessConfiguration>;
  findProcessConfiguration(
    organizationId: string,
    configurationId: string,
  ): Promise<ProcessConfiguration | null>;
  listProcessConfigurations(
    organizationId: string,
    pilotId: string,
  ): Promise<ProcessConfiguration[]>;
  createRunRecord(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    equipmentConfigurationId: string;
    processConfigurationId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    containerId: string | null;
    displayKey: string;
    startedAt: Date;
    notes: string | null;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<RunRecord>;
  findRunRecord(organizationId: string, runId: string): Promise<RunRecord | null>;
  listRunRecords(organizationId: string, pilotId: string): Promise<RunRecord[]>;
  createCoupon(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    runId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    substrateNote: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<Coupon>;
  findCoupon(organizationId: string, couponId: string): Promise<Coupon | null>;
  listCouponsForRun(organizationId: string, runId: string): Promise<Coupon[]>;
  listCouponsForPilot(organizationId: string, pilotId: string): Promise<Coupon[]>;
  createTestResult(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    couponId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    methodKey: string;
    evidenceType: EvidenceType;
    pinKind: PinKind;
    response: string;
    measuredValue: string | null;
    unit: string | null;
    source: string | null;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<TestResult>;
  applyTestResultReview(input: {
    organizationId: string;
    resultId: string;
    approvalEventId: string;
    decision: ApprovalDecision;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<TestResult>;
  findTestResult(organizationId: string, resultId: string): Promise<TestResult | null>;
  listTestResultsForCoupon(organizationId: string, couponId: string): Promise<TestResult[]>;
  listTestResultsForPilot(organizationId: string, pilotId: string): Promise<TestResult[]>;
  createDoePlan(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    literatureOrModelOnly: boolean;
    notes: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<DoePlan>;
  listDoePlans(organizationId: string, pilotId: string): Promise<DoePlan[]>;
  createTransferAssessment(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    referenceMaterialIdentityId: string;
    referenceMaterialIdentityKey: string;
    referenceIdentityRevision: number;
    candidateMaterialIdentityId: string;
    candidateMaterialIdentityKey: string;
    candidateIdentityRevision: number;
    evidence: TransferEvidenceItem[];
    assumptions: TransferAssumption[];
    conclusion: TransferConclusion;
    domainComparisons: TransferDomainComparison[];
    generatedNarrative: string;
    quotedEvidenceTitles: string[];
    snapshotSha256: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<TransferAssessment>;
  findTransferAssessment(
    organizationId: string,
    assessmentId: string,
  ): Promise<TransferAssessment | null>;
  listTransferAssessments(organizationId: string, pilotId: string): Promise<TransferAssessment[]>;
  persistTransferEvaluation(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    transferAssessmentId: string;
    expectedRevision: number;
    conclusion: TransferConclusion;
    domainComparisons: TransferDomainComparison[];
    generatedNarrative: string;
    snapshotSha256: string;
    evaluationResult: TransferEvaluationResult;
    persistGaps: boolean;
    gapOwnerPersonIds: Partial<Record<AuthoritySeatKey, string | null>>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    assessment: TransferAssessment;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  applyTransferReview(input: {
    organizationId: string;
    transferAssessmentId: string;
    expectedRevision: number;
    approvalEventId: string;
    decision: ApprovalDecision;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<TransferAssessment>;
  createProcessEnvelope(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    equipmentConfigurationId: string;
    processConfigurationId: string;
    runId: string;
    state: ProcessEnvelopeState;
    couponIds: string[];
    testResultIds: string[];
    scope: string;
    empiricalBounds: ProcessParameter[];
    responses: string[];
    identifiedGaps: string[];
    allowedUse: string;
    snapshotSha256: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<ProcessEnvelope>;
  findProcessEnvelope(organizationId: string, envelopeId: string): Promise<ProcessEnvelope | null>;
  listProcessEnvelopes(organizationId: string, pilotId: string): Promise<ProcessEnvelope[]>;
  persistG2Result(input: {
    organizationId: string;
    projectId: string;
    pilotId: string;
    envelopeId: string;
    runId: string;
    evaluation: {
      id: string;
      matrixId: string | null;
      matrixVersion: number | null;
      manifestId: string | null;
      evaluatorPersonId: string;
      evaluatorSessionId: string;
      snapshot: G2GateSnapshot;
      snapshotSha256: string;
      result: GateEvaluationResult;
    };
    persistGaps: boolean;
    gapOwnerPersonIds: Partial<Record<AuthoritySeatKey, string | null>>;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }>;
  promoteProcessEnvelope(input: {
    organizationId: string;
    envelopeId: string;
    expectedRevision: number;
    targetState: ProcessEnvelopeState;
    snapshotSha256: string;
    gateEvaluationId: string;
    gateSnapshotSha256: string;
    actorPersonId: string;
    actorSessionId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }): Promise<ProcessEnvelope>;
  invalidateProcessEnvelope(input: {
    organizationId: string;
    envelopeId: string;
    reason: string;
    actorPersonId: string;
    actorSessionId: string;
  }): Promise<ProcessEnvelope>;
  issueTransferArtifact(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    transferAssessmentId: string;
    approvalEventId: string;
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
  issueProcessDecisionPacket(input: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    envelopeId: string;
    runId: string;
    evaluationId: string;
    gateSnapshotSha256: string;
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
  findTransferArtifact(
    organizationId: string,
    transferAssessmentId: string,
  ): Promise<StoredIssuedArtifact | null>;
  findEnvelopeArtifact(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredIssuedArtifact | null>;
  listGapsForTransfer(organizationId: string, transferAssessmentId: string): Promise<StoredGap[]>;
  listGapWorkItemsForTransfer(
    organizationId: string,
    transferAssessmentId: string,
  ): Promise<StoredGapWorkItem[]>;
  listGapsForEnvelope(organizationId: string, envelopeId: string): Promise<StoredGap[]>;
  listGapWorkItemsForEnvelope(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredGapWorkItem[]>;
  findLatestG2ForEnvelope(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredEvaluation | null>;
}

export const PROCESS_ASSURANCE_STORE = Symbol('PROCESS_ASSURANCE_STORE');
