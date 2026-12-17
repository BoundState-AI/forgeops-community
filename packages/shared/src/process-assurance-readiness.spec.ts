// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  CreateReadinessPolicyRequestSchema,
  G3GateSnapshotSchema,
  IssueReadinessGoRequestSchema,
  ReadinessBindingSchema,
  ReadinessItemInputSchema,
  ReadinessReviewSchema,
} from './process-assurance-readiness';

const UUID = '0190f000-0000-7000-8000-000000001200';
const OTHER_UUID = '0190f000-0000-7000-8000-000000001201';
const HASH = 'a'.repeat(64);

function binding() {
  return {
    materialIdentityId: UUID,
    materialIdentityKey: 'material.synthetic.4330',
    containerId: UUID,
    passportId: UUID,
    g1EvaluationId: UUID,
    g1SnapshotSha256: HASH,
    equipmentConfigurationId: UUID,
    equipmentConfigurationRevision: 1,
    equipmentConfigurationSha256: HASH,
    processConfigurationId: UUID,
    processConfigurationRevision: 1,
    processConfigurationSha256: HASH,
    processEnvelopeId: UUID,
    processEnvelopeRevision: 1,
    processEnvelopeSha256: HASH,
    g2EvaluationId: UUID,
    g2SnapshotSha256: HASH,
    procedureRevisionId: null,
    procedureSha256: null,
    preparationRecordId: null,
    preparationSha256: null,
    personnelRosterRevisionId: null,
    personnelRosterSha256: null,
    conditionsRecordId: null,
    conditionsSha256: null,
  };
}

describe('CS4 readiness contracts', () => {
  it('allows provisional nullable bindings without inventing authority', () => {
    expect(ReadinessBindingSchema.parse(binding())).toEqual(binding());
  });

  it('requires an explicit rationale for constrained items', () => {
    expect(
      ReadinessItemInputSchema.safeParse({
        definitionId: UUID,
        disposition: 'SATISFIED_WITH_CONSTRAINT',
        evidence: [],
        constraintRationale: null,
        ownerPersonId: OTHER_UUID,
      }).success,
    ).toBe(false);
  });

  it('does not accept constraint rationale on an unconstrained disposition', () => {
    expect(
      ReadinessItemInputSchema.safeParse({
        definitionId: UUID,
        disposition: 'SATISFIED',
        evidence: [],
        constraintRationale: 'not applicable',
        ownerPersonId: null,
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate policy quorum seats', () => {
    expect(
      CreateReadinessPolicyRequestSchema.safeParse({
        projectId: UUID,
        pilotId: UUID,
        displayKey: 'READINESS-POLICY-1',
        sourceCitation: 'Kirk pre-spray review categories, public guidance.',
        sourceIssue: null,
        sourceIssueVerified: false,
        requiredSeats: ['QUALITY', 'QUALITY'],
        itemDefinitions: [],
      }).success,
    ).toBe(false);
  });

  it('requires every Kirk readiness category in a policy', () => {
    expect(
      CreateReadinessPolicyRequestSchema.safeParse({
        projectId: UUID,
        pilotId: UUID,
        displayKey: 'READINESS-POLICY-1',
        sourceCitation: 'Kirk pre-spray review categories, public guidance.',
        sourceIssue: 'SYNTHETIC-ISSUE',
        sourceIssueVerified: true,
        requiredSeats: ['QUALITY'],
        itemDefinitions: [
          {
            category: 'MATERIAL',
            itemKey: 'material',
            title: 'Material',
            description: 'Material is current.',
            requirement: 'REQUIRED',
            ownerSeat: 'MATERIALS',
            allowedEvidenceTypes: ['MEASURED'],
            constraintAllowed: false,
            ordinal: 0,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('requires G3 snapshots to carry policy authority and exact-binding predicates', () => {
    expect(G3GateSnapshotSchema.safeParse({ gate: 'G3' }).success).toBe(false);
  });

  it('binds readiness review production state to NOT_AUTHORIZED', () => {
    const parsed = ReadinessReviewSchema.safeParse({
      id: UUID,
      organizationId: UUID,
      projectId: UUID,
      pilotId: UUID,
      policyId: UUID,
      policyRevision: 1,
      displayKey: 'READINESS-1',
      revision: 1,
      binding: binding(),
      result: 'NO_GO',
      validity: 'VALID',
      invalidationReason: null,
      invalidatedAt: null,
      snapshotSha256: HASH,
      gateEvaluationId: null,
      productionReleaseState: 'AUTHORIZED',
      createdByPersonId: UUID,
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
    });
    expect(parsed.success).toBe(false);
  });

  it('requires exact optimistic revision and evaluation bindings for issuance', () => {
    expect(
      IssueReadinessGoRequestSchema.safeParse({ expectedRevision: 0, evaluationId: UUID }).success,
    ).toBe(false);
    expect(
      IssueReadinessGoRequestSchema.parse({ expectedRevision: 1, evaluationId: UUID }),
    ).toEqual({ expectedRevision: 1, evaluationId: UUID });
  });
});
