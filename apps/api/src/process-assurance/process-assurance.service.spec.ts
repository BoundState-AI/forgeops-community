// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_MEASURED_HASH,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  createAppendixARules,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type GateEvaluationResult,
  type GateSnapshot,
} from '@forgeops/shared';
import { evaluateGate } from '@forgeops/policy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { DirectoryService } from '../directory/directory.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { ProcessAssuranceService } from './process-assurance.service';
import type {
  ProcessAssuranceStore,
  StoredApplicationCase,
  StoredBaselineRevision,
  StoredEvaluation,
  StoredMatrix,
  StoredPilot,
} from './process-assurance.store';

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000c1',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const pilot: StoredPilot = {
  id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: '0190f000-0000-7000-8000-000000000090',
  displayKey: 'SYN-PILOT-CS-4340-4330-01',
  dataClassification: 'SYNTHETIC',
  retentionMethod: 'synthetic-pilot-retention',
  currentManifestId: '0190f000-0000-7000-8000-0000000000a1',
  version: 1,
};

const released: StoredMatrix = {
  id: '0190f000-0000-7000-8000-0000000000a2',
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  version: 1,
  reviewRevision: 7,
  state: 'RELEASED',
  ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
  rules: createAppendixARules(),
};

const baseline: StoredBaselineRevision = {
  id: '0190f000-0000-7000-8000-0000000000aa',
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  documentId: '0190f000-0000-7000-8000-0000000000ab',
  state: 'RELEASED',
  releasedAt: new Date('2026-08-18T00:00:00.000Z'),
};

function applicationCase(overrides: Partial<StoredApplicationCase> = {}): StoredApplicationCase {
  return {
    id: '0190f000-0000-7000-8000-0000000000d0',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: pilot.projectId,
    pilotId: pilot.id,
    displayKey: 'SYN-APP-1',
    function: 'coupon repair development',
    criticality: 'DEVELOPMENT',
    substrate: 'synthetic coupon',
    substrateCondition: 'synthetic condition',
    geometryAccess: 'open coupon',
    environment: 'development cell',
    requiredProperties: 'development observations only',
    finishingInspection: 'synthetic inspection plan',
    assumptions: [],
    analogues: [
      {
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        role: 'REFERENCE',
        rationale: 'Reference analogue only.',
      },
    ],
    requirementsBaselineRevisionId: baseline.id,
    state: 'DRAFT',
    revision: 1,
    frozenSnapshot: null,
    frozenSnapshotSha256: null,
    frozenAt: null,
    frozenByPersonId: null,
    createdAt: '2026-08-18T00:00:00.000Z',
    updatedAt: '2026-08-18T00:00:00.000Z',
    ...overrides,
  };
}

function frozenCase(completeIdentity = true): StoredApplicationCase {
  const row = applicationCase({ state: 'FROZEN', revision: 2 });
  const frozenSnapshot = {
    displayKey: row.displayKey,
    function: row.function,
    criticality: row.criticality,
    substrate: row.substrate,
    substrateCondition: row.substrateCondition,
    geometryAccess: row.geometryAccess,
    environment: row.environment,
    requiredProperties: row.requiredProperties,
    finishingInspection: row.finishingInspection,
    assumptions: row.assumptions,
    analogues: row.analogues,
    requirementsBaselineRevisionId: row.requirementsBaselineRevisionId,
    caseId: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    pilotId: row.pilotId,
    revision: row.revision,
    dataClassification: 'SYNTHETIC' as const,
    analogueIdentitySnapshots: completeIdentity
      ? [
          {
            materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
            role: 'REFERENCE' as const,
            designation: '4340',
            governingSpecRevision: 'SYNTHETIC-VERIFIED-1',
          },
        ]
      : [],
  };
  return {
    ...row,
    frozenSnapshot,
    frozenSnapshotSha256: hashCanonicalJson(frozenSnapshot),
    frozenAt: '2026-08-18T00:00:00.000Z',
    frozenByPersonId: quality.personId,
  };
}

function storedEvaluation(
  snapshot: GateSnapshot,
  result: Pick<GateEvaluationResult, 'gate' | 'status'> = { gate: 'G1', status: 'PASS' },
) {
  return {
    id: '0190f000-0000-7000-8000-0000000000f0',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    pilotId: pilot.id,
    caseId: null,
    caseRevision: null,
    lotId: '0190f000-0000-7000-8000-0000000000d1',
    containerId: '0190f000-0000-7000-8000-0000000000d2',
    sampleId: '0190f000-0000-7000-8000-0000000000d3',
    validity: 'VALID' as const,
    matrixId: released.id,
    matrixVersion: released.version,
    manifestId: pilot.currentManifestId,
    evaluatorPersonId: quality.personId,
    snapshot,
    snapshotSha256: hashCanonicalJson(snapshot),
    result: {
      gate: result.gate,
      status: result.status,
      ruleIds: [],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED' as const,
    },
  } satisfies StoredEvaluation;
}

function g0Evaluation(
  outcome: GateSnapshot['requestedDisposition'] = 'DEVELOPMENT_REQUIRED',
): StoredEvaluation {
  const snapshot: GateSnapshot = {
    ...measuredSnapshot(),
    gate: 'G0',
    targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    designation: '4340',
    governingSpecRevision: 'SYNTHETIC-VERIFIED-1',
    requestedDisposition: outcome,
    intakeComplete: true,
    analoguesRecorded: true,
    baselineFrozen: true,
    baselineReleased: true,
    evidence: [],
  };
  return {
    ...storedEvaluation(snapshot, { gate: 'G0', status: 'PASS' }),
    caseId: applicationCase().id,
    caseRevision: 2,
    matrixId: null,
    matrixVersion: null,
    result: evaluateGate({ snapshot }),
  };
}

