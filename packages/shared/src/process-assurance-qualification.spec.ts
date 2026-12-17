// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  CreateQualificationPackageRequestSchema,
  G4GateSnapshotSchema,
  QUALIFICATION_DEFINITION_VERSION,
  QUALIFICATION_EVIDENCE_RECORD_KINDS,
  QUALIFICATION_GENERATOR_VERSION,
  QualificationDeviationInputSchema,
  QualificationEvidenceClassSchema,
  QualificationEvidenceLinkInputSchema,
  QualificationExactExportSchema,
  QualificationRequirementInputSchema,
  RequalificationTriggerInputSchema,
  canonicalQualificationPackageDefinition,
  hashQualificationPackageDefinition,
  qualificationPackageStateForEvaluation,
} from './process-assurance-qualification';
import { hashCanonicalJson } from './process-assurance';

const UUID = '0190f000-0000-7000-8000-000000001400';
const HASH = 'c'.repeat(64);

function binding() {
  return {
    materialIdentityId: UUID,
    materialIdentityKey: 'material.synthetic.4330',
    g0EvaluationId: UUID,
    g0SnapshotSha256: HASH,
    passportId: UUID,
    g1EvaluationId: UUID,
    g1SnapshotSha256: HASH,
    processEnvelopeId: UUID,
    g2EvaluationId: UUID,
    g2SnapshotSha256: HASH,
    readinessReviewId: UUID,
    g3EvaluationId: UUID,
    g3SnapshotSha256: HASH,
  };
}

function requirementInput(overrides: Record<string, unknown> = {}) {
  return {
    requirementKey: 'application-bond',
    title: 'Application bond evidence',
    domain: 'APPLICATION',
    scoped: true,
    scope: 'Synthetic application bond scope.',
    limits: ['No production release.'],
    requiredEvidenceClasses: ['APPLICATION'],
    disposition: 'SATISFIED',
    ownerSeat: 'TECHNICAL',
    ownerPersonId: null,
    evidenceLinks: [],
    deviation: null,
    ...overrides,
  };
}

function createRequest(overrides: Record<string, unknown> = {}) {
  return {
    projectId: UUID,
    pilotId: UUID,
    displayKey: 'QUAL-PKG-1',
    scope: 'Synthetic qualification package scope.',
    limits: ['No production release.'],
    approvalMethod: 'Independent QUALITY and TECHNICAL seats.',
    binding: binding(),
    requiredSeats: ['QUALITY', 'TECHNICAL'],
    requirements: [requirementInput()],
    triggers: [
      {
        triggerKey: 'process-envelope-change',
        description: 'Requalify when the process envelope revision changes.',
        monitoredRecordType: 'ProcessEnvelope',
        monitoredRecordId: UUID,
        baselineRevision: 1,
        baselineSha256: HASH,
        active: true,
        ownerSeat: 'PROCESS',
      },
    ],
    ...overrides,
  };
}

