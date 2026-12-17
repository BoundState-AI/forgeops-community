// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  ALWAYS_ON_G1_DOMAINS,
  CANDIDATE_G1_DOMAINS,
  NEW_PRODUCT_ADDITIVE_G1_DOMAINS,
  NEW_PRODUCT_G1_DOMAINS,
  SYNTHETIC_ENGINEER_PERSON_ID,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_MEASURED_HASH,
  SYNTHETIC_ROLE_PEOPLE,
  GateSnapshotSchema,
  createAppendixARules,
  type EvidenceDomain,
  type EvidenceType,
  type GateEvidenceItem,
  type GateSnapshot,
} from '@forgeops/shared';

import {
  evaluateArtifactEligibility,
  evaluateG0,
  evaluateG1,
  evaluateGate,
  evaluateMatrixPublish,
  evaluateMatrixRelease,
  evaluateMatrixReview,
  evaluateSeatAssignment,
} from './process-assurance-gates';

const rules = createAppendixARules();

function measured(domain: EvidenceDomain, identityKey: string): GateEvidenceItem {
  return {
    domain,
    evidenceType: 'MEASURED',
    pinKind: 'SYNTHETIC_IDENTITY',
    validity: 'VERIFIED',
    dataClassification: 'SYNTHETIC',
    materialIdentityKey: identityKey,
    methodId: 'SYN-METHOD-ISO13320-V1',
    instrumentId: 'SYN-INST-01',
    laboratoryId: 'SYN-LAB-01',
    rawAssetSha256: SYNTHETIC_MEASURED_HASH,
    reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    realWorldAuthority: false,
  };
}

function snapshot(
  overrides: Partial<GateSnapshot> &
    Pick<
      GateSnapshot,
      'targetMaterialIdentityKey' | 'designation' | 'isCandidate' | 'isNewProduct'
    >,
): GateSnapshot {
  const identity = overrides.targetMaterialIdentityKey;

  return {
    gate: 'G1',
    evidenceMaterialIdentityKey: identity,
    criticality: 'DEVELOPMENT',
    dataClassification: 'SYNTHETIC',
    governingSpecRevision: 'ISSUE_UNVERIFIED',
    intendedEvidenceUse: 'DEVELOPMENT',
    supplierManufacturingChange: {
      supplierChanged: false,
      manufacturingRouteChanged: false,
    },
    invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
    requestedDisposition: 'NONE',
    requirementsBaselinePresent: true,
    technicalApproverPresent: true,
    intakeComplete: true,
    analoguesRecorded: true,
    baselineFrozen: true,
    baselineReleased: true,
    citedFixtureAssumptions: [],
    evidence: [],
    ...overrides,
    targetMaterialIdentityKey: identity,
  };
}

function completeEvidence(
  identityKey: string,
  extra: readonly EvidenceDomain[] = [],
): GateEvidenceItem[] {
  return [...ALWAYS_ON_G1_DOMAINS, ...extra].map((domain) => measured(domain, identityKey));
}

function candidateBaselineEvidence(identityKey: string): GateEvidenceItem[] {
  return CANDIDATE_G1_DOMAINS.map((domain) => measured(domain, identityKey));
}

function newProductEvidence(identityKey: string): GateEvidenceItem[] {
  return [...CANDIDATE_G1_DOMAINS, ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS].map((domain) =>
    measured(domain, identityKey),
  );
}

describe('CS0: unmatched scope and unclassified criticality are PROHIBITED', () => {
  it('evaluates designation and candidate predicates and every unclassified matrix input', () => {
    const candidate = snapshot({
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      evidence: completeEvidence(SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330),
    });
    const rule = {
      id: 'focused-predicate',
      order: 1,
      predicates: {
        identityKey: null,
        designation: null,
        isCandidate: null,
        isNewProduct: null,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: null,
        invokedRequirements: null,
      },
      requiredDomains: ['SAMPLING' as const],
      permittedEvidenceTypes: ['MEASURED' as const],
      defaultAction: 'REQUIRE' as const,
    };

    expect(
      evaluateG1({
        snapshot: candidate,
        rules: [{ ...rule, predicates: { ...rule.predicates, designation: 'not-4330' } }],
      }).status,
    ).toBe('PROHIBITED');
    expect(
      evaluateG1({
        snapshot: candidate,
        rules: [{ ...rule, predicates: { ...rule.predicates, isCandidate: false } }],
      }).status,
    ).toBe('PROHIBITED');
    expect(
      evaluateG1({ snapshot: { ...candidate, isCandidate: null }, rules: [rule] }).status,
    ).toBe('PROHIBITED');
    expect(
      evaluateG1({
        snapshot: { ...candidate, supplierManufacturingChange: null },
        rules: [rule],
      }).status,
    ).toBe('PROHIBITED');
  });

  it('fails closed when no rule matches', () => {
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: 'unknown-alloy',
        designation: '9999',
        isCandidate: true,
        isNewProduct: false,
        evidence: completeEvidence('unknown-alloy'),
      }),
      rules,
    });

    expect(result.status).toBe('PROHIBITED');
    expect(result.gaps[0]?.code).toBe('DEFAULT_DENY');
    expect(result.productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('prohibits unclassified criticality even with complete synthetic MEASURED evidence', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        criticality: 'UNCLASSIFIED',
        evidence: completeEvidence(identity, NEW_PRODUCT_G1_DOMAINS),
      }),
      rules,
    });

    expect(result.status).toBe('PROHIBITED');
  });
});

