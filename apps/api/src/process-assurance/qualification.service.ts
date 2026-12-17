// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  evaluateArtifactEligibility,
  evaluateG4,
  ownerSeatForQualificationGap,
  qualificationClaimEligible,
} from '@forgeops/policy';
import {
  ApproveQualificationDeviationRequestSchema,
  CreateQualificationPackageRequestSchema,
  EvaluateQualificationG4RequestSchema,
  IssueQualificationClaimRequestSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceIdempotencyKeySchema,
  QUALIFICATION_EVIDENCE_RECORD_KINDS,
  QUALIFICATION_GENERATOR_VERSION,
  QualificationEvidenceRecordMetadataSchema,
  QualificationPackageDetailSchema,
  ReviewQualificationPackageRequestSchema,
  canonicalizeJson,
  hashCanonicalJson,
  hashQualificationPackageDefinition,
  qualificationPackageStateForEvaluation,
  type ApproveQualificationDeviationRequest,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type CreateQualificationPackageRequest,
  type DataClassification,
  type EvaluateQualificationG4Request,
  type G4GateSnapshot,
  type IssueQualificationClaimRequest,
  type IssuedQualificationClaim,
  type QualificationApproval,
  type QualificationDomain,
  type QualificationEvidenceLink,
  type QualificationEvidenceLinkInput,
  type QualificationPackageDetail,
  type QualificationPackageState,
  type ReviewQualificationPackageRequest,
  type RequalificationTrigger,
  type RequalificationTriggerInput,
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
  QUALIFICATION_STORE,
  type QualificationStore,
  type StoredQualificationPackage,
} from './qualification.store';
import { READINESS_STORE, type ReadinessStore } from './readiness.store';

const QUALIFICATION_IDEMPOTENCY_SCOPES = {
  createPackage: 'process-assurance.qualification-package.create',
  review: 'process-assurance.qualification-package.approve',
  reviewDeviation: 'process-assurance.qualification-deviation.approve',
  evaluate: 'process-assurance.qualification-package.evaluate',
  issue: 'process-assurance.qualification-claim.issue',
} as const;

@Injectable()
export class QualificationService {
  constructor(
    @Inject(QUALIFICATION_STORE)
    private readonly qualification: QualificationStore,
    @Inject(PROCESS_ASSURANCE_STORE)
    private readonly processStore: ProcessAssuranceStore,
    @Inject(READINESS_STORE)
    private readonly readiness: ReadinessStore,
    @Inject(EVIDENCE_STORE)
    private readonly evidenceStore: EvidenceStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
  ) {}

