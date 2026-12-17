// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  evaluateArtifactEligibility,
  evaluateG3,
  ownerSeatForReadinessGap,
  readinessResultForEvaluation,
} from '@forgeops/policy';
import {
  CreateReadinessPolicyRequestSchema,
  CreateReadinessReviewRequestSchema,
  EvaluateReadinessG3RequestSchema,
  FreezeReadinessPolicyRequestSchema,
  IssueReadinessGoRequestSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceIdempotencyKeySchema,
  READINESS_EVIDENCE_RECORD_KINDS,
  READINESS_GENERATOR_VERSION,
  ReadinessEvidenceRefSchema,
  ReadinessPolicySchema,
  ReadinessReviewDetailSchema,
  ReviewReadinessRequestSchema,
  canonicalizeJson,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type CreateReadinessPolicyRequest,
  type CreateReadinessReviewRequest,
  type EvaluateReadinessG3Request,
  type FreezeReadinessPolicyRequest,
  type G3GateSnapshot,
  type IssueReadinessGoRequest,
  type IssuedReadinessGoArtifact,
  type ReadinessApproval,
  type ReadinessEvidenceRef,
  type ReadinessReviewDetail,
  type ReviewReadinessRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { EVIDENCE_STORE, type EvidenceStore } from '../evidence/evidence.store';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import {
  PROCESS_ASSURANCE_STORE,
  type ProcessAssuranceStore,
  type StoredPilot,
} from './process-assurance.store';
import {
  READINESS_STORE,
  type ReadinessStore,
  type StoredReadinessPolicy,
  type StoredReadinessReview,
} from './readiness.store';

const READINESS_IDEMPOTENCY_SCOPES = {
  createPolicy: 'process-assurance.readiness-policy.create',
  freezePolicy: 'process-assurance.readiness-policy.freeze',
  createReview: 'process-assurance.readiness-review.create',
  review: 'process-assurance.readiness-review.approve',
  evaluate: 'process-assurance.readiness-review.evaluate',
  issue: 'process-assurance.readiness-go.issue',
} as const;

const ReadinessEvidenceRecordClassificationSchema = ReadinessEvidenceRefSchema.pick({
  evidenceType: true,
  pinKind: true,
  dataClassification: true,
});

function persistedReadinessEvidenceClassification(dataReference: string | undefined) {
  if (!dataReference) return null;
  try {
    const parsed = ReadinessEvidenceRecordClassificationSchema.safeParse(JSON.parse(dataReference));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

@Injectable()
export class ReadinessService {
  constructor(
    @Inject(READINESS_STORE)
    private readonly readiness: ReadinessStore,
    @Inject(PROCESS_ASSURANCE_STORE)
    private readonly processStore: ProcessAssuranceStore,
    @Inject(EVIDENCE_STORE)
    private readonly evidenceStore: EvidenceStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
  ) {}

  async createPolicy(
    principal: AuthenticatedPrincipal,
    request: CreateReadinessPolicyRequest,
    idempotencyKey: string,
  ): Promise<StoredReadinessPolicy> {
    this.authorize(principal, 'processAssurance.readiness.manage');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateReadinessPolicyRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const requestFingerprint = hashCanonicalJson(parsed);
    const replayedPolicyId = await this.findReadinessReplay(
      principal,
      READINESS_IDEMPOTENCY_SCOPES.createPolicy,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedPolicyId) return this.requirePolicy(principal, replayedPolicyId);
    const policyId = uuidv7();
    const definitions = parsed.itemDefinitions.map((definition) => ({
      ...definition,
      id: uuidv7(),
      policyId,
    }));
    const snapshotSha256 = hashCanonicalJson({
      id: policyId,
      ...parsed,
      itemDefinitions: definitions,
      revision: 1,
      state: 'DRAFT',
    });
    return this.readiness.createPolicy({
      id: policyId,
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      displayKey: parsed.displayKey,
      sourceCitation: parsed.sourceCitation,
      sourceIssue: parsed.sourceIssue,
      sourceIssueVerified: parsed.sourceIssueVerified,
      requiredSeats: parsed.requiredSeats,
      snapshotSha256,
      definitions,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
  }

  async freezePolicy(
    principal: AuthenticatedPrincipal,
    policyId: string,
    request: FreezeReadinessPolicyRequest,
    idempotencyKey: string,
  ): Promise<StoredReadinessPolicy> {
    this.authorize(principal, 'processAssurance.readiness.manage');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = FreezeReadinessPolicyRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ policyId, ...parsed });
    const replayedPolicyId = await this.findReadinessReplay(
      principal,
      READINESS_IDEMPOTENCY_SCOPES.freezePolicy,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedPolicyId) return this.requirePolicy(principal, replayedPolicyId);
    const policy = await this.requirePolicy(principal, policyId);
    if (policy.state !== 'DRAFT' || policy.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Only the current draft readiness policy may be frozen.',
      );
    }
    const snapshotSha256 = hashCanonicalJson({
      id: policy.id,
      organizationId: policy.organizationId,
      projectId: policy.projectId,
      pilotId: policy.pilotId,
      displayKey: policy.displayKey,
      sourceCitation: policy.sourceCitation,
      sourceIssue: policy.sourceIssue,
      sourceIssueVerified: policy.sourceIssueVerified,
      requiredSeats: policy.requiredSeats,
      itemDefinitions: policy.itemDefinitions,
      state: 'FROZEN',
      revision: policy.revision + 1,
      validity: policy.validity,
    });
    const frozen = await this.readiness.freezePolicy({
      organizationId: principal.organizationId,
      policyId,
      expectedRevision: parsed.expectedRevision,
      snapshotSha256,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
    if (!frozen)
      throw new ForgeOpsError('VERSION_CONFLICT', 'The readiness policy changed before freeze.');
    return frozen;
  }

  async listPolicies(principal: AuthenticatedPrincipal, projectId: string, pilotId: string) {
    this.authorize(principal, 'processAssurance.readiness.read');
    await this.requirePilot(principal, projectId, pilotId);
    return this.readiness.listPolicies(principal.organizationId, pilotId);
  }

  async listReviews(principal: AuthenticatedPrincipal, projectId: string, pilotId: string) {
    this.authorize(principal, 'processAssurance.readiness.read');
    await this.requirePilot(principal, projectId, pilotId);
    return this.readiness.listReviews(principal.organizationId, pilotId);
  }

  async createReview(
    principal: AuthenticatedPrincipal,
    request: CreateReadinessReviewRequest,
    idempotencyKey: string,
  ): Promise<ReadinessReviewDetail> {
    this.authorize(principal, 'processAssurance.readiness.manage');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateReadinessReviewRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const requestFingerprint = hashCanonicalJson(parsed);
    const replayedReviewId = await this.findReadinessReplay(
      principal,
      READINESS_IDEMPOTENCY_SCOPES.createReview,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedReviewId) return this.readReview(principal, replayedReviewId);
    const policy = await this.requirePolicy(principal, parsed.policyId);
    if (
      policy.projectId !== parsed.projectId ||
      policy.pilotId !== parsed.pilotId ||
      policy.state !== 'FROZEN' ||
      policy.validity !== 'VALID'
    ) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'A readiness review requires the current frozen policy for this pilot.',
      );
    }
    await this.requireBindingRecords(principal, parsed.projectId, parsed.pilotId, parsed.binding);
    const definitions = new Map(
      policy.itemDefinitions.map((definition) => [definition.id, definition]),
    );
    if (
      parsed.items.length !== definitions.size ||
      new Set(parsed.items.map((item) => item.definitionId)).size !== definitions.size
    ) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'A readiness review must disposition every frozen policy item exactly once.',
      );
    }
    const items = parsed.items.map((item) => {
      const definition = definitions.get(item.definitionId);
      if (!definition)
        throw new ForgeOpsError('FORBIDDEN', 'A readiness item is not part of the frozen policy.');
      return { ...item, id: uuidv7(), definition };
    });
    const reviewId = uuidv7();
    const snapshotSha256 = hashCanonicalJson({
      id: reviewId,
      policyId: policy.id,
      policyRevision: policy.revision,
      displayKey: parsed.displayKey,
      binding: parsed.binding,
      items: items.map(({ definition, ...item }) => ({ ...item, definitionId: definition.id })),
      result: 'NO_GO',
      productionReleaseState: 'NOT_AUTHORIZED',
    });
    await this.readiness.createReview({
      id: reviewId,
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      policyId: policy.id,
      policyRevision: policy.revision,
      displayKey: parsed.displayKey,
      binding: parsed.binding,
      snapshotSha256,
      items,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
    return this.readReview(principal, reviewId);
  }

  async review(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: ReviewReadinessRequest,
    idempotencyKey: string,
  ): Promise<ReadinessReviewDetail> {
    this.authorize(principal, 'processAssurance.readiness.review');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ReviewReadinessRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ reviewId, ...parsed });
    const replay = await this.processStore.findIdempotentResult(
      principal.organizationId,
      READINESS_IDEMPOTENCY_SCOPES.review,
      idempotencyKey,
      requestFingerprint,
    );
    if (replay === 'mismatch') this.throwIdempotencyMismatch(idempotencyKey);
    if (replay?.resultRef) return this.readReview(principal, reviewId);
    if (replay && !replay.resultRef) this.throwIdempotencyInProgress(idempotencyKey);
    const review = await this.requireReview(principal, reviewId);
    if (
      review.revision !== parsed.expectedRevision ||
      review.validity !== 'VALID' ||
      review.gateEvaluationId !== null
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Approval must target the current unevaluated readiness snapshot.',
      );
    }
    const policy = await this.requirePolicy(principal, review.policyId);
    if (!policy.requiredSeats.includes(parsed.seat)) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'The supplied seat is not part of the frozen readiness quorum.',
      );
    }
    if (review.createdByPersonId === principal.personId) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The readiness review creator cannot approve their own snapshot.',
      );
    }
    await this.requireActorSeat(principal, review.pilotId, parsed.seat);
    const approval = await this.processStore.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      seat: parsed.seat,
      roleContext: 'CS4_G3_QUORUM',
      authenticationContext: { idempotencyKey },
      targetType: 'ReadinessReview',
      targetId: review.id,
      targetRevision: review.revision,
      decision: parsed.decision,
      auditAction: 'processAssurance.readiness.review',
      idempotencyKey,
      requestFingerprint,
      idempotencyScope: READINESS_IDEMPOTENCY_SCOPES.review,
    });
    if (approval.seat !== parsed.seat || approval.decision !== parsed.decision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This readiness authority seat already recorded a different decision for the snapshot.',
      );
    }
    return this.readReview(principal, reviewId);
  }

  async evaluate(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: EvaluateReadinessG3Request,
    idempotencyKey: string,
  ): Promise<ReadinessReviewDetail> {
    this.authorize(principal, 'processAssurance.gate.evaluate');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = EvaluateReadinessG3RequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ reviewId, ...parsed });
    const replayedEvaluationId = await this.findReadinessReplay(
      principal,
      READINESS_IDEMPOTENCY_SCOPES.evaluate,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedEvaluationId) return this.readReview(principal, reviewId);
    const review = await this.requireReview(principal, reviewId);
    if (
      review.revision !== parsed.expectedRevision ||
      review.gateEvaluationId !== null ||
      review.validity !== 'VALID'
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'G3 must target the current unevaluated readiness snapshot.',
      );
    }
    const policy = await this.requirePolicy(principal, review.policyId);
    const snapshot = await this.buildSnapshot(principal, review, policy);
    const result = evaluateG3(snapshot);
    const gapOwners: Record<string, { seat: string; personId: string | null }> = {};
    for (const gap of result.gaps) {
      const seat = ownerSeatForReadinessGap(gap.code);
      const assignment = await this.processStore.findSeat(
        principal.organizationId,
        review.pilotId,
        seat,
      );
      gapOwners[gap.code] = { seat, personId: assignment?.holderPersonId ?? null };
    }
    await this.readiness.persistEvaluation({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: review.projectId,
      pilotId: review.pilotId,
      reviewId: review.id,
      expectedRevision: review.revision,
      evaluatorPersonId: principal.personId,
      evaluatorSessionId: this.requireSession(principal),
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result,
      readinessResult: readinessResultForEvaluation(result),
      gapOwners,
      idempotencyKey,
      requestFingerprint,
    });
    return this.readReview(principal, reviewId);
  }

  async issue(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: IssueReadinessGoRequest,
    idempotencyKey: string,
  ): Promise<ReadinessReviewDetail> {
    this.authorize(principal, 'processAssurance.readiness.issue');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = IssueReadinessGoRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ reviewId, ...parsed });
    const replayedArtifactId = await this.findReadinessReplay(
      principal,
      READINESS_IDEMPOTENCY_SCOPES.issue,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedArtifactId) return this.readReview(principal, reviewId);
    const review = await this.requireReview(principal, reviewId);
    if (
      review.revision !== parsed.expectedRevision ||
      review.validity !== 'VALID' ||
      review.gateEvaluationId !== parsed.evaluationId ||
      !['GO', 'GO_WITH_CONSTRAINT'].includes(review.result)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Only the current replayed G3 GO result may be issued.',
      );
    }
    if (await this.readiness.findArtifact(principal.organizationId, reviewId)) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This readiness snapshot already has an issued artifact.',
      );
    }
    const [evaluation, g1, g2, pilot, envelope] = await Promise.all([
      this.readiness.findEvaluation(principal.organizationId, reviewId, parsed.evaluationId),
      this.processStore.findEvaluation(
        principal.organizationId,
        review.pilotId,
        review.binding.g1EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        review.pilotId,
        review.binding.g2EvaluationId,
      ),
      this.processStore.findPilot(principal.organizationId, review.pilotId),
      this.processStore.findProcessEnvelope(
        principal.organizationId,
        review.binding.processEnvelopeId,
      ),
    ]);
    if (!evaluation || !g1 || !g2 || !pilot || !envelope)
      throw new ForgeOpsError('ARTIFACT_NOT_ELIGIBLE', 'Required G1/G2/G3 lineage is unavailable.');
    const eligibility = evaluateArtifactEligibility({
      artifactKind: 'READINESS_GO',
      g1Evaluation: g1.result,
      g2Evaluation: g2.result,
      g3Evaluation: evaluation.result,
      g1Stale: g1.validity !== 'VALID',
      g2Stale: g2.validity !== 'VALID',
      g3Stale: evaluation.validity !== 'VALID',
      productionReleaseRequested: false,
    });
    if (eligibility.effect !== 'ALLOW')
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        `Readiness artifact denied: ${eligibility.reason}.`,
      );
    const inputSnapshot = {
      generatorVersion: READINESS_GENERATOR_VERSION,
      review,
      evaluation,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      dataClassification: pilot.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
    };
    const content = Buffer.from(canonicalizeJson(inputSnapshot), 'utf8');
    const contentSha256 = createHash('sha256').update(content).digest('hex');
    await this.readiness.issueArtifact({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: review.projectId,
      pilotId: review.pilotId,
      reviewId: review.id,
      passportId: review.binding.passportId,
      containerId: review.binding.containerId,
      envelopeId: review.binding.processEnvelopeId,
      runId: envelope.runId,
      generatorVersion: READINESS_GENERATOR_VERSION,
      content,
      contentSha256,
      inputSnapshot,
      inputSnapshotSha256: hashCanonicalJson(inputSnapshot),
      approvalState: review.result,
      dataClassification: pilot.dataClassification,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
    return this.readReview(principal, reviewId);
  }

  async readReview(
    principal: AuthenticatedPrincipal,
    reviewId: string,
  ): Promise<ReadinessReviewDetail> {
    this.authorize(principal, 'processAssurance.readiness.read');
    const review = await this.requireReview(principal, reviewId);
    const [policy, evaluation] = await Promise.all([
      this.requirePolicy(principal, review.policyId),
      review.gateEvaluationId
        ? this.readiness.findEvaluation(
            principal.organizationId,
            review.id,
            review.gateEvaluationId,
          )
        : Promise.resolve(null),
    ]);
    const [storedApprovals, gaps, gapWorkItems, artifact] = await Promise.all([
      this.processStore.listApprovals(
        principal.organizationId,
        'ReadinessReview',
        review.id,
        evaluation?.snapshot.reviewRevision ?? review.revision,
      ),
      this.readiness.listGaps(principal.organizationId, review.id),
      this.readiness.listGapWorkItems(principal.organizationId, review.id),
      this.readiness.findArtifact(principal.organizationId, review.id),
    ]);
    const approvals: ReadinessApproval[] = storedApprovals
      .filter((approval) => approval.seat !== null)
      .map((approval) => ({
        personId: approval.actorPersonId,
        seat: approval.seat as AuthoritySeatKey,
        decision: approval.decision,
      }));
    const workByGap = new Map(gapWorkItems.map((item) => [item.gapId, item]));
    const namedApprover =
      approvals.find(
        (approval) => approval.decision === 'APPROVE' && approval.seat === 'QUALITY',
      ) ??
      approvals.find((approval) => approval.decision === 'APPROVE') ??
      null;
    return ReadinessReviewDetailSchema.parse({
      ...review,
      policy: withoutDefinitions(policy),
      itemDefinitions: policy.itemDefinitions,
      evaluation: evaluation?.result ?? null,
      evaluationValidity: evaluation?.validity ?? null,
      approvals,
      gaps,
      gapWorkItems,
      artifact: artifact ? this.toArtifact(artifact) : null,
      failedPredicates: gaps.map((gap) => ({
        code: gap.code,
        message: gap.message,
        ownerSeat: gap.ownerSeat,
        ownerPersonId: gap.ownerPersonId,
        workItemDisplayId: workByGap.get(gap.id)?.workItemDisplayId ?? null,
      })),
      authorityStrip: {
        gate: 'G3',
        gateStatus: evaluation?.result.status ?? null,
        snapshotHash: review.snapshotSha256,
        validity: review.validity,
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId: namedApprover?.personId ?? null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  async readArtifact(principal: AuthenticatedPrincipal, reviewId: string): Promise<Uint8Array> {
    this.authorize(principal, 'processAssurance.readiness.read');
    const artifact = await this.readiness.findArtifact(principal.organizationId, reviewId);
    if (!artifact) throw new ForgeOpsError('NOT_FOUND', 'The readiness artifact is unavailable.');
    return artifact.content;
  }

  private async buildSnapshot(
    principal: AuthenticatedPrincipal,
    review: StoredReadinessReview,
    policy: StoredReadinessPolicy,
  ): Promise<G3GateSnapshot> {
    const binding = review.binding;
    const passport = await this.processStore.findPassport(
      principal.organizationId,
      binding.passportId,
    );
    const [product, g1, equipment, process, envelope, g2, approvals, ...seatAssignments] =
      await Promise.all([
        passport
          ? this.processStore.findProduct(principal.organizationId, passport.productId)
          : Promise.resolve(null),
        this.processStore.findEvaluation(
          principal.organizationId,
          review.pilotId,
          binding.g1EvaluationId,
        ),
        this.processStore.findEquipmentConfiguration(
          principal.organizationId,
          binding.equipmentConfigurationId,
        ),
        this.processStore.findProcessConfiguration(
          principal.organizationId,
          binding.processConfigurationId,
        ),
        this.processStore.findProcessEnvelope(principal.organizationId, binding.processEnvelopeId),
        this.processStore.findEvaluation(
          principal.organizationId,
          review.pilotId,
          binding.g2EvaluationId,
        ),
        this.processStore.listApprovals(
          principal.organizationId,
          'ReadinessReview',
          review.id,
          review.revision,
        ),
        ...policy.requiredSeats.map((seat) =>
          this.processStore.findSeat(principal.organizationId, review.pilotId, seat),
        ),
      ]);
    const materialMatches = Boolean(
      passport &&
      product &&
      g1 &&
      passport.containerId === binding.containerId &&
      passport.evaluationId === binding.g1EvaluationId &&
      product.materialIdentityId === binding.materialIdentityId &&
      product.materialIdentityKey === binding.materialIdentityKey &&
      g1.result.gate === 'G1' &&
      g1.snapshotSha256 === binding.g1SnapshotSha256 &&
      g1.validity === 'VALID',
    );
    const equipmentMatches = Boolean(
      equipment &&
      equipment.revision === binding.equipmentConfigurationRevision &&
      equipment.contentSha256 === binding.equipmentConfigurationSha256 &&
      equipment.validity === 'VALID',
    );
    const processMatches = Boolean(
      process &&
      process.materialIdentityId === binding.materialIdentityId &&
      process.materialIdentityKey === binding.materialIdentityKey &&
      process.equipmentConfigurationId === binding.equipmentConfigurationId &&
      process.revision === binding.processConfigurationRevision &&
      process.contentSha256 === binding.processConfigurationSha256 &&
      process.validity === 'VALID',
    );
    const envelopeMatches = Boolean(
      envelope &&
      envelope.materialIdentityId === binding.materialIdentityId &&
      envelope.materialIdentityKey === binding.materialIdentityKey &&
      envelope.equipmentConfigurationId === binding.equipmentConfigurationId &&
      envelope.processConfigurationId === binding.processConfigurationId &&
      envelope.revision === binding.processEnvelopeRevision &&
      envelope.snapshotSha256 === binding.processEnvelopeSha256 &&
      envelope.validity === 'VALID',
    );
    const g2Matches = Boolean(
      g2 &&
      g2.result.gate === 'G2' &&
      g2.envelopeId === binding.processEnvelopeId &&
      g2.snapshotSha256 === binding.g2SnapshotSha256 &&
      g2.validity === 'VALID',
    );
    const [procedureMatches, preparationMatches, personnelMatches, conditionsMatches] =
      await Promise.all([
        this.verifiedEvidenceRecord(
          principal.organizationId,
          binding.procedureRevisionId,
          binding.procedureSha256,
          READINESS_EVIDENCE_RECORD_KINDS.PROCEDURE,
        ),
        this.verifiedEvidenceRecord(
          principal.organizationId,
          binding.preparationRecordId,
          binding.preparationSha256,
          READINESS_EVIDENCE_RECORD_KINDS.PREPARATION,
        ),
        this.verifiedEvidenceRecord(
          principal.organizationId,
          binding.personnelRosterRevisionId,
          binding.personnelRosterSha256,
          READINESS_EVIDENCE_RECORD_KINDS.PERSONNEL,
        ),
        this.verifiedEvidenceRecord(
          principal.organizationId,
          binding.conditionsRecordId,
          binding.conditionsSha256,
          READINESS_EVIDENCE_RECORD_KINDS.CONDITIONS,
        ),
      ]);
    const evidenceChecks = await Promise.all(
      review.items.flatMap((item) =>
        item.disposition === 'NOT_APPLICABLE' || item.disposition === 'NOT_SATISFIED'
          ? []
          : item.evidence.map((evidence) =>
              this.verifyReadinessEvidence(principal.organizationId, review.pilotId, evidence),
            ),
      ),
    );
    const evidenceMatches =
      review.items.every(
        (item) =>
          item.disposition === 'NOT_APPLICABLE' ||
          item.disposition === 'NOT_SATISFIED' ||
          item.evidence.length > 0,
      ) && evidenceChecks.every(Boolean);
    return {
      gate: 'G3',
      reviewId: review.id,
      reviewRevision: review.revision,
      policyId: policy.id,
      policyRevision: policy.revision,
      policySnapshotSha256: policy.snapshotSha256,
      policyState: policy.state,
      policySourceIssueVerified: policy.sourceIssueVerified,
      policyCurrent:
        policy.state === 'FROZEN' &&
        policy.validity === 'VALID' &&
        policy.revision === review.policyRevision,
      configurationDriftDetected: !(
        materialMatches &&
        equipmentMatches &&
        processMatches &&
        envelopeMatches &&
        g2Matches
      ),
      binding,
      materialBindingMatches: materialMatches,
      equipmentBindingMatches: equipmentMatches,
      processBindingMatches: processMatches && envelopeMatches,
      procedureBindingMatches: procedureMatches,
      preparationBindingMatches: preparationMatches,
      personnelBindingMatches: personnelMatches,
      evidenceBindingMatches: evidenceMatches,
      conditionsBindingMatches: conditionsMatches,
      g1Status: g1?.result.status ?? null,
      g1Stale: g1?.validity !== 'VALID' || g1?.snapshotSha256 !== binding.g1SnapshotSha256,
      g2Status: g2?.result.status ?? null,
      g2Stale: g2?.validity !== 'VALID' || g2?.snapshotSha256 !== binding.g2SnapshotSha256,
      requiredSeats: policy.requiredSeats,
      occupiedSeats: policy.requiredSeats.filter((_, index) => seatAssignments[index] !== null),
      approvals: approvals
        .filter((approval) => approval.seat !== null)
        .map((approval) => ({
          personId: approval.actorPersonId,
          seat: approval.seat as AuthoritySeatKey,
          decision: approval.decision,
        })),
      reviewCreatorPersonId: review.createdByPersonId,
      items: review.items.map((item) => {
        const definition = policy.itemDefinitions.find(
          (candidate) => candidate.id === item.definitionId,
        );
        if (!definition)
          throw new ForgeOpsError('FORBIDDEN', 'A frozen readiness definition is unavailable.');
        return {
          definitionId: item.definitionId,
          category: item.category,
          itemKey: item.itemKey,
          requirement: item.requirement,
          ownerSeat: item.ownerSeat,
          allowedEvidenceTypes: definition.allowedEvidenceTypes,
          constraintAllowed: definition.constraintAllowed,
          disposition: item.disposition,
          evidence: item.evidence,
          constraintRationale: item.constraintRationale,
          ownerPersonId: item.ownerPersonId,
        };
      }),
      productionReleaseRequested: false,
      dataClassification: (await this.requirePilot(principal, review.projectId, review.pilotId))
        .dataClassification,
    };
  }

  private async requireBindingRecords(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
    binding: CreateReadinessReviewRequest['binding'],
  ): Promise<void> {
    const [passport, g1, equipment, process, envelope, g2] = await Promise.all([
      this.processStore.findPassport(principal.organizationId, binding.passportId),
      this.processStore.findEvaluation(principal.organizationId, pilotId, binding.g1EvaluationId),
      this.processStore.findEquipmentConfiguration(
        principal.organizationId,
        binding.equipmentConfigurationId,
      ),
      this.processStore.findProcessConfiguration(
        principal.organizationId,
        binding.processConfigurationId,
      ),
      this.processStore.findProcessEnvelope(principal.organizationId, binding.processEnvelopeId),
      this.processStore.findEvaluation(principal.organizationId, pilotId, binding.g2EvaluationId),
    ]);
    if (
      !passport ||
      !g1 ||
      !equipment ||
      !process ||
      !envelope ||
      !g2 ||
      g1.result.gate !== 'G1' ||
      g2.result.gate !== 'G2' ||
      passport.projectId !== projectId ||
      passport.pilotId !== pilotId ||
      equipment.pilotId !== pilotId ||
      process.pilotId !== pilotId ||
      envelope.pilotId !== pilotId
    ) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'One or more readiness binding records are unavailable in this pilot.',
      );
    }
    const actualProduct = await this.processStore.findProduct(
      principal.organizationId,
      passport.productId,
    );
    if (
      !actualProduct ||
      actualProduct.materialIdentityId !== binding.materialIdentityId ||
      actualProduct.materialIdentityKey !== binding.materialIdentityKey
    ) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'The readiness material binding does not match the passport product identity.',
      );
    }
  }

  private async verifiedEvidenceRecord(
    organizationId: string,
    recordId: string | null,
    contentSha256: string | null,
    expectedKind: string,
  ): Promise<boolean> {
    if (recordId === null || contentSha256 === null) return false;
    const [record, verification] = await Promise.all([
      this.evidenceStore.getRecord(organizationId, recordId),
      this.evidenceStore.findLatestVerification(organizationId, 'EvidenceRecord', recordId),
    ]);
    return (
      record?.kind === expectedKind &&
      record.contentHash === contentSha256 &&
      verification?.outcome === 'VERIFIED'
    );
  }

  private async verifiedClassifiedEvidenceRecord(
    organizationId: string,
    evidence: ReadinessEvidenceRef,
  ): Promise<boolean> {
    if (evidence.sourceRevision !== 1) return false;
    const [record, verification] = await Promise.all([
      this.evidenceStore.getRecord(organizationId, evidence.sourceRecordId),
      this.evidenceStore.findLatestVerification(
        organizationId,
        'EvidenceRecord',
        evidence.sourceRecordId,
      ),
    ]);
    const classification = persistedReadinessEvidenceClassification(record?.dataReference);
    return (
      record?.kind === READINESS_EVIDENCE_RECORD_KINDS.ITEM &&
      record.contentHash === evidence.contentSha256 &&
      verification?.outcome === 'VERIFIED' &&
      classification !== null &&
      classification.evidenceType === evidence.evidenceType &&
      classification.pinKind === evidence.pinKind &&
      classification.dataClassification === evidence.dataClassification
    );
  }

  private async verifyReadinessEvidence(
    organizationId: string,
    pilotId: string,
    evidence: ReadinessEvidenceRef,
  ): Promise<boolean> {
    if (
      evidence.validity !== 'VERIFIED' ||
      evidence.evidenceType === 'ASSUMED' ||
      evidence.pinKind === 'FIXTURE_ASSUMPTION'
    ) {
      return false;
    }
    switch (evidence.sourceRecordType) {
      case 'EvidenceRecord':
        return this.verifiedClassifiedEvidenceRecord(organizationId, evidence);
      case 'FeedstockPassport': {
        const record = await this.processStore.findPassport(
          organizationId,
          evidence.sourceRecordId,
        );
        return (
          record?.pilotId === pilotId &&
          record.snapshotSha256 === evidence.contentSha256 &&
          record.revision === evidence.sourceRevision &&
          record.validity === 'VALID'
        );
      }
      case 'EquipmentConfiguration': {
        const record = await this.processStore.findEquipmentConfiguration(
          organizationId,
          evidence.sourceRecordId,
        );
        return (
          record?.pilotId === pilotId &&
          record.contentSha256 === evidence.contentSha256 &&
          record.revision === evidence.sourceRevision &&
          record.validity === 'VALID'
        );
      }
      case 'ProcessConfiguration': {
        const record = await this.processStore.findProcessConfiguration(
          organizationId,
          evidence.sourceRecordId,
        );
        return (
          record?.pilotId === pilotId &&
          record.contentSha256 === evidence.contentSha256 &&
          record.revision === evidence.sourceRevision &&
          record.validity === 'VALID'
        );
      }
      case 'ProcessEnvelope': {
        const record = await this.processStore.findProcessEnvelope(
          organizationId,
          evidence.sourceRecordId,
        );
        return (
          record?.pilotId === pilotId &&
          record.snapshotSha256 === evidence.contentSha256 &&
          record.revision === evidence.sourceRevision &&
          record.validity === 'VALID'
        );
      }
      case 'GateEvaluation': {
        const record = await this.processStore.findEvaluation(
          organizationId,
          pilotId,
          evidence.sourceRecordId,
        );
        return (
          record?.snapshotSha256 === evidence.contentSha256 &&
          evidence.sourceRevision === 1 &&
          record.validity === 'VALID'
        );
      }
      default:
        return false;
    }
  }

  private async requirePilot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredPilot> {
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const pilot = await this.processStore.findPilot(principal.organizationId, pilotId);
    if (!pilot || pilot.projectId !== projectId)
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.');
    return pilot;
  }

  private async requirePolicy(
    principal: AuthenticatedPrincipal,
    policyId: string,
  ): Promise<StoredReadinessPolicy> {
    const policy = await this.readiness.findPolicy(principal.organizationId, policyId);
    if (!policy) throw new ForgeOpsError('NOT_FOUND', 'The readiness policy is unavailable.');
    return policy;
  }

  private async requireReview(
    principal: AuthenticatedPrincipal,
    reviewId: string,
  ): Promise<StoredReadinessReview> {
    const review = await this.readiness.findReview(principal.organizationId, reviewId);
    if (!review) throw new ForgeOpsError('NOT_FOUND', 'The readiness review is unavailable.');
    return review;
  }

  private async requireActorSeat(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    seat: AuthoritySeatKey,
  ): Promise<void> {
    const assignment = await this.processStore.findSeat(principal.organizationId, pilotId, seat);
    if (!assignment)
      throw new ForgeOpsError('SEAT_VACANT', `${seat} approval requires a named seat.`);
    if (
      assignment.holderPersonId !== principal.personId &&
      assignment.deputyPersonId !== principal.personId
    )
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        `Only the named ${seat} holder or deputy may approve this record.`,
      );
  }

  private authorize(
    principal: AuthenticatedPrincipal,
    action: Parameters<PolicyService['authorize']>[0]['action'],
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private requireIdempotencyKey(idempotencyKey: string): void {
    if (!ProcessAssuranceIdempotencyKeySchema.safeParse(idempotencyKey).success)
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating process-assurance commands require an Idempotency-Key.',
      );
  }

  private async findReadinessReplay(
    principal: AuthenticatedPrincipal,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<string | null> {
    const replay = await this.readiness.findIdempotentResult(
      principal.organizationId,
      scope,
      key,
      fingerprint,
    );
    if (replay === 'mismatch') this.throwIdempotencyMismatch(key);
    if (replay?.resultRef) return replay.resultRef;
    if (replay && !replay.resultRef) this.throwIdempotencyInProgress(key);
    return null;
  }

  private throwIdempotencyMismatch(key: string): never {
    throw new ForgeOpsError(
      'IDEMPOTENCY_KEY_REUSED',
      'This idempotency key was already used for a different command.',
      { idempotencyKey: key },
    );
  }

  private throwIdempotencyInProgress(key: string): never {
    throw new ForgeOpsError(
      'VERSION_CONFLICT',
      'The matching idempotent command is still in progress.',
      { idempotencyKey: key },
    );
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId)
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required.');
    return principal.sessionId;
  }

  private toArtifact(
    artifact: Awaited<ReturnType<ReadinessStore['findArtifact']>> extends infer T
      ? NonNullable<T>
      : never,
  ): IssuedReadinessGoArtifact {
    return {
      id: artifact.id,
      organizationId: artifact.organizationId,
      projectId: artifact.projectId,
      pilotId: artifact.pilotId,
      readinessReviewId: artifact.readinessReviewId ?? artifact.id,
      kind: 'READINESS_GO',
      generatorVersion: READINESS_GENERATOR_VERSION,
      contentSha256: artifact.contentSha256,
      inputSnapshotSha256: artifact.inputSnapshotSha256,
      approvalState: artifact.approvalState,
      dataClassification: artifact.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: artifact.createdAt,
    };
  }
}

function withoutDefinitions(policy: StoredReadinessPolicy) {
  return ReadinessPolicySchema.parse(policy);
}
