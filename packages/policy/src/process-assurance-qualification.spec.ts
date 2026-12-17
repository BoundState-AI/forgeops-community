// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { G4GateSnapshot } from '@forgeops/shared';

import { evaluateArtifactEligibility, evaluateGate } from './process-assurance-gates';
import { evaluateG4, qualificationClaimEligible } from './process-assurance-qualification';

const UUIDS = {
  package: '0190f000-0000-7000-8000-000000001500',
  requirement: '0190f000-0000-7000-8000-000000001501',
  evidence: '0190f000-0000-7000-8000-000000001502',
  deviation: '0190f000-0000-7000-8000-000000001503',
  trigger: '0190f000-0000-7000-8000-000000001504',
  creator: '0190f000-0000-7000-8000-000000001505',
  quality: '0190f000-0000-7000-8000-000000001506',
  technical: '0190f000-0000-7000-8000-000000001507',
  organization: '0190f000-0000-7000-8000-000000001508',
  approval: '0190f000-0000-7000-8000-000000001509',
};
const HASH = 'd'.repeat(64);
const NOW = '2026-08-18T00:00:00.000Z';

function qualificationBinding() {
  return {
    materialIdentityId: UUIDS.evidence,
    materialIdentityKey: 'material.synthetic.4330',
    g0EvaluationId: UUIDS.evidence,
    g0SnapshotSha256: HASH,
    passportId: UUIDS.evidence,
    g1EvaluationId: UUIDS.evidence,
    g1SnapshotSha256: HASH,
    processEnvelopeId: UUIDS.evidence,
    g2EvaluationId: UUIDS.evidence,
    g2SnapshotSha256: HASH,
    readinessReviewId: UUIDS.evidence,
    g3EvaluationId: UUIDS.evidence,
    g3SnapshotSha256: HASH,
  };
}

function acceptedEvidence(evidenceClass: 'APPLICATION' | 'DESTRUCTIVE' | 'NDT' = 'APPLICATION') {
  return {
    id: UUIDS.evidence,
    organizationId: UUIDS.organization,
    packageId: UUIDS.package,
    requirementId: UUIDS.requirement,
    evidenceClass,
    sourceRecordType: 'EvidenceRecord' as const,
    sourceRecordId: UUIDS.evidence,
    sourceRevision: 1,
    title: 'Synthetic accepted qualification evidence',
    contentSha256: HASH,
    accepted: true,
    current: true,
    representative: true,
    acceptanceRationale: 'Synthetic acceptance rationale.',
    acceptedByPersonId: UUIDS.technical,
    acceptedAt: NOW,
    dataClassification: 'SYNTHETIC' as const,
    createdAt: NOW,
  };
}

