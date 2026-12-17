// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import {
  ALWAYS_ON_G1_DOMAINS,
  ApplicabilityRuleSchema,
  ArtifactEligibilityRequestSchema,
  EvidenceTypeSchema,
  G0GateSnapshotSchema,
  G2GateSnapshotSchema,
  G3GateSnapshotSchema,
  G4GateSnapshotSchema,
  GateEvaluationResultSchema,
  GateSnapshotSchema,
  MatrixReleaseDecisionSchema,
  MatrixReviewDecisionSchema,
  SeatAssignmentRequestSchema,
  type ApplicabilityRule,
  type EvidenceDomain,
  type EvidenceType,
  type GateEvaluationResult,
  type GateGap,
  type GateId,
  type GateSnapshot,
  type InvokedRequirement,
} from '@forgeops/shared';

import { deny, type PolicyDecision } from './policy';
import { evaluateG2 } from './process-assurance-process';
import { evaluateG3 } from './process-assurance-readiness';
import { evaluateG4 } from './process-assurance-qualification';

const MatrixInputSchema = z.object({
  rules: z.array(ApplicabilityRuleSchema).min(1),
});

const GatedSnapshotInputSchema = z.object({
  snapshot: GateSnapshotSchema,
  rules: z.array(ApplicabilityRuleSchema).min(1),
});

function closedFail(gate: GateId, gaps: GateGap[]): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate,
    status: 'FAIL',
    ruleIds: [],
    gaps,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function prohibited(gate: GateId, message: string): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate,
    status: 'PROHIBITED',
    ruleIds: [],
    gaps: [{ domain: null, code: 'DEFAULT_DENY', message }],
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function requirementKey(requirement: InvokedRequirement): string {
  return JSON.stringify([requirement.id, requirement.revision]);
}

function sameRequirements(
  expected: readonly InvokedRequirement[],
  actual: readonly InvokedRequirement[],
): boolean {
  const expectedKeys = new Set(expected.map(requirementKey));
  const actualKeys = new Set(actual.map(requirementKey));

  if (
    expectedKeys.size !== expected.length ||
    actualKeys.size !== actual.length ||
    expectedKeys.size !== actualKeys.size
  ) {
    return false;
  }

  return [...expectedKeys].every((key) => actualKeys.has(key));
}

function predicateMatches(rule: ApplicabilityRule, snapshot: GateSnapshot): boolean {
  const { predicates } = rule;

  if (
    predicates.identityKey !== null &&
    predicates.identityKey !== snapshot.targetMaterialIdentityKey
  ) {
    return false;
  }

  if (predicates.designation !== null && predicates.designation !== snapshot.designation) {
    return false;
  }

  if (predicates.isCandidate !== null && predicates.isCandidate !== snapshot.isCandidate) {
    return false;
  }

  if (predicates.isNewProduct !== null && predicates.isNewProduct !== snapshot.isNewProduct) {
    return false;
  }

  if (predicates.criticality !== null && predicates.criticality !== snapshot.criticality) {
    return false;
  }

  if (
    predicates.intendedEvidenceUse !== null &&
    predicates.intendedEvidenceUse !== snapshot.intendedEvidenceUse
  ) {
    return false;
  }

  if (
    predicates.supplierManufacturingChange !== null &&
    (snapshot.supplierManufacturingChange === null ||
      predicates.supplierManufacturingChange.supplierChanged !==
        snapshot.supplierManufacturingChange.supplierChanged ||
      predicates.supplierManufacturingChange.manufacturingRouteChanged !==
        snapshot.supplierManufacturingChange.manufacturingRouteChanged)
  ) {
    return false;
  }

  if (
    predicates.invokedRequirements !== null &&
    !sameRequirements(predicates.invokedRequirements, snapshot.invokedRequirements)
  ) {
    return false;
  }

  return true;
}

function typePermitted(rule: ApplicabilityRule, evidenceType: EvidenceType): boolean {
  return rule.permittedEvidenceTypes.includes(evidenceType);
}

