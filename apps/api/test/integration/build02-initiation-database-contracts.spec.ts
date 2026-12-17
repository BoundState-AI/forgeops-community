// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import {
  baselineSnapshotCanonicalJson,
  computeMes3RevisionContentDigest,
  evaluateBuildInitiationReadiness,
  hashCanonicalJson,
  MES3_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaBaselinesStore } from '../../src/baselines/prisma-baselines.store';
import { PrismaBuildInitiationsStore } from '../../src/build-initiations/prisma-build-initiations.store';
import type { ReleaseBuildInitiationInput } from '../../src/build-initiations/build-initiations.store';
import { PrismaService, type Prisma } from '../../src/infrastructure/database/prisma.service';
import { PrismaMesTravelerStore } from '../../src/mes-traveler/prisma-mes-traveler.store';

const describeWithDatabase = process.env['DATABASE_URL'] ? describe : describe.skip;

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const programId = SYNTHETIC_PROGRAM_ID;
const managerPersonId = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId;
const seededManagerSessionId = '0190f000-0000-7000-8000-0000000000a9';
const managerSessionId = randomUUID();
const managerSessionTokenHash = randomUUID().replaceAll('-', '').repeat(2);
const alternateActor = {
  personId: randomUUID(),
  identityId: randomUUID(),
  sessionId: randomUUID(),
  email: `build02-wrong-actor-${randomUUID()}@example.invalid`,
  tokenHash: randomUUID().replaceAll('-', '').repeat(2),
};

const draftJson = {
  scope: {
    programId,
    projectName: 'Synthetic BUILD-02 project',
    projectDescription: 'Synthetic BUILD-02 database-contract project.',
    customerReference: 'SYN-CUSTOMER-DB',
    contractReference: 'SYN-CONTRACT-DB',
    intendedUse: null,
    criticality: null,
  },
  product: null,
  controls: null,
  team: null,
  sources: null,
  process: null,
  quality: null,
  reviewRelease: null,
};
const explicitUnknownsJson = [
  {
    path: 'scope.intendedUse',
    reason: 'Not yet supplied in this synthetic database-contract fixture.',
    resolutionOwnerPersonId: null,
    resolutionPlan: null,
  },
];

type Transaction = Prisma.TransactionClient;
type BuildState = 'DRAFT' | 'RELEASED';
type BuildStep =
  'SCOPE' | 'PRODUCT' | 'CONTROLS' | 'TEAM' | 'SOURCES' | 'PROCESS' | 'QUALITY' | 'REVIEW_RELEASE';

interface InsertBuildInput {
  id: string;
  organizationId?: string;
  programId?: string;
  state?: BuildState;
  currentStep?: BuildStep;
  version?: number;
  draft?: unknown;
  explicitUnknowns?: unknown;
  createdByPersonId?: string;
  createdBySessionId?: string;
  updatedByPersonId?: string;
  updatedBySessionId?: string;
  releasedAt?: Date | null;
}

interface ActivityInput {
  action: 'build.initiation.created' | 'build.initiation.saved' | 'build.initiation.released';
  objectId: string;
  recordedObjectId?: string;
  objectType?: string;
  actorPersonId?: string;
  actorSessionId?: string;
  version?: number;
}

interface RevisionOverrides {
  contractVersion?: number;
  programId?: string;
  state?: BuildState;
  currentStep?: BuildStep;
  snapshotVersion?: number;
  draft?: unknown;
  explicitUnknowns?: unknown;
  updatedByPersonId?: string;
  updatedBySessionId?: string;
  updatedAt?: string;
}

let prisma: PrismaService;

async function insertAlternateActor(transaction: Transaction): Promise<void> {
  await transaction.$executeRaw`
    INSERT INTO "people" (
      "person_id",
      "organization_id",
      "display_name",
      "email",
      "normalized_email",
      "status",
      "skills_and_qualifications",
      "availability_rules",
      "updated_at"
    ) VALUES (
      CAST(${alternateActor.personId} AS uuid),
      CAST(${organizationId} AS uuid),
      'Synthetic BUILD-02 alternate actor',
      ${alternateActor.email},
      ${alternateActor.email},
      'ACTIVE',
      CAST('{"fixture":true,"synthetic":true}' AS jsonb),
      CAST('{"fixture":true,"synthetic":true}' AS jsonb),
      CURRENT_TIMESTAMP
    )
  `;

  await transaction.$executeRaw`
    INSERT INTO "auth_identities" (
      "auth_identity_id",
      "organization_id",
      "person_id",
      "provider",
      "subject",
      "normalized_email",
      "active",
      "updated_at"
    ) VALUES (
      CAST(${alternateActor.identityId} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${alternateActor.personId} AS uuid),
      CAST('CREDENTIALS' AS "auth_provider_kind"),
      ${alternateActor.email},
      ${alternateActor.email},
      TRUE,
      CURRENT_TIMESTAMP
    )
  `;

  await transaction.$executeRaw`
    INSERT INTO "auth_sessions" (
      "auth_session_id",
      "organization_id",
      "person_id",
      "auth_identity_id",
      "token_hash",
      "expires_at",
      "revoked_at"
    ) VALUES (
      CAST(${alternateActor.sessionId} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${alternateActor.personId} AS uuid),
      CAST(${alternateActor.identityId} AS uuid),
      ${alternateActor.tokenHash},
      CURRENT_TIMESTAMP + INTERVAL '1 day',
      NULL
    )
  `;
}

async function insertBuildInitiation(
  transaction: Transaction,
  input: InsertBuildInput,
): Promise<void> {
  await transaction.$executeRaw`
    INSERT INTO "build_initiations" (
      "build_initiation_id",
      "organization_id",
      "program_id",
      "state",
      "current_step",
      "version",
      "draft_json",
      "explicit_unknowns_json",
      "created_by_person_id",
      "created_by_session_id",
      "updated_by_person_id",
      "updated_by_session_id",
      "released_at"
    ) VALUES (
      CAST(${input.id} AS uuid),
      CAST(${input.organizationId ?? organizationId} AS uuid),
      CAST(${input.programId ?? programId} AS uuid),
      CAST(${input.state ?? 'DRAFT'} AS "build_initiation_state"),
      CAST(${input.currentStep ?? 'SCOPE'} AS "build_initiation_step"),
      ${input.version ?? 1},
      CAST(${JSON.stringify(input.draft ?? draftJson)} AS jsonb),
      CAST(${JSON.stringify(input.explicitUnknowns ?? explicitUnknownsJson)} AS jsonb),
      CAST(${input.createdByPersonId ?? managerPersonId} AS uuid),
      CAST(${input.createdBySessionId ?? managerSessionId} AS uuid),
      CAST(${input.updatedByPersonId ?? managerPersonId} AS uuid),
      CAST(${input.updatedBySessionId ?? managerSessionId} AS uuid),
      CAST(${input.releasedAt?.toISOString() ?? null} AS timestamptz)
    )
  `;
}

