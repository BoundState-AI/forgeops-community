// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  BuildInitiationDraftSchema,
  evaluateBuildInitiationReadiness,
  hashCanonicalJson,
  type BuildPlannedSource,
  type BuildInitiationStepUpdateRequest,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaBuildInitiationsStore } from './prisma-build-initiations.store';
import type {
  CreateBuildInitiationInput,
  ReleaseBuildInitiationInput,
  UpdateBuildInitiationStepInput,
} from './build-initiations.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const programId = '0190f000-0000-7000-8000-000000000080';
const replacementProgramId = '0190f000-0000-7000-8000-000000000081';
const buildInitiationId = '0190f000-0000-7000-8000-000000000180';
const actorPersonId = '0190f000-0000-7000-8000-000000000026';
const actorSessionId = '0190f000-0000-7000-8000-000000000060';
const now = new Date('2026-08-30T22:00:00.000Z');
const later = new Date('2026-08-30T22:05:00.000Z');

const scope = {
  programId,
  projectName: 'Synthetic BUILD-02 project',
  projectDescription: 'A fictional build-initiation persistence fixture.',
  customerReference: null,
  contractReference: 'SYN-CONTRACT-01',
  intendedUse: 'Synthetic contract verification only.',
  criticality: 'HIGH' as const,
};

const unknown = {
  path: 'scope.customerReference' as const,
  reason: 'The fictional customer reference has not been assigned.',
  resolutionOwnerPersonId: actorPersonId,
  resolutionPlan: 'Resolve before controlled release.',
};

const product = {
  partNumber: 'SYN-PN-001',
  revision: 'A',
  quantity: 2,
  serialLotStrategy: 'SERIALIZED' as const,
  material: 'Synthetic alloy',
  drawingReferences: ['SYN-DWG-001'],
  specificationReferences: ['SYN-SPEC-001'],
};

function sections(overrides: Record<string, unknown> = {}) {
  return {
    scope,
    product: null,
    controls: null,
    team: null,
    sources: null,
    process: null,
    quality: null,
    reviewRelease: null,
    ...overrides,
  };
}

function releaseSections(
  plannedSources: BuildPlannedSource[] = [
    {
      kind: 'DRAWING',
      title: 'Synthetic drawing',
      reference: 'SYN-DWG-001',
      notes: null,
    },
  ],
) {
  return sections({
    product,
    controls: {
      governanceClassification: 'SYNTHETIC',
      exportControlStatus: 'NOT_CONTROLLED',
      itarStatus: 'NOT_ITAR',
      qualityRegimes: ['Synthetic inspection'],
      retentionPolicy: 'Synthetic fixture retention.',
    },
    team: {
      responsibleEngineerPersonId: actorPersonId,
      qualityEngineerPersonId: actorPersonId,
      manufacturingEngineerPersonId: actorPersonId,
      materialsEngineerPersonId: actorPersonId,
      approverPersonIds: [actorPersonId],
      deputyPersonIds: [actorPersonId],
    },
    sources: { plannedSources },
    process: {
      routeSummary: 'Synthetic draft route.',
      coldSprayApplicability: 'NOT_APPLICABLE',
      equipmentFamilies: [],
      outsourcedOperations: ['Synthetic external review'],
      integrations: ['Synthetic evidence integration'],
    },
    quality: {
      acceptanceBasis: 'Synthetic acceptance basis.',
      specialProcesses: ['Synthetic process review'],
      inspectionRequirements: ['Synthetic dimensional inspection'],
      ndtRequirements: ['Synthetic visual examination'],
      metrologyRequirements: ['Synthetic calibrated measurement'],
      evidenceRequirements: ['Synthetic inspection record'],
    },
    reviewRelease: {
      reviewNotes: 'Synthetic release fixture.',
      acknowledgedUnknownPaths: ['scope.customerReference'],
    },
  });
}

function draftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: buildInitiationId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT' as const,
    currentStep: 'SCOPE' as const,
    version: 1,
    draftJson: sections(),
    explicitUnknownsJson: [unknown],
    createdByPersonId: actorPersonId,
    createdBySessionId: actorSessionId,
    updatedByPersonId: actorPersonId,
    updatedBySessionId: actorSessionId,
    createdAt: now,
    updatedAt: now,
    releasedAt: null,
    transactionId: 1n,
    ...overrides,
  };
}

function createInput(
  overrides: Partial<CreateBuildInitiationInput> = {},
): CreateBuildInitiationInput {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    buildInitiationId,
    idempotencyKey: 'build02:create:0001',
    requestFingerprint: 'a'.repeat(64),
    request: { scope, explicitUnknowns: [unknown] },
    ...overrides,
  };
}

