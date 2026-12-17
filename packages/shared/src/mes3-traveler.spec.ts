// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { MES0_SYNTHETIC_VISIBILITY } from './mes0';
import {
  Mes3CreateTravelerRequestSchema,
  Mes3ErpWorkOrderAssociationSchema,
  Mes3ErpWorkOrderObservationSchema,
  Mes3InstantiateTravelerRequestSchema,
  Mes3ObserveErpRequestSchema,
  Mes3RecordSupersessionDispositionRequestSchema,
  Mes3ReleaseTravelerRevisionRequestSchema,
  Mes3TravelerInstanceSchema,
  Mes3TravelerRevisionBindingSchema,
  computeMes3RevisionContentDigest,
  evaluateMes3BaselineReleaseGate,
  evaluateMes3Cardinality,
  evaluateMes3ErpObservationGate,
  evaluateMes3InstructionPins,
  evaluateMes3OperationSequence,
  evaluateMes3ReleasedImmutability,
  evaluateMes3SupersessionDisposition,
  evaluateMes3Visibility,
  refuseMes3ErpWrite,
  type Mes3TravelerOperationDraft,
} from './mes3-traveler';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const revisionId = '0190f000-0000-7000-8000-000000000004';
const configurationBaselineId = '0190f000-0000-7000-8000-000000000005';
const instructionDocumentId = '0190f000-0000-7000-8000-000000000006';
const instructionRevisionId = '0190f000-0000-7000-8000-000000000007';
const unitId = '0190f000-0000-7000-8000-000000000008';

function refusalCode(result: { ok: true } | { ok: false; code: string }): string {
  if (result.ok) {
    throw new Error('Expected MES3 evaluation to fail closed.');
  }
  return result.code;
}

const operations: [Mes3TravelerOperationDraft, Mes3TravelerOperationDraft] = [
  {
    sequence: 1,
    operationKind: 'KITTING' as const,
    displayId: 'OP-SYN-HN-001',
    instructionDocumentId,
    instructionRevisionId,
    mandatory: true,
    predecessorSequences: [],
    processBaseline: null,
  },
  {
    sequence: 2,
    operationKind: 'WORKHOLDING' as const,
    displayId: 'OP-SYN-HN-002',
    instructionDocumentId,
    instructionRevisionId,
    mandatory: true,
    predecessorSequences: [1],
    processBaseline: null,
  },
];

