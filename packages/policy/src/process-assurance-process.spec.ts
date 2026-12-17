// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  type G2GateSnapshot,
  type TransferDomain,
  type TransferEvidenceItem,
} from '@forgeops/shared';

import { evaluateArtifactEligibility } from './process-assurance-gates';
import {
  allowedEnvelopeStates,
  buildG2SnapshotFromRecords,
  evaluateEnvelopePromotion,
  evaluateG2,
  evaluateTransferAssessment,
  isPassingG2,
  mergeG2Evaluation,
} from './process-assurance-process';

function transferEvidence(
  domain: TransferDomain,
  side: 'REFERENCE' | 'CANDIDATE',
  overrides: Partial<TransferEvidenceItem> = {},
) {
  return {
    domain,
    side,
    evidenceType: 'MEASURED' as const,
    pinKind: 'PUBLIC_MATERIAL' as const,
    validity: 'VERIFIED' as const,
    methodFamily: 'SYN-METHOD',
    sourceRecordType: 'CHARACTERIZATION_RESULT' as const,
    sourceRecordId: '0190f000-0000-7000-8000-0000000007e0',
    title: `${domain} ${side}`,
    quotedTitle: false,
    ...overrides,
  };
}

function completeTransferEvidence() {
  const domains = [
    'CHEMISTRY',
    'PSD',
    'MORPHOLOGY',
    'PROCESS_RESPONSE',
    'EQUIPMENT',
    'SAFETY',
  ] as const;
  return domains.flatMap((domain) => [
    transferEvidence(domain, 'REFERENCE'),
    transferEvidence(domain, 'CANDIDATE'),
  ]);
}

function g2Snapshot(overrides: Partial<G2GateSnapshot> = {}): G2GateSnapshot {
  return {
    gate: 'G2',
    targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    claimedEnvelopeState: 'OBSERVED_POINT',
    couponCount: 1,
    testResultCount: 1,
    hasApprovedReferenceOrDevelopmentEvidence: true,
    scopeIdentified: true,
    empiricalBoundsPresent: true,
    responsesPresent: true,
    gapsIdentified: true,
    allowedUseIdentified: true,
    safetySeatOccupied: true,
    empiricalOrCouponAnchorsPresent: true,
    literatureOrModelOnly: false,
    doePlanOnly: false,
    physicalSettingsPresent: true,
    g1Status: 'PASS',
    g1Stale: false,
    g2InputsStale: false,
    copiesParametersAcrossIdentities: false,
    treatsFixtureAssumptionAsMeasured: false,
    productionReleaseRequested: false,
    dataClassification: 'SYNTHETIC',
    evidence: [
      {
        kind: 'DEVELOPMENT',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        validity: 'VERIFIED',
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        approved: true,
      },
    ],
    ...overrides,
  };
}

const passedG1 = {
  gate: 'G1' as const,
  status: 'PASS' as const,
  ruleIds: [],
  gaps: [],
  productionReleaseState: 'NOT_AUTHORIZED' as const,
};
const passedG2 = { ...passedG1, gate: 'G2' as const };

describe('CS3: 4340 recipe copied to 4330 is refused; TransferAssessment only', () => {
  it('evaluates 4340 to 4330 as DEVELOPMENT_REQUIRED and never as equivalence', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [
        transferEvidence('CHEMISTRY', 'REFERENCE'),
        transferEvidence('CHEMISTRY', 'CANDIDATE'),
        transferEvidence('PSD', 'REFERENCE'),
      ],
      assumptions: [],
    });
    expect(result.conclusion).toBe('DEVELOPMENT_REQUIRED');
    expect(result.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(result.generatedNarrative.toLowerCase()).not.toContain('equivalent to 4340');
  });

  it('refuses same-identity transfer and parameter copying', () => {
    expect(
      evaluateTransferAssessment({
        referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        referenceDesignation: '4330',
        candidateDesignation: '4330',
        evidence: completeTransferEvidence(),
        assumptions: [],
      }).conclusion,
    ).toBe('UNSUPPORTED');
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RECIPE',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        copiesParametersAcrossIdentities: true,
        sourceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      }),
    ).toEqual({ effect: 'DENY', reason: 'equivalence-refused' });
  });
});