describe('CS5 qualification contracts', () => {
  it('rejects productionReleaseState AUTHORIZED on packages and exact exports', () => {
    expect(
      QualificationExactExportSchema.safeParse({
        generatorVersion: QUALIFICATION_GENERATOR_VERSION,
        packageId: UUID,
        packageRevision: 1,
        packageSnapshotSha256: HASH,
        evaluation: {
          gate: 'G4',
          status: 'PASS',
          ruleIds: [],
          gaps: [],
          productionReleaseState: 'AUTHORIZED',
        },
        requirements: [],
        triggers: [],
        approvals: [],
        dataClassification: 'SYNTHETIC',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
        productionReleaseState: 'AUTHORIZED',
      }).success,
    ).toBe(false);
  });

  it('enumerates exactly the six qualification evidence classes', () => {
    expect(QualificationEvidenceClassSchema.options).toEqual([
      'POWDER',
      'PROCESS',
      'COUPON',
      'NDT',
      'DESTRUCTIVE',
      'APPLICATION',
    ]);
  });

  it('requires a deviation only for DEVIATED requirements', () => {
    expect(
      QualificationRequirementInputSchema.safeParse(
        requirementInput({ disposition: 'DEVIATED', deviation: null }),
      ).success,
    ).toBe(false);
    expect(
      QualificationRequirementInputSchema.safeParse(
        requirementInput({
          disposition: 'SATISFIED',
          deviation: {
            reason: 'Synthetic deviation.',
            limits: ['No production release.'],
            expiresAt: null,
          },
        }),
      ).success,
    ).toBe(false);
    expect(
      QualificationRequirementInputSchema.safeParse(
        requirementInput({
          disposition: 'DEVIATED',
          deviation: {
            reason: 'Synthetic deviation.',
            limits: ['No production release.'],
            expiresAt: null,
          },
        }),
      ).success,
    ).toBe(true);
  });

  it('rejects caller-supplied evidence acceptance flags and deviation approvals', () => {
    expect(
      QualificationEvidenceLinkInputSchema.safeParse({
        evidenceClass: 'APPLICATION',
        sourceRecordType: 'EvidenceRecord',
        sourceRecordId: UUID,
        sourceRevision: 1,
        title: 'Synthetic evidence',
        contentSha256: HASH,
        acceptanceRationale: 'Synthetic rationale.',
        accepted: true,
        current: true,
        representative: true,
        acceptedByPersonId: UUID,
        acceptedAt: '2026-08-18T00:00:00.000Z',
        dataClassification: 'SYNTHETIC',
      }).success,
    ).toBe(false);
    expect(
      QualificationDeviationInputSchema.safeParse({
        reason: 'Synthetic deviation.',
        limits: ['No production release.'],
        approved: true,
        approvedByPersonId: UUID,
        approvalEventId: UUID,
        boundPackageRevision: 1,
        boundSnapshotSha256: HASH,
        expiresAt: null,
      }).success,
    ).toBe(false);
    expect(
      QualificationEvidenceLinkInputSchema.safeParse({
        evidenceClass: 'APPLICATION',
        sourceRecordType: 'EvidenceRecord',
        sourceRecordId: UUID,
        sourceRevision: 1,
        title: 'Synthetic evidence',
        contentSha256: HASH,
        acceptanceRationale: 'Synthetic rationale.',
      }).success,
    ).toBe(true);
  });

  it('rejects incomplete or malformed G4 snapshots', () => {
    expect(G4GateSnapshotSchema.safeParse({ gate: 'G4' }).success).toBe(false);
    expect(
      G4GateSnapshotSchema.safeParse({
        gate: 'G4',
        packageId: UUID,
        packageRevision: 1,
        packageSnapshotSha256: HASH,
        packageCurrent: true,
        configurationDriftDetected: false,
        scope: 'Synthetic scope.',
        limits: ['No production release.'],
        approvalMethod: 'Independent seats.',
        binding: binding(),
        bindingMatches: true,
        g0Status: 'PASS',
        g0Stale: false,
        g1Status: 'PASS',
        g1Stale: false,
        g2Status: 'PASS',
        g2Stale: false,
        g3Status: 'PASS',
        g3Stale: false,
        evidenceBindingMatches: true,
        evaluatedAt: '2026-08-18T00:00:00.000Z',
        requiredSeats: ['QUALITY'],
        occupiedSeats: ['QUALITY'],
        approvals: [],
        packageCreatorPersonId: UUID,
        requirements: [],
        triggers: [],
        productionReleaseRequested: false,
        productionReleaseState: 'NOT_AUTHORIZED',
        dataClassification: 'SYNTHETIC',
      }).success,
    ).toBe(false);
  });

  it('requires generator version and NOT_AUTHORIZED production release on exact export', () => {
    expect(
      QualificationExactExportSchema.safeParse({
        generatorVersion: 'wrong-generator',
        packageId: UUID,
        packageRevision: 1,
        packageSnapshotSha256: HASH,
        evaluation: {
          gate: 'G4',
          status: 'PASS',
          ruleIds: [],
          gaps: [],
          productionReleaseState: 'NOT_AUTHORIZED',
        },
        requirements: [],
        triggers: [],
        approvals: [],
        dataClassification: 'SYNTHETIC',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
        productionReleaseState: 'NOT_AUTHORIZED',
      }).success,
    ).toBe(false);
    expect(
      QualificationExactExportSchema.safeParse({
        generatorVersion: QUALIFICATION_GENERATOR_VERSION,
        packageId: UUID,
        packageRevision: 1,
        packageSnapshotSha256: HASH,
        evaluation: {
          gate: 'G4',
          status: 'PASS',
          ruleIds: [],
          gaps: [],
          productionReleaseState: 'NOT_AUTHORIZED',
        },
        requirements: [],
        triggers: [],
        approvals: [],
        dataClassification: 'SYNTHETIC',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
        productionReleaseState: 'NOT_AUTHORIZED',
      }).success,
    ).toBe(true);
  });

  it('requires at least one requirement and one requalification trigger on create', () => {
    expect(
      CreateQualificationPackageRequestSchema.safeParse(
        createRequest({ requirements: [], triggers: [] }),
      ).success,
    ).toBe(false);
    expect(CreateQualificationPackageRequestSchema.safeParse(createRequest()).success).toBe(true);
  });

  it('admits only active process-envelope requalification baselines', () => {
    const trigger = createRequest().triggers[0];
    expect(RequalificationTriggerInputSchema.safeParse(trigger).success).toBe(true);
    expect(
      RequalificationTriggerInputSchema.safeParse({
        ...trigger,
        monitoredRecordType: 'QualificationPackage',
      }).success,
    ).toBe(false);
    expect(RequalificationTriggerInputSchema.safeParse({ ...trigger, active: false }).success).toBe(
      false,
    );
  });

  it('maps G4 evaluation status onto qualification package state', () => {
    expect(
      qualificationPackageStateForEvaluation({
        gate: 'G4',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      }),
    ).toBe('PASS');
    expect(
      qualificationPackageStateForEvaluation({
        gate: 'G4',
        status: 'PASS_WITH_CONSTRAINT',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      }),
    ).toBe('PASS_WITH_CONSTRAINT');
    expect(
      qualificationPackageStateForEvaluation({
        gate: 'G4',
        status: 'INVALIDATED',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      }),
    ).toBe('INVALIDATED');
    expect(
      qualificationPackageStateForEvaluation({
        gate: 'G4',
        status: 'SUPERSEDED',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      }),
    ).toBe('INVALIDATED');
    expect(
      qualificationPackageStateForEvaluation({
        gate: 'G4',
        status: 'FAIL',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      }),
    ).toBe('FAIL');
  });

  it('hashes a canonical package definition without circular timestamps or approval fields', () => {
    const definition = {
      id: UUID,
      displayKey: 'QUAL-PKG-1',
      scope: 'Synthetic qualification package scope.',
      limits: ['No production release.'],
      approvalMethod: 'Independent QUALITY and TECHNICAL seats.',
      binding: binding(),
      requiredSeats: ['QUALITY', 'TECHNICAL'],
      requirements: [
        {
          requirementKey: 'application-bond',
          title: 'Application bond evidence',
          domain: 'APPLICATION' as const,
          scoped: true,
          scope: 'Synthetic application bond scope.',
          limits: ['No production release.'],
          requiredEvidenceClasses: ['APPLICATION' as const],
          disposition: 'DEVIATED' as const,
          ownerSeat: 'TECHNICAL',
          ownerPersonId: null,
          evidenceLinks: [
            {
              evidenceClass: 'APPLICATION' as const,
              sourceRecordType: 'EvidenceRecord',
              sourceRecordId: UUID,
              sourceRevision: 1,
              title: 'Synthetic evidence',
              contentSha256: HASH,
            },
          ],
          deviation: {
            reason: 'Synthetic deviation.',
            limits: ['No production release.'],
            expiresAt: '2026-12-31T00:00:00.000Z',
          },
        },
      ],
      triggers: [
        {
          triggerKey: 'process-envelope-change',
          description: 'Requalify when the process envelope revision changes.',
          monitoredRecordType: 'ProcessEnvelope',
          monitoredRecordId: UUID,
          baselineRevision: 1,
          baselineSha256: HASH,
          active: true,
          ownerSeat: 'PROCESS',
        },
      ],
    };
    const canonical = canonicalQualificationPackageDefinition(definition);
    expect(canonical.schema).toBe(QUALIFICATION_DEFINITION_VERSION);
    expect(JSON.stringify(canonical)).not.toContain('approvedByPersonId');
    expect(JSON.stringify(canonical)).not.toContain('boundSnapshotSha256');
    expect(JSON.stringify(canonical)).not.toContain('createdAt');
    expect(hashQualificationPackageDefinition(definition)).toBe(hashCanonicalJson(canonical));
    expect(hashQualificationPackageDefinition(definition)).toBe(
      hashQualificationPackageDefinition(definition),
    );
    expect(QUALIFICATION_EVIDENCE_RECORD_KINDS.APPLICATION).toBe('CS5_APPLICATION_EVIDENCE');
  });
});
