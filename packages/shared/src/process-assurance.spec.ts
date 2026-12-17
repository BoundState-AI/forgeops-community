// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  ALWAYS_ON_G1_DOMAINS,
  CANDIDATE_G1_DOMAINS,
  CANDIDATE_BASELINE_G1_DOMAINS,
  NEW_PRODUCT_ADDITIVE_G1_DOMAINS,
  NEW_PRODUCT_G1_DOMAINS,
  ApplicabilityRuleSchema,
  ArtifactKindSchema,
  CreateFeasibilityDispositionRequestSchema,
  EvidenceTypeSchema,
  FeasibilityLimitSchema,
  FeasibilityClaimSchema,
  FixtureManifestSchema,
  FixturePinSchema,
  G0GateSnapshotSchema,
  GateSnapshotSchema,
  MaterialIdentitySchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProductionReleaseStateSchema,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_MEASURED_HASH,
  canonicalizeJson,
  createAppendixARules,
  hashCanonicalJson,
  isIntakeComplete,
  ownerSeatForGapCode,
  workItemTypeForGapCode,
} from './process-assurance';

describe('process-assurance schemas', () => {
  it('hashes snapshots independently of object key order', () => {
    const left = { b: 1, a: { z: 2, y: [3, { d: 4, c: 5 }] } };
    const right = { a: { y: [3, { c: 5, d: 4 }], z: 2 }, b: 1 };

    expect(canonicalizeJson(left)).toBe(canonicalizeJson(right));
    expect(hashCanonicalJson(left)).toBe(hashCanonicalJson(right));
    expect(hashCanonicalJson(left)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps production release as a visible non-workflow', () => {
    expect(ProductionReleaseStateSchema.options).toEqual(['NOT_AUTHORIZED']);
  });

  it('does not encode SAE alloys as a platform enum', () => {
    const parsed = MaterialIdentitySchema.pick({ identityKey: true, designation: true }).safeParse({
      identityKey: 'some-future-alloy',
      designation: '9999X',
    });

    expect(parsed.success).toBe(true);
    expect(Object.values(SYNTHETIC_MATERIAL_IDENTITY_KEYS)).toHaveLength(4);
    expect(new Set(Object.values(SYNTHETIC_MATERIAL_IDENTITY_KEYS)).size).toBe(4);
  });

  it('requires a cited public source field on public pins', () => {
    const pin = FixturePinSchema.parse({
      key: 'material.4340.designation',
      value: 'SAE 4340 · UNS G43400',
      kind: 'PUBLIC_MATERIAL',
      replaceable: false,
      citedPublicSource: 'SAE / UNS public designation',
      assumption: null,
    });

    expect(pin.citedPublicSource).toContain('UNS');
  });

  it('requires assumption metadata for FIXTURE_ASSUMPTION pins', () => {
    const result = FixtureManifestSchema.safeParse({
      version: 1,
      format: 'forgeops.process-assurance-fixture/v1',
      dataClassification: 'SYNTHETIC',
      pins: [
        {
          key: 'assumption.atomization',
          value: 'gas-atomized',
          kind: 'FIXTURE_ASSUMPTION',
          replaceable: true,
          citedPublicSource: null,
          assumption: {
            key: 'assumption.atomization',
            value: 'gas-atomized',
            rationale: 'Needed to exercise a powder G1 path.',
            owner: 'product-technical-lead',
            verificationState: 'UNVERIFIED',
            intendedUse: 'Test snapshots only',
            replacementTrigger: 'Approved product data sheet',
          },
        },
      ],
      contentSha256: createHash('sha256').update('x').digest('hex'),
    });

    expect(result.success).toBe(true);
  });

  it('Appendix A rules require MEASURED or HUMAN_APPROVED, not ASSUMED or undeclared CoA', () => {
    for (const rule of createAppendixARules()) {
      expect(ApplicabilityRuleSchema.parse(rule).permittedEvidenceTypes).toEqual([
        'MEASURED',
        'HUMAN_APPROVED',
      ]);
      expect(rule.permittedEvidenceTypes).not.toContain('ASSUMED');
      expect(rule.permittedEvidenceTypes).not.toContain('SUPPLIER_DECLARED');
    }
  });

  it('always-on and new-product domain sets stay disjoint except by design', () => {
    expect(ALWAYS_ON_G1_DOMAINS).toHaveLength(4);
    expect(NEW_PRODUCT_G1_DOMAINS).toHaveLength(7);
    const newProduct = new Set<string>(NEW_PRODUCT_G1_DOMAINS);
    expect(ALWAYS_ON_G1_DOMAINS.some((domain) => newProduct.has(domain))).toBe(false);
  });

  it('candidate baseline domains are the four always-on plus four candidate extras and are disjoint from always-on', () => {
    expect(CANDIDATE_BASELINE_G1_DOMAINS).toHaveLength(4);
    expect(CANDIDATE_G1_DOMAINS).toHaveLength(8);
    const always = new Set<string>(ALWAYS_ON_G1_DOMAINS);
    expect(CANDIDATE_BASELINE_G1_DOMAINS.some((domain) => always.has(domain))).toBe(false);
    const baselineSet = new Set(CANDIDATE_G1_DOMAINS);
    for (const domain of ALWAYS_ON_G1_DOMAINS) expect(baselineSet.has(domain)).toBe(true);
    for (const domain of CANDIDATE_BASELINE_G1_DOMAINS) expect(baselineSet.has(domain)).toBe(true);
  });

  it('new-product additive domains are disjoint from both always-on and candidate baseline', () => {
    expect(NEW_PRODUCT_ADDITIVE_G1_DOMAINS).toHaveLength(3);
    const always = new Set<string>(ALWAYS_ON_G1_DOMAINS);
    const candidate = new Set<string>(CANDIDATE_BASELINE_G1_DOMAINS);
    for (const domain of NEW_PRODUCT_ADDITIVE_G1_DOMAINS) {
      expect(always.has(domain)).toBe(false);
      expect(candidate.has(domain)).toBe(false);
    }
  });

  it('keeps legacy G1 defaults but requires every deterministic G0 predicate', () => {
    const legacyRule = ApplicabilityRuleSchema.safeParse({
      id: 'legacy-rule',
      order: 1,
      predicates: {
        identityKey: null,
        designation: null,
        isCandidate: null,
        isNewProduct: null,
        criticality: null,
      },
      requiredDomains: ['SAMPLING'],
      permittedEvidenceTypes: ['MEASURED'],
      defaultAction: 'REQUIRE',
    });
    expect(legacyRule.success).toBe(false);

    const legacySnapshot = GateSnapshotSchema.parse({
      gate: 'G1',
      targetMaterialIdentityKey: 'legacy-target',
      evidenceMaterialIdentityKey: 'legacy-target',
      criticality: 'DEVELOPMENT',
      isCandidate: true,
      isNewProduct: false,
      designation: '4330',
      dataClassification: 'SYNTHETIC',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      requestedDisposition: 'NONE',
      requirementsBaselinePresent: true,
      technicalApproverPresent: true,
      evidence: [],
    });
    expect(legacySnapshot).toMatchObject({
      intakeComplete: true,
      analoguesRecorded: true,
      baselineFrozen: true,
      baselineReleased: true,
    });
    const incompleteG0: Record<string, unknown> = {
      ...legacySnapshot,
      gate: 'G0' as const,
    };
    delete incompleteG0['intakeComplete'];
    expect(G0GateSnapshotSchema.safeParse(incompleteG0).success).toBe(false);
  });

  it('rejects an uncited public pin and an assumption with no metadata', () => {
    expect(
      FixturePinSchema.safeParse({
        key: 'material.4340.designation',
        value: 'SAE 4340',
        kind: 'PUBLIC_MATERIAL',
        replaceable: false,
        citedPublicSource: null,
        assumption: null,
      }).success,
    ).toBe(false);

    expect(
      FixturePinSchema.safeParse({
        key: 'assumption.atomization',
        value: 'gas-atomized',
        kind: 'FIXTURE_ASSUMPTION',
        replaceable: true,
        citedPublicSource: null,
        assumption: null,
      }).success,
    ).toBe(false);
  });

  it('rejects a gate snapshot that claims real-world authority', () => {
    const parsed = GateSnapshotSchema.safeParse({
      gate: 'G1',
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      criticality: 'DEVELOPMENT',
      isCandidate: true,
      isNewProduct: true,
      designation: '4330',
      intendedEvidenceUse: 'DEVELOPMENT',
      supplierManufacturingChange: {
        supplierChanged: false,
        manufacturingRouteChanged: false,
      },
      invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
      dataClassification: 'SYNTHETIC',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      requestedDisposition: 'NONE',
      requirementsBaselinePresent: true,
      technicalApproverPresent: true,
      evidence: [
        {
          domain: 'CHEMISTRY',
          evidenceType: EvidenceTypeSchema.enum.MEASURED,
          validity: 'VERIFIED',
          dataClassification: 'SYNTHETIC',
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
          methodId: 'm',
          instrumentId: 'i',
          laboratoryId: 'l',
          pinKind: 'SYNTHETIC_IDENTITY',
          rawAssetSha256: SYNTHETIC_MEASURED_HASH,
          reviewerPersonId: '0190f000-0000-7000-8000-000000000023',
          realWorldAuthority: true,
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('names the complete fail-closed process-assurance artifact surface', () => {
    expect(ArtifactKindSchema.options).toEqual([
      'RECIPE',
      'RUN_SHEET',
      'DOE_AUTHORIZATION',
      'READINESS_GO',
      'APPROVED_PROCESS_REGION',
      'QUALIFICATION_CLAIM',
      'PRODUCTION_RELEASE',
      'TRANSFER_EXPORT',
      'PROCESS_DECISION_PACKET',
    ]);
  });
});

describe('CS1: application feasibility schemas fail closed', () => {
  it('rejects inferred claims and limits', () => {
    expect(
      FeasibilityClaimSchema.safeParse({
        statement: 'supported',
        basis: 'guess',
        inferred: true,
      }).success,
    ).toBe(false);
    expect(
      CreateFeasibilityDispositionRequestSchema.safeParse({
        expectedRevision: 1,
        outcome: 'FEASIBLE',
        claims: [{ statement: 'supported', basis: 'guess', inferred: true }],
        limits: [],
        gateEvaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }).success,
    ).toBe(false);
  });

  it('keeps production release and AI role non-authorizing', () => {
    expect(ProductionReleaseStateSchema.options).toEqual(['NOT_AUTHORIZED']);
    expect(PROCESS_ASSURANCE_AI_ROLE).toBe('NONE');
    expect(PILOT_NOT_PRODUCTION_RELEASE_LABEL).toBe('PILOT / NOT PRODUCTION RELEASE');
  });

  it('requires feasibility limit values, units, and explicit sources as one governed claim', () => {
    expect(
      FeasibilityLimitSchema.safeParse({
        name: 'No numeric limit supplied',
        value: null,
        unit: null,
        source: null,
        inferred: false,
      }).success,
    ).toBe(true);
    expect(
      FeasibilityLimitSchema.safeParse({
        name: 'Source-backed limit',
        value: '10',
        unit: 'unit',
        source: 'SYNTHETIC-SOURCE-R1',
        inferred: false,
      }).success,
    ).toBe(true);

    for (const limit of [
      { value: '10', unit: null, source: 'SYNTHETIC-SOURCE-R1' },
      { value: null, unit: 'unit', source: null },
      { value: '10', unit: 'unit', source: null },
    ]) {
      expect(
        FeasibilityLimitSchema.safeParse({
          name: 'Rejected incomplete limit',
          ...limit,
          inferred: false,
        }).success,
      ).toBe(false);
    }
  });

  it('treats every unknown provisional intake field as incomplete', () => {
    const complete = {
      displayKey: 'SYN-APP-INTAKE-1',
      function: 'Repair development coupon',
      criticality: 'DEVELOPMENT' as const,
      substrate: 'Synthetic substrate',
      substrateCondition: 'Synthetic condition',
      geometryAccess: 'Open coupon',
      environment: 'Laboratory development',
      requiredProperties: 'Development observations only',
      finishingInspection: 'Synthetic inspection plan',
      assumptions: [],
      analogues: [],
      requirementsBaselineRevisionId: '0190f000-0000-7000-8000-000000000001',
    };

    expect(isIntakeComplete(complete)).toBe(true);

    const unknowns = [
      ['function', 'TBD'],
      ['substrate', 'NULL'],
      ['substrateCondition', 'UNKNOWN'],
      ['geometryAccess', 'UNCLASSIFIED'],
      ['environment', '   '],
      ['requiredProperties', 'TBD'],
      ['finishingInspection', 'NULL'],
    ] as const;
    for (const [field, value] of unknowns) {
      expect(isIntakeComplete({ ...complete, [field]: value })).toBe(false);
    }
    expect(isIntakeComplete({ ...complete, requirementsBaselineRevisionId: '' })).toBe(false);
    expect(isIntakeComplete({ ...complete, assumptions: null } as never)).toBe(false);
  });

  it('routes every deterministic G0 gap to an accountable seat and work type', () => {
    for (const code of [
      'ANALOGUES_MISSING',
      'MISSING_APPROVER',
      'FIXTURE_ASSUMPTION_NOT_EVIDENCE',
    ]) {
      expect(ownerSeatForGapCode(code)).toBe('TECHNICAL');
    }
    expect(ownerSeatForGapCode('ISSUE_UNVERIFIED')).toBe('MATERIALS');
    for (const code of [
      'SAMPLING_METHOD_INVALID',
      'METHOD_RECORD_MISMATCH',
      'BOK_FACT_INCOMPLETE',
    ]) {
      expect(ownerSeatForGapCode(code)).toBe('MATERIALS');
    }
    for (const code of [
      'EXPOSURE_EVIDENCE_STALE',
      'CUSTODY_HISTORY_MISSING',
      'CONTAINER_STATUS_INELIGIBLE',
    ]) {
      expect(ownerSeatForGapCode(code)).toBe('QUALITY');
    }
    for (const code of ['AUTHORITY_PACK_MISSING', 'AUTHORITY_SEAT_MISSING']) {
      expect(ownerSeatForGapCode(code)).toBe('TECHNICAL');
    }
    expect(ownerSeatForGapCode('INTAKE_INCOMPLETE')).toBe('APPLICATION');

    expect(workItemTypeForGapCode('ISSUE_UNVERIFIED')).toBe('INVESTIGATION');
    expect(workItemTypeForGapCode('INTAKE_INCOMPLETE')).toBe('TEST_ACTIVITY');
    expect(workItemTypeForGapCode('MISSING_BASELINE')).toBe('TEST_ACTIVITY');
    expect(workItemTypeForGapCode('ANALOGUES_MISSING')).toBe('ACTION');
  });

  it('routes every CS3 G2 and transfer gap to its named owner seat', () => {
    for (const code of [
      'G2_SCOPE_MISSING',
      'G2_BOUNDS_MISSING',
      'G2_RESPONSES_MISSING',
      'G2_ALLOWED_USE_MISSING',
      'G2_EMPIRICAL_ANCHOR_MISSING',
      'G2_LITERATURE_NOT_RUN_AUTHORITY',
      'G2_DOE_NOT_RUN_AUTHORITY',
      'G2_SINGLE_COUPON_NOT_REGION',
    ]) {
      expect(ownerSeatForGapCode(code)).toBe('PROCESS');
    }
    expect(ownerSeatForGapCode('G2_SAFETY_MISSING')).toBe('SAFETY');
    expect(ownerSeatForGapCode('G2_G1_MISSING')).toBe('MATERIALS');
    expect(ownerSeatForGapCode('G2_G1_STALE')).toBe('QUALITY');
    expect(ownerSeatForGapCode('G2_STALE')).toBe('QUALITY');
    for (const code of [
      'G2_PARAMETER_COPY_REFUSED',
      'TRANSFER_SAME_IDENTITY',
      'TRANSFER_IDENTITY_GAP',
    ]) {
      expect(ownerSeatForGapCode(code)).toBe('TECHNICAL');
    }
  });
});
