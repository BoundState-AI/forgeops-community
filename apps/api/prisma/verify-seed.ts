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
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import {
  EngagementPackRevisionConfigurationSchema,
  EndpointRevisionRefSchema,
  INITIAL_ROLE_DEFINITIONS,
  MES0_DISPLAY,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_FLANGE_IDS,
  MES0_PUMP_COVER_IDS,
  Mes5AsBuiltManifestSchema,
  RequirementImportRowSchema,
  SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_IDS,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_SITE_ID,
  SYNTHETIC_WORK_ITEM_TITLES,
  WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD,
  normalizeWorkItemTitle,
} from '@forgeops/shared';

import { PrismaClient } from '../src/generated/prisma/client';
import {
  readSyntheticTailoringFixtureFile,
  SYNTHETIC_T2_TAILORING_FIXTURE,
} from '../src/tailoring/tailoring-demo-fixture';
import {
  SYNTHETIC_ADJUDICATION_PHASE1_PACK_NAME,
  SYNTHETIC_ADJUDICATION_PHASE1_SOURCE_TAG,
} from '../src/adjudication/adjudication-demo-fixture';
import {
  UX_T01A_PUMP_COVER_FIXTURE,
  UX_T01A_PUMP_COVER_IDS,
  UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS,
} from './ux-t01a-profile';

const connectionString = process.env['DATABASE_URL'];

if (!connectionString) {
  throw new Error('DATABASE_URL is required to verify the database seed.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

function sameAdditionalLocator(
  actual: unknown,
  expected: Readonly<Record<string, string>>,
): boolean {
  if (typeof actual !== 'object' || actual === null || Array.isArray(actual)) {
    return false;
  }

  const ordered = (value: Readonly<Record<string, unknown>>) =>
    Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));

  return (
    JSON.stringify(ordered(actual as Record<string, unknown>)) === JSON.stringify(ordered(expected))
  );
}

async function verifySeed(): Promise<void> {
  const syntheticOrganization = await prisma.organization.findUnique({
    where: {
      id: SYNTHETIC_ORGANIZATION_ID,
    },
  });

  if (!syntheticOrganization) {
    throw new Error('The required synthetic M0.1 organization is missing.');
  }

  if (!syntheticOrganization.legalName.startsWith('Synthetic ')) {
    throw new Error('The M0.1 seed does not satisfy the synthetic-data naming rule.');
  }

  const [site, roleCount] = await Promise.all([
    prisma.site.findFirst({
      where: {
        id: SYNTHETIC_SITE_ID,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
      },
    }),
    prisma.role.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        active: true,
      },
    }),
  ]);

  if (!site?.name.startsWith('Synthetic ')) {
    throw new Error('The required synthetic M0.2 site is missing.');
  }

  if (roleCount !== INITIAL_ROLE_DEFINITIONS.length) {
    throw new Error('The synthetic M0.2 role directory is incomplete.');
  }

  const expectCredentials = process.env['NODE_ENV'] !== 'production';

  for (const definition of INITIAL_ROLE_DEFINITIONS) {
    const expected = SYNTHETIC_ROLE_PEOPLE[definition.key];
    const person = await prisma.person.findFirst({
      where: {
        id: expected.personId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        status: 'ACTIVE',
        roleAssignments: {
          some: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            roleId: SYNTHETIC_ROLE_IDS[definition.key],
          },
        },
      },
      include: {
        authIdentities: {
          where: {
            provider: 'CREDENTIALS',
            active: true,
          },
          include: {
            credential: true,
          },
        },
      },
    });

    if (!person) {
      throw new Error(`The M0.4 seed is missing an active person for role ${definition.key}.`);
    }

    if (!person.email.endsWith('@synthetic.invalid')) {
      throw new Error(`The seeded person for role ${definition.key} is not obviously synthetic.`);
    }

    if (expectCredentials && !person.authIdentities[0]?.credential) {
      throw new Error(
        `The seeded person for role ${definition.key} has no credentials for the role demo.`,
      );
    }
  }

  const project = await prisma.project.findFirst({
    where: {
      id: SYNTHETIC_PROJECT_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      programId: SYNTHETIC_PROGRAM_ID,
      status: 'ACTIVE',
    },
    include: {
      program: true,
    },
  });

  if (!project || !project.program.name.startsWith('Synthetic ')) {
    throw new Error('The M0.4 seed is missing the synthetic pilot-shaped project.');
  }

  const pilot = await prisma.processAssurancePilot.findFirst({
    where: {
      id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
    },
    include: {
      matrices: { include: { rules: true } },
    },
  });
  const identityCount = await prisma.processAssuranceMaterialIdentity.count({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
  });

  if (!pilot || identityCount !== 4) {
    throw new Error('The CS0 seed is missing the process-assurance pilot or its four identities.');
  }

  const releasedMatrices = pilot.matrices.filter((matrix) => matrix.state === 'RELEASED');

  if (
    releasedMatrices.length !== 1 ||
    releasedMatrices[0]?.id !== SYNTHETIC_APPLICABILITY_MATRIX_V2_ID ||
    releasedMatrices[0]?.version !== 2 ||
    releasedMatrices[0].rules.length === 0
  ) {
    throw new Error('The CS0 seed must have exactly one released applicability matrix at v2.');
  }

  await verifyWorkItems();
  await verifyTailoringDemo();
  await verifyAdjudicationDemo();
  await verifyM24Demo();
  await verifyMes3PumpCoverGoldenThread();
  await verifyUxT01aPumpCoverGoldenThread();
  await verifyM25Demo();
}

/**
 * M1.2. Without these the seed could silently lose the work items and the
 * migrate/seed/verify gate would still pass, leaving the triage queue and the
 * duplicate surface with nothing to render on a fresh database.
 */
