// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { G3GateSnapshot } from '@forgeops/shared';

import { evaluateArtifactEligibility, evaluateGate } from './process-assurance-gates';
import { evaluateG3, readinessResultForEvaluation } from './process-assurance-readiness';

const UUIDS = {
  policy: '0190f000-0000-7000-8000-000000001300',
  review: '0190f000-0000-7000-8000-000000001306',
  definition: '0190f000-0000-7000-8000-000000001301',
  evidence: '0190f000-0000-7000-8000-000000001302',
  creator: '0190f000-0000-7000-8000-000000001303',
  quality: '0190f000-0000-7000-8000-000000001304',
  process: '0190f000-0000-7000-8000-000000001305',
};
const HASH = 'b'.repeat(64);

function readinessBinding() {
  return {
    materialIdentityId: UUIDS.evidence,
    materialIdentityKey: 'material.synthetic.4330',
    containerId: UUIDS.evidence,
    passportId: UUIDS.evidence,
    g1EvaluationId: UUIDS.evidence,
    g1SnapshotSha256: HASH,
    equipmentConfigurationId: UUIDS.evidence,
    equipmentConfigurationRevision: 1,
    equipmentConfigurationSha256: HASH,
    processConfigurationId: UUIDS.evidence,
    processConfigurationRevision: 1,
    processConfigurationSha256: HASH,
    processEnvelopeId: UUIDS.evidence,
    processEnvelopeRevision: 1,
    processEnvelopeSha256: HASH,
    g2EvaluationId: UUIDS.evidence,
    g2SnapshotSha256: HASH,
    procedureRevisionId: UUIDS.evidence,
    procedureSha256: HASH,
    preparationRecordId: UUIDS.evidence,
    preparationSha256: HASH,
    personnelRosterRevisionId: UUIDS.evidence,
    personnelRosterSha256: HASH,
    conditionsRecordId: UUIDS.evidence,
    conditionsSha256: HASH,
  };
}

function passingSnapshot(): G3GateSnapshot {
  return {
    gate: 'G3' as const,
    reviewId: UUIDS.review,
    reviewRevision: 1,
    policyId: UUIDS.policy,
    policyRevision: 1,
    policySnapshotSha256: HASH,
    policyState: 'FROZEN' as const,
    policySourceIssueVerified: true,
    policyCurrent: true,
    configurationDriftDetected: false,
    binding: readinessBinding(),
    materialBindingMatches: true,
    equipmentBindingMatches: true,
    processBindingMatches: true,
    procedureBindingMatches: true,
    preparationBindingMatches: true,
    personnelBindingMatches: true,
    evidenceBindingMatches: true,
    conditionsBindingMatches: true,
    g1Status: 'PASS' as const,
    g1Stale: false,
    g2Status: 'PASS_WITH_CONSTRAINT' as const,
    g2Stale: false,
    requiredSeats: ['QUALITY', 'PROCESS'],
    occupiedSeats: ['QUALITY', 'PROCESS'],
    approvals: [
      { personId: UUIDS.quality, seat: 'QUALITY' as const, decision: 'APPROVE' as const },
      { personId: UUIDS.process, seat: 'PROCESS' as const, decision: 'APPROVE' as const },
    ],
    reviewCreatorPersonId: UUIDS.creator,
    items: [
      {
        definitionId: UUIDS.definition,
        category: 'MATERIAL' as const,
        itemKey: 'material-current-passport',
        requirement: 'REQUIRED' as const,
        ownerSeat: 'MATERIALS' as const,
        allowedEvidenceTypes: ['MEASURED'],
        constraintAllowed: true,
        disposition: 'SATISFIED' as const,
        evidence: [
          {
            sourceRecordType: 'FeedstockPassport',
            sourceRecordId: UUIDS.evidence,
            sourceRevision: 1,
            title: 'Synthetic current passport evidence',
            evidenceType: 'MEASURED' as const,
            pinKind: 'SYNTHETIC_IDENTITY' as const,
            validity: 'VERIFIED' as const,
            contentSha256: HASH,
            dataClassification: 'SYNTHETIC' as const,
          },
        ],
        constraintRationale: null,
        ownerPersonId: null,
      },
    ],
    productionReleaseRequested: false,
    dataClassification: 'SYNTHETIC' as const,
  };
}

function firstItem(snapshot: G3GateSnapshot) {
  const item = snapshot.items[0];
  if (!item) throw new Error('The synthetic readiness snapshot requires one item.');
  return item;
}

function firstEvidence(snapshot: G3GateSnapshot) {
  const evidence = firstItem(snapshot).evidence[0];
  if (!evidence) throw new Error('The synthetic readiness item requires one evidence pin.');
  return evidence;
}

const pass = (gate: 'G1' | 'G2' | 'G3', status: 'PASS' | 'PASS_WITH_CONSTRAINT' = 'PASS') => ({
  gate,
  status,
  ruleIds: ['synthetic-rule'],
  gaps: [],
  productionReleaseState: 'NOT_AUTHORIZED' as const,
});