describe('MES3 traveler contracts', () => {
  it('keeps ForgeOps commit time server-owned on ERP observation commands', () => {
    const request = {
      sourceShape: 'EPICOR_SHAPED',
      expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
      expectedObservedRevision: '1',
    };
    expect(Mes3ObserveErpRequestSchema.safeParse(request).success).toBe(true);
    expect(
      Mes3ObserveErpRequestSchema.safeParse({
        ...request,
        forgeopsCommitTime: '2026-08-27T12:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('accepts contiguous operation sequences and rejects gaps/duplicates', () => {
    expect(evaluateMes3OperationSequence(operations).ok).toBe(true);
    expect(
      evaluateMes3OperationSequence([
        operations[0],
        { ...operations[1], sequence: 3, predecessorSequences: [1] },
      ]).ok,
    ).toBe(false);
    expect(
      evaluateMes3OperationSequence([operations[0], { ...operations[1], sequence: 1 }]).ok,
    ).toBe(false);
  });

  it('computes a stable content digest over ordered operations and baseline pins', () => {
    const left = computeMes3RevisionContentDigest({
      processBaselineId: configurationBaselineId,
      operations,
    });
    const right = computeMes3RevisionContentDigest({
      processBaselineId: configurationBaselineId,
      operations: [...operations].reverse(),
    });
    expect(left.ok && right.ok).toBe(true);
    if (left.ok && right.ok) {
      expect(left.value).toBe(right.value);
    }
  });

  it('keeps production release forbidden and visibility synthetic-only', () => {
    expect(evaluateMes3Visibility(MES0_SYNTHETIC_VISIBILITY).ok).toBe(true);
    expect(
      evaluateMes3Visibility({
        ...MES0_SYNTHETIC_VISIBILITY,
        productionReleaseState: 'AUTHORIZED' as 'NOT_AUTHORIZED',
      }).ok,
    ).toBe(false);
  });

  it('enforces SERIALIZED_UNIT cardinality only', () => {
    expect(
      evaluateMes3Cardinality({
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: unitId,
        serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
      }).ok,
    ).toBe(true);
    expect(
      evaluateMes3Cardinality({
        cardinality: 'LOT_CONTROLLED',
        serializedUnitIdentityId: unitId,
        serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
      }).ok,
    ).toBe(false);
  });

  it('blocks unreleased, superseded, and impacted baselines', () => {
    const base = {
      processBaselineExists: true,
      processBaselineId: configurationBaselineId,
      processBaselineOrganizationId: organizationId,
      processBaselineProjectId: projectId,
      processBaselinePurpose: 'RELEASE',
      expectedOrganizationId: organizationId,
      expectedProjectId: projectId,
      expectedProcessBaselineId: configurationBaselineId,
      supersededWithoutDisposition: false,
      impactEvaluationStatus: 'COMPLETE' as const,
      openBaselineImpactItemCount: 0,
      relationshipPinnedBaselineId: null,
    };
    expect(evaluateMes3BaselineReleaseGate(base).ok).toBe(true);
    expect(
      refusalCode(
        evaluateMes3BaselineReleaseGate({ ...base, processBaselinePurpose: 'AUDIT_SNAPSHOT' }),
      ),
    ).toBe('BASELINE_UNRELEASED');
    expect(
      refusalCode(evaluateMes3BaselineReleaseGate({ ...base, supersededWithoutDisposition: true })),
    ).toBe('BASELINE_SUPERSEDED');
    expect(
      refusalCode(evaluateMes3BaselineReleaseGate({ ...base, openBaselineImpactItemCount: 1 })),
    ).toBe('BASELINE_IMPACT_OPEN');
    expect(
      refusalCode(
        evaluateMes3BaselineReleaseGate({ ...base, impactEvaluationStatus: 'TRUNCATED' }),
      ),
    ).toBe('BASELINE_IMPACT_OPEN');
    expect(
      refusalCode(
        evaluateMes3BaselineReleaseGate({
          ...base,
          relationshipPinnedBaselineId: '0190f000-0000-7000-8000-000000000099',
        }),
      ),
    ).toBe('BASELINE_RELATIONSHIP_MISMATCH');
  });

  it('requires released instruction pins', () => {
    expect(
      evaluateMes3InstructionPins(organizationId, [
        {
          operationSequence: 1,
          instructionRevisionExists: true,
          instructionOrganizationId: organizationId,
          instructionDocumentId,
          instructionRevisionId,
          instructionState: 'RELEASED',
          expectedDocumentId: instructionDocumentId,
          expectedRevisionId: instructionRevisionId,
        },
      ]).ok,
    ).toBe(true);
    expect(
      refusalCode(
        evaluateMes3InstructionPins(organizationId, [
          {
            operationSequence: 1,
            instructionRevisionExists: true,
            instructionOrganizationId: organizationId,
            instructionDocumentId,
            instructionRevisionId,
            instructionState: 'DRAFT',
            expectedDocumentId: instructionDocumentId,
            expectedRevisionId: instructionRevisionId,
          },
        ]),
      ),
    ).toBe('INSTRUCTION_INVALID');
  });

  it('fail-closes ERP association unless OK/CURRENT and matching identifiers', () => {
    expect(
      evaluateMes3ErpObservationGate({
        adapterStatus: 'OK',
        synchronizationStatus: 'CURRENT',
        externalWorkOrderId: 'WO-SYN-HN-0001',
        expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
        observedRevision: '1',
        expectedObservedRevision: '1',
      }).ok,
    ).toBe(true);
    expect(
      refusalCode(
        evaluateMes3ErpObservationGate({
          adapterStatus: 'STALE',
          synchronizationStatus: 'STALE',
          externalWorkOrderId: 'WO-SYN-HN-0001',
          expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
          observedRevision: '1',
        }),
      ),
    ).toBe('ERP_OBSERVATION_BLOCKED');
    expect(refuseMes3ErpWrite('decrementInventory').code).toBe('ERP_WRITE_FORBIDDEN');
  });

  it('keeps invalid ERP observations append-only and association explicit', () => {
    const instanceId = '0190f000-0000-7000-8000-000000000020';
    const observationId = '0190f000-0000-7000-8000-000000000021';
    const associationId = '0190f000-0000-7000-8000-000000000022';
    expect(
      Mes3ErpWorkOrderObservationSchema.safeParse({
        id: observationId,
        organizationId,
        projectId,
        travelerInstanceId: instanceId,
        adapterKind: 'ERP_WORK_ORDER',
        adapterContractVersion: 'forgeops-mes0-erp/1.0.0',
        sourceShape: 'EPICOR_SHAPED',
        sourceSystem: 'SYNTHETIC_ERP_FIXTURE',
        externalWorkOrderId: 'WO-SYN-HN-0001',
        expectedObservedRevision: '1',
        observedRevision: null,
        observedStatus: null,
        observedPartDisplayId: null,
        observedQuantity: null,
        observedQuantityUnit: null,
        observationTime: '2026-08-27T15:00:00.000Z',
        observationTimeSource: 'FORGEOPS_COMMIT',
        forgeopsCommittedAt: '2026-08-27T15:00:00.000Z',
        synchronizationStatus: 'UNRESOLVED',
        adapterStatus: 'UNAVAILABLE',
        snapshotDigestSha256: 'a'.repeat(64),
        correlationId: '0190f000-0000-7000-8000-000000000023',
        idempotencyKey: 'mes3-synthetic-unavailable-observation',
        actorPersonId: '0190f000-0000-7000-8000-000000000024',
        actorSessionId: '0190f000-0000-7000-8000-000000000025',
        transactionBinding: 'synthetic-tx-1',
        visibility: MES0_SYNTHETIC_VISIBILITY,
        createdAt: '2026-08-27T15:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      Mes3ErpWorkOrderAssociationSchema.safeParse({
        id: associationId,
        organizationId,
        projectId,
        travelerInstanceId: instanceId,
        observationId,
        expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
        expectedObservedRevision: '1',
        observationSnapshotDigestSha256: 'a'.repeat(64),
        actorPersonId: '0190f000-0000-7000-8000-000000000024',
        actorSessionId: '0190f000-0000-7000-8000-000000000025',
        associatedAt: '2026-08-27T15:00:00.000Z',
        transactionBinding: 'synthetic-tx-2',
        visibility: MES0_SYNTHETIC_VISIBILITY,
        createdAt: '2026-08-27T15:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('requires pending instances to pin an explicit association before OPEN', () => {
    const base = {
      id: '0190f000-0000-7000-8000-000000000030',
      organizationId,
      projectId,
      definitionId: '0190f000-0000-7000-8000-000000000031',
      currentRevisionBindingId: '0190f000-0000-7000-8000-000000000032',
      displayId: 'TRV-SYN-HN-PUMP-COVER-INST-0001',
      cardinality: 'SERIALIZED_UNIT',
      serializedUnitIdentityId: unitId,
      serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
      state: 'PENDING_ASSOCIATION',
      erpWorkOrderAssociationId: null,
      visibility: MES0_SYNTHETIC_VISIBILITY,
      createdAt: '2026-08-27T15:00:00.000Z',
      updatedAt: '2026-08-27T15:00:00.000Z',
    } as const;
    expect(Mes3TravelerInstanceSchema.safeParse(base).success).toBe(true);
    expect(Mes3TravelerInstanceSchema.safeParse({ ...base, state: 'OPEN' }).success).toBe(false);
    expect(
      Mes3TravelerInstanceSchema.safeParse({
        ...base,
        state: 'OPEN',
        erpWorkOrderAssociationId: '0190f000-0000-7000-8000-000000000033',
      }).success,
    ).toBe(true);
  });

  it('represents revision changes as append-only binding lineage', () => {
    const binding = {
      id: '0190f000-0000-7000-8000-000000000040',
      organizationId,
      projectId,
      travelerInstanceId: '0190f000-0000-7000-8000-000000000041',
      travelerRevisionId: revisionId,
      bindingKind: 'INITIAL',
      supersedesBindingId: null,
      supersessionDispositionId: null,
      revisionContentDigestSha256: 'd'.repeat(64),
      actorPersonId: '0190f000-0000-7000-8000-000000000042',
      actorSessionId: '0190f000-0000-7000-8000-000000000043',
      boundAt: '2026-08-27T15:00:00.000Z',
      transactionBinding: 'synthetic-tx-3',
      visibility: MES0_SYNTHETIC_VISIBILITY,
      createdAt: '2026-08-27T15:00:00.000Z',
    } as const;
    expect(Mes3TravelerRevisionBindingSchema.safeParse(binding).success).toBe(true);
    expect(
      Mes3TravelerRevisionBindingSchema.safeParse({ ...binding, bindingKind: 'MIGRATION' }).success,
    ).toBe(false);
  });

  it('treats released and superseded revisions as immutable and validates dispositions', () => {
    expect(evaluateMes3ReleasedImmutability('DRAFT').ok).toBe(true);
    expect(refusalCode(evaluateMes3ReleasedImmutability('RELEASED'))).toBe('REVISION_IMMUTABLE');
    expect(
      refusalCode(
        evaluateMes3SupersessionDisposition({
          disposition: 'COMPLETE_UNDER_OLD_REVISION',
          targetRevisionId: null,
          fromRevisionState: 'RELEASED',
          fromRevisionDefinitionId: '0190f000-0000-7000-8000-000000000010',
          instanceBoundRevisionId: revisionId,
          fromRevisionId: revisionId,
          targetRevisionExists: false,
          targetRevisionState: null,
          targetRevisionDefinitionId: null,
        }),
      ),
    ).toBe('DISPOSITION_INVALID');
    expect(
      evaluateMes3SupersessionDisposition({
        disposition: 'COMPLETE_UNDER_OLD_REVISION',
        targetRevisionId: null,
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: '0190f000-0000-7000-8000-000000000010',
        instanceBoundRevisionId: revisionId,
        fromRevisionId: revisionId,
        targetRevisionExists: false,
        targetRevisionState: null,
        targetRevisionDefinitionId: null,
      }).ok,
    ).toBe(true);
    expect(
      evaluateMes3SupersessionDisposition({
        disposition: 'MIGRATE_TO_NEW_REVISION',
        targetRevisionId: '0190f000-0000-7000-8000-000000000011',
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: '0190f000-0000-7000-8000-000000000010',
        instanceBoundRevisionId: revisionId,
        fromRevisionId: revisionId,
        targetRevisionExists: true,
        targetRevisionState: 'RELEASED',
        targetRevisionDefinitionId: '0190f000-0000-7000-8000-000000000010',
      }).ok,
    ).toBe(true);
    expect(
      refusalCode(
        evaluateMes3SupersessionDisposition({
          disposition: 'MIGRATE_TO_NEW_REVISION',
          targetRevisionId: '0190f000-0000-7000-8000-000000000011',
          fromRevisionState: 'SUPERSEDED',
          fromRevisionDefinitionId: '0190f000-0000-7000-8000-000000000010',
          instanceBoundRevisionId: revisionId,
          fromRevisionId: revisionId,
          targetRevisionExists: true,
          targetRevisionState: 'DRAFT',
          targetRevisionDefinitionId: '0190f000-0000-7000-8000-000000000099',
        }),
      ),
    ).toBe('DISPOSITION_INVALID');
    expect(
      Mes3RecordSupersessionDispositionRequestSchema.safeParse({
        disposition: 'MIGRATE_TO_NEW_REVISION',
        fromRevisionId: revisionId,
        rationale: 'migrate synthetic in-flight unit',
        inputDigestSha256: 'b'.repeat(64),
      }).success,
    ).toBe(false);
  });

  it('parses create and instantiate request contracts', () => {
    expect(
      Mes3CreateTravelerRequestSchema.safeParse({
        projectId,
        displayId: 'TRV-SYN-HN-PUMP-COVER',
        processFamily: 'synthetic industrial pump-cover',
        processBaselineId: configurationBaselineId,
        operations,
      }).success,
    ).toBe(true);
    expect(
      Mes3InstantiateTravelerRequestSchema.safeParse({
        displayId: 'TRV-SYN-HN-PUMP-COVER-INST-0001',
        serializedUnitIdentityId: unitId,
        serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
      }).success,
    ).toBe(true);
    expect(
      Mes3CreateTravelerRequestSchema.safeParse({
        projectId,
        displayId: 'TRV-SYN-HN-PUMP-COVER',
        processFamily: 'synthetic industrial pump-cover',
        processBaselineId: configurationBaselineId,
        operations,
        visibility: MES0_SYNTHETIC_VISIBILITY,
      }).success,
    ).toBe(false);
    expect(
      Mes3ReleaseTravelerRevisionRequestSchema.safeParse({
        expectedContentDigestSha256: 'c'.repeat(64),
      }).success,
    ).toBe(true);
    expect(
      Mes3ReleaseTravelerRevisionRequestSchema.safeParse({
        expectedContentDigestSha256: 'c'.repeat(64),
        expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
      }).success,
    ).toBe(false);
  });
});