async function verifyWorkItems(): Promise<void> {
  // Found by what the fixture is, not by an id the seed chose: the work service
  // mints ids now, as it does for every other caller (D-0030).
  const titles = [
    SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE,
    SYNTHETIC_WORK_ITEM_TITLES.NEAR_DUPLICATE,
    SYNTHETIC_WORK_ITEM_TITLES.TRIAGED,
  ];
  const workItems = await prisma.workItem.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      normalizedTitle: { in: titles.map((title) => normalizeWorkItemTitle(title)) },
    },
  });

  if (workItems.length !== titles.length) {
    throw new Error('The M1.2 seed is missing one or more synthetic work items.');
  }

  // Seeding through the service means each row must carry the audit trail a
  // real create leaves. A fixture that appeared without one would prove the
  // opposite of what routing the seed through the service is for. M1.3a also
  // makes the requester's urgency an explicit historical input. A record
  // seeded before that migration truthfully retains NULL — verification must
  // not demand a fabricated P3 statement from history — while every row that
  // does carry an urgency must match the current seed's P3 input and audit.
  for (const item of workItems) {
    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        objectType: 'WorkItem',
        objectId: item.id,
        action: 'work.item.create',
      },
      select: { details: true },
    });

    if (!event) {
      throw new Error(`Seeded work item ${item.displayId} has no creation activity event.`);
    }

    // Rows created before M1.3a do not acquire an invented requester statement
    // during the migration, but they still have to satisfy the pre-existing
    // creation-audit invariant above.
    if (item.requesterUrgency === null) {
      continue;
    }

    if (item.requesterUrgency !== 'P3') {
      throw new Error(
        `Seeded work item ${item.displayId} carries an unexpected requester urgency.`,
      );
    }

    const details = event.details;
    if (
      typeof details !== 'object' ||
      details === null ||
      Array.isArray(details) ||
      details['requesterUrgency'] !== item.requesterUrgency
    ) {
      throw new Error(
        `Seeded work item ${item.displayId} has no matching requester urgency in its creation event.`,
      );
    }
  }

  for (const item of workItems) {
    if (item.normalizedTitle !== normalizeWorkItemTitle(item.title)) {
      throw new Error(
        `Work item ${item.displayId} carries a normalized title that does not match its title.`,
      );
    }
  }

  const awaitingTriage = workItems.filter(
    (item) => item.accountableOwnerPersonId === null || item.priority === null,
  );

  if (awaitingTriage.length < 2) {
    throw new Error('The M1.2 seed must leave at least two work items awaiting triage.');
  }

  // The duplicate-candidate surface is only demonstrable if two seeded titles
  // actually are near-duplicates of each other.
  const [first, second] = [
    normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE),
    normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.NEAR_DUPLICATE),
  ];
  const rows = await prisma.$queryRaw<Array<{ similarity: number }>>`
    SELECT similarity(${first}, ${second}) AS similarity
  `;
  const similarity = rows[0]?.similarity;

  if (similarity === undefined || Number(similarity) < WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD) {
    throw new Error(
      'The M1.2 seed no longer contains a near-duplicate title pair above the surfacing threshold.',
    );
  }

  // Above the threshold is not enough: two titles that normalize identically
  // score exactly 1.0 and sail through the check above, while demonstrating
  // string equality rather than the trigram matching the pair exists to show. A
  // rename did precisely that once. The pair has to be *near*, not the same.
  if (Number(similarity) >= 1) {
    throw new Error(
      'The M1.2 seed pair normalizes to one string, so it demonstrates exact equality rather than fuzzy matching.',
    );
  }

  await verifyPriorityConflictDemo();
}

async function verifyPriorityConflictDemo(): Promise<void> {
  const titles = [
    SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_FIRST,
    SYNTHETIC_WORK_ITEM_TITLES.PRIORITY_CONFLICT_SECOND,
  ];
  const items = await prisma.workItem.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      normalizedTitle: { in: titles.map((title) => normalizeWorkItemTitle(title)) },
    },
    orderBy: { normalizedTitle: 'asc' },
  });

  if (items.length !== 2) {
    throw new Error('The M1.3b seed is missing one or more synthetic conflict work items.');
  }

  if (
    items.some(
      (item) =>
        item.state !== 'TRIAGED' ||
        item.accountableOwnerPersonId !== SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
    )
  ) {
    throw new Error('The M1.3b seed must leave both competing items active under one holder.');
  }

  if (items[0]?.requesterPersonId === items[1]?.requesterPersonId) {
    throw new Error('The M1.3b conflict fixtures must have different requesters.');
  }

  if (items[0]?.priority === items[1]?.priority || items.some((item) => item.priority === null)) {
    throw new Error('The M1.3b conflict fixtures must carry different approved priorities.');
  }

  const conflict = await prisma.workPriorityConflict.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      executionHolderPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      state: { in: ['OPEN', 'ACKNOWLEDGED'] },
    },
    include: {
      items: { orderBy: { capturedAt: 'asc' } },
    },
  });

  if (!conflict || conflict.items.length !== 2) {
    throw new Error('The M1.3b seed did not produce an active immutable conflict snapshot.');
  }

  const itemIds = new Set(items.map((item) => item.id));
  if (
    conflict.managerPersonId !== SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId ||
    conflict.items.some(
      (item) =>
        !itemIds.has(item.workItemId) ||
        item.workItemTitle !== items.find((workItem) => workItem.id === item.workItemId)?.title,
    )
  ) {
    throw new Error('The M1.3b conflict snapshot is not routed or captured correctly.');
  }
}

/**
 * T2 must be product-runnable from an empty database, not merely testable
 * against hand-inserted rows. Verify every prerequisite that the project ->
 * source chooser -> matrix -> assistant browser path needs, including the
 * byte-derived import and its audit trail.
 */
