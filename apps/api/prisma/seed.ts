// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { config as loadEnv } from 'dotenv';

// These scripts run with their working directory inside apps/api, because tsx
// resolves its tsconfig from the cwd and only the API project's config enables
// the decorators the work service's providers carry (D-0030). Plain
// `dotenv/config` would then look for a .env beside apps/api rather than the
// one at the repository root. Both locations are offered so the script also
// works when run from the root directly; dotenv takes the first that exists.
loadEnv({ path: ['../../.env', '.env'] });

import { createHash } from 'node:crypto';

import { v7 as uuidv7 } from 'uuid';

import { PrismaPg } from '@prisma/adapter-pg';
import { evaluateRevisionTransitionAuthorization } from '@forgeops/policy';
import {
  INITIAL_ROLE_DEFINITIONS,
  OrganizationSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_SITE_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_SEED_SESSION_IDS,
  SYNTHETIC_WORK_ITEM_TITLES,
  MES0_COMMIT_TIME,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PUMP_COVER_IDS,
  MES0_DISPLAY,
  MES0_OPERATOR_SESSION_ID,
  MES3_SYNTHETIC_VISIBILITY,
  hashCanonicalJson,
  normalizeWorkItemTitle,
  type AuthenticatedPrincipal,
  type RequirementImportEnvelope,
} from '@forgeops/shared';

import { AuditService } from '../src/audit/audit.service';
import { DirectoryService } from '../src/directory/directory.service';
import { PrismaDirectoryStore } from '../src/directory/prisma-directory.store';
import { PrismaClient } from '../src/generated/prisma/client';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../src/policy/policy.service';
import { PrismaProgramsStore } from '../src/programs/prisma-programs.store';
import { ProgramsService } from '../src/programs/programs.service';
import { PrismaWorkStore } from '../src/work/prisma-work.store';
import { WorkService } from '../src/work/work.service';
import { hashPassword } from '../src/identity/credentials/password-hasher';
import {
  SYNTHETIC_T2_TAILORING_FIXTURE,
  TailoringDemoFixtureService,
} from '../src/tailoring/tailoring-demo-fixture';
import { PrismaTailoringStore } from '../src/tailoring/prisma-tailoring.store';
import { TailoringService } from '../src/tailoring/tailoring.service';
import { AdjudicationDemoFixtureService } from '../src/adjudication/adjudication-demo-fixture';
import { ProcessAssurancePilotFixtureService } from '../src/process-assurance/pilot-fixture';
import { PrismaProcessAssuranceStore } from '../src/process-assurance/prisma-process-assurance.store';
import { ProcessAssuranceService } from '../src/process-assurance/process-assurance.service';
import { PrismaRelationshipsStore } from '../src/relationships/prisma-relationships.store';
import { RelationshipsService } from '../src/relationships/relationships.service';
import { PrismaEvidenceStore } from '../src/evidence/prisma-evidence.store';
import { EvidenceService } from '../src/evidence/evidence.service';
import { PrismaBaselinesStore } from '../src/baselines/prisma-baselines.store';
import { BaselinesService } from '../src/baselines/baselines.service';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  DecisionCreateRequestSchema,
  DecisionRevisionCreateRequestSchema,
  RiskCreateRequestSchema,
  RiskRevisionCreateRequestSchema,
  type DecisionDetail,
  type RiskDetail,
} from '@forgeops/shared';
import { DecisionsService } from '../src/decisions/decisions.service';
import { PrismaDecisionsStore } from '../src/decisions/prisma-decisions.store';
import { RisksService } from '../src/risks/risks.service';
import { PrismaRisksStore } from '../src/risks/prisma-risks.store';
import { PrismaMesTravelerStore } from '../src/mes-traveler/prisma-mes-traveler.store';
import { observeMes3SeedWorkOrder, seedMes3PumpCoverTravelerDraft } from './mes3-seed';
import { PrismaMesSupplierStore } from '../src/mes-supplier/prisma-mes-supplier.store';
import { seedMes1PumpCoverSupplierQuality } from '../src/mes-supplier/mes1-seed';
import { PrismaMesCompetencyStore } from '../src/mes-competency/prisma-mes-competency.store';
import { seedMes2PumpCoverCompetency } from '../src/mes-competency/mes2-seed';
import { PrismaMesEquipmentStore } from '../src/mes-equipment/prisma-mes-equipment.store';
import { seedMes2aPumpCoverMasters } from '../src/mes-equipment/mes2a-seed';
import { PrismaMesExecutionStore } from '../src/mes-execution/prisma-mes-execution.store';
import { PrismaMesNcrStore } from '../src/mes-ncr/prisma-mes-ncr.store';
import { PrismaMes5Store } from '../src/mes5/prisma-mes5.store';
import { seedUxT01aPumpCoverGoldenThread } from './ux-t01a-seed';
import { UX_T01A_PUMP_COVER_FIXTURE } from './ux-t01a-profile';

const connectionString = process.env['DATABASE_URL'];

if (!connectionString) {
  throw new Error('DATABASE_URL is required to seed the database.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function seed(): Promise<void> {
  const organization = OrganizationSchema.omit({
    createdAt: true,
    updatedAt: true,
  }).parse({
    id: SYNTHETIC_ORGANIZATION_ID,
    legalName: 'Synthetic Forgeworks Organization',
    displayName: 'Synthetic Forgeworks',
    status: 'ACTIVE',
    timezone: 'UTC',
    dataRetentionPolicy: {
      fixture: true,
      description: 'Synthetic M0 development configuration',
    },
    securityConfiguration: {
      fixture: true,
      controlledDataAdmitted: false,
      ai: {
        allowedProviders: [{ kind: 'fake' }, { kind: 'openai' }],
      },
    },
  });

  await prisma.organization.upsert({
    where: {
      id: organization.id,
    },
    create: organization,
    update: {
      displayName: organization.displayName,
      status: organization.status,
      timezone: organization.timezone,
      dataRetentionPolicy: organization.dataRetentionPolicy,
      securityConfiguration: organization.securityConfiguration,
    },
  });

  await prisma.site.upsert({
    where: {
      id: SYNTHETIC_SITE_ID,
    },
    create: {
      id: SYNTHETIC_SITE_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      name: 'Synthetic North Works',
      address: {
        fixture: true,
        locality: 'Fictional',
        country: 'XX',
      },
      timezone: 'UTC',
      operatingCalendar: {
        fixture: true,
        schedule: 'synthetic-only',
      },
      securityClassification: 'SYNTHETIC',
      status: 'ACTIVE',
    },
    update: {
      name: 'Synthetic North Works',
      timezone: 'UTC',
      status: 'ACTIVE',
    },
  });

  for (const definition of INITIAL_ROLE_DEFINITIONS) {
    await prisma.role.upsert({
      where: {
        organizationId_key: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          key: definition.key,
        },
      },
      create: {
        id: SYNTHETIC_ROLE_IDS[definition.key],
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        ...definition,
        active: true,
        system: true,
      },
      update: {
        name: definition.name,
        description: definition.description,
        active: true,
        system: true,
      },
    });
  }

  const seedPassword =
    process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ??
    (process.env['NODE_ENV'] === 'production' ? undefined : 'synthetic-only-change-me');
  const seedPasswordHash = seedPassword ? await hashPassword(seedPassword) : null;
  const adminPersonId = SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId;

  // Two passes on purpose. Every role assignment records the administrator as
  // its granting person, so on a fresh database every person must exist before
  // any assignment is written; a single interleaved pass violates the
  // assigned-by foreign key for the roles ordered ahead of the administrator.
  for (const definition of INITIAL_ROLE_DEFINITIONS) {
    const person = SYNTHETIC_ROLE_PEOPLE[definition.key];

    await prisma.person.upsert({
      where: {
        id: person.personId,
      },
      create: {
        id: person.personId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        displayName: person.displayName,
        email: person.email,
        normalizedEmail: person.email,
        title: person.title,
        department: 'Synthetic operations',
        siteId: SYNTHETIC_SITE_ID,
        status: 'ACTIVE',
        skillsAndQualifications: {
          fixture: true,
        },
        availabilityRules: {
          fixture: true,
        },
      },
      update: {
        displayName: person.displayName,
        email: person.email,
        normalizedEmail: person.email,
        siteId: SYNTHETIC_SITE_ID,
        status: 'ACTIVE',
      },
    });
  }

  for (const definition of INITIAL_ROLE_DEFINITIONS) {
    const person = SYNTHETIC_ROLE_PEOPLE[definition.key];

    await prisma.roleAssignment.upsert({
      where: {
        organizationId_personId_roleId: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          roleId: SYNTHETIC_ROLE_IDS[definition.key],
        },
      },
      create: {
        id: person.roleAssignmentId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: person.personId,
        roleId: SYNTHETIC_ROLE_IDS[definition.key],
        assignedByPersonId: adminPersonId,
      },
      update: {
        assignedByPersonId: adminPersonId,
      },
    });

    if (seedPasswordHash) {
      const identity = await prisma.authIdentity.upsert({
        where: {
          organizationId_provider_subject: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            provider: 'CREDENTIALS',
            subject: person.email,
          },
        },
        create: {
          id: person.identityId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          provider: 'CREDENTIALS',
          subject: person.email,
          normalizedEmail: person.email,
          active: true,
        },
        update: {
          personId: person.personId,
          normalizedEmail: person.email,
          active: true,
        },
      });

      await prisma.credentialSecret.upsert({
        where: {
          identityId: identity.id,
        },
        create: {
          identityId: identity.id,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          passwordHash: seedPasswordHash,
          requiresReset: false,
        },
        update: {
          passwordHash: seedPasswordHash,
          requiresReset: false,
        },
      });
    }
  }

  await prisma.program.upsert({
    where: {
      id: SYNTHETIC_PROGRAM_ID,
    },
    create: {
      id: SYNTHETIC_PROGRAM_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      name: 'Synthetic Forgeworks Program',
      description: 'Obviously fictional program envelope for the M0 pilot demo.',
      status: 'ACTIVE',
    },
    update: {
      name: 'Synthetic Forgeworks Program',
      status: 'ACTIVE',
    },
  });

  await prisma.project.upsert({
    where: {
      id: SYNTHETIC_PROJECT_ID,
    },
    create: {
      id: SYNTHETIC_PROJECT_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      programId: SYNTHETIC_PROGRAM_ID,
      name: 'Synthetic Pilot Project',
      description: 'Pilot-shaped synthetic project every seeded role can view.',
      status: 'ACTIVE',
      leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    },
    update: {
      name: 'Synthetic Pilot Project',
      status: 'ACTIVE',
      leadPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    },
  });

  await seedWorkItems();
  await seedDependencyDemo();
  await seedPriorityConflictDemo();
  await seedTailoringDemo();
  await seedUxT01aPumpCoverRequirements();
  await seedAdjudicationDemo();
  await seedProcessAssuranceDemo();
  await seedM24Demo();
  await seedM24Demo('UX_T01A');
  await seedMes3PumpCoverGoldenThread();
  await seedMes1PumpCoverSupplierQualityFixture();
  await seedMes2PumpCoverCompetencyFixture();
  await seedMes2aPumpCoverGoldenThread();
  await seedUxT01aPumpCoverExecutionFixture();
  await seedM25Pilot();
  // All fixture writes above require live FK-bound sessions. Revoke the
  // predictable audit identities only after the complete seed transaction
  // sequence has finished.
  await revokeSyntheticFixtureSessions();
}