describe('CS0: always-on G1 domains apply even when a matching rule lists none', () => {
  it('fails empty evidence against a REQUIRE rule with no requiredDomains', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        evidence: [],
      }),
      rules: [
        {
          id: 'empty-require',
          order: 1,
          predicates: {
            identityKey: identity,
            designation: '4330',
            isCandidate: true,
            isNewProduct: false,
            criticality: null,
            intendedEvidenceUse: null,
            supplierManufacturingChange: null,
            invokedRequirements: null,
          },
          requiredDomains: [],
          permittedEvidenceTypes: ['MEASURED'],
          defaultAction: 'REQUIRE',
        },
      ],
    });

    expect(result.status).toBe('FAIL');
    expect(result.gaps.map((gap) => gap.domain)).toEqual(
      expect.arrayContaining(['SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY']),
    );
  });
});

describe('CS0: incomplete 4330 snapshot fails G1', () => {
  it('refuses a CoA plus D50-only candidate', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence: [
          {
            ...measured('CHEMISTRY', identity),
            evidenceType: 'SUPPLIER_DECLARED',
          },
          measured('PSD_RAW', identity),
        ],
      }),
      rules,
    });

    expect(result.status).toBe('FAIL');
    expect(result.gaps.map((gap) => gap.domain)).toEqual(
      expect.arrayContaining(['SAMPLING', 'CHEMISTRY', 'EXPOSURE_CUSTODY']),
    );
    expect(result.gaps.some((gap) => gap.code === 'SUPPLIER_DECLARED_NOT_PERMITTED')).toBe(true);
  });
});

describe('CS0: complete synthetic MEASURED snapshots exercise G1 pass predicates', () => {
  it('passes a 4330 new-product snapshot with synthetic MEASURED provenance', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence: completeEvidence(identity, NEW_PRODUCT_G1_DOMAINS),
      }),
      rules,
    });

    expect(result.status).toBe('PASS');
    expect(result.gaps).toEqual([]);
    expect(result.ruleIds).toEqual(
      expect.arrayContaining(['all-4330-candidate-lots', 'new-4330-product-route']),
    );
    expect(result.productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('accepts a valid duplicate domain item regardless of evidence ordering', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const validChemistry = measured('CHEMISTRY', identity);
    const invalidChemistry = { ...validChemistry, validity: 'PENDING_REVIEW' as const };
    const remainingEvidence = completeEvidence(identity, NEW_PRODUCT_G1_DOMAINS).filter(
      (item) => item.domain !== 'CHEMISTRY',
    );
    const evaluate = (chemistryEvidence: GateEvidenceItem[]) =>
      evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: true,
          evidence: [...remainingEvidence, ...chemistryEvidence],
        }),
        rules,
      });

    const invalidThenValid = evaluate([invalidChemistry, validChemistry]);
    const validThenInvalid = evaluate([validChemistry, invalidChemistry]);

    expect(invalidThenValid.status).toBe('PASS');
    expect(validThenInvalid).toEqual(invalidThenValid);
  });

  it('passes the 4340 analogue snapshot without implying 4330 equivalence', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4340',
        isCandidate: false,
        isNewProduct: false,
        evidence: completeEvidence(identity),
      }),
      rules,
    });

    expect(result.status).toBe('PASS');
    expect(result.ruleIds).toEqual(['4340-analogue-lots']);
  });
});