async function verifyTailoringDemo(): Promise<void> {
  const file = await readSyntheticTailoringFixtureFile();
  const expectedRows = file.rows.map((row) => RequirementImportRowSchema.parse(row));
  const fixture = SYNTHETIC_T2_TAILORING_FIXTURE;
  const revision = await prisma.documentRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionLabel: fixture.revisionLabel,
      state: 'RELEASED',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: file.sourceFileSha256,
      externalReference: fixture.sourceExternalReference,
      document: {
        documentNumber: fixture.documentNumber,
        title: fixture.documentTitle,
      },
    },
  });

  if (!revision?.releasedAt) {
    throw new Error('The T2 seed is missing its released, byte-derived source revision.');
  }

  const requirementSet = await prisma.requirementSet.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      documentRevisionId: revision.id,
      sourceFileSha256: file.sourceFileSha256,
      sourceFileName: fixture.sourceFileName,
      requirementCount: expectedRows.length,
    },
    include: {
      requirements: {
        orderBy: { ordinal: 'asc' },
      },
    },
  });

  if (!requirementSet || requirementSet.requirements.length !== expectedRows.length) {
    throw new Error('The T2 seed is missing its imported requirement set.');
  }

  for (const [ordinal, expected] of expectedRows.entries()) {
    const actual = requirementSet.requirements[ordinal];

    if (
      !actual ||
      actual.sourceTag !== expected.sourceTag ||
      actual.verbatimText !== expected.verbatimText ||
      actual.sourceModality !== expected.sourceModality ||
      actual.locatorPage !== expected.page ||
      actual.locatorSection !== expected.section ||
      !sameAdditionalLocator(actual.locatorAdditional, expected.additional) ||
      actual.ordinal !== ordinal ||
      actual.provenance !== 'STRUCTURED_IMPORT'
    ) {
      throw new Error(
        `The T2 seed requirement at ordinal ${ordinal} does not match fixture bytes.`,
      );
    }
  }

  const smokeRequirement = requirementSet.requirements.find(
    (requirement) => requirement.sourceTag === fixture.smokeSourceTag,
  );

  if (!smokeRequirement) {
    throw new Error('The T2 seed is missing the browser smoke-test requirement.');
  }
  const evidenceRequirement = requirementSet.requirements.find(
    (requirement) => requirement.sourceTag === fixture.evidenceSourceTag,
  );

  if (!evidenceRequirement) {
    throw new Error('The T2 seed is missing the artifact-evidence requirement.');
  }

  const scheme = await prisma.tailoringScheme.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      name: fixture.schemeName,
      description: fixture.schemeDescription,
      isActive: true,
    },
  });

  if (!scheme) {
    throw new Error('The T2 seed has no active tailoring scheme for the synthetic project.');
  }

  const codes = await prisma.tailoringCode.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      tailoringSchemeId: scheme.id,
    },
  });

  for (const expected of fixture.codes) {
    const actual = codes.find((code) => code.codeId === expected.codeId);

    if (
      !actual ||
      actual.label !== expected.label ||
      actual.definition !== expected.definition ||
      !actual.requiresRationale ||
      actual.requiresEvidence ||
      actual.countsAsGap ||
      actual.requiresExternalAcceptance ||
      actual.isTerminal
    ) {
      throw new Error(
        `The T2 seed code ${expected.codeId} is missing or differs from the fixture.`,
      );
    }
  }

  const baselineAssessment = await prisma.tailoringAssessment.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: evidenceRequirement.id,
      supersededAt: null,
    },
  });

  if (
    !baselineAssessment ||
    baselineAssessment.tailoringSchemeId !== scheme.id ||
    baselineAssessment.code !== 'APPLY_AS_WRITTEN' ||
    baselineAssessment.applicability !== 'APPLICABLE' ||
    baselineAssessment.rationale !== fixture.evidenceAssessmentRationale
  ) {
    throw new Error('The T2 seed is missing its baseline artifact-evidence assessment.');
  }

  const [projectScope, requirementScope, evidence, smokeAssessment, importAudit] =
    await Promise.all([
      prisma.projectScopeClaim.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: null,
          sourceLabel: fixture.scopeSourceLabel,
        },
      }),
      prisma.projectScopeClaim.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: smokeRequirement.id,
          sourceLabel: fixture.requirementScopeSourceLabel,
        },
      }),
      prisma.tailoringEvidenceLink.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: evidenceRequirement.id,
          tailoringAssessmentId: baselineAssessment.id,
          artifactDocumentRevisionId: revision.id,
          sourceLabel: fixture.evidenceSourceLabel,
        },
      }),
      prisma.tailoringAssessment.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: smokeRequirement.id,
          supersededAt: null,
        },
        select: { id: true },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          action: 'tailoring.requirements.import',
          objectType: 'RequirementSet',
          objectId: requirementSet.id,
        },
      }),
    ]);

  if (
    projectScope?.statement !==
      'This project is an obviously fictional bench demonstrator with no controlled data, external customer, or production release.' ||
    requirementScope?.statement !==
      'The dated calibration note in this synthetic demonstration is reviewed only inside the fictional project boundary.' ||
    evidence?.summary !==
      'Synthetic fixture evidence: the released synthetic source revision is retained as a stable artifact reference for the baseline assessment.' ||
    smokeAssessment !== null
  ) {
    throw new Error('The T2 seed is missing its scoped synthetic context or evidence.');
  }

  const expectedFixtureAuditEvents = [
    {
      action: 'tailoring.demo.source_document.create',
      objectType: 'Document',
      objectId: revision.documentId,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    },
    {
      action: 'tailoring.demo.source_revision.create',
      objectType: 'DocumentRevision',
      objectId: revision.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    },
    {
      action: 'tailoring.demo.source_revision.transition',
      objectType: 'DocumentRevision',
      objectId: revision.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    },
    {
      action: 'tailoring.demo.source_revision.transition',
      objectType: 'DocumentRevision',
      objectId: revision.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    },
    {
      action: 'tailoring.demo.source_revision.transition',
      objectType: 'DocumentRevision',
      objectId: revision.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    },
    {
      action: 'tailoring.demo.scheme.create',
      objectType: 'TailoringScheme',
      objectId: scheme.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    },
    {
      action: 'tailoring.demo.scope_claim.create',
      objectType: 'ProjectScopeClaim',
      objectId: projectScope.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    },
    {
      action: 'tailoring.demo.scope_claim.create',
      objectType: 'ProjectScopeClaim',
      objectId: requirementScope.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    },
    {
      action: 'tailoring.demo.assessment.create',
      objectType: 'TailoringAssessment',
      objectId: baselineAssessment.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    },
    {
      action: 'tailoring.demo.evidence_link.create',
      objectType: 'TailoringEvidenceLink',
      objectId: evidence.id,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    },
  ] as const;
  const fixtureAuditCounts = await Promise.all(
    expectedFixtureAuditEvents.map((event) =>
      prisma.activityEvent.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          ...event,
        },
      }),
    ),
  );

  if (importAudit !== 1 || fixtureAuditCounts.some((count) => count !== 1)) {
    throw new Error('The T2 seed fixture is missing its required activity events.');
  }
}

/**
 * D-0054 seeds only the controlled pack baseline, not an authoritative
 * adjudication. This checks both halves: the immutable configuration is
 * browser-reachable after a fresh seed and its selected requirement is still
 * free of a legacy matrix assessment.
 */
async function verifyAdjudicationDemo(): Promise<void> {
  const requirement = await prisma.sourceRequirement.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      sourceTag: SYNTHETIC_ADJUDICATION_PHASE1_SOURCE_TAG,
    },
  });
  if (!requirement) {
    throw new Error('The D-0054 seed is missing its synthetic unassessed requirement.');
  }

  const pack = await prisma.engagementPack.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      name: SYNTHETIC_ADJUDICATION_PHASE1_PACK_NAME,
    },
  });
  if (!pack) {
    throw new Error('The D-0054 seed is missing its synthetic engagement pack.');
  }

  const [revision, legacyAssessment] = await Promise.all([
    prisma.engagementPackRevision.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        engagementPackId: pack.id,
        projectId: SYNTHETIC_PROJECT_ID,
        requirementSetId: requirement.requirementSetId,
        sourceDocumentRevisionId: requirement.documentRevisionId,
        revision: 1,
      },
    }),
    prisma.tailoringAssessment.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceRequirementId: requirement.id,
        supersededAt: null,
      },
      select: { id: true },
    }),
  ]);

  if (!revision) {
    throw new Error('The D-0054 seed is missing its immutable engagement-pack revision.');
  }
  if (legacyAssessment) {
    throw new Error(
      'The D-0054 selected requirement must not carry a legacy tailoring assessment.',
    );
  }

  const configuration = EngagementPackRevisionConfigurationSchema.safeParse(revision.configuration);
  if (!configuration.success) {
    throw new Error('The D-0054 seeded engagement-pack configuration is not valid.');
  }
  if (!configuration.data.sourceRequirementIds.includes(requirement.id)) {
    throw new Error(
      'The D-0054 pack revision does not configure its selected synthetic requirement.',
    );
  }

  const [packAudit, revisionAudit] = await Promise.all([
    prisma.activityEvent.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'adjudication.engagement_pack.created',
        objectType: 'EngagementPack',
        objectId: pack.id,
      },
    }),
    prisma.activityEvent.count({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        action: 'adjudication.engagement_pack_revision.created',
        objectType: 'EngagementPackRevision',
        objectId: revision.id,
      },
    }),
  ]);

  if (packAudit !== 1 || revisionAudit !== 1) {
    throw new Error('The D-0054 synthetic engagement-pack fixture is missing its activity events.');
  }
}

