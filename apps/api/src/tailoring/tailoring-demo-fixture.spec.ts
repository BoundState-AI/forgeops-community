// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import type { readFile as nodeReadFile } from 'node:fs/promises';

import {
  RequirementImportRowSchema,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type RequirementImportEnvelope,
  type RequirementImportResult,
} from '@forgeops/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';

const filesystem = vi.hoisted(() => ({
  readFile: vi.fn(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<{ readFile: typeof nodeReadFile }>();

  return {
    ...actual,
    readFile: filesystem.readFile,
  };
});

/*
 * This unit suite substitutes the existing import service only at its stable
 * boundary. The fixture owns the bytes-to-envelope handoff, lifecycle, and
 * setup records; TailoringService has its own exhaustive policy/import suite.
 * Keeping the substitute stateful lets this suite prove that a seed rerun
 * observes the service's already-imported answer rather than writing rows by
 * hand.
 */
vi.mock('./prisma-tailoring.store', () => ({
  PrismaTailoringStore: class FixturePrismaTailoringStore {
    constructor(
      readonly database: unknown,
      readonly audit: unknown,
    ) {}
  },
}));

vi.mock('./tailoring.service', () => ({
  TailoringService: class FixtureTailoringService {
    constructor(
      private readonly store: { database: unknown },
      _policy: unknown,
    ) {}

    async importRequirements(
      principal: AuthenticatedPrincipal,
      request: RequirementImportEnvelope,
    ): Promise<RequirementImportResult> {
      return importFromFixtureStore(this.store.database, principal, request);
    }
  },
}));

import {
  readSyntheticTailoringFixtureFile,
  SYNTHETIC_T2_TAILORING_FIXTURE,
  TailoringDemoFixtureService,
} from './tailoring-demo-fixture';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000090';

interface FakeDocument {
  id: string;
  organizationId: string;
  documentNumber: string;
  title: string;
}

interface FakeRevision {
  id: string;
  organizationId: string;
  documentId: string;
  revisionLabel: string;
  state: 'DRAFT' | 'UNDER_REVIEW' | 'APPROVED' | 'RELEASED';
  contentHashAlgorithm: string;
  contentHashDigest: string;
  externalReference: string | null;
  authoredByPersonId: string;
  releasedAt: Date | null;
  version: number;
}

interface FakeRequirement {
  id: string;
  sourceTag: string;
}

interface FakeRequirementSet {
  id: string;
  organizationId: string;
  documentRevisionId: string;
  sourceFileSha256: string;
  sourceFileName: string;
  requirementCount: number;
  requirements: FakeRequirement[];
}

interface FakeScheme {
  id: string;
  organizationId: string;
  projectId: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

interface FakeCode {
  id: string;
  organizationId: string;
  tailoringSchemeId: string;
  codeId: string;
  label: string;
  definition: string;
}

interface FakeScopeClaim {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string | null;
  sourceLabel: string | null;
  statement: string;
}

interface FakeAssessment {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  applicability: 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNDETERMINED';
  tailoringSchemeId: string;
  code: string;
  rationale: string;
  supersededAt: null;
}

interface FakeEvidenceLink {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  tailoringAssessmentId: string;
  artifactDocumentRevisionId: string;
  sourceLabel: string | null;
  summary: string;
}

interface CreateArgs {
  data: Record<string, unknown>;
}

interface UpdateArgs {
  where: { id: string };
  data: Record<string, unknown>;
}

interface FindArgs {
  where: Record<string, unknown>;
}

interface FindManyArgs {
  where: Record<string, unknown>;
}

interface ImportCall {
  principal: AuthenticatedPrincipal;
  request: RequirementImportEnvelope;
}

type ImportOverride = (
  database: FakeFixtureDatabase,
  principal: AuthenticatedPrincipal,
  request: RequirementImportEnvelope,
) => Promise<RequirementImportResult>;

let auditSequence = 1;
let importOverride: ImportOverride | null = null;
const importCalls: ImportCall[] = [];

function requiredString(data: Record<string, unknown>, field: string): string {
  const value = data[field];

  if (typeof value !== 'string') {
    throw new Error(`Fake database expected ${field} to be a string.`);
  }

  return value;
}

function nullableString(data: Record<string, unknown>, field: string): string | null {
  const value = data[field];

  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new Error(`Fake database expected ${field} to be a string or null.`);
  }

  return value;
}

function requiredBoolean(data: Record<string, unknown>, field: string): boolean {
  const value = data[field];

  if (typeof value !== 'boolean') {
    throw new Error(`Fake database expected ${field} to be a boolean.`);
  }

  return value;
}

function only<T>(values: readonly T[]): T {
  const value = values[0];

  if (value === undefined) {
    throw new Error('Expected exactly one fake row.');
  }

  return value;
}

function fixtureImportResult(
  request: RequirementImportEnvelope,
  overrides: Partial<RequirementImportResult> = {},
): RequirementImportResult {
  return {
    accepted: true,
    documentRevisionId: request.documentRevisionId,
    sourceFileSha256: request.sourceFileSha256,
    importedCount: request.rows.length,
    alreadyImported: false,
    problems: [],
    ...overrides,
  };
}

/**
 * A deliberately small, stateful Prisma facade. It models only the seed's
 * boundaries and makes each find/create visible to assertions. In particular,
 * a RELEASED state produces a release time as the database trigger does.
 */
class FakeFixtureDatabase {
  readonly documents: FakeDocument[] = [];
  readonly revisions: FakeRevision[] = [];
  readonly requirementSets: FakeRequirementSet[] = [];
  readonly schemes: FakeScheme[] = [];
  readonly codes: FakeCode[] = [];
  readonly scopeClaims: FakeScopeClaim[] = [];
  readonly assessments: FakeAssessment[] = [];
  readonly evidenceLinks: FakeEvidenceLink[] = [];
  readonly activityEvents: Record<string, unknown>[] = [];
  readonly transactions: number[] = [];
  readonly documentFindFirstCalls: FindArgs[] = [];
  readonly revisionFindFirstCalls: FindArgs[] = [];
  readonly revisionUpdateCalls: UpdateArgs[] = [];
  readonly requirementSetFindFirstCalls: FindArgs[] = [];
  readonly activeSchemeFindManyCalls: FindManyArgs[] = [];
  releasedLookupOverride: FakeRevision | null | undefined;
  revisionAuthorOverride: string | undefined;

  readonly document = {
    findFirst: async (
      args: FindArgs,
    ): Promise<(FakeDocument & { revisions: FakeRevision[] }) | null> => {
      this.documentFindFirstCalls.push(args);
      const document = this.documents[0];

      return document === undefined
        ? null
        : {
            ...document,
            revisions: this.revisions.filter((revision) => revision.documentId === document.id),
          };
    },
    create: async ({ data }: CreateArgs): Promise<FakeDocument> => {
      const document: FakeDocument = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        documentNumber: requiredString(data, 'documentNumber'),
        title: requiredString(data, 'title'),
      };
      this.documents.push(document);
      return document;
    },
  };

  readonly documentRevision = {
    create: async ({ data }: CreateArgs): Promise<FakeRevision> => {
      const revision: FakeRevision = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        documentId: requiredString(data, 'documentId'),
        revisionLabel: requiredString(data, 'revisionLabel'),
        state: requiredString(data, 'state') as FakeRevision['state'],
        contentHashAlgorithm: requiredString(data, 'contentHashAlgorithm'),
        contentHashDigest: requiredString(data, 'contentHashDigest'),
        externalReference: nullableString(data, 'externalReference'),
        authoredByPersonId:
          this.revisionAuthorOverride ?? requiredString(data, 'authoredByPersonId'),
        releasedAt: null,
        version: 1,
      };
      this.revisions.push(revision);
      return revision;
    },
    update: async ({ where, data }: UpdateArgs): Promise<FakeRevision> => {
      this.revisionUpdateCalls.push({ where, data });
      const revision = this.revisions.find((candidate) => candidate.id === where.id);

      if (revision === undefined) {
        throw new Error('Fake database could not update a missing revision.');
      }

      const state = requiredString(data, 'state') as FakeRevision['state'];
      revision.state = state;
      revision.version += 1;
      revision.releasedAt = state === 'RELEASED' ? new Date('2026-08-03T12:00:00.000Z') : null;
      return revision;
    },
    findFirst: async (args: FindArgs): Promise<FakeRevision | null> => {
      this.revisionFindFirstCalls.push(args);
      if (this.releasedLookupOverride !== undefined) {
        return this.releasedLookupOverride;
      }

      return this.revisions.find((revision) => revision.state === 'RELEASED') ?? null;
    },
  };

  readonly requirementSet = {
    findFirst: async (args: FindArgs): Promise<FakeRequirementSet | null> => {
      this.requirementSetFindFirstCalls.push(args);
      return this.requirementSets[0] ?? null;
    },
  };

  readonly tailoringScheme = {
    findMany: async (args: FindManyArgs): Promise<FakeScheme[]> => {
      this.activeSchemeFindManyCalls.push(args);
      return this.schemes.filter((scheme) => scheme.isActive);
    },
    create: async ({ data }: CreateArgs): Promise<FakeScheme> => {
      const scheme: FakeScheme = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        projectId: requiredString(data, 'projectId'),
        name: requiredString(data, 'name'),
        description: nullableString(data, 'description'),
        isActive: requiredBoolean(data, 'isActive'),
      };
      this.schemes.push(scheme);
      return scheme;
    },
  };

  readonly tailoringCode = {
    findMany: async ({ where }: FindManyArgs): Promise<FakeCode[]> => {
      const schemeId = requiredString(where, 'tailoringSchemeId');
      return this.codes.filter((code) => code.tailoringSchemeId === schemeId);
    },
    create: async ({ data }: CreateArgs): Promise<FakeCode> => {
      const code: FakeCode = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        tailoringSchemeId: requiredString(data, 'tailoringSchemeId'),
        codeId: requiredString(data, 'codeId'),
        label: requiredString(data, 'label'),
        definition: requiredString(data, 'definition'),
      };
      this.codes.push(code);
      return code;
    },
  };

  readonly projectScopeClaim = {
    findFirst: async ({ where }: FindArgs): Promise<FakeScopeClaim | null> => {
      const sourceLabel = nullableString(where, 'sourceLabel');
      const sourceRequirementId = nullableString(where, 'sourceRequirementId');
      return (
        this.scopeClaims.find(
          (claim) =>
            claim.sourceLabel === sourceLabel && claim.sourceRequirementId === sourceRequirementId,
        ) ?? null
      );
    },
    create: async ({ data }: CreateArgs): Promise<FakeScopeClaim> => {
      const claim: FakeScopeClaim = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        projectId: requiredString(data, 'projectId'),
        sourceRequirementId: nullableString(data, 'sourceRequirementId'),
        sourceLabel: nullableString(data, 'sourceLabel'),
        statement: requiredString(data, 'statement'),
      };
      this.scopeClaims.push(claim);
      return claim;
    },
  };

  readonly tailoringAssessment = {
    findFirst: async ({ where }: FindArgs): Promise<FakeAssessment | null> => {
      const projectId = requiredString(where, 'projectId');
      const sourceRequirementId = requiredString(where, 'sourceRequirementId');
      return (
        this.assessments.find(
          (assessment) =>
            assessment.projectId === projectId &&
            assessment.sourceRequirementId === sourceRequirementId &&
            assessment.supersededAt === null,
        ) ?? null
      );
    },
    create: async ({ data }: CreateArgs): Promise<FakeAssessment> => {
      const assessment: FakeAssessment = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        projectId: requiredString(data, 'projectId'),
        sourceRequirementId: requiredString(data, 'sourceRequirementId'),
        applicability: requiredString(data, 'applicability') as FakeAssessment['applicability'],
        tailoringSchemeId: requiredString(data, 'tailoringSchemeId'),
        code: requiredString(data, 'code'),
        rationale: requiredString(data, 'rationale'),
        supersededAt: null,
      };
      this.assessments.push(assessment);
      return assessment;
    },
  };

  readonly tailoringEvidenceLink = {
    findFirst: async ({ where }: FindArgs): Promise<FakeEvidenceLink | null> => {
      const sourceLabel = nullableString(where, 'sourceLabel');
      const sourceRequirementId = requiredString(where, 'sourceRequirementId');
      return (
        this.evidenceLinks.find(
          (link) =>
            link.sourceLabel === sourceLabel && link.sourceRequirementId === sourceRequirementId,
        ) ?? null
      );
    },
    create: async ({ data }: CreateArgs): Promise<FakeEvidenceLink> => {
      const link: FakeEvidenceLink = {
        id: requiredString(data, 'id'),
        organizationId: requiredString(data, 'organizationId'),
        projectId: requiredString(data, 'projectId'),
        sourceRequirementId: requiredString(data, 'sourceRequirementId'),
        tailoringAssessmentId: requiredString(data, 'tailoringAssessmentId'),
        artifactDocumentRevisionId: requiredString(data, 'artifactDocumentRevisionId'),
        sourceLabel: nullableString(data, 'sourceLabel'),
        summary: requiredString(data, 'summary'),
      };
      this.evidenceLinks.push(link);
      return link;
    },
  };

  readonly activityEvent = {
    create: async ({
      data,
    }: {
      data: Record<string, unknown>;
    }): Promise<Record<string, unknown>> => {
      this.activityEvents.push(data);
      return data;
    },
  };

  async $transaction<T>(callback: (transaction: this) => Promise<T>): Promise<T> {
    this.transactions.push(this.transactions.length + 1);
    return callback(this);
  }

  importRequirements(
    principal: AuthenticatedPrincipal,
    request: RequirementImportEnvelope,
  ): RequirementImportResult {
    const existing = this.requirementSets.find(
      (set) =>
        set.documentRevisionId === request.documentRevisionId &&
        set.sourceFileSha256 === request.sourceFileSha256,
    );

    if (existing !== undefined) {
      return fixtureImportResult(request, {
        importedCount: existing.requirementCount,
        alreadyImported: true,
      });
    }

    const requirements = request.rows.map((row, index) => ({
      id: `0190f000-0000-7000-8000-${String(index + 201).padStart(12, '0')}`,
      sourceTag: RequirementImportRowSchema.parse(row).sourceTag,
    }));
    this.requirementSets.push({
      id: '0190f000-0000-7000-8000-000000000181',
      organizationId: principal.organizationId,
      documentRevisionId: request.documentRevisionId,
      sourceFileSha256: request.sourceFileSha256,
      sourceFileName: request.sourceFileName,
      requirementCount: requirements.length,
      requirements,
    });

    return fixtureImportResult(request);
  }
}