function productUpdateInput(
  overrides: Partial<UpdateBuildInitiationStepInput> = {},
): UpdateBuildInitiationStepInput {
  const request: BuildInitiationStepUpdateRequest = {
    step: 'PRODUCT',
    expectedVersion: 1,
    currentStep: 'CONTROLS',
    explicitUnknowns: [unknown],
    data: product,
  };
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    buildInitiationId,
    idempotencyKey: 'build02:update:product:0001',
    requestFingerprint: 'b'.repeat(64),
    request,
    ...overrides,
  };
}

function scopeUpdateInput(): UpdateBuildInitiationStepInput {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    buildInitiationId,
    idempotencyKey: 'build02:update:scope:0001',
    requestFingerprint: 'c'.repeat(64),
    request: {
      step: 'SCOPE',
      expectedVersion: 1,
      currentStep: 'PRODUCT',
      explicitUnknowns: [unknown],
      data: { ...scope, programId: replacementProgramId },
    },
  };
}

interface HarnessOptions {
  existingIdempotency?: unknown;
  listRows?: unknown[];
  readRow?: unknown;
  authorityRows?: unknown[];
  revisionRow?: unknown;
  programRow?: unknown;
  personRows?: Array<{ id: string }>;
  releaseReceiptRows?: unknown[];
}

function harness(options: HarnessOptions = {}) {
  const initial = draftRow();
  const transaction = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi
      .fn()
      .mockResolvedValue(
        options.authorityRows ?? [
          { available: true, active: true, present: true, authorized: true },
        ],
      ),
    activityEvent: { create: vi.fn().mockResolvedValue({}) },
    idempotencyRecord: {
      findFirst: vi.fn().mockResolvedValue(options.existingIdempotency ?? null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    buildInitiation: {
      findMany: vi.fn().mockResolvedValue(options.listRows ?? [initial]),
      findFirst: vi
        .fn()
        .mockResolvedValue(options.readRow === undefined ? initial : options.readRow),
      create: vi.fn().mockResolvedValue(initial),
      update: vi.fn().mockResolvedValue(initial),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    buildInitiationRevision: {
      findFirst: vi.fn().mockResolvedValue(
        options.revisionRow ?? {
          ...(options.readRow === undefined ? initial : (options.readRow as object)),
          buildInitiationId,
        },
      ),
    },
  };
  const prisma = {
    buildInitiation: {
      findMany: vi.fn().mockResolvedValue(options.listRows ?? [initial]),
      findFirst: vi
        .fn()
        .mockResolvedValue(options.readRow === undefined ? initial : options.readRow),
    },
    program: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          options.programRow === undefined ? { id: programId } : options.programRow,
        ),
    },
    person: {
      findMany: vi.fn().mockResolvedValue(options.personRows ?? [{ id: actorPersonId }]),
    },
    $queryRaw: vi.fn().mockResolvedValue(options.releaseReceiptRows ?? []),
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue({}) } as unknown as AuditService;
  return {
    store: new PrismaBuildInitiationsStore(prisma, audit),
    prisma,
    transaction,
    audit,
  };
}

function sqlText(call: unknown[] | undefined): string {
  const query = call?.[0] as { strings?: readonly string[] } | undefined;
  return query?.strings?.join(' ') ?? '';
}

function releaseInput(
  overrides: Partial<ReleaseBuildInitiationInput['request']> = {},
): ReleaseBuildInitiationInput {
  return {
    organizationId,
    buildInitiationId,
    actorPersonId,
    actorSessionId,
    idempotencyKey: 'build02:release:0001',
    requestFingerprint: 'd'.repeat(64),
    request: {
      contractVersion: 1,
      expectedVersion: 8,
      draftDigestSha256: '0'.repeat(64),
      validationDigestSha256: '0'.repeat(64),
      acknowledgedUnknownPaths: ['scope.customerReference'],
      ...overrides,
    },
  };
}