function measuredSnapshot(): GateSnapshot {
  const identity = SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330;
  const domains = [
    'SAMPLING',
    'CHEMISTRY',
    'PSD_RAW',
    'EXPOSURE_CUSTODY',
    'MANUFACTURING_ROUTE',
    'MORPHOLOGY',
    'DENSITY_FLOW',
    'INTERNAL_STATE',
    'PHASES',
    'INTERSTITIAL_SURFACE_MOISTURE',
    'PACKAGING',
  ] as const;

  return {
    gate: 'G1',
    targetMaterialIdentityKey: identity,
    evidenceMaterialIdentityKey: identity,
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
    intakeComplete: true,
    analoguesRecorded: true,
    baselineFrozen: true,
    baselineReleased: true,
    citedFixtureAssumptions: [],
    evidence: domains.map((domain) => ({
      domain,
      evidenceType: 'MEASURED',
      validity: 'VERIFIED',
      dataClassification: 'SYNTHETIC',
      materialIdentityKey: identity,
      methodId: 'SYN-METHOD-ISO13320-V1',
      instrumentId: 'SYN-INST-01',
      laboratoryId: 'SYN-LAB-01',
      rawAssetSha256: SYNTHETIC_MEASURED_HASH,
      reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      pinKind: 'SYNTHETIC_IDENTITY',
      realWorldAuthority: false,
    })),
  };
}