async function insertBuildInitiationRevision(
  transaction: Transaction,
  buildInitiationId: string,
  version: number,
  overrides: RevisionOverrides = {},
): Promise<string> {
  const revisionId = randomUUID();

  await transaction.$executeRaw`
    WITH revision_overrides AS (
      SELECT CAST(${JSON.stringify(overrides)} AS jsonb) AS value
    )
    INSERT INTO "build_initiation_revisions" (
      "build_initiation_revision_id",
      "organization_id",
      "build_initiation_id",
      "contract_version",
      "program_id",
      "state",
      "current_step",
      "version",
      "draft_json",
      "explicit_unknowns_json",
      "updated_by_person_id",
      "updated_by_session_id",
      "updated_at",
      "released_at",
      "transaction_id"
    )
    SELECT
      CAST(${revisionId} AS uuid),
      draft."organization_id",
      draft."build_initiation_id",
      COALESCE(
        (revision_overrides.value ->> 'contractVersion')::integer,
        draft."contract_version"
      ),
      COALESCE(
        (revision_overrides.value ->> 'programId')::uuid,
        draft."program_id"
      ),
      CAST(
        COALESCE(revision_overrides.value ->> 'state', draft."state"::text)
        AS "build_initiation_state"
      ),
      CAST(
        COALESCE(revision_overrides.value ->> 'currentStep', draft."current_step"::text)
        AS "build_initiation_step"
      ),
      COALESCE(
        (revision_overrides.value ->> 'snapshotVersion')::integer,
        draft."version"
      ),
      CASE
        WHEN revision_overrides.value ? 'draft'
          THEN revision_overrides.value -> 'draft'
        ELSE draft."draft_json"
      END,
      CASE
        WHEN revision_overrides.value ? 'explicitUnknowns'
          THEN revision_overrides.value -> 'explicitUnknowns'
        ELSE draft."explicit_unknowns_json"
      END,
      COALESCE(
        (revision_overrides.value ->> 'updatedByPersonId')::uuid,
        draft."updated_by_person_id"
      ),
      COALESCE(
        (revision_overrides.value ->> 'updatedBySessionId')::uuid,
        draft."updated_by_session_id"
      ),
      COALESCE(
        (revision_overrides.value ->> 'updatedAt')::timestamptz,
        draft."updated_at"
      ),
      draft."released_at",
      0
    FROM "build_initiations" AS draft
    CROSS JOIN revision_overrides
    WHERE draft."organization_id" = CAST(${organizationId} AS uuid)
      AND draft."build_initiation_id" = CAST(${buildInitiationId} AS uuid)
      AND draft."version" = ${version}
  `;

  return revisionId;
}

async function insertActivityEvent(
  transaction: Transaction,
  input: ActivityInput,
): Promise<string> {
  const eventId = randomUUID();
  const correlationId = `build02-db-${randomUUID()}`;

  await transaction.$executeRaw`
    INSERT INTO "activity_events" (
      "activity_event_id",
      "organization_id",
      "actor_person_id",
      "actor_session_id",
      "action",
      "object_type",
      "object_id",
      "correlation_id",
      "summary",
      "details"
    ) VALUES (
      CAST(${eventId} AS uuid),
      CAST(${organizationId} AS uuid),
      CAST(${input.actorPersonId ?? managerPersonId} AS uuid),
      CAST(${input.actorSessionId ?? managerSessionId} AS uuid),
      ${input.action},
      ${input.objectType ?? 'BuildInitiation'},
      CAST(${input.recordedObjectId ?? input.objectId} AS uuid),
      ${correlationId},
      'Synthetic BUILD-02 database-contract audit event.',
      CAST(${JSON.stringify({
        fixture: true,
        synthetic: true,
        version: input.version ?? (input.action === 'build.initiation.created' ? 1 : 2),
      })} AS jsonb)
    )
  `;

  return eventId;
}

async function createAuditedDraft(overrides: Partial<InsertBuildInput> = {}): Promise<string> {
  const id = randomUUID();
  await prisma.$transaction(async (transaction) => {
    await insertBuildInitiation(transaction, { id, ...overrides });
    await insertBuildInitiationRevision(transaction, id, 1);
    await insertActivityEvent(transaction, {
      action: 'build.initiation.created',
      objectId: id,
    });
  });
  return id;
}

function releasableDraftJson(projectName: string) {
  return {
    scope: {
      programId,
      projectName,
      projectDescription: 'Synthetic BUILD-02 atomic release database fixture.',
      customerReference: 'SYNTHETIC-CUSTOMER-DB-RELEASE',
      contractReference: 'SYNTHETIC-CONTRACT-DB-RELEASE',
      intendedUse: 'Synthetic database verification only.',
      criticality: 'LOW',
    },
    product: {
      partNumber: 'SYN-BUILD-02',
      revision: 'A',
      quantity: 1,
      serialLotStrategy: 'SERIALIZED',
      material: 'Synthetic alloy',
      drawingReferences: ['SYNTHETIC-DRAWING-DB-RELEASE'],
      specificationReferences: ['SYNTHETIC-SPECIFICATION-DB-RELEASE'],
    },
    controls: {
      governanceClassification: 'SYNTHETIC',
      exportControlStatus: 'NOT_CONTROLLED',
      itarStatus: 'NOT_ITAR',
      qualityRegimes: ['Synthetic inspection'],
      retentionPolicy: 'Synthetic fixture retention.',
    },
    team: {
      responsibleEngineerPersonId: managerPersonId,
      qualityEngineerPersonId: managerPersonId,
      manufacturingEngineerPersonId: managerPersonId,
      materialsEngineerPersonId: managerPersonId,
      approverPersonIds: [managerPersonId],
      deputyPersonIds: [managerPersonId],
    },
    sources: {
      plannedSources: [
        {
          kind: 'DRAWING',
          title: 'Synthetic drawing',
          reference: 'SYN-DWG-BUILD-02',
          notes: null,
        },
      ],
    },
    process: {
      routeSummary: 'Synthetic draft route.',
      coldSprayApplicability: 'NOT_APPLICABLE',
      equipmentFamilies: [],
      outsourcedOperations: ['Synthetic outside-process review'],
      integrations: ['Synthetic MES evidence handoff'],
    },
    quality: {
      acceptanceBasis: 'Synthetic acceptance basis.',
      specialProcesses: ['Synthetic special-process review'],
      inspectionRequirements: ['Synthetic dimensional inspection'],
      ndtRequirements: ['Synthetic visual examination'],
      metrologyRequirements: ['Synthetic calibrated measurement system'],
      evidenceRequirements: ['Synthetic inspection record'],
    },
    reviewRelease: {
      reviewNotes: 'Synthetic atomic release verification.',
      acknowledgedUnknownPaths: [],
    },
  };
}

async function exactReleaseInput(
  store: PrismaBuildInitiationsStore,
  buildInitiationId: string,
  idempotencyKey: string,
): Promise<ReleaseBuildInitiationInput> {
  const draft = await store.get(organizationId, buildInitiationId);
  if (!draft) throw new Error('Expected the synthetic BUILD-02 release draft.');
  const report = evaluateBuildInitiationReadiness({
    draft,
    validatedByPersonId: managerPersonId,
    releaseAuthorized: true,
    referenceAvailability: {
      programAvailable: true,
      availablePersonIds: [managerPersonId],
    },
    hashCanonicalJson,
  });
  if (!report.readyForRelease) {
    throw new Error(`Expected a ready BUILD-02 release fixture: ${JSON.stringify(report.issues)}`);
  }
  const request = {
    contractVersion: 1 as const,
    expectedVersion: draft.version,
    draftDigestSha256: report.draftDigestSha256,
    validationDigestSha256: report.validationDigestSha256,
    acknowledgedUnknownPaths: report.acknowledgedUnknownPaths,
  };
  return {
    organizationId,
    buildInitiationId,
    actorPersonId: managerPersonId,
    actorSessionId: managerSessionId,
    idempotencyKey,
    requestFingerprint: hashCanonicalJson({
      organizationId,
      actorPersonId: managerPersonId,
      buildInitiationId,
      request,
    }),
    request,
  };
}

async function buildExists(id: string): Promise<boolean> {
  const [row] = await prisma.$queryRaw<Array<{ present: boolean }>>`
    SELECT EXISTS (
      SELECT 1
      FROM "build_initiations"
      WHERE "build_initiation_id" = CAST(${id} AS uuid)
    ) AS "present"
  `;
  return row?.present ?? false;
}