describe('CS3: cross-identity 4330 vs 4330M vs 4330V evidence use is refused', () => {
  it('returns NON_COMPARABLE for sibling 4330-family identities', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
      referenceDesignation: '4330',
      candidateDesignation: '4330M',
      evidence: completeTransferEvidence(),
      assumptions: [],
    });
    expect(result.conclusion).toBe('NON_COMPARABLE');
    expect(result.gaps.some((gap) => gap.code === 'EQUIVALENCE_REFUSED')).toBe(true);
  });
});

describe('CS3: assumed and fixture evidence cannot satisfy transfer or G2', () => {
  it('marks assumed transfer evidence unsupported and fails G2', () => {
    const transfer = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [
        transferEvidence('CHEMISTRY', 'REFERENCE', {
          evidenceType: 'ASSUMED',
          pinKind: 'FIXTURE_ASSUMPTION',
        }),
        transferEvidence('CHEMISTRY', 'CANDIDATE', {
          evidenceType: 'ASSUMED',
          pinKind: 'FIXTURE_ASSUMPTION',
        }),
      ],
      assumptions: [],
    });
    expect(transfer.domainComparisons[0]?.comparability).toBe('UNSUPPORTED');
    expect(evaluateG2(g2Snapshot({ treatsFixtureAssumptionAsMeasured: true })).status).toBe('FAIL');
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RUN_SHEET',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        treatsFixtureAssumptionAsMeasured: true,
      }),
    ).toEqual({ effect: 'DENY', reason: 'fixture-assumption-not-evidence' });
  });
});

describe('CS3: G2 PASS requires approved evidence, scope, bounds, responses, gaps, and allowed use', () => {
  it('passes a complete observed-point snapshot and fails closed on missing or stale backing', () => {
    expect(evaluateG2(g2Snapshot()).status).toBe('PASS');
    expect(
      evaluateG2(g2Snapshot({ g1Status: 'FAIL' })).gaps.some((gap) => gap.code === 'G2_G1_MISSING'),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ g1Stale: true })).gaps.some((gap) => gap.code === 'G2_G1_STALE'),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ hasApprovedReferenceOrDevelopmentEvidence: false })).gaps.some(
        (gap) => gap.code === 'G2_EVIDENCE_MISSING',
      ),
    ).toBe(true);
    expect(evaluateG2(g2Snapshot({ scopeIdentified: false })).gaps[0]?.code).toBe(
      'G2_SCOPE_MISSING',
    );
    expect(evaluateG2({ gate: 'G1' }).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
  });

  it('rejects cross-identity, pending, assumed, and fixture evidence even when a summary flag says approved', () => {
    const baseEvidence = g2Snapshot().evidence[0];
    if (!baseEvidence) {
      throw new Error('The G2 test fixture requires one evidence item.');
    }
    const mismatched = g2Snapshot({
      evidence: [
        {
          ...baseEvidence,
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        },
      ],
    });
    expect(
      evaluateG2(mismatched).gaps.some((gap) => gap.code === 'G2_EVIDENCE_IDENTITY_MISMATCH'),
    ).toBe(true);
    expect(
      evaluateG2(
        g2Snapshot({ evidence: [{ ...baseEvidence, validity: 'PENDING_REVIEW' }] }),
      ).gaps.some((gap) => gap.code === 'G2_EVIDENCE_NOT_VERIFIED'),
    ).toBe(true);
    expect(
      evaluateG2(
        g2Snapshot({
          evidence: [
            {
              ...baseEvidence,
              evidenceType: 'ASSUMED',
              pinKind: 'FIXTURE_ASSUMPTION',
            },
          ],
        }),
      ).gaps.some((gap) => gap.code === 'G2_UNGROUNDED_EVIDENCE'),
    ).toBe(true);
  });

  it('does not count NULL/TBD bounds or an absent explicit gap list as G2 backing', () => {
    const built = buildG2SnapshotFromRecords({
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      claimedEnvelopeState: 'OBSERVED_POINT',
      couponCount: 1,
      testResultCount: 1,
      scope: 'Synthetic scope',
      empiricalBounds: [{ value: 'TBD' }, { value: null }],
      responses: ['Synthetic response'],
      identifiedGaps: null,
      allowedUse: 'Development only',
      safetySeatOccupied: true,
      literatureOrModelOnly: false,
      doePlanOnly: false,
      physicalSettingsPresent: false,
      g1Status: 'PASS',
      g1Stale: false,
      g2InputsStale: false,
      copiesParametersAcrossIdentities: false,
      treatsFixtureAssumptionAsMeasured: false,
      productionReleaseRequested: false,
      dataClassification: 'SYNTHETIC',
      evidence: g2Snapshot().evidence,
    });
    expect(built.snapshot.empiricalBoundsPresent).toBe(false);
    expect(built.snapshot.gapsIdentified).toBe(false);
    expect(evaluateG2(built.snapshot).status).toBe('FAIL');
  });
});