/**
 * M1.2. Three synthetic work items: two awaiting triage whose titles differ
 * only in casing, punctuation and one abbreviation — so the duplicate-candidate
 * surface finds something real on a fresh seed — and one already triaged, so
 * the queue has a non-member to exclude.
 *
 * Seeded **through the work service**, not with direct Prisma writes.
 *
 * The previous version wrote the rows directly and justified it in a comment:
 * a seed has no authenticated principal, and the audit rule governs the running
 * application rather than the fixture that fills an empty database. That was an
 * exemption invented in a code comment rather than recorded as a decision, and
 * the convention it waived has no seed carve-out. Going through the service
 * costs a little speed and buys three things: seeded rows carry the audit trail
 * a real create leaves, the fixture cannot drift from the rules, and a broken
 * service fails the seed instead of quietly producing rows the application
 * itself could never have created.
 *
 * Two principals, not one. The triaged example needs an owner, and D-0028
 * forbids an assignment authority naming *itself* into a slot that authorizes a
 * later act — so the authority assigns the owner and the owner is somebody
 * else. That the fixture has to obey this is the point of the exercise.
 */
async function seedWorkItems(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;
  const service = new WorkService(
    new PrismaWorkStore(database, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    {
      snapshot: async () => ({
        requiredEvidenceAndPassingVerification: true,
        verificationRetractable: true,
      }),
    },
  );

  const requester: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    sessionId: SYNTHETIC_SEED_SESSION_IDS.REQUESTER,
    displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };

  const triageAuthority: AuthenticatedPrincipal = {
    ...requester,
    personId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    sessionId: SYNTHETIC_SEED_SESSION_IDS.TRIAGE_AUTHORITY,
    displayName: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  };

  const items = [
    {
      title: SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE,
      description: 'Synthetic fixture describing nothing that happened anywhere.',
      triage: false,
    },
    {
      title: SYNTHETIC_WORK_ITEM_TITLES.NEAR_DUPLICATE,
      description:
        'Synthetic near-duplicate of the fixture above, filed separately so triage sees both.',
      triage: false,
    },
    {
      title: SYNTHETIC_WORK_ITEM_TITLES.TRIAGED,
      description:
        'Synthetic fixture that already carries the owner and priority triage establishes.',
      triage: true,
    },
    {
      title: UX_T01A_PUMP_COVER_FIXTURE.workTitle,
      description:
        'Synthetic-only work binding the pump-cover requirement, execution, NCR, and evidence chain.',
      triage: true,
    },
  ];

  // Idempotency without deterministic ids. The service mints its own, so a
  // re-run recognises the fixture by what it *is* rather than by a primary key
  // the seed chose — and nothing is rewritten, because rewriting a progressed
  // item is exactly what the transition contract exists to prevent.
  const existing = await prisma.workItem.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      normalizedTitle: { in: items.map((item) => normalizeWorkItemTitle(item.title)) },
    },
    select: { normalizedTitle: true },
  });
  const seeded = new Set(existing.map((row) => row.normalizedTitle));

  for (const item of items) {
    if (seeded.has(normalizeWorkItemTitle(item.title))) {
      continue;
    }

    const created = await service.create(requester, {
      title: item.title,
      description: item.description,
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
      initialState: 'SUBMITTED',
      requestedDate: '2026-07-20T09:00:00.000Z',
    });

    if (!item.triage) {
      continue;
    }

    // Establish what triage owes, then take the transition — the same two steps
    // the triage surface performs, through the same contract.
    const established = await service.update(triageAuthority, created.id, {
      expectedVersion: created.version,
      accountableOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
      priority: 'P3',
      acceptanceCriteria: 'The synthetic fixture is accepted.',
    });

    await service.transition(triageAuthority, created.id, {
      to: 'TRIAGED',
      expectedVersion: established.version,
      idempotencyKey: `seed-triage-${created.id}`,
      rationale: 'Synthetic fixture triaged by the seed.',
    });
  }
}

/** M1.4 synthetic demo: the triaged fixture is an open predecessor for the
 * awaiting-triage fixture, so the dependency endpoint and Ready guard have a
 * real, bounded edge to show on a fresh checkout. */
async function seedDependencyDemo(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;
  const service = new WorkService(
    new PrismaWorkStore(database, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    {
      snapshot: async () => ({
        requiredEvidenceAndPassingVerification: true,
        verificationRetractable: true,
      }),
    },
  );
  const actor: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    sessionId: SYNTHETIC_SEED_SESSION_IDS.TRIAGE_AUTHORITY,
    displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };

  const [predecessor, successor] = await Promise.all([
    prisma.workItem.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        normalizedTitle: normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.TRIAGED),
      },
      select: { id: true },
    }),
    prisma.workItem.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        normalizedTitle: normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE),
      },
      select: { id: true },
    }),
  ]);

  if (!predecessor || !successor) {
    return;
  }

  const existing = await prisma.workDependency.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      predecessorWorkItemId: predecessor.id,
      successorWorkItemId: successor.id,
      type: 'FINISH_TO_START',
    },
    select: { id: true },
  });

  if (!existing) {
    await service.createDependency(actor, successor.id, {
      predecessorWorkItemId: predecessor.id,
      type: 'FINISH_TO_START',
      rationale: 'Synthetic demo prerequisite for the M1.4 readiness guard.',
    });
  }
}

/**
 * M1.3b synthetic demo: two different requesters give the same execution
 * holder active work at different approved priorities. The second triage edit
 * causes the real store detector to create an immutable pair snapshot routed
 * to the seeded Functional Manager; no conflict row is written directly here.
 */
async function seedPriorityConflictDemo(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;
  const service = new WorkService(
    new PrismaWorkStore(database, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    {
      snapshot: async () => ({
        requiredEvidenceAndPassingVerification: true,
        verificationRetractable: true,
      }),
    },
  );

  const basePrincipal: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    sessionId: SYNTHETIC_SEED_SESSION_IDS.REQUESTER,
    displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const triageAuthority: AuthenticatedPrincipal = {
    ...basePrincipal,
    personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    sessionId: SYNTHETIC_SEED_SESSION_IDS.TRIAGE_AUTHORITY,
    displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  };
  const fixtures = [
    {
      title: SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_FIRST,
      requester: SYNTHETIC_ROLE_PEOPLE.ENGINEER,
      priority: 'P2' as const,
    },
    {
      title: SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_SECOND,
      requester: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR,
      priority: 'P3' as const,
    },
  ];

  for (const fixture of fixtures) {
    const existing = await prisma.workItem.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        normalizedTitle: normalizeWorkItemTitle(fixture.title),
      },
      select: {
        id: true,
        version: true,
        state: true,
        priority: true,
        accountableOwnerPersonId: true,
      },
    });

    const requester: AuthenticatedPrincipal = {
      ...basePrincipal,
      personId: fixture.requester.personId,
      displayName: fixture.requester.displayName,
      email: fixture.requester.email,
      roleKeys:
        fixture.requester === SYNTHETIC_ROLE_PEOPLE.ENGINEER
          ? ['ENGINEER']
          : ['TECHNICIAN_OPERATOR'],
    };
    const item = existing
      ? existing
      : await service.create(requester, {
          title: fixture.title,
          description: 'Synthetic fixture for competing-priority escalation.',
          type: 'TASK',
          projectId: SYNTHETIC_PROJECT_ID,
          requesterUrgency: fixture.priority,
          initialState: 'SUBMITTED',
          requestedDate: '2026-07-20T10:00:00.000Z',
        });

    if (
      item.state === 'TRIAGED' &&
      item.priority === fixture.priority &&
      item.accountableOwnerPersonId === SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId
    ) {
      continue;
    }

    const currentVersion = item.version;
    const established = await service.update(triageAuthority, item.id, {
      expectedVersion: currentVersion,
      accountableOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      priority: fixture.priority,
      acceptanceCriteria: 'The synthetic competing-priority fixture is accepted.',
    });

    let current = established;
    if (current.state === 'DRAFT') {
      current = await service.transition(triageAuthority, current.id, {
        to: 'SUBMITTED',
        expectedVersion: current.version,
        idempotencyKey: `seed-priority-submit-${current.id}-${String(current.version)}`,
        rationale: 'Submitted for the synthetic priority-conflict demo.',
      });
    }

    if (current.state === 'SUBMITTED') {
      await service.transition(triageAuthority, current.id, {
        to: 'TRIAGED',
        expectedVersion: current.version,
        idempotencyKey: `seed-priority-triage-${current.id}-${String(current.version)}`,
        rationale: 'Triaged for the synthetic priority-conflict demo.',
      });
    }
  }
}

/**
 * T2 operational acceptance needs a real, browser-reachable corpus on a fresh
 * checkout. The fixture service keeps the untrusted import shape internal: it
 * hashes one fixture byte stream, parses those same bytes, and uses the real
 * TailoringService import path rather than writing requirements directly.
 */
async function seedTailoringDemo(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const database = prisma as unknown as PrismaService;

  await new TailoringDemoFixtureService(database, audit).seed();
}

/**
 * UX-T01A adds one content-addressed corpus to the existing released synthetic
 * source revision. The import and assessment go through the production
 * tailoring service; stable file bytes/source tag are the idempotent identity.
 */
