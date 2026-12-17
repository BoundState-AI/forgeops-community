// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  buildG2SnapshotFromRecords,
  evaluateArtifactEligibility,
  evaluateEnvelopePromotion,
  evaluateG2,
  evaluateTransferAssessment,
  mergeG2Evaluation,
} from '@forgeops/policy';
import {
  CreateCouponRequestSchema,
  CreateDoePlanRequestSchema,
  CreateEquipmentConfigurationRequestSchema,
  CreateProcessConfigurationRequestSchema,
  CreateProcessEnvelopeRequestSchema,
  CreateRunRecordRequestSchema,
  CreateTestResultRequestSchema,
  CreateTransferAssessmentRequestSchema,
  EvaluateProcessG2RequestSchema,
  EvaluateTransferRequestSchema,
  G2GateSnapshotSchema,
  IssueProcessDecisionPacketRequestSchema,
  IssueTransferExportRequestSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  PROCESS_DECISION_PACKET_GENERATOR_VERSION,
  ProcessAssuranceIdempotencyKeySchema,
  ProcessEnvelopeDetailSchema,
  PromoteProcessEnvelopeRequestSchema,
  ReviewTestResultRequestSchema,
  ReviewTransferAssessmentRequestSchema,
  TRANSFER_GENERATOR_VERSION,
  TransferAssessmentDetailSchema,
  generatedNarrativeContainsBannedPhrase,
  hashCanonicalJson,
  isGroundedProcessValue,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type CreateCouponRequest,
  type CreateDoePlanRequest,
  type CreateEquipmentConfigurationRequest,
  type CreateProcessConfigurationRequest,
  type CreateProcessEnvelopeRequest,
  type CreateRunRecordRequest,
  type CreateTestResultRequest,
  type CreateTransferAssessmentRequest,
  type Coupon,
  type DoePlan,
  type EquipmentConfiguration,
  type EvaluateProcessG2Request,
  type EvaluateTransferRequest,
  type IssueProcessDecisionPacketRequest,
  type IssueTransferExportRequest,
  type ProcessAssuranceProcessWorkbench,
  type ProcessConfiguration,
  type ProcessEnvelope,
  type ProcessEnvelopeDetail,
  type PromoteProcessEnvelopeRequest,
  type ReviewTestResultRequest,
  type ReviewTransferAssessmentRequest,
  type RunRecord,
  type TestResult,
  type TransferAssessment,
  type TransferAssessmentDetail,
  type TransferEvidenceItem,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import {
  PROCESS_ASSURANCE_STORE,
  type ProcessAssuranceStore,
  type StoredIssuedArtifact,
  type StoredPilot,
} from './process-assurance.store';

@Injectable()
export class ProcessEvidenceService {
  constructor(
    @Inject(PROCESS_ASSURANCE_STORE)
    private readonly store: ProcessAssuranceStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
  ) {}

  async readWorkbench(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<ProcessAssuranceProcessWorkbench> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.process.read',
      resource: { organizationId: principal.organizationId },
    });
    await this.requirePilot(principal, projectId, pilotId);
    const [
      equipment,
      processConfigurations,
      runs,
      coupons,
      testResults,
      doePlans,
      transfers,
      envelopes,
    ] = await Promise.all([
      this.store.listEquipmentConfigurations(principal.organizationId, pilotId),
      this.store.listProcessConfigurations(principal.organizationId, pilotId),
      this.store.listRunRecords(principal.organizationId, pilotId),
      this.store.listCouponsForPilot(principal.organizationId, pilotId),
      this.store.listTestResultsForPilot(principal.organizationId, pilotId),
      this.store.listDoePlans(principal.organizationId, pilotId),
      this.store.listTransferAssessments(principal.organizationId, pilotId),
      this.store.listProcessEnvelopes(principal.organizationId, pilotId),
    ]);
    return {
      equipment,
      processConfigurations,
      runs,
      coupons,
      testResults,
      doePlans,
      transfers,
      envelopes,
    };
  }

  async createEquipment(
    principal: AuthenticatedPrincipal,
    request: CreateEquipmentConfigurationRequest,
    idempotencyKey: string,
  ): Promise<EquipmentConfiguration> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateEquipmentConfigurationRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    return this.store.createEquipmentConfiguration({
      id: uuidv7(),
      organizationId: principal.organizationId,
      ...parsed,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createProcessConfiguration(
    principal: AuthenticatedPrincipal,
    request: CreateProcessConfigurationRequest,
    idempotencyKey: string,
  ): Promise<ProcessConfiguration> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateProcessConfigurationRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const identity = identities.find((item) => item.id === parsed.materialIdentityId);
    if (!identity) {
      throw new ForgeOpsError('NOT_FOUND', 'The material identity is unavailable.');
    }
    const hasGroundedParameters = parsed.parameters.some((parameter) =>
      isGroundedProcessValue(parameter.value),
    );
    if (
      (hasGroundedParameters && parsed.copiedFromMaterialIdentityKey !== identity.identityKey) ||
      (parsed.copiedFromMaterialIdentityKey !== null &&
        parsed.copiedFromMaterialIdentityKey !== identity.identityKey)
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'Grounded process parameters require explicit same-MaterialIdentity provenance and cannot be copied across identities.',
      );
    }
    const equipment = await this.store.findEquipmentConfiguration(
      principal.organizationId,
      parsed.equipmentConfigurationId,
    );
    if (!equipment || equipment.pilotId !== parsed.pilotId) {
      throw new ForgeOpsError('NOT_FOUND', 'The equipment configuration is unavailable.');
    }
    return this.store.createProcessConfiguration({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      equipmentConfigurationId: parsed.equipmentConfigurationId,
      materialIdentityId: identity.id,
      materialIdentityKey: identity.identityKey,
      displayKey: parsed.displayKey,
      parameters: parsed.parameters,
      copiedFromMaterialIdentityKey: parsed.copiedFromMaterialIdentityKey,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createRun(
    principal: AuthenticatedPrincipal,
    request: CreateRunRecordRequest,
    idempotencyKey: string,
  ): Promise<RunRecord> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateRunRecordRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const identity = identities.find((item) => item.id === parsed.materialIdentityId);
    if (!identity) {
      throw new ForgeOpsError('NOT_FOUND', 'The material identity is unavailable.');
    }
    const processConfiguration = await this.store.findProcessConfiguration(
      principal.organizationId,
      parsed.processConfigurationId,
    );
    if (
      !processConfiguration ||
      processConfiguration.materialIdentityId !== identity.id ||
      processConfiguration.materialIdentityKey !== identity.identityKey
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'A run cannot bind a process configuration from a different MaterialIdentity key.',
      );
    }
    const equipment = await this.store.findEquipmentConfiguration(
      principal.organizationId,
      parsed.equipmentConfigurationId,
    );
    if (
      !equipment ||
      equipment.projectId !== parsed.projectId ||
      equipment.pilotId !== parsed.pilotId ||
      equipment.validity !== 'VALID' ||
      processConfiguration.projectId !== parsed.projectId ||
      processConfiguration.pilotId !== parsed.pilotId ||
      processConfiguration.validity !== 'VALID' ||
      processConfiguration.equipmentConfigurationId !== parsed.equipmentConfigurationId
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'A run requires current equipment and process configurations bound to the same project and pilot.',
      );
    }
    if (parsed.containerId) {
      const container = await this.store.findContainer(
        principal.organizationId,
        parsed.containerId,
      );
      const lot = container
        ? await this.store.findLot(principal.organizationId, container.lotId)
        : null;
      if (
        !container ||
        !lot ||
        container.projectId !== parsed.projectId ||
        container.pilotId !== parsed.pilotId ||
        lot.materialIdentityKey !== identity.identityKey
      ) {
        throw new ForgeOpsError(
          'EQUIVALENCE_REFUSED',
          'A run container must belong to the same project, pilot, and MaterialIdentity.',
        );
      }
    }
    return this.store.createRunRecord({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      equipmentConfigurationId: parsed.equipmentConfigurationId,
      processConfigurationId: parsed.processConfigurationId,
      materialIdentityId: identity.id,
      materialIdentityKey: identity.identityKey,
      containerId: parsed.containerId,
      displayKey: parsed.displayKey,
      startedAt: new Date(parsed.startedAt),
      notes: parsed.notes,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createCoupon(
    principal: AuthenticatedPrincipal,
    request: CreateCouponRequest,
    idempotencyKey: string,
  ): Promise<Coupon> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateCouponRequestSchema.parse(request);
    const run = await this.requireRun(principal, parsed.runId);
    return this.store.createCoupon({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: run.projectId,
      pilotId: run.pilotId,
      runId: run.id,
      materialIdentityId: run.materialIdentityId,
      materialIdentityKey: run.materialIdentityKey,
      displayKey: parsed.displayKey,
      substrateNote: parsed.substrateNote,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createTestResult(
    principal: AuthenticatedPrincipal,
    request: CreateTestResultRequest,
    idempotencyKey: string,
  ): Promise<TestResult> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateTestResultRequestSchema.parse(request);
    const coupon = await this.requireCoupon(principal, parsed.couponId);
    return this.store.createTestResult({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: coupon.projectId,
      pilotId: coupon.pilotId,
      couponId: coupon.id,
      materialIdentityId: coupon.materialIdentityId,
      materialIdentityKey: coupon.materialIdentityKey,
      displayKey: parsed.displayKey,
      methodKey: parsed.methodKey,
      evidenceType: parsed.evidenceType,
      pinKind: parsed.pinKind,
      response: parsed.response,
      measuredValue: parsed.measuredValue,
      unit: parsed.unit,
      source: parsed.source,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async reviewTestResult(
    principal: AuthenticatedPrincipal,
    resultId: string,
    request: ReviewTestResultRequest,
    idempotencyKey: string,
  ): Promise<TestResult> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ReviewTestResultRequestSchema.parse(request);
    const result = await this.requireTestResult(principal, resultId);
    await this.requireActorSeat(principal, result.pilotId, 'TECHNICAL');
    if (result.validity !== 'PENDING_REVIEW') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Only a pending test result can receive a review decision.',
      );
    }
    if (result.createdByPersonId === principal.personId) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'A test result requires review by a person independent of its creator.',
      );
    }
    const approval = await this.store.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      seat: 'TECHNICAL',
      targetType: 'TestResult',
      targetId: result.id,
      targetRevision: 1,
      decision: parsed.decision,
      auditAction: 'processAssurance.process.test.review',
    });
    return this.store.applyTestResultReview({
      organizationId: principal.organizationId,
      resultId: result.id,
      approvalEventId: approval.id,
      decision: parsed.decision,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createDoePlan(
    principal: AuthenticatedPrincipal,
    request: CreateDoePlanRequest,
    idempotencyKey: string,
  ): Promise<DoePlan> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateDoePlanRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const identity = identities.find((item) => item.id === parsed.materialIdentityId);
    if (!identity) {
      throw new ForgeOpsError('NOT_FOUND', 'The material identity is unavailable.');
    }
    return this.store.createDoePlan({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      materialIdentityId: identity.id,
      materialIdentityKey: identity.identityKey,
      displayKey: parsed.displayKey,
      literatureOrModelOnly: parsed.literatureOrModelOnly,
      notes: parsed.notes,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async createTransfer(
    principal: AuthenticatedPrincipal,
    request: CreateTransferAssessmentRequest,
    idempotencyKey: string,
  ): Promise<TransferAssessmentDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.transfer.manage',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateTransferAssessmentRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const reference = identities.find((item) => item.id === parsed.referenceMaterialIdentityId);
    const candidate = identities.find((item) => item.id === parsed.candidateMaterialIdentityId);
    if (!reference || !candidate) {
      throw new ForgeOpsError('NOT_FOUND', 'Both transfer identities must exist in this tenant.');
    }
    if (reference.identityKey === candidate.identityKey) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'A transfer assessment requires two distinct MaterialIdentity keys.',
      );
    }
    const evidence = await this.resolveTransferEvidence(
      principal,
      parsed.projectId,
      parsed.pilotId,
      reference,
      candidate,
      parsed.evidence,
    );
    const evaluated = evaluateTransferAssessment({
      referenceMaterialIdentityKey: reference.identityKey,
      candidateMaterialIdentityKey: candidate.identityKey,
      referenceDesignation: reference.designation,
      candidateDesignation: candidate.designation,
      evidence,
      assumptions: parsed.assumptions,
    });
    const transferSnapshot = {
      referenceMaterialIdentityKey: reference.identityKey,
      candidateMaterialIdentityKey: candidate.identityKey,
      referenceDesignation: reference.designation,
      candidateDesignation: candidate.designation,
      referenceIdentityRevision: reference.revision,
      candidateIdentityRevision: candidate.revision,
      referenceIdentity: reference,
      candidateIdentity: candidate,
      evidence,
      assumptions: parsed.assumptions,
    };
    const banned = generatedNarrativeContainsBannedPhrase(
      evaluated.generatedNarrative,
      evidence.filter((item) => item.quotedTitle).map((item) => item.title),
    );
    if (banned) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'Generated transfer narrative contained a banned phrase.',
        { phrase: banned },
      );
    }
    const created = await this.store.createTransferAssessment({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      displayKey: parsed.displayKey,
      referenceMaterialIdentityId: reference.id,
      referenceMaterialIdentityKey: reference.identityKey,
      referenceIdentityRevision: reference.revision,
      candidateMaterialIdentityId: candidate.id,
      candidateMaterialIdentityKey: candidate.identityKey,
      candidateIdentityRevision: candidate.revision,
      evidence,
      assumptions: parsed.assumptions,
      conclusion: evaluated.conclusion,
      domainComparisons: evaluated.domainComparisons,
      generatedNarrative: evaluated.generatedNarrative,
      quotedEvidenceTitles: evidence.filter((item) => item.quotedTitle).map((item) => item.title),
      snapshotSha256: hashCanonicalJson(transferSnapshot),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readTransfer(principal, created.id);
  }

  async evaluateTransfer(
    principal: AuthenticatedPrincipal,
    assessmentId: string,
    request: EvaluateTransferRequest,
    idempotencyKey: string,
  ): Promise<TransferAssessmentDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = EvaluateTransferRequestSchema.parse(request);
    const assessment = await this.requireTransfer(principal, assessmentId);
    if (assessment.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Transfer assessment revision does not match.');
    }
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const reference = identities.find((item) => item.id === assessment.referenceMaterialIdentityId);
    const candidate = identities.find((item) => item.id === assessment.candidateMaterialIdentityId);
    if (!reference || !candidate) {
      throw new ForgeOpsError('NOT_FOUND', 'The transfer identities are unavailable.');
    }
    const evidence = await this.resolveTransferEvidence(
      principal,
      assessment.projectId,
      assessment.pilotId,
      reference,
      candidate,
      assessment.evidence,
    );
    if (hashCanonicalJson(evidence) !== hashCanonicalJson(assessment.evidence)) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'A bound transfer evidence record changed; create a new assessment revision.',
      );
    }
    const evaluated = evaluateTransferAssessment({
      referenceMaterialIdentityKey: reference.identityKey,
      candidateMaterialIdentityKey: candidate.identityKey,
      referenceDesignation: reference.designation,
      candidateDesignation: candidate.designation,
      evidence,
      assumptions: assessment.assumptions,
    });
    if (
      reference.revision !== assessment.referenceIdentityRevision ||
      candidate.revision !== assessment.candidateIdentityRevision
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The transfer assessment is stale because a bound MaterialIdentity revision changed.',
      );
    }
    const transferSnapshot = {
      referenceMaterialIdentityKey: reference.identityKey,
      candidateMaterialIdentityKey: candidate.identityKey,
      referenceDesignation: reference.designation,
      candidateDesignation: candidate.designation,
      referenceIdentityRevision: reference.revision,
      candidateIdentityRevision: candidate.revision,
      referenceIdentity: reference,
      candidateIdentity: candidate,
      evidence,
      assumptions: assessment.assumptions,
    };
    const seats = await this.seatMap(principal.organizationId, assessment.pilotId);
    await this.store.persistTransferEvaluation({
      organizationId: principal.organizationId,
      projectId: assessment.projectId,
      pilotId: assessment.pilotId,
      transferAssessmentId: assessment.id,
      expectedRevision: parsed.expectedRevision,
      conclusion: evaluated.conclusion,
      domainComparisons: evaluated.domainComparisons,
      generatedNarrative: evaluated.generatedNarrative,
      snapshotSha256: hashCanonicalJson(transferSnapshot),
      evaluationResult: evaluated,
      persistGaps: parsed.persistGaps,
      gapOwnerPersonIds: Object.fromEntries(seats),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readTransfer(principal, assessment.id);
  }

  async reviewTransfer(
    principal: AuthenticatedPrincipal,
    assessmentId: string,
    request: ReviewTransferAssessmentRequest,
    idempotencyKey: string,
  ): Promise<TransferAssessmentDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.transfer.manage',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ReviewTransferAssessmentRequestSchema.parse(request);
    const assessment = await this.requireTransfer(principal, assessmentId);
    if (assessment.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Transfer assessment revision does not match.');
    }
    if (
      !assessment.evaluationResult ||
      !assessment.evaluatedAt ||
      assessment.validity !== 'VALID'
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'A current deterministic transfer evaluation is required before human review.',
      );
    }
    if (assessment.createdByPersonId === principal.personId) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'A transfer assessment requires review by a person independent of its creator.',
      );
    }
    await this.requireActorSeat(principal, assessment.pilotId, 'TECHNICAL');
    const approval = await this.store.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      seat: 'TECHNICAL',
      targetType: 'TransferAssessment',
      targetId: assessment.id,
      targetRevision: assessment.revision,
      decision: parsed.decision,
      auditAction: 'processAssurance.transfer.review',
    });
    await this.store.applyTransferReview({
      organizationId: principal.organizationId,
      transferAssessmentId: assessment.id,
      expectedRevision: parsed.expectedRevision,
      approvalEventId: approval.id,
      decision: parsed.decision,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readTransfer(principal, assessment.id);
  }

  async createEnvelope(
    principal: AuthenticatedPrincipal,
    request: CreateProcessEnvelopeRequest,
    idempotencyKey: string,
  ): Promise<ProcessEnvelopeDetail> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateProcessEnvelopeRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const identity = identities.find((item) => item.id === parsed.materialIdentityId);
    if (!identity) {
      throw new ForgeOpsError('NOT_FOUND', 'The material identity is unavailable.');
    }
    const processConfiguration = await this.store.findProcessConfiguration(
      principal.organizationId,
      parsed.processConfigurationId,
    );
    if (
      !processConfiguration ||
      processConfiguration.materialIdentityKey !== identity.identityKey
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'An envelope cannot bind a process configuration from a different MaterialIdentity key.',
      );
    }
    const equipment = await this.store.findEquipmentConfiguration(
      principal.organizationId,
      parsed.equipmentConfigurationId,
    );
    const run = await this.store.findRunRecord(principal.organizationId, parsed.runId);
    if (
      !equipment ||
      equipment.projectId !== parsed.projectId ||
      equipment.pilotId !== parsed.pilotId ||
      equipment.validity !== 'VALID' ||
      processConfiguration.projectId !== parsed.projectId ||
      processConfiguration.pilotId !== parsed.pilotId ||
      processConfiguration.validity !== 'VALID' ||
      processConfiguration.equipmentConfigurationId !== equipment.id ||
      !run ||
      run.projectId !== parsed.projectId ||
      run.pilotId !== parsed.pilotId ||
      run.materialIdentityId !== identity.id ||
      run.materialIdentityKey !== identity.identityKey ||
      run.equipmentConfigurationId !== equipment.id ||
      run.processConfigurationId !== processConfiguration.id ||
      run.validity !== 'VALID'
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'An envelope requires current equipment, process, and run bindings in the same project and pilot.',
      );
    }
    const coupons = await Promise.all(
      parsed.couponIds.map((couponId) => this.store.findCoupon(principal.organizationId, couponId)),
    );
    if (
      coupons.some(
        (coupon) =>
          !coupon ||
          coupon.projectId !== parsed.projectId ||
          coupon.pilotId !== parsed.pilotId ||
          coupon.materialIdentityId !== identity.id ||
          coupon.materialIdentityKey !== identity.identityKey ||
          coupon.runId !== run.id,
      )
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'Every envelope coupon must belong to the bound run and MaterialIdentity.',
      );
    }
    const tests = await Promise.all(
      parsed.testResultIds.map((resultId) =>
        this.store.findTestResult(principal.organizationId, resultId),
      ),
    );
    const couponIds = new Set(parsed.couponIds);
    if (
      tests.some(
        (test) =>
          !test ||
          test.projectId !== parsed.projectId ||
          test.pilotId !== parsed.pilotId ||
          test.materialIdentityId !== identity.id ||
          test.materialIdentityKey !== identity.identityKey ||
          !couponIds.has(test.couponId),
      )
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'Every envelope test result must belong to a listed coupon and the bound MaterialIdentity.',
      );
    }
    const promotion = evaluateEnvelopePromotion({
      from: null,
      to: parsed.claimedState,
      couponCount: parsed.couponIds.length,
      g2Status: null,
      safetySeatOccupied:
        (await this.store.findSeat(principal.organizationId, parsed.pilotId, 'SAFETY')) !== null,
      empiricalOrCouponAnchorsPresent: parsed.testResultIds.length > 0,
      literatureOrModelOnly: false,
      doePlanOnly: false,
    });
    if (promotion.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The requested envelope state is not allowed from the supplied coupons and anchors.',
        { reason: promotion.effect === 'DENY' ? promotion.reason : 'denied' },
      );
    }
    const created = await this.store.createProcessEnvelope({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      displayKey: parsed.displayKey,
      materialIdentityId: identity.id,
      materialIdentityKey: identity.identityKey,
      equipmentConfigurationId: parsed.equipmentConfigurationId,
      processConfigurationId: parsed.processConfigurationId,
      runId: parsed.runId,
      state: parsed.claimedState,
      couponIds: parsed.couponIds,
      testResultIds: parsed.testResultIds,
      scope: parsed.scope,
      empiricalBounds: parsed.empiricalBounds,
      responses: parsed.responses,
      identifiedGaps: parsed.identifiedGaps,
      allowedUse: parsed.allowedUse,
      snapshotSha256: hashCanonicalJson(parsed),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readEnvelope(principal, created.id);
  }

  async evaluateG2(
    principal: AuthenticatedPrincipal,
    request: EvaluateProcessG2Request,
    idempotencyKey: string,
  ): Promise<ProcessEnvelopeDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = EvaluateProcessG2RequestSchema.parse(request);
    const envelope = await this.requireEnvelope(principal, parsed.envelopeId);
    if (envelope.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Envelope revision does not match.');
    }
    const targetState = parsed.targetState ?? envelope.state;
    if (
      targetState !== envelope.state &&
      !(envelope.state === 'OBSERVED_POINT' && targetState === 'DEVELOPMENT_REGION')
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'G2 may evaluate only the current envelope state or its next authorized development state.',
      );
    }
    const built = await this.buildEnvelopeG2(principal, envelope, targetState);
    const evaluated = mergeG2Evaluation(
      evaluateG2({ snapshot: built.snapshot }),
      built.builderGaps,
    );
    const seats = await this.seatMap(principal.organizationId, envelope.pilotId);
    await this.store.persistG2Result({
      organizationId: principal.organizationId,
      projectId: envelope.projectId,
      pilotId: envelope.pilotId,
      envelopeId: envelope.id,
      runId: envelope.runId,
      evaluation: {
        id: uuidv7(),
        matrixId: null,
        matrixVersion: null,
        manifestId: null,
        evaluatorPersonId: principal.personId,
        evaluatorSessionId: this.requireSession(principal),
        snapshot: built.snapshot,
        snapshotSha256: hashCanonicalJson(built.snapshot),
        result: evaluated,
      },
      persistGaps: parsed.persistGaps,
      gapOwnerPersonIds: Object.fromEntries(seats),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readEnvelope(principal, envelope.id);
  }

  async promoteEnvelope(
    principal: AuthenticatedPrincipal,
    envelopeId: string,
    request: PromoteProcessEnvelopeRequest,
    idempotencyKey: string,
  ): Promise<ProcessEnvelopeDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.envelope.promote',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = PromoteProcessEnvelopeRequestSchema.parse(request);
    const envelope = await this.requireEnvelope(principal, envelopeId);
    if (envelope.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Envelope revision does not match.');
    }
    const g2 = await this.store.findLatestG2ForEnvelope(principal.organizationId, envelope.id);
    const live = await this.buildEnvelopeG2(principal, envelope, parsed.targetState);
    const liveResult = mergeG2Evaluation(evaluateG2({ snapshot: live.snapshot }), live.builderGaps);
    if (
      !g2 ||
      envelope.gateEvaluationId !== g2.id ||
      g2.envelopeId !== envelope.id ||
      g2.runId !== envelope.runId ||
      g2.validity !== 'VALID' ||
      g2.snapshotSha256 !== hashCanonicalJson(live.snapshot) ||
      hashCanonicalJson(g2.result) !== hashCanonicalJson(liveResult)
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'Envelope promotion requires the current live, revision-bound G2 evaluation for the target state.',
      );
    }
    const safety = await this.store.findSeat(principal.organizationId, envelope.pilotId, 'SAFETY');
    const decision = evaluateEnvelopePromotion({
      from: envelope.state,
      to: parsed.targetState,
      couponCount: envelope.couponIds.length,
      g2Status: g2?.result.status ?? null,
      safetySeatOccupied: safety !== null,
      empiricalOrCouponAnchorsPresent: envelope.testResultIds.length > 0,
      literatureOrModelOnly: false,
      doePlanOnly: false,
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('GATE_FAILED', 'Envelope promotion is not allowed.', {
        reason: decision.effect === 'DENY' ? decision.reason : 'denied',
      });
    }
    await this.store.promoteProcessEnvelope({
      organizationId: principal.organizationId,
      envelopeId: envelope.id,
      expectedRevision: parsed.expectedRevision,
      targetState: parsed.targetState,
      snapshotSha256: hashCanonicalJson({
        materialIdentityKey: envelope.materialIdentityKey,
        equipmentConfigurationId: envelope.equipmentConfigurationId,
        processConfigurationId: envelope.processConfigurationId,
        runId: envelope.runId,
        couponIds: envelope.couponIds,
        testResultIds: envelope.testResultIds,
        state: parsed.targetState,
        scope: envelope.scope,
        empiricalBounds: envelope.empiricalBounds,
        responses: envelope.responses,
        identifiedGaps: envelope.identifiedGaps,
        allowedUse: envelope.allowedUse,
      }),
      gateEvaluationId: g2.id,
      gateSnapshotSha256: g2.snapshotSha256,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readEnvelope(principal, envelope.id);
  }

  async issueTransferExport(
    principal: AuthenticatedPrincipal,
    assessmentId: string,
    request: IssueTransferExportRequest,
    idempotencyKey: string,
  ): Promise<TransferAssessmentDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = IssueTransferExportRequestSchema.parse(request);
    const assessment = await this.requireTransfer(principal, assessmentId);
    if (assessment.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Transfer assessment revision does not match.');
    }
    if (!assessment.approvalEventId || assessment.validity !== 'VALID') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'A current human-approved transfer assessment is required before export.',
      );
    }
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const reference = identities.find((item) => item.id === assessment.referenceMaterialIdentityId);
    const candidate = identities.find((item) => item.id === assessment.candidateMaterialIdentityId);
    if (!reference || !candidate) {
      throw new ForgeOpsError('NOT_FOUND', 'The transfer identities are unavailable.');
    }
    const liveEvidence = await this.resolveTransferEvidence(
      principal,
      assessment.projectId,
      assessment.pilotId,
      reference,
      candidate,
      assessment.evidence,
    );
    if (
      reference.revision !== assessment.referenceIdentityRevision ||
      candidate.revision !== assessment.candidateIdentityRevision ||
      hashCanonicalJson(liveEvidence) !== hashCanonicalJson(assessment.evidence)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Transfer export requires current identity revisions and live bound evidence.',
      );
    }
    const packet = {
      generatorVersion: TRANSFER_GENERATOR_VERSION,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      assessment,
    };
    const content = Buffer.from(`${JSON.stringify(packet, null, 2)}\n`, 'utf8');
    await this.store.issueTransferArtifact({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: assessment.projectId,
      pilotId: assessment.pilotId,
      transferAssessmentId: assessment.id,
      approvalEventId: assessment.approvalEventId,
      generatorVersion: TRANSFER_GENERATOR_VERSION,
      content,
      contentSha256: createHash('sha256').update(content).digest('hex'),
      inputSnapshot: packet,
      inputSnapshotSha256: hashCanonicalJson(packet),
      approvalState: assessment.conclusion,
      dataClassification: 'SYNTHETIC',
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readTransfer(principal, assessment.id);
  }

  async issueDecisionPacket(
    principal: AuthenticatedPrincipal,
    envelopeId: string,
    request: IssueProcessDecisionPacketRequest,
    idempotencyKey: string,
  ): Promise<ProcessEnvelopeDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = IssueProcessDecisionPacketRequestSchema.parse(request);
    const envelope = await this.requireEnvelope(principal, envelopeId);
    if (envelope.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Envelope revision does not match.');
    }
    const evaluation = await this.store.findEvaluation(
      principal.organizationId,
      envelope.pilotId,
      parsed.evaluationId,
    );
    if (!evaluation || evaluation.result.gate !== 'G2') {
      throw new ForgeOpsError('NOT_FOUND', 'The G2 evaluation is unavailable.');
    }
    const live = await this.buildEnvelopeG2(principal, envelope, envelope.state);
    const liveResult = mergeG2Evaluation(evaluateG2({ snapshot: live.snapshot }), live.builderGaps);
    if (
      envelope.gateEvaluationId !== evaluation.id ||
      evaluation.envelopeId !== envelope.id ||
      evaluation.runId !== envelope.runId ||
      evaluation.validity !== 'VALID' ||
      evaluation.snapshotSha256 !== hashCanonicalJson(live.snapshot) ||
      hashCanonicalJson(evaluation.result) !== hashCanonicalJson(liveResult)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The named G2 evaluation is stale or is not bound to the current envelope snapshot.',
      );
    }
    const g1 = envelope.runId
      ? await this.store.findRunRecord(principal.organizationId, envelope.runId)
      : null;
    const latestG1 = g1?.containerId
      ? await this.store.findCurrentPassportedG1ForContainer(
          principal.organizationId,
          g1.containerId,
        )
      : null;
    const eligibility = evaluateArtifactEligibility({
      artifactKind: 'PROCESS_DECISION_PACKET',
      g1Evaluation: latestG1?.result,
      g2Evaluation: evaluation.result,
      g1Stale: latestG1?.validity === 'INVALIDATED',
      g2Stale: false,
    });
    if (eligibility.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'A process decision packet requires current G1 and G2 backing.',
        { reason: eligibility.effect === 'DENY' ? eligibility.reason : 'denied' },
      );
    }
    const packet = {
      generatorVersion: PROCESS_DECISION_PACKET_GENERATOR_VERSION,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      envelope,
      evaluation: {
        id: evaluation.id,
        snapshot: evaluation.snapshot,
        snapshotSha256: evaluation.snapshotSha256,
        result: evaluation.result,
      },
    };
    const content = Buffer.from(`${JSON.stringify(packet, null, 2)}\n`, 'utf8');
    await this.store.issueProcessDecisionPacket({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: envelope.projectId,
      pilotId: envelope.pilotId,
      envelopeId: envelope.id,
      runId: envelope.runId,
      evaluationId: evaluation.id,
      gateSnapshotSha256: evaluation.snapshotSha256,
      generatorVersion: PROCESS_DECISION_PACKET_GENERATOR_VERSION,
      content,
      contentSha256: createHash('sha256').update(content).digest('hex'),
      inputSnapshot: packet,
      inputSnapshotSha256: hashCanonicalJson(packet),
      approvalState: evaluation.result.status,
      dataClassification: 'SYNTHETIC',
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readEnvelope(principal, envelope.id);
  }

  async readTransfer(
    principal: AuthenticatedPrincipal,
    assessmentId: string,
  ): Promise<TransferAssessmentDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.transfer.read',
      resource: { organizationId: principal.organizationId },
    });
    const assessment = await this.requireTransfer(principal, assessmentId);
    const [gaps, workItems, artifact, approvals] = await Promise.all([
      this.store.listGapsForTransfer(principal.organizationId, assessment.id),
      this.store.listGapWorkItemsForTransfer(principal.organizationId, assessment.id),
      this.store.findTransferArtifact(principal.organizationId, assessment.id),
      this.store.listApprovals(
        principal.organizationId,
        'TransferAssessment',
        assessment.id,
        assessment.revision,
      ),
    ]);
    return TransferAssessmentDetailSchema.parse({
      ...assessment,
      evaluation: assessment.evaluationResult,
      gaps,
      gapWorkItems: workItems,
      artifact: artifact ? this.toTransferArtifact(artifact) : null,
      authorityStrip: {
        authority: 'TRANSFER_SCREENING',
        gateStatus: assessment.evaluationResult?.conclusion ?? null,
        snapshotHash: assessment.snapshotSha256,
        validity: assessment.validity,
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId:
          approvals.find((approval) => approval.id === assessment.approvalEventId)?.actorPersonId ??
          null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  async readEnvelope(
    principal: AuthenticatedPrincipal,
    envelopeId: string,
  ): Promise<ProcessEnvelopeDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.process.read',
      resource: { organizationId: principal.organizationId },
    });
    const envelope = await this.requireEnvelope(principal, envelopeId);
    const [equipment, processConfiguration, run, gaps, workItems, artifact, evaluation] =
      await Promise.all([
        this.store.findEquipmentConfiguration(
          principal.organizationId,
          envelope.equipmentConfigurationId,
        ),
        this.store.findProcessConfiguration(
          principal.organizationId,
          envelope.processConfigurationId,
        ),
        this.store.findRunRecord(principal.organizationId, envelope.runId),
        this.store.listGapsForEnvelope(principal.organizationId, envelope.id),
        this.store.listGapWorkItemsForEnvelope(principal.organizationId, envelope.id),
        this.store.findEnvelopeArtifact(principal.organizationId, envelope.id),
        envelope.gateEvaluationId
          ? this.store.findEvaluation(
              principal.organizationId,
              envelope.pilotId,
              envelope.gateEvaluationId,
            )
          : this.store.findLatestG2ForEnvelope(principal.organizationId, envelope.id),
      ]);
    if (!equipment || !processConfiguration || !run) {
      throw new ForgeOpsError('NOT_FOUND', 'The envelope bindings are unavailable.');
    }
    const couponBindings = await Promise.all(
      envelope.couponIds.map((couponId) =>
        this.store.findCoupon(principal.organizationId, couponId),
      ),
    );
    const testResultBindings = await Promise.all(
      envelope.testResultIds.map((resultId) =>
        this.store.findTestResult(principal.organizationId, resultId),
      ),
    );
    if (couponBindings.some((coupon) => coupon === null)) {
      throw new ForgeOpsError('NOT_FOUND', 'One or more envelope coupon bindings are unavailable.');
    }
    if (testResultBindings.some((result) => result === null)) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'One or more envelope test-result bindings are unavailable.',
      );
    }
    const coupons = couponBindings as Coupon[];
    const testResults = testResultBindings as TestResult[];
    const evaluationSnapshot = evaluation
      ? G2GateSnapshotSchema.safeParse(evaluation.snapshot)
      : null;
    return ProcessEnvelopeDetailSchema.parse({
      ...envelope,
      equipment,
      processConfiguration,
      run,
      coupons,
      testResults,
      evaluation: evaluation?.result ?? null,
      evaluationId: evaluation?.id ?? null,
      evaluationValidity: evaluation?.validity ?? null,
      evaluationClaimedEnvelopeState:
        evaluationSnapshot?.success === true ? evaluationSnapshot.data.claimedEnvelopeState : null,
      evaluationSnapshotSha256: evaluation?.snapshotSha256 ?? null,
      gaps,
      gapWorkItems: workItems,
      artifact: artifact ? this.toPacketArtifact(artifact) : null,
      failedPredicates: gaps.map((gap) => ({
        code: gap.code,
        message: gap.message,
        ownerSeat: gap.ownerSeat,
        ownerPersonId: gap.ownerPersonId,
        workItemDisplayId:
          workItems.find((item) => item.gapId === gap.id)?.workItemDisplayId ?? null,
      })),
      authorityStrip: {
        gate: 'G2',
        gateStatus: evaluation?.result.status ?? null,
        snapshotHash: envelope.snapshotSha256,
        validity: envelope.validity,
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId: null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  async readArtifact(
    principal: AuthenticatedPrincipal,
    artifactId: string,
  ): Promise<StoredIssuedArtifact> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    const artifact = await this.store.findArtifact(principal.organizationId, artifactId);
    if (!artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The issued artifact is unavailable.');
    }
    return artifact;
  }

  private async buildEnvelopeG2(
    principal: AuthenticatedPrincipal,
    envelope: ProcessEnvelope,
    claimedState: ProcessEnvelope['state'],
  ) {
    const run = envelope.runId
      ? await this.store.findRunRecord(principal.organizationId, envelope.runId)
      : null;
    const g1 = run?.containerId
      ? await this.store.findCurrentPassportedG1ForContainer(
          principal.organizationId,
          run.containerId,
        )
      : null;
    const [safety, pilot, equipment, processConfiguration, testBindings] = await Promise.all([
      this.store.findSeat(principal.organizationId, envelope.pilotId, 'SAFETY'),
      this.store.findPilot(principal.organizationId, envelope.pilotId),
      this.store.findEquipmentConfiguration(
        principal.organizationId,
        envelope.equipmentConfigurationId,
      ),
      this.store.findProcessConfiguration(
        principal.organizationId,
        envelope.processConfigurationId,
      ),
      Promise.all(
        envelope.testResultIds.map((id) => this.store.findTestResult(principal.organizationId, id)),
      ),
    ]);
    if (!pilot || !equipment || !processConfiguration || testBindings.some((test) => !test)) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The live G2 evidence bindings are incomplete or unavailable.',
      );
    }
    if (envelope.runId && !run) {
      throw new ForgeOpsError('NOT_FOUND', 'The live G2 run binding is unavailable.');
    }
    const tests = testBindings as TestResult[];
    const evidenceMaterialIdentityKey =
      tests[0]?.materialIdentityKey ?? envelope.materialIdentityKey;
    return buildG2SnapshotFromRecords({
      targetMaterialIdentityKey: envelope.materialIdentityKey,
      evidenceMaterialIdentityKey,
      claimedEnvelopeState: claimedState,
      couponCount: envelope.couponIds.length,
      testResultCount: tests.length,
      scope: envelope.scope,
      empiricalBounds: envelope.empiricalBounds,
      responses: envelope.responses,
      identifiedGaps: envelope.identifiedGaps,
      allowedUse: envelope.allowedUse,
      safetySeatOccupied: safety !== null,
      literatureOrModelOnly:
        tests.length > 0 &&
        tests.every(
          (test) => test.evidenceType === 'LITERATURE' || test.evidenceType === 'MODELED',
        ),
      doePlanOnly: false,
      physicalSettingsPresent: processConfiguration.parameters.some((parameter) =>
        isGroundedProcessValue(parameter.value),
      ),
      g1Status: g1?.result.status ?? null,
      g1Stale: g1 !== null && g1.validity !== 'VALID',
      g2InputsStale:
        envelope.validity !== 'VALID' ||
        processConfiguration.validity !== 'VALID' ||
        equipment.validity !== 'VALID' ||
        (run !== null && run.validity !== 'VALID'),
      copiesParametersAcrossIdentities:
        processConfiguration.copiedFromMaterialIdentityKey !== null &&
        processConfiguration.copiedFromMaterialIdentityKey !== envelope.materialIdentityKey,
      treatsFixtureAssumptionAsMeasured: tests.some(
        (test) => test.pinKind === 'FIXTURE_ASSUMPTION',
      ),
      productionReleaseRequested: false,
      dataClassification: pilot.dataClassification,
      evidence: tests.map((test) => ({
        kind: 'TEST' as const,
        evidenceType: test.evidenceType,
        pinKind: test.pinKind,
        validity: test.validity,
        materialIdentityKey: test.materialIdentityKey,
        approved:
          test.validity === 'VERIFIED' &&
          test.approvalEventId !== null &&
          (test.evidenceType === 'MEASURED' || test.evidenceType === 'HUMAN_APPROVED'),
      })),
    });
  }

  private toTransferArtifact(artifact: StoredIssuedArtifact) {
    return {
      id: artifact.id,
      organizationId: artifact.organizationId,
      projectId: artifact.projectId,
      pilotId: artifact.pilotId,
      transferAssessmentId: artifact.transferAssessmentId ?? artifact.id,
      kind: 'TRANSFER_EXPORT' as const,
      generatorVersion: TRANSFER_GENERATOR_VERSION,
      contentSha256: artifact.contentSha256,
      inputSnapshotSha256: artifact.inputSnapshotSha256,
      approvalState: artifact.approvalState,
      dataClassification: artifact.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdAt: artifact.createdAt,
    };
  }

  private toPacketArtifact(artifact: StoredIssuedArtifact) {
    return {
      id: artifact.id,
      organizationId: artifact.organizationId,
      projectId: artifact.projectId,
      pilotId: artifact.pilotId,
      envelopeId: artifact.envelopeId ?? artifact.id,
      kind: 'PROCESS_DECISION_PACKET' as const,
      generatorVersion: PROCESS_DECISION_PACKET_GENERATOR_VERSION,
      contentSha256: artifact.contentSha256,
      inputSnapshotSha256: artifact.inputSnapshotSha256,
      approvalState: artifact.approvalState,
      dataClassification: artifact.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdAt: artifact.createdAt,
    };
  }

  private authorizeManage(principal: AuthenticatedPrincipal): void {
    this.policy.authorize({
      principal,
      action: 'processAssurance.process.manage',
      resource: { organizationId: principal.organizationId },
    });
  }

  private requireIdempotencyKey(idempotencyKey: string): void {
    const parsed = ProcessAssuranceIdempotencyKeySchema.safeParse(idempotencyKey);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating process-assurance commands require an Idempotency-Key.',
      );
    }
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required.');
    }
    return principal.sessionId;
  }

  private async requirePilot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredPilot> {
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const pilot = await this.store.findPilot(principal.organizationId, pilotId);
    if (!pilot || pilot.projectId !== projectId) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.');
    }
    return pilot;
  }

  private async requireRun(principal: AuthenticatedPrincipal, runId: string): Promise<RunRecord> {
    const run = await this.store.findRunRecord(principal.organizationId, runId);
    if (!run) {
      throw new ForgeOpsError('NOT_FOUND', 'The run record is unavailable.');
    }
    return run;
  }

  private async requireCoupon(
    principal: AuthenticatedPrincipal,
    couponId: string,
  ): Promise<Coupon> {
    const coupon = await this.store.findCoupon(principal.organizationId, couponId);
    if (!coupon) {
      throw new ForgeOpsError('NOT_FOUND', 'The coupon is unavailable.');
    }
    return coupon;
  }

  private async requireTestResult(
    principal: AuthenticatedPrincipal,
    resultId: string,
  ): Promise<TestResult> {
    const result = await this.store.findTestResult(principal.organizationId, resultId);
    if (!result) {
      throw new ForgeOpsError('NOT_FOUND', 'The test result is unavailable.');
    }
    return result;
  }

  private async requireActorSeat(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    seat: AuthoritySeatKey,
  ): Promise<void> {
    const assignment = await this.store.findSeat(principal.organizationId, pilotId, seat);
    if (!assignment) {
      throw new ForgeOpsError('SEAT_VACANT', `${seat} approval requires a named seat.`);
    }
    if (
      assignment.holderPersonId !== principal.personId &&
      assignment.deputyPersonId !== principal.personId
    ) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        `Only the named ${seat} holder or deputy may approve this record.`,
      );
    }
  }

  private async requireTransfer(
    principal: AuthenticatedPrincipal,
    assessmentId: string,
  ): Promise<TransferAssessment> {
    const assessment = await this.store.findTransferAssessment(
      principal.organizationId,
      assessmentId,
    );
    if (!assessment) {
      throw new ForgeOpsError('NOT_FOUND', 'The transfer assessment is unavailable.');
    }
    return assessment;
  }

  private async resolveTransferEvidence(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
    reference: { id: string; identityKey: string },
    candidate: { id: string; identityKey: string },
    evidence: TransferEvidenceItem[],
  ): Promise<TransferEvidenceItem[]> {
    return Promise.all(
      evidence.map(async (item) => {
        if (item.sourceRecordType === null || item.sourceRecordId === null) {
          return item;
        }
        const identity = item.side === 'REFERENCE' ? reference : candidate;
        if (item.sourceRecordType === 'CHARACTERIZATION_RESULT') {
          const result = await this.store.findResult(principal.organizationId, item.sourceRecordId);
          const expectedDomain = item.domain === 'PSD' ? 'PSD_RAW' : item.domain;
          if (
            !result ||
            result.projectId !== projectId ||
            result.pilotId !== pilotId ||
            result.materialIdentityId !== identity.id ||
            result.materialIdentityKey !== identity.identityKey ||
            result.domain !== expectedDomain ||
            result.evidenceType !== item.evidenceType ||
            result.pinKind !== item.pinKind ||
            result.validity !== item.validity ||
            result.methodFamily !== item.methodFamily ||
            (result.validity === 'VERIFIED' &&
              (result.reviewerPersonId === null || result.reviewedAt === null))
          ) {
            throw new ForgeOpsError(
              'EQUIVALENCE_REFUSED',
              'Transfer evidence does not match its live characterization record and identity.',
            );
          }
          return item;
        }
        const result = await this.store.findTestResult(
          principal.organizationId,
          item.sourceRecordId,
        );
        if (
          !result ||
          item.domain !== 'PROCESS_RESPONSE' ||
          result.projectId !== projectId ||
          result.pilotId !== pilotId ||
          result.materialIdentityId !== identity.id ||
          result.materialIdentityKey !== identity.identityKey ||
          result.evidenceType !== item.evidenceType ||
          result.pinKind !== item.pinKind ||
          result.validity !== item.validity ||
          result.methodKey !== item.methodFamily ||
          (result.validity === 'VERIFIED' && result.approvalEventId === null)
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Transfer evidence does not match its live test result and identity.',
          );
        }
        return item;
      }),
    );
  }

  private async requireEnvelope(
    principal: AuthenticatedPrincipal,
    envelopeId: string,
  ): Promise<ProcessEnvelope> {
    const envelope = await this.store.findProcessEnvelope(principal.organizationId, envelopeId);
    if (!envelope) {
      throw new ForgeOpsError('NOT_FOUND', 'The process envelope is unavailable.');
    }
    return envelope;
  }

  private async seatMap(
    organizationId: string,
    pilotId: string,
  ): Promise<Array<[AuthoritySeatKey, string | null]>> {
    const seats: AuthoritySeatKey[] = [
      'TECHNICAL',
      'MATERIALS',
      'PROCESS',
      'QUALITY',
      'SAFETY',
      'APPLICATION',
    ];
    return Promise.all(
      seats.map(async (seat) => {
        const assignment = await this.store.findSeat(organizationId, pilotId, seat);
        return [seat, assignment?.holderPersonId ?? null];
      }),
    );
  }
}