function importFromFixtureStore(
  database: unknown,
  principal: AuthenticatedPrincipal,
  request: RequirementImportEnvelope,
): Promise<RequirementImportResult> {
  if (!(database instanceof FakeFixtureDatabase)) {
    return Promise.reject(new Error('Fixture import received an unexpected store.'));
  }

  importCalls.push({ principal, request });

  return importOverride === null
    ? Promise.resolve(database.importRequirements(principal, request))
    : importOverride(database, principal, request);
}

function createService(): { database: FakeFixtureDatabase; service: TailoringDemoFixtureService } {
  const database = new FakeFixtureDatabase();
  const audit = new AuditService(
    () => new Date('2026-08-03T12:00:00.000Z'),
    () => `0190f000-0000-7000-8000-${String(auditSequence++).padStart(12, '0')}`,
  );

  return {
    database,
    service: new TailoringDemoFixtureService(database as unknown as PrismaService, audit),
  };
}

function actionNames(database: FakeFixtureDatabase): string[] {
  return database.activityEvents.map((event) => requiredString(event, 'action'));
}

function actionDetails(database: FakeFixtureDatabase): Array<{
  action: string;
  details: unknown;
}> {
  return database.activityEvents.map((event) => ({
    action: requiredString(event, 'action'),
    details: event.details,
  }));
}