describe('ProcessAssuranceService', () => {
  let store: ProcessAssuranceStore;
  let directory: DirectoryService;
  let service: ProcessAssuranceService;

  beforeEach(() => {
    store = {
      findPilot: vi.fn(),
      listPilots: vi.fn().mockResolvedValue([]),
      listMaterialIdentities: vi.fn().mockResolvedValue([]),
      findMatrix: vi.fn(),
      findReleasedMatrix: vi.fn(),
      findReleasedBaseline: vi.fn(),
      findNewerReleasedBaseline: vi.fn(),
      recordApproval: vi.fn(),
      listApprovals: vi.fn(),
      publishMatrix: vi.fn(),
      upsertSeat: vi.fn(),
      findSeat: vi.fn(),
      createEvaluation: vi.fn().mockImplementation(async (input) => ({
        id: '0190f000-0000-7000-8000-0000000000f0',
        organizationId: input.organizationId,
        pilotId: input.pilotId,
        caseId: input.caseId ?? null,
        caseRevision: input.caseRevision ?? null,
        matrixId: input.matrixId,
        matrixVersion: input.matrixVersion,
        manifestId: input.manifestId,
        evaluatorPersonId: input.evaluatorPersonId,
        snapshot: input.snapshot,
        snapshotSha256: input.snapshotSha256,
        result: input.result,
      })),
      findEvaluation: vi.fn(),
      createCase: vi.fn(),
      updateCase: vi.fn(),
      freezeCase: vi.fn(),
      invalidateCase: vi.fn(),
      findCase: vi.fn(),
      listCases: vi.fn().mockResolvedValue([]),
      persistG0Result: vi.fn(),
      createDisposition: vi.fn(),
      createHumanGap: vi.fn(),
      issueFeasibilityArtifact: vi.fn(),
      listDispositions: vi.fn().mockResolvedValue([]),
      listGaps: vi.fn().mockResolvedValue([]),
      listGapWorkItems: vi.fn().mockResolvedValue([]),
      listArtifacts: vi.fn().mockResolvedValue([]),
      findArtifact: vi.fn(),
      findLatestEvaluationForCase: vi.fn(),
      findIdempotentResult: vi.fn(),
      seedContract: vi.fn(),
      listCharacterizationMethods: vi.fn().mockResolvedValue([]),
      seedCharacterizationMethods: vi.fn(),
      createProduct: vi.fn(),
      findProduct: vi.fn(),
      listProducts: vi.fn().mockResolvedValue([]),
      receiveLot: vi.fn(),
      findLot: vi.fn(),
      listLots: vi.fn().mockResolvedValue([]),
      listGenealogyEdges: vi.fn().mockResolvedValue([]),
      mintGenealogyLots: vi.fn(),
      createContainer: vi.fn(),
      findContainer: vi.fn(),
      listContainers: vi.fn().mockResolvedValue([]),
      recordCustody: vi.fn(),
      listCustodyEvents: vi.fn().mockResolvedValue([]),
      recordExposure: vi.fn(),
      listExposures: vi.fn().mockResolvedValue([]),
      createSample: vi.fn(),
      findSample: vi.fn(),
      listSamples: vi.fn().mockResolvedValue([]),
      createCharacterizationResult: vi.fn(),
      findResult: vi.fn(),
      listResults: vi.fn().mockResolvedValue([]),
      persistG1Result: vi.fn(),
      createWaiver: vi.fn(),
      issuePassport: vi.fn(),
      findPassport: vi.fn(),
      listPassports: vi.fn().mockResolvedValue([]),
      listGapsForContainer: vi.fn().mockResolvedValue([]),
      listGapWorkItemsForContainer: vi.fn().mockResolvedValue([]),
      findPassportArtifact: vi.fn(),
      findLatestG1ForContainer: vi.fn(),
      findLatestG2ForEnvelope: vi.fn().mockResolvedValue(null),
      listProcessEnvelopes: vi.fn().mockResolvedValue([]),
      findRunRecord: vi.fn(),
    } as unknown as ProcessAssuranceStore;
    directory = {
      assertPeopleInOrganization: vi.fn().mockResolvedValue(undefined),
      snapshot: vi.fn().mockResolvedValue({
        people: [
          {
            id: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
            roleKeys: ['FUNCTIONAL_MANAGER'],
          },
          {
            id: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
            roleKeys: ['ENGINEER'],
          },
          {
            id: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
            roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
          },
        ],
      }),
    } as unknown as DirectoryService;
    service = new ProcessAssuranceService(
      store,
      new PolicyService(DEFAULT_POLICY_ENGINE),
      directory,
      { assertProjectInOrganization: vi.fn().mockResolvedValue(undefined) } as never,
    );
  });

  it('reads a tenant-scoped pilot', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(service.readPilot(quality, SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID)).resolves.toEqual(
      { pilot, identities: [] },
    );
  });

  it('hides a missing pilot', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(null);

    await expect(
      service.readPilot(quality, SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('hides project-mismatched pilots, missing cases, and unreleased baselines', async () => {
    vi.mocked(store.findPilot).mockResolvedValue({ ...pilot, projectId: 'wrong-project' });
    await expect(service.listCases(quality, pilot.projectId, pilot.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    vi.mocked(store.findCase).mockResolvedValue(null);
    await expect(service.readCase(quality, applicationCase().id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(null);
    const draft = applicationCase();
    await expect(
      service.createCase(
        quality,
        {
          projectId: draft.projectId,
          pilotId: draft.pilotId,
          displayKey: draft.displayKey,
          function: draft.function,
          criticality: draft.criticality,
          substrate: draft.substrate,
          substrateCondition: draft.substrateCondition,
          geometryAccess: draft.geometryAccess,
          environment: draft.environment,
          requiredProperties: draft.requiredProperties,
          finishingInspection: draft.finishingInspection,
          assumptions: draft.assumptions,
          analogues: draft.analogues,
          requirementsBaselineRevisionId: draft.requirementsBaselineRevisionId,
        },
        'stable-unreleased-baseline',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('projects valid authority, linked work, and fail-closed fallback owners in case detail', async () => {
    const current = frozenCase();
    const evaluation = {
      ...g0Evaluation(),
      result: {
        ...g0Evaluation().result,
        gaps: [
          { domain: null, code: 'ISSUE_UNVERIFIED', message: 'Issue is unverified.' },
          { domain: null, code: 'ANALOGUES_MISSING', message: 'Analogue evidence is missing.' },
        ],
      },
    };
    const disposition = {
      id: '0190f000-0000-7000-8000-0000000000e1',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      caseRevision: current.revision,
      outcome: 'DEVELOPMENT_REQUIRED' as const,
      analogueLinks: current.analogues,
      claims: [],
      limits: [],
      validity: 'VALID' as const,
      invalidationTriggers: [],
      invalidationReason: null,
      invalidatedAt: null,
      gateEvaluationId: evaluation.id,
      technicalApprovalEventId: '0190f000-0000-7000-8000-0000000000e2',
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdByPersonId: quality.personId,
      createdSessionId: quality.sessionId,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    const gap = {
      id: '0190f000-0000-7000-8000-0000000000e3',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      dispositionId: null,
      gateEvaluationId: evaluation.id,
      origin: 'GATE_EVALUATION' as const,
      domain: null,
      code: 'ISSUE_UNVERIFIED',
      message: 'Issue is unverified.',
      ownerSeat: 'MATERIALS' as const,
      ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      state: 'OPEN' as const,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    const workItem = {
      id: '0190f000-0000-7000-8000-0000000000e4',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: current.projectId,
      gapId: gap.id,
      workItemId: '0190f000-0000-7000-8000-0000000000e5',
      workItemDisplayId: 'WI-SYN-1',
      linkType: 'CLOSURE_ACTION' as const,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findLatestEvaluationForCase).mockResolvedValue(evaluation);
    vi.mocked(store.listDispositions).mockResolvedValue([disposition]);
    vi.mocked(store.listGaps).mockResolvedValue([gap]);
    vi.mocked(store.listGapWorkItems).mockResolvedValue([workItem]);
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: quality.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });

    const detail = await service.readCase(quality, current.id);

    expect(detail.authorityStrip).toMatchObject({
      validity: 'VALID',
      namedApproverPersonId: quality.personId,
      technicalSeatOccupied: true,
    });
    expect(detail.failedPredicates).toEqual([
      expect.objectContaining({
        code: 'ISSUE_UNVERIFIED',
        ownerSeat: 'MATERIALS',
        ownerPersonId: quality.personId,
        workItemDisplayId: 'WI-SYN-1',
      }),
      expect.objectContaining({
        code: 'ANALOGUES_MISSING',
        ownerSeat: 'TECHNICAL',
        ownerPersonId: null,
        workItemDisplayId: null,
      }),
    ]);
  });

  it('creates, updates, and freezes a case with current baseline and identity snapshots', async () => {
    const draft = applicationCase();
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findCase).mockResolvedValue(draft);
    vi.mocked(store.createCase).mockResolvedValue(draft);
    vi.mocked(store.updateCase).mockImplementation(async (input) => ({
      ...draft,
      ...input.changes,
    }));
    vi.mocked(store.listMaterialIdentities).mockResolvedValue([
      {
        id: '0190f000-0000-7000-8000-0000000000b0',
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        designationSystem: 'SAE',
        designation: '4340',
        gradeVariant: null,
        governingSpecFamily: null,
        governingSpecRevision: 'SYNTHETIC-VERIFIED-1',
        productForm: null,
        condition: null,
        manufacturingRoute: null,
        fieldClassifications: {},
        revision: 1,
      },
    ]);
    vi.mocked(store.freezeCase).mockImplementation(async (input) => ({
      ...draft,
      state: 'FROZEN',
      revision: 2,
      frozenSnapshot: input.frozenSnapshot,
      frozenSnapshotSha256: input.frozenSnapshotSha256,
      frozenAt: '2026-08-18T00:00:00.000Z',
      frozenByPersonId: quality.personId,
    }));

    const request = {
      projectId: draft.projectId,
      pilotId: draft.pilotId,
      displayKey: draft.displayKey,
      function: draft.function,
      criticality: draft.criticality,
      substrate: draft.substrate,
      substrateCondition: draft.substrateCondition,
      geometryAccess: draft.geometryAccess,
      environment: draft.environment,
      requiredProperties: draft.requiredProperties,
      finishingInspection: draft.finishingInspection,
      assumptions: draft.assumptions,
      analogues: draft.analogues,
      requirementsBaselineRevisionId: draft.requirementsBaselineRevisionId,
    };

    await expect(service.createCase(quality, request, 'stable-create-key')).resolves.toMatchObject({
      state: 'DRAFT',
    });
    await service.updateCase(
      quality,
      draft.id,
      { expectedRevision: 1, function: 'updated synthetic function' },
      'stable-update-key',
    );
    await service.updateCase(
      quality,
      draft.id,
      { expectedRevision: 1, requirementsBaselineRevisionId: baseline.id },
      'stable-baseline-key',
    );
    await expect(
      service.freezeCase(quality, draft.id, { expectedRevision: 1 }, 'stable-freeze-key'),
    ).resolves.toMatchObject({ state: 'FROZEN', revision: 2 });

    expect(store.updateCase).toHaveBeenCalledWith(
      expect.objectContaining({ changes: { function: 'updated synthetic function' } }),
    );
    expect(store.freezeCase).toHaveBeenCalledWith(
      expect.objectContaining({
        frozenSnapshot: expect.objectContaining({
          analogueIdentitySnapshots: [expect.objectContaining({ designation: '4340' })],
        }),
      }),
    );
  });

  it('freezes an unresolved analogue as explicit nulls instead of inventing identity facts', async () => {
    const draft = applicationCase();
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findCase).mockResolvedValue(draft);
    vi.mocked(store.listMaterialIdentities).mockResolvedValue([]);
    vi.mocked(store.freezeCase).mockImplementation(async (input) => ({
      ...draft,
      state: 'FROZEN',
      revision: 2,
      frozenSnapshot: input.frozenSnapshot,
      frozenSnapshotSha256: input.frozenSnapshotSha256,
      frozenAt: '2026-08-18T00:00:00.000Z',
      frozenByPersonId: quality.personId,
    }));

    await service.freezeCase(quality, draft.id, { expectedRevision: 1 }, 'stable-null-freeze');

    expect(store.freezeCase).toHaveBeenCalledWith(
      expect.objectContaining({
        frozenSnapshot: expect.objectContaining({
          analogueIdentitySnapshots: [
            expect.objectContaining({ designation: null, governingSpecRevision: null }),
          ],
        }),
      }),
    );
  });

  it('refuses to freeze a case that is no longer a draft', async () => {
    const current = frozenCase();
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.freezeCase(quality, current.id, { expectedRevision: 2 }, 'stable-refreeze-key'),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_ALLOWED' });
    expect(store.freezeCase).not.toHaveBeenCalled();
  });

  it('records an authenticated review from the caller', async () => {
    const engineer = {
      ...quality,
      personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      roleKeys: ['ENGINEER'],
    };
    vi.mocked(store.findMatrix).mockResolvedValue({ ...released, state: 'DRAFT' });

    await service.reviewMatrix(engineer, released.id);

    expect(store.recordApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        actorPersonId: engineer.personId,
        actorSessionId: engineer.sessionId,
        targetId: released.id,
        targetRevision: released.reviewRevision,
      }),
    );
  });

  it('rejects the owner as a reviewer', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue({ ...released, state: 'DRAFT' });

    await expect(service.reviewMatrix(quality, released.id)).rejects.toBeInstanceOf(ForgeOpsError);
  });

  it('hides an unknown matrix from a reviewer', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue(null);

    await expect(service.reviewMatrix(quality, released.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('publishes only after two stored approvals', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue({ ...released, state: 'DRAFT' });
    vi.mocked(store.listApprovals).mockResolvedValue([
      {
        id: 'a',
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        actorSessionId: 's1',
        seat: null,
        roleContext: null,
        decision: 'APPROVE',
        targetRevision: released.reviewRevision,
      },
      {
        id: 'b',
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        actorSessionId: 's2',
        seat: null,
        roleContext: null,
        decision: 'APPROVE',
        targetRevision: released.reviewRevision,
      },
    ]);

    await service.publishMatrix(quality, released.id);

    expect(store.listApprovals).toHaveBeenCalledWith(
      SYNTHETIC_ORGANIZATION_ID,
      'ProcessAssuranceApplicabilityMatrix',
      released.id,
      released.reviewRevision,
    );
    expect(store.publishMatrix).toHaveBeenCalledWith(
      expect.objectContaining({
        actorPersonId: quality.personId,
        actorSessionId: quality.sessionId,
        pilotId: released.pilotId,
      }),
    );
  });

  it('rejects publish without two reviewer approvals', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue({ ...released, state: 'DRAFT' });
    vi.mocked(store.listApprovals).mockResolvedValue([]);

    await expect(service.publishMatrix(quality, released.id)).rejects.toBeInstanceOf(ForgeOpsError);
  });

  it('rejects publish of an unknown matrix', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue(null);

    await expect(service.publishMatrix(quality, released.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('assigns a technical seat to a non-administrator', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await service.assignSeat(quality, pilot.id, {
      seat: 'TECHNICAL',
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });

    expect(store.upsertSeat).toHaveBeenCalled();
  });

  it('refuses to let the assigning actor grant themselves the TECHNICAL seat', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assignSeat(quality, pilot.id, {
        seat: 'TECHNICAL',
        holderPersonId: quality.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      }),
    ).rejects.toMatchObject({
      code: 'ASSIGNMENT_NOT_AUTHORIZED',
      details: { reason: 'seat-technical-self-assignment' },
    });
    expect(store.upsertSeat).not.toHaveBeenCalled();
  });

  it('refuses an administrator in the TECHNICAL seat', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assignSeat(quality, pilot.id, {
        seat: 'TECHNICAL',
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      }),
    ).rejects.toMatchObject({ code: 'ASSIGNMENT_NOT_AUTHORIZED' });
  });

  it('hides seat assignment on a missing pilot', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(null);

    await expect(
      service.assignSeat(quality, pilot.id, {
        seat: 'TECHNICAL',
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('does not infer roles absent from the live directory snapshot', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(directory.snapshot).mockResolvedValue({ people: [] } as never);

    await service.assignSeat(quality, pilot.id, {
      seat: 'TECHNICAL',
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });

    expect(store.upsertSeat).toHaveBeenCalled();
  });

  it('evaluates a complete synthetic MEASURED snapshot against the released matrix', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);

    const result = await service.evaluateSnapshot(quality, pilot.id, measuredSnapshot());

    expect(result.result.status).toBe('PASS');
    expect(result.result.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(store.createEvaluation).toHaveBeenCalled();
  });

  it('fails closed when no released matrix exists', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(null);

    await expect(
      service.evaluateSnapshot(quality, pilot.id, measuredSnapshot()),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('hides a missing pilot and refuses generic persistence of envelope-bound G2', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(null);
    await expect(
      service.evaluateSnapshot(quality, pilot.id, measuredSnapshot()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    const g2 = { ...measuredSnapshot(), gate: 'G2' as const };
    await expect(service.evaluateSnapshot(quality, pilot.id, g2)).rejects.toMatchObject({
      code: 'GATE_FAILED',
    });
    expect(store.findReleasedMatrix).not.toHaveBeenCalled();
    expect(store.createEvaluation).not.toHaveBeenCalled();
  });

  it('persists both complete and incomplete frozen G0 snapshots without inferring missing facts', async () => {
    const complete = frozenCase(true);
    vi.mocked(store.findCase).mockResolvedValue(complete);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: quality.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });

    const completeDetail = await service.evaluateCaseG0(
      quality,
      complete.id,
      { expectedRevision: 2, requestedDisposition: 'DEVELOPMENT_REQUIRED', persistGaps: true },
      'stable-g0-complete',
    );
    const completeWrite = vi.mocked(store.persistG0Result).mock.calls.at(-1)?.[0];
    expect(completeWrite?.evaluation.result.status).toBe('PASS');
    expect(completeDetail.authorityStrip.productionReleaseState).toBe('NOT_AUTHORIZED');

    const incomplete = frozenCase(false);
    vi.mocked(store.findCase).mockResolvedValue(incomplete);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findSeat).mockResolvedValue(null);

    await service.evaluateCaseG0(
      quality,
      incomplete.id,
      { expectedRevision: 2, requestedDisposition: 'DEVELOPMENT_REQUIRED', persistGaps: true },
      'stable-g0-incomplete',
    );
    const incompleteWrite = vi.mocked(store.persistG0Result).mock.calls.at(-1)?.[0];
    expect(incompleteWrite?.evaluation.result.status).toBe('FAIL');
    expect(incompleteWrite?.evaluation.snapshot).toMatchObject({
      targetMaterialIdentityKey: 'unspecified-identity',
      designation: 'TBD',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      requirementsBaselinePresent: false,
      technicalApproverPresent: false,
      analoguesRecorded: false,
    });
    expect(Object.values(incompleteWrite?.gapOwnerPersonIds ?? {})).toContain(null);

    vi.mocked(store.findCase).mockResolvedValue(complete);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      deputyPersonId: quality.personId,
    });
    await service.evaluateCaseG0(
      quality,
      complete.id,
      { expectedRevision: 2, requestedDisposition: 'DEVELOPMENT_REQUIRED', persistGaps: true },
      'stable-g0-technical-deputy',
    );
    expect(
      vi.mocked(store.persistG0Result).mock.calls.at(-1)?.[0].evaluation.snapshot
        .technicalApproverPresent,
    ).toBe(true);
  });

  it('rejects G0 against a draft or stale case revision before writing an evaluation', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findCase).mockResolvedValue(applicationCase());
    await expect(
      service.evaluateCaseG0(
        quality,
        applicationCase().id,
        {
          expectedRevision: 1,
          requestedDisposition: 'DEVELOPMENT_REQUIRED',
          persistGaps: true,
        },
        'stable-g0-draft',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_ALLOWED' });

    vi.mocked(store.findCase).mockResolvedValue(frozenCase());
    await expect(
      service.evaluateCaseG0(
        quality,
        applicationCase().id,
        {
          expectedRevision: 1,
          requestedDisposition: 'DEVELOPMENT_REQUIRED',
          persistGaps: true,
        },
        'stable-g0-stale',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(store.persistG0Result).not.toHaveBeenCalled();
  });

  it('refuses legacy G0 evaluation through the unbound pilot endpoint', async () => {
    const g0 = {
      ...measuredSnapshot(),
      gate: 'G0' as const,
      intakeComplete: true,
      analoguesRecorded: true,
      baselineFrozen: true,
      baselineReleased: true,
    };

    await expect(service.evaluateSnapshot(quality, pilot.id, g0)).rejects.toMatchObject({
      code: 'GATE_FAILED',
    });
    expect(store.findPilot).not.toHaveBeenCalled();
  });

  it('refuses recipe artifacts unless a persisted G1 PASS is named', async () => {
    const snapshot = measuredSnapshot();
    snapshot.evidence = [];
    const { hashCanonicalJson } = await import('@forgeops/shared');
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000f0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      lotId: '0190f000-0000-7000-8000-0000000000d1',
      containerId: '0190f000-0000-7000-8000-0000000000d2',
      sampleId: '0190f000-0000-7000-8000-0000000000d3',
      validity: 'VALID',
      matrixId: released.id,
      matrixVersion: released.version,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: quality.personId,
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result: {
        gate: 'G1',
        status: 'FAIL',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RECIPE',
        evaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('refuses an evaluation that belongs to a different pilot', async () => {
    vi.mocked(store.findEvaluation).mockResolvedValue(null);

    await expect(
      service.assertArtifactEligible(quality, '0190f000-0000-7000-8000-00000000beef', {
        artifactKind: 'RECIPE',
        evaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(store.findEvaluation).toHaveBeenCalledWith(
      SYNTHETIC_ORGANIZATION_ID,
      '0190f000-0000-7000-8000-00000000beef',
      '0190f000-0000-7000-8000-0000000000f0',
    );
  });

  it('routes CS3 artifact eligibility through object-bound issuance checks', async () => {
    for (const artifactKind of ['TRANSFER_EXPORT', 'PROCESS_DECISION_PACKET'] as const) {
      await expect(
        service.assertArtifactEligible(quality, pilot.id, {
          artifactKind,
          evaluationId: '0190f000-0000-7000-8000-0000000000f0',
        }),
      ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
    }
    expect(store.findEvaluation).not.toHaveBeenCalled();
  });

  it('refuses a run sheet after G1 PASS when G2 backing is missing', async () => {
    const snapshot = measuredSnapshot();
    const { hashCanonicalJson } = await import('@forgeops/shared');
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000f0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      lotId: '0190f000-0000-7000-8000-0000000000d1',
      containerId: '0190f000-0000-7000-8000-0000000000d2',
      sampleId: '0190f000-0000-7000-8000-0000000000d3',
      validity: 'VALID',
      matrixId: released.id,
      matrixVersion: released.version,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: quality.personId,
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result: {
        gate: 'G1',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RUN_SHEET',
        evaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('allows a run sheet only after current G1 and G2 PASS', async () => {
    const snapshot = measuredSnapshot();
    const { hashCanonicalJson } = await import('@forgeops/shared');
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000f0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      lotId: '0190f000-0000-7000-8000-0000000000d1',
      containerId: '0190f000-0000-7000-8000-0000000000d2',
      sampleId: '0190f000-0000-7000-8000-0000000000d3',
      envelopeId: '0190f000-0000-7000-8000-0000000000d4',
      validity: 'VALID',
      matrixId: released.id,
      matrixVersion: released.version,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: quality.personId,
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result: {
        gate: 'G1',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    });
    vi.mocked(store.findLatestG2ForEnvelope).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000f1',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: '0190f000-0000-7000-8000-0000000000d4',
      validity: 'VALID',
      matrixId: null,
      matrixVersion: null,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: quality.personId,
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
      result: {
        gate: 'G2',
        status: 'PASS',
        ruleIds: ['g2-envelope'],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RUN_SHEET',
        evaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects an invalidated G1 PASS for downstream artifacts', async () => {
    const snapshot = measuredSnapshot();
    vi.mocked(store.findEvaluation).mockResolvedValue({
      ...storedEvaluation(snapshot),
      validity: 'INVALIDATED',
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RUN_SHEET',
        evaluationId: '0190f000-0000-7000-8000-0000000000f0',
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('rejects tampered snapshots, stale matrices, and stale manifests independently', async () => {
    const snapshot = measuredSnapshot();
    const evaluation = storedEvaluation(snapshot);
    vi.mocked(store.findEvaluation).mockResolvedValue({
      ...evaluation,
      snapshotSha256: '0'.repeat(64),
    });
    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RECIPE',
        evaluationId: evaluation.id,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });

    vi.mocked(store.findEvaluation).mockResolvedValue(evaluation);
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(null);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RECIPE',
        evaluationId: evaluation.id,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });

    vi.mocked(store.findReleasedMatrix).mockResolvedValue(released);
    vi.mocked(store.findPilot).mockResolvedValue({ ...pilot, currentManifestId: 'stale-manifest' });
    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RECIPE',
        evaluationId: evaluation.id,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('recomputes non-G1 artifact requests without inventing an applicability matrix', async () => {
    const snapshot = { ...measuredSnapshot(), gate: 'G2' as const };
    const evaluation = storedEvaluation(snapshot, { gate: 'G2', status: 'FAIL' });
    vi.mocked(store.findEvaluation).mockResolvedValue({
      ...evaluation,
      matrixId: null,
      matrixVersion: null,
      result: evaluateGate({ snapshot }),
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(null);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.assertArtifactEligible(quality, pilot.id, {
        artifactKind: 'RECIPE',
        evaluationId: evaluation.id,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('returns exact artifact bytes and hides missing artifacts', async () => {
    const artifact = {
      id: '0190f000-0000-7000-8000-0000000000e0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: pilot.projectId,
      pilotId: pilot.id,
      caseId: applicationCase().id,
      dispositionId: '0190f000-0000-7000-8000-0000000000e1',
      kind: 'FEASIBILITY_EXPORT' as const,
      generatorVersion: 'forgeops-feasibility-json/v1',
      content: new Uint8Array(Buffer.from('{"exact":true}\n', 'utf8')),
      contentSha256: '1'.repeat(64),
      inputSnapshot: {},
      inputSnapshotSha256: '2'.repeat(64),
      approvalState: 'PRELIMINARY_NO_TECHNICAL_APPROVAL',
      dataClassification: 'SYNTHETIC' as const,
      productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE' as const,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    vi.mocked(store.findArtifact).mockResolvedValue(artifact);
    await expect(service.readArtifact(quality, artifact.id)).resolves.toBe(artifact);

    vi.mocked(store.findArtifact).mockResolvedValue(null);
    await expect(service.readArtifact(quality, artifact.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses review and publish after a matrix leaves its reviewable states', async () => {
    vi.mocked(store.findMatrix).mockResolvedValue(released);
    await expect(service.reviewMatrix(quality, released.id)).rejects.toMatchObject({
      code: 'TRANSITION_NOT_AUTHORIZED',
    });
    await expect(service.publishMatrix(quality, released.id)).rejects.toMatchObject({
      code: 'TRANSITION_NOT_AUTHORIZED',
    });
  });

  it('refuses a mutating CS1 command without an Idempotency-Key', async () => {
    await expect(
      service.createCase(
        quality,
        {
          projectId: pilot.projectId,
          pilotId: pilot.id,
          displayKey: 'SYN-APP-1',
          function: 'coupon repair development',
          criticality: 'DEVELOPMENT',
          substrate: 'synthetic coupon',
          substrateCondition: 'Q&T context',
          geometryAccess: 'open coupon',
          environment: 'development cell',
          requiredProperties: 'none claimed',
          finishingInspection: 'visual only',
          assumptions: [],
          analogues: [
            {
              materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
              role: 'REFERENCE',
              rationale: 'Reference analogue only.',
            },
          ],
          requirementsBaselineRevisionId: '0190f000-0000-7000-8000-0000000000aa',
        },
        '',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
  });

  it('refuses FEASIBLE when the TECHNICAL seat is vacant', async () => {
    const engineer = {
      ...quality,
      personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      roleKeys: ['ENGINEER'],
    };
    vi.mocked(store.findCase).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000d0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: pilot.projectId,
      pilotId: pilot.id,
      displayKey: 'SYN-APP-1',
      function: 'coupon repair development',
      criticality: 'DEVELOPMENT',
      substrate: 'synthetic coupon',
      substrateCondition: 'Q&T context',
      geometryAccess: 'open coupon',
      environment: 'development cell',
      requiredProperties: 'none claimed',
      finishingInspection: 'visual only',
      assumptions: [],
      analogues: [
        {
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
          role: 'REFERENCE',
          rationale: 'Reference analogue only.',
        },
      ],
      requirementsBaselineRevisionId: '0190f000-0000-7000-8000-0000000000aa',
      state: 'FROZEN',
      revision: 2,
      frozenSnapshot: {},
      frozenSnapshotSha256: 'a'.repeat(64),
      frozenAt: '2026-08-18T00:00:00.000Z',
      frozenByPersonId: quality.personId,
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
    });
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000aa',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      documentId: '0190f000-0000-7000-8000-0000000000ab',
      state: 'RELEASED',
      releasedAt: new Date('2026-08-18T00:00:00.000Z'),
    });
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    const g0Snapshot: GateSnapshot = {
      ...measuredSnapshot(),
      gate: 'G0',
      requestedDisposition: 'FEASIBLE',
      governingSpecRevision: 'SYNTHETIC-VERIFIED-1',
      evidence: [],
    };
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000f1',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: '0190f000-0000-7000-8000-0000000000d0',
      caseRevision: 2,
      matrixId: null,
      matrixVersion: null,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: engineer.personId,
      snapshot: g0Snapshot,
      snapshotSha256: hashCanonicalJson(g0Snapshot),
      result: {
        gate: 'G0',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    });
    vi.mocked(store.findSeat).mockResolvedValue(null);

    await expect(
      service.createDisposition(
        engineer,
        '0190f000-0000-7000-8000-0000000000d0',
        {
          expectedRevision: 2,
          outcome: 'FEASIBLE',
          claims: [],
          limits: [],
          gateEvaluationId: '0190f000-0000-7000-8000-0000000000f1',
        },
        'synthetic-idempotency-feasible',
      ),
    ).rejects.toMatchObject({ code: 'SEAT_VACANT' });
  });

  it('creates preliminary and TECHNICAL FEASIBLE dispositions only from their exact G0 basis', async () => {
    const current = frozenCase();
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: quality.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });

    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('DEVELOPMENT_REQUIRED'));
    await service.createDisposition(
      quality,
      current.id,
      {
        expectedRevision: 2,
        outcome: 'DEVELOPMENT_REQUIRED',
        claims: [],
        limits: [],
        gateEvaluationId: g0Evaluation().id,
      },
      'stable-preliminary-disposition',
    );
    expect(store.createDisposition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: 'DEVELOPMENT_REQUIRED',
        technicalApprovalEventId: null,
      }),
    );

    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('FEASIBLE'));
    await service.createDisposition(
      quality,
      current.id,
      {
        expectedRevision: 2,
        outcome: 'FEASIBLE',
        claims: [],
        limits: [],
        gateEvaluationId: g0Evaluation().id,
      },
      'stable-feasible-disposition',
    );
    expect(store.createDisposition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: 'FEASIBLE',
        technicalApprovalEventId: expect.any(String),
      }),
    );
  });

  it('rejects stale, missing, mismatched, and unauthorized disposition bases', async () => {
    const current = frozenCase();
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);

    await expect(
      service.createDisposition(
        quality,
        current.id,
        {
          expectedRevision: 1,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-stale-disposition',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(store.findEvaluation).mockResolvedValue(null);
    await expect(
      service.createDisposition(
        quality,
        current.id,
        {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-missing-evaluation',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.findEvaluation).mockResolvedValue({
      ...g0Evaluation('DEVELOPMENT_REQUIRED'),
      snapshotSha256: '0'.repeat(64),
    });
    await expect(
      service.createDisposition(
        quality,
        current.id,
        {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-tampered-evaluation',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('FEASIBLE'));
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });
    await expect(
      service.createDisposition(
        quality,
        current.id,
        {
          expectedRevision: 2,
          outcome: 'FEASIBLE',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-wrong-technical-actor',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
  });

  it('checks governing issue assumptions, current baselines, deputy authority, and role context', async () => {
    const assumption = (key: string, verificationState: 'VERIFIED' | 'UNVERIFIED') => ({
      key,
      value: 'synthetic',
      rationale: 'Synthetic disposition branch.',
      owner: 'technical',
      verificationState,
      intendedUse: 'Unit test',
      replacementTrigger: 'Approved evidence',
    });
    const current = frozenCase();
    vi.mocked(store.findCase).mockResolvedValue({
      ...current,
      assumptions: [assumption('issue-citation', 'VERIFIED'), assumption('other', 'UNVERIFIED')],
    });
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('DEVELOPMENT_REQUIRED'));
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.findSeat).mockResolvedValue(null);
    await service.createDisposition(
      quality,
      current.id,
      {
        expectedRevision: 2,
        outcome: 'DEVELOPMENT_REQUIRED',
        claims: [],
        limits: [],
        gateEvaluationId: g0Evaluation().id,
      },
      'stable-assumption-nonissue',
    );

    vi.mocked(store.findCase).mockResolvedValue({
      ...current,
      assumptions: [assumption('issue-citation', 'UNVERIFIED')],
    });
    await service.createDisposition(
      quality,
      current.id,
      {
        expectedRevision: 2,
        outcome: 'DEVELOPMENT_REQUIRED',
        claims: [],
        limits: [],
        gateEvaluationId: g0Evaluation().id,
      },
      'stable-assumption-issue',
    );

    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('FEASIBLE'));
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      deputyPersonId: quality.personId,
    });
    await service.createDisposition(
      quality,
      current.id,
      {
        expectedRevision: 2,
        outcome: 'FEASIBLE',
        claims: [],
        limits: [],
        gateEvaluationId: g0Evaluation().id,
      },
      'stable-deputy-feasible',
    );

    vi.mocked(store.findEvaluation).mockResolvedValue(g0Evaluation('DEVELOPMENT_REQUIRED'));
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(null);
    await expect(
      service.createDisposition(
        quality,
        current.id,
        {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-missing-current-baseline',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    const permissiveService = new ProcessAssuranceService(
      store,
      { authorize: vi.fn() } as never,
      directory,
      { assertProjectInOrganization: vi.fn() } as never,
    );
    await expect(
      permissiveService.createDisposition(
        { ...quality, roleKeys: ['FUNCTIONAL_MANAGER'] },
        current.id,
        {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: g0Evaluation().id,
        },
        'stable-missing-role-context',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
  });

  it('records human gaps only on the current frozen revision and preserves vacant ownership', async () => {
    const current = frozenCase();
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findSeat).mockResolvedValue(null);

    await service.createHumanGap(
      quality,
      current.id,
      {
        expectedRevision: 2,
        code: 'SYNTHETIC_GAP',
        message: 'Synthetic closure evidence is missing.',
        ownerSeat: 'APPLICATION',
        domain: null,
      },
      'stable-human-gap',
    );
    expect(store.createHumanGap).toHaveBeenCalledWith(
      expect.objectContaining({ ownerPersonId: null }),
    );

    await expect(
      service.createHumanGap(
        quality,
        current.id,
        {
          expectedRevision: 1,
          code: 'STALE_GAP',
          message: 'Stale gap command.',
          ownerSeat: 'APPLICATION',
          domain: null,
        },
        'stable-stale-gap',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(store.findCase).mockResolvedValue(applicationCase());
    await expect(
      service.createHumanGap(
        quality,
        applicationCase().id,
        {
          expectedRevision: 1,
          code: 'DRAFT_GAP',
          message: 'Draft gap command.',
          ownerSeat: 'APPLICATION',
          domain: null,
        },
        'stable-draft-gap',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_ALLOWED' });
  });

  it('exports exact preliminary and approved payloads only from a current deterministic G0 basis', async () => {
    const current = frozenCase();
    const evaluation = g0Evaluation('DEVELOPMENT_REQUIRED');
    const disposition = {
      id: '0190f000-0000-7000-8000-0000000000e1',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      caseRevision: current.revision,
      outcome: 'DEVELOPMENT_REQUIRED' as const,
      analogueLinks: current.analogues,
      claims: [],
      limits: [],
      validity: 'VALID' as const,
      invalidationTriggers: [],
      invalidationReason: null,
      invalidatedAt: null,
      gateEvaluationId: evaluation.id,
      technicalApprovalEventId: null,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdByPersonId: quality.personId,
      createdSessionId: quality.sessionId,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    vi.mocked(store.listDispositions).mockResolvedValue([disposition]);
    vi.mocked(store.findEvaluation).mockResolvedValue(evaluation);
    vi.mocked(store.issueFeasibilityArtifact).mockImplementation(async (input) => ({
      id: input.id,
      organizationId: input.organizationId,
      projectId: input.projectId,
      pilotId: input.pilotId,
      caseId: input.caseId,
      dispositionId: input.dispositionId,
      kind: input.kind,
      generatorVersion: input.generatorVersion,
      content: input.content,
      contentSha256: input.contentSha256,
      inputSnapshot: input.inputSnapshot,
      inputSnapshotSha256: input.inputSnapshotSha256,
      approvalState: input.approvalState,
      dataClassification: input.dataClassification,
      productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: '2026-08-18T00:00:00.000Z',
    }));

    const preliminary = await service.exportFeasibility(
      quality,
      current.id,
      { expectedRevision: 2, dispositionId: disposition.id },
      'stable-preliminary-export',
    );
    expect(preliminary.approvalState).toBe('PRELIMINARY_NO_TECHNICAL_APPROVAL');
    expect(Buffer.from(preliminary.content).toString('utf8')).toContain(
      'PILOT / NOT PRODUCTION RELEASE',
    );

    const approvedDisposition = {
      ...disposition,
      technicalApprovalEventId: '0190f000-0000-7000-8000-0000000000e2',
    };
    vi.mocked(store.listDispositions).mockResolvedValue([approvedDisposition]);
    const approved = await service.exportFeasibility(
      quality,
      current.id,
      { expectedRevision: 2, dispositionId: disposition.id },
      'stable-approved-export',
    );
    expect(approved.approvalState).toBe('TECHNICAL_APPROVED');
  });

  it('rejects every stale disposition and evaluation component before export', async () => {
    const current = frozenCase();
    const evaluation = g0Evaluation('DEVELOPMENT_REQUIRED');
    const disposition = {
      id: '0190f000-0000-7000-8000-0000000000e1',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      caseRevision: current.revision,
      outcome: 'DEVELOPMENT_REQUIRED' as const,
      analogueLinks: current.analogues,
      claims: [],
      limits: [],
      validity: 'VALID' as const,
      invalidationTriggers: [],
      invalidationReason: null,
      invalidatedAt: null,
      gateEvaluationId: evaluation.id,
      technicalApprovalEventId: null,
      productionReleaseState: 'NOT_AUTHORIZED' as const,
      createdByPersonId: quality.personId,
      createdSessionId: quality.sessionId,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findReleasedBaseline).mockResolvedValue(baseline);
    vi.mocked(store.findNewerReleasedBaseline).mockResolvedValue(null);
    const request = { expectedRevision: 2, dispositionId: disposition.id };

    vi.mocked(store.findCase).mockResolvedValue(current);
    await expect(
      service.exportFeasibility(
        quality,
        current.id,
        { ...request, expectedRevision: 1 },
        'stable-stale-export-revision',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    const dispositionCases = [
      { rows: [], row: current },
      { rows: [{ ...disposition, validity: 'INVALIDATED' as const }], row: current },
      { rows: [{ ...disposition, caseRevision: 1 }], row: current },
      { rows: [disposition], row: { ...current, state: 'INVALIDATED' as const } },
    ];
    for (const [index, scenario] of dispositionCases.entries()) {
      vi.mocked(store.findCase).mockResolvedValue(scenario.row);
      vi.mocked(store.listDispositions).mockResolvedValue(scenario.rows);
      await expect(
        service.exportFeasibility(
          quality,
          current.id,
          request,
          `stable-stale-disposition-export-${index}`,
        ),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }

    vi.mocked(store.findCase).mockResolvedValue(current);
    vi.mocked(store.listDispositions).mockResolvedValue([disposition]);
    const evaluationCases: Array<StoredEvaluation | null> = [
      null,
      { ...evaluation, caseId: '0190f000-0000-7000-8000-0000000000ee' },
      { ...evaluation, caseRevision: 1 },
      {
        ...evaluation,
        result: { ...evaluation.result, gate: 'G1' },
      },
      {
        ...evaluation,
        snapshot: { ...evaluation.snapshot, requestedDisposition: 'UNSUPPORTED' },
      },
      { ...evaluation, snapshotSha256: '0'.repeat(64) },
      {
        ...evaluation,
        result: { ...evaluation.result, status: 'FAIL' },
      },
    ];
    for (const [index, staleEvaluation] of evaluationCases.entries()) {
      vi.mocked(store.findEvaluation).mockResolvedValue(staleEvaluation);
      await expect(
        service.exportFeasibility(
          quality,
          current.id,
          request,
          `stable-stale-evaluation-export-${index}`,
        ),
      ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
    }
  });
});