async function verifyM24Demo(): Promise<void> {
  const [workItem, record, bundleRevision] = await Promise.all([
    prisma.workItem.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        normalizedTitle: normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.TRIAGED),
      },
    }),
    prisma.evidenceRecord.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        dataReference: 'synthetic://m2.4/verification-record',
      },
    }),
    prisma.evidenceBundleRevision.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        originatingSystem: 'forgeops-seed-m2.4',
      },
      orderBy: { revisionNumber: 'desc' },
      include: { bundle: true, members: true },
    }),
  ]);
  if (!workItem || !record || !bundleRevision) {
    throw new Error('The M2.4 synthetic relationship/evidence fixtures are incomplete.');
  }
  if (
    bundleRevision.completeness !== 'COMPLETE' ||
    bundleRevision.bundle.linkedWorkItemId !== workItem.id ||
    !bundleRevision.members.some(
      (member) =>
        member.memberObjectType === 'WorkItem' &&
        member.memberObjectId === workItem.id &&
        member.pinnedRevisionKind === 'WORK_ITEM_VERSION',
    )
  ) {
    throw new Error('The M2.4 synthetic evidence bundle is not complete and revision-pinned.');
  }

  const [recordVerification, bundleVerification, relationships] = await Promise.all([
    prisma.evidenceVerificationEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        evidenceObjectType: 'EvidenceRecord',
        evidenceObjectId: record.id,
      },
      orderBy: [{ verifiedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.evidenceVerificationEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        evidenceObjectType: 'EvidenceBundleRevision',
        evidenceObjectId: bundleRevision.id,
      },
      orderBy: [{ verifiedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.relationship.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: { in: ['IMPLEMENTS', 'DERIVES_FROM', 'EVIDENCE_FOR'] },
      },
    }),
  ]);
  if (recordVerification?.outcome !== 'VERIFIED' || bundleVerification?.outcome !== 'VERIFIED') {
    throw new Error('The M2.4 synthetic evidence fixtures are not verified.');
  }
  const fixtureTypes = new Set(relationships.map((relationship) => relationship.type));
  if (!['IMPLEMENTS', 'DERIVES_FROM', 'EVIDENCE_FOR'].every((type) => fixtureTypes.has(type))) {
    throw new Error('The M2.4 synthetic canonical relationships are incomplete.');
  }
  const activeEvents = await prisma.relationshipStateEvent.count({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      relationshipId: { in: relationships.map((relationship) => relationship.id) },
      action: 'ACTIVATE',
    },
  });
  if (activeEvents !== relationships.length) {
    throw new Error('The M2.4 synthetic relationships are missing initial ACTIVATE events.');
  }

  const baseline = await prisma.configurationBaseline.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      purpose: 'VERIFICATION',
      capturedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      snapshotCanonicalJson: { contains: record.id },
    },
  });
  if (!baseline) {
    throw new Error('The M2.4 synthetic configuration baseline is missing.');
  }
  const snapshot = JSON.parse(baseline.snapshotCanonicalJson) as {
    actions?: Array<{ workItemId?: string; implementsRelationshipIds?: string[] }>;
    evidence?: Array<{ evidenceObjectId?: string }>;
  };
  const implementsRelationship = relationships.find(
    (relationship) =>
      relationship.type === 'IMPLEMENTS' && relationship.targetObjectId === workItem.id,
  );
  if (
    !implementsRelationship ||
    !snapshot.actions?.some(
      (action) =>
        action.workItemId === workItem.id &&
        action.implementsRelationshipIds?.includes(implementsRelationship.id),
    ) ||
    !snapshot.evidence?.some((entry) => entry.evidenceObjectId === record.id) ||
    createHash('sha256').update(baseline.snapshotCanonicalJson, 'utf8').digest('hex') !==
      baseline.snapshotSha256
  ) {
    throw new Error('The M2.4 synthetic baseline is not an exact canonical trace snapshot.');
  }
  const impact = await prisma.baselineImpactBatch.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      baselineId: baseline.id,
      ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    },
  });
  if (!impact || !['COMPLETE', 'TRUNCATED'].includes(impact.status)) {
    throw new Error('The M2.4 synthetic baseline impact queue is missing.');
  }
}

async function verifyMes3PumpCoverGoldenThread(): Promise<void> {
  const definition = await prisma.travelerDefinition.findFirst({
    where: {
      id: MES0_PUMP_COVER_IDS.travelerDefinition,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      displayId: MES0_DISPLAY.travelerDefinition,
    },
    include: {
      revisions: {
        orderBy: { revisionNumber: 'asc' },
        include: { operations: { orderBy: { sequence: 'asc' } } },
      },
    },
  });
  const revision = definition?.revisions[0];
  if (
    !definition ||
    !revision ||
    definition.revisions.length !== 1 ||
    revision.state !== 'RELEASED' ||
    revision.derivationRelationshipId === null ||
    revision.processBaselineId === null ||
    definition.currentReleasedRevisionId !== revision.id ||
    definition.productionReleaseState !== 'NOT_AUTHORIZED' ||
    revision.productionReleaseState !== 'NOT_AUTHORIZED' ||
    revision.operations.length !== 5 ||
    revision.operations.some((operation, index) => operation.sequence !== index + 1)
  ) {
    throw new Error('The MES3 pump-cover traveler is not one released deterministic revision.');
  }
  const derivationRelationshipId = revision.derivationRelationshipId;
  const processBaselineId = revision.processBaselineId;

  const [baseline, relationship, instructionRevision, instance] = await Promise.all([
    prisma.configurationBaseline.findFirst({
      where: {
        id: processBaselineId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        purpose: 'RELEASE',
      },
      include: { impactBatches: { include: { items: true } } },
    }),
    prisma.relationship.findFirst({
      where: {
        id: derivationRelationshipId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'DERIVES_FROM',
        sourceObjectType: 'TravelerRevision',
        sourceObjectId: revision.id,
        targetObjectType: 'ConfigurationBaseline',
        targetObjectId: processBaselineId,
      },
      include: { stateEvents: { orderBy: { effectiveAt: 'desc' }, take: 1 } },
    }),
    prisma.documentRevision.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        id: { in: revision.operations.map((operation) => operation.instructionRevisionId) },
        state: 'RELEASED',
      },
    }),
    prisma.travelerInstance.findFirst({
      where: {
        id: MES0_PUMP_COVER_IDS.travelerInstance,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
      },
      include: {
        revisionBindings: { orderBy: { boundAt: 'asc' } },
        erpObservations: true,
        erpAssociations: true,
      },
    }),
  ]);
  const pin = EndpointRevisionRefSchema.safeParse(relationship?.targetRevisionRef);
  if (
    !baseline ||
    baseline.impactBatches.some((batch) => batch.items.length > 0) ||
    !relationship ||
    relationship.stateEvents[0]?.action !== 'ACTIVATE' ||
    !pin.success ||
    pin.data.kind !== 'CONFIGURATION_BASELINE' ||
    pin.data.baselineId !== baseline.id ||
    instructionRevision.length !==
      new Set(revision.operations.map((operation) => operation.instructionRevisionId)).size
  ) {
    throw new Error('The MES3 release lacks its exact baseline or instruction-revision pins.');
  }

  const initialBinding = instance?.revisionBindings[0];
  const observation = instance?.erpObservations[0];
  const association = instance?.erpAssociations[0];
  const serialReuse = await prisma.travelerInstance.count({
    where: { serializedUnitIdentityId: MES0_PUMP_COVER_IDS.unit },
  });
  if (
    !instance ||
    instance.displayId !== MES0_DISPLAY.travelerInstance ||
    instance.cardinality !== 'SERIALIZED_UNIT' ||
    instance.serializedUnitIdentityId !== MES0_PUMP_COVER_IDS.unit ||
    instance.serializedUnitDisplayId !== MES0_DISPLAY.unit ||
    instance.productionReleaseState !== 'NOT_AUTHORIZED' ||
    serialReuse !== 1 ||
    instance.revisionBindings.length !== 1 ||
    initialBinding?.bindingKind !== 'INITIAL' ||
    initialBinding.revisionId !== revision.id ||
    initialBinding.contentDigestSha256 !== revision.contentDigestSha256 ||
    !observation ||
    observation.adapterContractVersion !== MES0_ERP_ADAPTER_CONTRACT_VERSION ||
    observation.mode !== 'READ_ONLY' ||
    observation.adapterStatus !== 'OK' ||
    observation.synchronizationStatus !== 'CURRENT' ||
    observation.externalWorkOrderId !== MES0_DISPLAY.workOrder ||
    !association ||
    association.observationId !== observation.id ||
    association.observationSnapshotDigestSha256 !== observation.snapshotDigestSha256 ||
    association.expectedExternalWorkOrderId !== MES0_DISPLAY.workOrder
  ) {
    throw new Error('The MES3 one-serial instance or read-only ERP association is invalid.');
  }

  const auditObjectIds = [
    definition.id,
    revision.id,
    relationship.id,
    instance.id,
    initialBinding.id,
    observation.id,
    association.id,
  ];
  const auditedObjectCount = await prisma.activityEvent.count({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      objectId: { in: auditObjectIds },
    },
  });
  if (auditedObjectCount < auditObjectIds.length) {
    throw new Error('The MES3 golden thread is missing same-transaction mutation audits.');
  }
}

