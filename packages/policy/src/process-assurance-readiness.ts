// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  G3GateSnapshotSchema,
  GateEvaluationResultSchema,
  type AuthoritySeatKey,
  type G3GateSnapshot,
  type GateEvaluationResult,
  type GateGap,
  type ReadinessResult,
} from '@forgeops/shared';

const G3_RULE_IDS = [
  'CS4-G3-FROZEN-POLICY',
  'CS4-G3-EXACT-BINDINGS',
  'CS4-G3-UPSTREAM-CURRENT',
  'CS4-G3-VERIFIED-EVIDENCE',
  'CS4-G3-INDEPENDENT-QUORUM',
  'CS4-G3-NO-PRODUCTION-RELEASE',
] as const;

function fail(gaps: GateGap[]): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate: 'G3',
    status: 'FAIL',
    ruleIds: [...G3_RULE_IDS],
    gaps,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function gap(code: string, message: string): GateGap {
  return { domain: null, code, message };
}

function gatePasses(status: G3GateSnapshot['g1Status'] | G3GateSnapshot['g2Status']): boolean {
  return status === 'PASS' || status === 'PASS_WITH_CONSTRAINT';
}

function bindingChecks(snapshot: G3GateSnapshot): Array<[boolean, string, string]> {
  return [
    [snapshot.materialBindingMatches, 'G3_MATERIAL_DRIFT', 'Frozen material binding has drifted.'],
    [
      snapshot.equipmentBindingMatches,
      'G3_EQUIPMENT_DRIFT',
      'Frozen equipment binding has drifted.',
    ],
    [snapshot.processBindingMatches, 'G3_PROCESS_DRIFT', 'Frozen process binding has drifted.'],
    [
      snapshot.procedureBindingMatches,
      'G3_PROCEDURE_DRIFT',
      'Frozen procedure binding is missing or has drifted.',
    ],
    [
      snapshot.preparationBindingMatches,
      'G3_PREPARATION_DRIFT',
      'Frozen preparation binding is missing or has drifted.',
    ],
    [
      snapshot.personnelBindingMatches,
      'G3_PERSONNEL_DRIFT',
      'Frozen personnel binding is missing or has drifted.',
    ],
    [
      snapshot.evidenceBindingMatches,
      'G3_EVIDENCE_DRIFT',
      'Frozen evidence binding is missing or has drifted.',
    ],
    [
      snapshot.conditionsBindingMatches,
      'G3_CONDITIONS_DRIFT',
      'Frozen conditions binding is missing or has drifted.',
    ],
  ];
}

function evaluateItem(item: G3GateSnapshot['items'][number], gaps: GateGap[]): void {
  const required = item.requirement === 'REQUIRED';

  if (required && item.disposition === 'NOT_APPLICABLE') {
    gaps.push(
      gap(
        'G3_REQUIRED_ITEM_NOT_APPLICABLE',
        `Required readiness item ${item.itemKey} cannot be marked NOT_APPLICABLE.`,
      ),
    );
  }

  if (required && item.disposition === 'NOT_SATISFIED') {
    gaps.push(
      gap('G3_REQUIRED_ITEM_MISSING', `Required readiness item ${item.itemKey} is not satisfied.`),
    );
  }

  if (
    (item.disposition === 'SATISFIED' || item.disposition === 'SATISFIED_WITH_CONSTRAINT') &&
    item.evidence.length === 0
  ) {
    gaps.push(
      gap('G3_ITEM_EVIDENCE_MISSING', `Readiness item ${item.itemKey} has no pinned evidence.`),
    );
  }

  if (item.evidence.some((evidence) => evidence.validity !== 'VERIFIED')) {
    gaps.push(
      gap(
        'G3_ITEM_EVIDENCE_NOT_VERIFIED',
        `Readiness item ${item.itemKey} includes evidence that is not VERIFIED.`,
      ),
    );
  }

  if (
    item.evidence.some(
      (evidence) =>
        evidence.evidenceType === 'ASSUMED' || evidence.pinKind === 'FIXTURE_ASSUMPTION',
    )
  ) {
    gaps.push(
      gap(
        'G3_ASSUMPTION_NOT_EVIDENCE',
        `Readiness item ${item.itemKey} attempts to use an assumption as gate evidence.`,
      ),
    );
  }

  if (
    item.evidence.some((evidence) => !item.allowedEvidenceTypes.includes(evidence.evidenceType))
  ) {
    gaps.push(
      gap(
        'G3_EVIDENCE_TYPE_NOT_ALLOWED',
        `Readiness item ${item.itemKey} uses an evidence type not allowed by the frozen policy.`,
      ),
    );
  }

  if (item.disposition === 'SATISFIED_WITH_CONSTRAINT') {
    if (!item.constraintAllowed) {
      gaps.push(
        gap(
          'G3_CONSTRAINT_NOT_ALLOWED',
          `Readiness item ${item.itemKey} cannot be satisfied with a constraint.`,
        ),
      );
    }
    if (item.constraintRationale === null) {
      gaps.push(
        gap(
          'G3_CONSTRAINT_RATIONALE_MISSING',
          `Readiness item ${item.itemKey} requires a constraint rationale.`,
        ),
      );
    }
    if (item.ownerPersonId === null) {
      gaps.push(
        gap(
          'G3_CONSTRAINT_OWNER_MISSING',
          `Readiness item ${item.itemKey} requires a named constraint owner.`,
        ),
      );
    }
  }
}

