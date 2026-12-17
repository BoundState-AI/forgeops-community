// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuthenticatedPrincipal,
  BuildInitiationDraft,
  BuildInitiationReleaseReceipt,
  BuildInitiationStepUpdateRequest,
} from '@forgeops/shared';
import { evaluateBuildInitiationReadiness } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { PolicyService, type PolicyEngine } from '../policy/policy.service';
import { BuildInitiationsService } from './build-initiations.service';
import type { BuildInitiationsStore } from './build-initiations.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const programId = '0190f000-0000-7000-8000-000000000080';
const initiationId = '0190f000-0000-7000-8000-000000000180';
const personId = '0190f000-0000-7000-8000-000000000021';
const sessionId = '0190f000-0000-7000-8000-000000000060';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-30T23:59:59.000Z',
};

function makeStore(): BuildInitiationsStore {
  return {
    list: vi.fn().mockResolvedValue([]),
    get: vi.fn().mockResolvedValue(null),
    getReleaseReceipt: vi.fn().mockResolvedValue(null),
    getReferenceAvailability: vi.fn().mockImplementation(async ({ personIds }) => ({
      programAvailable: true,
      availablePersonIds: [...new Set(personIds)],
    })),
    create: vi.fn(),
    updateStep: vi.fn(),
    release: vi.fn(),
  };
}

function allowPolicy(
  engine: PolicyEngine = vi.fn((_input: unknown) => ({ effect: 'ALLOW' as const })),
): PolicyService {
  return new PolicyService(engine);
}

function completeDraft(overrides: Partial<BuildInitiationDraft> = {}): BuildInitiationDraft {
  const draft: BuildInitiationDraft = {
    id: initiationId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT',
    currentStep: 'REVIEW_RELEASE',
    version: 8,
    sections: {
      scope: {
        programId,
        projectName: 'Synthetic nozzle build',
        projectDescription: 'A synthetic BUILD-02 service fixture.',
        customerReference: 'SYN-CUSTOMER-01',
        contractReference: 'SYN-CONTRACT-01',
        intendedUse: 'Contract verification only',
        criticality: 'HIGH',
      },
      product: {
        partNumber: 'PN-001',
        revision: 'A',
        quantity: 2,
        serialLotStrategy: 'SERIALIZED',
        material: 'Synthetic alloy',
        drawingReferences: ['DWG-001'],
        specificationReferences: ['SPEC-001'],
      },
      controls: {
        governanceClassification: 'SYNTHETIC',
        exportControlStatus: 'NOT_CONTROLLED',
        itarStatus: 'NOT_ITAR',
        qualityRegimes: ['SYNTHETIC-QMS'],
        retentionPolicy: 'Synthetic records retained for contract verification.',
      },
      team: {
        responsibleEngineerPersonId: personId,
        qualityEngineerPersonId: personId,
        manufacturingEngineerPersonId: personId,
        materialsEngineerPersonId: personId,
        approverPersonIds: [personId],
        deputyPersonIds: [personId],
      },
      sources: {
        plannedSources: [
          { kind: 'DRAWING', title: 'Synthetic drawing', reference: 'DWG-001', notes: null },
        ],
      },
      process: {
        routeSummary: 'Synthetic route for contract verification.',
        coldSprayApplicability: 'APPLICABLE',
        equipmentFamilies: ['SYNTHETIC-CS'],
        outsourcedOperations: ['Synthetic outsourced heat treatment'],
        integrations: ['Synthetic ERP integration'],
      },
      quality: {
        acceptanceBasis: 'Synthetic acceptance basis.',
        specialProcesses: ['Cold spray'],
        inspectionRequirements: ['Synthetic dimensional inspection'],
        ndtRequirements: ['Synthetic visual NDT'],
        metrologyRequirements: ['Synthetic CMM verification'],
        evidenceRequirements: ['Synthetic inspection report'],
      },
      reviewRelease: { reviewNotes: null, acknowledgedUnknownPaths: [] },
    },
    explicitUnknowns: [],
    createdByPersonId: personId,
    updatedByPersonId: personId,
    createdAt: '2026-08-30T22:00:00.000Z',
    updatedAt: '2026-08-30T22:10:00.000Z',
    releasedAt: null,
  };
  return { ...draft, ...overrides };
}