async function verifyUxT01aPumpCoverGoldenThread(): Promise<void> {
  const requirementSets = await prisma.requirementSet.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      sourceFileName: UX_T01A_PUMP_COVER_FIXTURE.sourceFileName,
    },
    include: {
      requirements: {
        where: { sourceTag: UX_T01A_PUMP_COVER_FIXTURE.sourceTag },
        include: {
          assessments: {
            where: { projectId: SYNTHETIC_PROJECT_ID, supersededAt: null },
          },
        },
      },
    },
  });
  const requirementSet = requirementSets[0];
  const requirement = requirementSet?.requirements[0];
  const assessment = requirement?.assessments[0];
  if (
    requirementSets.length !== 1 ||
    !requirementSet ||
    requirementSet.requirementCount !== 1 ||
    !requirement ||
    requirement.verbatimText.includes('synthetic industrial pump-cover unit') === false ||
    !assessment ||
    assessment.applicability !== 'APPLICABLE' ||
    assessment.code !== 'APPLY_AS_WRITTEN'
  ) {
    throw new Error('UX-T01A is missing its unique pump-cover requirement set and assessment.');
  }

  const [workItem, evidenceRecord] = await Promise.all([
    prisma.workItem.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        normalizedTitle: normalizeWorkItemTitle(UX_T01A_PUMP_COVER_FIXTURE.workTitle),
      },
    }),
    prisma.evidenceRecord.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        dataReference: UX_T01A_PUMP_COVER_FIXTURE.evidenceDataReference,
      },
    }),
  ]);
  if (
    !workItem ||
    !evidenceRecord ||
    evidenceRecord.linkedRequirementId !== requirement.id ||
    evidenceRecord.linkedWorkItemId !== workItem.id
  ) {
    throw new Error('UX-T01A requirement, work, and evidence identities are not connected.');
  }

  const [implementsLinks, evidenceLinks, verification, releaseBaseline, travelerRevision] =
    await Promise.all([
      prisma.relationship.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          type: 'IMPLEMENTS',
          sourceObjectType: 'SourceRequirement',
          sourceObjectId: requirement.id,
          targetObjectType: 'WorkItem',
          targetObjectId: workItem.id,
        },
      }),
      prisma.relationship.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          type: 'EVIDENCE_FOR',
          sourceObjectType: 'EvidenceRecord',
          sourceObjectId: evidenceRecord.id,
          targetObjectType: 'WorkItem',
          targetObjectId: workItem.id,
        },
      }),
      prisma.evidenceVerificationEvent.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          evidenceObjectType: 'EvidenceRecord',
          evidenceObjectId: evidenceRecord.id,
        },
        orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.configurationBaseline.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          requirementSetId: requirementSet.id,
          purpose: 'RELEASE',
          snapshotCanonicalJson: { contains: requirement.id },
        },
      }),
      prisma.travelerRevision.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          definitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
          state: 'RELEASED',
        },
      }),
    ]);
  if (
    implementsLinks.length !== 1 ||
    evidenceLinks.length !== 1 ||
    verification?.outcome !== 'VERIFIED' ||
    !releaseBaseline ||
    travelerRevision?.processBaselineId !== releaseBaseline.id
  ) {
    throw new Error('UX-T01A traceability or the traveler baseline pin is incomplete.');
  }

  const operationIds = [
    ...UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS,
    UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
  ];
  const [operations, actuals, buyoffs, ncr, disposition, ncrPackage, artifact, identities, edges] =
    await Promise.all([
      prisma.mesOperationInstance.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
          id: { in: operationIds },
        },
      }),
      prisma.mesProcessValue.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationInstanceId: {
            in: [MES0_PUMP_COVER_IDS.sprayOp, UX_T01A_PUMP_COVER_IDS.ncrReworkOperation],
          },
        },
      }),
      prisma.mesOperationBuyoff.findMany({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationInstanceId: {
            in: [MES0_PUMP_COVER_IDS.sprayOp, UX_T01A_PUMP_COVER_IDS.ncrReworkOperation],
          },
        },
      }),
      prisma.mesNcr.findFirst({
        where: {
          id: UX_T01A_PUMP_COVER_IDS.ncr,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
        },
      }),
      prisma.mesNcrDispositionOperation.findFirst({
        where: {
          id: UX_T01A_PUMP_COVER_IDS.ncrReworkLink,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
        },
      }),
      prisma.mesNcrDispositionPackage.findFirst({
        where: {
          id: UX_T01A_PUMP_COVER_IDS.ncrPackage,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          ncrId: UX_T01A_PUMP_COVER_IDS.ncr,
        },
      }),
      prisma.mes5AsBuiltArtifact.findFirst({
        where: {
          id: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
        },
      }),
      prisma.mes5GenealogyIdentity.findMany({
        where: {
          id: { in: [MES0_PUMP_COVER_IDS.powderLot, MES0_PUMP_COVER_IDS.unit] },
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
        },
      }),
      prisma.mes5GenealogyEdge.findMany({
        where: {
          id: UX_T01A_PUMP_COVER_IDS.genealogyEdge,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
        },
      }),
    ]);
  if (
    operations.length !== operationIds.length ||
    operations.some((operation) => operation.state !== 'COMPLETE') ||
    actuals.length < 3 ||
    buyoffs.filter((buyoff) => buyoff.operationInstanceId === MES0_PUMP_COVER_IDS.sprayOp)
      .length !== 2 ||
    buyoffs.filter(
      (buyoff) => buyoff.operationInstanceId === UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    ).length !== 2
  ) {
    throw new Error(
      'UX-T01A pump-cover execution, actuals, or independent buyoffs are incomplete.',
    );
  }
  const acceptedItems = Array.isArray(ncr?.acceptedAffectedItems) ? ncr.acceptedAffectedItems : [];
  if (
    !ncr ||
    ncr.displayId !== UX_T01A_PUMP_COVER_FIXTURE.ncrDisplayId ||
    ncr.sourceOperationInstanceId !== MES0_PUMP_COVER_IDS.sprayOp ||
    ncr.sourceTravelerInstanceId !== MES0_PUMP_COVER_IDS.travelerInstance ||
    ncr.sourceIdentityId !== MES0_PUMP_COVER_IDS.unit ||
    ncr.state !== 'CLOSED' ||
    ncr.disposition !== 'REWORK' ||
    ncr.recordHoldState !== 'RELEASED' ||
    ncr.physicalQuarantineState !== 'RELEASED' ||
    ncrPackage?.ncrId !== ncr.id ||
    !acceptedItems.some(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        'identityId' in item &&
        item.identityId === MES0_PUMP_COVER_IDS.unit,
    ) ||
    disposition?.operationInstanceId !== UX_T01A_PUMP_COVER_IDS.ncrReworkOperation ||
    disposition.sourceOperationId !== MES0_PUMP_COVER_IDS.sprayOp ||
    disposition.requiredRebuyoff !== true
  ) {
    throw new Error('UX-T01A NCR scope, containment, rework, closure, or package is incomplete.');
  }
  if (
    identities.length !== 2 ||
    edges.length !== 1 ||
    edges[0]?.ancestorIdentityId !== MES0_PUMP_COVER_IDS.powderLot ||
    edges[0]?.descendantIdentityId !== MES0_PUMP_COVER_IDS.unit ||
    edges[0]?.operationInstanceId !== MES0_PUMP_COVER_IDS.sprayOp
  ) {
    throw new Error('UX-T01A powder-to-pump-cover genealogy is incomplete.');
  }

  const manifest = Mes5AsBuiltManifestSchema.safeParse(artifact?.manifest);
  const artifactDocument =
    artifact?.inputSnapshot &&
    typeof artifact.inputSnapshot === 'object' &&
    !Array.isArray(artifact.inputSnapshot)
      ? (artifact.inputSnapshot as Record<string, unknown>)
      : null;
  const qualitySnapshot =
    artifactDocument?.quality &&
    typeof artifactDocument.quality === 'object' &&
    !Array.isArray(artifactDocument.quality)
      ? (artifactDocument.quality as Record<string, unknown>)
      : null;
  const snapshotContainsId = (rows: unknown, id: string): boolean =>
    Array.isArray(rows) &&
    rows.some((row) => typeof row === 'object' && row !== null && 'id' in row && row.id === id);
  if (
    !artifact ||
    !manifest.success ||
    manifest.data.acceptance.accepted !== true ||
    !manifest.data.evidenceLinks.some((link) => link.evidenceRecordId === evidenceRecord.id) ||
    !manifest.data.sourceRecords.some((source) => source.sourceType === 'MesNcr') ||
    !manifest.data.sourceRecords.some(
      (source) => source.sourceType === 'MesNcrDispositionOperation',
    ) ||
    !snapshotContainsId(qualitySnapshot?.ncrs, ncr.id) ||
    !snapshotContainsId(
      qualitySnapshot?.dispositionOperations,
      UX_T01A_PUMP_COVER_IDS.ncrReworkLink,
    )
  ) {
    throw new Error('UX-T01A immutable as-built artifact does not contain the complete chain.');
  }

  const uxIds = new Set<string>([
    UX_T01A_PUMP_COVER_IDS.ncr,
    UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
  ]);
  if (Object.values(MES0_FLANGE_IDS).some((id) => uxIds.has(id))) {
    throw new Error('UX-T01A fixture identities collide with the preserved flange fixture.');
  }
}

