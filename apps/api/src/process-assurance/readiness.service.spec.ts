// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  READINESS_EVIDENCE_RECORD_KINDS,
  SYNTHETIC_ROLE_PEOPLE,
  canonicalizeJson,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type GateEvaluationResult,
  type ReadinessBinding,
  type ReadinessItem,
  type ReadinessItemDefinition,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EvidenceStore } from '../evidence/evidence.store';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { ReadinessService } from './readiness.service';
import type { ProcessAssuranceStore, StoredPilot } from './process-assurance.store';
import type {
  ReadinessStore,
  StoredReadinessEvaluation,
  StoredReadinessPolicy,
  StoredReadinessReview,
} from './readiness.store';

const ids = {
  policy: '0190f000-0000-7000-8000-000000001400',
  review: '0190f000-0000-7000-8000-000000001401',
  passport: '0190f000-0000-7000-8000-000000001402',
  product: '0190f000-0000-7000-8000-000000001403',
  container: '0190f000-0000-7000-8000-000000001404',
  g1: '0190f000-0000-7000-8000-000000001405',
  equipment: '0190f000-0000-7000-8000-000000001406',
  process: '0190f000-0000-7000-8000-000000001407',
  envelope: '0190f000-0000-7000-8000-000000001408',
  g2: '0190f000-0000-7000-8000-000000001409',
  evaluation: '0190f000-0000-7000-8000-000000001410',
  procedure: '0190f000-0000-7000-8000-000000001411',
  preparation: '0190f000-0000-7000-8000-000000001412',
  personnel: '0190f000-0000-7000-8000-000000001413',
  conditions: '0190f000-0000-7000-8000-000000001414',
  creator: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
};
const HASH = 'c'.repeat(64);
const MEASURED_ITEM_EVIDENCE_REFERENCE = canonicalizeJson({
  evidenceType: 'MEASURED',
  pinKind: 'SYNTHETIC_IDENTITY',
  dataClassification: 'SYNTHETIC',
});
const LITERATURE_ITEM_EVIDENCE_REFERENCE = canonicalizeJson({
  evidenceType: 'LITERATURE',
  pinKind: 'FIXTURE_ASSUMPTION',
  dataClassification: 'SYNTHETIC',
});
const READINESS_CATEGORIES = [
  'MATERIAL',
  'EQUIPMENT',
  'PROCEDURE',
  'PREPARATION',
  'PERSONNEL',
  'EVIDENCE',
  'CONDITIONS',
] as const;

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007c0',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const pilot: StoredPilot = {
  id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  displayKey: 'SYN-PILOT-CS4',
  dataClassification: 'SYNTHETIC',
  retentionMethod: 'synthetic-only',
  currentManifestId: null,
  version: 1,
};

function binding(): ReadinessBinding {
  return {
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    containerId: ids.container,
    passportId: ids.passport,
    g1EvaluationId: ids.g1,
    g1SnapshotSha256: HASH,
    equipmentConfigurationId: ids.equipment,
    equipmentConfigurationRevision: 1,
    equipmentConfigurationSha256: HASH,
    processConfigurationId: ids.process,
    processConfigurationRevision: 1,
    processConfigurationSha256: HASH,
    processEnvelopeId: ids.envelope,
    processEnvelopeRevision: 1,
    processEnvelopeSha256: HASH,
    g2EvaluationId: ids.g2,
    g2SnapshotSha256: HASH,
    procedureRevisionId: ids.procedure,
    procedureSha256: HASH,
    preparationRecordId: ids.preparation,
    preparationSha256: HASH,
    personnelRosterRevisionId: ids.personnel,
    personnelRosterSha256: HASH,
    conditionsRecordId: ids.conditions,
    conditionsSha256: HASH,
  };
}