describe('CS3: single coupon creates OBSERVED_POINT only', () => {
  it('fails G2 and envelope promotion for a one-coupon DEVELOPMENT_REGION', () => {
    const result = evaluateG2(
      g2Snapshot({ claimedEnvelopeState: 'DEVELOPMENT_REGION', couponCount: 1 }),
    );
    expect(result.gaps.some((gap) => gap.code === 'G2_SINGLE_COUPON_NOT_REGION')).toBe(true);
    expect(
      evaluateEnvelopePromotion({
        from: 'OBSERVED_POINT',
        to: 'DEVELOPMENT_REGION',
        couponCount: 1,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-single-coupon-not-region' });
  });

  it('allows a bounded DEVELOPMENT_REGION only with two coupons, G2, safety, and empirical anchors', () => {
    expect(
      evaluateG2(
        g2Snapshot({
          claimedEnvelopeState: 'DEVELOPMENT_REGION',
          couponCount: 2,
          testResultCount: 2,
        }),
      ).status,
    ).toBe('PASS');
    expect(
      evaluateEnvelopePromotion({
        from: 'OBSERVED_POINT',
        to: 'DEVELOPMENT_REGION',
        couponCount: 2,
        g2Status: 'PASS_WITH_CONSTRAINT',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('refuses direct creation as DEVELOPMENT_REGION or INVALIDATED', () => {
    const base = {
      from: null,
      couponCount: 2,
      g2Status: 'PASS' as const,
      safetySeatOccupied: true,
      empiricalOrCouponAnchorsPresent: true,
      literatureOrModelOnly: false,
      doePlanOnly: false,
    };
    expect(evaluateEnvelopePromotion({ ...base, to: 'DEVELOPMENT_REGION' })).toEqual({
      effect: 'DENY',
      reason: 'envelope-promotion-not-allowed',
    });
    expect(evaluateEnvelopePromotion({ ...base, to: 'INVALIDATED' })).toEqual({
      effect: 'DENY',
      reason: 'envelope-cannot-start-invalidated',
    });
  });
});

describe('CS3: transfer comparison requires exact method-family sets', () => {
  it('rejects a candidate set with an extra incompatible method', () => {
    const evidence = completeTransferEvidence();
    evidence.push(transferEvidence('CHEMISTRY', 'CANDIDATE', { methodFamily: 'OTHER-METHOD' }));
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence,
      assumptions: [],
    });
    expect(
      result.domainComparisons.find((comparison) => comparison.domain === 'CHEMISTRY')
        ?.comparability,
    ).toBe('NON_COMPARABLE');
  });
});

describe('CS3: literature, model, and DOE plans are not run authority', () => {
  it('fails G2 and refuses envelope promotion', () => {
    expect(
      evaluateG2(g2Snapshot({ literatureOrModelOnly: true })).gaps.some(
        (gap) => gap.code === 'G2_LITERATURE_NOT_RUN_AUTHORITY',
      ),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ doePlanOnly: true })).gaps.some(
        (gap) => gap.code === 'G2_DOE_NOT_RUN_AUTHORITY',
      ),
    ).toBe(true);
    expect(
      evaluateEnvelopePromotion({
        from: null,
        to: 'OBSERVED_POINT',
        couponCount: 1,
        g2Status: null,
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: true,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-not-run-authority' });
  });
});

describe('CS3: physical settings require SAFETY plus empirical or coupon anchors', () => {
  it('fails closed when either anchor is missing', () => {
    expect(
      evaluateG2(g2Snapshot({ safetySeatOccupied: false })).gaps.some(
        (gap) => gap.code === 'G2_SAFETY_MISSING',
      ),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ empiricalOrCouponAnchorsPresent: false })).gaps.some(
        (gap) => gap.code === 'G2_EMPIRICAL_ANCHOR_MISSING',
      ),
    ).toBe(true);
  });
});

describe('CS3: higher envelope and production-release claims fail closed', () => {
  it('refuses QUALIFICATION_CANDIDATE, APPROVED_PROCESS_REGION, and production release', () => {
    expect(
      evaluateG2(
        g2Snapshot({ claimedEnvelopeState: 'APPROVED_PROCESS_REGION', couponCount: 4 }),
      ).gaps.some((gap) => gap.code === 'G2_HIGHER_ENVELOPE_REFUSED'),
    ).toBe(true);
    expect(
      evaluateEnvelopePromotion({
        from: 'DEVELOPMENT_REGION',
        to: 'APPROVED_PROCESS_REGION',
        couponCount: 4,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-higher-claim-refused' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'PRODUCTION_RELEASE',
        evaluation: passedG1,
        g2Evaluation: passedG2,
      }),
    ).toEqual({ effect: 'DENY', reason: 'production-release-not-authorized' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'APPROVED_PROCESS_REGION',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        couponCount: 1,
      }),
    ).toEqual({ effect: 'DENY', reason: 'single-coupon-not-region' });
  });
});

describe('CS3: stale G1 or G2 backing refuses recipe and DOE authorization', () => {
  it('denies when either gate is stale or missing', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'DOE_AUTHORIZATION',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        g2Stale: true,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g2' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RECIPE',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        g1Stale: true,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-not-eligible' });
  });
});

describe('CS3: transfer domain comparison covers every fail-closed branch', () => {
  it('treats a missing candidate or reference side as a domain gap', () => {
    const missingCandidate = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [transferEvidence('CHEMISTRY', 'REFERENCE')],
      assumptions: [],
    });
    expect(
      missingCandidate.domainComparisons.find((item) => item.domain === 'CHEMISTRY')?.comparability,
    ).toBe('GAP');
    expect(
      missingCandidate.domainComparisons.find((item) => item.domain === 'CHEMISTRY')
        ?.candidateEvidenceType,
    ).toBeNull();

    const missingReference = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [transferEvidence('CHEMISTRY', 'CANDIDATE')],
      assumptions: [],
    });
    expect(
      missingReference.domainComparisons.find((item) => item.domain === 'CHEMISTRY')
        ?.referenceEvidenceType,
    ).toBeNull();
    expect(
      missingReference.domainComparisons.find((item) => item.domain === 'CHEMISTRY')?.methodFamily,
    ).toBe('SYN-METHOD');
  });

  it('refuses assumed evidence independently of fixture pins', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [
        transferEvidence('CHEMISTRY', 'REFERENCE', { evidenceType: 'ASSUMED' }),
        transferEvidence('CHEMISTRY', 'CANDIDATE'),
      ],
      assumptions: [],
    });
    expect(result.domainComparisons.find((item) => item.domain === 'CHEMISTRY')?.reasonCode).toBe(
      'TRANSFER_ASSUMED_NOT_EVIDENCE',
    );
  });

  it('refuses unapproved measured evidence even when both sides are present', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [
        transferEvidence('CHEMISTRY', 'REFERENCE', { validity: 'PENDING_REVIEW' }),
        transferEvidence('CHEMISTRY', 'CANDIDATE', { evidenceType: 'HUMAN_APPROVED' }),
      ],
      assumptions: [],
    });
    expect(result.domainComparisons.find((item) => item.domain === 'CHEMISTRY')?.reasonCode).toBe(
      'TRANSFER_UNAPPROVED',
    );
  });

  it('returns TRANSFER_SCREENABLE only when every required domain is comparable', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: completeTransferEvidence(),
      assumptions: [],
    });
    expect(result.conclusion).toBe('TRANSFER_SCREENABLE');
    expect(result.generatedNarrative).toContain('screenable only');
  });

  it('concludes NON_COMPARABLE or UNSUPPORTED when every required domain shares that state', () => {
    const nonComparable = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: completeTransferEvidence().map((item) =>
        item.side === 'CANDIDATE' ? { ...item, methodFamily: 'OTHER-METHOD' } : item,
      ),
      assumptions: [],
    });
    expect(nonComparable.conclusion).toBe('NON_COMPARABLE');

    const unsupported = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: completeTransferEvidence().map((item) => ({
        ...item,
        validity: 'PENDING_REVIEW' as const,
      })),
      assumptions: [],
    });
    expect(unsupported.conclusion).toBe('UNSUPPORTED');
  });

  it('fails closed on an invalid snapshot and a generated banned phrase', () => {
    expect(evaluateTransferAssessment({}).conclusion).toBe('UNSUPPORTED');
    expect(evaluateTransferAssessment({}).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
    const banned = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: 'equivalent to 4340',
      evidence: completeTransferEvidence(),
      assumptions: [],
    });
    expect(banned.conclusion).toBe('UNSUPPORTED');
    expect(banned.gaps[0]?.code).toBe('BANNED_GENERATED_PHRASE');
  });
});