function assertM25RevisionPin(
  actual: unknown,
  expected: Readonly<Record<string, string | number>>,
  label: string,
): void {
  const parsed = EndpointRevisionRefSchema.safeParse(actual);
  if (!parsed.success || JSON.stringify(parsed.data) !== JSON.stringify(expected)) {
    throw new Error(`${label} does not carry the exact current revision pin.`);
  }
}

async function requireM25Relationship(
  type: string,
  sourceObjectType: string,
  sourceObjectId: string,
  targetObjectType: string,
  targetObjectId: string,
) {
  const matches = await prisma.relationship.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type,
      sourceObjectType,
      sourceObjectId,
      targetObjectType,
      targetObjectId,
    },
    include: {
      stateEvents: {
        orderBy: [{ effectiveAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
  });
  if (matches.length !== 1 || matches[0]?.stateEvents[0]?.action !== 'ACTIVATE') {
    throw new Error(
      `The M2.5 ${type} relationship ${sourceObjectType}->${targetObjectType} is not uniquely active.`,
    );
  }
  return matches[0];
}

async function latestM25EvidenceOutcome(evidenceObjectId: string): Promise<string | null> {
  const latest = await prisma.evidenceVerificationEvent.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      evidenceObjectType: 'EvidenceRecord',
      evidenceObjectId,
    },
    orderBy: [{ verifiedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });
  return latest?.outcome ?? null;
}