function definitions(): ReadinessItemDefinition[] {
  const owners: Record<(typeof READINESS_CATEGORIES)[number], AuthoritySeatKey> = {
    MATERIAL: 'MATERIALS',
    EQUIPMENT: 'PROCESS',
    PROCEDURE: 'TECHNICAL',
    PREPARATION: 'PROCESS',
    PERSONNEL: 'QUALITY',
    EVIDENCE: 'QUALITY',
    CONDITIONS: 'SAFETY',
  };
  return READINESS_CATEGORIES.map((category, index) => ({
    id: `0190f000-0000-7000-8000-00000000142${index}`,
    policyId: ids.policy,
    category,
    itemKey: category.toLowerCase(),
    title: `${category} ready`,
    description: `Synthetic ${category.toLowerCase()} readiness evidence.`,
    requirement: 'REQUIRED',
    ownerSeat: owners[category],
    allowedEvidenceTypes: ['MEASURED'],
    constraintAllowed: false,
    ordinal: index,
  }));
}

function items(itemDefinitions: ReadinessItemDefinition[]): ReadinessItem[] {
  return itemDefinitions.map((definition, index) => ({
    id: `0190f000-0000-7000-8000-00000000143${index}`,
    reviewId: ids.review,
    definitionId: definition.id,
    category: definition.category,
    itemKey: definition.itemKey,
    title: definition.title,
    requirement: definition.requirement,
    ownerSeat: definition.ownerSeat,
    disposition: 'SATISFIED',
    evidence: [
      {
        sourceRecordType: 'EvidenceRecord',
        sourceRecordId: definition.id,
        sourceRevision: 1,
        title: definition.title,
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        validity: 'VERIFIED',
        contentSha256: HASH,
        dataClassification: 'SYNTHETIC',
      },
    ],
    constraintRationale: null,
    ownerPersonId: null,
    createdAt: '2026-08-18T00:00:00.000Z',
    updatedAt: '2026-08-18T00:00:00.000Z',
  }));
}

const gatePass = (gate: 'G1' | 'G2'): GateEvaluationResult => ({
  gate,
  status: 'PASS',
  ruleIds: ['synthetic-pass'],
  gaps: [],
  productionReleaseState: 'NOT_AUTHORIZED',
});