const releaseRequest = {
  contractVersion: 1 as const,
  expectedVersion: 8,
  draftDigestSha256: 'a'.repeat(64),
  validationDigestSha256: 'b'.repeat(64),
  acknowledgedUnknownPaths: [],
};

function releaseReceipt(
  overrides: Partial<BuildInitiationReleaseReceipt> = {},
): BuildInitiationReleaseReceipt {
  return {
    contractVersion: 1,
    buildId: '0190f000-0000-7000-8000-000000000190',
    organizationId,
    programId,
    projectId: '0190f000-0000-7000-8000-000000000191',
    buildInitiationId: initiationId,
    releasedInitiationVersion: 9,
    draftDigestSha256: releaseRequest.draftDigestSha256,
    validationDigestSha256: releaseRequest.validationDigestSha256,
    releasedByPersonId: personId,
    releasedAt: '2026-08-30T22:15:00.000Z',
    bindings: {
      sourceSetId: '0190f000-0000-7000-8000-000000000200',
      tailoringEffortId: '0190f000-0000-7000-8000-000000000201',
      processAssuranceCaseId: '0190f000-0000-7000-8000-000000000202',
      workPlanId: '0190f000-0000-7000-8000-000000000203',
      travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000204',
    },
    ...overrides,
  };
}

function releasedDraft(overrides: Partial<BuildInitiationDraft> = {}): BuildInitiationDraft {
  const receipt = releaseReceipt();
  return completeDraft({
    state: 'RELEASED',
    version: receipt.releasedInitiationVersion,
    releasedAt: receipt.releasedAt,
    ...overrides,
  });
}

describe('BUILD-02 build initiation reads and creation', () => {
  it('recovers an immutable release receipt only when it matches the released draft', async () => {
    const store = makeStore();
    const receipt = releaseReceipt();
    store.get = vi
      .fn()
      .mockResolvedValue(
        completeDraft({ state: 'RELEASED', version: 9, releasedAt: receipt.releasedAt }),
      );
    store.getReleaseReceipt = vi.fn().mockResolvedValue(receipt);
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(service.getReleaseReceipt(principal, initiationId)).resolves.toEqual(receipt);
    expect(store.getReleaseReceipt).toHaveBeenCalledWith(organizationId, initiationId);

    store.getReleaseReceipt = vi
      .fn()
      .mockResolvedValue({ ...receipt, programId: '0190f000-0000-7000-8000-000000000081' });
    await expect(service.getReleaseReceipt(principal, initiationId)).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The persisted BUILD-02 release receipt is invalid.',
    });
  });

  it('scopes list/get reads to the authenticated organization', async () => {
    const store = makeStore();
    const draft = completeDraft();
    store.list = vi.fn().mockResolvedValue([draft]);
    store.get = vi.fn().mockResolvedValue(draft);
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(service.list(principal)).resolves.toEqual({ drafts: [draft] });
    await expect(service.get(principal, initiationId)).resolves.toEqual(draft);
    expect(store.list).toHaveBeenCalledWith(organizationId);
    expect(store.get).toHaveBeenCalledWith(organizationId, initiationId);
  });

  it('conceals missing and cross-tenant identifiers as NOT_FOUND', async () => {
    const store = makeStore();
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(service.get(principal, initiationId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The build initiation is unavailable.',
    });
  });

  it('derives actor/tenant context, validates idempotency, and preserves explicit unknowns', async () => {
    const store = makeStore();
    store.create = vi.fn().mockImplementation(async (input) =>
      completeDraft({
        id: input.buildInitiationId,
        version: 1,
        currentStep: 'SCOPE',
        sections: {
          scope: input.request.scope,
          product: null,
          controls: null,
          team: null,
          sources: null,
          process: null,
          quality: null,
          reviewRelease: null,
        },
        explicitUnknowns: input.request.explicitUnknowns,
      }),
    );
    const service = new BuildInitiationsService(store, allowPolicy());
    const unknown = {
      path: 'scope.customerReference' as const,
      reason: 'The synthetic reference is not assigned.',
      resolutionOwnerPersonId: personId,
      resolutionPlan: 'Resolve before release.',
    };

    await expect(
      service.create(
        principal,
        {
          scope: {
            ...completeDraft().sections.scope,
            customerReference: null,
          },
          explicitUnknowns: [unknown],
        },
        'build02:create:0001',
      ),
    ).resolves.toMatchObject({ explicitUnknowns: [unknown] });
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'build02:create:0001',
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
  });

  it('rejects malformed idempotency and conceals an unavailable program', async () => {
    const store = makeStore();
    const service = new BuildInitiationsService(store, allowPolicy());
    const request = { scope: completeDraft().sections.scope, explicitUnknowns: [] };

    await expect(service.create(principal, request, 'short')).rejects.toMatchObject({
      code: 'MISSING_REQUIRED_INPUT',
    });
    expect(store.create).not.toHaveBeenCalled();

    store.create = vi.fn().mockResolvedValue(null);
    await expect(service.create(principal, request, 'build02:create:0002')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The selected program is unavailable.',
    });
  });
});