async function seedUxT01aPumpCoverRequirements(): Promise<void> {
  const fixturePath = resolve(
    __dirname,
    './fixtures/synthetic-ux-t01a-pump-cover-requirements.json',
  );
  const bytes = await readFile(fixturePath);
  const parsed = JSON.parse(bytes.toString('utf8')) as { rows?: unknown[] };
  if (!Array.isArray(parsed.rows) || parsed.rows.length !== 1) {
    throw new Error('UX-T01A seed requires exactly one synthetic pump-cover requirement.');
  }
  const sourceFileSha256 = createHash('sha256').update(bytes).digest('hex');
  const sourceRevision = await prisma.documentRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      state: 'RELEASED',
      document: { documentNumber: SYNTHETIC_T2_TAILORING_FIXTURE.documentNumber },
    },
    select: { id: true },
  });
  if (!sourceRevision) {
    throw new Error('UX-T01A seed requires the released synthetic tailoring source revision.');
  }

  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const database = prisma as unknown as PrismaService;
  const tailoring = new TailoringService(
    new PrismaTailoringStore(database, audit),
    new PolicyService(DEFAULT_POLICY_ENGINE),
  );
  const quality = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const principal: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: quality.personId,
    sessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const request: RequirementImportEnvelope = {
    documentRevisionId: sourceRevision.id,
    sourceFileSha256,
    sourceFileName: UX_T01A_PUMP_COVER_FIXTURE.sourceFileName,
    rows: parsed.rows,
  };
  const imported = await tailoring.importRequirements(principal, request);
  if (!imported.accepted || imported.importedCount !== 1) {
    throw new Error('UX-T01A pump-cover requirement import was refused.');
  }

  const requirement = await prisma.sourceRequirement.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      sourceTag: UX_T01A_PUMP_COVER_FIXTURE.sourceTag,
      requirementSet: {
        sourceFileName: UX_T01A_PUMP_COVER_FIXTURE.sourceFileName,
        sourceFileSha256,
      },
    },
    include: { assessments: { where: { projectId: SYNTHETIC_PROJECT_ID, supersededAt: null } } },
  });
  const scheme = await prisma.tailoringScheme.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      isActive: true,
    },
  });
  if (!requirement || !scheme) {
    throw new Error('UX-T01A seed could not resolve its requirement or active tailoring scheme.');
  }
  if (requirement.assessments.length === 0) {
    await tailoring.recordAssessment(principal, {
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: requirement.id,
      applicability: 'APPLICABLE',
      tailoringSchemeId: scheme.id,
      code: 'APPLY_AS_WRITTEN',
      rationale:
        'The synthetic pump-cover golden thread applies as written inside the synthetic project only.',
      evidence: [],
      supersedesAssessmentId: null,
    });
  }
}

/**
 * D-0054 adds only the immutable synthetic pack configuration. The public
 * session/workbench flow remains responsible for creating an actual session.
 */
async function seedAdjudicationDemo(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const database = prisma as unknown as PrismaService;

  await new AdjudicationDemoFixtureService(database, audit).seed();
}

async function revokeSyntheticFixtureSessions(): Promise<void> {
  await prisma.authSession.updateMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      id: {
        in: [
          '0190f000-0000-7000-8000-0000000000a1',
          '0190f000-0000-7000-8000-0000000000a2',
          '0190f000-0000-7000-8000-0000000000a3',
          '0190f000-0000-7000-8000-0000000000a4',
          '0190f000-0000-7000-8000-0000000000a5',
          '0190f000-0000-7000-8000-0000000000a6',
          '0190f000-0000-7000-8000-0000000000a7',
          '0190f000-0000-7000-8000-0000000000a8',
          '0190f000-0000-7000-8000-0000000000a9',
          '0190f000-0000-7000-8000-0000000000aa',
          '0190f000-0000-7000-8000-0000000000c0',
          '0190f000-0000-7000-8000-0000000000c3',
          '0190f000-0000-7000-8000-0000000000c4',
          MES0_OPERATOR_SESSION_ID,
        ],
      },
    },
    data: { revokedAt: new Date('2026-08-18T00:00:00.000Z') },
  });
}

async function seedProcessAssuranceDemo(): Promise<void> {
  // These sessions exist only to satisfy the actor-session foreign keys on
  // synthetic fixture records. They must never be usable as login sessions.
  const processAssuranceSessions = [
    {
      id: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
      person: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER,
    },
    {
      id: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.ENGINEER_REVIEWER,
      person: SYNTHETIC_ROLE_PEOPLE.ENGINEER,
    },
    {
      id: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.MANUFACTURING_REVIEWER,
      person: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER,
    },
    {
      id: MES0_OPERATOR_SESSION_ID,
      person: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR,
    },
  ] as const;

  for (const session of processAssuranceSessions) {
    const identity = await prisma.authIdentity.upsert({
      where: {
        organizationId_provider_subject: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          provider: 'CREDENTIALS',
          subject: session.person.email,
        },
      },
      create: {
        id: session.person.identityId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: session.person.personId,
        provider: 'CREDENTIALS',
        subject: session.person.email,
        normalizedEmail: session.person.email,
        active: true,
      },
      update: {
        personId: session.person.personId,
        normalizedEmail: session.person.email,
        active: true,
      },
    });

    await prisma.authSession.upsert({
      where: { id: session.id },
      create: {
        id: session.id,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: session.person.personId,
        identityId: identity.id,
        tokenHash: createHash('sha256')
          .update(`synthetic-process-assurance-session:${session.id}`)
          .digest('hex'),
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        revokedAt: null,
      },
      update: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: session.person.personId,
        identityId: identity.id,
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        revokedAt: null,
      },
    });
  }

  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;
  const store = new PrismaProcessAssuranceStore(database, audit);
  const directory = new DirectoryService(new PrismaDirectoryStore(database, audit), policy);
  const service = new ProcessAssuranceService(
    store,
    policy,
    directory,
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
  );
  await new ProcessAssurancePilotFixtureService(store, service).seed();
}