function releaseHarness(
  options: {
    existingIdempotency?: unknown;
    state?: 'DRAFT' | 'RELEASED';
    plannedSources?: BuildPlannedSource[];
  } = {},
) {
  const locked = draftRow({
    state: options.state ?? 'DRAFT',
    currentStep: 'REVIEW_RELEASE',
    version: options.state === 'RELEASED' ? 9 : 8,
    draftJson: releaseSections(options.plannedSources),
    releasedAt: options.state === 'RELEASED' ? later : null,
  });
  const released = draftRow({
    state: 'RELEASED',
    currentStep: 'REVIEW_RELEASE',
    version: 9,
    draftJson: releaseSections(options.plannedSources),
    updatedAt: later,
    releasedAt: later,
  });
  const receipt = {
    contractVersion: 1,
    buildId: '0190f000-0000-7000-8000-000000000201',
    organizationId,
    programId,
    projectId: '0190f000-0000-7000-8000-000000000202',
    buildInitiationId,
    releasedInitiationVersion: 9,
    draftDigestSha256: '1'.repeat(64),
    validationDigestSha256: '2'.repeat(64),
    sourceSetId: '0190f000-0000-7000-8000-000000000203',
    tailoringEffortId: '0190f000-0000-7000-8000-000000000204',
    processAssuranceCaseId: '0190f000-0000-7000-8000-000000000205',
    workPlanId: '0190f000-0000-7000-8000-000000000206',
    travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000207',
    releasedByPersonId: actorPersonId,
    releasedAt: later,
  };
  const transaction = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockImplementation((query: { strings?: readonly string[] }) => {
      const sql = query.strings?.join(' ') ?? '';
      if (sql.includes('FROM "build_initiations" draft') && sql.includes('FOR UPDATE')) {
        return Promise.resolve([locked]);
      }
      if (sql.includes('FROM "programs" AS program'))
        return Promise.resolve([{ authorized: true }]);
      if (sql.includes('FROM "people" person') && sql.includes('ORDER BY person."person_id"')) {
        return Promise.resolve([{ personId: actorPersonId }]);
      }
      if (sql.includes('INSERT INTO "project_memberships"')) {
        return Promise.resolve([{ roleId: '0190f000-0000-7000-8000-000000000208' }]);
      }
      if (sql.includes('UPDATE "build_initiations"')) return Promise.resolve([released]);
      if (sql.includes('FROM "build_release_receipts" receipt')) return Promise.resolve([receipt]);
      return Promise.resolve([]);
    }),
    activityEvent: { create: vi.fn().mockResolvedValue({}) },
    idempotencyRecord: {
      findFirst: vi.fn().mockResolvedValue(options.existingIdempotency ?? null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue({}) } as unknown as AuditService;
  return {
    store: new PrismaBuildInitiationsStore(prisma, audit),
    prisma,
    transaction,
    audit,
    receipt,
  };
}

async function releaseDigests(plannedSources?: BuildPlannedSource[]): Promise<{
  draftDigestSha256: string;
  validationDigestSha256: string;
}> {
  const row = draftRow({
    currentStep: 'REVIEW_RELEASE',
    version: 8,
    draftJson: releaseSections(plannedSources),
  });
  const draft = BuildInitiationDraftSchema.parse({
    id: row.id,
    contractVersion: row.contractVersion,
    organizationId: row.organizationId,
    programId: row.programId,
    state: row.state,
    currentStep: row.currentStep,
    version: row.version,
    sections: row.draftJson,
    explicitUnknowns: row.explicitUnknownsJson,
    createdByPersonId: row.createdByPersonId,
    updatedByPersonId: row.updatedByPersonId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    releasedAt: null,
  });
  const report = evaluateBuildInitiationReadiness({
    draft,
    validatedByPersonId: actorPersonId,
    releaseAuthorized: true,
    referenceAvailability: { programAvailable: true, availablePersonIds: [actorPersonId] },
    hashCanonicalJson,
  });
  if (!report.readyForRelease) throw new Error('Expected the release fixture to be ready.');
  return {
    draftDigestSha256: report.draftDigestSha256,
    validationDigestSha256: report.validationDigestSha256,
  };
}

function revisionInsertCall(transaction: ReturnType<typeof harness>['transaction']): unknown[] {
  const call = transaction.$executeRaw.mock.calls.find((candidate) =>
    sqlText(candidate).includes('INSERT INTO "build_initiation_revisions"'),
  );
  expect(call).toBeDefined();
  if (!call) throw new Error('Expected an immutable BUILD-02 revision INSERT.');
  return call;
}

function expectExactRevisionInsert(transaction: ReturnType<typeof harness>['transaction']): void {
  const call = revisionInsertCall(transaction);
  const sql = sqlText(call);
  expect(sql).toContain('INSERT INTO "build_initiation_revisions"');
  expect(sql).toContain('FROM "build_initiations" AS draft');
  for (const column of [
    'organization_id',
    'build_initiation_id',
    'contract_version',
    'program_id',
    'state',
    'current_step',
    'version',
    'draft_json',
    'explicit_unknowns_json',
    'updated_by_person_id',
    'updated_by_session_id',
    'updated_at',
    'released_at',
    'transaction_id',
  ]) {
    expect(sql).toContain(`draft."${column}"`);
  }
  const values = (call[0] as { values?: readonly unknown[] }).values ?? [];
  expect(values).toEqual(expect.arrayContaining([organizationId, buildInitiationId]));
}

describe('BUILD-02 Prisma build initiation reads', () => {
  it('recovers an immutable receipt through an organization-and-initiation scoped query', async () => {
    const receiptRow = {
      contractVersion: 1,
      buildId: '0190f000-0000-7000-8000-000000000201',
      organizationId,
      programId,
      projectId: '0190f000-0000-7000-8000-000000000202',
      buildInitiationId,
      releasedInitiationVersion: 9,
      draftDigestSha256: '1'.repeat(64),
      validationDigestSha256: '2'.repeat(64),
      sourceSetId: '0190f000-0000-7000-8000-000000000203',
      tailoringEffortId: '0190f000-0000-7000-8000-000000000204',
      processAssuranceCaseId: '0190f000-0000-7000-8000-000000000205',
      workPlanId: '0190f000-0000-7000-8000-000000000206',
      travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000207',
      releasedByPersonId: actorPersonId,
      releasedAt: later,
    };
    const fixture = harness({ releaseReceiptRows: [receiptRow] });

    await expect(
      fixture.store.getReleaseReceipt(organizationId, buildInitiationId),
    ).resolves.toMatchObject({
      organizationId,
      buildInitiationId,
      releasedAt: later.toISOString(),
      bindings: { travelerDraftRevisionId: receiptRow.travelerDraftRevisionId },
    });
    const call = (fixture.prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0];
    expect((call?.[0] as { values?: readonly unknown[] }).values).toEqual([
      organizationId,
      buildInitiationId,
    ]);
  });

  it('lists and gets drafts only through organization-scoped queries and strict contract mapping', async () => {
    const fixture = harness();

    await expect(fixture.store.list(organizationId)).resolves.toEqual([
      expect.objectContaining({
        id: buildInitiationId,
        organizationId,
        programId,
        state: 'DRAFT',
        sections: sections(),
        explicitUnknowns: [unknown],
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      }),
    ]);
    await expect(fixture.store.get(organizationId, buildInitiationId)).resolves.toMatchObject({
      id: buildInitiationId,
      organizationId,
    });

    expect(fixture.prisma.buildInitiation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId }) }),
    );
    expect(fixture.prisma.buildInitiation.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: buildInitiationId, organizationId }),
    });
  });

  it('conceals a cross-tenant identifier and rejects malformed persisted JSON', async () => {
    const concealed = harness({ readRow: null });
    await expect(concealed.store.get(organizationId, buildInitiationId)).resolves.toBeNull();

    const malformed = harness({
      listRows: [
        draftRow({
          draftJson: sections({ scope: { ...scope, programId: replacementProgramId } }),
        }),
      ],
    });
    await expect(malformed.store.list(organizationId)).rejects.toThrow(
      /persisted program must match the scope section/iu,
    );
  });

  it('reports only active organization-scoped program and person references as available', async () => {
    const secondPersonId = '0190f000-0000-7000-8000-000000000027';
    const fixture = harness({ programRow: null, personRows: [{ id: actorPersonId }] });

    await expect(
      fixture.store.getReferenceAvailability({
        organizationId,
        programId,
        personIds: [secondPersonId, actorPersonId, secondPersonId],
      }),
    ).resolves.toEqual({
      programAvailable: false,
      availablePersonIds: [actorPersonId],
    });
    expect(fixture.prisma.program.findFirst).toHaveBeenCalledWith({
      where: { id: programId, organizationId, status: 'ACTIVE' },
      select: { id: true },
    });
    expect(fixture.prisma.person.findMany).toHaveBeenCalledWith({
      where: {
        id: { in: [actorPersonId, secondPersonId] },
        organizationId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
  });
});

describe('BUILD-02 Prisma build initiation creation', () => {
  it('creates the draft, audit event, and completed idempotency record in one transaction', async () => {
    const fixture = harness();

    await expect(fixture.store.create(createInput())).resolves.toMatchObject({
      id: buildInitiationId,
      organizationId,
      programId,
      version: 1,
      currentStep: 'SCOPE',
      sections: sections(),
      explicitUnknowns: [unknown],
    });

    expect(fixture.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(fixture.transaction.buildInitiation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: buildInitiationId,
        organizationId,
        programId,
        state: 'DRAFT',
        currentStep: 'SCOPE',
        version: 1,
        draftJson: sections(),
        explicitUnknownsJson: [unknown],
        createdByPersonId: actorPersonId,
        createdBySessionId: actorSessionId,
        updatedByPersonId: actorPersonId,
        updatedBySessionId: actorSessionId,
      }),
    });
    expect(fixture.audit.record).toHaveBeenCalledWith(
      fixture.transaction,
      expect.objectContaining({
        organizationId,
        actorPersonId,
        actorSessionId,
        action: 'build.initiation.created',
        objectType: 'BuildInitiation',
        objectId: buildInitiationId,
      }),
    );
    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }),
    );
    expectExactRevisionInsert(fixture.transaction);
  });

  it('fails closed before audit or idempotency completion when the exact revision source vanishes', async () => {
    const fixture = harness();
    fixture.transaction.$executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    await expect(fixture.store.create(createInput())).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The saved build initiation could not be captured as an immutable revision.',
    });
    expect(fixture.audit.record).not.toHaveBeenCalled();
    expect(fixture.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('requires an ACTIVE same-organization program, person, identity, and unexpired session', async () => {
    const fixture = harness({ authorityRows: [] });

    await expect(fixture.store.create(createInput())).resolves.toBeNull();
    expect(fixture.transaction.buildInitiation.create).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();

    const authoritySql = sqlText(fixture.transaction.$queryRaw.mock.calls[0]);
    expect(authoritySql).toContain('FROM "programs"');
    expect(authoritySql).toContain('JOIN "people"');
    expect(authoritySql).toContain('JOIN "auth_sessions"');
    expect(authoritySql).toContain('JOIN "auth_identities"');
    expect(authoritySql).toContain("'ACTIVE'");
    expect(authoritySql).toContain('"revoked_at" IS NULL');
    expect(authoritySql).toContain('"expires_at" > NOW()');
  });

  it('replays an exact completed request without a second mutation or audit', async () => {
    const fixture = harness({
      existingIdempotency: {
        requestFingerprint: 'a'.repeat(64),
        status: 'COMPLETED',
        resultRef: buildInitiationId,
        resultState: '1',
      },
    });

    await expect(fixture.store.create(createInput())).resolves.toMatchObject({
      id: buildInitiationId,
      version: 1,
    });
    expect(fixture.transaction.buildInitiation.create).not.toHaveBeenCalled();
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
  });

  it('rejects an idempotency key reused with a different fingerprint', async () => {
    const fixture = harness({
      existingIdempotency: {
        requestFingerprint: 'different',
        status: 'COMPLETED',
        resultRef: buildInitiationId,
        resultState: '1',
      },
    });

    await expect(fixture.store.create(createInput())).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(fixture.transaction.buildInitiation.create).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
  });
});