describe('CS0: ASSUMED and FIXTURE_ASSUMPTION cannot satisfy required evidence', () => {
  it('rejects MEASURED evidence that is still a FIXTURE_ASSUMPTION', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const evidence = completeEvidence(identity, NEW_PRODUCT_G1_DOMAINS).map((item) =>
      item.domain === 'CHEMISTRY' ? { ...item, pinKind: 'FIXTURE_ASSUMPTION' as const } : item,
    );
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence,
      }),
      rules,
    });

    expect(result.status).toBe('FAIL');
    expect(result.gaps.some((gap) => gap.code === 'FIXTURE_ASSUMPTION_NOT_EVIDENCE')).toBe(true);
  });

  it.each(['ASSUMED', 'LITERATURE', 'MODELED'] as const)(
    'rejects %s on an otherwise complete 4330 snapshot',
    (evidenceType: EvidenceType) => {
      const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
      const evidence = completeEvidence(identity, NEW_PRODUCT_G1_DOMAINS).map((item) =>
        item.domain === 'CHEMISTRY' ? { ...item, evidenceType } : item,
      );
      const result = evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: true,
          evidence,
        }),
        rules,
      });

      expect(result.status).toBe('FAIL');
      expect(result.gaps.some((gap) => gap.domain === 'CHEMISTRY')).toBe(true);
    },
  );

  it('accepts SUPPLIER_DECLARED only when a released rule names that type', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const alwaysOnRule = rules.find((rule) => rule.id === 'all-4330-candidate-lots');

    if (!alwaysOnRule) {
      throw new Error('Appendix A is missing the always-on 4330 rule.');
    }

    const permitted = [
      {
        ...alwaysOnRule,
        permittedEvidenceTypes: [
          'MEASURED',
          'HUMAN_APPROVED',
          'SUPPLIER_DECLARED',
        ] as EvidenceType[],
      },
      ...rules.filter((rule) => rule.id !== 'all-4330-candidate-lots'),
    ];
    const evidence = candidateBaselineEvidence(identity).map((item) =>
      item.domain === 'PACKAGING' ? item : item,
    );
    const withDeclaredPackaging = [
      ...evidence,
      {
        ...measured('PACKAGING', identity),
        evidenceType: 'SUPPLIER_DECLARED' as const,
      },
    ];

    const denied = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        evidence: candidateBaselineEvidence(identity).map((item) =>
          item.domain === 'CHEMISTRY'
            ? { ...item, evidenceType: 'SUPPLIER_DECLARED' as const }
            : item,
        ),
      }),
      rules,
    });

    expect(denied.status).toBe('FAIL');

    const allowedPackagingRule = {
      id: 'packaging-may-be-declared',
      order: 99,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: null,
        invokedRequirements: null,
      },
      requiredDomains: ['PACKAGING'] as EvidenceDomain[],
      permittedEvidenceTypes: ['SUPPLIER_DECLARED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };

    const allowed = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        evidence: withDeclaredPackaging,
      }),
      rules: [...permitted, allowedPackagingRule],
    });

    expect(allowed.status).toBe('PASS');
  });
});

describe('CS0: 4340 / 4330 / 4330M / 4330V evidence is not interchangeable', () => {
  it.each([
    [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M, '4330M'],
    [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V, '4330V'],
    [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340, '4340'],
  ] as const)('refuses 4330 evidence against %s', (target, designation) => {
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: target,
        evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation,
        isCandidate: designation !== '4340',
        isNewProduct: false,
        evidence: completeEvidence(SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330),
      }),
      rules,
    });

    expect(result.status).toBe('FAIL');
    expect(result.gaps.some((gap) => gap.code === 'EQUIVALENCE_REFUSED')).toBe(true);
  });
});