describe('ReadinessService', () => {
  let readinessStore: ReadinessStore;
  let processStore: ProcessAssuranceStore;
  let evidenceStore: EvidenceStore;
  let service: ReadinessService;
  let policy: StoredReadinessPolicy;
  let review: StoredReadinessReview;
  let evaluation: StoredReadinessEvaluation | null;

  beforeEach(() => {
    const itemDefinitions = definitions();
    policy = {
      id: ids.policy,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      displayKey: 'SYN-CS4-POLICY',
      revision: 2,
      state: 'FROZEN',
      sourceCitation: 'Synthetic Kirk category fixture.',
      sourceIssue: 'SYNTHETIC-ISSUE-1',
      sourceIssueVerified: true,
      requiredSeats: ['QUALITY', 'PROCESS'],
      snapshotSha256: HASH,
      validity: 'VALID',
      invalidationReason: null,
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
      itemDefinitions,
    };
    review = {
      id: ids.review,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      policyId: policy.id,
      policyRevision: policy.revision,
      displayKey: 'SYN-CS4-REVIEW',
      revision: 1,
      binding: binding(),
      result: 'NO_GO',
      validity: 'VALID',
      invalidationReason: null,
      invalidatedAt: null,
      snapshotSha256: HASH,
      gateEvaluationId: null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdByPersonId: ids.creator,
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
      items: items(itemDefinitions),
    };
    evaluation = null;

    readinessStore = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      findPolicy: vi.fn().mockImplementation(async () => policy),
      findReview: vi.fn().mockImplementation(async () => review),
      findEvaluation: vi.fn().mockImplementation(async () => evaluation),
      listGaps: vi.fn().mockResolvedValue([]),
      listGapWorkItems: vi.fn().mockResolvedValue([]),
      findArtifact: vi.fn().mockResolvedValue(null),
      persistEvaluation: vi.fn().mockImplementation(async (input) => {
        evaluation = {
          id: ids.evaluation,
          organizationId: input.organizationId,
          pilotId: input.pilotId,
          readinessReviewId: input.reviewId,
          evaluatorPersonId: input.evaluatorPersonId,
          snapshot: input.snapshot,
          snapshotSha256: input.snapshotSha256,
          result: input.result,
          validity: 'VALID',
          createdAt: '2026-08-18T00:00:00.000Z',
        };
        review = {
          ...review,
          revision: 2,
          gateEvaluationId: evaluation.id,
          result: input.readinessResult,
          snapshotSha256: input.snapshotSha256,
        };
        return { review, evaluation, gaps: [], workItems: [] };
      }),
    } as unknown as ReadinessStore;

    processStore = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      findPilot: vi.fn().mockResolvedValue(pilot),
      findPassport: vi.fn().mockResolvedValue({
        id: ids.passport,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: pilot.id,
        productId: ids.product,
        lotId: '0190f000-0000-7000-8000-000000001415',
        containerId: ids.container,
        sampleId: null,
        evaluationId: ids.g1,
      }),
      findProduct: vi.fn().mockResolvedValue({
        id: ids.product,
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      }),
      findEvaluation: vi.fn().mockImplementation(async (_organizationId, _pilotId, id) => ({
        id,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: pilot.id,
        envelopeId: id === ids.g2 ? ids.envelope : null,
        snapshotSha256: HASH,
        result: id === ids.g1 ? gatePass('G1') : gatePass('G2'),
        validity: 'VALID',
      })),
      findEquipmentConfiguration: vi.fn().mockResolvedValue({
        id: ids.equipment,
        revision: 1,
        contentSha256: HASH,
        validity: 'VALID',
      }),
      findProcessConfiguration: vi.fn().mockResolvedValue({
        id: ids.process,
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        equipmentConfigurationId: ids.equipment,
        revision: 1,
        contentSha256: HASH,
        validity: 'VALID',
      }),
      findProcessEnvelope: vi.fn().mockResolvedValue({
        id: ids.envelope,
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        equipmentConfigurationId: ids.equipment,
        processConfigurationId: ids.process,
        runId: '0190f000-0000-7000-8000-000000001416',
        revision: 1,
        snapshotSha256: HASH,
        validity: 'VALID',
      }),
      listApprovals: vi
        .fn()
        .mockImplementation(async (_organizationId, _type, _id, targetRevision) =>
          targetRevision === 1
            ? [
                {
                  id: '0190f000-0000-7000-8000-000000001417',
                  actorPersonId: principal.personId,
                  actorSessionId: principal.sessionId,
                  seat: 'QUALITY',
                  roleContext: 'CS4_G3_QUORUM',
                  decision: 'APPROVE',
                  targetRevision: 1,
                },
                {
                  id: '0190f000-0000-7000-8000-000000001418',
                  actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
                  actorSessionId: '0190f000-0000-7000-8000-0000000007c2',
                  seat: 'PROCESS',
                  roleContext: 'CS4_G3_QUORUM',
                  decision: 'APPROVE',
                  targetRevision: 1,
                },
              ]
            : [],
        ),
      recordApproval: vi.fn().mockResolvedValue({
        id: '0190f000-0000-7000-8000-000000001419',
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        seat: 'QUALITY',
        roleContext: 'CS4_G3_QUORUM',
        decision: 'APPROVE',
        targetRevision: 1,
      }),
      findSeat: vi.fn().mockImplementation(async (_organizationId, _pilotId, seat) => ({
        holderPersonId:
          seat === 'QUALITY'
            ? principal.personId
            : SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        deputyPersonId: ids.creator,
      })),
    } as unknown as ProcessAssuranceStore;

    evidenceStore = {
      getRecord: vi.fn().mockImplementation(async (_organizationId, recordId) => {
        const kind =
          recordId === ids.procedure
            ? READINESS_EVIDENCE_RECORD_KINDS.PROCEDURE
            : recordId === ids.preparation
              ? READINESS_EVIDENCE_RECORD_KINDS.PREPARATION
              : recordId === ids.personnel
                ? READINESS_EVIDENCE_RECORD_KINDS.PERSONNEL
                : recordId === ids.conditions
                  ? READINESS_EVIDENCE_RECORD_KINDS.CONDITIONS
                  : READINESS_EVIDENCE_RECORD_KINDS.ITEM;
        return {
          id: recordId,
          kind,
          contentHash: HASH,
          dataReference:
            kind === READINESS_EVIDENCE_RECORD_KINDS.ITEM
              ? MEASURED_ITEM_EVIDENCE_REFERENCE
              : `synthetic://cs4/${recordId}`,
        };
      }),
      findLatestVerification: vi.fn().mockResolvedValue({ outcome: 'VERIFIED' }),
    } as unknown as EvidenceStore;

    service = new ReadinessService(
      readinessStore,
      processStore,
      evidenceStore,
      new PolicyService(DEFAULT_POLICY_ENGINE),
      {
        assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
      } as unknown as ProgramsService,
    );
  });

  it('derives a passing G3 only from matching live records and independent quorum', async () => {
    const detail = await service.evaluate(
      principal,
      review.id,
      { expectedRevision: 1, persistGaps: true },
      'cs4-service-pass',
    );

    expect(detail.result).toBe('GO');
    expect(detail.evaluation?.status).toBe('PASS');
    expect(readinessStore.persistEvaluation).toHaveBeenCalledWith(
      expect.objectContaining({
        readinessResult: 'GO',
        snapshot: expect.objectContaining({
          materialBindingMatches: true,
          equipmentBindingMatches: true,
          processBindingMatches: true,
          evidenceBindingMatches: true,
          productionReleaseRequested: false,
        }),
      }),
    );
  });

  it('fails closed when a provisional section 18.1 conditions binding is missing', async () => {
    review = {
      ...review,
      binding: { ...review.binding, conditionsRecordId: null, conditionsSha256: null },
    };

    const detail = await service.evaluate(
      principal,
      review.id,
      { expectedRevision: 1, persistGaps: true },
      'cs4-service-no-go',
    );

    expect(detail.result).toBe('NO_GO');
    expect(detail.evaluation?.status).toBe('FAIL');
    expect(evaluation?.result.gaps).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'G3_CONDITIONS_DRIFT' })]),
    );
  });

  it('rejects a concurrent conflicting approval instead of accepting the first row silently', async () => {
    vi.mocked(processStore.recordApproval).mockResolvedValue({
      id: '0190f000-0000-7000-8000-000000001419',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      seat: 'QUALITY',
      roleContext: 'CS4_G3_QUORUM',
      decision: 'REJECT',
      targetRevision: 1,
    });

    await expect(
      service.review(
        principal,
        review.id,
        { expectedRevision: 1, seat: 'QUALITY', decision: 'APPROVE' },
        'cs4-conflicting-approval',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('refuses creator self-review before recording an approval', async () => {
    review = { ...review, createdByPersonId: principal.personId };

    await expect(
      service.review(
        principal,
        review.id,
        { expectedRevision: 1, seat: 'QUALITY', decision: 'APPROVE' },
        'cs4-self-review',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
  });

  it('rejects caller relabeling of persisted EvidenceRecord classification', async () => {
    vi.mocked(evidenceStore.getRecord).mockImplementation(async (_organizationId, recordId) => {
      const kind =
        recordId === ids.procedure
          ? READINESS_EVIDENCE_RECORD_KINDS.PROCEDURE
          : recordId === ids.preparation
            ? READINESS_EVIDENCE_RECORD_KINDS.PREPARATION
            : recordId === ids.personnel
              ? READINESS_EVIDENCE_RECORD_KINDS.PERSONNEL
              : recordId === ids.conditions
                ? READINESS_EVIDENCE_RECORD_KINDS.CONDITIONS
                : READINESS_EVIDENCE_RECORD_KINDS.ITEM;
      return {
        id: recordId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        kind,
        contentHash: HASH,
        originatingSystem: 'FORGEOPS_CS4_SYNTHETIC_FIXTURE',
        dataReference:
          kind === READINESS_EVIDENCE_RECORD_KINDS.ITEM
            ? LITERATURE_ITEM_EVIDENCE_REFERENCE
            : `synthetic://cs4/${recordId}`,
        validityConditions: 'Synthetic development fixture only.',
        capturedAt: '2026-08-18T00:00:00.000Z',
        capturedByPersonId: principal.personId,
        linkedRequirementId: null,
        linkedWorkItemId: null,
      };
    });

    const detail = await service.evaluate(
      principal,
      review.id,
      { expectedRevision: 1, persistGaps: true },
      'cs4-evidence-relabel',
    );

    expect(detail.result).toBe('NO_GO');
    expect(detail.evaluation?.status).toBe('FAIL');
    expect(evaluation?.result.gaps).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'G3_EVIDENCE_DRIFT' })]),
    );
    expect(readinessStore.persistEvaluation).toHaveBeenCalledWith(
      expect.objectContaining({
        readinessResult: 'NO_GO',
        snapshot: expect.objectContaining({ evidenceBindingMatches: false }),
      }),
    );
  });

  it('fails G3 with an owned gap when G2 is bound to a different envelope', async () => {
    vi.mocked(processStore.findEvaluation).mockImplementation(
      async (_organizationId, _pilotId, id) => ({
        id,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: pilot.id,
        caseId: null,
        caseRevision: null,
        envelopeId: id === ids.g2 ? '0190f000-0000-7000-8000-00000000dead' : null,
        matrixId: null,
        matrixVersion: null,
        manifestId: null,
        evaluatorPersonId: principal.personId,
        snapshot: {} as never,
        snapshotSha256: HASH,
        result: id === ids.g1 ? gatePass('G1') : gatePass('G2'),
        validity: 'VALID',
      }),
    );

    const detail = await service.evaluate(
      principal,
      review.id,
      { expectedRevision: 1, persistGaps: true },
      'cs4-g2-envelope-mismatch',
    );

    expect(detail.result).toBe('NO_GO');
    expect(detail.evaluation?.status).toBe('FAIL');
    expect(evaluation?.result.gaps).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'G3_CONFIGURATION_DRIFT' })]),
    );
    expect(readinessStore.persistEvaluation).toHaveBeenCalledWith(
      expect.objectContaining({
        readinessResult: 'NO_GO',
        snapshot: expect.objectContaining({
          configurationDriftDetected: true,
          g2Status: 'PASS',
        }),
      }),
    );
  });

  it('preserves the immutable historical approval revision after drift invalidation', async () => {
    await service.evaluate(
      principal,
      review.id,
      { expectedRevision: 1, persistGaps: true },
      'cs4-approval-revision-pass',
    );
    review = {
      ...review,
      revision: 3,
      result: 'INVALIDATED',
      validity: 'INVALIDATED',
      invalidationReason: 'Synthetic CS4 configuration drift.',
      invalidatedAt: '2026-08-18T00:00:01.000Z',
    };

    const detail = await service.readReview(principal, review.id);

    expect(processStore.listApprovals).toHaveBeenLastCalledWith(
      SYNTHETIC_ORGANIZATION_ID,
      'ReadinessReview',
      review.id,
      1,
    );
    expect(detail.approvals).toEqual([
      { personId: principal.personId, seat: 'QUALITY', decision: 'APPROVE' },
      {
        personId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        seat: 'PROCESS',
        decision: 'APPROVE',
      },
    ]);
  });
});