describe('BUILD-02 build initiation step updates', () => {
  const teamSection = completeDraft().sections.team;
  if (teamSection === null) throw new Error('The complete BUILD-02 fixture requires a team.');
  const teamRequest: BuildInitiationStepUpdateRequest = {
    step: 'TEAM',
    expectedVersion: 7,
    currentStep: 'SOURCES',
    explicitUnknowns: [],
    data: teamSection,
  };

  it('passes exact expected-version and idempotency context to persistence', async () => {
    const store = makeStore();
    const updated = completeDraft();
    store.updateStep = vi.fn().mockResolvedValue({ status: 'UPDATED', draft: updated });
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.updateStep(principal, initiationId, 'TEAM', teamRequest, 'build02:update:0001'),
    ).resolves.toEqual(updated);
    expect(store.updateStep).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        buildInitiationId: initiationId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'build02:update:0001',
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        request: teamRequest,
      }),
    );
  });

  it('rejects route/body step mismatch before persistence', async () => {
    const store = makeStore();
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.updateStep(principal, initiationId, 'PRODUCT', teamRequest, 'build02:update:0002'),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The route step must match the request step.',
    });
    expect(store.updateStep).not.toHaveBeenCalled();
  });

  it('maps persistence races without leaking cross-tenant existence', async () => {
    const store = makeStore();
    const service = new BuildInitiationsService(store, allowPolicy());

    store.updateStep = vi.fn().mockResolvedValue({ status: 'VERSION_CONFLICT', currentVersion: 8 });
    await expect(
      service.updateStep(principal, initiationId, 'TEAM', teamRequest, 'build02:update:0003'),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { expectedVersion: 7, currentVersion: 8 },
    });

    store.updateStep = vi.fn().mockResolvedValue({ status: 'NOT_FOUND' });
    await expect(
      service.updateStep(principal, initiationId, 'TEAM', teamRequest, 'build02:update:0004'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.updateStep = vi.fn().mockResolvedValue({ status: 'NOT_DRAFT' });
    await expect(
      service.updateStep(principal, initiationId, 'TEAM', teamRequest, 'build02:update:0005'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('never interprets draft team assignments as authorization', async () => {
    const engine = vi.fn(() => ({ effect: 'ALLOW' as const }));
    const store = makeStore();
    store.updateStep = vi.fn().mockResolvedValue({ status: 'UPDATED', draft: completeDraft() });
    const service = new BuildInitiationsService(store, allowPolicy(engine));

    await service.updateStep(principal, initiationId, 'TEAM', teamRequest, 'build02:update:0006');

    expect(engine).toHaveBeenCalledWith({
      principal: {
        organizationId,
        personId,
        roleKeys: principal.roleKeys,
      },
      action: 'build.initiation.update',
      resource: { organizationId },
    });
  });
});

describe('BUILD-02 deterministic completeness validation', () => {
  it('returns the same release-binding digest without issuing a write', async () => {
    const store = makeStore();
    const draft = completeDraft();
    store.get = vi.fn().mockResolvedValue(draft);
    const service = new BuildInitiationsService(store, allowPolicy());

    const first = await service.validate(principal, initiationId, { expectedVersion: 8 });
    const second = await service.validate(principal, initiationId, { expectedVersion: 8 });

    expect(first).toEqual(second);
    expect(first).toMatchObject({
      contractVersion: 1,
      organizationId,
      programId,
      buildInitiationId: initiationId,
      validatedVersion: 8,
      validatedByPersonId: personId,
      readyForRelease: true,
      completedSteps: [
        'SCOPE',
        'PRODUCT',
        'CONTROLS',
        'TEAM',
        'SOURCES',
        'PROCESS',
        'QUALITY',
        'REVIEW_RELEASE',
      ],
      explicitUnknownCount: 0,
      acknowledgedUnknownPaths: [],
      issues: [],
      draftDigestSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      validationDigestSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(store.create).not.toHaveBeenCalled();
    expect(store.updateStep).not.toHaveBeenCalled();
    expect(store.getReferenceAvailability).toHaveBeenCalledWith({
      organizationId,
      programId,
      personIds: [personId, personId, personId, personId, personId, personId],
    });
  });

  it('accepts an acknowledged explicit unknown and preserves it in the digest input', async () => {
    const store = makeStore();
    const unknown = {
      path: 'scope.customerReference' as const,
      reason: 'The synthetic customer reference is not assigned.',
      resolutionOwnerPersonId: personId,
      resolutionPlan: 'Resolve under the released work plan.',
    };
    const base = completeDraft();
    const draft = completeDraft({
      sections: {
        ...base.sections,
        scope: { ...base.sections.scope, customerReference: null },
        reviewRelease: {
          reviewNotes: 'Unknown reviewed.',
          acknowledgedUnknownPaths: [unknown.path],
        },
      },
      explicitUnknowns: [unknown],
    });
    store.get = vi.fn().mockResolvedValue(draft);
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.validate(principal, initiationId, { expectedVersion: 8 }),
    ).resolves.toMatchObject({
      readyForRelease: true,
      explicitUnknownCount: 1,
      issues: [],
    });
  });

  it('reports missing sections, undeclared values, unacknowledged unknowns, and stale reads', async () => {
    const store = makeStore();
    const base = completeDraft();
    const draft = completeDraft({
      sections: {
        ...base.sections,
        scope: { ...base.sections.scope, intendedUse: null },
        product: null,
        reviewRelease: { reviewNotes: null, acknowledgedUnknownPaths: [] },
      },
      explicitUnknowns: [
        {
          path: 'scope.customerReference',
          reason: 'Synthetic reference pending.',
          resolutionOwnerPersonId: null,
          resolutionPlan: null,
        },
      ],
    });
    store.get = vi.fn().mockResolvedValue(draft);
    const service = new BuildInitiationsService(store, allowPolicy());

    const report = await service.validate(principal, initiationId, { expectedVersion: 8 });
    expect(report.readyForRelease).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'MISSING_SECTION', path: 'product' }),
        expect.objectContaining({ code: 'UNKNOWN_NOT_DECLARED', path: 'scope.intendedUse' }),
        expect.objectContaining({
          code: 'UNKNOWN_NOT_ACKNOWLEDGED',
          path: 'scope.customerReference',
        }),
      ]),
    );

    await expect(
      service.validate(principal, initiationId, { expectedVersion: 7 }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { expectedVersion: 7, currentVersion: 8 },
    });
  });

  it('rejects validation after the draft has been released', async () => {
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(
      completeDraft({
        state: 'RELEASED',
        releasedAt: '2026-08-30T22:15:00.000Z',
      }),
    );
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.validate(principal, initiationId, { expectedVersion: 8 }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Released build initiations cannot be validated.',
    });
    expect(store.getReferenceAvailability).not.toHaveBeenCalled();
  });

  it('reports unavailable active-program, team, and resolution-owner references', async () => {
    const store = makeStore();
    const unavailableOwnerId = '0190f000-0000-7000-8000-000000000022';
    const base = completeDraft();
    const unknown = {
      path: 'scope.customerReference' as const,
      reason: 'The synthetic customer reference is not assigned.',
      resolutionOwnerPersonId: unavailableOwnerId,
      resolutionPlan: 'Resolve before release.',
    };
    store.get = vi.fn().mockResolvedValue(
      completeDraft({
        sections: {
          ...base.sections,
          scope: { ...base.sections.scope, customerReference: null },
          reviewRelease: {
            reviewNotes: 'Synthetic unknown reviewed.',
            acknowledgedUnknownPaths: [unknown.path],
          },
        },
        explicitUnknowns: [unknown],
      }),
    );
    store.getReferenceAvailability = vi.fn().mockResolvedValue({
      programAvailable: false,
      availablePersonIds: [],
    });
    const service = new BuildInitiationsService(store, allowPolicy());

    const report = await service.validate(principal, initiationId, { expectedVersion: 8 });

    expect(store.getReferenceAvailability).toHaveBeenCalledWith({
      organizationId,
      programId,
      personIds: expect.arrayContaining([personId, unavailableOwnerId]),
    });
    expect(report.readyForRelease).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'REFERENCE_UNAVAILABLE', path: 'scope.programId' }),
        expect.objectContaining({
          code: 'TEAM_ASSIGNMENT_UNAVAILABLE',
          path: 'team.responsibleEngineerPersonId',
        }),
        expect.objectContaining({
          code: 'TEAM_ASSIGNMENT_UNAVAILABLE',
          path: 'team.approverPersonIds',
        }),
        expect.objectContaining({
          code: 'REFERENCE_UNAVAILABLE',
          path: 'explicitUnknowns.0.resolutionOwnerPersonId',
        }),
      ]),
    );
  });

  it('requires governed blank arrays to be filled or explicitly unknown', async () => {
    const store = makeStore();
    const base = completeDraft();
    const { process, product, quality } = base.sections;
    if (product === null || process === null || quality === null) {
      throw new Error('The complete BUILD-02 fixture requires product, process, and quality.');
    }
    const governedPaths = [
      'product.drawingReferences',
      'product.specificationReferences',
      'process.outsourcedOperations',
      'process.integrations',
      'quality.specialProcesses',
      'quality.inspectionRequirements',
      'quality.ndtRequirements',
      'quality.metrologyRequirements',
    ] as const;
    const blankSections = {
      ...base.sections,
      product: {
        ...product,
        drawingReferences: [],
        specificationReferences: [],
      },
      process: {
        ...process,
        outsourcedOperations: [],
        integrations: [],
      },
      quality: {
        ...quality,
        specialProcesses: [],
        inspectionRequirements: [],
        ndtRequirements: [],
        metrologyRequirements: [],
      },
    };
    store.get = vi.fn().mockResolvedValue(completeDraft({ sections: blankSections }));
    const service = new BuildInitiationsService(store, allowPolicy());

    const undeclared = await service.validate(principal, initiationId, { expectedVersion: 8 });
    for (const path of governedPaths) {
      expect(undeclared.issues).toContainEqual(
        expect.objectContaining({ code: 'UNKNOWN_NOT_DECLARED', path }),
      );
    }

    const explicitUnknowns = governedPaths.map((path) => ({
      path,
      reason: `Synthetic ${path} is not yet available.`,
      resolutionOwnerPersonId: null,
      resolutionPlan: 'Resolve under the controlled work plan.',
    }));
    store.get = vi.fn().mockResolvedValue(
      completeDraft({
        sections: {
          ...blankSections,
          reviewRelease: {
            reviewNotes: 'Governed blank arrays reviewed.',
            acknowledgedUnknownPaths: [...governedPaths],
          },
        },
        explicitUnknowns,
      }),
    );

    await expect(
      service.validate(principal, initiationId, { expectedVersion: 8 }),
    ).resolves.toMatchObject({ readyForRelease: true, issues: [] });
  });
});