function evaluateQuorum(snapshot: G3GateSnapshot, gaps: GateGap[]): void {
  const occupied = new Set(snapshot.occupiedSeats);
  const approvals = snapshot.approvals.filter((approval) => approval.decision === 'APPROVE');
  const approvalsBySeat = new Map(approvals.map((approval) => [approval.seat, approval]));
  const approverPeople = approvals.map((approval) => approval.personId);

  if (approvalsBySeat.size !== approvals.length) {
    gaps.push(
      gap(
        'G3_QUORUM_DUPLICATE_SEAT',
        'A readiness authority seat cannot contribute more than one approval.',
      ),
    );
  }

  for (const seat of snapshot.requiredSeats) {
    if (!occupied.has(seat)) {
      gaps.push(gap('G3_AUTHORITY_SEAT_MISSING', `Required readiness seat ${seat} is unoccupied.`));
    }
    if (!approvalsBySeat.has(seat)) {
      gaps.push(gap('G3_QUORUM_MISSING', `Required readiness seat ${seat} has not approved.`));
    }
  }

  if (new Set(approverPeople).size !== approverPeople.length) {
    gaps.push(
      gap(
        'G3_QUORUM_NOT_INDEPENDENT',
        'One person cannot satisfy more than one readiness quorum seat.',
      ),
    );
  }

  if (approverPeople.includes(snapshot.reviewCreatorPersonId)) {
    gaps.push(gap('G3_SELF_REVIEW', 'The readiness review creator cannot satisfy G3 quorum.'));
  }
}

export function evaluateG3(input: unknown): GateEvaluationResult {
  try {
    const rawSnapshot =
      input && typeof input === 'object' && 'snapshot' in input
        ? (input as { snapshot: unknown }).snapshot
        : input;
    const parsed = G3GateSnapshotSchema.safeParse(rawSnapshot);

    if (!parsed.success) {
      return fail([gap('SNAPSHOT_INVALID', 'G3 input failed validation.')]);
    }

    const snapshot = parsed.data;
    const gaps: GateGap[] = [];

    if (snapshot.policyState !== 'FROZEN') {
      gaps.push(gap('G3_POLICY_NOT_FROZEN', 'G3 requires a frozen readiness policy revision.'));
    }
    if (!snapshot.policySourceIssueVerified) {
      gaps.push(
        gap(
          'G3_AUTHORITY_ISSUE_UNVERIFIED',
          'The load-bearing readiness authority issue is unverified.',
        ),
      );
    }
    if (!snapshot.policyCurrent || snapshot.configurationDriftDetected) {
      gaps.push(
        gap(
          'G3_CONFIGURATION_DRIFT',
          'Readiness policy or bound configuration drift invalidates GO.',
        ),
      );
    }

    for (const [matches, code, message] of bindingChecks(snapshot)) {
      if (!matches) gaps.push(gap(code, message));
    }

    if (!gatePasses(snapshot.g1Status)) {
      gaps.push(gap('G3_G1_MISSING', 'G3 requires current G1 PASS or PASS_WITH_CONSTRAINT.'));
    }
    if (snapshot.g1Stale) {
      gaps.push(gap('G3_G1_STALE', 'The G1 backing evaluation is stale.'));
    }
    if (!gatePasses(snapshot.g2Status)) {
      gaps.push(gap('G3_G2_MISSING', 'G3 requires current G2 PASS or PASS_WITH_CONSTRAINT.'));
    }
    if (snapshot.g2Stale) {
      gaps.push(gap('G3_G2_STALE', 'The G2 backing evaluation is stale.'));
    }
    if (snapshot.productionReleaseRequested) {
      gaps.push(
        gap(
          'PRODUCTION_RELEASE_NOT_AUTHORIZED',
          'Production release remains NOT_AUTHORIZED for this increment.',
        ),
      );
    }

    evaluateQuorum(snapshot, gaps);
    for (const item of snapshot.items) evaluateItem(item, gaps);

    if (gaps.length > 0) return fail(gaps);

    const hasConstraint = snapshot.items.some(
      (item) => item.disposition === 'SATISFIED_WITH_CONSTRAINT',
    );
    return GateEvaluationResultSchema.parse({
      gate: 'G3',
      status: hasConstraint ? 'PASS_WITH_CONSTRAINT' : 'PASS',
      ruleIds: [...G3_RULE_IDS, ...snapshot.items.map((item) => `CS4-ITEM-${item.itemKey}`)],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  } catch {
    return fail([gap('EVALUATOR_FAULT', 'G3 evaluation failed closed.')]);
  }
}

export function readinessResultForEvaluation(evaluation: GateEvaluationResult): ReadinessResult {
  if (evaluation.gate !== 'G3') return 'NO_GO';
  if (evaluation.status === 'PASS') return 'GO';
  if (evaluation.status === 'PASS_WITH_CONSTRAINT') return 'GO_WITH_CONSTRAINT';
  if (evaluation.status === 'INVALIDATED' || evaluation.status === 'SUPERSEDED') {
    return 'INVALIDATED';
  }
  return 'NO_GO';
}

export function ownerSeatForReadinessGap(code: string): AuthoritySeatKey {
  if (code.includes('MATERIAL') || code.includes('G1')) return 'MATERIALS';
  if (code.includes('EQUIPMENT') || code.includes('PROCESS') || code.includes('G2')) {
    return 'PROCESS';
  }
  if (code.includes('PERSONNEL') || code.includes('QUORUM') || code.includes('SELF_REVIEW')) {
    return 'QUALITY';
  }
  if (code.includes('CONDITIONS')) return 'SAFETY';
  return 'TECHNICAL';
}