describe('CS0: matrix publish requires dual review and rejects self-review', () => {
  it('allows two authenticated reviewers who are not the owner', () => {
    expect(
      evaluateMatrixReview({
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateMatrixRelease({
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        reviewerPersonIds: [
          SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        ],
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('rejects the owner as a reviewer', () => {
    expect(
      evaluateMatrixReview({
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      }),
    ).toEqual({ effect: 'DENY', reason: 'matrix-self-review' });
  });

  it('rejects release with fewer than two distinct reviewers', () => {
    expect(
      evaluateMatrixRelease({
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        reviewerPersonIds: [SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId],
      }),
    ).toEqual({ effect: 'DENY', reason: 'matrix-dual-review-required' });
  });

  it('rejects an owner as a release reviewer and keeps the legacy publish entry point gated', () => {
    const ownerPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
    const engineerPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
    const manufacturingPersonId = SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId;

    expect(
      evaluateMatrixRelease({
        ownerPersonId,
        reviewerPersonIds: [ownerPersonId, engineerPersonId],
      }),
    ).toEqual({ effect: 'DENY', reason: 'matrix-self-review' });
    expect(
      evaluateMatrixPublish({
        ownerPersonId,
        reviewerPersonIds: [engineerPersonId, manufacturingPersonId],
      }),
    ).toEqual({ effect: 'ALLOW' });
  });
});

describe('CS0: administrator cannot occupy the TECHNICAL seat', () => {
  it('denies DOCUMENT_CONTROLLER_ADMIN as holder or deputy', () => {
    expect(
      evaluateSeatAssignment({
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        seat: 'TECHNICAL',
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        holderRoleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
        deputyRoleKeys: ['FUNCTIONAL_MANAGER'],
      }),
    ).toEqual({ effect: 'DENY', reason: 'seat-administrator-forbidden' });
  });

  it('allows a named technical holder who is not an administrator', () => {
    expect(
      evaluateSeatAssignment({
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        seat: 'TECHNICAL',
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        deputyPersonId: SYNTHETIC_ENGINEER_PERSON_ID,
        holderRoleKeys: ['FUNCTIONAL_MANAGER'],
        deputyRoleKeys: ['ENGINEER'],
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('rejects overlapping holder and deputy assignments and an administrator deputy', () => {
    const holderPersonId = SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId;

    expect(
      evaluateSeatAssignment({
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        seat: 'TECHNICAL',
        holderPersonId,
        deputyPersonId: holderPersonId,
        holderRoleKeys: ['FUNCTIONAL_MANAGER'],
        deputyRoleKeys: ['FUNCTIONAL_MANAGER'],
      }),
    ).toEqual({ effect: 'DENY', reason: 'seat-holder-deputy-same' });
    expect(
      evaluateSeatAssignment({
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        seat: 'TECHNICAL',
        holderPersonId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        holderRoleKeys: ['FUNCTIONAL_MANAGER'],
        deputyRoleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
    ).toEqual({ effect: 'DENY', reason: 'seat-administrator-forbidden' });
  });

  it('rejects self-assignment as the TECHNICAL holder or deputy', () => {
    const actorPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;

    for (const assignment of [
      {
        holderPersonId: actorPersonId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      },
      {
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        deputyPersonId: actorPersonId,
      },
    ]) {
      expect(
        evaluateSeatAssignment({
          actorPersonId,
          seat: 'TECHNICAL',
          ...assignment,
          holderRoleKeys: ['QUALITY_ENGINEER'],
          deputyRoleKeys: ['ENGINEER'],
        }),
      ).toEqual({ effect: 'DENY', reason: 'seat-technical-self-assignment' });
    }
  });
});

describe('CS0: recipe-shaped artifacts are ineligible when G1 has not passed', () => {
  const failedG1 = {
    gate: 'G1' as const,
    status: 'FAIL' as const,
    ruleIds: [],
    gaps: [],
    productionReleaseState: 'NOT_AUTHORIZED' as const,
  };
  const passedG1 = { ...failedG1, status: 'PASS' as const };
  const passedG2 = { ...failedG1, gate: 'G2' as const, status: 'PASS' as const };
  const passedG0 = { ...failedG1, gate: 'G0' as const, status: 'PASS' as const };

  it.each(['RECIPE', 'RUN_SHEET', 'DOE_AUTHORIZATION', 'READINESS_GO'] as const)(
    'refuses %s after a G1 FAIL',
    (artifactKind) => {
      expect(evaluateArtifactEligibility({ artifactKind, evaluation: failedG1 })).toEqual({
        effect: 'DENY',
        reason: 'artifact-not-eligible',
      });
    },
  );

  it('refuses a run sheet after G1 PASS when G2 backing is missing', () => {
    expect(
      evaluateArtifactEligibility({ artifactKind: 'RUN_SHEET', evaluation: passedG1 }),
    ).toEqual({
      effect: 'DENY',
      reason: 'artifact-requires-g2',
    });
  });

  it('allows a run sheet only after current G1 and G2 PASS', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RUN_SHEET',
        evaluation: passedG1,
        g2Evaluation: passedG2,
      }),
    ).toEqual({
      effect: 'ALLOW',
    });
  });

  it('allows a constrained G1 pass only with G2 backing', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'DOE_AUTHORIZATION',
        evaluation: { ...passedG1, status: 'PASS_WITH_CONSTRAINT' },
        g2Evaluation: { ...passedG2, status: 'PASS_WITH_CONSTRAINT' },
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('refuses a client-attested PASS that is not a G1 evaluation', () => {
    expect(evaluateArtifactEligibility({ artifactKind: 'RECIPE', evaluation: passedG0 })).toEqual({
      effect: 'DENY',
      reason: 'artifact-requires-g1',
    });
  });
});

describe('CS0: G0 is evaluated as G0 and later gates are not silently G1', () => {
  it('passes a preliminary DEVELOPMENT_REQUIRED G0 with baseline and classified criticality', () => {
    const result = evaluateG0({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
      }),
    });

    expect(result.gate).toBe('G0');
    expect(result.status).toBe('PASS');
  });

  it('fails FEASIBLE G0 when the governing issue is unverified', () => {
    const result = evaluateG0({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        requestedDisposition: 'FEASIBLE',
      }),
    });

    expect(result.gate).toBe('G0');
    expect(result.status).toBe('FAIL');
    expect(result.gaps.some((gap) => gap.code === 'ISSUE_UNVERIFIED')).toBe(true);
  });

  it('fails closed for malformed, mismatched, unclassified, and incomplete G0 inputs', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;

    expect(evaluateG0(undefined).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
    expect(
      evaluateG0({
        snapshot: snapshot({
          gate: 'G1',
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
        }),
      }).gaps[0]?.code,
    ).toBe('GATE_MISMATCH');
    expect(
      evaluateG0(
        snapshot({
          gate: 'G0',
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          criticality: 'UNCLASSIFIED',
        }),
      ).status,
    ).toBe('PROHIBITED');

    const incomplete = evaluateG0({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        requestedDisposition: 'FEASIBLE',
        requirementsBaselinePresent: false,
        technicalApproverPresent: false,
      }),
    });

    expect(incomplete.gaps.map((gap) => gap.code)).toEqual(
      expect.arrayContaining(['MISSING_BASELINE', 'MISSING_APPROVER', 'ISSUE_UNVERIFIED']),
    );
  });

  it('rejects omitted deterministic G0 predicates before evaluation', () => {
    const complete = snapshot({
      gate: 'G0',
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      requestedDisposition: 'DEVELOPMENT_REQUIRED',
    });
    const partial = { ...complete } as Partial<GateSnapshot>;
    delete partial.intakeComplete;

    expect(evaluateG0({ snapshot: partial }).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
    expect(evaluateGate({ snapshot: partial }).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
  });

  it('fails G0 when intake is incomplete or analogues are not recorded', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const incomplete = evaluateG0({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
        intakeComplete: false,
        analoguesRecorded: false,
      }),
    });

    expect(incomplete.status).toBe('FAIL');
    expect(incomplete.gaps.map((gap) => gap.code)).toEqual(
      expect.arrayContaining(['INTAKE_INCOMPLETE', 'ANALOGUES_MISSING']),
    );
    expect(incomplete.productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('fails FEASIBLE G0 when a cited fixture assumption is unverified', () => {
    const result = evaluateG0({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        requestedDisposition: 'FEASIBLE',
        governingSpecRevision: 'Rev A',
        technicalApproverPresent: true,
        citedFixtureAssumptions: [
          { key: 'assumption.atomization', verificationState: 'UNVERIFIED' },
        ],
      }),
    });

    expect(result.status).toBe('FAIL');
    expect(result.gaps.some((gap) => gap.code === 'FIXTURE_ASSUMPTION_NOT_EVIDENCE')).toBe(true);
  });

  it('does not evaluate a G0 payload as G1', () => {
    const result = evaluateGate({
      snapshot: snapshot({
        gate: 'G0',
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
      }),
      rules,
    });

    expect(result.gate).toBe('G0');
  });

  it('refuses a G1-shaped payload as G2 rather than evaluating it as G1', () => {
    const result = evaluateGate({
      snapshot: snapshot({
        gate: 'G2',
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence: completeEvidence(
          SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
          NEW_PRODUCT_G1_DOMAINS,
        ),
      }),
      rules,
    });

    expect(result.gate).toBe('G2');
    expect(result.status).toBe('FAIL');
    expect(result.gaps[0]?.code).toBe('GATE_MISMATCH');
  });

  it('routes valid G1 snapshots to G1 and rejects malformed gate input', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;

    expect(evaluateGate(undefined).gaps[0]?.code).toBe('SNAPSHOT_INVALID');
    expect(
      evaluateGate({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          evidence: candidateBaselineEvidence(identity),
        }),
        rules,
      }).status,
    ).toBe('PASS');
  });
});

describe('process-assurance gates fail closed', () => {
  it('rejects malformed G1 input without throwing', () => {
    expect(evaluateG1(undefined).status).toBe('FAIL');
    expect(evaluateArtifactEligibility({})).toEqual({
      effect: 'DENY',
      reason: 'artifact-eligibility-input-invalid',
    });
    expect(evaluateMatrixRelease({})).toEqual({
      effect: 'DENY',
      reason: 'matrix-publish-input-invalid',
    });
    expect(evaluateMatrixReview({})).toEqual({
      effect: 'DENY',
      reason: 'matrix-review-input-invalid',
    });
    expect(evaluateSeatAssignment({})).toEqual({
      effect: 'DENY',
      reason: 'seat-assignment-input-invalid',
    });
  });

  it('refuses a non-G1 snapshot, prohibited scope, mismatched item, and unverified evidence', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;

    expect(
      evaluateG1({
        snapshot: snapshot({
          gate: 'G0',
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
        }),
        rules,
      }).gaps[0]?.code,
    ).toBe('GATE_MISMATCH');

    const prohibitingRules = rules.map((rule) =>
      rule.id === 'all-4330-candidate-lots'
        ? { ...rule, defaultAction: 'PROHIBIT' as const }
        : rule,
    );
    expect(
      evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          evidence: completeEvidence(identity),
        }),
        rules: prohibitingRules,
      }).status,
    ).toBe('PROHIBITED');

    const mismatchedItem = completeEvidence(identity).map((item) =>
      item.domain === 'CHEMISTRY'
        ? { ...item, materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340 }
        : item,
    );
    expect(
      evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          evidence: mismatchedItem,
        }),
        rules,
      }).gaps.some((gap) => gap.code === 'EQUIVALENCE_REFUSED'),
    ).toBe(true);

    const unverifiedEvidence = completeEvidence(identity).map((item) =>
      item.domain === 'CHEMISTRY' ? { ...item, validity: 'PENDING_REVIEW' as const } : item,
    );
    expect(
      evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          evidence: unverifiedEvidence,
        }),
        rules,
      }).gaps.some((gap) => gap.code === 'EVIDENCE_NOT_VERIFIED'),
    ).toBe(true);
  });
});