function expectUuidV7(value: string): void {
  expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
}

beforeEach(async () => {
  const realFilesystem = await vi.importActual<{ readFile: typeof nodeReadFile }>(
    'node:fs/promises',
  );
  filesystem.readFile.mockImplementation(realFilesystem.readFile as never);
  auditSequence = 1;
  importOverride = null;
  importCalls.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  filesystem.readFile.mockReset();
});

describe('T2: synthetic tailoring operational fixture bytes', () => {
  it('derives its import rows and SHA-256 from one exact JSON byte stream', async () => {
    const fixture = await readSyntheticTailoringFixtureFile();
    const rows = fixture.rows.map((row) => RequirementImportRowSchema.parse(row));

    expect(fixture.sourceFileSha256).toBe(createHash('sha256').update(fixture.bytes).digest('hex'));
    expect(rows.map((row) => row.sourceTag)).toEqual([
      'SYN-T2-001',
      'SYN-T2-002',
      'SYN-T2-003',
      'SYN-M2-3-001',
      'SYN-M2-3-001(a)',
      'SYN-M2-3-001(b)',
    ]);
    expect(
      rows.find((row) => row.sourceTag === SYNTHETIC_T2_TAILORING_FIXTURE.smokeSourceTag),
    ).toMatchObject({
      sourceModality: 'shall',
      page: 1,
      section: '1.1',
    });
  });

  it('fails closed when its exact byte stream is not JSON', async () => {
    filesystem.readFile.mockResolvedValueOnce(Buffer.from('{not-json'));

    await expect(readSyntheticTailoringFixtureFile()).rejects.toThrow(
      'The synthetic T2 tailoring fixture is not valid JSON.',
    );
  });

  it.each([
    ['a primitive', JSON.stringify('not-an-object')],
    ['null', 'null'],
    ['an object without rows', JSON.stringify({ fixture: 'synthetic-t2' })],
    ['an empty rows array', JSON.stringify({ rows: [] })],
  ])('fails closed when the fixture contains %s', async (_label, payload) => {
    filesystem.readFile.mockResolvedValueOnce(Buffer.from(payload));

    await expect(readSyntheticTailoringFixtureFile()).rejects.toThrow(
      'The synthetic T2 tailoring fixture does not contain import rows.',
    );
  });

  it('surfaces a filesystem read failure instead of treating it as an empty corpus', async () => {
    filesystem.readFile.mockRejectedValueOnce(new Error('fixture storage unavailable'));

    await expect(readSyntheticTailoringFixtureFile()).rejects.toThrow(
      'fixture storage unavailable',
    );
  });
});

