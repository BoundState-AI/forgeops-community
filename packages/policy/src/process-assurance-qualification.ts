// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  G4GateSnapshotSchema,
  GateEvaluationResultSchema,
  type AuthoritySeatKey,
  type G4GateSnapshot,
  type GateEvaluationResult,
  type GateGap,
  type QualificationEvidenceClass,
} from '@forgeops/shared';

const G4_RULE_IDS = [
  'CS5-G4-EXPLICIT-SCOPE-LIMITS',
  'CS5-G4-EXACT-UPSTREAM-BINDING',
  'CS5-G4-REQUIREMENT-EVIDENCE-MATRIX',
  'CS5-G4-REPRESENTATIVE-CURRENT-EVIDENCE',
  'CS5-G4-EXACT-DEVIATION-AUTHORITY',
  'CS5-G4-REQUALIFICATION-TRIGGERS',
  'CS5-G4-INDEPENDENT-QUORUM',
  'CS5-G4-NO-PRODUCTION-RELEASE',
] as const;

function gap(code: string, message: string): GateGap {
  return { domain: null, code, message };
}

function fail(gaps: GateGap[]): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate: 'G4',
    status: 'FAIL',
    ruleIds: [...G4_RULE_IDS],
    gaps,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function gatePasses(status: G4GateSnapshot['g0Status']): boolean {
  return status === 'PASS' || status === 'PASS_WITH_CONSTRAINT';
}

function evaluateUpstream(snapshot: G4GateSnapshot, gaps: GateGap[]): void {
  const gates = [
    ['G0', snapshot.g0Status, snapshot.g0Stale],
    ['G1', snapshot.g1Status, snapshot.g1Stale],
    ['G2', snapshot.g2Status, snapshot.g2Stale],
    ['G3', snapshot.g3Status, snapshot.g3Stale],
  ] as const;

  for (const [gateId, status, stale] of gates) {
    if (!gatePasses(status)) {
      gaps.push(
        gap(`G4_${gateId}_MISSING`, `G4 requires current ${gateId} PASS or PASS_WITH_CONSTRAINT.`),
      );
    }
    if (stale) {
      gaps.push(gap(`G4_${gateId}_STALE`, `The ${gateId} backing evaluation is stale.`));
    }
  }
}

function evaluateQuorum(snapshot: G4GateSnapshot, gaps: GateGap[]): void {
  const occupied = new Set(snapshot.occupiedSeats);
  const approvals = snapshot.approvals.filter((approval) => approval.decision === 'APPROVE');
  const bySeat = new Map(approvals.map((approval) => [approval.seat, approval]));
  const people = approvals.map((approval) => approval.personId);

  if (bySeat.size !== approvals.length) {
    gaps.push(gap('G4_QUORUM_DUPLICATE_SEAT', 'A qualification seat cannot approve twice.'));
  }
  if (new Set(people).size !== people.length) {
    gaps.push(
      gap('G4_QUORUM_NOT_INDEPENDENT', 'One person cannot satisfy multiple qualification seats.'),
    );
  }
  if (people.includes(snapshot.packageCreatorPersonId)) {
    gaps.push(gap('G4_SELF_REVIEW', 'The package creator cannot satisfy G4 quorum.'));
  }

  for (const seat of snapshot.requiredSeats) {
    if (!occupied.has(seat)) {
      gaps.push(
        gap('G4_AUTHORITY_SEAT_MISSING', `Required qualification seat ${seat} is unoccupied.`),
      );
    }
    const approval = bySeat.get(seat);
    if (!approval) {
      gaps.push(gap('G4_QUORUM_MISSING', `Required qualification seat ${seat} has not approved.`));
    } else if (approval.targetRevision !== snapshot.packageRevision) {
      gaps.push(
        gap(
          'G4_APPROVAL_REVISION_MISMATCH',
          `Approval for ${seat} is not bound to the current package revision.`,
        ),
      );
    }
  }
}

function sufficientEvidenceClasses(
  required: readonly QualificationEvidenceClass[],
  admitted: ReadonlySet<QualificationEvidenceClass>,
): boolean {
  return required.every((evidenceClass) => admitted.has(evidenceClass));
}