describe('CS0: intended evidence use is required and a specific-use rule does not match changed or missing context', () => {
  it('prohibits production-intent scope until a separately approved rule names it', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        criticality: 'PRODUCTION_INTENT',
        evidence: candidateBaselineEvidence(identity),
      }),
      rules,
    });

    expect(result.status).toBe('PROHIBITED');
    expect(result.gaps[0]?.code).toBe('DEFAULT_DENY');
  });

  it('prohibits when intendedEvidenceUse is null (unclassified)', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        intendedEvidenceUse: null,
        evidence: candidateBaselineEvidence(identity),
      }),
      rules,
    });
    expect(result.status).toBe('PROHIBITED');
    expect(result.gaps[0]?.code).toBe('DEFAULT_DENY');
  });

  it('an old broad rule pinned to a specific intended use does not match a snapshot with different use', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const specificUseRule = {
      id: 'old-broad-4330-for-qualification-only',
      order: 5,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: null,
        criticality: null,
        intendedEvidenceUse: 'QUALIFICATION',
        supplierManufacturingChange: null,
        invokedRequirements: null,
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS],
      permittedEvidenceTypes: ['MEASURED', 'HUMAN_APPROVED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };
    const resultDifferent = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        intendedEvidenceUse: 'DEVELOPMENT',
        evidence: candidateBaselineEvidence(identity),
      }),
      rules: [specificUseRule],
    });
    expect(resultDifferent.status).toBe('PROHIBITED');

    const resultMissing = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        intendedEvidenceUse: null,
        evidence: candidateBaselineEvidence(identity),
      }),
      rules: [specificUseRule],
    });
    expect(resultMissing.status).toBe('PROHIBITED');
  });

  it('released development rules do not inherit a changed use, supplier, route, or requirement basis', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const cases = [
      snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        intendedEvidenceUse: 'QUALIFICATION',
        evidence: candidateBaselineEvidence(identity),
      }),
      snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        supplierManufacturingChange: { supplierChanged: true, manufacturingRouteChanged: false },
        evidence: candidateBaselineEvidence(identity),
      }),
      snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R2', revision: '1' }],
        evidence: candidateBaselineEvidence(identity),
      }),
    ];

    for (const changed of cases) {
      expect(evaluateG1({ snapshot: changed, rules }).status).toBe('PROHIBITED');
    }
  });
});