describe('BUILD-02 atomic release orchestration', () => {
  it('derives tenant/actor/session, binds the fingerprint to actor plus canonical request, and replays exactly', async () => {
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(releasedDraft());
    const receipt = releaseReceipt();
    store.release = vi.fn().mockResolvedValue({ status: 'RELEASED', receipt });
    const service = new BuildInitiationsService(store, allowPolicy());

    const first = await service.release(
      principal,
      initiationId,
      releaseRequest,
      'build02:release:0001',
    );
    const replay = await service.release(
      principal,
      initiationId,
      releaseRequest,
      'build02:release:0001',
    );

    expect(first).toEqual(receipt);
    expect(replay).toEqual(receipt);
    expect(store.get).toHaveBeenCalledTimes(2);
    expect(store.get).toHaveBeenNthCalledWith(1, organizationId, initiationId);
    expect((store.release as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]).toBeLessThan(
      (store.get as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0] ?? 0,
    );
    expect(store.release).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        organizationId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        buildInitiationId: initiationId,
        idempotencyKey: 'build02:release:0001',
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        request: releaseRequest,
      }),
    );
    expect(store.release).toHaveBeenNthCalledWith(
      2,
      (store.release as ReturnType<typeof vi.fn>).mock.calls[0]?.[0],
    );
  });

  it('canonicalizes an uppercase UUID selector before release and exact replay', async () => {
    const canonicalId = '0190fabc-0000-7000-8000-000000000180';
    const uppercaseId = canonicalId.toUpperCase();
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(releasedDraft({ id: canonicalId }));
    const receipt = releaseReceipt({ buildInitiationId: canonicalId });
    store.release = vi.fn().mockResolvedValue({ status: 'RELEASED', receipt });
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.release(principal, uppercaseId, releaseRequest, 'build02:release:uppercase'),
    ).resolves.toEqual(receipt);
    await expect(
      service.release(principal, uppercaseId, releaseRequest, 'build02:release:uppercase'),
    ).resolves.toEqual(receipt);

    expect(store.get).toHaveBeenNthCalledWith(1, organizationId, canonicalId);
    expect(store.release).toHaveBeenNthCalledWith(
      2,
      (store.release as ReturnType<typeof vi.fn>).mock.calls[0]?.[0],
    );
    expect((store.release as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({
      buildInitiationId: canonicalId,
    });
  });

  it('changes release request identity when the server-derived actor changes', async () => {
    const alternatePersonId = '0190f000-0000-7000-8000-000000000022';
    const alternatePrincipal: AuthenticatedPrincipal = {
      ...principal,
      personId: alternatePersonId,
      sessionId: '0190f000-0000-7000-8000-000000000061',
    };
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(releasedDraft());
    store.release = vi
      .fn()
      .mockResolvedValueOnce({ status: 'RELEASED', receipt: releaseReceipt() })
      .mockResolvedValueOnce({
        status: 'RELEASED',
        receipt: releaseReceipt({ releasedByPersonId: alternatePersonId }),
      });
    const service = new BuildInitiationsService(store, allowPolicy());

    await service.release(principal, initiationId, releaseRequest, 'build02:release:0002');
    await service.release(alternatePrincipal, initiationId, releaseRequest, 'build02:release:0003');

    const calls = (store.release as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[0]?.[0].requestFingerprint).not.toBe(calls[1]?.[0].requestFingerprint);
    expect(calls[1]?.[0]).toMatchObject({
      organizationId,
      actorPersonId: alternatePersonId,
      actorSessionId: alternatePrincipal.sessionId,
    });
  });

  it('authorizes before parsing identifiers and never probes persistence for a denied caller', async () => {
    const store = makeStore();
    const engine = vi.fn((input: unknown) =>
      (input as { action: string }).action === 'build.initiation.release'
        ? { effect: 'DENY' as const, reason: 'role-required' }
        : { effect: 'ALLOW' as const },
    );
    const service = new BuildInitiationsService(store, allowPolicy(engine));

    await expect(service.release(principal, 'not-a-uuid', {}, '')).rejects.toMatchObject({
      status: 403,
    });
    expect(store.get).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();
  });

  it('maps not-found, lifecycle, concurrency, readiness, digest, and idempotency outcomes precisely', async () => {
    const store = makeStore();
    const notReadyDraft = completeDraft({
      sections: { ...completeDraft().sections, product: null },
    });
    const notReadyReport = evaluateBuildInitiationReadiness({
      draft: notReadyDraft,
      validatedByPersonId: personId,
      releaseAuthorized: true,
      referenceAvailability: { programAvailable: true, availablePersonIds: [personId] },
      hashCanonicalJson: (value) =>
        // The service passes the production canonical hasher; this focused mock
        // only needs a stable hex result for a not-ready store result fixture.
        value === undefined ? '0'.repeat(64) : '1'.repeat(64),
    });
    notReadyReport.draftDigestSha256 = releaseRequest.draftDigestSha256;
    const service = new BuildInitiationsService(store, allowPolicy());

    store.release = vi.fn().mockResolvedValueOnce({ status: 'NOT_FOUND' });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0010'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.release = vi.fn().mockResolvedValueOnce({ status: 'NOT_DRAFT' });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0011'),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { rejectionCode: 'NOT_DRAFT' } });

    store.release = vi.fn().mockResolvedValueOnce({ status: 'PROJECT_CONFLICT' });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:project-conflict'),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      statusCode: 409,
      details: { rejectionCode: 'PROJECT_NAME_CONFLICT' },
    });

    store.release = vi
      .fn()
      .mockResolvedValueOnce({ status: 'VERSION_CONFLICT', currentVersion: 9 });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0012'),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { expectedVersion: 8, currentVersion: 9 },
    });

    store.release = vi.fn().mockResolvedValueOnce({ status: 'NOT_READY', report: notReadyReport });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0013'),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      statusCode: 422,
      details: { rejectionCode: 'NOT_READY', report: notReadyReport },
    });

    store.release = vi.fn().mockResolvedValueOnce({
      status: 'NOT_READY',
      report: {
        ...notReadyReport,
        organizationId: '0190f000-0000-7000-8000-000000000002',
      },
    });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:not-ready-tenant'),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The persisted BUILD-02 readiness report is invalid.',
    });

    for (const digest of ['DRAFT', 'VALIDATION', 'ACKNOWLEDGED_UNKNOWNS'] as const) {
      store.release = vi.fn().mockResolvedValueOnce({ status: 'DIGEST_MISMATCH', digest });
      await expect(
        service.release(
          principal,
          initiationId,
          releaseRequest,
          `build02:release:digest:${digest}`,
        ),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
        statusCode: 422,
        details: { rejectionCode: 'DIGEST_MISMATCH', digest },
      });
    }

    store.release = vi.fn().mockResolvedValueOnce({ status: 'IDEMPOTENCY_MISMATCH' });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0014'),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

    store.release = vi.fn().mockResolvedValueOnce({ status: 'IDEMPOTENCY_INCOMPLETE' });
    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0015'),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { rejectionCode: 'IDEMPOTENCY_INCOMPLETE' },
    });
  });

  it.each([
    ['tenant', { organizationId: '0190f000-0000-7000-8000-000000000002' }],
    ['program', { programId: '0190f000-0000-7000-8000-000000000081' }],
    ['actor', { releasedByPersonId: '0190f000-0000-7000-8000-000000000022' }],
    ['initiation', { buildInitiationId: '0190f000-0000-7000-8000-000000000181' }],
    ['version', { releasedInitiationVersion: 8 }],
    ['draft digest', { draftDigestSha256: 'c'.repeat(64) }],
    ['validation digest', { validationDigestSha256: 'd'.repeat(64) }],
  ] as const)('fails closed on a mismatched persisted receipt %s', async (_label, override) => {
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(releasedDraft());
    store.release = vi.fn().mockResolvedValue({
      status: 'RELEASED',
      receipt: releaseReceipt(override),
    });
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0099'),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The persisted BUILD-02 release receipt is invalid.',
    });
  });

  it.each([
    ['persisted initiation lifecycle', { state: 'DRAFT' as const }],
    ['persisted initiation version', { version: 10 }],
    ['persisted initiation release timestamp', { releasedAt: '2026-08-30T22:15:00.001Z' }],
  ])('fails closed on a mismatched %s after release persistence', async (_label, override) => {
    const store = makeStore();
    store.get = vi.fn().mockResolvedValue(releasedDraft(override));
    store.release = vi.fn().mockResolvedValue({
      status: 'RELEASED',
      receipt: releaseReceipt(),
    });
    const service = new BuildInitiationsService(store, allowPolicy());

    await expect(
      service.release(principal, initiationId, releaseRequest, 'build02:release:0100'),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The persisted BUILD-02 release receipt is invalid.',
    });
    expect(store.get).toHaveBeenCalledWith(organizationId, initiationId);
  });
});
