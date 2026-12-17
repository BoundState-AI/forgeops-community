// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  CreateProcessEnvelopeRequestSchema,
  CreateTestResultRequestSchema,
  G2GateSnapshotSchema,
  ProcessEnvelopeStateSchema,
  ProcessParameterSchema,
  TestResultSchema,
  TransferConclusionSchema,
  TransferEvidenceItemSchema,
  generatedNarrativeContainsBannedPhrase,
  isGroundedProcessValue,
} from './process-assurance-process';

describe('CS3: envelope states are exactly the five named values', () => {
  it('accepts only OBSERVED_POINT through INVALIDATED', () => {
    expect(ProcessEnvelopeStateSchema.options).toEqual([
      'OBSERVED_POINT',
      'DEVELOPMENT_REGION',
      'QUALIFICATION_CANDIDATE',
      'APPROVED_PROCESS_REGION',
      'INVALIDATED',
    ]);
  });
});

describe('CS3: transfer conclusions are the four permitted values', () => {
  it('does not include an equivalence conclusion', () => {
    expect(TransferConclusionSchema.options).toEqual([
      'TRANSFER_SCREENABLE',
      'DEVELOPMENT_REQUIRED',
      'NON_COMPARABLE',
      'UNSUPPORTED',
    ]);
  });
});

describe('CS3: process parameters never infer numeric limits', () => {
  it('accepts NULL/TBD values and rejects inferred or unsourced numbers', () => {
    expect(
      ProcessParameterSchema.safeParse({
        name: 'gas_pressure',
        value: null,
        unit: null,
        source: 'TBD',
        inferred: false,
      }).success,
    ).toBe(true);
    expect(
      ProcessParameterSchema.safeParse({
        name: 'gas_pressure',
        value: '40',
        unit: 'bar',
        source: null,
        inferred: false,
      }).success,
    ).toBe(false);
    expect(
      ProcessParameterSchema.safeParse({
        name: 'gas_pressure',
        value: '40',
        unit: null,
        source: 'TBD',
        inferred: false,
      }).success,
    ).toBe(false);
  });

  it('does not treat placeholder strings as grounded settings', () => {
    expect(isGroundedProcessValue('42')).toBe(true);
    expect(isGroundedProcessValue('TBD')).toBe(false);
    expect(isGroundedProcessValue(' issue_unverified ')).toBe(false);
    expect(isGroundedProcessValue(null)).toBe(false);
  });
});

describe('CS3: envelope bindings are sets', () => {
  it('rejects duplicate coupon and test-result identifiers', () => {
    const couponId = '0190f000-0000-7000-8000-000000000f30';
    const resultId = '0190f000-0000-7000-8000-000000000f31';
    expect(
      CreateProcessEnvelopeRequestSchema.safeParse({
        projectId: '0190f000-0000-7000-8000-000000000101',
        pilotId: '0190f000-0000-7000-8000-000000000102',
        displayKey: 'SYN-ENV-DUPLICATE',
        materialIdentityId: '0190f000-0000-7000-8000-000000000103',
        equipmentConfigurationId: '0190f000-0000-7000-8000-000000000104',
        processConfigurationId: '0190f000-0000-7000-8000-000000000105',
        runId: '0190f000-0000-7000-8000-000000000106',
        couponIds: [couponId, couponId],
        testResultIds: [resultId, resultId],
        claimedState: 'OBSERVED_POINT',
        scope: 'Synthetic duplicate-binding test.',
        empiricalBounds: [],
        responses: [],
        identifiedGaps: [],
        allowedUse: 'Development only.',
      }).success,
    ).toBe(false);
  });
});

describe('CS3: test measurements preserve value/unit/source pairing', () => {
  it('accepts explicit TBD and rejects partial or unsourced measured values', () => {
    const base = {
      couponId: '0190f000-0000-7000-8000-000000000f30',
      displayKey: 'SYN-TEST',
      methodKey: 'SYN-METHOD',
      evidenceType: 'MEASURED' as const,
      pinKind: 'SYNTHETIC_IDENTITY' as const,
      response: 'Synthetic response.',
    };
    expect(
      CreateTestResultRequestSchema.safeParse({
        ...base,
        measuredValue: null,
        unit: null,
        source: 'TBD',
      }).success,
    ).toBe(true);
    expect(
      CreateTestResultRequestSchema.safeParse({
        ...base,
        measuredValue: '12',
        unit: null,
        source: 'synthetic record',
      }).success,
    ).toBe(false);
    expect(
      CreateTestResultRequestSchema.safeParse({
        ...base,
        measuredValue: '12',
        unit: 'MPa',
        source: null,
      }).success,
    ).toBe(false);
  });
});