describe('CS0: supplier/manufacturing change context must match deterministically', () => {
  it('a rule requiring no supplier or route change does not match a snapshot that declares a change', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const noChangeRule = {
      id: '4330-established-no-change',
      order: 6,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: false },
        invokedRequirements: null,
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS],
      permittedEvidenceTypes: ['MEASURED', 'HUMAN_APPROVED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };
    const changedSnapshot = snapshot({
      targetMaterialIdentityKey: identity,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      supplierManufacturingChange: { supplierChanged: true, manufacturingRouteChanged: false },
      evidence: candidateBaselineEvidence(identity),
    });
    const result = evaluateG1({ snapshot: changedSnapshot, rules: [noChangeRule] });
    expect(result.status).toBe('PROHIBITED');
  });

  it('exact supplier+route change tuple matches only when both booleans align', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const changeRule = {
      id: '4330-supplier-route-change',
      order: 7,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: null,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: { supplierChanged: true, manufacturingRouteChanged: true },
        invokedRequirements: null,
      },
      requiredDomains: [...ALWAYS_ON_G1_DOMAINS],
      permittedEvidenceTypes: ['MEASURED', 'HUMAN_APPROVED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };
    const matching = snapshot({
      targetMaterialIdentityKey: identity,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      supplierManufacturingChange: { supplierChanged: true, manufacturingRouteChanged: true },
      evidence: completeEvidence(identity),
    });
    const nonMatching = snapshot({
      targetMaterialIdentityKey: identity,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      supplierManufacturingChange: { supplierChanged: true, manufacturingRouteChanged: false },
      evidence: completeEvidence(identity),
    });
    expect(evaluateG1({ snapshot: matching, rules: [changeRule] }).status).toBe('PASS');
    expect(evaluateG1({ snapshot: nonMatching, rules: [changeRule] }).status).toBe('PROHIBITED');
  });
});

describe('CS0: invoked requirements match as an exact order-independent set', () => {
  it('rule matches when invoked requirement pairs are present regardless of snapshot order', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const reqsRule = {
      id: '4330-invoked-reqs-order',
      order: 8,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: null,
        invokedRequirements: [
          { id: 'SYN-REQ-CS-PILOT-R1', revision: '1' },
          { id: 'SYN-REQ-CS-PILOT-R2', revision: 'A' },
        ],
      },
      requiredDomains: [...ALWAYS_ON_G1_DOMAINS],
      permittedEvidenceTypes: ['MEASURED', 'HUMAN_APPROVED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };
    const reversed = snapshot({
      targetMaterialIdentityKey: identity,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      invokedRequirements: [
        { id: 'SYN-REQ-CS-PILOT-R2', revision: 'A' },
        { id: 'SYN-REQ-CS-PILOT-R1', revision: '1' },
      ],
      evidence: completeEvidence(identity),
    });
    const result = evaluateG1({ snapshot: reversed, rules: [reqsRule] });
    expect(result.status).toBe('PASS');
    expect(result.ruleIds).toContain('4330-invoked-reqs-order');
  });

  it('rule rejects missing, extra, and duplicate requirement pairs', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const reqsRule = {
      id: '4330-req-pair-required',
      order: 9,
      predicates: {
        identityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        criticality: null,
        intendedEvidenceUse: null,
        supplierManufacturingChange: null,
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
      },
      requiredDomains: [...ALWAYS_ON_G1_DOMAINS],
      permittedEvidenceTypes: ['MEASURED', 'HUMAN_APPROVED'] as EvidenceType[],
      defaultAction: 'REQUIRE' as const,
    };
    const invalidRequirementSets = [
      [],
      [
        { id: 'SYN-REQ-CS-PILOT-R1', revision: '1' },
        { id: 'SYN-REQ-CS-PILOT-R2', revision: 'A' },
      ],
      [
        { id: 'SYN-REQ-CS-PILOT-R1', revision: '1' },
        { id: 'SYN-REQ-CS-PILOT-R1', revision: '1' },
      ],
    ];

    for (const invokedRequirements of invalidRequirementSets) {
      const invalid = snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        invokedRequirements,
        evidence: completeEvidence(identity),
      });
      expect(evaluateG1({ snapshot: invalid, rules: [reqsRule] }).status).toBe('PROHIBITED');
    }
  });

  it('prohibits a version-1 snapshot with all new applicability dimensions absent', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const current = snapshot({
      targetMaterialIdentityKey: identity,
      designation: '4330',
      isCandidate: true,
      isNewProduct: false,
      evidence: candidateBaselineEvidence(identity),
    });
    const legacy = { ...current } as Partial<GateSnapshot>;
    delete legacy.intendedEvidenceUse;
    delete legacy.supplierManufacturingChange;
    delete legacy.invokedRequirements;

    expect(evaluateG1({ snapshot: legacy, rules }).status).toBe('PROHIBITED');
  });
});