async function verifyM25Demo(): Promise<void> {
  const fixtureBytes = await readFile(
    resolve(__dirname, './fixtures/synthetic-m25-pilot-requirements.json'),
  );
  const fixture = JSON.parse(fixtureBytes.toString('utf8')) as { rows?: unknown[] };
  const fixtureRows = RequirementImportRowSchema.array().parse(fixture.rows);
  const fixtureSha256 = createHash('sha256').update(fixtureBytes).digest('hex');
  if (fixtureRows.length !== 24) {
    throw new Error('The M2.5 pilot source fixture must contain exactly 24 rows.');
  }

  const documentRevision = await prisma.documentRevision.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionLabel: 'M25-PILOT-1',
      state: 'RELEASED',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: fixtureSha256,
      externalReference: 'synthetic://forgeops/m2.5/pilot-requirements',
      document: { documentNumber: 'SYN-FORGEOPS-M25-PILOT' },
    },
    include: { document: true },
  });
  if (!documentRevision?.releasedAt) {
    throw new Error('The M2.5 pilot source is not one released immutable document revision.');
  }

  const requirementSets = await prisma.requirementSet.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      documentRevisionId: documentRevision.id,
      sourceFileSha256: fixtureSha256,
      sourceFileName: 'synthetic-m25-pilot-requirements.json',
    },
    include: { requirements: { orderBy: { ordinal: 'asc' } } },
  });
  const requirementSet = requirementSets[0];
  if (
    requirementSets.length !== 1 ||
    !requirementSet ||
    requirementSet.requirementCount !== 24 ||
    requirementSet.requirements.length !== 24 ||
    requirementSet.requirements.some(
      (requirement) => requirement.documentRevisionId !== documentRevision.id,
    )
  ) {
    throw new Error('The M2.5 seed must import exactly 24 requirements from one source revision.');
  }
  const expectedTags = fixtureRows.map((row) => row.sourceTag);
  const actualTags = requirementSet.requirements.map((requirement) => requirement.sourceTag);
  if (JSON.stringify(actualTags) !== JSON.stringify(expectedTags)) {
    throw new Error('The M2.5 imported requirement ordering does not match the immutable fixture.');
  }

  const currentAssessments = await prisma.tailoringAssessment.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      sourceRequirementId: {
        in: requirementSet.requirements.map((requirement) => requirement.id),
      },
      supersededAt: null,
    },
    include: {
      sourceRequirement: true,
      applicabilityRequest: { include: { approval: true } },
    },
  });
  const applicable = currentAssessments.filter(
    (assessment) => assessment.applicability === 'APPLICABLE',
  );
  const notApplicable = currentAssessments.filter(
    (assessment) => assessment.applicability === 'NOT_APPLICABLE',
  );
  const naAssessment = notApplicable[0];
  const naRequest = naAssessment?.applicabilityRequest;
  if (
    currentAssessments.length !== 24 ||
    new Set(currentAssessments.map((assessment) => assessment.sourceRequirementId)).size !== 24 ||
    applicable.length !== 23 ||
    notApplicable.length !== 1 ||
    naAssessment?.sourceRequirement.sourceTag !== 'SYN-M25-006' ||
    naAssessment.code !== 'NOT_APPLICABLE_TO_SYNTHETIC_SCOPE' ||
    naAssessment.id !== naAssessment.applicabilityRequestId ||
    !naRequest?.approval ||
    naRequest.requesterPersonId !== SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId ||
    naRequest.approval.approverPersonId !== SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId
  ) {
    throw new Error(
      'The M2.5 applicability fixture is not 23 applicable plus one independently approved N/A.',
    );
  }

  const requirementsByTag = new Map(
    requirementSet.requirements.map((requirement) => [requirement.sourceTag, requirement]),
  );
  const requireRequirement = (sourceTag: string) => {
    const requirement = requirementsByTag.get(sourceTag);
    if (!requirement) throw new Error(`The M2.5 requirement ${sourceTag} is missing.`);
    return requirement;
  };
  const completeRequirement = requireRequirement('SYN-M25-001');
  const missingOwnerRequirement = requireRequirement('SYN-M25-002');
  const missingMethodRequirement = requireRequirement('SYN-M25-003');
  const missingResultRequirement = requireRequirement('SYN-M25-004');
  const missingEvidenceRequirement = requireRequirement('SYN-M25-005');

  const workTitles = [
    'M25-PILOT-COMPLETE-CHAIN',
    'M25-PILOT-NO-OWNER',
    'M25-PILOT-MISSING-METHOD',
    'M25-PILOT-MISSING-RESULT',
    'M25-PILOT-MISSING-EVIDENCE',
    'M25-PILOT-MITIGATION',
  ] as const;
  const workItems = await prisma.workItem.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      normalizedTitle: { in: workTitles.map((title) => normalizeWorkItemTitle(title)) },
    },
  });
  const workByTitle = new Map(workItems.map((workItem) => [workItem.title, workItem]));
  const requireWork = (title: (typeof workTitles)[number]) => {
    const workItem = workByTitle.get(title);
    if (!workItem) throw new Error(`The M2.5 work fixture ${title} is missing.`);
    return workItem;
  };
  if (workItems.length !== workTitles.length) {
    throw new Error('The M2.5 seed must create exactly one of each pilot work fixture.');
  }
  const completeWork = requireWork('M25-PILOT-COMPLETE-CHAIN');
  const missingOwnerWork = requireWork('M25-PILOT-NO-OWNER');
  const missingMethodWork = requireWork('M25-PILOT-MISSING-METHOD');
  const missingResultWork = requireWork('M25-PILOT-MISSING-RESULT');
  const missingEvidenceWork = requireWork('M25-PILOT-MISSING-EVIDENCE');
  const mitigationWork = requireWork('M25-PILOT-MITIGATION');
  if (
    completeWork.state !== 'VERIFIED' ||
    !completeWork.accountableOwnerPersonId ||
    missingOwnerWork.state !== 'SUBMITTED' ||
    missingOwnerWork.accountableOwnerPersonId !== null ||
    missingMethodWork.state !== 'COMPLETE' ||
    !missingMethodWork.accountableOwnerPersonId ||
    missingResultWork.state !== 'COMPLETE' ||
    !missingResultWork.accountableOwnerPersonId ||
    missingEvidenceWork.state !== 'VERIFIED' ||
    !missingEvidenceWork.accountableOwnerPersonId
  ) {
    throw new Error('The M2.5 work states do not isolate the four deterministic trace gaps.');
  }

  const completeImplements = await requireM25Relationship(
    'IMPLEMENTS',
    'SourceRequirement',
    completeRequirement.id,
    'WorkItem',
    completeWork.id,
  );
  const completeVerifies = await requireM25Relationship(
    'VERIFIES',
    'WorkItem',
    completeWork.id,
    'SourceRequirement',
    completeRequirement.id,
  );
  assertM25RevisionPin(
    completeImplements.targetRevisionRef,
    { kind: 'WORK_ITEM_VERSION', version: completeWork.version },
    'Complete-chain implementation',
  );
  assertM25RevisionPin(
    completeVerifies.sourceRevisionRef,
    { kind: 'WORK_ITEM_VERSION', version: completeWork.version },
    'Complete-chain verification',
  );

  const completeEvidence = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: 'synthetic://m2.5/pilot-complete-evidence',
      linkedRequirementId: completeRequirement.id,
      linkedWorkItemId: completeWork.id,
    },
  });
  if (!completeEvidence || (await latestM25EvidenceOutcome(completeEvidence.id)) !== 'VERIFIED') {
    throw new Error('The M2.5 complete chain does not end in supported verified evidence.');
  }
  await requireM25Relationship(
    'EVIDENCE_FOR',
    'EvidenceRecord',
    completeEvidence.id,
    'SourceRequirement',
    completeRequirement.id,
  );

  const missingOwnerLink = await requireM25Relationship(
    'IMPLEMENTS',
    'SourceRequirement',
    missingOwnerRequirement.id,
    'WorkItem',
    missingOwnerWork.id,
  );
  assertM25RevisionPin(
    missingOwnerLink.targetRevisionRef,
    { kind: 'WORK_ITEM_VERSION', version: missingOwnerWork.version },
    'Missing-owner implementation',
  );

  await requireM25Relationship(
    'IMPLEMENTS',
    'SourceRequirement',
    missingMethodRequirement.id,
    'WorkItem',
    missingMethodWork.id,
  );
  const unexpectedMethod = await prisma.relationship.count({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'VERIFIES',
      sourceObjectId: missingMethodWork.id,
      targetObjectId: missingMethodRequirement.id,
    },
  });
  if (unexpectedMethod !== 0) {
    throw new Error('The M2.5 MISSING_METHOD fixture unexpectedly has a verification method.');
  }

  await requireM25Relationship(
    'IMPLEMENTS',
    'SourceRequirement',
    missingResultRequirement.id,
    'WorkItem',
    missingResultWork.id,
  );
  await requireM25Relationship(
    'VERIFIES',
    'WorkItem',
    missingResultWork.id,
    'SourceRequirement',
    missingResultRequirement.id,
  );
  const missingResultEvidence = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: 'synthetic://m2.5/pilot-missing-result-evidence',
      linkedRequirementId: missingResultRequirement.id,
      linkedWorkItemId: missingResultWork.id,
    },
  });
  if (
    !missingResultEvidence ||
    (await latestM25EvidenceOutcome(missingResultEvidence.id)) !== 'VERIFIED'
  ) {
    throw new Error('The M2.5 MISSING_RESULT fixture must keep its evidence supported.');
  }

  await requireM25Relationship(
    'IMPLEMENTS',
    'SourceRequirement',
    missingEvidenceRequirement.id,
    'WorkItem',
    missingEvidenceWork.id,
  );
  await requireM25Relationship(
    'VERIFIES',
    'WorkItem',
    missingEvidenceWork.id,
    'SourceRequirement',
    missingEvidenceRequirement.id,
  );
  const retractedEvidence = await prisma.evidenceRecord.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      dataReference: 'synthetic://m2.5/pilot-missing-evidence',
      linkedRequirementId: missingEvidenceRequirement.id,
      linkedWorkItemId: missingEvidenceWork.id,
    },
  });
  if (
    !retractedEvidence ||
    (await latestM25EvidenceOutcome(retractedEvidence.id)) !== 'RETRACTED'
  ) {
    throw new Error('The M2.5 MISSING_EVIDENCE fixture must end with retracted evidence.');
  }

  const naExecutionLinks = await prisma.relationship.count({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: { in: ['IMPLEMENTS', 'VERIFIES', 'EVIDENCE_FOR'] },
      OR: [
        { sourceObjectId: naAssessment.sourceRequirementId },
        { targetObjectId: naAssessment.sourceRequirementId },
      ],
    },
  });
  if (naExecutionLinks !== 0) {
    throw new Error('The M2.5 approved N/A fixture must not carry execution-gap relationships.');
  }

  const decisions = await prisma.decision.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      revisions: {
        some: {
          question: 'M2.5 pilot: accept synthetic process deviation for internal hardware finish?',
        },
      },
    },
    include: {
      revisions: {
        orderBy: { revisionNumber: 'asc' },
        include: { alternatives: true, consultedParticipants: true },
      },
    },
  });
  const decision = decisions[0];
  const decisionFirst = decision?.revisions[0];
  const decisionLatest = decision?.revisions[1];
  if (
    decisions.length !== 1 ||
    !decision ||
    decision.revisions.length !== 2 ||
    decisionFirst?.revisionNumber !== 1 ||
    decisionLatest?.revisionNumber !== 2 ||
    decisionLatest.predecessorRevisionId !== decisionFirst.id ||
    decisionLatest.decisionOwnerPersonId !==
      SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId ||
    decisionLatest.decisionAuthorityPersonId !==
      SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId ||
    decisionLatest.alternatives.filter((alternative) => alternative.selected).length !== 1 ||
    decisionLatest.alternatives.find((alternative) => alternative.selected)?.label !==
      decisionLatest.selectedOption ||
    decisionLatest.consultedParticipants.length !== 2
  ) {
    throw new Error(
      'The M2.5 decision fixture is not one contiguous, governed two-revision chain.',
    );
  }

  const decisionWorkLink = await requireM25Relationship(
    'AFFECTS',
    'Decision',
    decision.id,
    'WorkItem',
    completeWork.id,
  );
  assertM25RevisionPin(
    decisionWorkLink.sourceRevisionRef,
    { kind: 'DECISION_REVISION', revisionId: decisionLatest.id },
    'Decision-to-work source',
  );
  assertM25RevisionPin(
    decisionWorkLink.targetRevisionRef,
    { kind: 'WORK_ITEM_VERSION', version: completeWork.version },
    'Decision-to-work target',
  );
  const decisionDocumentLink = await requireM25Relationship(
    'AFFECTS',
    'Decision',
    decision.id,
    'Document',
    documentRevision.documentId,
  );
  assertM25RevisionPin(
    decisionDocumentLink.sourceRevisionRef,
    { kind: 'DECISION_REVISION', revisionId: decisionLatest.id },
    'Decision-to-document source',
  );
  assertM25RevisionPin(
    decisionDocumentLink.targetRevisionRef,
    { kind: 'DOCUMENT_REVISION', revisionId: documentRevision.id },
    'Decision-to-document target',
  );
  const decisionEvidenceLink = await requireM25Relationship(
    'EVIDENCE_FOR',
    'EvidenceRecord',
    completeEvidence.id,
    'Decision',
    decision.id,
  );
  assertM25RevisionPin(
    decisionEvidenceLink.targetRevisionRef,
    { kind: 'DECISION_REVISION', revisionId: decisionLatest.id },
    'Decision evidence target',
  );

  const risks = await prisma.risk.findMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      revisions: { some: { title: 'M2.5 pilot traceability gap risk' } },
    },
    include: { revisions: { orderBy: { revisionNumber: 'asc' } } },
  });
  const risk = risks[0];
  const riskFirst = risk?.revisions[0];
  const riskLatest = risk?.revisions[1];
  if (
    risks.length !== 1 ||
    !risk ||
    risk.revisions.length !== 2 ||
    riskFirst?.revisionNumber !== 1 ||
    riskLatest?.revisionNumber !== 2 ||
    riskLatest.predecessorRevisionId !== riskFirst.id ||
    riskLatest.state !== 'MITIGATING' ||
    riskLatest.mitigationOwnerPersonId !== SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId ||
    riskLatest.riskScore !== 4 ||
    riskLatest.residualScore !== 1
  ) {
    throw new Error('The M2.5 risk fixture is not one contiguous, scored mitigation chain.');
  }
  const mitigationLink = await requireM25Relationship(
    'MITIGATES',
    'WorkItem',
    mitigationWork.id,
    'Risk',
    risk.id,
  );
  assertM25RevisionPin(
    mitigationLink.sourceRevisionRef,
    { kind: 'WORK_ITEM_VERSION', version: mitigationWork.version },
    'Risk mitigation source',
  );
  assertM25RevisionPin(
    mitigationLink.targetRevisionRef,
    { kind: 'RISK_REVISION', revisionId: riskLatest.id },
    'Risk mitigation target',
  );
}

async function main(): Promise<void> {
  try {
    await verifySeed();
  } finally {
    await prisma.$disconnect();
  }
}

void main();