describe('T2: synthetic tailoring operational fixture lifecycle', () => {
  it('builds a released source, imports byte-derived rows, and creates auditable context', async () => {
    const { database, service } = createService();
    const fixture = await readSyntheticTailoringFixtureFile();

    await service.seed();

    const document = only(database.documents);
    const revision = only(database.revisions);
    const requirementSet = only(database.requirementSets);
    const scheme = only(database.schemes);

    expect(document).toMatchObject({
      organizationId: ORGANIZATION_ID,
      documentNumber: SYNTHETIC_T2_TAILORING_FIXTURE.documentNumber,
      title: SYNTHETIC_T2_TAILORING_FIXTURE.documentTitle,
    });
    expect(revision).toMatchObject({
      organizationId: ORGANIZATION_ID,
      documentId: document.id,
      revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel,
      state: 'RELEASED',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: fixture.sourceFileSha256,
      externalReference: SYNTHETIC_T2_TAILORING_FIXTURE.sourceExternalReference,
      version: 4,
    });
    expect(revision.releasedAt).not.toBeNull();
    expect(database.documentFindFirstCalls).toEqual([
      {
        where: {
          organizationId: ORGANIZATION_ID,
          documentNumber: SYNTHETIC_T2_TAILORING_FIXTURE.documentNumber,
        },
        include: {
          revisions: {
            where: { revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel },
          },
        },
      },
    ]);
    expect(database.revisionFindFirstCalls).toEqual([
      {
        where: {
          organizationId: ORGANIZATION_ID,
          revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel,
          document: { documentNumber: SYNTHETIC_T2_TAILORING_FIXTURE.documentNumber },
          state: 'RELEASED',
        },
        select: { id: true, releasedAt: true, contentHashDigest: true },
      },
    ]);
    expect(database.requirementSetFindFirstCalls).toEqual([
      {
        where: {
          organizationId: ORGANIZATION_ID,
          documentRevisionId: revision.id,
          sourceFileSha256: fixture.sourceFileSha256,
        },
        include: {
          requirements: { orderBy: { ordinal: 'asc' } },
        },
      },
    ]);
    expect(database.activeSchemeFindManyCalls).toEqual([
      {
        where: {
          organizationId: ORGANIZATION_ID,
          projectId: PROJECT_ID,
          isActive: true,
        },
      },
    ]);
    expect(database.revisionUpdateCalls).toEqual([
      {
        where: { id: revision.id },
        data: { state: 'UNDER_REVIEW', version: { increment: 1 } },
      },
      {
        where: { id: revision.id },
        data: { state: 'APPROVED', version: { increment: 1 } },
      },
      {
        where: { id: revision.id },
        data: { state: 'RELEASED', version: { increment: 1 } },
      },
    ]);
    expect(importCalls).toHaveLength(1);
    expect(importCalls[0]).toMatchObject({
      principal: {
        organizationId: ORGANIZATION_ID,
        roleKeys: ['QUALITY_ENGINEER'],
        expiresAt: '2030-01-01T00:00:00.000Z',
      },
      request: {
        documentRevisionId: revision.id,
        sourceFileSha256: fixture.sourceFileSha256,
        sourceFileName: SYNTHETIC_T2_TAILORING_FIXTURE.sourceFileName,
      },
    });
    expect(importCalls[0]?.request.rows).toEqual([...fixture.rows]);
    expect(requirementSet).toMatchObject({
      organizationId: ORGANIZATION_ID,
      documentRevisionId: revision.id,
      sourceFileSha256: fixture.sourceFileSha256,
      requirementCount: fixture.rows.length,
    });
    expect(requirementSet.requirements.map((requirement) => requirement.sourceTag)).toEqual([
      'SYN-T2-001',
      'SYN-T2-002',
      'SYN-T2-003',
      'SYN-M2-3-001',
      'SYN-M2-3-001(a)',
      'SYN-M2-3-001(b)',
    ]);
    expect(scheme).toMatchObject({
      organizationId: ORGANIZATION_ID,
      projectId: PROJECT_ID,
      name: SYNTHETIC_T2_TAILORING_FIXTURE.schemeName,
      description: SYNTHETIC_T2_TAILORING_FIXTURE.schemeDescription,
      isActive: true,
    });
    expect(database.codes.map((code) => [code.codeId, code.label, code.definition])).toEqual(
      SYNTHETIC_T2_TAILORING_FIXTURE.codes.map((code) => [
        code.codeId,
        code.label,
        code.definition,
      ]),
    );
    for (const createdId of [
      document.id,
      revision.id,
      scheme.id,
      ...database.codes.map((code) => code.id),
      ...database.scopeClaims.map((claim) => claim.id),
      ...database.assessments.map((assessment) => assessment.id),
      ...database.evidenceLinks.map((link) => link.id),
    ]) {
      expectUuidV7(createdId);
    }
    expect(database.scopeClaims).toEqual([
      expect.objectContaining({
        sourceRequirementId: null,
        sourceLabel: SYNTHETIC_T2_TAILORING_FIXTURE.scopeSourceLabel,
        statement:
          'This project is an obviously fictional bench demonstrator with no controlled data, external customer, or production release.',
      }),
      expect.objectContaining({
        sourceRequirementId: requirementSet.requirements[0]?.id,
        sourceLabel: SYNTHETIC_T2_TAILORING_FIXTURE.requirementScopeSourceLabel,
        statement:
          'The dated calibration note in this synthetic demonstration is reviewed only inside the fictional project boundary.',
      }),
    ]);
    expect(database.evidenceLinks).toEqual([
      expect.objectContaining({
        sourceRequirementId: requirementSet.requirements[1]?.id,
        tailoringAssessmentId: database.assessments[0]?.id,
        artifactDocumentRevisionId: revision.id,
        sourceLabel: SYNTHETIC_T2_TAILORING_FIXTURE.evidenceSourceLabel,
        summary:
          'Synthetic fixture evidence: the released synthetic source revision is retained as a stable artifact reference for the baseline assessment.',
      }),
    ]);
    expect(database.assessments).toEqual([
      expect.objectContaining({
        sourceRequirementId: requirementSet.requirements[1]?.id,
        tailoringSchemeId: scheme.id,
        code: 'APPLY_AS_WRITTEN',
        rationale: SYNTHETIC_T2_TAILORING_FIXTURE.evidenceAssessmentRationale,
      }),
    ]);
    expect(actionNames(database)).toEqual([
      'tailoring.demo.source_document.create',
      'tailoring.demo.source_revision.create',
      'tailoring.demo.source_revision.transition',
      'tailoring.demo.source_revision.transition',
      'tailoring.demo.source_revision.transition',
      'tailoring.demo.scheme.create',
      'tailoring.demo.scope_claim.create',
      'tailoring.demo.scope_claim.create',
      'tailoring.demo.assessment.create',
      'tailoring.demo.evidence_link.create',
    ]);
    expect(actionDetails(database)).toEqual([
      {
        action: 'tailoring.demo.source_document.create',
        details: { fixture: 'synthetic-t2' },
      },
      {
        action: 'tailoring.demo.source_revision.create',
        details: { fixture: 'synthetic-t2', state: 'DRAFT' },
      },
      {
        action: 'tailoring.demo.source_revision.transition',
        details: { fixture: 'synthetic-t2', from: 'DRAFT', to: 'UNDER_REVIEW' },
      },
      {
        action: 'tailoring.demo.source_revision.transition',
        details: { fixture: 'synthetic-t2', from: 'UNDER_REVIEW', to: 'APPROVED' },
      },
      {
        action: 'tailoring.demo.source_revision.transition',
        details: { fixture: 'synthetic-t2', from: 'APPROVED', to: 'RELEASED' },
      },
      {
        action: 'tailoring.demo.scheme.create',
        details: {
          fixture: 'synthetic-t2',
          codeIds: SYNTHETIC_T2_TAILORING_FIXTURE.codes.map((code) => code.codeId),
        },
      },
      {
        action: 'tailoring.demo.scope_claim.create',
        details: { fixture: 'synthetic-t2', sourceRequirementId: null },
      },
      {
        action: 'tailoring.demo.scope_claim.create',
        details: {
          fixture: 'synthetic-t2',
          sourceRequirementId: requirementSet.requirements[0]?.id,
        },
      },
      {
        action: 'tailoring.demo.assessment.create',
        details: {
          fixture: 'synthetic-t2',
          projectId: PROJECT_ID,
          sourceRequirementId: requirementSet.requirements[1]?.id,
          tailoringSchemeId: scheme.id,
          code: 'APPLY_AS_WRITTEN',
        },
      },
      {
        action: 'tailoring.demo.evidence_link.create',
        details: {
          fixture: 'synthetic-t2',
          sourceRequirementId: requirementSet.requirements[1]?.id,
          tailoringAssessmentId: database.assessments[0]?.id,
          artifactDocumentRevisionId: revision.id,
        },
      },
    ]);
  });

  it('is idempotent: its second run verifies immutable fixture records without duplicating them', async () => {
    const { database, service } = createService();

    await service.seed();
    const before = {
      documents: database.documents.length,
      revisions: database.revisions.length,
      requirementSets: database.requirementSets.length,
      schemes: database.schemes.length,
      codes: database.codes.length,
      scopeClaims: database.scopeClaims.length,
      assessments: database.assessments.length,
      evidenceLinks: database.evidenceLinks.length,
      activityEvents: database.activityEvents.length,
    };

    await service.seed();

    expect(importCalls).toHaveLength(2);
    expect(importCalls[1]?.request).toEqual(importCalls[0]?.request);
    expect({
      documents: database.documents.length,
      revisions: database.revisions.length,
      requirementSets: database.requirementSets.length,
      schemes: database.schemes.length,
      codes: database.codes.length,
      scopeClaims: database.scopeClaims.length,
      assessments: database.assessments.length,
      evidenceLinks: database.evidenceLinks.length,
      activityEvents: database.activityEvents.length,
    }).toEqual(before);
    expect(database.transactions).toHaveLength(6);
  });

  it('refuses an import service response that is not accepted before it creates context', async () => {
    const { database, service } = createService();
    importOverride = async (_database, _principal, request) =>
      fixtureImportResult(request, {
        accepted: false,
        problems: [
          {
            rowNumber: 1,
            sourceTag: null,
            problem: 'MISSING_SOURCE_TAG',
            detail: 'rejected',
          },
        ],
      });

    await expect(service.seed()).rejects.toThrow(
      'the byte-derived requirement import was refused.',
    );

    expect(database.requirementSets).toEqual([]);
    expect(database.schemes).toEqual([]);
    expect(database.scopeClaims).toEqual([]);
    expect(database.assessments).toEqual([]);
    expect(database.evidenceLinks).toEqual([]);
  });

  it('fails closed when an accepted import has no persisted requirement set', async () => {
    const { database, service } = createService();
    importOverride = async (_database, _principal, request) => fixtureImportResult(request);

    await expect(service.seed()).rejects.toThrow(
      'the service import returned without a requirement set.',
    );

    expect(database.schemes).toEqual([]);
  });

  it('fails closed when an accepted import count differs from its exact byte stream', async () => {
    const { database, service } = createService();
    importOverride = async (store, principal, request) => {
      const result = store.importRequirements(principal, request);
      only(store.requirementSets).requirements.pop();
      return result;
    };

    await expect(service.seed()).rejects.toThrow(
      'the imported requirement count does not match the fixture bytes.',
    );

    expect(database.schemes).toEqual([]);
  });

  it('fails closed when an accepted import omits the browser smoke requirement', async () => {
    const { database, service } = createService();
    importOverride = async (store, principal, request) => {
      const result = store.importRequirements(principal, request);
      const requirementSet = only(store.requirementSets);
      requirementSet.requirements = requirementSet.requirements.map((requirement) => ({
        ...requirement,
        sourceTag:
          requirement.sourceTag === SYNTHETIC_T2_TAILORING_FIXTURE.smokeSourceTag
            ? 'SYN-T2-REPLACED'
            : requirement.sourceTag,
      }));
      return result;
    };

    await expect(service.seed()).rejects.toThrow('the smoke-test requirement is missing.');

    expect(database.schemes).toEqual([]);
  });

  it('fails closed when an accepted import omits the artifact-bound evidence requirement', async () => {
    const { database, service } = createService();
    importOverride = async (store, principal, request) => {
      const result = store.importRequirements(principal, request);
      const requirementSet = only(store.requirementSets);
      requirementSet.requirements = requirementSet.requirements.map((requirement) => ({
        ...requirement,
        sourceTag:
          requirement.sourceTag === SYNTHETIC_T2_TAILORING_FIXTURE.evidenceSourceTag
            ? 'SYN-T2-EVIDENCE-REPLACED'
            : requirement.sourceTag,
      }));
      return result;
    };

    await expect(service.seed()).rejects.toThrow(
      'Synthetic T2 tailoring fixture conflict: the evidence fixture requirement is missing.',
    );

    expect(database.schemes).toEqual([]);
    expect(database.assessments).toEqual([]);
    expect(database.evidenceLinks).toEqual([]);
  });
});