function evaluateEvidenceItem(
  domain: EvidenceDomain,
  item: GateSnapshot['evidence'][number],
  targetMaterialIdentityKey: string,
  permittingRules: ApplicabilityRule[],
): GateGap | null {
  if (item.materialIdentityKey !== targetMaterialIdentityKey) {
    return {
      domain,
      code: 'EQUIVALENCE_REFUSED',
      message: 'Evidence from a different material identity cannot satisfy this target.',
    };
  }

  if (item.pinKind === 'FIXTURE_ASSUMPTION') {
    return {
      domain,
      code: 'FIXTURE_ASSUMPTION_NOT_EVIDENCE',
      message: 'FIXTURE_ASSUMPTION cannot satisfy a required-evidence predicate.',
    };
  }

  if (item.evidenceType === EvidenceTypeSchema.enum.ASSUMED) {
    return {
      domain,
      code: 'ASSUMED_NOT_EVIDENCE',
      message: 'ASSUMED cannot satisfy a required-evidence predicate.',
    };
  }

  if (item.validity === 'NON_COMPARABLE') {
    return {
      domain,
      code: 'NON_COMPARABLE',
      message: 'Incompatible or insufficient characterization methods are NON_COMPARABLE.',
    };
  }

  if (item.validity !== 'VERIFIED') {
    return {
      domain,
      code: 'EVIDENCE_NOT_VERIFIED',
      message: `Required ${domain} evidence is not verified.`,
    };
  }

  const supplierDeclared = item.evidenceType === EvidenceTypeSchema.enum.SUPPLIER_DECLARED;

  if (supplierDeclared) {
    const explicitlyAllowed = permittingRules.some((rule) =>
      typePermitted(rule, item.evidenceType),
    );

    if (!explicitlyAllowed) {
      return {
        domain,
        code: 'SUPPLIER_DECLARED_NOT_PERMITTED',
        message:
          'SUPPLIER_DECLARED satisfies a predicate only when the released rule explicitly permits that type.',
      };
    }
  }

  const permittedSomewhere = permittingRules.some((rule) => typePermitted(rule, item.evidenceType));

  if (!permittedSomewhere) {
    return {
      domain,
      code: 'EVIDENCE_TYPE_NOT_PERMITTED',
      message: `${item.evidenceType} is not permitted for ${domain}.`,
    };
  }

  return null;
}

function evaluateRequiredDomain(
  domain: EvidenceDomain,
  snapshot: GateSnapshot,
  matchingRules: ApplicabilityRule[],
): GateGap | null {
  const permittingRules = matchingRules.filter((rule) => rule.requiredDomains.includes(domain));
  const items = snapshot.evidence.filter((candidate) => candidate.domain === domain);

  if (items.length === 0) {
    return {
      domain,
      code: 'EVIDENCE_MISSING',
      message: `Required ${domain} evidence is absent.`,
    };
  }

  const failures = items
    .map((item) =>
      evaluateEvidenceItem(domain, item, snapshot.targetMaterialIdentityKey, permittingRules),
    )
    .filter((gap): gap is GateGap => gap !== null);

  if (failures.length !== items.length) {
    return null;
  }

  // Stable diagnostics must not vary with the client-provided evidence ordering.
  return failures.sort((left, right) => left.code.localeCompare(right.code))[0] ?? null;
}

