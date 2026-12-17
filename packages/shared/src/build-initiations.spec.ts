// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  BUILD_INITIATION_STEPS,
  BuildCompletenessReportSchema,
  BuildInitiationCreateRequestSchema,
  BuildInitiationDraftSchema,
  BuildInitiationReleaseReceiptSchema,
  BuildInitiationReleaseRequestSchema,
  BuildInitiationStepUpdateRequestSchema,
  BuildMutationIdempotencyKeySchema,
  BuildTeamSectionSchema,
  ReleasedBuildSchema,
  evaluateBuildInitiationReadiness,
} from './build-initiations';
import { hashCanonicalJson } from './process-assurance';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const programId = '0190f000-0000-7000-8000-000000000080';
const initiationId = '0190f000-0000-7000-8000-000000000180';
const personId = '0190f000-0000-7000-8000-000000000021';

const scope = {
  programId,
  projectName: 'Synthetic nozzle build',
  projectDescription: 'A synthetic BUILD-02 contract fixture.',
  customerReference: null,
  contractReference: null,
  intendedUse: 'Contract verification only',
  criticality: 'HIGH' as const,
};

const explicitUnknowns = [
  {
    path: 'scope.customerReference',
    reason: 'The synthetic customer reference has not been assigned.',
    resolutionOwnerPersonId: personId,
    resolutionPlan: 'Resolve before controlled release.',
  },
];