describe('evaluateG3', () => {
  it('returns GO only for current exact bindings, verified evidence, upstream gates, and quorum', () => {
    const evaluation = evaluateG3(passingSnapshot());
    expect(evaluation.status).toBe('PASS');
    expect(readinessResultForEvaluation(evaluation)).toBe('GO');
    expect(evaluation.productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('returns GO_WITH_CONSTRAINT only for an allowed, owned, explained constraint', () => {
    const snapshot = passingSnapshot();
    snapshot.items[0] = {
      ...firstItem(snapshot),
      disposition: 'SATISFIED_WITH_CONSTRAINT',
      constraintRationale: 'Synthetic development constraint; no numeric limit inferred.',
      ownerPersonId: UUIDS.creator,
    };
    const evaluation = evaluateG3(snapshot);
    expect(evaluation.status).toBe('PASS_WITH_CONSTRAINT');
    expect(readinessResultForEvaluation(evaluation)).toBe('GO_WITH_CONSTRAINT');
  });

  it('permits an optional item to be explicitly not satisfied without inventing evidence', () => {
    const snapshot = passingSnapshot();
    snapshot.items[0] = {
      ...firstItem(snapshot),
      requirement: 'OPTIONAL',
      disposition: 'NOT_SATISFIED',
      evidence: [],
    };
    expect(evaluateG3(snapshot).status).toBe('PASS');
  });

  it.each([
    ['policyCurrent', 'G3_CONFIGURATION_DRIFT'],
    ['materialBindingMatches', 'G3_MATERIAL_DRIFT'],
    ['equipmentBindingMatches', 'G3_EQUIPMENT_DRIFT'],
    ['processBindingMatches', 'G3_PROCESS_DRIFT'],
    ['procedureBindingMatches', 'G3_PROCEDURE_DRIFT'],
    ['preparationBindingMatches', 'G3_PREPARATION_DRIFT'],
    ['personnelBindingMatches', 'G3_PERSONNEL_DRIFT'],
    ['evidenceBindingMatches', 'G3_EVIDENCE_DRIFT'],
    ['conditionsBindingMatches', 'G3_CONDITIONS_DRIFT'],
  ] as const)('fails closed when %s is false', (field, code) => {
    const snapshot = { ...passingSnapshot(), [field]: false };
    expect(evaluateG3(snapshot).gaps.some((item) => item.code === code)).toBe(true);
  });

  it('fails closed on stale or missing upstream gates', () => {
    const evaluation = evaluateG3({
      ...passingSnapshot(),
      g1Status: 'FAIL',
      g1Stale: true,
      g2Status: null,
      g2Stale: true,
    });
    expect(evaluation.status).toBe('FAIL');
    expect(evaluation.gaps.map((item) => item.code)).toEqual(
      expect.arrayContaining(['G3_G1_MISSING', 'G3_G1_STALE', 'G3_G2_MISSING', 'G3_G2_STALE']),
    );
  });

  it('rejects assumed, unverified, and policy-disallowed evidence', () => {
    const snapshot = passingSnapshot();
    snapshot.items[0] = {
      ...firstItem(snapshot),
      evidence: [
        {
          ...firstEvidence(snapshot),
          evidenceType: 'ASSUMED',
          pinKind: 'FIXTURE_ASSUMPTION',
          validity: 'DRAFT',
        },
      ],
    };
    const codes = evaluateG3(snapshot).gaps.map((item) => item.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'G3_ITEM_EVIDENCE_NOT_VERIFIED',
        'G3_ASSUMPTION_NOT_EVIDENCE',
        'G3_EVIDENCE_TYPE_NOT_ALLOWED',
      ]),
    );
  });

  it('rejects required misses, creator self-review, duplicate approvers, and missing quorum', () => {
    const snapshot = passingSnapshot();
    snapshot.items[0] = { ...firstItem(snapshot), disposition: 'NOT_SATISFIED', evidence: [] };
    snapshot.approvals = [
      { personId: UUIDS.creator, seat: 'QUALITY', decision: 'APPROVE' },
      { personId: UUIDS.creator, seat: 'PROCESS', decision: 'APPROVE' },
    ];
    snapshot.occupiedSeats = ['QUALITY'];
    const codes = evaluateG3(snapshot).gaps.map((item) => item.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'G3_REQUIRED_ITEM_MISSING',
        'G3_SELF_REVIEW',
        'G3_QUORUM_NOT_INDEPENDENT',
        'G3_AUTHORITY_SEAT_MISSING',
      ]),
    );
  });

  it('rejects two approvals contributed through the same authority seat', () => {
    const snapshot = passingSnapshot();
    snapshot.approvals = [
      { personId: UUIDS.quality, seat: 'QUALITY', decision: 'APPROVE' },
      { personId: UUIDS.process, seat: 'QUALITY', decision: 'APPROVE' },
    ];
    expect(evaluateG3(snapshot).gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'G3_QUORUM_DUPLICATE_SEAT' }),
        expect.objectContaining({ code: 'G3_QUORUM_MISSING' }),
      ]),
    );
  });

  it('refuses production release and malformed snapshots', () => {
    expect(evaluateG3({ ...passingSnapshot(), productionReleaseRequested: true }).gaps[0]).toEqual(
      expect.objectContaining({ code: 'PRODUCTION_RELEASE_NOT_AUTHORIZED' }),
    );
    expect(evaluateG3({ gate: 'G3' }).status).toBe('FAIL');
  });

  it('is routed by the central gate evaluator', () => {
    expect(evaluateGate({ snapshot: passingSnapshot() }).gate).toBe('G3');
    expect(evaluateGate({ snapshot: passingSnapshot() }).status).toBe('PASS');
  });

  it('requires current G1, G2, and G3 before READINESS_GO is eligible', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        g1Evaluation: pass('G1'),
        g2Evaluation: pass('G2'),
        g3Evaluation: pass('G3'),
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        g1Evaluation: pass('G1'),
        g2Evaluation: pass('G2'),
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g3' });
  });
});