export function evaluateG0(input: unknown): GateEvaluationResult {
  try {
    const rawSnapshot =
      input && typeof input === 'object' && 'snapshot' in input
        ? (input as { snapshot: unknown }).snapshot
        : input;
    const genericSnapshot = GateSnapshotSchema.safeParse(rawSnapshot);
    if (genericSnapshot.success && genericSnapshot.data.gate !== 'G0') {
      return closedFail('G0', [
        {
          domain: null,
          code: 'GATE_MISMATCH',
          message: 'G0 evaluator received a non-G0 snapshot.',
        },
      ]);
    }

    const parsed = G0GateSnapshotSchema.safeParse(rawSnapshot);

    if (!parsed.success) {
      return closedFail('G0', [
        { domain: null, code: 'SNAPSHOT_INVALID', message: 'G0 input failed validation.' },
      ]);
    }

    const snapshot = parsed.data;

    if (snapshot.criticality === 'UNCLASSIFIED') {
      return prohibited('G0', 'Unclassified criticality fails closed.');
    }

    const gaps: GateGap[] = [];

    if (!snapshot.intakeComplete) {
      gaps.push({
        domain: null,
        code: 'INTAKE_INCOMPLETE',
        message: 'Application intake is incomplete.',
      });
    }

    if (
      !snapshot.requirementsBaselinePresent ||
      !snapshot.baselineFrozen ||
      !snapshot.baselineReleased
    ) {
      gaps.push({
        domain: null,
        code: 'MISSING_BASELINE',
        message: 'A frozen released requirements baseline is required before G0 can pass.',
      });
    }

    if (!snapshot.analoguesRecorded) {
      gaps.push({
        domain: null,
        code: 'ANALOGUES_MISSING',
        message: 'G0 requires explicit analogue records; analogue is not inferred.',
      });
    }

    if (snapshot.requestedDisposition === 'FEASIBLE' && !snapshot.technicalApproverPresent) {
      gaps.push({
        domain: null,
        code: 'MISSING_APPROVER',
        message: 'FEASIBLE requires a named technical approver.',
      });
    }

    if (
      snapshot.requestedDisposition === 'FEASIBLE' &&
      snapshot.governingSpecRevision === 'ISSUE_UNVERIFIED'
    ) {
      gaps.push({
        domain: null,
        code: 'ISSUE_UNVERIFIED',
        message: 'FEASIBLE cannot rest on an unverified governing specification issue.',
      });
    }

    if (
      snapshot.requestedDisposition === 'FEASIBLE' &&
      snapshot.citedFixtureAssumptions.some(
        (assumption) => assumption.verificationState === 'UNVERIFIED',
      )
    ) {
      gaps.push({
        domain: null,
        code: 'FIXTURE_ASSUMPTION_NOT_EVIDENCE',
        message: 'FEASIBLE cannot rest on unverified fixture assumptions.',
      });
    }

    if (gaps.length > 0) {
      return GateEvaluationResultSchema.parse({
        gate: 'G0',
        status: 'FAIL',
        ruleIds: [],
        gaps,
        productionReleaseState: 'NOT_AUTHORIZED',
      });
    }

    return GateEvaluationResultSchema.parse({
      gate: 'G0',
      status: 'PASS',
      ruleIds: [],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  } catch {
    return closedFail('G0', [
      { domain: null, code: 'EVALUATOR_FAULT', message: 'G0 evaluation failed closed.' },
    ]);
  }
}

export function evaluateG1(input: unknown): GateEvaluationResult {
  try {
    const parsed = GatedSnapshotInputSchema.safeParse(input);

    if (!parsed.success) {
      return closedFail('G1', [
        { domain: null, code: 'SNAPSHOT_INVALID', message: 'G1 input failed validation.' },
      ]);
    }

    const { snapshot, rules } = parsed.data;

    if (snapshot.gate !== 'G1') {
      return closedFail(snapshot.gate, [
        {
          domain: null,
          code: 'GATE_MISMATCH',
          message: `G1 evaluator will not silently evaluate ${snapshot.gate}.`,
        },
      ]);
    }

    const matrixOk = MatrixInputSchema.safeParse({ rules });

    if (!matrixOk.success) {
      return prohibited('G1', 'Applicability matrix is not evaluable.');
    }

    if (snapshot.criticality === 'UNCLASSIFIED') {
      return prohibited('G1', 'Unclassified criticality fails closed.');
    }

    if (snapshot.isCandidate === null || snapshot.isNewProduct === null) {
      return prohibited('G1', 'Candidate and new-product status must be classified.');
    }

    if (snapshot.intendedEvidenceUse === null) {
      return prohibited('G1', 'Intended evidence use is unclassified.');
    }

    if (snapshot.supplierManufacturingChange === null) {
      return prohibited('G1', 'Supplier and manufacturing change status is unclassified.');
    }

    if (snapshot.invokedRequirements.length === 0) {
      return prohibited('G1', 'Invoked requirements are unclassified.');
    }

    if (snapshot.evidenceMaterialIdentityKey !== snapshot.targetMaterialIdentityKey) {
      return closedFail('G1', [
        {
          domain: null,
          code: 'EQUIVALENCE_REFUSED',
          message: 'Candidate and evidence material identities must be the same object.',
        },
      ]);
    }

    const matching = [...rules]
      .sort((left, right) => left.order - right.order)
      .filter((rule) => predicateMatches(rule, snapshot));

    if (matching.length === 0) {
      return prohibited('G1', 'No applicability rule matched; default deny.');
    }

    if (matching.some((rule) => rule.defaultAction === 'PROHIBIT')) {
      return prohibited('G1', 'A matching applicability rule prohibits this scope.');
    }

    const required = new Set<EvidenceDomain>();

    for (const domain of ALWAYS_ON_G1_DOMAINS) {
      required.add(domain);
    }

    for (const rule of matching) {
      for (const domain of rule.requiredDomains) {
        required.add(domain);
      }
    }

    const gaps: GateGap[] = [];

    for (const domain of required) {
      const gap = evaluateRequiredDomain(domain, snapshot, matching);

      if (gap) {
        gaps.push(gap);
      }
    }

    if (gaps.length > 0) {
      return GateEvaluationResultSchema.parse({
        gate: 'G1',
        status: 'FAIL',
        ruleIds: matching.map((rule) => rule.id),
        gaps,
        productionReleaseState: 'NOT_AUTHORIZED',
      });
    }

    return GateEvaluationResultSchema.parse({
      gate: 'G1',
      status: 'PASS',
      ruleIds: matching.map((rule) => rule.id),
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  } catch {
    return closedFail('G1', [
      { domain: null, code: 'EVALUATOR_FAULT', message: 'G1 evaluation failed closed.' },
    ]);
  }
}

export function evaluateGate(input: unknown): GateEvaluationResult {
  const rawSnapshot =
    input && typeof input === 'object' && 'snapshot' in input
      ? (input as { snapshot: unknown }).snapshot
      : input;

  if (
    rawSnapshot &&
    typeof rawSnapshot === 'object' &&
    'gate' in rawSnapshot &&
    (rawSnapshot as { gate?: unknown }).gate === 'G4'
  ) {
    if (!G4GateSnapshotSchema.safeParse(rawSnapshot).success) {
      return closedFail('G4', [
        {
          domain: null,
          code: 'GATE_MISMATCH',
          message: 'G4 evaluator will not silently evaluate an invalid G4 snapshot.',
        },
      ]);
    }
    return evaluateG4(input);
  }

  if (
    rawSnapshot &&
    typeof rawSnapshot === 'object' &&
    'gate' in rawSnapshot &&
    (rawSnapshot as { gate?: unknown }).gate === 'G3'
  ) {
    if (!G3GateSnapshotSchema.safeParse(rawSnapshot).success) {
      return closedFail('G3', [
        {
          domain: null,
          code: 'GATE_MISMATCH',
          message: 'G3 evaluator will not silently evaluate an invalid G3 snapshot.',
        },
      ]);
    }
    return evaluateG3(input);
  }

  const parsed = GateSnapshotSchema.safeParse(rawSnapshot);

  if (!parsed.success) {
    return closedFail('G1', [
      { domain: null, code: 'SNAPSHOT_INVALID', message: 'Gate snapshot failed validation.' },
    ]);
  }

  if (parsed.data.gate === 'G0') {
    return evaluateG0(input);
  }

  if (parsed.data.gate === 'G1') {
    return evaluateG1(input);
  }

  if (parsed.data.gate === 'G2') {
    const g2Snapshot =
      input && typeof input === 'object' && 'snapshot' in input
        ? (input as { snapshot: unknown }).snapshot
        : input;
    if (!G2GateSnapshotSchema.safeParse(g2Snapshot).success) {
      return closedFail('G2', [
        {
          domain: null,
          code: 'GATE_MISMATCH',
          message: 'G2 evaluator will not silently evaluate a non-G2 snapshot.',
        },
      ]);
    }
    return evaluateG2(input);
  }

  return closedFail(parsed.data.gate, [
    {
      domain: null,
      code: 'GATE_NOT_IMPLEMENTED',
      message: `${parsed.data.gate} is not evaluable in CS5.`,
    },
  ]);
}

function passingGate(evaluation: { gate: string; status: string } | undefined): boolean {
  return (
    evaluation !== undefined &&
    (evaluation.status === 'PASS' || evaluation.status === 'PASS_WITH_CONSTRAINT')
  );
}

export function evaluateArtifactEligibility(input: unknown): PolicyDecision {
  try {
    const parsed = ArtifactEligibilityRequestSchema.safeParse(input);

    if (!parsed.success) {
      return deny('artifact-eligibility-input-invalid');
    }

    const request = parsed.data;
    const g1 = request.g1Evaluation ?? request.evaluation;
    const g2 = request.g2Evaluation;
    const g3 = request.g3Evaluation;
    const g4 = request.g4Evaluation;

    if (request.productionReleaseRequested || request.artifactKind === 'PRODUCTION_RELEASE') {
      return deny('production-release-not-authorized');
    }

    if (request.copiesParametersAcrossIdentities) {
      return deny('equivalence-refused');
    }

    if (request.treatsFixtureAssumptionAsMeasured) {
      return deny('fixture-assumption-not-evidence');
    }

    if (
      request.sourceMaterialIdentityKey !== null &&
      request.targetMaterialIdentityKey !== null &&
      request.sourceMaterialIdentityKey !== request.targetMaterialIdentityKey &&
      (request.artifactKind === 'RECIPE' ||
        request.artifactKind === 'RUN_SHEET' ||
        request.artifactKind === 'DOE_AUTHORIZATION')
    ) {
      return deny('equivalence-refused');
    }

    if (
      request.claimedEnvelopeState === 'APPROVED_PROCESS_REGION' &&
      (request.couponCount === null || request.couponCount < 2)
    ) {
      return deny('single-coupon-not-region');
    }

    if (request.artifactKind === 'APPROVED_PROCESS_REGION') {
      if (!passingGate(g1) || request.g1Stale || !passingGate(g2) || request.g2Stale) {
        return deny('artifact-requires-g1-and-g2');
      }
      if (request.couponCount === null || request.couponCount < 2) {
        return deny('single-coupon-not-region');
      }
      return deny('higher-envelope-claim-refused');
    }

    if (
      request.artifactKind === 'RECIPE' ||
      request.artifactKind === 'RUN_SHEET' ||
      request.artifactKind === 'DOE_AUTHORIZATION'
    ) {
      if (!g1 || g1.gate !== 'G1' || !passingGate(g1) || request.g1Stale) {
        return deny(g1 && g1.gate !== 'G1' ? 'artifact-requires-g1' : 'artifact-not-eligible');
      }
      if (!g2 || g2.gate !== 'G2' || !passingGate(g2) || request.g2Stale) {
        return deny('artifact-requires-g2');
      }
      return { effect: 'ALLOW' };
    }

    if (request.artifactKind === 'READINESS_GO') {
      if (!g1 || g1.gate !== 'G1' || !passingGate(g1) || request.g1Stale) {
        return deny(g1 && g1.gate !== 'G1' ? 'artifact-requires-g1' : 'artifact-not-eligible');
      }
      if (!g2 || g2.gate !== 'G2' || !passingGate(g2) || request.g2Stale) {
        return deny('artifact-requires-g2');
      }
      if (!g3 || g3.gate !== 'G3' || !passingGate(g3) || request.g3Stale) {
        return deny('artifact-requires-g3');
      }
      return { effect: 'ALLOW' };
    }

    if (request.artifactKind === 'QUALIFICATION_CLAIM') {
      if (!g1 || g1.gate !== 'G1' || !passingGate(g1) || request.g1Stale) {
        return deny(g1 && g1.gate !== 'G1' ? 'artifact-requires-g1' : 'artifact-not-eligible');
      }
      if (!g2 || g2.gate !== 'G2' || !passingGate(g2) || request.g2Stale) {
        return deny('artifact-requires-g2');
      }
      if (!g3 || g3.gate !== 'G3' || !passingGate(g3) || request.g3Stale) {
        return deny('artifact-requires-g3');
      }
      if (!g4 || g4.gate !== 'G4' || !passingGate(g4) || request.g4Stale) {
        return deny('artifact-requires-g4');
      }
      return { effect: 'ALLOW' };
    }

    if (
      request.artifactKind === 'TRANSFER_EXPORT' ||
      request.artifactKind === 'PROCESS_DECISION_PACKET'
    ) {
      if (request.artifactKind === 'PROCESS_DECISION_PACKET') {
        if (!passingGate(g1) || request.g1Stale || !passingGate(g2) || request.g2Stale) {
          return deny('artifact-requires-g1-and-g2');
        }
      }
      return { effect: 'ALLOW' };
    }

    return deny('artifact-not-eligible');
  } catch {
    return deny('artifact-eligibility-fault');
  }
}

export function evaluateMatrixReview(input: unknown): PolicyDecision {
  try {
    const parsed = MatrixReviewDecisionSchema.safeParse(input);

    if (!parsed.success) {
      return deny('matrix-review-input-invalid');
    }

    if (parsed.data.ownerPersonId === parsed.data.reviewerPersonId) {
      return deny('matrix-self-review');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('matrix-review-fault');
  }
}

export function evaluateMatrixRelease(input: unknown): PolicyDecision {
  try {
    const parsed = MatrixReleaseDecisionSchema.safeParse(input);

    if (!parsed.success) {
      return deny('matrix-publish-input-invalid');
    }

    const reviewers = [...new Set(parsed.data.reviewerPersonIds)];

    if (reviewers.includes(parsed.data.ownerPersonId)) {
      return deny('matrix-self-review');
    }

    if (reviewers.length < 2) {
      return deny('matrix-dual-review-required');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('matrix-publish-fault');
  }
}

/** @deprecated Use evaluateMatrixRelease. Kept only so old call sites fail closed. */
export function evaluateMatrixPublish(input: unknown): PolicyDecision {
  return evaluateMatrixRelease(input);
}

export function evaluateSeatAssignment(input: unknown): PolicyDecision {
  try {
    const parsed = SeatAssignmentRequestSchema.safeParse(input);

    if (!parsed.success) {
      return deny('seat-assignment-input-invalid');
    }

    const { actorPersonId, seat, holderPersonId, deputyPersonId, holderRoleKeys, deputyRoleKeys } =
      parsed.data;

    if (holderPersonId === deputyPersonId) {
      return deny('seat-holder-deputy-same');
    }

    if (
      seat === 'TECHNICAL' &&
      (holderPersonId === actorPersonId || deputyPersonId === actorPersonId)
    ) {
      return deny('seat-technical-self-assignment');
    }

    if (holderRoleKeys.includes('DOCUMENT_CONTROLLER_ADMIN')) {
      return deny('seat-administrator-forbidden');
    }

    if (deputyRoleKeys.includes('DOCUMENT_CONTROLLER_ADMIN')) {
      return deny('seat-administrator-forbidden');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('seat-assignment-fault');
  }
}