  async listPackages(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredQualificationPackage[]> {
    this.authorize(principal, 'processAssurance.qualification.read');
    await this.requirePilot(principal, projectId, pilotId);
    return this.qualification.listPackages(principal.organizationId, pilotId);
  }

  async createPackage(
    principal: AuthenticatedPrincipal,
    request: CreateQualificationPackageRequest,
    idempotencyKey: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.qualification.manage');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateQualificationPackageRequestSchema.parse(request);
    const pilot = await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const requestFingerprint = hashCanonicalJson(parsed);
    const replayedPackageId = await this.findQualificationReplay(
      principal,
      QUALIFICATION_IDEMPOTENCY_SCOPES.createPackage,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedPackageId) return this.readPackage(principal, replayedPackageId);

    const packageId = uuidv7();
    const createdAt = new Date().toISOString();
    const snapshotSha256 = hashQualificationPackageDefinition({ id: packageId, ...parsed });
    const requirements = await Promise.all(
      parsed.requirements.map(async (requirement, ordinal) => {
        const requirementId = uuidv7();
        return {
          ...requirement,
          id: requirementId,
          ordinal,
          evidenceLinks: await Promise.all(
            requirement.evidenceLinks.map(async (link) => ({
              ...(await this.admitEvidenceLink(
                principal.organizationId,
                link,
                pilot.dataClassification,
              )),
              id: uuidv7(),
              organizationId: principal.organizationId,
              packageId,
              requirementId,
              createdAt,
            })),
          ),
          deviation:
            requirement.deviation === null
              ? null
              : {
                  ...requirement.deviation,
                  id: uuidv7(),
                  organizationId: principal.organizationId,
                  packageId,
                  requirementId,
                  approved: false,
                  approvedByPersonId: null,
                  approvalEventId: null,
                  boundPackageRevision: 1,
                  boundSnapshotSha256: snapshotSha256,
                  createdAt,
                },
        };
      }),
    );
    const triggers = await Promise.all(
      parsed.triggers.map(async (trigger) => {
        if (
          !(await this.requalificationTriggerMatches(
            principal.organizationId,
            parsed.pilotId,
            trigger,
          ))
        ) {
          throw new ForgeOpsError(
            'MISSING_REQUIRED_INPUT',
            'Requalification triggers must match a current exact process-envelope baseline.',
          );
        }
        return { ...trigger, id: uuidv7() };
      }),
    );
    const domainStates = this.domainStatesFromRequirements(
      requirements.map((requirement) => ({
        domain: requirement.domain,
        disposition: requirement.disposition,
        scoped: requirement.scoped,
      })),
    );
    await this.qualification.createPackage({
      id: packageId,
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      displayKey: parsed.displayKey,
      scope: parsed.scope,
      limits: parsed.limits,
      approvalMethod: parsed.approvalMethod,
      binding: parsed.binding,
      requiredSeats: parsed.requiredSeats,
      snapshotSha256,
      powderQualificationState: domainStates.powder,
      processQualificationState: domainStates.process,
      applicationQualificationState: domainStates.application,
      requirements,
      triggers,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
    return this.readPackage(principal, packageId);
  }

  async review(
    principal: AuthenticatedPrincipal,
    packageId: string,
    request: ReviewQualificationPackageRequest,
    idempotencyKey: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.qualification.review');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ReviewQualificationPackageRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ packageId, ...parsed });
    const replay = await this.processStore.findIdempotentResult(
      principal.organizationId,
      QUALIFICATION_IDEMPOTENCY_SCOPES.review,
      idempotencyKey,
      requestFingerprint,
    );
    if (replay === 'mismatch') this.throwIdempotencyMismatch(idempotencyKey);
    if (replay?.resultRef) return this.readPackage(principal, packageId);
    if (replay && !replay.resultRef) this.throwIdempotencyInProgress(idempotencyKey);

    const qualificationPackage = await this.requirePackage(principal, packageId);
    if (
      qualificationPackage.revision !== parsed.expectedRevision ||
      qualificationPackage.validity !== 'VALID' ||
      qualificationPackage.gateEvaluationId !== null
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Approval must target the current unevaluated qualification snapshot.',
      );
    }
    if (!qualificationPackage.requiredSeats.includes(parsed.seat)) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'The supplied seat is not part of the qualification quorum.',
      );
    }
    if (qualificationPackage.createdByPersonId === principal.personId) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The qualification package creator cannot approve their own snapshot.',
      );
    }
    await this.requireActorSeat(principal, qualificationPackage.pilotId, parsed.seat);
    const approval = await this.processStore.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      seat: parsed.seat,
      roleContext: 'CS5_G4_QUORUM',
      authenticationContext: { idempotencyKey },
      targetType: 'QualificationPackage',
      targetId: qualificationPackage.id,
      targetRevision: qualificationPackage.revision,
      decision: parsed.decision,
      auditAction: 'processAssurance.qualification.review',
      idempotencyKey,
      requestFingerprint,
      idempotencyScope: QUALIFICATION_IDEMPOTENCY_SCOPES.review,
    });
    if (approval.seat !== parsed.seat || approval.decision !== parsed.decision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This qualification authority seat already recorded a different decision for the snapshot.',
      );
    }
    return this.readPackage(principal, packageId);
  }

  async reviewDeviation(
    principal: AuthenticatedPrincipal,
    packageId: string,
    deviationId: string,
    request: ApproveQualificationDeviationRequest,
    idempotencyKey: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.qualification.review');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ApproveQualificationDeviationRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ packageId, deviationId, ...parsed });
    const replay = await this.processStore.findIdempotentResult(
      principal.organizationId,
      QUALIFICATION_IDEMPOTENCY_SCOPES.reviewDeviation,
      idempotencyKey,
      requestFingerprint,
    );
    if (replay === 'mismatch') this.throwIdempotencyMismatch(idempotencyKey);
    if (replay && !replay.resultRef) this.throwIdempotencyInProgress(idempotencyKey);

    const qualificationPackage = await this.requirePackage(principal, packageId);
    if (
      qualificationPackage.revision !== parsed.expectedRevision ||
      qualificationPackage.validity !== 'VALID' ||
      qualificationPackage.gateEvaluationId !== null
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Deviation approval must target the current unevaluated qualification snapshot.',
      );
    }
    const deviation = qualificationPackage.requirements
      .map((requirement) => requirement.deviation)
      .find((candidate) => candidate?.id === deviationId);
    if (!deviation) {
      throw new ForgeOpsError('NOT_FOUND', 'The qualification deviation is unavailable.');
    }
    if (
      deviation.boundPackageRevision !== qualificationPackage.revision ||
      deviation.boundSnapshotSha256 !== qualificationPackage.snapshotSha256
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The deviation is not bound to the current qualification snapshot.',
      );
    }
    if (!qualificationPackage.requiredSeats.includes(parsed.seat)) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'The supplied seat is not part of the qualification quorum.',
      );
    }
    if (qualificationPackage.createdByPersonId === principal.personId) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The qualification package creator cannot approve their own deviation.',
      );
    }
    await this.requireActorSeat(principal, qualificationPackage.pilotId, parsed.seat);
    const approval = await this.processStore.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      seat: parsed.seat,
      roleContext: 'CS5_DEVIATION_APPROVAL',
      authenticationContext: { idempotencyKey },
      targetType: 'QualificationDeviation',
      targetId: deviation.id,
      targetRevision: qualificationPackage.revision,
      decision: parsed.decision,
      auditAction: 'processAssurance.qualification.review',
      idempotencyKey,
      requestFingerprint,
      idempotencyScope: QUALIFICATION_IDEMPOTENCY_SCOPES.reviewDeviation,
    });
    if (approval.seat !== parsed.seat || approval.decision !== parsed.decision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This qualification authority seat already recorded a different deviation decision.',
      );
    }
    if (parsed.decision === 'APPROVE') {
      await this.qualification.approveDeviation({
        organizationId: principal.organizationId,
        packageId: qualificationPackage.id,
        deviationId: deviation.id,
        expectedRevision: qualificationPackage.revision,
        snapshotSha256: qualificationPackage.snapshotSha256,
        approvedByPersonId: principal.personId,
        approvalEventId: approval.id,
      });
    }
    return this.readPackage(principal, packageId);
  }

  async evaluate(
    principal: AuthenticatedPrincipal,
    packageId: string,
    request: EvaluateQualificationG4Request,
    idempotencyKey: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.gate.evaluate');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = EvaluateQualificationG4RequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ packageId, ...parsed });
    const replayedEvaluationId = await this.findQualificationReplay(
      principal,
      QUALIFICATION_IDEMPOTENCY_SCOPES.evaluate,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedEvaluationId) return this.readPackage(principal, packageId);

    const qualificationPackage = await this.requirePackage(principal, packageId);
    if (
      qualificationPackage.revision !== parsed.expectedRevision ||
      qualificationPackage.gateEvaluationId !== null ||
      qualificationPackage.validity !== 'VALID'
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'G4 must target the current unevaluated qualification snapshot.',
      );
    }
    const snapshot = await this.buildSnapshot(principal, qualificationPackage);
    const result = evaluateG4(snapshot);
    const gapOwners: Record<string, { seat: string; personId: string | null }> = {};
    for (const gap of result.gaps) {
      const seat = ownerSeatForQualificationGap(gap.code);
      const assignment = await this.processStore.findSeat(
        principal.organizationId,
        qualificationPackage.pilotId,
        seat,
      );
      gapOwners[gap.code] = { seat, personId: assignment?.holderPersonId ?? null };
    }
    const packageState = qualificationPackageStateForEvaluation(result);
    await this.qualification.persistEvaluation({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: qualificationPackage.projectId,
      pilotId: qualificationPackage.pilotId,
      packageId: qualificationPackage.id,
      expectedRevision: qualificationPackage.revision,
      evaluatorPersonId: principal.personId,
      evaluatorSessionId: this.requireSession(principal),
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result,
      packageState,
      domainStates: this.domainStatesFromRequirements(
        qualificationPackage.requirements.map((requirement) => ({
          domain: requirement.domain,
          disposition: requirement.disposition,
          scoped: requirement.scoped,
        })),
        packageState,
      ),
      gapOwners,
      idempotencyKey,
      requestFingerprint,
    });
    return this.readPackage(principal, packageId);
  }

  async issue(
    principal: AuthenticatedPrincipal,
    packageId: string,
    request: IssueQualificationClaimRequest,
    idempotencyKey: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.qualification.issue');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = IssueQualificationClaimRequestSchema.parse(request);
    const requestFingerprint = hashCanonicalJson({ packageId, ...parsed });
    const replayedArtifactId = await this.findQualificationReplay(
      principal,
      QUALIFICATION_IDEMPOTENCY_SCOPES.issue,
      idempotencyKey,
      requestFingerprint,
    );
    if (replayedArtifactId) return this.readPackage(principal, packageId);

    const qualificationPackage = await this.requirePackage(principal, packageId);
    if (
      qualificationPackage.revision !== parsed.expectedRevision ||
      qualificationPackage.validity !== 'VALID' ||
      qualificationPackage.gateEvaluationId !== parsed.evaluationId ||
      !['PASS', 'PASS_WITH_CONSTRAINT'].includes(qualificationPackage.state)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Only the current replayed G4 PASS result may be issued.',
      );
    }
    if (await this.qualification.findArtifact(principal.organizationId, packageId)) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This qualification snapshot already has an issued artifact.',
      );
    }

    const [evaluation, g1, g2, g3, pilot] = await Promise.all([
      this.qualification.findEvaluation(principal.organizationId, packageId, parsed.evaluationId),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g1EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g2EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g3EvaluationId,
      ),
      this.processStore.findPilot(principal.organizationId, qualificationPackage.pilotId),
    ]);
    if (!evaluation || !g1 || !g2 || !g3 || !pilot) {
      throw new ForgeOpsError('ARTIFACT_NOT_ELIGIBLE', 'Required G1–G4 lineage is unavailable.');
    }
    const issuedAt = Date.now();
    if (
      evaluation.snapshot.requirements.some((requirement) => {
        const expiresAt = requirement.deviation?.expiresAt;
        return expiresAt !== null && expiresAt !== undefined && Date.parse(expiresAt) <= issuedAt;
      })
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Qualification claim issuance is blocked because a bound deviation expired.',
      );
    }
    if (!qualificationClaimEligible(evaluation.result)) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Qualification claim issuance requires a current G4 PASS.',
      );
    }
    const eligibility = evaluateArtifactEligibility({
      artifactKind: 'QUALIFICATION_CLAIM',
      g1Evaluation: g1.result,
      g2Evaluation: g2.result,
      g3Evaluation: g3.result,
      g4Evaluation: evaluation.result,
      g1Stale: g1.validity !== 'VALID',
      g2Stale: g2.validity !== 'VALID',
      g3Stale: g3.validity !== 'VALID',
      g4Stale: evaluation.validity !== 'VALID',
      productionReleaseRequested: false,
    });
    if (eligibility.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        `Qualification artifact denied: ${eligibility.reason}.`,
      );
    }

    const inputSnapshot = {
      generatorVersion: QUALIFICATION_GENERATOR_VERSION,
      packageId: qualificationPackage.id,
      packageRevision: evaluation.snapshot.packageRevision,
      packageSnapshotSha256: evaluation.snapshot.packageSnapshotSha256,
      evaluation: evaluation.result,
      requirements: evaluation.snapshot.requirements,
      triggers: evaluation.snapshot.triggers,
      approvals: (
        await this.processStore.listApprovals(
          principal.organizationId,
          'QualificationPackage',
          qualificationPackage.id,
          evaluation.snapshot.packageRevision,
        )
      )
        .filter((approval) => approval.seat !== null)
        .map((approval) => ({
          personId: approval.actorPersonId,
          seat: approval.seat as AuthoritySeatKey,
          decision: approval.decision,
          approvalEventId: approval.id,
          targetRevision: approval.targetRevision,
        })),
      dataClassification: evaluation.snapshot.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
    };
    const content = Buffer.from(canonicalizeJson(inputSnapshot), 'utf8');
    const contentSha256 = createHash('sha256').update(content).digest('hex');
    await this.qualification.issueArtifact({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: qualificationPackage.projectId,
      pilotId: qualificationPackage.pilotId,
      packageId: qualificationPackage.id,
      passportId: qualificationPackage.binding.passportId,
      envelopeId: qualificationPackage.binding.processEnvelopeId,
      readinessReviewId: qualificationPackage.binding.readinessReviewId,
      generatorVersion: QUALIFICATION_GENERATOR_VERSION,
      content,
      contentSha256,
      inputSnapshot,
      inputSnapshotSha256: hashCanonicalJson(inputSnapshot),
      approvalState: qualificationPackage.state,
      dataClassification: pilot.dataClassification,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint,
    });
    return this.readPackage(principal, packageId);
  }

  async readPackage(
    principal: AuthenticatedPrincipal,
    packageId: string,
  ): Promise<QualificationPackageDetail> {
    this.authorize(principal, 'processAssurance.qualification.read');
    const qualificationPackage = await this.requirePackage(principal, packageId);
    const evaluation = qualificationPackage.gateEvaluationId
      ? await this.qualification.findEvaluation(
          principal.organizationId,
          qualificationPackage.id,
          qualificationPackage.gateEvaluationId,
        )
      : null;
    const approvalRevision = evaluation?.snapshot.packageRevision ?? qualificationPackage.revision;
    const [storedApprovals, gaps, gapWorkItems, artifact, g0, g1, g2, g3] = await Promise.all([
      this.processStore.listApprovals(
        principal.organizationId,
        'QualificationPackage',
        qualificationPackage.id,
        approvalRevision,
      ),
      this.qualification.listGaps(principal.organizationId, qualificationPackage.id),
      this.qualification.listGapWorkItems(principal.organizationId, qualificationPackage.id),
      this.qualification.findArtifact(principal.organizationId, qualificationPackage.id),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g0EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g1EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g2EvaluationId,
      ),
      this.processStore.findEvaluation(
        principal.organizationId,
        qualificationPackage.pilotId,
        qualificationPackage.binding.g3EvaluationId,
      ),
    ]);
    const approvals: QualificationApproval[] = storedApprovals
      .filter((approval) => approval.seat !== null)
      .map((approval) => ({
        personId: approval.actorPersonId,
        seat: approval.seat as AuthoritySeatKey,
        decision: approval.decision,
        approvalEventId: approval.id,
        targetRevision: approval.targetRevision,
      }));
    const workByGap = new Map(gapWorkItems.map((item) => [item.gapId, item]));
    const namedApprover =
      approvals.find(
        (approval) => approval.decision === 'APPROVE' && approval.seat === 'QUALITY',
      ) ??
      approvals.find((approval) => approval.decision === 'APPROVE') ??
      null;
    return QualificationPackageDetailSchema.parse({
      ...qualificationPackage,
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
        gates: {
          G0: g0?.result.status ?? null,
          G1: g1?.result.status ?? null,
          G2: g2?.result.status ?? null,
          G3: g3?.result.status ?? null,
          G4: evaluation?.result.status ?? null,
        },
        snapshotHash: qualificationPackage.snapshotSha256,
        validity: qualificationPackage.validity,
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId: namedApprover?.personId ?? null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  async readArtifact(principal: AuthenticatedPrincipal, packageId: string): Promise<Uint8Array> {
    this.authorize(principal, 'processAssurance.qualification.read');
    const artifact = await this.qualification.findArtifact(principal.organizationId, packageId);
    if (!artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The qualification artifact is unavailable.');
    }
    return artifact.content;
  }

  private async buildSnapshot(
    principal: AuthenticatedPrincipal,
    qualificationPackage: StoredQualificationPackage,
  ): Promise<G4GateSnapshot> {
    const binding = qualificationPackage.binding;
    const [passport, g0, g1, envelope, g2, readiness, g3, approvals, occupiedSeats, pilot] =
      await Promise.all([
        this.processStore.findPassport(principal.organizationId, binding.passportId),
        this.processStore.findEvaluation(
          principal.organizationId,
          qualificationPackage.pilotId,
          binding.g0EvaluationId,
        ),
        this.processStore.findEvaluation(
          principal.organizationId,
          qualificationPackage.pilotId,
          binding.g1EvaluationId,
        ),
        this.processStore.findProcessEnvelope(principal.organizationId, binding.processEnvelopeId),
        this.processStore.findEvaluation(
          principal.organizationId,
          qualificationPackage.pilotId,
          binding.g2EvaluationId,
        ),
        this.readiness.findReview(principal.organizationId, binding.readinessReviewId),
        this.processStore.findEvaluation(
          principal.organizationId,
          qualificationPackage.pilotId,
          binding.g3EvaluationId,
        ),
        this.processStore.listApprovals(
          principal.organizationId,
          'QualificationPackage',
          qualificationPackage.id,
          qualificationPackage.revision,
        ),
        this.occupiedSeats(principal.organizationId, qualificationPackage.pilotId),
        this.processStore.findPilot(principal.organizationId, qualificationPackage.pilotId),
      ]);

    const readinessEvaluation = readiness?.gateEvaluationId
      ? await this.readiness.findEvaluation(
          principal.organizationId,
          readiness.id,
          readiness.gateEvaluationId,
        )
      : null;
    const passportProduct = passport
      ? await this.processStore.findProduct(principal.organizationId, passport.productId)
      : null;

    const evidenceBindingMatches = (
      await Promise.all(
        qualificationPackage.requirements.flatMap((requirement) =>
          requirement.evidenceLinks.map((link) =>
            this.evidenceLinkMatches(
              principal.organizationId,
              link,
              pilot?.dataClassification ?? 'SYNTHETIC',
            ),
          ),
        ),
      )
    ).every(Boolean);
    const triggerBindingMatches = (
      await Promise.all(
        qualificationPackage.triggers.map((trigger) =>
          this.requalificationTriggerMatches(
            principal.organizationId,
            qualificationPackage.pilotId,
            trigger,
          ),
        ),
      )
    ).every(Boolean);

    const bindingMatches =
      passport?.id === binding.passportId &&
      passport.evaluationId === binding.g1EvaluationId &&
      passportProduct?.materialIdentityId === binding.materialIdentityId &&
      passportProduct.materialIdentityKey === binding.materialIdentityKey &&
      g0?.id === binding.g0EvaluationId &&
      g0.snapshotSha256 === binding.g0SnapshotSha256 &&
      g0.validity === 'VALID' &&
      g1?.id === binding.g1EvaluationId &&
      g1.snapshotSha256 === binding.g1SnapshotSha256 &&
      g1.validity === 'VALID' &&
      envelope?.id === binding.processEnvelopeId &&
      envelope.materialIdentityId === binding.materialIdentityId &&
      envelope.gateEvaluationId === binding.g2EvaluationId &&
      g2?.id === binding.g2EvaluationId &&
      g2.snapshotSha256 === binding.g2SnapshotSha256 &&
      g2.validity === 'VALID' &&
      readiness?.id === binding.readinessReviewId &&
      readiness.validity === 'VALID' &&
      readiness.gateEvaluationId === binding.g3EvaluationId &&
      g3?.id === binding.g3EvaluationId &&
      g3.readinessReviewId === binding.readinessReviewId &&
      g3.snapshotSha256 === binding.g3SnapshotSha256 &&
      g3.validity === 'VALID' &&
      readinessEvaluation?.id === binding.g3EvaluationId &&
      readinessEvaluation?.validity === 'VALID';

    return {
      gate: 'G4',
      packageId: qualificationPackage.id,
      packageRevision: qualificationPackage.revision,
      packageSnapshotSha256: qualificationPackage.snapshotSha256,
      packageCurrent: qualificationPackage.validity === 'VALID',
      configurationDriftDetected:
        !bindingMatches || !evidenceBindingMatches || !triggerBindingMatches,
      scope: qualificationPackage.scope,
      limits: qualificationPackage.limits,
      approvalMethod: qualificationPackage.approvalMethod,
      binding,
      bindingMatches: Boolean(bindingMatches),
      g0Status: g0?.result.status ?? null,
      g0Stale: g0 ? g0.validity !== 'VALID' : true,
      g1Status: g1?.result.status ?? null,
      g1Stale: g1 ? g1.validity !== 'VALID' : true,
      g2Status: g2?.result.status ?? null,
      g2Stale: g2 ? g2.validity !== 'VALID' : true,
      g3Status: g3?.result.status ?? null,
      g3Stale: g3 ? g3.validity !== 'VALID' : true,
      evidenceBindingMatches,
      evaluatedAt: new Date().toISOString(),
      requiredSeats: qualificationPackage.requiredSeats,
      occupiedSeats,
      approvals: approvals
        .filter((approval) => approval.seat !== null)
        .map((approval) => ({
          personId: approval.actorPersonId,
          seat: approval.seat as AuthoritySeatKey,
          decision: approval.decision,
          approvalEventId: approval.id,
          targetRevision: approval.targetRevision,
        })),
      packageCreatorPersonId: qualificationPackage.createdByPersonId,
      requirements: qualificationPackage.requirements,
      triggers: qualificationPackage.triggers,
      productionReleaseRequested: false,
      productionReleaseState: 'NOT_AUTHORIZED',
      dataClassification: pilot?.dataClassification ?? 'SYNTHETIC',
    };
  }

  private qualificationEvidenceMetadata(dataReference: string | undefined) {
    if (!dataReference) return null;
    try {
      const parsed = QualificationEvidenceRecordMetadataSchema.safeParse(JSON.parse(dataReference));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  private async admitEvidenceLink(
    organizationId: string,
    link: QualificationEvidenceLinkInput,
    dataClassification: DataClassification,
  ): Promise<
    QualificationEvidenceLinkInput &
      Pick<
        QualificationEvidenceLink,
        | 'accepted'
        | 'current'
        | 'representative'
        | 'acceptedByPersonId'
        | 'acceptedAt'
        | 'dataClassification'
      >
  > {
    if (link.sourceRevision !== 1) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'CS5 currently admits only immutable EvidenceRecord revision 1 sources.',
      );
    }
    const [record, verification] = await Promise.all([
      this.evidenceStore.getRecord(organizationId, link.sourceRecordId),
      this.evidenceStore.findLatestVerification(
        organizationId,
        'EvidenceRecord',
        link.sourceRecordId,
      ),
    ]);
    const metadata = this.qualificationEvidenceMetadata(record?.dataReference);
    if (
      !record ||
      record.kind !== QUALIFICATION_EVIDENCE_RECORD_KINDS[link.evidenceClass] ||
      record.contentHash !== link.contentSha256 ||
      verification?.outcome !== 'VERIFIED' ||
      metadata === null ||
      metadata.evidenceClass !== link.evidenceClass ||
      metadata.dataClassification !== dataClassification
    ) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Qualification evidence must match a current verified, persistently classified source record.',
      );
    }
    return {
      ...link,
      accepted: true,
      current: true,
      representative: metadata.representative,
      acceptedByPersonId: verification.verifiedByPersonId,
      acceptedAt: verification.verifiedAt,
      dataClassification: metadata.dataClassification,
    };
  }

  private async evidenceLinkMatches(
    organizationId: string,
    link: QualificationEvidenceLink,
    dataClassification: DataClassification,
  ): Promise<boolean> {
    if (link.sourceRevision !== 1) return false;
    const [record, verification] = await Promise.all([
      this.evidenceStore.getRecord(organizationId, link.sourceRecordId),
      this.evidenceStore.findLatestVerification(
        organizationId,
        'EvidenceRecord',
        link.sourceRecordId,
      ),
    ]);
    const metadata = this.qualificationEvidenceMetadata(record?.dataReference);
    return (
      record?.kind === QUALIFICATION_EVIDENCE_RECORD_KINDS[link.evidenceClass] &&
      record.contentHash === link.contentSha256 &&
      verification?.outcome === 'VERIFIED' &&
      verification.verifiedByPersonId === link.acceptedByPersonId &&
      verification.verifiedAt === link.acceptedAt &&
      metadata?.evidenceClass === link.evidenceClass &&
      metadata.representative === link.representative &&
      metadata.dataClassification === dataClassification &&
      link.dataClassification === dataClassification &&
      link.accepted &&
      link.current
    );
  }

  private async requalificationTriggerMatches(
    organizationId: string,
    pilotId: string,
    trigger: RequalificationTriggerInput | RequalificationTrigger,
  ): Promise<boolean> {
    const envelope = await this.processStore.findProcessEnvelope(
      organizationId,
      trigger.monitoredRecordId,
    );
    return (
      trigger.monitoredRecordType === 'ProcessEnvelope' &&
      trigger.active &&
      envelope?.pilotId === pilotId &&
      envelope.revision === trigger.baselineRevision &&
      envelope.snapshotSha256 === trigger.baselineSha256 &&
      envelope.validity === 'VALID'
    );
  }

  private domainStatesFromRequirements(
    requirements: Array<{
      domain: QualificationDomain;
      disposition: string;
      scoped: boolean;
    }>,
    evaluatedState?: QualificationPackageState,
  ): {
    powder: QualificationPackageState;
    process: QualificationPackageState;
    application: QualificationPackageState;
  } {
    const forDomain = (domain: QualificationDomain): QualificationPackageState => {
      const rows = requirements.filter((requirement) => requirement.domain === domain);
      if (rows.length === 0) return evaluatedState ?? 'DRAFT';
      if (rows.some((row) => row.scoped && row.disposition === 'OPEN')) {
        return evaluatedState === 'FAIL' ? 'FAIL' : 'IN_REVIEW';
      }
      if (rows.some((row) => row.scoped && row.disposition === 'DEVIATED')) {
        return evaluatedState ?? 'PASS_WITH_CONSTRAINT';
      }
      return evaluatedState ?? 'PASS';
    };
    return {
      powder: forDomain('POWDER'),
      process: forDomain('PROCESS'),
      application: forDomain('APPLICATION'),
    };
  }

  private async occupiedSeats(
    organizationId: string,
    pilotId: string,
  ): Promise<AuthoritySeatKey[]> {
    const seats: AuthoritySeatKey[] = [
      'TECHNICAL',
      'MATERIALS',
      'PROCESS',
      'QUALITY',
      'SAFETY',
      'APPLICATION',
    ];
    const occupied: AuthoritySeatKey[] = [];
    for (const seat of seats) {
      const assignment = await this.processStore.findSeat(organizationId, pilotId, seat);
      if (assignment) occupied.push(seat);
    }
    return occupied;
  }

  private async requirePilot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredPilot> {
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const pilot = await this.processStore.findPilot(principal.organizationId, pilotId);
    if (!pilot || pilot.projectId !== projectId) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.');
    }
    return pilot;
  }

  private async requirePackage(
    principal: AuthenticatedPrincipal,
    packageId: string,
  ): Promise<StoredQualificationPackage> {
    const qualificationPackage = await this.qualification.findPackage(
      principal.organizationId,
      packageId,
    );
    if (!qualificationPackage) {
      throw new ForgeOpsError('NOT_FOUND', 'The qualification package is unavailable.');
    }
    return qualificationPackage;
  }

  private async requireActorSeat(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    seat: AuthoritySeatKey,
  ): Promise<void> {
    const assignment = await this.processStore.findSeat(principal.organizationId, pilotId, seat);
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
    if (!ProcessAssuranceIdempotencyKeySchema.safeParse(idempotencyKey).success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating process-assurance commands require an Idempotency-Key.',
      );
    }
  }

  private async findQualificationReplay(
    principal: AuthenticatedPrincipal,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<string | null> {
    const replay = await this.qualification.findIdempotentResult(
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
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required.');
    }
    return principal.sessionId;
  }

  private toArtifact(
    artifact: NonNullable<Awaited<ReturnType<QualificationStore['findArtifact']>>>,
  ): IssuedQualificationClaim {
    return {
      id: artifact.id,
      organizationId: artifact.organizationId,
      projectId: artifact.projectId,
      pilotId: artifact.pilotId,
      qualificationPackageId: artifact.qualificationPackageId ?? artifact.id,
      kind: 'QUALIFICATION_CLAIM',
      generatorVersion: QUALIFICATION_GENERATOR_VERSION,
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