async function revisionExists(id: string): Promise<boolean> {
  const [row] = await prisma.$queryRaw<Array<{ present: boolean }>>`
    SELECT EXISTS (
      SELECT 1
      FROM "build_initiation_revisions"
      WHERE "build_initiation_revision_id" = CAST(${id} AS uuid)
    ) AS "present"
  `;
  return row?.present ?? false;
}

async function insertForeignTenantProgram(
  transaction: Transaction,
): Promise<{ organizationId: string; programId: string }> {
  const foreignOrganizationId = randomUUID();
  const foreignProgramId = randomUUID();

  await transaction.$executeRaw`
    INSERT INTO "organizations" (
      "organization_id",
      "legal_name",
      "display_name",
      "status",
      "timezone",
      "data_retention_policy",
      "security_configuration",
      "updated_at"
    ) VALUES (
      CAST(${foreignOrganizationId} AS uuid),
      'Synthetic Foreign BUILD-02 Organization',
      'Synthetic Foreign BUILD-02',
      'ACTIVE',
      'UTC',
      CAST('{"fixture":true,"synthetic":true}' AS jsonb),
      CAST('{"fixture":true,"controlledDataAdmitted":false}' AS jsonb),
      CURRENT_TIMESTAMP
    )
  `;

  await transaction.$executeRaw`
    INSERT INTO "programs" (
      "program_id",
      "organization_id",
      "name",
      "description",
      "status",
      "updated_at"
    ) VALUES (
      CAST(${foreignProgramId} AS uuid),
      CAST(${foreignOrganizationId} AS uuid),
      ${`Synthetic foreign BUILD-02 program ${foreignProgramId}`},
      'Synthetic cross-tenant BuildInitiation database-contract fixture.',
      'ACTIVE',
      CURRENT_TIMESTAMP
    )
  `;

  return { organizationId: foreignOrganizationId, programId: foreignProgramId };
}