describe('T2: synthetic tailoring operational fixture conflict guards', () => {
  it.each([
    [
      'a different document title',
      (database: FakeFixtureDatabase) => {
        only(database.documents).title = 'Unexpected title';
      },
      'the source document title differs from the seeded fixture.',
    ],
    [
      'a missing seeded revision',
      (database: FakeFixtureDatabase) => {
        database.revisions.length = 0;
      },
      'the source document has no seeded revision.',
    ],
    [
      'a draft revision',
      (database: FakeFixtureDatabase) => {
        only(database.revisions).state = 'DRAFT';
      },
      'the seeded source revision is not the expected released byte-derived revision.',
    ],
    [
      'a wrong hash',
      (database: FakeFixtureDatabase) => {
        only(database.revisions).contentHashDigest = 'f'.repeat(64);
      },
      'the seeded source revision is not the expected released byte-derived revision.',
    ],
    [
      'a different hash algorithm',
      (database: FakeFixtureDatabase) => {
        only(database.revisions).contentHashAlgorithm = 'SHA-1';
      },
      'the seeded source revision is not the expected released byte-derived revision.',
    ],
    [
      'a different external reference',
      (database: FakeFixtureDatabase) => {
        only(database.revisions).externalReference = 'synthetic://unexpected';
      },
      'the seeded source revision is not the expected released byte-derived revision.',
    ],
    [
      'a release without a release timestamp',
      (database: FakeFixtureDatabase) => {
        only(database.revisions).releasedAt = null;
      },
      'the seeded source revision is not the expected released byte-derived revision.',
    ],
  ])('refuses to overwrite %s', async (_label, mutate, expectedMessage) => {
    const { database, service } = createService();
    await service.seed();
    mutate(database);

    await expect(service.seed()).rejects.toThrow(expectedMessage);

    expect(importCalls).toHaveLength(1);
  });

  it.each([
    ['no released revision', null],
    [
      'a revision with no release timestamp',
      {
        id: '0190f000-0000-7000-8000-000000000191',
        organizationId: ORGANIZATION_ID,
        documentId: '0190f000-0000-7000-8000-000000000192',
        revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel,
        state: 'RELEASED' as const,
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'a'.repeat(64),
        externalReference: SYNTHETIC_T2_TAILORING_FIXTURE.sourceExternalReference,
        authoredByPersonId: '0190f000-0000-7000-8000-000000000193',
        releasedAt: null,
        version: 4,
      },
    ],
    [
      'a revision with a different digest',
      {
        id: '0190f000-0000-7000-8000-000000000194',
        organizationId: ORGANIZATION_ID,
        documentId: '0190f000-0000-7000-8000-000000000195',
        revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel,
        state: 'RELEASED' as const,
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'f'.repeat(64),
        externalReference: SYNTHETIC_T2_TAILORING_FIXTURE.sourceExternalReference,
        authoredByPersonId: '0190f000-0000-7000-8000-000000000196',
        releasedAt: new Date('2026-08-03T12:00:00.000Z'),
        version: 4,
      },
    ],
  ])(
    'refuses a newly-created source with %s after its lifecycle transaction',
    async (_label, lookup) => {
      const { database, service } = createService();
      database.releasedLookupOverride = lookup;

      await expect(service.seed()).rejects.toThrow(
        'the source revision was not released with the byte-derived hash.',
      );

      expect(importCalls).toEqual([]);
      expect(database.schemes).toEqual([]);
    },
  );

  it('refuses a policy-denied lifecycle transition rather than persisting it', async () => {
    const { database, service } = createService();
    database.revisionAuthorOverride = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;

    await expect(service.seed()).rejects.toThrow(
      'the UNDER_REVIEW -> APPROVED fixture transition was not authorized.',
    );

    expect(only(database.revisions)).toMatchObject({ state: 'UNDER_REVIEW', version: 2 });
    expect(database.revisionUpdateCalls).toHaveLength(1);
    expect(importCalls).toEqual([]);
  });

  it('requires a release timestamp even when the queried revision has the exact fixture digest', async () => {
    const { database, service } = createService();
    const fixture = await readSyntheticTailoringFixtureFile();
    database.releasedLookupOverride = {
      id: '0190f000-0000-7000-8000-000000000198',
      organizationId: ORGANIZATION_ID,
      documentId: '0190f000-0000-7000-8000-000000000199',
      revisionLabel: SYNTHETIC_T2_TAILORING_FIXTURE.revisionLabel,
      state: 'RELEASED',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: fixture.sourceFileSha256,
      externalReference: SYNTHETIC_T2_TAILORING_FIXTURE.sourceExternalReference,
      authoredByPersonId: '0190f000-0000-7000-8000-0000000001a0',
      releasedAt: null,
      version: 4,
    };

    await expect(service.seed()).rejects.toThrow(
      'the source revision was not released with the byte-derived hash.',
    );

    expect(importCalls).toEqual([]);
    expect(database.schemes).toEqual([]);
  });

  it('refuses another active scheme instead of silently making the fixture authoritative', async () => {
    const { database, service } = createService();
    await service.seed();
    database.schemes[0] = {
      id: '0190f000-0000-7000-8000-000000000197',
      organizationId: ORGANIZATION_ID,
      projectId: PROJECT_ID,
      name: 'Unrelated active scheme',
      description: 'not the fixture',
      isActive: true,
    };

    await expect(service.seed()).rejects.toThrow(
      'another active scheme already exists for the synthetic project.',
    );
  });

  it.each([
    [
      'a different scheme description',
      (database: FakeFixtureDatabase) => {
        only(database.schemes).description = 'unexpected description';
      },
      'the active fixture scheme has a different description.',
    ],
    [
      'a missing code',
      (database: FakeFixtureDatabase) => {
        database.codes.pop();
      },
      'the fixture tailoring code NOT_APPLICABLE_TO_SYNTHETIC_SCOPE differs from the expected definition.',
    ],
    [
      'a code with a different label',
      (database: FakeFixtureDatabase) => {
        only(database.codes).label = 'Unexpected label';
      },
      'the fixture tailoring code APPLY_AS_WRITTEN differs from the expected definition.',
    ],
    [
      'a code with a different definition',
      (database: FakeFixtureDatabase) => {
        only(database.codes).definition = 'Unexpected definition';
      },
      'the fixture tailoring code APPLY_AS_WRITTEN differs from the expected definition.',
    ],
    [
      'a project-wide scope claim with a different statement',
      (database: FakeFixtureDatabase) => {
        only(database.scopeClaims).statement = 'Unexpected scope';
      },
      `scope claim ${SYNTHETIC_T2_TAILORING_FIXTURE.scopeSourceLabel} differs.`,
    ],
    [
      'a baseline evidence assessment under a retired scheme',
      (database: FakeFixtureDatabase) => {
        const retiredScheme: FakeScheme = {
          id: '0190f000-0000-7000-8000-0000000002a1',
          organizationId: ORGANIZATION_ID,
          projectId: PROJECT_ID,
          name: 'Retired synthetic tailoring scheme',
          description: 'A historic scheme retained solely for its already-adjudicated assessments.',
          isActive: false,
        };
        database.schemes.push(retiredScheme);
        database.codes.push({
          id: '0190f000-0000-7000-8000-0000000002a2',
          organizationId: ORGANIZATION_ID,
          tailoringSchemeId: retiredScheme.id,
          codeId: 'APPLY_AS_WRITTEN',
          label: 'Apply as written',
          definition:
            'The historic synthetic requirement applied without changing its source wording.',
        });
        only(database.assessments).tailoringSchemeId = retiredScheme.id;
      },
      'the baseline evidence assessment differs from the expected fixture decision.',
    ],
    [
      'a baseline evidence assessment with a different in-vocabulary code',
      (database: FakeFixtureDatabase) => {
        only(database.assessments).code = 'TAILOR_TO_SYNTHETIC_SCOPE';
      },
      'the baseline evidence assessment differs from the expected fixture decision.',
    ],
    [
      'a baseline evidence assessment with a different applicability finding',
      (database: FakeFixtureDatabase) => {
        only(database.assessments).applicability = 'NOT_APPLICABLE';
      },
      'the baseline evidence assessment differs from the expected fixture decision.',
    ],
    [
      'a baseline evidence assessment with a different rationale',
      (database: FakeFixtureDatabase) => {
        only(database.assessments).rationale =
          'A conflicting historical rationale cites a different synthetic evidence basis.';
      },
      'the baseline evidence assessment differs from the expected fixture decision.',
    ],
    [
      'an evidence link with a different summary',
      (database: FakeFixtureDatabase) => {
        only(database.evidenceLinks).summary = 'Unexpected evidence';
      },
      `evidence link ${SYNTHETIC_T2_TAILORING_FIXTURE.evidenceSourceLabel} differs.`,
    ],
  ])('refuses to normalize %s on a seed rerun', async (_label, mutate, expectedMessage) => {
    const { database, service } = createService();
    await service.seed();
    mutate(database);

    await expect(service.seed()).rejects.toThrow(
      `Synthetic T2 tailoring fixture conflict: ${expectedMessage}`,
    );
  });
});