function satisfiedRequirement(
  overrides: Partial<G4GateSnapshot['requirements'][number]> = {},
): G4GateSnapshot['requirements'][number] {
  return {
    id: UUIDS.requirement,
    organizationId: UUIDS.organization,
    packageId: UUIDS.package,
    ordinal: 0,
    requirementKey: 'application-bond',
    title: 'Application bond evidence',
    domain: 'APPLICATION',
    scoped: true,
    scope: 'Synthetic application bond scope.',
    limits: ['No production release.'],
    requiredEvidenceClasses: ['APPLICATION'],
    disposition: 'SATISFIED',
    ownerSeat: 'TECHNICAL',
    ownerPersonId: UUIDS.technical,
    evidenceLinks: [acceptedEvidence('APPLICATION')],
    deviation: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function passingSnapshot(): G4GateSnapshot {
  return {
    gate: 'G4',
    packageId: UUIDS.package,
    packageRevision: 1,
    packageSnapshotSha256: HASH,
    packageCurrent: true,
    configurationDriftDetected: false,
    scope: 'Synthetic qualification package scope.',
    limits: ['No production release.'],
    approvalMethod: 'Independent QUALITY and TECHNICAL seats.',
    binding: qualificationBinding(),
    bindingMatches: true,
    g0Status: 'PASS',
    g0Stale: false,
    g1Status: 'PASS',
    g1Stale: false,
    g2Status: 'PASS_WITH_CONSTRAINT',
    g2Stale: false,
    g3Status: 'PASS',
    g3Stale: false,
    evidenceBindingMatches: true,
    evaluatedAt: NOW,
    requiredSeats: ['QUALITY', 'TECHNICAL'],
    occupiedSeats: ['QUALITY', 'TECHNICAL'],
    approvals: [
      {
        personId: UUIDS.quality,
        seat: 'QUALITY',
        decision: 'APPROVE',
        approvalEventId: UUIDS.approval,
        targetRevision: 1,
      },
      {
        personId: UUIDS.technical,
        seat: 'TECHNICAL',
        decision: 'APPROVE',
        approvalEventId: UUIDS.approval,
        targetRevision: 1,
      },
    ],
    packageCreatorPersonId: UUIDS.creator,
    requirements: [satisfiedRequirement()],
    triggers: [
      {
        id: UUIDS.trigger,
        organizationId: UUIDS.organization,
        packageId: UUIDS.package,
        triggerKey: 'process-envelope-change',
        description: 'Requalify when the process envelope revision changes.',
        monitoredRecordType: 'ProcessEnvelope',
        monitoredRecordId: UUIDS.evidence,
        baselineRevision: 1,
        baselineSha256: HASH,
        active: true,
        ownerSeat: 'PROCESS',
        createdAt: NOW,
      },
    ],
    productionReleaseRequested: false,
    productionReleaseState: 'NOT_AUTHORIZED',
    dataClassification: 'SYNTHETIC',
  };
}

const pass = (
  gate: 'G1' | 'G2' | 'G3' | 'G4',
  status: 'PASS' | 'PASS_WITH_CONSTRAINT' = 'PASS',
) => ({
  gate,
  status,
  ruleIds: ['synthetic-rule'],
  gaps: [],
  productionReleaseState: 'NOT_AUTHORIZED' as const,
});

describe('evaluateG4', () => {
  it('fails open scoped requirements', () => {
    const snapshot = passingSnapshot();
    snapshot.requirements = [satisfiedRequirement({ disposition: 'OPEN', evidenceLinks: [] })];
    const evaluation = evaluateG4(snapshot);
    expect(evaluation.status).toBe('FAIL');
    expect(evaluation.gaps.some((gap) => gap.code === 'G4_REQUIREMENT_OPEN')).toBe(true);
  });

  it('rejects NDT-only evidence for APPLICATION or DESTRUCTIVE requirements', () => {
    const snapshot = passingSnapshot();
    snapshot.requirements = [
      satisfiedRequirement({
        requiredEvidenceClasses: ['APPLICATION', 'DESTRUCTIVE'],
        evidenceLinks: [acceptedEvidence('NDT')],
      }),
    ];
    const codes = evaluateG4(snapshot).gaps.map((gap) => gap.code);
    expect(codes).toEqual(
      expect.arrayContaining(['G4_EVIDENCE_CLASS_INSUFFICIENT', 'G4_NDT_ONLY_CANNOT_CLOSE']),
    );
  });

  it('passes with accepted current representative evidence and NOT_AUTHORIZED release', () => {
    const evaluation = evaluateG4(passingSnapshot());
    expect(evaluation.status).toBe('PASS');
    expect(evaluation.productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('evaluates deviation expiry against the frozen snapshot timestamp', () => {
    const snapshot = passingSnapshot();
    snapshot.evaluatedAt = '2026-08-18T00:00:00.000Z';
    snapshot.requirements = [
      satisfiedRequirement({
        disposition: 'DEVIATED',
        evidenceLinks: [],
        deviation: {
          id: UUIDS.deviation,
          organizationId: UUIDS.organization,
          packageId: UUIDS.package,
          requirementId: UUIDS.requirement,
          reason: 'Synthetic approved deviation.',
          limits: ['No production release.'],
          approved: true,
          approvedByPersonId: UUIDS.quality,
          approvalEventId: UUIDS.approval,
          boundPackageRevision: 1,
          boundSnapshotSha256: HASH,
          expiresAt: '2026-08-18T00:00:00.000Z',
          createdAt: NOW,
        },
      }),
    ];
    expect(evaluateG4(snapshot).gaps.some((gap) => gap.code === 'G4_DEVIATION_EXPIRED')).toBe(true);

    snapshot.evaluatedAt = '2026-08-17T23:59:59.000Z';
    expect(evaluateG4(snapshot).status).toBe('PASS_WITH_CONSTRAINT');
    expect(evaluateG4(snapshot).gaps.some((gap) => gap.code === 'G4_DEVIATION_EXPIRED')).toBe(
      false,
    );
  });

  it('fails exact deviation binding mismatches', () => {
    const snapshot = passingSnapshot();
    snapshot.requirements = [
      satisfiedRequirement({
        disposition: 'DEVIATED',
        evidenceLinks: [],
        deviation: {
          id: UUIDS.deviation,
          organizationId: UUIDS.organization,
          packageId: UUIDS.package,
          requirementId: UUIDS.requirement,
          reason: 'Synthetic approved deviation.',
          limits: ['No production release.'],
          approved: true,
          approvedByPersonId: UUIDS.quality,
          approvalEventId: UUIDS.approval,
          boundPackageRevision: 99,
          boundSnapshotSha256: 'e'.repeat(64),
          expiresAt: null,
          createdAt: NOW,
        },
      }),
    ];
    expect(
      evaluateG4(snapshot).gaps.some((gap) => gap.code === 'G4_DEVIATION_BINDING_MISMATCH'),
    ).toBe(true);
  });

  it('fails when persisted evidence is no longer backed by live records', () => {
    const evaluation = evaluateG4({
      ...passingSnapshot(),
      evidenceBindingMatches: false,
    });
    expect(evaluation.gaps.some((gap) => gap.code === 'G4_EVIDENCE_STALE')).toBe(true);
  });

  it('fails stale or nonrepresentative evidence', () => {
    const snapshot = passingSnapshot();
    snapshot.requirements = [
      satisfiedRequirement({
        evidenceLinks: [
          {
            ...acceptedEvidence('APPLICATION'),
            current: false,
            representative: false,
          },
        ],
      }),
    ];
    expect(
      evaluateG4(snapshot).gaps.some((gap) => gap.code === 'G4_ACCEPTED_EVIDENCE_MISSING'),
    ).toBe(true);
  });

  it('fails when upstream G0-G3 are missing or stale', () => {
    const evaluation = evaluateG4({
      ...passingSnapshot(),
      g0Status: null,
      g0Stale: true,
      g1Status: 'FAIL',
      g1Stale: true,
      g2Status: null,
      g2Stale: true,
      g3Status: 'FAIL',
      g3Stale: true,
    });
    expect(evaluation.status).toBe('FAIL');
    expect(evaluation.gaps.map((gap) => gap.code)).toEqual(
      expect.arrayContaining([
        'G4_G0_MISSING',
        'G4_G0_STALE',
        'G4_G1_MISSING',
        'G4_G1_STALE',
        'G4_G2_MISSING',
        'G4_G2_STALE',
        'G4_G3_MISSING',
        'G4_G3_STALE',
      ]),
    );
  });

  it('fails closed on malformed input', () => {
    const evaluation = evaluateG4({ gate: 'G4' });
    expect(evaluation.status).toBe('FAIL');
    expect(evaluation.gaps[0]).toEqual(expect.objectContaining({ code: 'SNAPSHOT_INVALID' }));
  });

  it('refuses production release requests', () => {
    expect(
      evaluateG4({ ...passingSnapshot(), productionReleaseRequested: true }).gaps.some(
        (gap) => gap.code === 'PRODUCTION_RELEASE_NOT_AUTHORIZED',
      ),
    ).toBe(true);
  });

  it('marks qualificationClaimEligible only for G4 PASS/PASS_WITH_CONSTRAINT with NOT_AUTHORIZED', () => {
    expect(qualificationClaimEligible(pass('G4'))).toBe(true);
    expect(qualificationClaimEligible(pass('G4', 'PASS_WITH_CONSTRAINT'))).toBe(true);
    expect(
      qualificationClaimEligible({
        ...pass('G4'),
        productionReleaseState: 'AUTHORIZED' as 'NOT_AUTHORIZED',
      }),
    ).toBe(false);
    expect(qualificationClaimEligible(pass('G3'))).toBe(false);
    expect(
      qualificationClaimEligible({
        ...pass('G4'),
        status: 'FAIL',
      }),
    ).toBe(false);
  });

  it('is routed by the central gate evaluator', () => {
    expect(evaluateGate({ snapshot: passingSnapshot() }).gate).toBe('G4');
    expect(evaluateGate({ snapshot: passingSnapshot() }).status).toBe('PASS');
  });

  it('requires current G1, G2, G3, and G4 before QUALIFICATION_CLAIM is eligible', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'QUALIFICATION_CLAIM',
        g1Evaluation: pass('G1'),
        g2Evaluation: pass('G2'),
        g3Evaluation: pass('G3'),
        g4Evaluation: pass('G4'),
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'QUALIFICATION_CLAIM',
        g1Evaluation: pass('G1'),
        g2Evaluation: pass('G2'),
        g3Evaluation: pass('G3'),
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g4' });
  });
});