describe('BUILD-02 shared contracts', () => {
  it('defines the eight ordered wizard steps', () => {
    expect(BUILD_INITIATION_STEPS).toEqual([
      'SCOPE',
      'PRODUCT',
      'CONTROLS',
      'TEAM',
      'SOURCES',
      'PROCESS',
      'QUALITY',
      'REVIEW_RELEASE',
    ]);
  });

  it('accepts a strict draft create request and preserves explicit unknowns', () => {
    const parsed = BuildInitiationCreateRequestSchema.parse({ scope, explicitUnknowns });
    expect(parsed.scope.customerReference).toBeNull();
    expect(parsed.explicitUnknowns).toEqual(explicitUnknowns);
    expect(
      BuildInitiationCreateRequestSchema.safeParse({ scope, explicitUnknowns, authority: true })
        .success,
    ).toBe(false);
  });

  it('canonicalizes UUID-valued create, scope, team, and unknown-owner inputs', () => {
    const canonicalProgramId = '0190fabc-0000-7000-8000-000000000080';
    const canonicalPersonId = '0190fabc-0000-7000-8000-000000000021';
    const uppercaseProgramId = canonicalProgramId.toUpperCase();
    const uppercasePersonId = canonicalPersonId.toUpperCase();
    const unknown = {
      ...explicitUnknowns[0],
      resolutionOwnerPersonId: uppercasePersonId,
    };

    const created = BuildInitiationCreateRequestSchema.parse({
      scope: { ...scope, programId: uppercaseProgramId },
      explicitUnknowns: [unknown],
    });
    expect(created.scope.programId).toBe(canonicalProgramId);
    expect(created.explicitUnknowns[0]?.resolutionOwnerPersonId).toBe(canonicalPersonId);

    const scopeUpdate = BuildInitiationStepUpdateRequestSchema.parse({
      expectedVersion: 1,
      currentStep: 'SCOPE',
      step: 'SCOPE',
      data: { ...scope, programId: uppercaseProgramId },
      explicitUnknowns: [unknown],
    });
    expect(scopeUpdate.data).toMatchObject({ programId: canonicalProgramId });
    expect(scopeUpdate.explicitUnknowns[0]?.resolutionOwnerPersonId).toBe(canonicalPersonId);

    const team = BuildTeamSectionSchema.parse({
      responsibleEngineerPersonId: uppercasePersonId,
      qualityEngineerPersonId: uppercasePersonId,
      manufacturingEngineerPersonId: uppercasePersonId,
      materialsEngineerPersonId: uppercasePersonId,
      approverPersonIds: [uppercasePersonId],
      deputyPersonIds: [uppercasePersonId],
    });
    expect(team).toEqual({
      responsibleEngineerPersonId: canonicalPersonId,
      qualityEngineerPersonId: canonicalPersonId,
      manufacturingEngineerPersonId: canonicalPersonId,
      materialsEngineerPersonId: canonicalPersonId,
      approverPersonIds: [canonicalPersonId],
      deputyPersonIds: [canonicalPersonId],
    });
  });

  it.each([
    ['SCOPE', scope],
    [
      'PRODUCT',
      {
        partNumber: 'PN-001',
        revision: null,
        quantity: 2,
        serialLotStrategy: 'SERIALIZED',
        material: 'Synthetic alloy',
        drawingReferences: ['DWG-001'],
        specificationReferences: [],
      },
    ],
    [
      'CONTROLS',
      {
        governanceClassification: 'SYNTHETIC',
        exportControlStatus: 'NOT_EVALUATED',
        itarStatus: 'NOT_EVALUATED',
        qualityRegimes: ['SYNTHETIC-QMS'],
        retentionPolicy: null,
      },
    ],
    [
      'TEAM',
      {
        responsibleEngineerPersonId: personId,
        qualityEngineerPersonId: null,
        manufacturingEngineerPersonId: null,
        materialsEngineerPersonId: null,
        approverPersonIds: [],
        deputyPersonIds: [],
      },
    ],
    [
      'SOURCES',
      {
        plannedSources: [
          { kind: 'DRAWING', title: 'Synthetic drawing', reference: 'DWG-001', notes: null },
        ],
      },
    ],
    [
      'PROCESS',
      {
        routeSummary: null,
        coldSprayApplicability: 'UNKNOWN',
        equipmentFamilies: [],
        outsourcedOperations: [],
        integrations: [],
      },
    ],
    [
      'QUALITY',
      {
        acceptanceBasis: null,
        specialProcesses: [],
        inspectionRequirements: [],
        ndtRequirements: [],
        metrologyRequirements: [],
        evidenceRequirements: [],
      },
    ],
    ['REVIEW_RELEASE', { reviewNotes: null, acknowledgedUnknownPaths: [] }],
  ] as const)('accepts a strict %s step update', (step, data) => {
    expect(
      BuildInitiationStepUpdateRequestSchema.safeParse({
        step,
        data,
        expectedVersion: 1,
        currentStep: step,
        explicitUnknowns,
      }).success,
    ).toBe(true);
  });

  it('rejects mismatched discriminated step data and invalid concurrency values', () => {
    expect(
      BuildInitiationStepUpdateRequestSchema.safeParse({
        step: 'PRODUCT',
        data: scope,
        expectedVersion: 0,
        currentStep: 'PRODUCT',
        explicitUnknowns,
      }).success,
    ).toBe(false);
  });

  it.each(['approverPersonIds', 'deputyPersonIds'] as const)(
    'rejects duplicate UUIDs in %s',
    (assignmentList) => {
      expect(
        BuildTeamSectionSchema.safeParse({
          responsibleEngineerPersonId: personId,
          qualityEngineerPersonId: null,
          manufacturingEngineerPersonId: null,
          materialsEngineerPersonId: null,
          approverPersonIds: [],
          deputyPersonIds: [],
          [assignmentList]: [personId, personId],
        }).success,
      ).toBe(false);
    },
  );

  it('rejects undeclared paths and unsafe idempotency keys', () => {
    expect(
      BuildInitiationCreateRequestSchema.safeParse({
        scope,
        explicitUnknowns: [{ ...explicitUnknowns[0], path: 'authority.roles' }],
      }).success,
    ).toBe(false);
    expect(BuildMutationIdempotencyKeySchema.safeParse('short').success).toBe(false);
    expect(BuildMutationIdempotencyKeySchema.safeParse('build02:create:0001').success).toBe(true);
    expect(BuildMutationIdempotencyKeySchema.safeParse('build 02 secret').success).toBe(false);
  });

  it('requires persisted program equality and release timestamp consistency', () => {
    const base = {
      id: initiationId,
      contractVersion: 1 as const,
      organizationId,
      programId,
      state: 'DRAFT' as const,
      currentStep: 'SCOPE' as const,
      version: 1,
      sections: {
        scope,
        product: null,
        controls: null,
        team: null,
        sources: null,
        process: null,
        quality: null,
        reviewRelease: null,
      },
      explicitUnknowns,
      createdByPersonId: personId,
      updatedByPersonId: personId,
      createdAt: '2026-08-30T22:00:00.000Z',
      updatedAt: '2026-08-30T22:00:00.000Z',
      releasedAt: null,
    };
    expect(BuildInitiationDraftSchema.safeParse(base).success).toBe(true);
    expect(
      BuildInitiationDraftSchema.safeParse({
        ...base,
        programId: '0190f000-0000-7000-8000-000000000081',
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationDraftSchema.safeParse({
        ...base,
        releasedAt: '2026-08-30T22:05:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationDraftSchema.safeParse({
        ...base,
        state: 'RELEASED',
        releasedAt: null,
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationDraftSchema.safeParse({
        ...base,
        state: 'RELEASED',
        releasedAt: '2026-08-30T22:05:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      BuildInitiationDraftSchema.safeParse({
        ...base,
        sections: {
          ...base.sections,
          reviewRelease: {
            reviewNotes: null,
            acknowledgedUnknownPaths: ['scope.contractReference'],
          },
        },
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate, nonexistent, and unacknowledged unknown paths at request boundaries', () => {
    expect(
      BuildInitiationCreateRequestSchema.safeParse({
        scope,
        explicitUnknowns: [explicitUnknowns[0], explicitUnknowns[0]],
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationCreateRequestSchema.safeParse({
        scope,
        explicitUnknowns: [{ ...explicitUnknowns[0], path: 'scope.nonexistent' }],
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationStepUpdateRequestSchema.safeParse({
        step: 'REVIEW_RELEASE',
        data: {
          reviewNotes: null,
          acknowledgedUnknownPaths: ['scope.contractReference'],
        },
        expectedVersion: 1,
        currentStep: 'REVIEW_RELEASE',
        explicitUnknowns,
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationReleaseRequestSchema.safeParse({
        contractVersion: 1,
        expectedVersion: 1,
        draftDigestSha256: 'b'.repeat(64),
        validationDigestSha256: 'a'.repeat(64),
        acknowledgedUnknownPaths: ['scope.customerReference', 'scope.customerReference'],
      }).success,
    ).toBe(false);
  });

  it('validates completeness and future atomic release response contracts', () => {
    expect(
      BuildCompletenessReportSchema.safeParse({
        contractVersion: 1,
        organizationId,
        programId,
        buildInitiationId: initiationId,
        validatedVersion: 4,
        validatedByPersonId: personId,
        readyForRelease: false,
        releaseAuthorized: false,
        completedSteps: ['SCOPE', 'PRODUCT'],
        explicitUnknownCount: 1,
        acknowledgedUnknownPaths: ['scope.customerReference'],
        issues: [
          {
            code: 'MISSING_SECTION',
            path: 'controls',
            message: 'Complete the controls section.',
          },
        ],
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
      }).success,
    ).toBe(true);

    expect(
      BuildCompletenessReportSchema.safeParse({
        contractVersion: 1,
        organizationId,
        programId,
        buildInitiationId: initiationId,
        validatedVersion: 4,
        validatedByPersonId: personId,
        readyForRelease: true,
        releaseAuthorized: false,
        completedSteps: [...BUILD_INITIATION_STEPS],
        explicitUnknownCount: 0,
        acknowledgedUnknownPaths: [],
        issues: [],
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
      }).success,
    ).toBe(false);
    expect(
      BuildCompletenessReportSchema.safeParse({
        contractVersion: 1,
        organizationId,
        programId,
        buildInitiationId: initiationId,
        validatedVersion: 4,
        validatedByPersonId: personId,
        readyForRelease: false,
        releaseAuthorized: true,
        completedSteps: ['PRODUCT', 'SCOPE'],
        explicitUnknownCount: 0,
        acknowledgedUnknownPaths: [],
        issues: [],
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
      }).success,
    ).toBe(false);

    const bindings = {
      sourceSetId: '0190f000-0000-7000-8000-000000000200',
      tailoringEffortId: '0190f000-0000-7000-8000-000000000201',
      processAssuranceCaseId: '0190f000-0000-7000-8000-000000000202',
      workPlanId: '0190f000-0000-7000-8000-000000000203',
      travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000204',
    };
    expect(
      ReleasedBuildSchema.safeParse({
        contractVersion: 1,
        buildId: '0190f000-0000-7000-8000-000000000190',
        organizationId,
        programId,
        projectId: '0190f000-0000-7000-8000-000000000191',
        buildInitiationId: initiationId,
        releasedInitiationVersion: 5,
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
        releasedByPersonId: personId,
        releasedAt: '2026-08-30T22:10:00.000Z',
        bindings,
      }).success,
    ).toBe(true);
    expect(
      ReleasedBuildSchema.safeParse({
        contractVersion: 1,
        buildId: '0190f000-0000-7000-8000-000000000190',
        organizationId,
        programId,
        projectId: '0190f000-0000-7000-8000-000000000191',
        buildInitiationId: initiationId,
        releasedInitiationVersion: 5,
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
        releasedByPersonId: personId,
        releasedAt: '2026-08-30T22:10:00.000Z',
        bindings: { ...bindings, travelerDraftRevisionId: undefined },
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationReleaseRequestSchema.safeParse({
        contractVersion: 1,
        expectedVersion: 4,
        draftDigestSha256: 'b'.repeat(64),
        validationDigestSha256: 'a'.repeat(64),
        acknowledgedUnknownPaths: ['scope.customerReference'],
      }).success,
    ).toBe(true);
  });

  it('binds validation to the exact draft, evaluator actor, authority, and references', () => {
    const draft = BuildInitiationDraftSchema.parse({
      id: initiationId,
      contractVersion: 1,
      organizationId,
      programId,
      state: 'DRAFT',
      currentStep: 'SCOPE',
      version: 1,
      sections: {
        scope,
        product: null,
        controls: null,
        team: null,
        sources: null,
        process: null,
        quality: null,
        reviewRelease: null,
      },
      explicitUnknowns,
      createdByPersonId: personId,
      updatedByPersonId: personId,
      createdAt: '2026-08-30T22:00:00.000Z',
      updatedAt: '2026-08-30T22:00:00.000Z',
      releasedAt: null,
    });
    const common = {
      draft,
      releaseAuthorized: true,
      referenceAvailability: { programAvailable: true, availablePersonIds: [personId] },
      hashCanonicalJson,
    };

    const first = evaluateBuildInitiationReadiness({
      ...common,
      validatedByPersonId: personId,
    });
    const repeated = evaluateBuildInitiationReadiness({
      ...common,
      validatedByPersonId: personId,
    });
    const otherActor = evaluateBuildInitiationReadiness({
      ...common,
      validatedByPersonId: '0190f000-0000-7000-8000-000000000022',
    });
    const unavailable = evaluateBuildInitiationReadiness({
      draft,
      validatedByPersonId: personId,
      releaseAuthorized: false,
      referenceAvailability: { programAvailable: false, availablePersonIds: [] },
      hashCanonicalJson,
    });

    expect(first).toEqual(repeated);
    expect(first).toMatchObject({
      contractVersion: 1,
      organizationId,
      programId,
      buildInitiationId: initiationId,
      validatedByPersonId: personId,
      acknowledgedUnknownPaths: [],
      draftDigestSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      validationDigestSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(otherActor.draftDigestSha256).toBe(first.draftDigestSha256);
    expect(otherActor.validationDigestSha256).not.toBe(first.validationDigestSha256);
    expect(unavailable.draftDigestSha256).toBe(first.draftDigestSha256);
    expect(unavailable.validationDigestSha256).not.toBe(first.validationDigestSha256);
    expect(unavailable.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'AUTHORITY_REQUIRED' }),
        expect.objectContaining({ code: 'REFERENCE_UNAVAILABLE', path: 'scope.programId' }),
      ]),
    );
  });

  it('rejects reordered unknown acknowledgements before persistence', () => {
    const firstUnknown = explicitUnknowns[0];
    if (!firstUnknown) throw new Error('Expected the synthetic explicit unknown fixture.');
    const secondUnknown = {
      ...firstUnknown,
      path: 'scope.contractReference',
      reason: 'The synthetic contract reference has not been assigned.',
    };
    const draft = BuildInitiationDraftSchema.parse({
      id: initiationId,
      contractVersion: 1,
      organizationId,
      programId,
      state: 'DRAFT',
      currentStep: 'REVIEW_RELEASE',
      version: 2,
      sections: {
        scope,
        product: null,
        controls: null,
        team: null,
        sources: null,
        process: null,
        quality: null,
        reviewRelease: {
          reviewNotes: null,
          acknowledgedUnknownPaths: [secondUnknown.path, firstUnknown.path],
        },
      },
      explicitUnknowns: [firstUnknown, secondUnknown],
      createdByPersonId: personId,
      updatedByPersonId: personId,
      createdAt: '2026-08-30T22:00:00.000Z',
      updatedAt: '2026-08-30T22:01:00.000Z',
      releasedAt: null,
    });

    const report = evaluateBuildInitiationReadiness({
      draft,
      validatedByPersonId: personId,
      releaseAuthorized: true,
      referenceAvailability: { programAvailable: true, availablePersonIds: [personId] },
      hashCanonicalJson,
    });

    expect(report.issues).toContainEqual({
      code: 'UNKNOWN_ACKNOWLEDGEMENT_MISMATCH',
      path: 'reviewRelease.acknowledgedUnknownPaths',
      message: 'Acknowledged unknowns must exactly match declaration order before release.',
    });
  });

  it('keeps release requests and receipts exact and rejects missing bindings or extra identity', () => {
    const request = {
      contractVersion: 1 as const,
      expectedVersion: 4,
      draftDigestSha256: 'a'.repeat(64),
      validationDigestSha256: 'b'.repeat(64),
      acknowledgedUnknownPaths: ['scope.customerReference'] as const,
    };
    expect(BuildInitiationReleaseRequestSchema.safeParse(request).success).toBe(true);
    expect(
      BuildInitiationReleaseRequestSchema.safeParse({ ...request, actorPersonId: personId })
        .success,
    ).toBe(false);

    const receipt = {
      contractVersion: 1 as const,
      buildId: '0190f000-0000-7000-8000-000000000190',
      organizationId,
      programId,
      projectId: '0190f000-0000-7000-8000-000000000191',
      buildInitiationId: initiationId,
      releasedInitiationVersion: 5,
      draftDigestSha256: request.draftDigestSha256,
      validationDigestSha256: request.validationDigestSha256,
      releasedByPersonId: personId,
      releasedAt: '2026-08-30T22:10:00.000Z',
      bindings: {
        sourceSetId: '0190f000-0000-7000-8000-000000000200',
        tailoringEffortId: '0190f000-0000-7000-8000-000000000201',
        processAssuranceCaseId: '0190f000-0000-7000-8000-000000000202',
        workPlanId: '0190f000-0000-7000-8000-000000000203',
        travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000204',
      },
    };
    expect(BuildInitiationReleaseReceiptSchema.safeParse(receipt).success).toBe(true);
    expect(
      BuildInitiationReleaseReceiptSchema.safeParse({
        ...receipt,
        bindings: { ...receipt.bindings, workPlanId: undefined },
      }).success,
    ).toBe(false);
    expect(
      BuildInitiationReleaseReceiptSchema.safeParse({ ...receipt, sessionId: 'server-secret' })
        .success,
    ).toBe(false);
  });
});