function evaluateRequirement(
  snapshot: G4GateSnapshot,
  requirement: G4GateSnapshot['requirements'][number],
  gaps: GateGap[],
): void {
  if (!requirement.scoped) return;

  if (requirement.disposition === 'OPEN' || requirement.disposition === 'NOT_APPLICABLE') {
    gaps.push(
      gap(
        'G4_REQUIREMENT_OPEN',
        `Scoped qualification requirement ${requirement.requirementKey} is not closed.`,
      ),
    );
    return;
  }

  if (requirement.disposition === 'DEVIATED') {
    const deviation = requirement.deviation;
    if (
      deviation === null ||
      !deviation.approved ||
      deviation.approvedByPersonId === null ||
      deviation.approvalEventId === null
    ) {
      gaps.push(
        gap(
          'G4_DEVIATION_NOT_APPROVED',
          `Qualification requirement ${requirement.requirementKey} lacks an approved deviation.`,
        ),
      );
      return;
    }
    if (
      deviation.boundPackageRevision !== snapshot.packageRevision ||
      deviation.boundSnapshotSha256 !== snapshot.packageSnapshotSha256
    ) {
      gaps.push(
        gap(
          'G4_DEVIATION_BINDING_MISMATCH',
          `Deviation for ${requirement.requirementKey} is not bound to this exact package snapshot.`,
        ),
      );
    }
    const expiresAtMs = deviation.expiresAt === null ? null : Date.parse(deviation.expiresAt);
    const evaluatedAtMs = Date.parse(snapshot.evaluatedAt);
    if (
      deviation.expiresAt !== null &&
      (expiresAtMs === null ||
        Number.isNaN(expiresAtMs) ||
        Number.isNaN(evaluatedAtMs) ||
        expiresAtMs <= evaluatedAtMs)
    ) {
      gaps.push(
        gap('G4_DEVIATION_EXPIRED', `Deviation for ${requirement.requirementKey} is expired.`),
      );
    }
    return;
  }

  const accepted = requirement.evidenceLinks.filter(
    (link) =>
      link.accepted &&
      link.current &&
      link.representative &&
      link.acceptedByPersonId !== null &&
      link.acceptedAt !== null,
  );

  if (accepted.length === 0) {
    gaps.push(
      gap(
        'G4_ACCEPTED_EVIDENCE_MISSING',
        `Qualification requirement ${requirement.requirementKey} lacks accepted, current, representative evidence.`,
      ),
    );
    return;
  }

  const admitted = new Set(accepted.map((link) => link.evidenceClass));
  if (!sufficientEvidenceClasses(requirement.requiredEvidenceClasses, admitted)) {
    gaps.push(
      gap(
        'G4_EVIDENCE_CLASS_INSUFFICIENT',
        `Qualification requirement ${requirement.requirementKey} lacks every required evidence class.`,
      ),
    );
  }

  const requiresApplicationOrDestructive = requirement.requiredEvidenceClasses.some(
    (evidenceClass) => evidenceClass === 'APPLICATION' || evidenceClass === 'DESTRUCTIVE',
  );
  const hasApplicationOrDestructive = admitted.has('APPLICATION') || admitted.has('DESTRUCTIVE');
  if (requiresApplicationOrDestructive && !hasApplicationOrDestructive) {
    gaps.push(
      gap(
        'G4_NDT_ONLY_CANNOT_CLOSE',
        `NDT-only evidence cannot close destructive or application requirement ${requirement.requirementKey}.`,
      ),
    );
  }
}

export function evaluateG4(input: unknown): GateEvaluationResult {
  try {
    const rawSnapshot =
      input && typeof input === 'object' && 'snapshot' in input
        ? (input as { snapshot: unknown }).snapshot
        : input;
    const parsed = G4GateSnapshotSchema.safeParse(rawSnapshot);
    if (!parsed.success) {
      return fail([gap('SNAPSHOT_INVALID', 'G4 input failed validation.')]);
    }

    const snapshot = parsed.data;
    const gaps: GateGap[] = [];

    if (!snapshot.packageCurrent || snapshot.configurationDriftDetected) {
      gaps.push(gap('G4_CONFIGURATION_DRIFT', 'Qualification package drift invalidates G4.'));
    }
    if (!snapshot.bindingMatches) {
      gaps.push(
        gap('G4_BINDING_DRIFT', 'Qualification bindings do not match live upstream records.'),
      );
    }
    if (!snapshot.evidenceBindingMatches) {
      gaps.push(
        gap(
          'G4_EVIDENCE_STALE',
          'Qualification evidence is not backed by current verified source records.',
        ),
      );
    }
    if (
      snapshot.productionReleaseRequested ||
      snapshot.productionReleaseState !== 'NOT_AUTHORIZED'
    ) {
      gaps.push(
        gap(
          'PRODUCTION_RELEASE_NOT_AUTHORIZED',
          'Production release remains NOT_AUTHORIZED for this increment.',
        ),
      );
    }

    evaluateUpstream(snapshot, gaps);
    evaluateQuorum(snapshot, gaps);
    for (const requirement of snapshot.requirements) {
      evaluateRequirement(snapshot, requirement, gaps);
    }

    if (snapshot.triggers.length === 0) {
      gaps.push(
        gap(
          'G4_REQUALIFICATION_TRIGGERS_MISSING',
          'G4 requires explicit requalification triggers.',
        ),
      );
    }
    for (const trigger of snapshot.triggers) {
      if (!trigger.active) {
        gaps.push(
          gap('G4_TRIGGER_INACTIVE', `Requalification trigger ${trigger.triggerKey} is inactive.`),
        );
      }
    }

    if (gaps.length > 0) return fail(gaps);

    const hasDeviation = snapshot.requirements.some(
      (requirement) => requirement.scoped && requirement.disposition === 'DEVIATED',
    );
    return GateEvaluationResultSchema.parse({
      gate: 'G4',
      status: hasDeviation ? 'PASS_WITH_CONSTRAINT' : 'PASS',
      ruleIds: [
        ...G4_RULE_IDS,
        ...snapshot.requirements
          .filter((requirement) => requirement.scoped)
          .map((requirement) => `CS5-REQ-${requirement.requirementKey}`),
      ],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  } catch {
    return fail([gap('EVALUATOR_FAULT', 'G4 evaluation failed closed.')]);
  }
}

export function ownerSeatForQualificationGap(code: string): AuthoritySeatKey {
  if (code.includes('POWDER') || code.includes('G1')) return 'MATERIALS';
  if (code.includes('PROCESS') || code.includes('G2') || code.includes('G3')) return 'PROCESS';
  if (code.includes('APPLICATION')) return 'TECHNICAL';
  if (code.includes('QUORUM') || code.includes('APPROVAL') || code.includes('DEVIATION')) {
    return 'QUALITY';
  }
  return 'TECHNICAL';
}

export function qualificationClaimEligible(evaluation: GateEvaluationResult): boolean {
  return (
    evaluation.gate === 'G4' &&
    (evaluation.status === 'PASS' || evaluation.status === 'PASS_WITH_CONSTRAINT') &&
    evaluation.productionReleaseState === 'NOT_AUTHORIZED'
  );
}