describeWithDatabase('BUILD-02 BuildInitiation PostgreSQL contracts', () => {
  beforeAll(async () => {
    if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
      throw new Error(
        'BUILD-02 database-contract integration requires FORGEOPS_TEST_DATABASE_DISPOSABLE=true.',
      );
    }

    prisma = new PrismaService();
    await prisma.$connect();

    const [fixture] = await prisma.$queryRaw<
      Array<{
        tablePresent: boolean;
        revisionTablePresent: boolean;
        organizationPresent: boolean;
        programPresent: boolean;
        managerPresent: boolean;
        managerSessionPresent: boolean;
        managerAuthorityPresent: boolean;
      }>
    >`
      SELECT
        to_regclass('public.build_initiations') IS NOT NULL AS "tablePresent",
        to_regclass('public.build_initiation_revisions') IS NOT NULL AS "revisionTablePresent",
        EXISTS (
          SELECT 1 FROM "organizations"
          WHERE "organization_id" = CAST(${organizationId} AS uuid)
        ) AS "organizationPresent",
        EXISTS (
          SELECT 1 FROM "programs"
          WHERE "organization_id" = CAST(${organizationId} AS uuid)
            AND "program_id" = CAST(${programId} AS uuid)
        ) AS "programPresent",
        EXISTS (
          SELECT 1 FROM "people"
          WHERE "organization_id" = CAST(${organizationId} AS uuid)
            AND "person_id" = CAST(${managerPersonId} AS uuid)
        ) AS "managerPresent",
        EXISTS (
          SELECT 1 FROM "auth_sessions"
          WHERE "organization_id" = CAST(${organizationId} AS uuid)
            AND "person_id" = CAST(${managerPersonId} AS uuid)
            AND "auth_session_id" = CAST(${seededManagerSessionId} AS uuid)
        ) AS "managerSessionPresent",
        EXISTS (
          SELECT 1
          FROM "people" person
          JOIN "auth_identities" identity
            ON identity."organization_id" = person."organization_id"
           AND identity."person_id" = person."person_id"
           AND identity."active" = TRUE
          JOIN "role_assignments" assignment
            ON assignment."organization_id" = person."organization_id"
           AND assignment."person_id" = person."person_id"
          JOIN "roles" role
            ON role."organization_id" = assignment."organization_id"
           AND role."role_id" = assignment."role_id"
           AND role."active" = TRUE
           AND role."key" = 'PROGRAM_PROJECT_MANAGER'
          WHERE person."organization_id" = CAST(${organizationId} AS uuid)
            AND person."person_id" = CAST(${managerPersonId} AS uuid)
            AND person."status" = 'ACTIVE'
        ) AS "managerAuthorityPresent"
    `;

    if (
      !fixture?.tablePresent ||
      !fixture.revisionTablePresent ||
      !fixture.organizationPresent ||
      !fixture.programPresent ||
      !fixture.managerPresent ||
      !fixture.managerSessionPresent ||
      !fixture.managerAuthorityPresent
    ) {
      throw new Error(
        'BUILD-02 database-contract integration requires the migrated, synthetic seed fixture.',
      );
    }

    await prisma.$executeRaw`
      INSERT INTO "auth_sessions" (
        "auth_session_id",
        "organization_id",
        "person_id",
        "auth_identity_id",
        "token_hash",
        "expires_at",
        "revoked_at"
      )
      SELECT
        CAST(${managerSessionId} AS uuid),
        "organization_id",
        "person_id",
        "auth_identity_id",
        ${managerSessionTokenHash},
        CURRENT_TIMESTAMP + INTERVAL '1 day',
        NULL
      FROM "auth_sessions"
      WHERE "organization_id" = CAST(${organizationId} AS uuid)
        AND "person_id" = CAST(${managerPersonId} AS uuid)
        AND "auth_session_id" = CAST(${seededManagerSessionId} AS uuid)
    `;
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.$executeRaw`
        UPDATE "auth_sessions"
        SET "revoked_at" = CURRENT_TIMESTAMP
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "auth_session_id" = CAST(${managerSessionId} AS uuid)
      `;
    } finally {
      await prisma.$disconnect();
    }
  });

  it('enforces organization, person, and session foreign keys', async () => {
    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          organizationId: randomUUID(),
        }),
      ),
    ).rejects.toThrow(/build_initiations_org_fkey|foreign key/iu);

    await expect(
      prisma.$transaction((transaction) => {
        const unavailablePersonId = randomUUID();
        return insertBuildInitiation(transaction, {
          id: randomUUID(),
          createdByPersonId: unavailablePersonId,
          updatedByPersonId: unavailablePersonId,
        });
      }),
    ).rejects.toThrow(/build_initiations_created_person_fkey|foreign key/iu);

    await expect(
      prisma.$transaction((transaction) => {
        const unavailableSessionId = randomUUID();
        return insertBuildInitiation(transaction, {
          id: randomUUID(),
          createdBySessionId: unavailableSessionId,
          updatedBySessionId: unavailableSessionId,
        });
      }),
    ).rejects.toThrow(/build_initiations_created_session_fkey|foreign key/iu);

    const updateId = await createAuditedDraft();
    await expect(
      prisma.$transaction(
        (transaction) => transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "version" = 2, "updated_by_person_id" = CAST(${randomUUID()} AS uuid)
          WHERE "build_initiation_id" = CAST(${updateId} AS uuid)
        `,
      ),
    ).rejects.toThrow(/build_initiations_updated_person_fkey|foreign key/iu);

    await expect(
      prisma.$transaction(
        (transaction) => transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "version" = 2, "updated_by_session_id" = CAST(${randomUUID()} AS uuid)
          WHERE "build_initiation_id" = CAST(${updateId} AS uuid)
        `,
      ),
    ).rejects.toThrow(/build_initiations_updated_session_fkey|foreign key/iu);
  });

  it('rejects a program that belongs to another tenant', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        const foreign = await insertForeignTenantProgram(transaction);
        await insertBuildInitiation(transaction, {
          id: randomUUID(),
          programId: foreign.programId,
          draft: {
            ...draftJson,
            scope: { ...draftJson.scope, programId: foreign.programId },
          },
        });
      }),
    ).rejects.toThrow(/build_initiations_program_fkey|foreign key/iu);
  });

  it('requires draft JSON to be an object and explicit unknowns JSON to be an array', async () => {
    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          draft: [],
        }),
      ),
    ).rejects.toThrow(/build_initiations_draft_json_check|check constraint/iu);

    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          explicitUnknowns: {},
        }),
      ),
    ).rejects.toThrow(/build_initiations_unknowns_json_check|check constraint/iu);

    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          draft: { ...draftJson, scope: { ...draftJson.scope, programId: randomUUID() } },
        }),
      ),
    ).rejects.toThrow(/build_initiations_scope_program_check|check constraint/iu);

    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          draft: { ...draftJson, scope: {} },
        }),
      ),
    ).rejects.toThrow(/build_initiations_scope_program_check|check constraint/iu);
  });

  it.each([
    ['an extra top-level key', { draft: { ...draftJson, injectedAuthority: true } }],
    [
      'a missing top-level key',
      {
        draft: Object.fromEntries(
          Object.entries(draftJson).filter(([key]) => key !== 'reviewRelease'),
        ),
      },
    ],
    [
      'a malformed product section',
      {
        draft: {
          ...draftJson,
          product: {
            partNumber: 'SYN-PART',
            revision: null,
            quantity: 1.5,
            serialLotStrategy: 'SERIALIZED',
            material: null,
            drawingReferences: [],
            specificationReferences: [],
          },
        },
      },
    ],
    [
      'a malformed planned source',
      {
        draft: {
          ...draftJson,
          sources: {
            plannedSources: [
              { kind: 'UNCONTROLLED', title: 'Synthetic source', reference: null, notes: null },
            ],
          },
        },
      },
    ],
  ] satisfies ReadonlyArray<readonly [string, Pick<InsertBuildInput, 'draft'>]>)(
    'rejects contract-poisoning draft JSON with %s',
    async (_case, override) => {
      await expect(
        prisma.$transaction((transaction) =>
          insertBuildInitiation(transaction, { id: randomUUID(), ...override }),
        ),
      ).rejects.toThrow(/build_initiations_draft_json_check|check constraint/iu);
    },
  );

  it.each([
    [
      'a duplicate unknown path',
      { explicitUnknowns: [...explicitUnknownsJson, ...explicitUnknownsJson] },
    ],
    [
      'an ungoverned unknown path',
      {
        explicitUnknowns: [{ ...explicitUnknownsJson[0], path: 'authority.browserGranted' }],
      },
    ],
    [
      'an incomplete unknown declaration',
      {
        explicitUnknowns: [{ path: 'scope.intendedUse', reason: 'Synthetic missing keys.' }],
      },
    ],
  ] satisfies ReadonlyArray<readonly [string, Pick<InsertBuildInput, 'explicitUnknowns'>]>)(
    'rejects contract-poisoning explicit unknown JSON with %s',
    async (_case, override) => {
      await expect(
        prisma.$transaction((transaction) =>
          insertBuildInitiation(transaction, { id: randomUUID(), ...override }),
        ),
      ).rejects.toThrow(/build_initiations_unknowns_json_check|check constraint/iu);
    },
  );

  it('requires an exact immutable revision snapshot for every insert and update', async () => {
    const insertId = randomUUID();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertBuildInitiation(transaction, { id: insertId });
        await insertActivityEvent(transaction, {
          action: 'build.initiation.created',
          objectId: insertId,
          version: 1,
        });
      }),
    ).rejects.toThrow(/same-transaction immutable revision snapshot/iu);
    expect(await buildExists(insertId)).toBe(false);

    const updateId = await createAuditedDraft();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "version" = 2, "current_step" = CAST('PRODUCT' AS "build_initiation_step")
          WHERE "build_initiation_id" = CAST(${updateId} AS uuid)
        `;
        await insertActivityEvent(transaction, {
          action: 'build.initiation.saved',
          objectId: updateId,
          version: 2,
        });
      }),
    ).rejects.toThrow(/same-transaction immutable revision snapshot/iu);

    const [unchanged] = await prisma.$queryRaw<Array<{ version: number }>>`
      SELECT "version"
      FROM "build_initiations"
      WHERE "build_initiation_id" = CAST(${updateId} AS uuid)
    `;
    expect(unchanged?.version).toBe(1);
  });

  it.each([
    ['version', { snapshotVersion: 2 }],
    ['step', { currentStep: 'PRODUCT' }],
    [
      'draft JSON',
      {
        draft: {
          ...draftJson,
          scope: { ...draftJson.scope, projectDescription: 'Different synthetic snapshot.' },
        },
      },
    ],
    ['explicit unknown JSON', { explicitUnknowns: [] }],
    [
      'actor',
      {
        updatedByPersonId: alternateActor.personId,
        updatedBySessionId: alternateActor.sessionId,
      },
    ],
    ['session', { updatedBySessionId: randomUUID() }],
    ['timestamp', { updatedAt: '2000-01-01T00:00:00.000Z' }],
  ] satisfies ReadonlyArray<readonly [string, RevisionOverrides]>)(
    'rejects a revision snapshot with the wrong %s',
    async (_field, overrides) => {
      const id = randomUUID();
      await expect(
        prisma.$transaction(async (transaction) => {
          if (_field === 'actor') await insertAlternateActor(transaction);
          await insertBuildInitiation(transaction, { id });
          await insertBuildInitiationRevision(transaction, id, 1, overrides);
        }),
      ).rejects.toThrow(/must exactly snapshot a same-transaction mutation/iu);
      expect(await buildExists(id)).toBe(false);
    },
  );

  it('rejects audit evidence committed in a different transaction and accepts exact evidence', async () => {
    const rejectedId = randomUUID();

    await prisma.$transaction((transaction) =>
      insertActivityEvent(transaction, {
        action: 'build.initiation.created',
        objectId: rejectedId,
      }),
    );

    await expect(
      prisma.$transaction(async (transaction) => {
        await insertBuildInitiation(transaction, { id: rejectedId });
        await insertBuildInitiationRevision(transaction, rejectedId, 1);
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/iu);
    expect(await buildExists(rejectedId)).toBe(false);

    const acceptedId = randomUUID();
    let activityEventId = '';
    await prisma.$transaction(async (transaction) => {
      await insertBuildInitiation(transaction, { id: acceptedId });
      await insertBuildInitiationRevision(transaction, acceptedId, 1);
      activityEventId = await insertActivityEvent(transaction, {
        action: 'build.initiation.created',
        objectId: acceptedId,
      });
    });

    const [pair] = await prisma.$queryRaw<
      Array<{ sameEventTransaction: boolean; sameRevisionTransaction: boolean; revisionTx: bigint }>
    >`
      SELECT
        draft."transaction_id" = event."transaction_id" AS "sameEventTransaction",
        draft."transaction_id" = revision."transaction_id" AS "sameRevisionTransaction",
        revision."transaction_id" AS "revisionTx"
      FROM "build_initiations" draft
      JOIN "activity_events" event
        ON event."organization_id" = draft."organization_id"
       AND event."activity_event_id" = CAST(${activityEventId} AS uuid)
      JOIN "build_initiation_revisions" revision
        ON revision."organization_id" = draft."organization_id"
       AND revision."build_initiation_id" = draft."build_initiation_id"
       AND revision."version" = draft."version"
      WHERE draft."build_initiation_id" = CAST(${acceptedId} AS uuid)
    `;
    expect(pair).toMatchObject({
      sameEventTransaction: true,
      sameRevisionTransaction: true,
    });
    expect(pair?.revisionTx).not.toBe(0n);
  });

  it('rejects a missing ActivityEvent when the revision snapshot is exact', async () => {
    const id = randomUUID();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertBuildInitiation(transaction, { id });
        await insertBuildInitiationRevision(transaction, id, 1);
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/iu);
    expect(await buildExists(id)).toBe(false);
  });

  it.each([
    [
      'action',
      {
        action: 'build.initiation.saved' as const,
        version: 1,
      },
    ],
    [
      'version',
      {
        action: 'build.initiation.created' as const,
        version: 2,
      },
    ],
    [
      'actor',
      {
        action: 'build.initiation.created' as const,
        actorPersonId: alternateActor.personId,
        actorSessionId: alternateActor.sessionId,
        version: 1,
      },
    ],
    [
      'object type',
      {
        action: 'build.initiation.created' as const,
        objectType: 'Project',
        version: 1,
      },
    ],
    [
      'object identifier',
      {
        action: 'build.initiation.created' as const,
        recordedObjectId: randomUUID(),
        version: 1,
      },
    ],
  ] satisfies ReadonlyArray<readonly [string, Omit<ActivityInput, 'objectId'>]>)(
    'rejects a same-transaction ActivityEvent with the wrong %s',
    async (_field, wrongEvent) => {
      const id = randomUUID();
      await expect(
        prisma.$transaction(async (transaction) => {
          if (_field === 'actor') await insertAlternateActor(transaction);
          await insertBuildInitiation(transaction, { id });
          await insertBuildInitiationRevision(transaction, id, 1);
          await insertActivityEvent(transaction, { ...wrongEvent, objectId: id });
        }),
      ).rejects.toThrow(/same-transaction ActivityEvent/iu);
      expect(await buildExists(id)).toBe(false);
    },
  );

  it('rejects a valid same-actor ActivityEvent bound to the wrong session', async () => {
    const id = randomUUID();
    const alternateSessionId = randomUUID();
    const alternateTokenHash = randomUUID().replaceAll('-', '').repeat(2);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          INSERT INTO "auth_sessions" (
            "auth_session_id",
            "organization_id",
            "person_id",
            "auth_identity_id",
            "token_hash",
            "expires_at",
            "revoked_at"
          )
          SELECT
            CAST(${alternateSessionId} AS uuid),
            "organization_id",
            "person_id",
            "auth_identity_id",
            ${alternateTokenHash},
            "expires_at",
            "revoked_at"
          FROM "auth_sessions"
          WHERE "auth_session_id" = CAST(${managerSessionId} AS uuid)
        `;
        await insertBuildInitiation(transaction, { id });
        await insertBuildInitiationRevision(transaction, id, 1);
        await insertActivityEvent(transaction, {
          action: 'build.initiation.created',
          objectId: id,
          actorSessionId: alternateSessionId,
          version: 1,
        });
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/iu);
    expect(await buildExists(id)).toBe(false);
  });

  it('requires version exactly plus one and same-transaction audit evidence on update', async () => {
    const id = await createAuditedDraft();

    await expect(
      prisma.$transaction(
        (transaction) =>
          transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "version" = 1
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `,
      ),
    ).rejects.toThrow(/increment version exactly once/iu);

    await expect(
      prisma.$transaction(
        (transaction) =>
          transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "version" = 3
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `,
      ),
    ).rejects.toThrow(/increment version exactly once/iu);

    await prisma.$transaction((transaction) =>
      insertActivityEvent(transaction, {
        action: 'build.initiation.saved',
        objectId: id,
      }),
    );
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          UPDATE "build_initiations"
          SET
            "version" = 2,
            "current_step" = CAST('PRODUCT' AS "build_initiation_step")
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `;
        await insertBuildInitiationRevision(transaction, id, 2);
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/iu);

    let updateEventId = '';
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        UPDATE "build_initiations"
        SET
          "version" = 2,
          "current_step" = CAST('PRODUCT' AS "build_initiation_step")
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `;
      await insertBuildInitiationRevision(transaction, id, 2);
      updateEventId = await insertActivityEvent(transaction, {
        action: 'build.initiation.saved',
        objectId: id,
      });
    });

    const [row] = await prisma.$queryRaw<
      Array<{ version: number; currentStep: string; sameTransaction: boolean }>
    >`
      SELECT
        draft."version",
        draft."current_step"::text AS "currentStep",
        draft."transaction_id" = event."transaction_id" AS "sameTransaction"
      FROM "build_initiations" draft
      JOIN "activity_events" event
        ON event."organization_id" = draft."organization_id"
       AND event."activity_event_id" = CAST(${updateEventId} AS uuid)
      WHERE draft."build_initiation_id" = CAST(${id} AS uuid)
    `;
    expect(row).toEqual({ version: 2, currentStep: 'PRODUCT', sameTransaction: true });
  });

  it.each([
    ['product', 'drawingReferences'],
    ['product', 'specificationReferences'],
    ['controls', 'qualityRegimes'],
    ['team', 'approverPersonIds'],
    ['team', 'deputyPersonIds'],
    ['sources', 'plannedSources'],
    ['process', 'equipmentFamilies'],
    ['process', 'outsourcedOperations'],
    ['process', 'integrations'],
    ['quality', 'evidenceRequirements'],
    ['quality', 'specialProcesses'],
    ['quality', 'inspectionRequirements'],
    ['quality', 'ndtRequirements'],
    ['quality', 'metrologyRequirements'],
  ] as const)(
    'rejects release readiness when %s.%s is omitted instead of represented explicitly',
    async (section, key) => {
      const malformed = structuredClone(
        releasableDraftJson(`Synthetic missing ${section}.${key}`),
      ) as Record<string, unknown>;
      const sectionValue = malformed[section];
      if (!sectionValue || typeof sectionValue !== 'object' || Array.isArray(sectionValue)) {
        throw new Error(`Expected the synthetic ${section} section.`);
      }
      delete (sectionValue as Record<string, unknown>)[key];

      const [result] = await prisma.$queryRaw<Array<{ ready: boolean }>>`
        SELECT forgeops_build02_release_shape_is_ready(
          CAST(${JSON.stringify(malformed)} AS jsonb),
          CAST('[]' AS jsonb)
        ) AS "ready"
      `;
      expect(result?.ready).toBe(false);
    },
  );

  it('rejects release readiness when a required section is omitted', async () => {
    const malformed = structuredClone(
      releasableDraftJson('Synthetic missing product section'),
    ) as Record<string, unknown>;
    delete malformed['product'];

    const [result] = await prisma.$queryRaw<Array<{ ready: boolean }>>`
      SELECT forgeops_build02_release_shape_is_ready(
        CAST(${JSON.stringify(malformed)} AS jsonb),
        CAST('[]' AS jsonb)
      ) AS "ready"
    `;
    expect(result?.ready).toBe(false);
  });

  it.each([
    ['product', 'serialLotStrategy'],
    ['controls', 'governanceClassification'],
    ['controls', 'exportControlStatus'],
    ['controls', 'itarStatus'],
    ['process', 'coldSprayApplicability'],
  ] as const)(
    'rejects release readiness when required scalar %s.%s is omitted but declared unknown',
    async (section, key) => {
      const malformed = structuredClone(
        releasableDraftJson(`Synthetic missing ${section}.${key}`),
      ) as Record<string, unknown>;
      const sectionValue = malformed[section];
      if (!sectionValue || typeof sectionValue !== 'object' || Array.isArray(sectionValue)) {
        throw new Error(`Expected the synthetic ${section} section.`);
      }
      delete (sectionValue as Record<string, unknown>)[key];
      const explicitUnknowns = [
        {
          path: `${section}.${key}`,
          reason: `Synthetic ${section}.${key} is explicitly unknown.`,
          resolutionOwnerPersonId: null,
          resolutionPlan: null,
        },
      ];

      const [result] = await prisma.$queryRaw<Array<{ ready: boolean }>>`
        SELECT forgeops_build02_release_shape_is_ready(
          CAST(${JSON.stringify(malformed)} AS jsonb),
          CAST(${JSON.stringify(explicitUnknowns)} AS jsonb)
        ) AS "ready"
      `;
      expect(result?.ready).toBe(false);
    },
  );

  it.each([
    ['product', 'serialLotStrategy'],
    ['controls', 'governanceClassification'],
    ['controls', 'exportControlStatus'],
    ['controls', 'itarStatus'],
    ['process', 'coldSprayApplicability'],
  ] as const)(
    'rejects release readiness when %s.%s is JSON null without an unknown declaration',
    async (section, key) => {
      const malformed = structuredClone(
        releasableDraftJson(`Synthetic null ${section}.${key}`),
      ) as Record<string, unknown>;
      const sectionValue = malformed[section];
      if (!sectionValue || typeof sectionValue !== 'object' || Array.isArray(sectionValue)) {
        throw new Error(`Expected the synthetic ${section} section.`);
      }
      (sectionValue as Record<string, unknown>)[key] = null;

      const [result] = await prisma.$queryRaw<Array<{ ready: boolean }>>`
        SELECT forgeops_build02_release_shape_is_ready(
          CAST(${JSON.stringify(malformed)} AS jsonb),
          CAST('[]' AS jsonb)
        ) AS "ready"
      `;
      expect(result?.ready).toBe(false);
    },
  );

  it('fails closed when direct SQL attempts release without the exact atomic BUILD-02 graph', async () => {
    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          state: 'DRAFT',
          releasedAt: new Date(),
        }),
      ),
    ).rejects.toThrow(/must be inserted as an unreleased version-one draft/iu);

    await expect(
      prisma.$transaction((transaction) =>
        insertBuildInitiation(transaction, {
          id: randomUUID(),
          state: 'RELEASED',
          releasedAt: new Date(),
        }),
      ),
    ).rejects.toThrow(/must be inserted as an unreleased version-one draft/iu);

    const id = await createAuditedDraft();
    const releasedAt = new Date();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          UPDATE "build_initiations"
          SET
            "state" = CAST('RELEASED' AS "build_initiation_state"),
            "version" = 2,
            "released_at" = ${releasedAt}
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `;
        await insertBuildInitiationRevision(transaction, id, 2);
        await insertActivityEvent(transaction, {
          action: 'build.initiation.released',
          objectId: id,
        });
      }),
    ).rejects.toThrow(/exact same-transaction BUILD-02 graph/iu);

    const [draft] = await prisma.$queryRaw<Array<{ state: string; version: number }>>`
      SELECT "state"::text AS "state", "version"
      FROM "build_initiations"
      WHERE "build_initiation_id" = CAST(${id} AS uuid)
    `;
    expect(draft).toEqual({ state: 'DRAFT', version: 1 });
  });

  it('serializes concurrent exact releases, replays one immutable receipt, and creates no duplicate graph', async () => {
    const id = await createAuditedDraft({
      currentStep: 'REVIEW_RELEASE',
      draft: releasableDraftJson(`Synthetic atomic release ${randomUUID()}`),
      explicitUnknowns: [],
    });
    const audit = new AuditService(() => new Date(), randomUUID);
    const store = new PrismaBuildInitiationsStore(prisma, audit);
    const exactInput = await exactReleaseInput(store, id, `build02:release:${randomUUID()}`);

    const results = await Promise.all([store.release(exactInput), store.release(exactInput)]);
    expect(results.every(({ status }) => status === 'RELEASED')).toBe(true);
    const released = results.filter(
      (result): result is Extract<(typeof results)[number], { status: 'RELEASED' }> =>
        result.status === 'RELEASED',
    );
    expect(released).toHaveLength(2);
    expect(released.map(({ replayed }) => replayed).sort()).toEqual([false, true]);
    const firstRelease = released[0];
    if (!firstRelease) throw new Error('Expected the first concurrent release result.');
    const releasedBuildId = firstRelease.receipt.buildId;
    const travelerDraftRevisionId = firstRelease.receipt.bindings.travelerDraftRevisionId;
    expect(released.map(({ receipt }) => receipt.buildId)).toEqual([
      releasedBuildId,
      releasedBuildId,
    ]);
    expect(released[1]?.receipt).toEqual(firstRelease.receipt);

    const [graph] = await prisma.$queryRaw<
      Array<{
        builds: bigint;
        receipts: bigint;
        sourceSets: bigint;
        tailoringEfforts: bigint;
        assuranceCases: bigint;
        workPlans: bigint;
        travelerDrafts: bigint;
      }>
    >`
      SELECT
        (SELECT count(*) FROM "builds" WHERE "source_build_initiation_id" = CAST(${id} AS uuid)) AS "builds",
        (SELECT count(*) FROM "build_release_receipts" WHERE "build_initiation_id" = CAST(${id} AS uuid)) AS "receipts",
        (SELECT count(*) FROM "build_source_sets" WHERE "build_id" = CAST(${releasedBuildId} AS uuid)) AS "sourceSets",
        (SELECT count(*) FROM "tailoring_efforts" WHERE "build_id" = CAST(${releasedBuildId} AS uuid)) AS "tailoringEfforts",
        (SELECT count(*) FROM "process_assurance_cases" WHERE "build_id" = CAST(${releasedBuildId} AS uuid)) AS "assuranceCases",
        (SELECT count(*) FROM "work_plans" WHERE "build_id" = CAST(${releasedBuildId} AS uuid)) AS "workPlans",
        (SELECT count(*) FROM "traveler_revisions" WHERE "traveler_revision_id" = CAST(${travelerDraftRevisionId} AS uuid) AND "origin_type" = 'BUILD_INITIATION') AS "travelerDrafts"
    `;
    expect(graph).toEqual({
      builds: 1n,
      receipts: 1n,
      sourceSets: 1n,
      tailoringEfforts: 1n,
      assuranceCases: 1n,
      workPlans: 1n,
      travelerDrafts: 1n,
    });

    await expect(
      prisma.$executeRaw`
        UPDATE "build_release_receipts"
        SET "draft_digest_sha256" = ${'f'.repeat(64)}
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "build_initiation_id" = CAST(${id} AS uuid)
      `,
    ).rejects.toThrow(/immutable BUILD-02 release record/iu);
  });

  it('matures a BUILD_INITIATION traveler through one real PostgreSQL MES draft update', async () => {
    const audit = new AuditService(() => new Date(), randomUUID);
    const buildStore = new PrismaBuildInitiationsStore(prisma, audit);
    const buildInitiationId = await createAuditedDraft({
      currentStep: 'REVIEW_RELEASE',
      draft: releasableDraftJson(`Synthetic traveler maturation ${randomUUID()}`),
      explicitUnknowns: [],
    });
    const release = await buildStore.release(
      await exactReleaseInput(
        buildStore,
        buildInitiationId,
        `build02:release:maturation:${randomUUID()}`,
      ),
    );
    expect(release.status).toBe('RELEASED');
    if (release.status !== 'RELEASED') {
      throw new Error('Expected the BUILD-02 traveler-maturation release to succeed.');
    }

    const revisionId = release.receipt.bindings.travelerDraftRevisionId;
    const travelerStore = new PrismaMesTravelerStore(prisma, audit);
    const intake = await prisma.travelerRevision.findUniqueOrThrow({
      where: { id: revisionId },
      include: { definition: true, operations: true },
    });
    expect(intake).toMatchObject({
      projectId: release.receipt.projectId,
      state: 'DRAFT',
      revisionNumber: 1,
      previousRevisionId: null,
      processFamily: null,
      processBaselineId: null,
      visibilityJson: null,
      originType: 'BUILD_INITIATION',
      workPlanId: release.receipt.bindings.workPlanId,
      definition: {
        currentReleasedRevisionId: null,
        processFamily: null,
        visibilityJson: null,
        originType: 'BUILD_INITIATION',
        sourceBuildId: release.receipt.buildId,
      },
      operations: [],
    });
    expect(intake.buildInitiationRevisionId).not.toBeNull();
    await expect(travelerStore.loadRevision(organizationId, revisionId)).resolves.toBeNull();
    await expect(
      travelerStore.loadDefinition(organizationId, intake.definitionId),
    ).resolves.toBeNull();

    const [requirementSet, instruction] = await Promise.all([
      prisma.requirementSet.findFirstOrThrow({
        where: { organizationId },
        select: { id: true },
      }),
      prisma.documentRevision.findFirstOrThrow({
        where: { organizationId, state: 'RELEASED' },
        orderBy: [{ releasedAt: 'desc' }, { createdAt: 'desc' }],
        select: { id: true, documentId: true },
      }),
    ]);
    const snapshot = {
      schemaVersion: '1' as const,
      projectId: release.receipt.projectId,
      requirementSetId: requirementSet.id,
      requirements: [],
      actions: [],
      evidence: [],
    };
    const snapshotCanonicalJson = baselineSnapshotCanonicalJson(snapshot);
    const qualityPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
    const qualitySessionId = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
    const processBaseline = await new PrismaBaselinesStore(prisma, audit).capture({
      organizationId,
      purpose: 'RELEASE',
      projectId: release.receipt.projectId,
      requirementSetId: requirementSet.id,
      capturedByPersonId: qualityPersonId,
      actorSessionId: qualitySessionId,
      snapshot,
      snapshotCanonicalJson,
      snapshotSha256: createHash('sha256').update(snapshotCanonicalJson, 'utf8').digest('hex'),
    });

    const processFamily = 'synthetic BUILD-02 traveler maturation';
    const operation = {
      sequence: 1,
      operationKind: 'KITTING' as const,
      displayId: `OP-SYN-BUILD02-${randomUUID().slice(0, 8).toUpperCase()}`,
      instructionDocumentId: instruction.documentId,
      instructionRevisionId: instruction.id,
      mandatory: true,
      predecessorSequences: [] as number[],
      processBaseline: null,
    };
    const digest = computeMes3RevisionContentDigest({
      processBaselineId: processBaseline.id,
      operations: [operation],
    });
    if (!digest.ok) {
      throw new Error(`Expected a valid traveler-maturation digest: ${digest.message}`);
    }
    const idempotencyKey = `mes3:update:build02-maturation:${randomUUID()}`;
    const request = {
      processFamily,
      processBaselineId: processBaseline.id,
      operations: [operation],
    };
    const updateInput = {
      organizationId,
      revisionId,
      processFamily,
      processBaselineId: processBaseline.id,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      operations: [{ ...operation, id: randomUUID() }],
      contentDigestSha256: digest.value,
      actorPersonId: qualityPersonId,
      actorSessionId: qualitySessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ revisionId, ...request }),
    };

    const matured = await travelerStore.updateDraftRevision(updateInput);
    expect(matured).toMatchObject({
      id: revisionId,
      projectId: release.receipt.projectId,
      definitionId: intake.definitionId,
      state: 'DRAFT',
      processFamily,
      processBaselineId: processBaseline.id,
      contentDigestSha256: digest.value,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      operations: [
        expect.objectContaining({
          ...operation,
          organizationId,
          revisionId,
          id: expect.any(String),
        }),
      ],
    });
    await expect(
      travelerStore.loadDefinition(organizationId, intake.definitionId),
    ).resolves.toMatchObject({
      definition: {
        id: intake.definitionId,
        processFamily,
        currentReleasedRevisionId: null,
        visibility: MES3_SYNTHETIC_VISIBILITY,
      },
      revisions: [expect.objectContaining({ id: revisionId })],
    });

    const persisted = await prisma.travelerRevision.findUniqueOrThrow({
      where: { id: revisionId },
      include: { definition: true, operations: true },
    });
    const persistedOperation = persisted.operations[0];
    if (!persistedOperation) throw new Error('Expected the matured traveler operation.');
    expect(persisted).toMatchObject({
      state: 'DRAFT',
      processFamily,
      processBaselineId: processBaseline.id,
      contentDigestSha256: digest.value,
      visibilityJson: MES3_SYNTHETIC_VISIBILITY,
      productionReleaseState: 'NOT_AUTHORIZED',
      originType: 'BUILD_INITIATION',
      buildInitiationRevisionId: intake.buildInitiationRevisionId,
      workPlanId: release.receipt.bindings.workPlanId,
      definition: {
        processFamily,
        currentReleasedRevisionId: null,
        visibilityJson: MES3_SYNTHETIC_VISIBILITY,
        productionReleaseState: 'NOT_AUTHORIZED',
        originType: 'BUILD_INITIATION',
        sourceBuildId: release.receipt.buildId,
      },
    });
    expect(persisted.operations).toHaveLength(1);

    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_definitions"
        SET "origin_type" = 'MES3'
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "traveler_definition_id" = CAST(${intake.definitionId} AS uuid)
      `,
    ).rejects.toThrow(/Traveler definition origin\/build binding is immutable/iu);
    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_definitions"
        SET "source_build_id" = NULL
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "traveler_definition_id" = CAST(${intake.definitionId} AS uuid)
      `,
    ).rejects.toThrow(/Traveler definition origin\/build binding is immutable/iu);
    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_revisions"
        SET "origin_type" = 'MES3'
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "traveler_revision_id" = CAST(${revisionId} AS uuid)
      `,
    ).rejects.toThrow(/Traveler revision BUILD-02 origin bindings are immutable/iu);
    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_revisions"
        SET "build_initiation_revision_id" = NULL
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "traveler_revision_id" = CAST(${revisionId} AS uuid)
      `,
    ).rejects.toThrow(/Traveler revision BUILD-02 origin bindings are immutable/iu);
    await expect(
      prisma.$executeRaw`
        UPDATE "traveler_revisions"
        SET "work_plan_id" = NULL
        WHERE "organization_id" = CAST(${organizationId} AS uuid)
          AND "traveler_revision_id" = CAST(${revisionId} AS uuid)
      `,
    ).rejects.toThrow(/Traveler revision BUILD-02 origin bindings are immutable/iu);

    const [activity] = await prisma.activityEvent.findMany({
      where: {
        organizationId,
        action: 'mes.traveler.draft.update',
        objectType: 'TravelerRevision',
        objectId: revisionId,
      },
    });
    expect(activity).toMatchObject({
      actorPersonId: qualityPersonId,
      actorSessionId: qualitySessionId,
      transactionId: persisted.transactionId,
    });
    expect(persisted.definition.transactionId).toBe(persisted.transactionId);
    expect(persistedOperation.transactionId).toBe(persisted.transactionId);

    const [databaseDigest] = await prisma.$queryRaw<Array<{ digest: string }>>`
      SELECT mes3_revision_content_digest(
        CAST(${organizationId} AS uuid),
        CAST(${revisionId} AS uuid),
        CAST(${processBaseline.id} AS uuid)
      ) AS "digest"
    `;
    expect(databaseDigest?.digest).toBe(digest.value);

    await expect(travelerStore.updateDraftRevision(updateInput)).resolves.toEqual(matured);
    expect(
      await prisma.travelerRevisionOperation.count({
        where: { organizationId, revisionId },
      }),
    ).toBe(1);
    expect(
      await prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'mes.traveler.draft.update',
          objectType: 'TravelerRevision',
          objectId: revisionId,
        },
      }),
    ).toBe(1);
    await expect(
      prisma.idempotencyRecord.findUnique({
        where: {
          organizationId_scope_key: {
            organizationId,
            scope: 'mes.traveler.draft.update',
            key: idempotencyKey,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'COMPLETED',
      resultRef: revisionId,
      requestFingerprint: updateInput.requestFingerprint,
    });
  });

  it('serializes different release identities to one winner, one loser, and one graph', async () => {
    const id = await createAuditedDraft({
      currentStep: 'REVIEW_RELEASE',
      draft: releasableDraftJson(`Synthetic different-key release ${randomUUID()}`),
      explicitUnknowns: [],
    });
    const audit = new AuditService(() => new Date(), randomUUID);
    const store = new PrismaBuildInitiationsStore(prisma, audit);
    const firstInput = await exactReleaseInput(store, id, `build02:release:first:${randomUUID()}`);
    const secondInput: ReleaseBuildInitiationInput = {
      ...firstInput,
      idempotencyKey: `build02:release:second:${randomUUID()}`,
    };

    const results = await Promise.all([store.release(firstInput), store.release(secondInput)]);
    expect(results.map(({ status }) => status).sort()).toEqual(['NOT_DRAFT', 'RELEASED']);
    const winner = results.find(
      (result): result is Extract<(typeof results)[number], { status: 'RELEASED' }> =>
        result.status === 'RELEASED',
    );
    if (!winner) throw new Error('Expected exactly one different-key BUILD-02 release winner.');

    const [counts] = await prisma.$queryRaw<
      Array<{
        builds: bigint;
        receipts: bigint;
        sourceSets: bigint;
        tailoringEfforts: bigint;
        assuranceCases: bigint;
        workPlans: bigint;
        travelerDrafts: bigint;
        idempotencyRecords: bigint;
      }>
    >`
      SELECT
        (SELECT count(*) FROM "builds" WHERE "source_build_initiation_id" = CAST(${id} AS uuid)) AS "builds",
        (SELECT count(*) FROM "build_release_receipts" WHERE "build_initiation_id" = CAST(${id} AS uuid)) AS "receipts",
        (SELECT count(*) FROM "build_source_sets" WHERE "build_id" = CAST(${winner.receipt.buildId} AS uuid)) AS "sourceSets",
        (SELECT count(*) FROM "tailoring_efforts" WHERE "build_id" = CAST(${winner.receipt.buildId} AS uuid)) AS "tailoringEfforts",
        (SELECT count(*) FROM "process_assurance_cases" WHERE "build_id" = CAST(${winner.receipt.buildId} AS uuid)) AS "assuranceCases",
        (SELECT count(*) FROM "work_plans" WHERE "build_id" = CAST(${winner.receipt.buildId} AS uuid)) AS "workPlans",
        (SELECT count(*) FROM "traveler_revisions" WHERE "traveler_revision_id" = CAST(${winner.receipt.bindings.travelerDraftRevisionId} AS uuid) AND "origin_type" = 'BUILD_INITIATION') AS "travelerDrafts",
        (SELECT count(*) FROM "idempotency_records" WHERE "organization_id" = CAST(${organizationId} AS uuid) AND "scope" = 'build.initiation.release' AND "key" IN (${firstInput.idempotencyKey}, ${secondInput.idempotencyKey})) AS "idempotencyRecords"
    `;
    expect(counts).toEqual({
      builds: 1n,
      receipts: 1n,
      sourceSets: 1n,
      tailoringEfforts: 1n,
      assuranceCases: 1n,
      workPlans: 1n,
      travelerDrafts: 1n,
      idempotencyRecords: 1n,
    });
  });

  it('makes identity and creation provenance immutable and overwrites forged transaction ids', async () => {
    const id = await createAuditedDraft();

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          UPDATE "build_initiations"
          SET "created_at" = "created_at" + INTERVAL '1 second', "version" = 2
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `;
        await insertActivityEvent(transaction, {
          action: 'build.initiation.saved',
          objectId: id,
        });
      }),
    ).rejects.toThrow(/identity and creation provenance are immutable/iu);

    let eventId = '';
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        UPDATE "build_initiations"
        SET "version" = 2, "transaction_id" = 0
        WHERE "build_initiation_id" = CAST(${id} AS uuid)
      `;
      await insertBuildInitiationRevision(transaction, id, 2);
      eventId = await insertActivityEvent(transaction, {
        action: 'build.initiation.saved',
        objectId: id,
      });
    });

    const [pair] = await prisma.$queryRaw<Array<{ rowTx: bigint; eventTx: bigint }>>`
      SELECT draft."transaction_id" AS "rowTx", event."transaction_id" AS "eventTx"
      FROM "build_initiations" draft
      JOIN "activity_events" event
        ON event."activity_event_id" = CAST(${eventId} AS uuid)
      WHERE draft."build_initiation_id" = CAST(${id} AS uuid)
    `;
    expect(pair?.rowTx).toBe(pair?.eventTx);
    expect(pair?.rowTx).not.toBe(0n);
  });

  it('makes revision snapshots immutable retained records', async () => {
    const id = await createAuditedDraft();
    const [revision] = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "build_initiation_revision_id" AS "id"
      FROM "build_initiation_revisions"
      WHERE "organization_id" = CAST(${organizationId} AS uuid)
        AND "build_initiation_id" = CAST(${id} AS uuid)
        AND "version" = 1
    `;
    if (!revision) {
      throw new Error('Expected the audited BUILD-02 draft to retain its version-one revision.');
    }

    await expect(
      prisma.$transaction(
        (transaction) =>
          transaction.$executeRaw`
            UPDATE "build_initiation_revisions"
            SET "updated_at" = "updated_at" + INTERVAL '1 second'
            WHERE "build_initiation_revision_id" = CAST(${revision.id} AS uuid)
          `,
      ),
    ).rejects.toThrow(/revision snapshots are immutable retained records/iu);

    await expect(
      prisma.$transaction(
        (transaction) =>
          transaction.$executeRaw`
            DELETE FROM "build_initiation_revisions"
            WHERE "build_initiation_revision_id" = CAST(${revision.id} AS uuid)
          `,
      ),
    ).rejects.toThrow(/revision snapshots are immutable retained records/iu);

    await expect(
      prisma.$transaction((transaction) =>
        transaction.$executeRawUnsafe('TRUNCATE TABLE "build_initiation_revisions"'),
      ),
    ).rejects.toThrow(
      /revision snapshots are immutable retained records|cannot truncate|foreign key/iu,
    );

    expect(await revisionExists(revision.id)).toBe(true);
  });

  it('rejects build DELETE and protects TRUNCATE through its guard and composite revision FK', async () => {
    const id = await createAuditedDraft();

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          DELETE FROM "build_initiations"
          WHERE "build_initiation_id" = CAST(${id} AS uuid)
        `;
        throw new Error('DELETE unexpectedly passed the BUILD-02 retention guard.');
      }),
    ).rejects.toThrow(/retained records and cannot be deleted/iu);
    expect(await buildExists(id)).toBe(true);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRawUnsafe('TRUNCATE TABLE "build_initiations"');
        throw new Error('TRUNCATE unexpectedly passed the BUILD-02 retention guard.');
      }),
    ).rejects.toThrow(/retained records and cannot be deleted|cannot truncate|foreign key/iu);
    expect(await buildExists(id)).toBe(true);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRawUnsafe(
          'TRUNCATE TABLE "build_initiations", "build_initiation_revisions"',
        );
        throw new Error('Composite TRUNCATE unexpectedly passed the BUILD-02 retention guards.');
      }),
    ).rejects.toThrow(
      /retained records and cannot be deleted|immutable retained records|cannot truncate|foreign key/iu,
    );
    expect(await buildExists(id)).toBe(true);
  });
});