describe('CS3: G2 evaluation covers remaining fail-closed snapshot branches', () => {
  it('fails closed on identity mismatch, parameter copy, stale inputs, and missing statements', () => {
    expect(
      evaluateG2({
        snapshot: g2Snapshot({
          targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
          evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        }),
      }).gaps.some((gap) => gap.code === 'EQUIVALENCE_REFUSED'),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ copiesParametersAcrossIdentities: true })).gaps.some(
        (gap) => gap.code === 'G2_PARAMETER_COPY_REFUSED',
      ),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ productionReleaseRequested: true })).gaps.some(
        (gap) => gap.code === 'PRODUCTION_RELEASE_NOT_AUTHORIZED',
      ),
    ).toBe(true);
    expect(
      evaluateG2(g2Snapshot({ g2InputsStale: true })).gaps.some((gap) => gap.code === 'G2_STALE'),
    ).toBe(true);
    expect(evaluateG2(g2Snapshot({ responsesPresent: false })).gaps[0]?.code).toBe(
      'G2_RESPONSES_MISSING',
    );
    expect(evaluateG2(g2Snapshot({ allowedUseIdentified: false })).gaps[0]?.code).toBe(
      'G2_ALLOWED_USE_MISSING',
    );
    expect(evaluateG2(g2Snapshot({ g1Status: 'PASS_WITH_CONSTRAINT' })).status).toBe('PASS');
  });

  it('refuses QUALIFICATION_CANDIDATE and approved assumed evidence', () => {
    const baseEvidence = g2Snapshot().evidence[0];
    if (!baseEvidence) {
      throw new Error('The G2 test fixture requires one evidence item.');
    }
    expect(
      evaluateG2(
        g2Snapshot({ claimedEnvelopeState: 'QUALIFICATION_CANDIDATE', couponCount: 4 }),
      ).gaps.some((gap) => gap.code === 'G2_HIGHER_ENVELOPE_REFUSED'),
    ).toBe(true);
    expect(
      evaluateG2(
        g2Snapshot({
          evidence: [{ ...baseEvidence, evidenceType: 'ASSUMED', approved: true }],
        }),
      ).gaps.some((gap) => gap.code === 'ASSUMED_NOT_EVIDENCE'),
    ).toBe(true);
  });
});