describe('BUILD-02 Prisma build initiation step updates', () => {
  it('uses an exact DRAFT/version CAS, preserves explicit unknowns, and audits the saved row', async () => {
    const updated = draftRow({
      currentStep: 'CONTROLS',
      version: 2,
      draftJson: sections({ product }),
      updatedAt: later,
    });
    const fixture = harness();
    fixture.transaction.buildInitiation.findFirst
      .mockResolvedValueOnce(draftRow())
      .mockResolvedValueOnce(updated);
    fixture.transaction.buildInitiation.update.mockResolvedValue(updated);

    await expect(fixture.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'UPDATED',
      draft: expect.objectContaining({
        id: buildInitiationId,
        version: 2,
        currentStep: 'CONTROLS',
        sections: sections({ product }),
        explicitUnknowns: [unknown],
      }),
    });

    const mutation =
      fixture.transaction.buildInitiation.updateMany.mock.calls[0]?.[0] ??
      fixture.transaction.buildInitiation.update.mock.calls[0]?.[0];
    expect(mutation).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          id: buildInitiationId,
          organizationId,
          state: 'DRAFT',
          version: 1,
        }),
        data: expect.objectContaining({
          version: 2,
          currentStep: 'CONTROLS',
          draftJson: sections({ product }),
          explicitUnknownsJson: [unknown],
          updatedByPersonId: actorPersonId,
          updatedBySessionId: actorSessionId,
        }),
      }),
    );
    expect(mutation.data).not.toHaveProperty('programId');
    expect(fixture.audit.record).toHaveBeenCalledWith(
      fixture.transaction,
      expect.objectContaining({
        organizationId,
        actorPersonId,
        actorSessionId,
        action: 'build.initiation.saved',
        objectType: 'BuildInitiation',
        objectId: buildInitiationId,
      }),
    );
    expectExactRevisionInsert(fixture.transaction);
  });

  it('fails closed for an Engineer because foundation mutations are PPM-only', async () => {
    const fixture = harness({ authorityRows: [] });

    await expect(fixture.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'NOT_FOUND',
    });
    expect(fixture.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();

    const authorityCall = fixture.transaction.$queryRaw.mock.calls.find((call) =>
      sqlText(call).includes('role."key" IN'),
    );
    expect(authorityCall).toBeDefined();
    const values = (authorityCall?.[0] as { values?: readonly unknown[] }).values ?? [];
    expect(values).toContain('PROGRAM_PROJECT_MANAGER');
    expect(values).not.toContain('ENGINEER');
    expect(values).not.toContain('QUALITY_ENGINEER');
    expect(values).not.toContain('MANUFACTURING_ENGINEER');
  });

  it('permits a same-tenant ACTIVE program change only through the SCOPE step', async () => {
    const replacementScope = { ...scope, programId: replacementProgramId };
    const updated = draftRow({
      programId: replacementProgramId,
      currentStep: 'PRODUCT',
      version: 2,
      draftJson: sections({ scope: replacementScope }),
      updatedAt: later,
    });
    const fixture = harness();
    fixture.transaction.buildInitiation.findFirst
      .mockResolvedValueOnce(draftRow())
      .mockResolvedValueOnce(updated);
    fixture.transaction.buildInitiation.update.mockResolvedValue(updated);

    await expect(fixture.store.updateStep(scopeUpdateInput())).resolves.toMatchObject({
      status: 'UPDATED',
      draft: { programId: replacementProgramId, version: 2 },
    });

    const mutation =
      fixture.transaction.buildInitiation.updateMany.mock.calls[0]?.[0] ??
      fixture.transaction.buildInitiation.update.mock.calls[0]?.[0];
    expect(mutation).toEqual(
      expect.objectContaining({
        data: expect.objectContaining({ programId: replacementProgramId }),
      }),
    );
    const authorityQueries = fixture.transaction.$queryRaw.mock.calls.map((call) => ({
      sql: sqlText(call),
      values: (call[0] as { values?: readonly unknown[] }).values ?? [],
    }));
    expect(
      authorityQueries.some(
        ({ sql, values }) =>
          sql.includes('FROM "programs"') && values.includes(replacementProgramId),
      ),
    ).toBe(true);
  });

  it('returns tenant-concealed, stale-version, and released-state outcomes without writing', async () => {
    const missing = harness({ readRow: null });
    await expect(missing.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'NOT_FOUND',
    });
    expect(missing.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(missing.audit.record).not.toHaveBeenCalled();

    const stale = harness({ readRow: draftRow({ version: 4 }) });
    await expect(stale.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'VERSION_CONFLICT',
      currentVersion: 4,
    });
    expect(stale.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(stale.audit.record).not.toHaveBeenCalled();

    const released = harness({
      readRow: draftRow({ state: 'RELEASED', version: 4, releasedAt: later }),
    });
    await expect(released.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'NOT_DRAFT',
    });
    expect(released.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(released.audit.record).not.toHaveBeenCalled();

    expect(missing.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
    expect(stale.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
    expect(released.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('maps a lost compare-and-swap race to the post-race tenant-safe state', async () => {
    const fixture = harness();
    fixture.transaction.buildInitiation.findFirst
      .mockResolvedValueOnce(draftRow())
      .mockResolvedValueOnce(draftRow({ version: 2 }));
    fixture.transaction.buildInitiation.updateMany.mockResolvedValue({ count: 0 });

    await expect(fixture.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'VERSION_CONFLICT',
      currentVersion: 2,
    });
    expect(fixture.audit.record).not.toHaveBeenCalled();
    expect(fixture.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('replays the original post-mutation row without rerunning the CAS or audit', async () => {
    const originalResult = draftRow({
      currentStep: 'CONTROLS',
      version: 2,
      draftJson: sections({ product }),
      updatedAt: later,
    });
    const fixture = harness({
      existingIdempotency: {
        requestFingerprint: 'b'.repeat(64),
        status: 'COMPLETED',
        resultRef: buildInitiationId,
        resultState: '2',
      },
      readRow: originalResult,
    });

    await expect(fixture.store.updateStep(productUpdateInput())).resolves.toEqual({
      status: 'UPDATED',
      draft: expect.objectContaining({
        id: buildInitiationId,
        version: 2,
        currentStep: 'CONTROLS',
        sections: sections({ product }),
      }),
    });
    expect(fixture.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(fixture.transaction.buildInitiation.update).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
  });

  it('rejects an update idempotency key reused with a different fingerprint', async () => {
    const fixture = harness({
      existingIdempotency: {
        requestFingerprint: 'different',
        status: 'COMPLETED',
        resultRef: buildInitiationId,
        resultState: '2',
      },
    });

    await expect(fixture.store.updateStep(productUpdateInput())).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(fixture.transaction.buildInitiation.updateMany).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
  });
});

describe('BUILD-02 Prisma atomic release persistence', () => {
  it('creates the project, common build, five governed draft roots, receipt, audits, and idempotency atomically', async () => {
    const digests = await releaseDigests();
    const fixture = releaseHarness();

    await expect(fixture.store.release(releaseInput(digests))).resolves.toMatchObject({
      status: 'RELEASED',
      replayed: false,
      receipt: {
        contractVersion: 1,
        organizationId,
        programId,
        buildInitiationId,
        releasedInitiationVersion: 9,
        draftDigestSha256: digests.draftDigestSha256,
        validationDigestSha256: digests.validationDigestSha256,
        releasedByPersonId: actorPersonId,
        bindings: {
          sourceSetId: expect.any(String),
          tailoringEffortId: expect.any(String),
          processAssuranceCaseId: expect.any(String),
          workPlanId: expect.any(String),
          travelerDraftRevisionId: expect.any(String),
        },
      },
    });

    const statements = fixture.transaction.$executeRaw.mock.calls.map((call) => sqlText(call));
    for (const table of [
      'projects',
      'builds',
      'build_source_sets',
      'build_source_set_entries',
      'tailoring_efforts',
      'process_assurance_cases',
      'work_plans',
      'traveler_definitions',
      'traveler_revisions',
      'build_release_receipts',
      'build_initiation_revisions',
    ]) {
      expect(statements.some((sql) => sql.includes(`INSERT INTO "${table}"`))).toBe(true);
    }
    expect(statements.join('\n')).not.toContain('requirement_sets');
    expect(statements.join('\n')).not.toContain('configuration_baselines');
    expect(statements.join('\n')).not.toContain('process_assurance_application_cases');
    expect(statements.join('\n')).not.toContain('traveler_revision_operations');
    const travelerDefinitionCall = fixture.transaction.$executeRaw.mock.calls.find((call) =>
      sqlText(call).includes('INSERT INTO "traveler_definitions"'),
    );
    if (!travelerDefinitionCall) throw new Error('Expected the traveler definition insert.');
    const travelerDefinitionQuery = travelerDefinitionCall[0] as { values?: readonly unknown[] };
    expect(travelerDefinitionQuery.values).toContainEqual(
      expect.stringMatching(/^BUILD-SYN-[0-9A-F-]{36}$/u),
    );
    expect(fixture.audit.record).toHaveBeenCalledWith(
      fixture.transaction,
      expect.objectContaining({
        action: 'build.initiation.released',
        objectType: 'BuildInitiation',
      }),
    );
    expect(fixture.audit.record).toHaveBeenCalledWith(
      fixture.transaction,
      expect.objectContaining({ action: 'build.release.created', objectType: 'Build' }),
    );
    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }),
    );
  });

  it('bulk inserts a maximum-size source set in one bounded release transaction', async () => {
    const plannedSources = Array.from({ length: 200 }, (_, index) => ({
      kind: index % 2 === 0 ? ('DRAWING' as const) : ('SPECIFICATION' as const),
      title: `Synthetic source ${String(index + 1)}`,
      reference: index % 3 === 0 ? null : `SYN-REF-${String(index + 1)}`,
      notes: index % 5 === 0 ? null : `Synthetic note ${String(index + 1)}`,
    }));
    const digests = await releaseDigests(plannedSources);
    const fixture = releaseHarness({ plannedSources });

    const result = await fixture.store.release(releaseInput(digests));
    expect(result.status).toBe('RELEASED');
    if (result.status !== 'RELEASED') throw new Error('Expected a successful bulk release.');

    const bulkCalls = fixture.transaction.$executeRaw.mock.calls.filter((call) =>
      sqlText(call).includes('INSERT INTO "build_source_set_entries"'),
    );
    expect(bulkCalls).toHaveLength(1);
    const bulkCall = bulkCalls[0];
    if (!bulkCall) throw new Error('Expected one bulk source-entry statement.');
    const query = bulkCall[0] as { strings?: readonly string[]; values?: readonly unknown[] };
    expect(query.strings?.join(' ')).toContain('FROM jsonb_to_recordset(');
    expect(query.strings?.join(' ')).toContain('ORDER BY entry.ordinal');
    expect(query.values).toEqual(
      expect.arrayContaining([
        organizationId,
        result.receipt.projectId,
        result.receipt.bindings.sourceSetId,
      ]),
    );

    const payload = query.values?.find(
      (value): value is string => typeof value === 'string' && value.startsWith('[{"entry_id"'),
    );
    if (!payload) throw new Error('Expected the parameterized source-entry JSON payload.');
    const rows = JSON.parse(payload) as Array<{
      ordinal: number;
      kind: string;
      title: string;
      reference: string | null;
      notes: string | null;
    }>;
    expect(rows).toHaveLength(200);
    expect(rows.map(({ ordinal }) => ordinal)).toEqual(
      Array.from({ length: 200 }, (_, index) => index + 1),
    );
    expect(rows[0]).toMatchObject({
      ordinal: 1,
      kind: 'DRAWING',
      title: 'Synthetic source 1',
      reference: null,
      notes: null,
    });
    expect(rows[199]).toMatchObject({
      ordinal: 200,
      kind: 'SPECIFICATION',
      title: 'Synthetic source 200',
      reference: 'SYN-REF-200',
      notes: 'Synthetic note 200',
    });
    expect(fixture.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
    });
  });

  it('returns the immutable exact replay before rejecting the now-released lifecycle', async () => {
    const fixture = releaseHarness({
      state: 'RELEASED',
      existingIdempotency: {
        requestFingerprint: 'd'.repeat(64),
        status: 'COMPLETED',
        resultRef: '0190f000-0000-7000-8000-000000000209',
        resultState: '9',
      },
    });

    await expect(fixture.store.release(releaseInput())).resolves.toEqual({
      status: 'RELEASED',
      replayed: true,
      receipt: {
        contractVersion: 1,
        buildId: fixture.receipt.buildId,
        organizationId,
        programId,
        projectId: fixture.receipt.projectId,
        buildInitiationId,
        releasedInitiationVersion: 9,
        draftDigestSha256: fixture.receipt.draftDigestSha256,
        validationDigestSha256: fixture.receipt.validationDigestSha256,
        releasedByPersonId: actorPersonId,
        releasedAt: later.toISOString(),
        bindings: {
          sourceSetId: fixture.receipt.sourceSetId,
          tailoringEffortId: fixture.receipt.tailoringEffortId,
          processAssuranceCaseId: fixture.receipt.processAssuranceCaseId,
          workPlanId: fixture.receipt.workPlanId,
          travelerDraftRevisionId: fixture.receipt.travelerDraftRevisionId,
        },
      },
    });
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
    expect(fixture.audit.record).not.toHaveBeenCalled();
  });

  it('fails closed on stale digest or inactive PPM context before any domain write', async () => {
    const digestFixture = releaseHarness();
    await expect(digestFixture.store.release(releaseInput())).resolves.toMatchObject({
      status: 'DIGEST_MISMATCH',
      digest: 'DRAFT',
    });
    expect(
      digestFixture.transaction.$executeRaw.mock.calls.some((call) =>
        sqlText(call).includes('INSERT INTO "projects"'),
      ),
    ).toBe(false);
    expect(digestFixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();

    const authorityFixture = releaseHarness();
    authorityFixture.transaction.$queryRaw.mockImplementation(
      (query: { strings?: readonly string[] }) => {
        const sql = query.strings?.join(' ') ?? '';
        if (sql.includes('FROM "build_initiations" draft') && sql.includes('FOR UPDATE')) {
          return Promise.resolve([
            draftRow({
              currentStep: 'REVIEW_RELEASE',
              version: 8,
              draftJson: releaseSections(),
            }),
          ]);
        }
        if (sql.includes('FROM "programs" AS program')) return Promise.resolve([]);
        return Promise.resolve([]);
      },
    );
    await expect(authorityFixture.store.release(releaseInput())).resolves.toEqual({
      status: 'NOT_FOUND',
    });
    expect(authorityFixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
    expect(authorityFixture.audit.record).not.toHaveBeenCalled();
  });
});