async function seedM25Pilot(): Promise<void> {
  // M2.5 fixture sessions are audit/FK identities, not bearer credentials.
  const m25FixturePath = resolve(__dirname, './fixtures/synthetic-m25-pilot-requirements.json');
  const m25Bytes = await readFile(m25FixturePath);
  const m25Parsed = JSON.parse(m25Bytes.toString('utf8')) as { rows: unknown[] };
  if (!m25Parsed?.rows || m25Parsed.rows.length !== 24) {
    throw new Error('M2.5 seed requires exactly 24 synthetic pilot requirement rows.');
  }
  const m25SourceSha = createHash('sha256').update(m25Bytes).digest('hex');

  const M25_FIXTURE = {
    documentNumber: 'SYN-FORGEOPS-M25-PILOT',
    documentTitle: 'Synthetic M2.5 pilot source',
    revisionLabel: 'M25-PILOT-1',
    sourceFileName: 'synthetic-m25-pilot-requirements.json',
    sourceExternalReference: 'synthetic://forgeops/m2.5/pilot-requirements',
  } as const;

  const M25_SESSIONS = {
    IMPORTER: '0190f000-0000-7000-8000-0000000000a1',
    AUTHOR: '0190f000-0000-7000-8000-0000000000a2',
    REVIEWER: '0190f000-0000-7000-8000-0000000000a3',
    RELEASER: '0190f000-0000-7000-8000-0000000000a4',
    NA_REQUESTER: '0190f000-0000-7000-8000-0000000000a5',
    NA_APPROVER: '0190f000-0000-7000-8000-0000000000a6',
    DECISION_CREATOR: '0190f000-0000-7000-8000-0000000000a7',
    RISK_CREATOR: '0190f000-0000-7000-8000-0000000000a8',
    CHAIN_ACTOR: '0190f000-0000-7000-8000-0000000000a9',
    OWNER_MANAGER: '0190f000-0000-7000-8000-0000000000aa',
  } as const;

  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;

  const tailoring = new TailoringService(new PrismaTailoringStore(database, audit), policy);
  const relationships = new RelationshipsService(
    new PrismaRelationshipsStore(database, audit),
    policy,
  );
  const evidence = new EvidenceService(
    new PrismaEvidenceStore(database, audit),
    policy,
    relationships,
  );
  const work = new WorkService(
    new PrismaWorkStore(database, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    evidence,
  );
  const decisions = new DecisionsService(
    new PrismaDecisionsStore(database, audit),
    policy,
    relationships,
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    {
      validateDecisionProposalForAcceptance: async () => null,
    },
  );
  const risks = new RisksService(
    new PrismaRisksStore(database, audit),
    policy,
    relationships,
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
  );

  const engineer = SYNTHETIC_ROLE_PEOPLE.ENGINEER;
  const quality = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const program = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER;
  const functional = SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER;
  const docAdmin = SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN;
  const mfg = SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER;

  const m25Sessions = [
    { id: M25_SESSIONS.IMPORTER, person: quality },
    { id: M25_SESSIONS.AUTHOR, person: engineer },
    { id: M25_SESSIONS.REVIEWER, person: quality },
    { id: M25_SESSIONS.RELEASER, person: docAdmin },
    { id: M25_SESSIONS.NA_REQUESTER, person: engineer },
    { id: M25_SESSIONS.NA_APPROVER, person: quality },
    { id: M25_SESSIONS.DECISION_CREATOR, person: quality },
    { id: M25_SESSIONS.RISK_CREATOR, person: engineer },
    { id: M25_SESSIONS.CHAIN_ACTOR, person: program },
    { id: M25_SESSIONS.OWNER_MANAGER, person: functional },
  ] as const;
  for (const session of m25Sessions) {
    const identity = await prisma.authIdentity.findUnique({
      where: {
        organizationId_provider_subject: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          provider: 'CREDENTIALS',
          subject: session.person.email,
        },
      },
    });
    if (!identity || identity.personId !== session.person.personId) {
      throw new Error(`M2.5 seed could not resolve identity for ${session.person.email}.`);
    }
    await prisma.authSession.upsert({
      where: { id: session.id },
      create: {
        id: session.id,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: session.person.personId,
        identityId: identity.id,
        tokenHash: createHash('sha256').update(`synthetic-m25-session:${session.id}`).digest('hex'),
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        revokedAt: null,
      },
      update: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        personId: session.person.personId,
        identityId: identity.id,
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
        revokedAt: null,
      },
    });
  }

  const importer: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: quality.personId,
    sessionId: M25_SESSIONS.IMPORTER,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const naRequester: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: engineer.personId,
    sessionId: M25_SESSIONS.NA_REQUESTER,
    displayName: engineer.displayName,
    email: engineer.email,
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const naApprover: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: quality.personId,
    sessionId: M25_SESSIONS.NA_APPROVER,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const decisionCreator: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: quality.personId,
    sessionId: M25_SESSIONS.DECISION_CREATOR,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const riskCreator: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: engineer.personId,
    sessionId: M25_SESSIONS.RISK_CREATOR,
    displayName: engineer.displayName,
    email: engineer.email,
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const chainActor: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: program.personId,
    sessionId: M25_SESSIONS.CHAIN_ACTOR,
    displayName: program.displayName,
    email: program.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };

  // 1. Ensure released document revision (immutable) and requirement set (exactly once)
  let docRev = await prisma.documentRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionLabel: M25_FIXTURE.revisionLabel,
      state: 'RELEASED',
      contentHashDigest: m25SourceSha,
      externalReference: M25_FIXTURE.sourceExternalReference,
      document: { documentNumber: M25_FIXTURE.documentNumber },
    },
    include: { document: true },
  });

  if (!docRev) {
    // Create document + revision lifecycle through direct tx + audit (same pattern as T2 fixture)
    const authorP: AuthenticatedPrincipal = {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: engineer.personId,
      sessionId: M25_SESSIONS.AUTHOR,
      displayName: engineer.displayName,
      email: engineer.email,
      roleKeys: ['ENGINEER'],
      expiresAt: '2030-01-01T00:00:00.000Z',
    };
    const reviewerP: AuthenticatedPrincipal = {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: quality.personId,
      sessionId: M25_SESSIONS.REVIEWER,
      displayName: quality.displayName,
      email: quality.email,
      roleKeys: ['QUALITY_ENGINEER'],
      expiresAt: '2030-01-01T00:00:00.000Z',
    };
    const releaserP: AuthenticatedPrincipal = {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: docAdmin.personId,
      sessionId: M25_SESSIONS.RELEASER,
      displayName: docAdmin.displayName,
      email: docAdmin.email,
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      expiresAt: '2030-01-01T00:00:00.000Z',
    };

    await database.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          documentNumber: M25_FIXTURE.documentNumber,
          title: M25_FIXTURE.documentTitle,
        },
      });
      await audit.record(tx, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: authorP.personId,
        actorSessionId: authorP.sessionId,
        action: 'm25.seed.source_document.create',
        objectType: 'Document',
        objectId: doc.id,
        summary: 'Synthetic M2.5 pilot source document created.',
        details: { fixture: 'synthetic-m25-pilot' },
      });

      let rev = await tx.documentRevision.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          documentId: doc.id,
          revisionLabel: M25_FIXTURE.revisionLabel,
          state: 'DRAFT',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: m25SourceSha,
          externalReference: M25_FIXTURE.sourceExternalReference,
          authoredByPersonId: authorP.personId,
        },
      });
      await audit.record(tx, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: authorP.personId,
        actorSessionId: authorP.sessionId,
        action: 'm25.seed.source_revision.create',
        objectType: 'DocumentRevision',
        objectId: rev.id,
        summary: 'Synthetic M2.5 source revision created as draft.',
        details: { fixture: 'synthetic-m25-pilot' },
      });

      const transition = async (
        actor: AuthenticatedPrincipal,
        to: 'UNDER_REVIEW' | 'APPROVED' | 'RELEASED',
      ) => {
        const authorization = evaluateRevisionTransitionAuthorization({
          from: rev.state,
          to,
          actorRoleKeys: actor.roleKeys,
          actorIsAuthor: rev.authoredByPersonId === actor.personId,
        });
        if (authorization.effect !== 'ALLOW') {
          throw new Error(`M2.5 source revision transition ${rev.state} -> ${to} was denied.`);
        }
        const from = rev.state;
        rev = await tx.documentRevision.update({
          where: { id: rev.id },
          data: {
            state: to,
            ...(to === 'RELEASED' ? { releasedAt: new Date('2026-08-15T11:00:00.000Z') } : {}),
            version: { increment: 1 },
          },
        });
        await audit.record(tx, {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: actor.personId,
          actorSessionId: actor.sessionId,
          action: 'm25.seed.source_revision.transition',
          objectType: 'DocumentRevision',
          objectId: rev.id,
          summary: `Synthetic M2.5 source revision ${from} -> ${to}.`,
          details: { fixture: 'synthetic-m25-pilot', from, to },
        });
      };

      await transition(authorP, 'UNDER_REVIEW');
      await transition(reviewerP, 'APPROVED');
      await transition(releaserP, 'RELEASED');
    });

    docRev = await prisma.documentRevision.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        revisionLabel: M25_FIXTURE.revisionLabel,
        state: 'RELEASED',
        contentHashDigest: m25SourceSha,
      },
      include: { document: true },
    });
    if (!docRev) {
      throw new Error('M2.5 seed failed to produce released document revision.');
    }
  }

  // Import requirements if not already present for this revision+hash
  const existingSet = await prisma.requirementSet.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      documentRevisionId: docRev.id,
      sourceFileSha256: m25SourceSha,
    },
    include: { requirements: true },
  });

  let requirementSet = existingSet;
  if (!existingSet) {
    const importResult = await tailoring.importRequirements(importer, {
      documentRevisionId: docRev.id,
      sourceFileSha256: m25SourceSha,
      sourceFileName: M25_FIXTURE.sourceFileName,
      rows: m25Parsed.rows,
    });
    if (!importResult.accepted) {
      throw new Error('M2.5 pilot requirement import was refused.');
    }
    requirementSet = await prisma.requirementSet.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentRevisionId: docRev.id,
        sourceFileSha256: m25SourceSha,
      },
      include: { requirements: { orderBy: { ordinal: 'asc' } } },
    });
  }
  if (!requirementSet || requirementSet.requirements.length !== 24) {
    throw new Error('M2.5 seed must produce exactly 24 requirements from one revision.');
  }

  const byTag = new Map(requirementSet.requirements.map((r) => [r.sourceTag, r]));
  const reqComplete = byTag.get('SYN-M25-001');
  const reqMissingOwner = byTag.get('SYN-M25-002');
  const reqMissingMethod = byTag.get('SYN-M25-003');
  const reqMissingResult = byTag.get('SYN-M25-004');
  const reqMissingEvidence = byTag.get('SYN-M25-005');
  const reqNa = byTag.get('SYN-M25-006');
  if (
    !reqComplete ||
    !reqMissingOwner ||
    !reqMissingMethod ||
    !reqMissingResult ||
    !reqMissingEvidence ||
    !reqNa
  ) {
    throw new Error('M2.5 seed fixture requirements are missing expected tags.');
  }

  // Reuse the project's active vocabulary; a pilot must not displace it.
  const activeScheme = await prisma.tailoringScheme.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      isActive: true,
    },
  });
  const activeSchemeCodes = activeScheme
    ? await prisma.tailoringCode.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          tailoringSchemeId: activeScheme.id,
        },
      })
    : [];
  if (
    !activeScheme ||
    !activeSchemeCodes.some((code) => code.codeId === 'APPLY_AS_WRITTEN') ||
    !activeSchemeCodes.some((code) => code.codeId === 'NOT_APPLICABLE_TO_SYNTHETIC_SCOPE')
  ) {
    throw new Error('M2.5 seed requires the synthetic project active tailoring vocabulary.');
  }
  const schemeId = activeScheme.id;

  // 2. N/A row: independently approved NOT_APPLICABLE
  const existingNa = await prisma.tailoringAssessment.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: reqNa.id,
      supersededAt: null,
    },
  });
  if (!existingNa) {
    // Request by non-approver
    const reqNaObj = await tailoring.createApplicabilityRequest(naRequester, {
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: reqNa.id,
      applicability: 'NOT_APPLICABLE',
      tailoringSchemeId: schemeId,
      code: 'NOT_APPLICABLE_TO_SYNTHETIC_SCOPE',
      rationale: 'Synthetic pilot excludes cosmetic finish on internal test hardware.',
      supersedesAssessmentId: null,
    });
    // Approve by different QUALITY_ENGINEER
    await tailoring.approveApplicabilityRequest(naApprover, reqNaObj.id);
    // Record using the approved request id
    await tailoring.recordAssessment(naRequester, {
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: reqNa.id,
      applicability: 'NOT_APPLICABLE',
      tailoringSchemeId: schemeId,
      code: 'NOT_APPLICABLE_TO_SYNTHETIC_SCOPE',
      rationale: 'Synthetic pilot excludes cosmetic finish on internal test hardware.',
      evidence: [],
      supersedesAssessmentId: null,
      applicabilityRequestId: reqNaObj.id,
    });
  }

  const currentAssessments = await prisma.tailoringAssessment.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: { in: requirementSet.requirements.map((requirement) => requirement.id) },
      supersededAt: null,
    },
    select: { sourceRequirementId: true },
  });
  const assessedRequirementIds = new Set(
    currentAssessments.map((assessment) => assessment.sourceRequirementId),
  );
  for (const requirement of requirementSet.requirements) {
    if (requirement.id === reqNa.id || assessedRequirementIds.has(requirement.id)) continue;
    await tailoring.recordAssessment(importer, {
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: requirement.id,
      applicability: 'APPLICABLE',
      tailoringSchemeId: schemeId,
      code: 'APPLY_AS_WRITTEN',
      rationale: 'The synthetic M2.5 pilot applies this requirement as written.',
      evidence: [],
      supersedesAssessmentId: null,
    });
  }

  // 3. Create supporting work items (via service for audit)
  // Principals for legal transitions (must match ACTOR_RULES in policy)
  const ownerManager: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: functional.personId,
    sessionId: M25_SESSIONS.OWNER_MANAGER,
    displayName: functional.displayName,
    email: functional.email,
    roleKeys: ['FUNCTIONAL_MANAGER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const approver: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: quality.personId,
    sessionId: M25_SESSIONS.NA_APPROVER,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const executor: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: engineer.personId,
    sessionId: M25_SESSIONS.AUTHOR,
    displayName: engineer.displayName,
    email: engineer.email,
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const ensureWork = async (title: string, description: string, owner?: string) => {
    const norm = normalizeWorkItemTitle(title);
    const found = await prisma.workItem.findFirst({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, normalizedTitle: norm },
      select: { id: true, version: true, state: true, accountableOwnerPersonId: true },
    });
    if (found) return found;

    // Always start SUBMITTED (creatable). Never assign owner for explicit missing-owner cases.
    const created = await work.create(chainActor, {
      title,
      description,
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
      initialState: 'SUBMITTED',
      requestedDate: '2026-08-15T10:00:00.000Z',
    });
    let cur = created;

    // Legal path: SUBMITTED -> TRIAGED (OWNER_OR_MANAGER) only if owner provided
    if (owner) {
      const triaged = await work.update(ownerManager, cur.id, {
        expectedVersion: cur.version,
        accountableOwnerPersonId: owner,
        approverPersonId: approver.personId,
        executorPersonId: executor.personId,
        reviewerPersonIds: [approver.personId],
        priority: 'P3',
        targetDate: '2026-08-30T00:00:00.000Z',
        nextAction: 'Execute the synthetic M2.5 pilot work.',
        acceptanceCriteria: 'Synthetic M2.5 pilot acceptance.',
      });
      cur = triaged;

      cur = await work.transition(ownerManager, cur.id, {
        to: 'TRIAGED',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-TRIAGED`,
        rationale: 'Synthetic M2.5 pilot state.',
      });

      const approved = await work.transition(approver, cur.id, {
        to: 'APPROVED',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-APPROVED`,
        rationale: 'Synthetic M2.5 pilot state.',
      });
      cur = approved;

      const planned = await work.transition(ownerManager, cur.id, {
        to: 'PLANNED',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-PLANNED`,
        rationale: 'Synthetic M2.5 pilot state.',
      });
      cur = planned;

      const ready = await work.transition(ownerManager, cur.id, {
        to: 'READY',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-READY`,
        rationale: 'Synthetic M2.5 pilot state.',
      });
      cur = ready;

      const inProgress = await work.transition(executor, cur.id, {
        to: 'IN_PROGRESS',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-IN_PROGRESS`,
        rationale: 'Synthetic M2.5 pilot state.',
      });
      cur = inProgress;

      const complete = await work.transition(executor, cur.id, {
        to: 'COMPLETE',
        expectedVersion: cur.version,
        idempotencyKey: `m25-seed-${cur.id}-COMPLETE`,
        rationale: 'Synthetic M2.5 pilot state.',
      });
      cur = complete;
    }
    // If no owner, leave SUBMITTED (pre-triage) — satisfies MISSING_OWNER gap fixture.

    return cur;
  };

  // Create work items via legal transitions only. No default owner assignment.
  const wiComplete = await ensureWork(
    'M25-PILOT-COMPLETE-CHAIN',
    'Complete verification chain work item.',
    program.personId,
  );
  const wiNoOwner = await ensureWork(
    'M25-PILOT-NO-OWNER',
    'Submitted work item with no owner for MISSING_OWNER gap.',
  );
  const wiMissingMethod = await ensureWork(
    'M25-PILOT-MISSING-METHOD',
    'Has owner but no verification method.',
    program.personId,
  );
  const wiMissingResult = await ensureWork(
    'M25-PILOT-MISSING-RESULT',
    'Has method but not verified.',
    program.personId,
  );
  const wiMissingEvidenceBase = await ensureWork(
    'M25-PILOT-MISSING-EVIDENCE',
    'Verified method whose evidence is later retracted.',
    program.personId,
  );
  const wiMitigation = await ensureWork(
    'M25-PILOT-MITIGATION',
    'Mitigation work item for seeded risk.',
    mfg.personId,
  );

  // 4. Complete chain for SYN-M25-001: IMPLEMENTS, VERIFIES (verified), EVIDENCE_FOR (verified)
  const ensureImplements = async (reqId: string, wi: { id: string; version: number }) => {
    const ex = await prisma.relationship.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'IMPLEMENTS',
        sourceObjectId: reqId,
        targetObjectId: wi.id,
      },
    });
    if (ex) return ex;
    return relationships.create(chainActor, {
      type: 'IMPLEMENTS',
      source: { objectType: 'SourceRequirement', objectId: reqId, revision: null },
      target: {
        objectType: 'WorkItem',
        objectId: wi.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: wi.version },
      },
      sourceRationale: 'M2.5 synthetic pilot complete chain.',
    });
  };
  const ensureVerifies = async (wi: { id: string; version: number }, reqId: string) => {
    const ex = await prisma.relationship.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'VERIFIES',
        sourceObjectId: wi.id,
        targetObjectId: reqId,
      },
    });
    if (ex) return ex;
    return relationships.create(chainActor, {
      type: 'VERIFIES',
      source: {
        objectType: 'WorkItem',
        objectId: wi.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: wi.version },
      },
      target: { objectType: 'SourceRequirement', objectId: reqId, revision: null },
      sourceRationale: 'M2.5 synthetic pilot verification method.',
    });
  };

  // Evidence record + verification BEFORE VERIFIED transition (plan rule 4)
  const evRef = 'synthetic://m2.5/pilot-complete-evidence';
  let evRecRow = await prisma.evidenceRecord.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID, dataReference: evRef },
  });
  if (!evRecRow) {
    const createdEv = await evidence.createRecord(executor, {
      kind: 'SYNTHETIC_TEST_REPORT',
      contentHash: createHash('sha256').update('m25-pilot-complete-evidence').digest('hex'),
      originatingSystem: 'forgeops-seed-m2.5',
      dataReference: evRef,
      validityConditions: 'Synthetic only.',
      linkedRequirementId: reqComplete.id,
      linkedWorkItemId: wiComplete.id,
    });
    evRecRow = await prisma.evidenceRecord.findUnique({ where: { id: createdEv.id } });
  }
  if (!evRecRow) {
    throw new Error('M2.5 seed failed to create or locate complete-chain evidence record.');
  }
  const evVerifs = await evidence.listVerifications(approver, 'EvidenceRecord', evRecRow.id);
  if (evVerifs.at(-1)?.outcome !== 'VERIFIED') {
    await evidence.verify(approver, 'EvidenceRecord', evRecRow.id, {
      outcome: 'VERIFIED',
      rationale: 'M2.5 pilot verified evidence.',
    });
  }
  const evLink = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'EVIDENCE_FOR',
      sourceObjectId: evRecRow.id,
      targetObjectId: reqComplete.id,
    },
  });
  if (!evLink) {
    await relationships.create(chainActor, {
      type: 'EVIDENCE_FOR',
      source: { objectType: 'EvidenceRecord', objectId: evRecRow.id, revision: null },
      target: { objectType: 'SourceRequirement', objectId: reqComplete.id, revision: null },
      sourceRationale: 'M2.5 pilot evidence link.',
    });
  }

  // Now move complete work to VERIFIED (evidence already present and verified)
  const wiCompleteFresh = await prisma.workItem.findUniqueOrThrow({ where: { id: wiComplete.id } });
  if (wiCompleteFresh.state !== 'VERIFIED') {
    await work.transition(approver, wiComplete.id, {
      to: 'VERIFIED',
      expectedVersion: wiCompleteFresh.version,
      idempotencyKey: `m25-seed-${wiComplete.id}-VERIFIED`,
      rationale: 'M2.5 pilot verified result (evidence present).',
    });
  }
  const wiCompleteFinal = await prisma.workItem.findUniqueOrThrow({ where: { id: wiComplete.id } });
  await ensureImplements(reqComplete.id, wiCompleteFinal);
  await ensureVerifies(wiCompleteFinal, reqComplete.id);

  // Gap rows (isolated per plan rule 5; no default owners)
  await ensureImplements(reqMissingOwner.id, wiNoOwner);
  // wiNoOwner remains SUBMITTED (no owner) — MISSING_OWNER

  await ensureImplements(reqMissingMethod.id, wiMissingMethod);
  // Has owner but no VERIFIES — MISSING_METHOD

  await ensureImplements(reqMissingResult.id, wiMissingResult);
  await ensureVerifies(wiMissingResult, reqMissingResult.id);
  const missingResultEvidenceRef = 'synthetic://m2.5/pilot-missing-result-evidence';
  let missingResultEvidence = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: missingResultEvidenceRef,
    },
  });
  if (!missingResultEvidence) {
    const created = await evidence.createRecord(executor, {
      kind: 'SYNTHETIC_TEST_REPORT',
      contentHash: createHash('sha256').update('m25-pilot-missing-result-evidence').digest('hex'),
      originatingSystem: 'forgeops-seed-m2.5',
      dataReference: missingResultEvidenceRef,
      validityConditions: 'Synthetic only.',
      linkedRequirementId: reqMissingResult.id,
      linkedWorkItemId: wiMissingResult.id,
    });
    missingResultEvidence = await prisma.evidenceRecord.findUnique({ where: { id: created.id } });
  }
  if (!missingResultEvidence) {
    throw new Error('M2.5 seed failed to create missing-result evidence record.');
  }
  const missingResultVerifications = await evidence.listVerifications(
    approver,
    'EvidenceRecord',
    missingResultEvidence.id,
  );
  if (missingResultVerifications.at(-1)?.outcome !== 'VERIFIED') {
    await evidence.verify(approver, 'EvidenceRecord', missingResultEvidence.id, {
      outcome: 'VERIFIED',
      rationale: 'Evidence remains supported while the work result is intentionally incomplete.',
    });
  }
  // Has owner+VERIFIES; state stays COMPLETE (never VERIFIED) — MISSING_RESULT

  // MISSING_EVIDENCE: VERIFIED method whose evidence is subsequently RETRACTED
  const evRefRetract = 'synthetic://m2.5/pilot-missing-evidence';
  let evRetract = await prisma.evidenceRecord.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID, dataReference: evRefRetract },
  });
  if (!evRetract) {
    const created = await evidence.createRecord(executor, {
      kind: 'SYNTHETIC_TEST_REPORT',
      contentHash: createHash('sha256').update('m25-pilot-missing-evidence').digest('hex'),
      originatingSystem: 'forgeops-seed-m2.5',
      dataReference: evRefRetract,
      validityConditions: 'Synthetic only.',
      linkedRequirementId: reqMissingEvidence.id,
      linkedWorkItemId: wiMissingEvidenceBase.id,
    });
    evRetract = await prisma.evidenceRecord.findUnique({ where: { id: created.id } });
  }
  if (!evRetract) {
    throw new Error('M2.5 seed failed to create retracted-evidence record.');
  }
  // Link evidence before verification so the work evidence gate can prove the same chain.
  const retractLink = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'EVIDENCE_FOR',
      sourceObjectId: evRetract.id,
      targetObjectId: reqMissingEvidence.id,
    },
  });
  if (!retractLink) {
    await relationships.create(chainActor, {
      type: 'EVIDENCE_FOR',
      source: { objectType: 'EvidenceRecord', objectId: evRetract.id, revision: null },
      target: { objectType: 'SourceRequirement', objectId: reqMissingEvidence.id, revision: null },
      sourceRationale: 'M2.5 pilot retracted evidence link.',
    });
  }
  // Verify evidence, advance the work, pin the final version, then retract the evidence.
  let prior = await evidence.listVerifications(approver, 'EvidenceRecord', evRetract.id);
  const wiEvFresh = await prisma.workItem.findUniqueOrThrow({
    where: { id: wiMissingEvidenceBase.id },
  });
  if (wiEvFresh.state !== 'VERIFIED') {
    if (prior.at(-1)?.outcome !== 'VERIFIED') {
      await evidence.verify(approver, 'EvidenceRecord', evRetract.id, {
        outcome: 'VERIFIED',
        rationale: 'Temporary verification for the MISSING_EVIDENCE gap.',
      });
    }
    await work.transition(approver, wiMissingEvidenceBase.id, {
      to: 'VERIFIED',
      expectedVersion: wiEvFresh.version,
      idempotencyKey: `m25-seed-${wiMissingEvidenceBase.id}-VERIFIED`,
      rationale: 'M2.5 pilot VERIFIED with subsequently retracted evidence.',
    });
  }
  const wiMissingEvidenceFinal = await prisma.workItem.findUniqueOrThrow({
    where: { id: wiMissingEvidenceBase.id },
  });
  await ensureImplements(reqMissingEvidence.id, wiMissingEvidenceFinal);
  await ensureVerifies(wiMissingEvidenceFinal, reqMissingEvidence.id);

  prior = await evidence.listVerifications(approver, 'EvidenceRecord', evRetract.id);
  if (prior.at(-1)?.outcome !== 'RETRACTED') {
    await evidence.verify(approver, 'EvidenceRecord', evRetract.id, {
      outcome: 'RETRACTED',
      rationale: 'Evidence retracted to produce MISSING_EVIDENCE while preserving the result.',
    });
  }

  // 5. Revisioned Decision with alternatives, authority, consulted, verified evidence, AFFECTS pins
  // Find by stable unique question (plan rule 7); support partial rerun append
  const DECISION_QUESTION =
    'M2.5 pilot: accept synthetic process deviation for internal hardware finish?';
  const existingDecision = await prisma.decision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      revisions: { some: { question: DECISION_QUESTION } },
    },
    include: { revisions: { orderBy: { revisionNumber: 'desc' } } },
  });
  let decisionDetail: DecisionDetail;
  if (existingDecision && existingDecision.revisions.length >= 2) {
    decisionDetail = await decisions.getDetail(decisionCreator, existingDecision.id);
  } else if (existingDecision && existingDecision.revisions.length === 1) {
    // Partial rerun: append second revision without duplicating root
    const latest = existingDecision.revisions[0];
    if (!latest) throw new Error('M2.5 seed could not resolve the decision revision.');
    const revReq = DecisionRevisionCreateRequestSchema.parse({
      expectedRevisionNumber: latest.revisionNumber + 1,
      predecessorRevisionId: latest.id,
      question: latest.question,
      context: latest.context,
      constraints: latest.constraints,
      selectedOption: 'Accept with verified evidence only',
      rationale: 'Updated after adding pinned AFFECTS evidence and work link.',
      evidenceSummary: 'Added verified evidence record and work-item link.',
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: docAdmin.personId,
      decisionDate: '2026-08-15T13:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: '2026-08-20T00:00:00.000Z',
      alternatives: [
        { label: 'Reject', description: 'Do not proceed with deviation.', selected: false },
        {
          label: 'Accept with verified evidence only',
          description: 'Proceed only with pinned evidence.',
          selected: true,
        },
      ],
      consultedPersonIds: [engineer.personId, mfg.personId],
    });
    decisionDetail = await decisions.createRevision(decisionCreator, existingDecision.id, revReq);
  } else {
    const createReq = DecisionCreateRequestSchema.parse({
      projectId: SYNTHETIC_PROJECT_ID,
      question: DECISION_QUESTION,
      context: 'Pilot demonstration only.',
      constraints: 'No controlled data.',
      selectedOption: 'Accept with verified evidence only',
      rationale: 'Traceability demonstration requires a full decision record.',
      evidenceSummary: 'Synthetic test report verified in seed.',
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: docAdmin.personId,
      decisionDate: '2026-08-15T12:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [
        { label: 'Reject', description: 'Do not proceed with deviation.', selected: false },
        {
          label: 'Accept with verified evidence only',
          description: 'Proceed only with pinned evidence.',
          selected: true,
        },
      ],
      consultedPersonIds: [engineer.personId],
    });
    decisionDetail = await decisions.create(decisionCreator, createReq);

    // Second revision (append)
    const latest = decisionDetail.latestRevision;
    const revReq = DecisionRevisionCreateRequestSchema.parse({
      expectedRevisionNumber: latest.revisionNumber + 1,
      predecessorRevisionId: latest.id,
      question: latest.question,
      context: latest.context,
      constraints: latest.constraints,
      selectedOption: 'Accept with verified evidence only',
      rationale: 'Updated after adding pinned AFFECTS evidence and work link.',
      evidenceSummary: 'Added verified evidence record and work-item link.',
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: docAdmin.personId,
      decisionDate: '2026-08-15T13:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: '2026-08-20T00:00:00.000Z',
      alternatives: [
        { label: 'Reject', description: 'Do not proceed with deviation.', selected: false },
        {
          label: 'Accept with verified evidence only',
          description: 'Proceed only with pinned evidence.',
          selected: true,
        },
      ],
      consultedPersonIds: [engineer.personId, mfg.personId],
    });
    decisionDetail = await decisions.createRevision(
      decisionCreator,
      decisionDetail.decision.id,
      revReq,
    );
  }

  // AFFECTS Decision -> WorkItem (with DECISION_REVISION source pin + WORK_ITEM_VERSION target pin)
  const decRevId = decisionDetail.latestRevision.id;
  const affWi = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'AFFECTS',
      sourceObjectType: 'Decision',
      sourceObjectId: decisionDetail.decision.id,
      targetObjectType: 'WorkItem',
      targetObjectId: wiComplete.id,
    },
  });
  if (!affWi) {
    await relationships.create(decisionCreator, {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionDetail.decision.id,
        revision: { kind: 'DECISION_REVISION', revisionId: decRevId },
      },
      target: {
        objectType: 'WorkItem',
        objectId: wiCompleteFinal.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: wiCompleteFinal.version },
      },
      sourceRationale: 'M2.5 decision affects pilot work item.',
    });
  }

  // AFFECTS Decision -> Document (DOCUMENT_REVISION target pin)
  const affDoc = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'AFFECTS',
      sourceObjectType: 'Decision',
      sourceObjectId: decisionDetail.decision.id,
      targetObjectType: 'Document',
      targetObjectId: docRev.documentId,
    },
  });
  if (!affDoc) {
    await relationships.create(decisionCreator, {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionDetail.decision.id,
        revision: { kind: 'DECISION_REVISION', revisionId: decRevId },
      },
      target: {
        objectType: 'Document',
        objectId: docRev.documentId,
        revision: { kind: 'DOCUMENT_REVISION', revisionId: docRev.id },
      },
      sourceRationale: 'M2.5 decision affects source document revision.',
    });
  }

  // Decision EVIDENCE_FOR verified evidence (plan requirement)
  const decEvLink = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'EVIDENCE_FOR',
      sourceObjectType: 'EvidenceRecord',
      sourceObjectId: evRecRow.id,
      targetObjectType: 'Decision',
      targetObjectId: decisionDetail.decision.id,
    },
  });
  if (!decEvLink) {
    await relationships.create(decisionCreator, {
      type: 'EVIDENCE_FOR',
      source: { objectType: 'EvidenceRecord', objectId: evRecRow.id, revision: null },
      target: {
        objectType: 'Decision',
        objectId: decisionDetail.decision.id,
        revision: { kind: 'DECISION_REVISION', revisionId: decRevId },
      },
      sourceRationale: 'M2.5 decision verified evidence link.',
    });
  }

  // 6. Revisioned Risk with mitigation owner + MITIGATES pinned WorkItem -> Risk (target pin)
  // Find by stable unique title (plan rule 7); support partial rerun append
  const RISK_TITLE = 'M2.5 pilot traceability gap risk';
  const existingRisk = await prisma.risk.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      revisions: { some: { title: RISK_TITLE } },
    },
    include: { revisions: { orderBy: { revisionNumber: 'desc' } } },
  });
  let riskDetail: RiskDetail;
  if (existingRisk && existingRisk.revisions.length >= 2) {
    riskDetail = await risks.getDetail(riskCreator, existingRisk.id);
  } else if (existingRisk && existingRisk.revisions.length === 1) {
    const latestR = existingRisk.revisions[0];
    if (!latestR) throw new Error('M2.5 seed could not resolve the risk revision.');
    const rRev = RiskRevisionCreateRequestSchema.parse({
      expectedRevisionNumber: latestR.revisionNumber + 1,
      predecessorRevisionId: latestR.id,
      title: latestR.title,
      description: latestR.description,
      cause: latestR.cause,
      event: latestR.event,
      consequence: latestR.consequence,
      likelihood: 2,
      severity: 2,
      detectability: 1,
      mitigationOwnerPersonId: mfg.personId,
      mitigationPlan: 'Pin mitigation work item and re-verify evidence chain.',
      residualLikelihood: 1,
      residualSeverity: 1,
      reviewDate: '2026-08-25T00:00:00.000Z',
      state: 'MITIGATING',
      rationale: 'Revised after linking mitigation work item.',
    });
    riskDetail = await risks.createRevision(riskCreator, existingRisk.id, rRev);
  } else {
    const rCreate = RiskCreateRequestSchema.parse({
      projectId: SYNTHETIC_PROJECT_ID,
      title: RISK_TITLE,
      description: 'Risk of incomplete verification chain in pilot.',
      cause: 'Missing owner or evidence on applicable requirement.',
      event: 'Trace report shows gap at delivery.',
      consequence: 'Audit finding on demonstration data.',
      likelihood: 3,
      severity: 2,
      detectability: 2,
      mitigationOwnerPersonId: mfg.personId,
      mitigationPlan:
        'Ensure every applicable requirement has owner+method+result+evidence before release.',
      residualLikelihood: 1,
      residualSeverity: 2,
      reviewDate: '2026-08-22T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'Initial synthetic risk for M2.5 demo.',
    });
    riskDetail = await risks.create(riskCreator, rCreate);

    const latestR = riskDetail.latestRevision;
    const rRev = RiskRevisionCreateRequestSchema.parse({
      expectedRevisionNumber: latestR.revisionNumber + 1,
      predecessorRevisionId: latestR.id,
      title: latestR.title,
      description: latestR.description,
      cause: latestR.cause,
      event: latestR.event,
      consequence: latestR.consequence,
      likelihood: 2,
      severity: 2,
      detectability: 1,
      mitigationOwnerPersonId: mfg.personId,
      mitigationPlan: 'Pin mitigation work item and re-verify evidence chain.',
      residualLikelihood: 1,
      residualSeverity: 1,
      reviewDate: '2026-08-25T00:00:00.000Z',
      state: 'MITIGATING',
      rationale: 'Revised after linking mitigation work item.',
    });
    riskDetail = await risks.createRevision(riskCreator, riskDetail.risk.id, rRev);
  }

  // MITIGATES: WorkItem -> Risk (target requires RISK_REVISION pin)
  const riskRevId = riskDetail.latestRevision.id;
  const mit = await prisma.relationship.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'MITIGATES',
      sourceObjectId: wiMitigation.id,
      targetObjectId: riskDetail.risk.id,
    },
  });
  if (!mit) {
    await relationships.create(chainActor, {
      type: 'MITIGATES',
      source: {
        objectType: 'WorkItem',
        objectId: wiMitigation.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: wiMitigation.version },
      },
      target: {
        objectType: 'Risk',
        objectId: riskDetail.risk.id,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevId },
      },
      sourceRationale: 'M2.5 mitigation work item pins to risk revision.',
    });
  }
}

async function seedM24Demo(profile: 'M2_4' | 'UX_T01A' = 'M2_4'): Promise<void> {
  const isUxT01a = profile === 'UX_T01A';
  const requirementSet = isUxT01a
    ? await prisma.requirementSet.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          sourceFileName: UX_T01A_PUMP_COVER_FIXTURE.sourceFileName,
        },
        include: {
          requirements: {
            where: { sourceTag: UX_T01A_PUMP_COVER_FIXTURE.sourceTag },
            take: 1,
          },
        },
      })
    : await prisma.requirementSet.findFirst({
        where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
        orderBy: { createdAt: 'asc' },
        include: { requirements: { orderBy: { ordinal: 'asc' }, take: 1 } },
      });
  const workItem = await prisma.workItem.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      normalizedTitle: normalizeWorkItemTitle(
        isUxT01a ? UX_T01A_PUMP_COVER_FIXTURE.workTitle : SYNTHETIC_WORK_ITEM_TITLES.TRIAGED,
      ),
    },
  });
  const requirement = requirementSet?.requirements[0];
  if (!requirementSet || !requirement || !workItem) {
    throw new Error(
      isUxT01a
        ? 'UX-T01A seed requires its synthetic tailoring and work fixtures.'
        : 'M2.4 seed requires the synthetic tailoring and work fixtures.',
    );
  }
  const fixture = isUxT01a
    ? {
        dataReference: UX_T01A_PUMP_COVER_FIXTURE.evidenceDataReference,
        kind: 'SYNTHETIC_PUMP_COVER_AS_BUILT_EVIDENCE',
        contentSeed: 'synthetic-ux-t01a-pump-cover-as-built-evidence',
        originatingSystem: UX_T01A_PUMP_COVER_FIXTURE.evidenceOriginatingSystem,
        recordVerificationRationale: 'Synthetic UX-T01A pump-cover evidence verification.',
        implementsRationale: 'Synthetic UX-T01A pump-cover requirement-to-work fixture.',
        derivesRationale: 'Synthetic UX-T01A pump-cover released-revision pin.',
        evidenceRationale: 'Synthetic UX-T01A pump-cover work-to-evidence trace.',
      }
    : {
        dataReference: 'synthetic://m2.4/verification-record',
        kind: 'SYNTHETIC_TEST_REPORT',
        contentSeed: 'synthetic-m2.4-evidence',
        originatingSystem: 'forgeops-seed-m2.4',
        recordVerificationRationale: 'Synthetic M2.4 fixture verification.',
        implementsRationale: 'Synthetic M2.4 requirement-to-action fixture.',
        derivesRationale: 'Synthetic M2.4 released-revision pin fixture.',
        evidenceRationale: 'Synthetic M2.4 evidence trace fixture.',
      };
  const documentRevision = await prisma.documentRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      id: requirement.documentRevisionId,
    },
  });
  if (!documentRevision) {
    throw new Error('M2.4 seed requires the released synthetic document revision.');
  }

  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const database = prisma as unknown as PrismaService;
  const relationships = new RelationshipsService(
    new PrismaRelationshipsStore(database, audit),
    policy,
  );
  const evidence = new EvidenceService(
    new PrismaEvidenceStore(database, audit),
    policy,
    relationships,
  );
  const work = new WorkService(
    new PrismaWorkStore(database, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(database, audit), policy),
    new ProgramsService(new PrismaProgramsStore(database, audit), policy),
    evidence,
  );
  const baselines = new BaselinesService(
    new PrismaBaselinesStore(database, audit),
    policy,
    new TailoringService(new PrismaTailoringStore(database, audit), policy),
    work,
    evidence,
    relationships,
  );
  const qualityEngineer = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const principal: AuthenticatedPrincipal = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: qualityEngineer.personId,
    sessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
    displayName: qualityEngineer.displayName,
    email: qualityEngineer.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };

  const storedRecord = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: fixture.dataReference,
    },
  });
  const recordId = storedRecord
    ? storedRecord.id
    : (
        await evidence.createRecord(principal, {
          kind: fixture.kind,
          contentHash: createHash('sha256').update(fixture.contentSeed).digest('hex'),
          originatingSystem: fixture.originatingSystem,
          dataReference: fixture.dataReference,
          validityConditions: 'Synthetic fixture only; no real-world authority.',
          linkedRequirementId: requirement.id,
          linkedWorkItemId: workItem.id,
        })
      ).id;
  const recordVerification = await evidence.listVerifications(
    principal,
    'EvidenceRecord',
    recordId,
  );
  if (recordVerification.at(-1)?.outcome !== 'VERIFIED') {
    await evidence.verify(principal, 'EvidenceRecord', recordId, {
      outcome: 'VERIFIED',
      rationale: fixture.recordVerificationRationale,
    });
  }

  const storedBundleRevision = await prisma.evidenceBundleRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      originatingSystem: fixture.originatingSystem,
      bundle: { linkedWorkItemId: workItem.id },
    },
    orderBy: { revisionNumber: 'desc' },
  });
  const bundleRevisionId = storedBundleRevision
    ? storedBundleRevision.id
    : (
        await evidence.createBundleWithRevision(principal, {
          linkedRequirementId: requirement.id,
          linkedWorkItemId: workItem.id,
          revision: {
            completeness: 'COMPLETE',
            validityConditions: 'Synthetic fixture only; no real-world authority.',
            originatingSystem: fixture.originatingSystem,
            members: [
              {
                memberObjectType: 'WorkItem',
                memberObjectId: workItem.id,
                pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
                memberContentHash: null,
              },
            ],
          },
        })
      ).revision.id;
  const bundleVerification = await evidence.listVerifications(
    principal,
    'EvidenceBundleRevision',
    bundleRevisionId,
  );
  if (bundleVerification.at(-1)?.outcome !== 'VERIFIED') {
    await evidence.verify(principal, 'EvidenceBundleRevision', bundleRevisionId, {
      outcome: 'VERIFIED',
      rationale: 'Synthetic complete-bundle verification.',
    });
  }

  const ensureRelationship = async (
    type: 'IMPLEMENTS' | 'DERIVES_FROM' | 'EVIDENCE_FOR',
    source: Parameters<RelationshipsService['create']>[1]['source'],
    target: Parameters<RelationshipsService['create']>[1]['target'],
    rationale: string,
  ) => {
    const existing = await prisma.relationship.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type,
        sourceObjectType: source.objectType,
        sourceObjectId: source.objectId,
        targetObjectType: target.objectType,
        targetObjectId: target.objectId,
      },
    });
    return (
      existing ??
      relationships.create(principal, { type, source, target, sourceRationale: rationale })
    );
  };

  const implementsRelationship = await ensureRelationship(
    'IMPLEMENTS',
    { objectType: 'SourceRequirement', objectId: requirement.id, revision: null },
    {
      objectType: 'WorkItem',
      objectId: workItem.id,
      revision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
    },
    fixture.implementsRationale,
  );
  await ensureRelationship(
    'DERIVES_FROM',
    { objectType: 'SourceRequirement', objectId: requirement.id, revision: null },
    {
      objectType: 'Document',
      objectId: documentRevision.documentId,
      revision: { kind: 'DOCUMENT_REVISION', revisionId: documentRevision.id },
    },
    fixture.derivesRationale,
  );
  await ensureRelationship(
    'EVIDENCE_FOR',
    { objectType: 'EvidenceRecord', objectId: recordId, revision: null },
    {
      objectType: 'WorkItem',
      objectId: workItem.id,
      revision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
    },
    fixture.evidenceRationale,
  );

  const storedBaseline = await prisma.configurationBaseline.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      requirementSetId: requirementSet.id,
      purpose: 'VERIFICATION',
      capturedByPersonId: principal.personId,
      snapshotCanonicalJson: { contains: implementsRelationship.id },
    },
  });
  const baselineId = storedBaseline
    ? storedBaseline.id
    : (
        await baselines.capture(principal, {
          purpose: 'VERIFICATION',
          projectId: SYNTHETIC_PROJECT_ID,
          requirementSetId: requirementSet.id,
        })
      ).id;
  const releaseBaseline = await prisma.configurationBaseline.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      requirementSetId: requirementSet.id,
      purpose: 'RELEASE',
      capturedByPersonId: principal.personId,
      snapshotCanonicalJson: { contains: implementsRelationship.id },
    },
  });
  if (!releaseBaseline) {
    await baselines.capture(principal, {
      purpose: 'RELEASE',
      projectId: SYNTHETIC_PROJECT_ID,
      requirementSetId: requirementSet.id,
    });
  }
  const impact = await prisma.baselineImpactBatch.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      baselineId,
      ownerPersonId: principal.personId,
    },
  });
  if (!impact) {
    await baselines.evaluateImpact(principal, baselineId, 3);
  }
}

async function seedMes3PumpCoverGoldenThread(): Promise<void> {
  const requirement = await prisma.sourceRequirement.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      sourceTag: UX_T01A_PUMP_COVER_FIXTURE.sourceTag,
      requirementSet: { sourceFileName: UX_T01A_PUMP_COVER_FIXTURE.sourceFileName },
    },
    include: { requirementSet: true },
  });
  if (!requirement) {
    throw new Error('MES3 seed requires the UX-T01A synthetic pump-cover requirement.');
  }
  const [processBaseline, instructionRevision] = await Promise.all([
    prisma.configurationBaseline.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        requirementSetId: requirement.requirementSetId,
        purpose: 'RELEASE',
        snapshotCanonicalJson: { contains: requirement.id },
      },
    }),
    prisma.documentRevision.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        id: requirement.documentRevisionId,
        state: 'RELEASED',
      },
    }),
  ]);
  if (!processBaseline || !instructionRevision) {
    throw new Error('MES3 seed requires the synthetic RELEASE baseline and instruction revision.');
  }

  const qualityEngineer = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const actorPersonId = qualityEngineer.personId;
  const actorSessionId = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const store = new PrismaMesTravelerStore(prisma as unknown as PrismaService, audit);
  const created = await seedMes3PumpCoverTravelerDraft({
    store,
    processBaselineId: processBaseline.id,
    instructionDocumentId: instructionRevision.documentId,
    instructionRevisionId: instructionRevision.id,
    actorPersonId,
    actorSessionId,
  });
  let revision = await store.loadRevision(SYNTHETIC_ORGANIZATION_ID, created.revisionId);
  if (!revision) throw new Error('MES3 seed traveler revision was not persisted.');
  if (revision.state === 'DRAFT') {
    revision = await store.releaseRevision({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionId: revision.id,
      relationshipId: '0190f0e5-0000-7000-a000-000000000016',
      relationshipStateEventId: '0190f0e5-0000-7000-a000-000000000017',
      expectedContentDigestSha256: revision.contentDigestSha256,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes3-seed-pump-cover-release',
      requestFingerprint: hashCanonicalJson({ revisionId: revision.id, release: true }),
    });
    if (!revision) throw new Error('MES3 seed traveler release failed.');
  }

  let instance = await store.loadInstance(
    SYNTHETIC_ORGANIZATION_ID,
    MES0_PUMP_COVER_IDS.travelerInstance,
  );
  if (!instance) {
    const createdInstance = await store.instantiate({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionId: revision.id,
      instanceId: MES0_PUMP_COVER_IDS.travelerInstance,
      bindingId: '0190f0e5-0000-7000-a000-000000000018',
      displayId: MES0_DISPLAY.travelerInstance,
      cardinality: 'SERIALIZED_UNIT',
      serializedUnitIdentityId: MES0_PUMP_COVER_IDS.unit,
      serializedUnitDisplayId: MES0_DISPLAY.unit,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes3-seed-pump-cover-instance',
      requestFingerprint: hashCanonicalJson({
        revisionId: revision.id,
        unit: MES0_PUMP_COVER_IDS.unit,
      }),
    });
    if (!createdInstance) throw new Error('MES3 seed traveler instance failed.');
    instance = await store.loadInstance(SYNTHETIC_ORGANIZATION_ID, createdInstance.id);
  }
  if (!instance) throw new Error('MES3 seed traveler instance could not be loaded.');

  let observation = await store.loadErpObservation(
    SYNTHETIC_ORGANIZATION_ID,
    MES0_PUMP_COVER_IDS.workOrderObservation,
  );
  if (!observation) {
    const fakeObservation = observeMes3SeedWorkOrder('mes3-seed-pump-cover-erp-adapter');
    observation = await store.observeErp({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      instanceId: instance.instance.id,
      observationId: MES0_PUMP_COVER_IDS.workOrderObservation,
      adapterContractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      sourceShape: fakeObservation.sourceShape,
      sourceSystem: 'SYNTHETIC_FAKE_ERP',
      externalWorkOrderId: fakeObservation.externalWorkOrderId,
      expectedObservedRevision: fakeObservation.observedRevision,
      observedRevision: fakeObservation.observedRevision,
      observedStatus: fakeObservation.observedStatus,
      observedPartDisplayId: fakeObservation.partDisplayId,
      observedQuantity: fakeObservation.quantity,
      observedQuantityUnit: fakeObservation.quantityUnit,
      observationTime: fakeObservation.observationTime.value,
      observationTimeSource: fakeObservation.observationTime.source,
      forgeopsCommittedAt: MES0_COMMIT_TIME,
      synchronizationStatus: 'CURRENT',
      adapterStatus: fakeObservation.status,
      snapshotDigestSha256: fakeObservation.snapshotDigestSha256,
      correlationId: fakeObservation.correlationId,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes3-seed-pump-cover-observation',
      requestFingerprint: hashCanonicalJson(fakeObservation),
    });
  }
  if (!observation) throw new Error('MES3 seed ERP observation failed.');
  if (!instance.erpAssociation) {
    const association = await store.associateErpObservation({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      instanceId: instance.instance.id,
      observationId: observation.id,
      associationId: '0190f0e5-0000-7000-a000-000000000019',
      expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
      expectedObservedRevision: observation.observedRevision,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes3-seed-pump-cover-association',
      requestFingerprint: hashCanonicalJson({ observationId: observation.id, associate: true }),
    });
    if (!association) throw new Error('MES3 seed ERP association failed.');
  }
}

async function seedMes1PumpCoverSupplierQualityFixture(): Promise<void> {
  const qualityEngineer = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const actorPersonId = qualityEngineer.personId;
  const actorSessionId = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const store = new PrismaMesSupplierStore(prisma as unknown as PrismaService, audit);
  await seedMes1PumpCoverSupplierQuality({
    store,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    actorPersonId,
    actorSessionId,
  });
}

async function seedMes2PumpCoverCompetencyFixture(): Promise<void> {
  const qualityEngineer = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const actorPersonId = qualityEngineer.personId;
  const actorSessionId = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const store = new PrismaMesCompetencyStore(prisma as unknown as PrismaService, audit);
  const travelerStore = new PrismaMesTravelerStore(prisma as unknown as PrismaService, audit);
  const instance = await travelerStore.loadInstance(
    SYNTHETIC_ORGANIZATION_ID,
    MES0_PUMP_COVER_IDS.travelerInstance,
  );
  if (!instance) {
    throw new Error('MES2 seed requires the seeded MES3 pump-cover traveler instance.');
  }
  const sprayOp = instance.boundRevision.operations.find(
    (operation) => operation.operationKind === 'COLD_SPRAY',
  );
  const inspectionOp = instance.boundRevision.operations.find(
    (operation) => operation.operationKind === 'INSPECTION',
  );
  if (!sprayOp || !inspectionOp) {
    throw new Error('MES2 seed requires COLD_SPRAY and INSPECTION revision operations.');
  }
  await seedMes2PumpCoverCompetency({
    store,
    actorPersonId,
    actorSessionId,
    sprayTravelerRevisionOperationId: sprayOp.id,
    inspectionTravelerRevisionOperationId: inspectionOp.id,
  });
}

async function seedMes2aPumpCoverGoldenThread(): Promise<void> {
  const qualityEngineer = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
  const actorPersonId = qualityEngineer.personId;
  const actorSessionId = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const store = new PrismaMesEquipmentStore(prisma as unknown as PrismaService, audit);
  await seedMes2aPumpCoverMasters({
    store,
    actorPersonId,
    actorSessionId,
  });
}

async function seedUxT01aPumpCoverExecutionFixture(): Promise<void> {
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  const database = prisma as unknown as PrismaService;
  const travelerStore = new PrismaMesTravelerStore(database, audit);
  const instance = await travelerStore.loadInstance(
    SYNTHETIC_ORGANIZATION_ID,
    MES0_PUMP_COVER_IDS.travelerInstance,
  );
  const evidenceRecord = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: UX_T01A_PUMP_COVER_FIXTURE.evidenceDataReference,
    },
  });
  if (!instance || !evidenceRecord) {
    throw new Error('UX-T01A execution seed requires its traveler and verified evidence record.');
  }

  // Fixed synthetic fixture bootstrap, like the people/roles/project above.
  // The old seed predates project memberships. Do not relax the board's live
  // project-role check or mint an extra PPM session merely to fill these rows.
  for (const roleKey of ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'] as const) {
    await prisma.$transaction(async (tx) => {
      const personId = SYNTHETIC_ROLE_PEOPLE[roleKey].personId;
      const roleId = SYNTHETIC_ROLE_IDS[roleKey];
      const existing = await tx.projectMembership.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          personId,
          roleId,
        },
      });
      if (existing) return;
      const membershipId = uuidv7();
      await audit.record(tx, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        actorSessionId: SYNTHETIC_SEED_SESSION_IDS.TRIAGE_AUTHORITY,
        action: 'programs.project_membership.assign',
        objectType: 'ProjectMembership',
        objectId: membershipId,
        summary: 'Bootstrapped the fixed synthetic NCR tour reviewer project role.',
        details: { fixture: 'UX_T01A', projectId: SYNTHETIC_PROJECT_ID, personId, roleId },
      });
      await tx.projectMembership.create({
        data: {
          id: membershipId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          personId,
          roleId,
          assignedByPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
        },
      });
    });
  }

  await seedUxT01aPumpCoverGoldenThread({
    executionStore: new PrismaMesExecutionStore(database, audit),
    competencyStore: new PrismaMesCompetencyStore(database, audit),
    ncrStore: new PrismaMesNcrStore(database, audit, new PrismaWorkStore(database, audit)),
    mes5Store: new PrismaMes5Store(database, audit),
    travelerDefinitionId: instance.instance.definitionId,
    travelerRevisionId: instance.boundRevision.id,
    operations: instance.boundRevision.operations,
    evidenceRecordId: evidenceRecord.id,
  });
}

async function main(): Promise<void> {
  try {
    await seed();
  } finally {
    await prisma.$disconnect();
  }
}

void main();