describe('CS0: candidate baseline domains apply to established 4330/4330M/4330V candidates; new-product is additive', () => {
  it('established 4330 candidate without candidate baseline domains fails with gaps on morphology/density/etc', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        evidence: completeEvidence(identity),
      }),
      rules,
    });
    expect(result.status).toBe('FAIL');
    const gapDomains = result.gaps.map((gap) => gap.domain);
    expect(gapDomains).toEqual(
      expect.arrayContaining([
        'MORPHOLOGY',
        'DENSITY_FLOW',
        'INTERSTITIAL_SURFACE_MOISTURE',
        'PACKAGING',
      ]),
    );
  });

  it('4330M and 4330V established candidates also require the candidate baseline', () => {
    for (const [key, desig] of [
      [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M, '4330M'],
      [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V, '4330V'],
    ] as const) {
      const result = evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: key,
          designation: desig,
          isCandidate: true,
          isNewProduct: false,
          evidence: completeEvidence(key),
        }),
        rules,
      });
      expect(result.status).toBe('FAIL');
      expect(result.gaps.some((g) => g.domain === 'MORPHOLOGY')).toBe(true);
    }
  });

  it('new-product 4330 requires candidate baseline plus additive domains; providing only baseline fails', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const onlyBaseline = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence: candidateBaselineEvidence(identity),
      }),
      rules,
    });
    expect(onlyBaseline.status).toBe('FAIL');
    const missingAdditive = onlyBaseline.gaps.map((gap) => gap.domain);
    expect(missingAdditive).toEqual(
      expect.arrayContaining(['MANUFACTURING_ROUTE', 'INTERNAL_STATE', 'PHASES']),
    );

    const fullNew = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        evidence: newProductEvidence(identity),
      }),
      rules,
    });
    expect(fullNew.status).toBe('PASS');
    expect(fullNew.ruleIds).toEqual(
      expect.arrayContaining(['all-4330-candidate-lots', 'new-4330-product-route']),
    );
  });

  it('a new manufacturing route is additive even when product status is established', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const baselineOnly = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: true },
        evidence: candidateBaselineEvidence(identity),
      }),
      rules,
    });
    expect(baselineOnly.status).toBe('FAIL');
    expect(baselineOnly.gaps.some((gap) => gap.domain === 'MANUFACTURING_ROUTE')).toBe(true);

    const complete = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: true },
        evidence: newProductEvidence(identity),
      }),
      rules,
    });
    expect(complete.status).toBe('PASS');
    expect(complete.ruleIds).toContain('4330-supplier-stable-new-route');
  });

  it('new-product 4330M and 4330V snapshots receive the same additive domains', () => {
    for (const [identity, designation, ruleId] of [
      [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M, '4330M', 'new-4330m-product-route'],
      [SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V, '4330V', 'new-4330v-product-route'],
    ] as const) {
      const result = evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation,
          isCandidate: true,
          isNewProduct: true,
          evidence: newProductEvidence(identity),
        }),
        rules,
      });
      expect(result.status).toBe('PASS');
      expect(result.ruleIds).toContain(ruleId);
    }
  });

  it('providing candidate baseline for established 4330 passes the baseline rule', () => {
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const result = evaluateG1({
      snapshot: snapshot({
        targetMaterialIdentityKey: identity,
        designation: '4330',
        isCandidate: true,
        isNewProduct: false,
        evidence: candidateBaselineEvidence(identity),
      }),
      rules,
    });
    expect(result.status).toBe('PASS');
    expect(result.ruleIds).toContain('all-4330-candidate-lots');
  });
});