describe('CS3: G2 snapshot is a frozen contract', () => {
  it('requires the G2 gate literal and production-release cannot be requested through inference', () => {
    const parsed = G2GateSnapshotSchema.safeParse({
      gate: 'G1',
      targetMaterialIdentityKey: 'sae-4330-unmodified',
      evidenceMaterialIdentityKey: 'sae-4330-unmodified',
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
      evidence: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe('CS3: transfer evidence source records must be bound as a pair', () => {
  const base = {
    domain: 'CHEMISTRY' as const,
    side: 'REFERENCE' as const,
    evidenceType: 'MEASURED' as const,
    pinKind: 'SYNTHETIC_IDENTITY' as const,
    validity: 'PENDING_REVIEW' as const,
    methodFamily: 'SYN-METHOD',
    title: 'Synthetic chemistry evidence',
    quotedTitle: false,
  };

  it('rejects a source type without a record id and a record id without a type', () => {
    expect(
      TransferEvidenceItemSchema.safeParse({
        ...base,
        sourceRecordType: 'CHARACTERIZATION_RESULT',
        sourceRecordId: null,
      }).success,
    ).toBe(false);
    expect(
      TransferEvidenceItemSchema.safeParse({
        ...base,
        sourceRecordType: null,
        sourceRecordId: '0190f000-0000-7000-8000-000000000f33',
      }).success,
    ).toBe(false);
  });

  it('rejects VERIFIED transfer evidence that is not bound to a live source record', () => {
    expect(
      TransferEvidenceItemSchema.safeParse({
        ...base,
        validity: 'VERIFIED',
        sourceRecordType: null,
        sourceRecordId: null,
      }).success,
    ).toBe(false);
    expect(
      TransferEvidenceItemSchema.safeParse({
        ...base,
        validity: 'VERIFIED',
        sourceRecordType: 'CHARACTERIZATION_RESULT',
        sourceRecordId: '0190f000-0000-7000-8000-000000000f33',
      }).success,
    ).toBe(true);
  });
});

describe('CS3: persisted test results keep approval and measurement pairing', () => {
  const base = {
    id: '0190f000-0000-7000-8000-000000000f40',
    organizationId: '0190f000-0000-7000-8000-000000000001',
    projectId: '0190f000-0000-7000-8000-000000000101',
    pilotId: '0190f000-0000-7000-8000-000000000102',
    couponId: '0190f000-0000-7000-8000-000000000f30',
    materialIdentityId: '0190f000-0000-7000-8000-000000000103',
    materialIdentityKey: 'sae-4330-unmodified',
    displayKey: 'SYN-TEST',
    methodKey: 'SYN-METHOD',
    evidenceType: 'MEASURED' as const,
    pinKind: 'SYNTHETIC_IDENTITY' as const,
    response: 'Synthetic response.',
    inferred: false as const,
    contentSha256: 'a'.repeat(64),
    createdByPersonId: '0190f000-0000-7000-8000-000000000021',
    createdAt: '2026-08-18T00:00:00.000Z',
  };

  it('rejects a measured value without its unit or source', () => {
    expect(
      TestResultSchema.safeParse({
        ...base,
        validity: 'PENDING_REVIEW',
        approvalEventId: null,
        measuredValue: '12',
        unit: null,
        source: 'synthetic record',
      }).success,
    ).toBe(false);
    expect(
      TestResultSchema.safeParse({
        ...base,
        validity: 'PENDING_REVIEW',
        approvalEventId: null,
        measuredValue: '12',
        unit: 'MPa',
        source: null,
      }).success,
    ).toBe(false);
  });

  it('rejects VERIFIED test evidence without its human approval event', () => {
    expect(
      TestResultSchema.safeParse({
        ...base,
        validity: 'VERIFIED',
        approvalEventId: null,
        measuredValue: null,
        unit: null,
        source: 'TBD',
      }).success,
    ).toBe(false);
    expect(
      TestResultSchema.safeParse({
        ...base,
        validity: 'VERIFIED',
        approvalEventId: '0190f000-0000-7000-8000-0000000007f0',
        measuredValue: '12',
        unit: 'MPa',
        source: 'synthetic record',
      }).success,
    ).toBe(true);
  });
});

describe('CS3: banned phrases are absent from generated narrative but quoted titles are allowed', () => {
  it('rejects a generated equivalence claim and allows a quoted historical title', () => {
    expect(
      generatedNarrativeContainsBannedPhrase(
        'The 4330 candidate is equivalent to 4340 and is a qualified process.',
      ),
    ).toBe('equivalent to 4340');
    expect(
      generatedNarrativeContainsBannedPhrase(
        'Quoted title kept: "4340 equivalent hardness coupon". Development remains required.',
        ['4340 equivalent hardness coupon'],
      ),
    ).toBeNull();
  });
});