describe('CS3: envelope promotion and G2 helpers cover remaining lifecycle edges', () => {
  it('denies malformed input, invalidated sources, missing coupons, and missing G2/safety', () => {
    expect(evaluateEnvelopePromotion({})).toEqual({
      effect: 'DENY',
      reason: 'envelope-promotion-input-invalid',
    });
    expect(
      evaluateEnvelopePromotion({
        from: 'INVALIDATED',
        to: 'OBSERVED_POINT',
        couponCount: 1,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-invalidated' });
    expect(
      evaluateEnvelopePromotion({
        from: 'DEVELOPMENT_REGION',
        to: 'INVALIDATED',
        couponCount: 2,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateEnvelopePromotion({
        from: null,
        to: 'OBSERVED_POINT',
        couponCount: 0,
        g2Status: null,
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-coupon-required' });
    expect(
      evaluateEnvelopePromotion({
        from: 'DEVELOPMENT_REGION',
        to: 'OBSERVED_POINT',
        couponCount: 1,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-promotion-not-allowed' });
    expect(
      evaluateEnvelopePromotion({
        from: null,
        to: 'OBSERVED_POINT',
        couponCount: 1,
        g2Status: null,
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateEnvelopePromotion({
        from: 'OBSERVED_POINT',
        to: 'DEVELOPMENT_REGION',
        couponCount: 2,
        g2Status: 'FAIL',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-requires-g2' });
    expect(
      evaluateEnvelopePromotion({
        from: 'OBSERVED_POINT',
        to: 'DEVELOPMENT_REGION',
        couponCount: 2,
        g2Status: 'PASS',
        safetySeatOccupied: false,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-requires-safety-and-empirical' });
    expect(
      evaluateEnvelopePromotion({
        from: null,
        to: 'OBSERVED_POINT',
        couponCount: 1,
        g2Status: null,
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: true,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-not-run-authority' });
    expect(
      evaluateEnvelopePromotion({
        from: 'DEVELOPMENT_REGION',
        to: 'QUALIFICATION_CANDIDATE',
        couponCount: 4,
        g2Status: 'PASS',
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'envelope-higher-claim-refused' });
  });

  it('merges builder gaps, reports passing G2, and lists allowed envelope states', () => {
    const passed = {
      gate: 'G2' as const,
      status: 'PASS' as const,
      ruleIds: ['g2-envelope'],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED' as const,
    };
    expect(mergeG2Evaluation(passed, [])).toBe(passed);
    expect(
      mergeG2Evaluation(passed, [
        { domain: null, code: 'EQUIVALENCE_REFUSED', message: 'Identity mismatch.' },
      ]).status,
    ).toBe('FAIL');
    expect(isPassingG2('PASS')).toBe(true);
    expect(isPassingG2('PASS_WITH_CONSTRAINT')).toBe(true);
    expect(isPassingG2('FAIL')).toBe(false);
    expect(isPassingG2(null)).toBe(false);
    expect(allowedEnvelopeStates(null)).toEqual(['OBSERVED_POINT']);
    expect(allowedEnvelopeStates('OBSERVED_POINT')).toEqual(['DEVELOPMENT_REGION', 'INVALIDATED']);
    expect(allowedEnvelopeStates('DEVELOPMENT_REGION')).toEqual(['INVALIDATED']);
    expect(allowedEnvelopeStates('INVALIDATED')).toEqual([]);
  });

  it('records a builder identity gap when evidence and target identities differ', () => {
    const built = buildG2SnapshotFromRecords({
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      claimedEnvelopeState: 'OBSERVED_POINT',
      couponCount: 1,
      testResultCount: 1,
      scope: 'Synthetic scope',
      empiricalBounds: [{ value: '40' }],
      responses: ['Synthetic response'],
      identifiedGaps: [],
      allowedUse: 'Development only',
      safetySeatOccupied: true,
      literatureOrModelOnly: false,
      doePlanOnly: false,
      physicalSettingsPresent: true,
      g1Status: 'PASS',
      g1Stale: false,
      g2InputsStale: false,
      copiesParametersAcrossIdentities: false,
      treatsFixtureAssumptionAsMeasured: false,
      productionReleaseRequested: false,
      dataClassification: 'SYNTHETIC',
      evidence: g2Snapshot().evidence,
    });
    expect(built.builderGaps.some((gap) => gap.code === 'EQUIVALENCE_REFUSED')).toBe(true);
    expect(built.snapshot.empiricalBoundsPresent).toBe(true);
    expect(built.snapshot.hasApprovedReferenceOrDevelopmentEvidence).toBe(true);
  });
});

describe('CS3: quoted evidence titles are allowed while generated banned phrases are not', () => {
  it('keeps a quoted historical title out of the generated-narrative ban', () => {
    const result = evaluateTransferAssessment({
      referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      referenceDesignation: '4340',
      candidateDesignation: '4330',
      evidence: [
        transferEvidence('CHEMISTRY', 'REFERENCE', {
          title: '4340 equivalent hardness coupon',
          quotedTitle: true,
        }),
        transferEvidence('CHEMISTRY', 'CANDIDATE'),
      ],
      assumptions: [],
    });
    expect(result.conclusion).toBe('DEVELOPMENT_REQUIRED');
    expect(result.generatedNarrative).not.toMatch(/equivalent to 4340/i);
  });
});