describe('CS3: G2 routing and remaining artifact-eligibility branches', () => {
  const passedG1 = {
    gate: 'G1' as const,
    status: 'PASS' as const,
    ruleIds: [],
    gaps: [],
    productionReleaseState: 'NOT_AUTHORIZED' as const,
  };
  const passedG2 = { ...passedG1, gate: 'G2' as const };
  const passedG3 = { ...passedG1, gate: 'G3' as const };
  const g2Snapshot = {
    gate: 'G2' as const,
    targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    criticality: 'DEVELOPMENT' as const,
    isCandidate: false,
    isNewProduct: false,
    designation: '4330',
    intendedEvidenceUse: 'DEVELOPMENT' as const,
    supplierManufacturingChange: {
      supplierChanged: false,
      manufacturingRouteChanged: false,
    },
    invokedRequirements: [],
    governingSpecRevision: 'SYN-REV-1',
    requestedDisposition: 'NONE' as const,
    requirementsBaselinePresent: true,
    intakeComplete: true,
    analoguesRecorded: true,
    baselineFrozen: true,
    baselineReleased: true,
    technicalApproverPresent: true,
    claimedEnvelopeState: 'OBSERVED_POINT' as const,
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
    g1Status: 'PASS' as const,
    g1Stale: false,
    g2InputsStale: false,
    copiesParametersAcrossIdentities: false,
    treatsFixtureAssumptionAsMeasured: false,
    productionReleaseRequested: false,
    dataClassification: 'SYNTHETIC' as const,
    evidence: [
      {
        kind: 'DEVELOPMENT' as const,
        evidenceType: 'MEASURED' as const,
        pinKind: 'SYNTHETIC_IDENTITY' as const,
        validity: 'VERIFIED' as const,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        approved: true,
        domain: 'CHEMISTRY' as const,
        dataClassification: 'SYNTHETIC' as const,
        methodId: 'SYN-METHOD',
        instrumentId: 'SYN-INSTRUMENT',
        laboratoryId: 'SYN-LAB',
        rawAssetSha256: 'a'.repeat(64),
        reviewerPersonId: '0190f000-0000-7000-8000-000000000021',
        realWorldAuthority: false as const,
        reviewedByPersonId: '0190f000-0000-7000-8000-000000000021',
        reviewedAt: '2026-08-18T00:00:00.000Z',
      },
    ],
  };

  it('routes a valid G2 snapshot through evaluateGate and refuses non-comparable evidence', () => {
    const generalSnapshot = GateSnapshotSchema.safeParse(g2Snapshot);
    expect(generalSnapshot.success, generalSnapshot.error?.message).toBe(true);
    expect(evaluateGate({ snapshot: g2Snapshot }).gate).toBe('G2');
    expect(evaluateGate({ snapshot: g2Snapshot }).status).toBe('PASS');
    const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
    const nonComparable = completeEvidence(identity).map((item) =>
      item.domain === 'CHEMISTRY' ? { ...item, validity: 'NON_COMPARABLE' as const } : item,
    );
    expect(
      evaluateG1({
        snapshot: snapshot({
          targetMaterialIdentityKey: identity,
          designation: '4330',
          isCandidate: true,
          isNewProduct: false,
          evidence: nonComparable,
        }),
        rules,
      }).gaps.some((gap) => gap.code === 'NON_COMPARABLE'),
    ).toBe(true);
  });

  it('refuses cross-identity recipe, run-sheet, and DOE artifacts', () => {
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RUN_SHEET',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        sourceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      }),
    ).toEqual({ effect: 'DENY', reason: 'equivalence-refused' });
  });

  it('requires upstream gates for qualification, readiness, transfer, and decision-packet artifacts', () => {
    const passedG4 = {
      gate: 'G4' as const,
      status: 'PASS' as const,
      ruleIds: [],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED' as const,
    };
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'QUALIFICATION_CLAIM',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        g3Evaluation: passedG3,
        g4Evaluation: passedG4,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'QUALIFICATION_CLAIM',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        g3Evaluation: passedG3,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g4' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'QUALIFICATION_CLAIM',
        evaluation: passedG1,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g2' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        evaluation: passedG1,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g2' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        g1Evaluation: passedG1,
        g2Evaluation: passedG2,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g3' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        g1Evaluation: passedG1,
        g2Evaluation: passedG2,
        g3Evaluation: passedG3,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'READINESS_GO',
        evaluation: passedG2,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g1' });
    expect(evaluateArtifactEligibility({ artifactKind: 'READINESS_GO' })).toEqual({
      effect: 'DENY',
      reason: 'artifact-not-eligible',
    });
    expect(evaluateArtifactEligibility({ artifactKind: 'TRANSFER_EXPORT' })).toEqual({
      effect: 'ALLOW',
    });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'PROCESS_DECISION_PACKET',
        g1Evaluation: passedG1,
        g2Evaluation: passedG2,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'PROCESS_DECISION_PACKET',
        g1Evaluation: passedG1,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g1-and-g2' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RECIPE',
        evaluation: passedG2,
        g2Evaluation: passedG2,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g1' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'RECIPE',
        evaluation: passedG1,
        g2Evaluation: passedG1,
      }),
    ).toEqual({ effect: 'DENY', reason: 'artifact-requires-g2' });
    expect(
      evaluateArtifactEligibility({
        artifactKind: 'APPROVED_PROCESS_REGION',
        evaluation: passedG1,
        g2Evaluation: passedG2,
        couponCount: 4,
      }),
    ).toEqual({ effect: 'DENY', reason: 'higher-envelope-claim-refused' });
  });
});
