// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import {
  AdjudicationAdvisorProposalOutputSchema,
  AdjudicationAdvisorProposalInputSchema,
  AdjudicationAdvisorQuestionInputSchema,
  EngagementPackRevisionConfigurationSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { AdjudicationService } from '../../src/adjudication/adjudication.service';
import { PrismaAdjudicationStore } from '../../src/adjudication/prisma-adjudication.store';
import { AiProviderGateway } from '../../src/ai/ai-provider.gateway';
import { PrismaAiExecutionStore } from '../../src/ai/prisma-ai-execution.store';
import { PrismaIdentityStore } from '../../src/identity/prisma-identity.store';
import type { Prisma } from '../../src/infrastructure/database/prisma.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import {
  FakeTailoringAssistantProvider as FakeAdjudicationAdvisorProvider,
  TailoringAssistantProviderError,
  type TailoringAssistantProvider,
} from '../../src/tailoring/tailoring-assistant.provider';
import { FakeOracleExtractionProvider } from '../../src/tailoring/oracle-extraction.provider';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actor = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
const actorSessionId = uuidv7();
const alternateActorSessionId = uuidv7();
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: actor.personId,
  sessionId: actorSessionId,
  displayName: actor.displayName,
  email: actor.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const projectId = uuidv7();
const foreignOrganizationId = uuidv7();
const foreignProgramId = uuidv7();
const foreignProjectId = uuidv7();
const documentId = uuidv7();
const documentRevisionId = uuidv7();
const requirementSetId = uuidv7();
const tailoringSchemeId = uuidv7();
const tailoringCodeId = uuidv7();
const engagementPackId = uuidv7();
const engagementPackRevisionId = uuidv7();
const workItemId = uuidv7();
const workItemSequence = 1_950_000_000 + Math.floor(Math.random() * 100_000_000);

const requirementIds = {
  primary: uuidv7(),
  invalidScope: uuidv7(),
  legacyFirst: uuidv7(),
  retryRace: uuidv7(),
  artifactPair: uuidv7(),
  configuredOut: uuidv7(),
} as const;

const requirementRows = [
  {
    id: requirementIds.primary,
    sourceTag: 'D-0054-PRIMARY',
    verbatimText:
      'The synthetic Phase 1 primary requirement shall retain a human-authoritative disposition.',
  },
  {
    id: requirementIds.invalidScope,
    sourceTag: 'D-0054-SCOPE',
    verbatimText:
      'The synthetic Phase 1 scope requirement shall be ruled out only with an approved scope basis.',
  },
  {
    id: requirementIds.legacyFirst,
    sourceTag: 'D-0054-DUAL',
    verbatimText:
      'The synthetic Phase 1 dual-authority requirement shall never have two current authorities.',
  },
  {
    id: requirementIds.retryRace,
    sourceTag: 'D-0054-RETRY-RACE',
    verbatimText:
      'The synthetic Phase 1 retry requirement shall serialize advisor proposal retries.',
  },
  {
    id: requirementIds.artifactPair,
    sourceTag: 'D-0054-ARTIFACT-PAIR',
    verbatimText:
      'The synthetic Phase 1 proposal requirement shall retain its package and action pair.',
  },
  {
    id: requirementIds.configuredOut,
    sourceTag: 'D-0054-OUTSIDE-PACK',
    verbatimText:
      'The synthetic Phase 1 configured-out requirement shall never enter a session outside its immutable pack scope.',
  },
] as const;

interface SessionFixture {
  sessionId: string;
  sourceRequirementId: string;
  questionTurnId: string;
  answerTurnId: string;
  proposalTurnId: string;
  proposalRunId: string;
  workPackageId: string;
  actionRecordId: string;
}

let prisma: PrismaService;
let audit: AuditService;
let service: AdjudicationService;
let programId: string;
let primary: SessionFixture;
let invalidScope: SessionFixture;
let legacyFirst: SessionFixture;
let approvedScopeClaimId: string;
let nonScopeClaimId: string;
let initialized = false;

const fakeProviderDescriptor = {
  kind: 'fake' as const,
  model: 'fake-deterministic',
  engine: 'in-process',
};

function providerGateway(provider: TailoringAssistantProvider): AiProviderGateway {
  return new AiProviderGateway(
    new PrismaAiExecutionStore(prisma),
    provider,
    new FakeOracleExtractionProvider(),
  );
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
        .map(([key, child]) => [key, canonicalizeJson(child)]),
    );
  }
  return value;
}

function jsonHash(value: unknown): string {
  return sha256(JSON.stringify(canonicalizeJson(value)));
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function directSessionData(sourceRequirementId: string) {
  return {
    id: uuidv7(),
    organizationId,
    programId,
    projectId,
    requirementSetId,
    sourceDocumentRevisionId: documentRevisionId,
    sourceRequirementId,
    engagementPackRevisionId,
    tailoringSchemeId,
    state: 'IN_REVIEW' as const,
    createdByPersonId: actor.personId,
    createdSessionId: actorSessionId,
  };
}

function directApprovedClaimData(
  overrides: {
    approvalState?: 'APPROVED' | 'DRAFT';
    approvedAt?: Date | null;
    approvedByPersonId?: string | null;
    createdSessionId?: string | null;
    sourceLabel?: string | null;
    statement?: string;
    structuredValue?: Prisma.InputJsonValue;
  } = {},
) {
  return {
    id: uuidv7(),
    organizationId,
    projectId,
    adjudicationSessionId: primary.sessionId,
    sourceRequirementId: primary.sourceRequirementId,
    logicalId: uuidv7(),
    kind: 'CONTEXT' as const,
    statement: 'A raw Phase 1 claim used only to prove a database invariant.',
    structuredValue: {} as Prisma.InputJsonValue,
    sourceLabel: null,
    sourceDocumentRevisionId: null,
    evidenceDocumentRevisionId: null,
    confidence: 'CONFIRMED' as const,
    approvalState: 'APPROVED' as const,
    ownerPersonId: null,
    effectiveAt: null,
    approvedByPersonId: actor.personId,
    approvedAt: new Date(),
    createdByPersonId: actor.personId,
    createdSessionId: actorSessionId,
    supersedesClaimId: null,
    ...overrides,
  };
}

function required<T>(value: T | undefined | null, description: string): T {
  if (value === undefined || value === null) {
    throw new Error(`Phase 1 integration fixture is missing ${description}.`);
  }
  return value;
}

async function createSessionWithProposal(sourceRequirementId: string): Promise<SessionFixture> {
  const session = await service.createSession(principal, {
    projectId,
    engagementPackRevisionId,
    requirementSetId,
    sourceRequirementId,
  });

  await service.askFocusedQuestion(principal, {
    projectId,
    adjudicationSessionId: session.id,
    sourceRequirementId,
    humanQuestion: null,
    additionalContext: null,
    retryOfAssistantRunId: null,
  });
  const afterQuestion = await service.detail(principal, {
    projectId,
    adjudicationSessionId: session.id,
  });
  const question = required(
    afterQuestion.advisorTurns.find((turn) => turn.kind === 'ASSISTANT_QUESTION'),
    'focused assistant question',
  );
  if (question.kind !== 'ASSISTANT_QUESTION') {
    throw new Error('The fixture assistant question has the wrong transcript kind.');
  }

  const exactAnswer = `  Exact synthetic answer for ${sourceRequirementId}; surrounding spaces are durable.  `;
  await service.answerAndPropose(principal, {
    projectId,
    adjudicationSessionId: session.id,
    advisorQuestionTurnId: question.id,
    answer: exactAnswer,
    additionalContext: null,
    retryOfAssistantRunId: null,
  });
  const detail = await service.detail(principal, {
    projectId,
    adjudicationSessionId: session.id,
  });
  const answer = required(
    detail.advisorTurns.find((turn) => turn.kind === 'HUMAN_ANSWER'),
    'human advisor answer',
  );
  const proposal = required(
    detail.advisorTurns.find((turn) => turn.kind === 'ASSISTANT_PROPOSAL'),
    'assistant proposal',
  );
  const workPackage = required(detail.workPackages[0], 'proposed work package');
  const actionRecord = required(detail.actionRecords[0], 'proposed action record');
  if (answer.kind !== 'HUMAN_ANSWER' || proposal.kind !== 'ASSISTANT_PROPOSAL') {
    throw new Error(
      'The fixture transcript does not contain the expected answer/proposal topology.',
    );
  }
  if (answer.answer.answer !== exactAnswer) {
    throw new Error('The fixture did not preserve the exact human answer bytes.');
  }

  return {
    sessionId: session.id,
    sourceRequirementId,
    questionTurnId: question.id,
    answerTurnId: answer.id,
    proposalTurnId: proposal.id,
    proposalRunId: proposal.assistantRunId,
    workPackageId: workPackage.id,
    actionRecordId: actionRecord.id,
  };
}

async function recordDirectJudgmentTriplet(
  transaction: Prisma.TransactionClient,
  fixture: SessionFixture,
  contract: {
    applicability: 'UNDETERMINED' | 'NOT_APPLICABLE';
    rationale: string | null;
    scopeBasisClaimId: string | null;
  },
): Promise<void> {
  const rows = [
    {
      id: uuidv7(),
      dimension: 'CONTRACT_DISPOSITION' as const,
      value: {
        applicability: contract.applicability,
        tailoringSchemeId,
        tailoringCodeId: null,
        rationale: contract.rationale,
        scopeBasisSessionClaimId: contract.scopeBasisClaimId,
        evidenceDocumentRevisionIds: [],
      },
      applicability: contract.applicability,
      tailoringSchemeId,
      tailoringCodeId: null,
      rationale: contract.rationale,
      scopeBasisClaimId: contract.scopeBasisClaimId,
      notYetDueTrigger: null,
      actionRecordId: null,
      accountableActor: null,
      responsibilityRationale: null,
    },
    {
      id: uuidv7(),
      dimension: 'EXECUTION_READINESS' as const,
      value: {
        implementationFact: 'IMPLEMENTED',
        verificationFact: 'VERIFIED',
        evidenceFact: 'ACCEPTED',
        lifecycleTrigger: null,
        openActionRecordIds: [],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      applicability: null,
      tailoringSchemeId: null,
      tailoringCodeId: null,
      rationale: null,
      scopeBasisClaimId: null,
      notYetDueTrigger: null,
      actionRecordId: null,
      accountableActor: null,
      responsibilityRationale: null,
    },
    {
      id: uuidv7(),
      dimension: 'RESPONSIBILITY_AUTHORITY' as const,
      value: {
        obligatedActor: 'Synthetic accountable human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Synthetic human adjudication authority',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'CONFIRMED',
        basisSessionClaimIds: [],
      },
      applicability: null,
      tailoringSchemeId: null,
      tailoringCodeId: null,
      rationale: null,
      scopeBasisClaimId: null,
      notYetDueTrigger: null,
      actionRecordId: null,
      accountableActor: 'Synthetic accountable human adjudicator',
      responsibilityRationale: 'Synthetic human adjudication authority',
    },
  ];

  for (const row of rows) {
    await transaction.requirementJudgment.create({
      data: {
        id: row.id,
        organizationId,
        projectId,
        adjudicationSessionId: fixture.sessionId,
        sourceRequirementId: fixture.sourceRequirementId,
        dimension: row.dimension,
        advisorProposalTurnId: fixture.proposalTurnId,
        value: asJson(row.value),
        applicability: row.applicability,
        tailoringSchemeId: row.tailoringSchemeId,
        tailoringCodeId: row.tailoringCodeId,
        rationale: row.rationale,
        scopeBasisClaimId: row.scopeBasisClaimId,
        notYetDueTrigger: row.notYetDueTrigger,
        actionRecordId: row.actionRecordId,
        accountableActor: row.accountableActor,
        responsibilityRationale: row.responsibilityRationale,
        acceptedByPersonId: actor.personId,
        acceptedSessionId: actorSessionId,
        supersedesJudgmentId: null,
      },
    });
    await audit.record(transaction, {
      organizationId,
      actorPersonId: actor.personId,
      actorSessionId,
      assistantRunId: fixture.proposalRunId,
      action: 'adjudication.judgment.accepted',
      objectType: 'RequirementJudgment',
      objectId: row.id,
      summary: `Direct database invariant fixture for ${row.dimension}.`,
      details: { fixture: 'd0054-direct-invariant', dimension: row.dimension },
    });
  }
}

async function acceptPrimaryJudgments(): Promise<void> {
  await service.acceptJudgments(principal, {
    projectId,
    adjudicationSessionId: primary.sessionId,
    sourceRequirementId: primary.sourceRequirementId,
    advisorProposalTurnId: primary.proposalTurnId,
    expectedCurrentJudgmentIds: {
      contractDisposition: null,
      executionReadiness: null,
      responsibilityAuthority: null,
    },
    contractDisposition: {
      applicability: 'UNDETERMINED',
      tailoringSchemeId,
      tailoringCodeId: null,
      rationale: null,
      scopeBasisSessionClaimId: null,
      evidenceDocumentRevisionIds: [],
    },
    executionReadiness: {
      implementationFact: 'NOT_STARTED',
      verificationFact: 'NOT_STARTED',
      evidenceFact: 'NOT_COLLECTED',
      lifecycleTrigger: null,
      openActionRecordIds: [primary.actionRecordId],
      externalDependency: null,
      basisSessionClaimIds: [],
    },
    responsibilityAuthority: {
      obligatedActor: 'Synthetic accountable human adjudicator',
      performingOrganization: 'Synthetic organization',
      decisionAuthority: 'Synthetic human adjudication authority',
      supportingOrganization: null,
      externalDependency: null,
      confidence: 'TBD',
      basisSessionClaimIds: [],
    },
  });
}

beforeAll(async () => {
  prisma = new PrismaService();
  audit = new AuditService(() => new Date(), uuidv7);
  const store = new PrismaAdjudicationStore(prisma, audit);
  service = new AdjudicationService(
    store,
    providerGateway(new FakeAdjudicationAdvisorProvider()),
    new PolicyService(DEFAULT_POLICY_ENGINE),
  );

  // Phase 1 rows persist actor-session provenance.  Use the production
  // identity store so this fixture exercises the same authenticated-session
  // invariant as a real request rather than relying on a dangling UUID.
  const identityStore = new PrismaIdentityStore(prisma, audit);
  await identityStore.createSession({
    id: actorSessionId,
    organizationId,
    personId: actor.personId,
    identityId: actor.identityId,
    tokenHash: sha256(`synthetic-d0054-adjudication-${actorSessionId}`),
    expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  });
  await identityStore.createSession({
    id: alternateActorSessionId,
    organizationId,
    personId: actor.personId,
    identityId: actor.identityId,
    tokenHash: sha256(`synthetic-d0054-adjudication-${alternateActorSessionId}`),
    expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  });

  const existingProgram = await prisma.program.findFirstOrThrow({
    where: { organizationId },
    select: { id: true },
  });
  programId = existingProgram.id;

  await prisma.project.create({
    data: {
      id: projectId,
      organizationId,
      programId,
      name: `Synthetic D-0054 invariant project ${randomUUID().slice(0, 8)}`,
      description: 'Synthetic isolated project for Phase 1 direct database invariant coverage.',
    },
  });
  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `D0054-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic D-0054 direct-invariant source',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: documentRevisionId,
      organizationId,
      documentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'a'.repeat(64),
      authoredByPersonId: actor.personId,
    },
  });
  for (const state of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
    await prisma.documentRevision.update({ where: { id: documentRevisionId }, data: { state } });
  }
  await prisma.requirementSet.create({
    data: {
      id: requirementSetId,
      organizationId,
      documentRevisionId,
      sourceFileSha256: randomUUID().replaceAll('-', '').padEnd(64, '0').slice(0, 64),
      sourceFileName: 'synthetic-d0054-invariants.csv',
      importedByPersonId: actor.personId,
      requirementCount: requirementRows.length,
    },
  });
  await prisma.sourceRequirement.createMany({
    data: requirementRows.map((row, ordinal) => ({
      id: row.id,
      organizationId,
      requirementSetId,
      documentRevisionId,
      sourceTag: row.sourceTag,
      verbatimText: row.verbatimText,
      sourceModality: 'shall',
      locatorPage: ordinal + 1,
      locatorSection: `D-0054.${ordinal + 1}`,
      locatorAdditional: {},
      parentId: null,
      ordinal,
      provenance: 'STRUCTURED_IMPORT' as const,
    })),
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringScheme.create({
      data: {
        id: tailoringSchemeId,
        organizationId,
        projectId,
        name: 'Synthetic D-0054 immutable scheme',
        description: 'The isolated code vocabulary for direct database invariant tests.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: tailoringCodeId,
        organizationId,
        tailoringSchemeId,
        codeId: 'D0054-APPLY',
        label: 'Synthetic apply as written',
        definition: 'Synthetic test code for the isolated Phase 1 scheme.',
      },
    });
  });

  const configuration = EngagementPackRevisionConfigurationSchema.parse({
    tailoringSchemeId,
    // Production seeds exactly one Phase 1 requirement. This isolated
    // database-invariant fixture names all of its deliberately separate
    // synthetic rows so each session still proves the config-scoped boundary.
    sourceRequirementIds: requirementRows
      .filter((row) => row.id !== requirementIds.configuredOut)
      .map((row) => row.id),
    terminology: {
      adjudication: 'Synthetic direct-invariant adjudication',
      authority: 'Human-only authority',
    },
    readinessMappings: [
      {
        id: 'synthetic-direct-unready',
        label: 'Synthetic action pending',
        definition:
          'The synthetic requirement is not yet ready and requires its human-reviewed follow-up action.',
        implementationFacts: ['NOT_STARTED'],
        verificationFacts: ['NOT_STARTED'],
        evidenceFacts: ['NOT_COLLECTED'],
        requiresLifecycleTrigger: false,
        requiresOpenAction: true,
      },
      {
        id: 'synthetic-direct-ready',
        label: 'Synthetic ready',
        definition: 'All independently recorded readiness facts are complete.',
        implementationFacts: ['IMPLEMENTED', 'NOT_REQUIRED'],
        verificationFacts: ['VERIFIED', 'NOT_REQUIRED'],
        evidenceFacts: ['ACCEPTED', 'NOT_REQUIRED'],
        requiresLifecycleTrigger: false,
        requiresOpenAction: false,
      },
    ],
    responsibilityRoleNames: ['Synthetic accountable human adjudicator'],
    outputTemplateId: 'synthetic-direct-invariant-pack',
  });
  await prisma.$transaction(async (transaction) => {
    const pack = await transaction.engagementPack.create({
      data: {
        id: engagementPackId,
        organizationId,
        projectId,
        name: `Synthetic D-0054 pack ${randomUUID().slice(0, 8)}`,
        description: 'Synthetic immutable pack for Phase 1 direct database invariant coverage.',
        createdByPersonId: actor.personId,
        createdSessionId: actorSessionId,
      },
    });
    await audit.record(transaction, {
      organizationId,
      actorPersonId: actor.personId,
      actorSessionId,
      action: 'adjudication.engagement_pack.created',
      objectType: 'EngagementPack',
      objectId: pack.id,
      summary: 'Created a synthetic direct-invariant engagement pack.',
      details: { fixture: 'd0054-direct-invariant', projectId },
    });
    const revision = await transaction.engagementPackRevision.create({
      data: {
        id: engagementPackRevisionId,
        organizationId,
        engagementPackId: pack.id,
        projectId,
        requirementSetId,
        sourceDocumentRevisionId: documentRevisionId,
        revision: 1,
        configuration,
        contentSha256: jsonHash(configuration),
        supersedesEngagementPackRevisionId: null,
        createdByPersonId: actor.personId,
        createdSessionId: actorSessionId,
      },
    });
    await audit.record(transaction, {
      organizationId,
      actorPersonId: actor.personId,
      actorSessionId,
      action: 'adjudication.engagement_pack_revision.created',
      objectType: 'EngagementPackRevision',
      objectId: revision.id,
      summary: 'Created a synthetic direct-invariant engagement pack revision.',
      details: { fixture: 'd0054-direct-invariant', engagementPackId: pack.id },
    });
  });

  primary = await createSessionWithProposal(requirementIds.primary);
  invalidScope = await createSessionWithProposal(requirementIds.invalidScope);
  legacyFirst = await createSessionWithProposal(requirementIds.legacyFirst);

  const approvedScopeClaim = await service.recordClaim(principal, {
    projectId,
    adjudicationSessionId: primary.sessionId,
    sourceRequirementId: primary.sourceRequirementId,
    kind: 'SCOPE_BASIS',
    statement: 'Synthetic approved scope basis retained for append-only coverage.',
    structuredValue: { fixture: 'd0054-direct-invariant' },
    sourceLabel: 'Synthetic scope source',
    sourceDocumentRevisionId: null,
    evidenceDocumentRevisionId: null,
    confidence: 'CONFIRMED',
    ownerPersonId: null,
    effectiveAt: null,
  });
  approvedScopeClaimId = approvedScopeClaim.id;

  const nonScopeClaim = await service.recordClaim(principal, {
    projectId,
    adjudicationSessionId: invalidScope.sessionId,
    sourceRequirementId: invalidScope.sourceRequirementId,
    kind: 'CONTEXT',
    statement: 'Synthetic approved context is deliberately not a scope basis.',
    structuredValue: { fixture: 'd0054-direct-invariant' },
    sourceLabel: 'Synthetic context source',
    sourceDocumentRevisionId: null,
    evidenceDocumentRevisionId: null,
    confidence: 'CONFIRMED',
    ownerPersonId: null,
    effectiveAt: null,
  });
  nonScopeClaimId = nonScopeClaim.id;

  await acceptPrimaryJudgments();
  await prisma.workItem.create({
    data: {
      id: workItemId,
      organizationId,
      displayId: `D54-${workItemId.slice(0, 8)}`,
      sequenceNumber: workItemSequence,
      title: `Synthetic D-0054 confirmation target ${workItemId.slice(0, 8)}`,
      normalizedTitle: `synthetic d 0054 confirmation target ${workItemId.slice(0, 8)}`,
      description: 'Synthetic pre-existing WorkItem used only as a confirmation target.',
      type: 'ACTION',
      state: 'DRAFT',
      projectId,
      requesterPersonId: actor.personId,
      requestedDate: new Date(),
    },
  });

  await prisma.organization.create({
    data: {
      id: foreignOrganizationId,
      legalName: 'Synthetic D-0054 foreign organization',
      displayName: 'Synthetic D-0054 foreign',
      timezone: 'UTC',
      dataRetentionPolicy: {},
      securityConfiguration: {},
    },
  });
  await prisma.program.create({
    data: {
      id: foreignProgramId,
      organizationId: foreignOrganizationId,
      name: 'Synthetic D-0054 foreign program',
      description: 'Cross-tenant direct-invariant fixture.',
    },
  });
  await prisma.project.create({
    data: {
      id: foreignProjectId,
      organizationId: foreignOrganizationId,
      programId: foreignProgramId,
      name: 'Synthetic D-0054 foreign project',
      description: 'Cross-tenant direct-invariant fixture.',
    },
  });

  initialized = true;
});

afterAll(async () => {
  try {
    if (!initialized) {
      return;
    }

    await prisma.$transaction(async (transaction) => {
      // These tables are intentionally hostile to rewriting. Suppress only
      // the named immutability/state guards inside this one cleanup transaction;
      // a cleanup failure rolls all ALTER TABLE statements back with its data.
      const protectedTriggers = [
        ['activity_events', 'activity_events_no_update_delete'],
        ['ai_execution_records', 'ai_execution_records_no_update_delete'],
        ['work_item_version_snapshots', 'work_item_version_snapshots_no_update_delete'],
        ['action_record_confirmation_links', 'action_record_confirmation_links_immutable'],
        ['action_records', 'action_records_state_transition'],
        ['work_packages', 'work_packages_state_transition'],
        ['requirement_judgments', 'requirement_judgments_revision_guard'],
        ['advisor_turns', 'advisor_turns_immutable'],
        ['assistant_run_failures', 'assistant_run_failures_immutable'],
        ['assistant_runs', 'assistant_runs_immutable'],
        ['session_claims', 'session_claims_revision_guard'],
        ['adjudication_sessions', 'adjudication_sessions_freeze_transition'],
        ['adjudication_session_requirements', 'adjudication_session_requirements_immutable'],
        ['adjudication_claim_dependencies', 'adjudication_claim_dependencies_immutable'],
        ['adjudication_staleness_flags', 'adjudication_staleness_flags_immutable'],
        ['adjudication_staleness_resolutions', 'adjudication_staleness_resolutions_immutable'],
        ['adjudication_freeze_artifacts', 'adjudication_freeze_artifacts_immutable'],
        ['adjudication_freezes', 'adjudication_freezes_immutable'],
        ['engagement_pack_revisions', 'engagement_pack_revisions_immutable'],
        ['engagement_packs', 'engagement_packs_immutable'],
        ['tailoring_assessments', 'tailoring_assessments_no_delete'],
        ['source_requirements', 'source_requirements_no_delete'],
        ['tailoring_codes', 'tailoring_codes_immutable'],
        ['tailoring_schemes', 'tailoring_schemes_immutable'],
      ] as const;
      for (const [table, trigger] of protectedTriggers) {
        await transaction.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
      }

      const sessions = await transaction.adjudicationSession.findMany({
        where: { organizationId, projectId },
        select: { id: true },
      });
      const sessionIds = sessions.map((session) => session.id);
      const runs = await transaction.assistantRun.findMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
        select: { id: true },
      });
      const runIds = runs.map((run) => run.id);
      const [
        claims,
        turns,
        judgments,
        packages,
        actions,
        links,
        dependencies,
        flags,
        resolutions,
        freezes,
        freezeArtifacts,
      ] = await Promise.all([
        transaction.sessionClaim.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.advisorTurn.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.requirementJudgment.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.workPackage.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.actionRecord.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.actionRecordConfirmationLink.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.adjudicationClaimDependency.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.adjudicationStalenessFlag.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.adjudicationStalenessResolution.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.adjudicationFreeze.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
        transaction.adjudicationFreezeArtifact.findMany({
          where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
          select: { id: true },
        }),
      ]);
      const memberships = await transaction.adjudicationSessionRequirement.findMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
        select: { id: true },
      });
      const auditObjectIds = [
        actorSessionId,
        alternateActorSessionId,
        ...sessionIds,
        ...claims.map((row) => row.id),
        ...turns.map((row) => row.id),
        ...judgments.map((row) => row.id),
        ...packages.map((row) => row.id),
        ...actions.map((row) => row.id),
        ...links.map((row) => row.id),
        ...dependencies.map((row) => row.id),
        ...flags.map((row) => row.id),
        ...resolutions.map((row) => row.id),
        ...freezes.map((row) => row.id),
        ...freezeArtifacts.map((row) => row.id),
        ...memberships.map((row) => row.id),
        engagementPackId,
        engagementPackRevisionId,
      ];

      await transaction.activityEvent.deleteMany({
        where: {
          organizationId,
          OR: [
            ...(runIds.length === 0 ? [] : [{ assistantRunId: { in: runIds } }]),
            ...(auditObjectIds.length === 0 ? [] : [{ objectId: { in: auditObjectIds } }]),
          ],
        },
      });
      await transaction.aiExecutionRecord.deleteMany({
        where: { organizationId, assistantRunId: { in: runIds } },
      });
      await transaction.actionRecordConfirmationLink.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationStalenessResolution.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationStalenessFlag.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationClaimDependency.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationFreezeArtifact.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationFreeze.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.requirementJudgment.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.actionRecord.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.workPackage.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.advisorTurn.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.assistantRunFailure.deleteMany({
        where: { organizationId, assistantRunId: { in: runIds } },
      });
      await transaction.assistantRun.deleteMany({
        where: { organizationId, id: { in: runIds } },
      });
      await transaction.sessionClaim.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.adjudicationSessionRequirement.deleteMany({
        where: { organizationId, projectId, adjudicationSessionId: { in: sessionIds } },
      });
      await transaction.tailoringAssessment.deleteMany({ where: { organizationId, projectId } });
      await transaction.adjudicationSession.deleteMany({
        where: { organizationId, id: { in: sessionIds } },
      });
      await transaction.engagementPackRevision.deleteMany({
        where: { organizationId, id: engagementPackRevisionId },
      });
      await transaction.engagementPack.deleteMany({
        where: { organizationId, id: engagementPackId },
      });
      await transaction.workItemVersionSnapshot.deleteMany({
        where: { organizationId, workItemId },
      });
      await transaction.workItem.deleteMany({ where: { organizationId, id: workItemId } });
      await transaction.sourceRequirement.deleteMany({
        where: { organizationId, requirementSetId },
      });
      await transaction.tailoringCode.deleteMany({
        where: { organizationId, id: tailoringCodeId },
      });
      await transaction.tailoringScheme.deleteMany({
        where: { organizationId, id: tailoringSchemeId },
      });
      await transaction.authSession.deleteMany({
        where: { organizationId, id: { in: [actorSessionId, alternateActorSessionId] } },
      });

      for (const [table, trigger] of [...protectedTriggers].reverse()) {
        await transaction.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
      }
    });

    await prisma.requirementSet.delete({ where: { id: requirementSetId } });
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
      );
      await transaction.documentRevision.delete({ where: { id: documentRevisionId } });
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
      );
    });
    await prisma.document.delete({ where: { id: documentId } });
    await prisma.project.delete({ where: { id: projectId } });
    await prisma.project.delete({ where: { id: foreignProjectId } });
    await prisma.program.delete({ where: { id: foreignProgramId } });
    await prisma.organization.delete({ where: { id: foreignOrganizationId } });
  } finally {
    await prisma.$disconnect();
  }
});

describe('D-0054: direct database invariants reject bypasses', () => {
  it('creates a tenant-scoped membership and opens a human review flag when a depended-on claim changes', async () => {
    const members = await new PrismaAdjudicationStore(prisma, audit).listMembership(
      organizationId,
      projectId,
      primary.sessionId,
    );
    expect(members.map((member) => member.sourceRequirementId)).toEqual([
      primary.sourceRequirementId,
    ]);
    expect(members[0]?.ordinal).toBe(1);

    const currentJudgment = await prisma.requirementJudgment.findFirstOrThrow({
      where: {
        organizationId,
        projectId,
        adjudicationSessionId: primary.sessionId,
        sourceRequirementId: primary.sourceRequirementId,
        dimension: 'CONTRACT_DISPOSITION',
        supersededAt: null,
      },
    });
    await prisma.adjudicationClaimDependency.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        adjudicationSessionId: primary.sessionId,
        sourceRequirementId: primary.sourceRequirementId,
        sessionClaimId: approvedScopeClaimId,
        dependencyKind: 'REQUIREMENT_JUDGMENT',
        requirementJudgmentId: currentJudgment.id,
        actionRecordId: null,
        createdByPersonId: actor.personId,
        createdSessionId: actorSessionId,
      },
    });

    const successor = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: primary.sourceRequirementId,
      kind: 'SCOPE_BASIS',
      statement: 'Synthetic successor scope basis that requires human re-review.',
      structuredValue: { fixture: 'd0055-staleness' },
      sourceLabel: 'Synthetic successor scope source',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
      supersedesSessionClaimId: approvedScopeClaimId,
    });
    expect(successor.supersedesSessionClaimId).toBe(approvedScopeClaimId);

    const flags = await service.listStaleness(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      unresolvedOnly: true,
    });
    expect(flags).toHaveLength(1);
    expect(flags[0]?.requirementJudgmentId).toBe(currentJudgment.id);
    expect(flags[0]?.supersededClaimId).toBe(approvedScopeClaimId);
    expect(flags[0]?.successorClaimId).toBe(successor.id);

    const resolution = await service.resolveStaleness(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      stalenessFlagId: flags[0]!.id,
      resolutionKind: 'REVIEWED',
      rationale: 'Human reviewed the successor scope basis and retained the disposition.',
    });
    expect(resolution.resolutionKind).toBe('REVIEWED');
    await expect(
      service.listStaleness(principal, {
        projectId,
        adjudicationSessionId: primary.sessionId,
        unresolvedOnly: true,
      }),
    ).resolves.toEqual([]);
  });

  it('keeps direct reads and writes tenant-scoped', async () => {
    const foreignDetail = await new PrismaAdjudicationStore(prisma, audit).findDetail(
      foreignOrganizationId,
      projectId,
      primary.sessionId,
    );
    expect(foreignDetail).toBeNull();

    await expect(
      prisma.sessionClaim.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: foreignProjectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          logicalId: uuidv7(),
          kind: 'SCOPE_BASIS',
          statement: 'A raw cross-tenant writer must not attach a foreign project.',
          structuredValue: {},
          sourceLabel: null,
          sourceDocumentRevisionId: null,
          evidenceDocumentRevisionId: null,
          confidence: 'CONFIRMED',
          approvalState: 'APPROVED',
          ownerPersonId: null,
          effectiveAt: null,
          approvedByPersonId: actor.personId,
          approvedAt: new Date(),
          createdByPersonId: actor.personId,
          createdSessionId: actorSessionId,
          supersedesClaimId: null,
        },
      }),
    ).rejects.toThrow(/tenant|project|session|foreign key/i);
  });

  it('persists the exact canonical output hash from the service', async () => {
    const [question, proposal] = await Promise.all([
      prisma.advisorTurn.findUniqueOrThrow({ where: { id: primary.questionTurnId } }),
      prisma.advisorTurn.findUniqueOrThrow({ where: { id: primary.proposalTurnId } }),
    ]);

    for (const turn of [question, proposal]) {
      expect(turn.outputSnapshot).not.toBeNull();
      expect(turn.outputSha256).toBe(jsonHash(turn.outputSnapshot));
    }
  });

  it('turns a stale concurrent human judgment submission into one 409 with no duplicate authority', async () => {
    const before = await service.detail(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
    });
    const expectedCurrentJudgmentIds = {
      contractDisposition: required(
        before.currentJudgments.contractDisposition,
        'current primary contract judgment for concurrency coverage',
      ).id,
      executionReadiness: required(
        before.currentJudgments.executionReadiness,
        'current primary readiness judgment for concurrency coverage',
      ).id,
      responsibilityAuthority: required(
        before.currentJudgments.responsibilityAuthority,
        'current primary responsibility judgment for concurrency coverage',
      ).id,
    };
    const command = {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: primary.sourceRequirementId,
      advisorProposalTurnId: primary.proposalTurnId,
      expectedCurrentJudgmentIds,
      contractDisposition: {
        applicability: 'UNDETERMINED',
        tailoringSchemeId,
        tailoringCodeId: null,
        rationale: null,
        scopeBasisSessionClaimId: null,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'NOT_STARTED',
        verificationFact: 'NOT_STARTED',
        evidenceFact: 'NOT_COLLECTED',
        lifecycleTrigger: null,
        openActionRecordIds: [primary.actionRecordId],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Synthetic accountable human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Synthetic human adjudication authority after concurrent review',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'TBD',
        basisSessionClaimIds: [],
      },
    };
    const [judgmentsBefore, judgmentAuditsBefore] = await Promise.all([
      prisma.requirementJudgment.count({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
        },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'adjudication.judgment.accepted',
          objectType: 'RequirementJudgment',
        },
      }),
    ]);

    const outcomes = await Promise.allSettled([
      service.acceptJudgments(principal, command),
      service.acceptJudgments(principal, command),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
      status: 'rejected',
      reason: { code: 'VERSION_CONFLICT' },
    });

    const [currentRows, judgmentsAfter, judgmentAuditsAfter] = await Promise.all([
      prisma.requirementJudgment.findMany({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          supersededAt: null,
        },
      }),
      prisma.requirementJudgment.count({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
        },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'adjudication.judgment.accepted',
          objectType: 'RequirementJudgment',
        },
      }),
    ]);
    expect(currentRows).toHaveLength(3);
    expect(judgmentsAfter).toBe(judgmentsBefore + 3);
    expect(judgmentAuditsAfter).toBe(judgmentAuditsBefore + 3);
  });

  it('enforces one current judgment per session, requirement, and dimension in the database', async () => {
    const current = await prisma.requirementJudgment.findFirstOrThrow({
      where: {
        organizationId,
        adjudicationSessionId: primary.sessionId,
        sourceRequirementId: primary.sourceRequirementId,
        dimension: 'CONTRACT_DISPOSITION',
        supersededAt: null,
      },
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO "requirement_judgments" (
          "requirement_judgment_id", "organization_id", "adjudication_session_id",
          "project_id", "source_requirement_id", "dimension", "advisor_proposal_turn_id",
          "value", "applicability", "tailoring_scheme_id", "tailoring_code_id",
          "rationale", "scope_basis_claim_id", "not_yet_due_trigger", "action_record_id",
          "accountable_actor", "responsibility_rationale", "accepted_by_person_id",
          "accepted_session_id", "accepted_at", "supersedes_judgment_id", "superseded_at",
          "created_at"
        )
        SELECT
          ${uuidv7()}::uuid, "organization_id", "adjudication_session_id",
          "project_id", "source_requirement_id", "dimension", "advisor_proposal_turn_id",
          "value", "applicability", "tailoring_scheme_id", "tailoring_code_id",
          "rationale", "scope_basis_claim_id", "not_yet_due_trigger", "action_record_id",
          "accountable_actor", "responsibility_rationale", "accepted_by_person_id",
          "accepted_session_id", "accepted_at", "supersedes_judgment_id", "superseded_at",
          "created_at"
        FROM "requirement_judgments"
        WHERE "requirement_judgment_id" = ${current.id}::uuid
      `,
    ).rejects.toThrow(/unique|duplicate|current judgment/i);
  });

  it('admits one focused question at a time before calling the advisor and returns that exact run', async () => {
    let releaseProvider: () => void = () => undefined;
    const providerReleased = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    let signalProviderStarted: () => void = () => undefined;
    const providerStarted = new Promise<void>((resolve) => {
      signalProviderStarted = resolve;
    });
    let questionCalls = 0;
    const deterministicProvider = new FakeAdjudicationAdvisorProvider();
    const delayedProvider: TailoringAssistantProvider = {
      ...fakeProviderDescriptor,
      async askFocusedQuestion(input) {
        questionCalls += 1;
        signalProviderStarted();
        await providerReleased;
        return deterministicProvider.askFocusedQuestion(input);
      },
      async propose(input) {
        return deterministicProvider.propose(input);
      },
    };
    const delayedService = new AdjudicationService(
      new PrismaAdjudicationStore(prisma, audit),
      providerGateway(delayedProvider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    const questionRequest = {
      projectId,
      adjudicationSessionId: legacyFirst.sessionId,
      sourceRequirementId: legacyFirst.sourceRequirementId,
      humanQuestion: 'What extra context should the human adjudicator settle next?',
      additionalContext: null,
      retryOfAssistantRunId: null,
    };

    const first = delayedService.askFocusedQuestion(principal, questionRequest);
    await providerStarted;
    const pending = await prisma.assistantRun.findFirstOrThrow({
      where: {
        organizationId,
        projectId,
        adjudicationSessionId: legacyFirst.sessionId,
        sourceRequirementId: legacyFirst.sourceRequirementId,
        kind: 'ADJUDICATION_ADVISOR',
      },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });

    await expect(
      delayedService.askFocusedQuestion(principal, questionRequest),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(questionCalls).toBe(1);

    releaseProvider();
    const firstResult = await first;
    expect(firstResult).toMatchObject({ id: pending.id, status: 'QUESTIONED' });

    const afterQuestion = await delayedService.detail(principal, {
      projectId,
      adjudicationSessionId: legacyFirst.sessionId,
    });
    const exactQuestion = required(
      afterQuestion.advisorTurns.find(
        (turn) => turn.kind === 'ASSISTANT_QUESTION' && turn.assistantRunId === firstResult.id,
      ),
      'the exact focused question produced by the admitted run',
    );
    await delayedService.answerAndPropose(principal, {
      projectId,
      adjudicationSessionId: legacyFirst.sessionId,
      advisorQuestionTurnId: exactQuestion.id,
      answer: 'The initial proposal is complete; this test only closes the admitted advisor cycle.',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
  });

  it('serializes proposal retries before model calls and makes the reservation a raw-write invariant', async () => {
    const retrySession = await service.createSession(principal, {
      projectId,
      engagementPackRevisionId,
      requirementSetId,
      sourceRequirementId: requirementIds.retryRace,
    });
    const deterministicProvider = new FakeAdjudicationAdvisorProvider();
    const failingProvider: TailoringAssistantProvider = {
      ...fakeProviderDescriptor,
      askFocusedQuestion: (input) => deterministicProvider.askFocusedQuestion(input),
      async propose() {
        throw new TailoringAssistantProviderError(
          'MODEL_TIMEOUT',
          'Synthetic timeout used to create a visible retryable advisor run.',
        );
      },
    };
    const failingService = new AdjudicationService(
      new PrismaAdjudicationStore(prisma, audit),
      providerGateway(failingProvider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    await failingService.askFocusedQuestion(principal, {
      projectId,
      adjudicationSessionId: retrySession.id,
      sourceRequirementId: requirementIds.retryRace,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    const afterQuestion = await failingService.detail(principal, {
      projectId,
      adjudicationSessionId: retrySession.id,
    });
    const question = required(
      afterQuestion.advisorTurns.find((turn) => turn.kind === 'ASSISTANT_QUESTION'),
      'retry-race focused question',
    );
    if (question.kind !== 'ASSISTANT_QUESTION') {
      throw new Error('The retry-race session did not retain its focused question.');
    }
    const failedRun = await failingService.answerAndPropose(principal, {
      projectId,
      adjudicationSessionId: retrySession.id,
      advisorQuestionTurnId: question.id,
      answer: 'The first proposal transport is intentionally unavailable for retry coverage.',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    expect(failedRun).toMatchObject({
      operation: 'PROPOSE_AFTER_ANSWER',
      status: 'FAILED',
      failure: { code: 'MODEL_TIMEOUT' },
    });

    const failedSourceRun = await prisma.assistantRun.findUniqueOrThrow({
      where: { id: failedRun.id },
    });
    const directPendingRunId = uuidv7();
    const directRetryRunData = {
      organizationId: failedSourceRun.organizationId,
      kind: failedSourceRun.kind,
      programId: failedSourceRun.programId,
      projectId: failedSourceRun.projectId,
      requirementSetId: failedSourceRun.requirementSetId,
      sourceRequirementId: failedSourceRun.sourceRequirementId,
      tailoringSchemeId: failedSourceRun.tailoringSchemeId,
      adjudicationSessionId: failedSourceRun.adjudicationSessionId,
      inputAssessmentId: failedSourceRun.inputAssessmentId,
      retryOfAssistantRunId: failedSourceRun.id,
      actorPersonId: failedSourceRun.actorPersonId,
      actorSessionId: failedSourceRun.actorSessionId,
      model: failedSourceRun.model,
      reasoningLevel: failedSourceRun.reasoningLevel,
      promptTemplateVersion: failedSourceRun.promptTemplateVersion,
      inputSnapshot: asJson(failedSourceRun.inputSnapshot),
      inputSha256: failedSourceRun.inputSha256,
      requestedAt: new Date(),
    };
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.assistantRun.create({
          data: { id: directPendingRunId, ...directRetryRunData },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: directPendingRunId,
          action: 'adjudication.advisor.requested',
          objectType: 'AssistantRun',
          objectId: directPendingRunId,
          summary:
            'Created a direct pending advisor retry to exercise the database admission gate.',
          details: { fixture: 'd0054-pending-proposal-retry' },
        });
        await transaction.assistantRun.create({
          data: { id: uuidv7(), ...directRetryRunData },
        });
      }),
    ).rejects.toThrow(/pending advisor run/i);
    await expect(
      prisma.assistantRun.findUniqueOrThrow({ where: { id: directPendingRunId } }),
    ).rejects.toThrow();

    let releaseProvider: () => void = () => undefined;
    const providerReleased = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    let signalProviderStarted: () => void = () => undefined;
    const providerStarted = new Promise<void>((resolve) => {
      signalProviderStarted = resolve;
    });
    let proposalCalls = 0;
    const delayedProvider: TailoringAssistantProvider = {
      ...fakeProviderDescriptor,
      askFocusedQuestion: (input) => deterministicProvider.askFocusedQuestion(input),
      async propose(input) {
        proposalCalls += 1;
        signalProviderStarted();
        await providerReleased;
        return deterministicProvider.propose(input);
      },
    };
    const delayedService = new AdjudicationService(
      new PrismaAdjudicationStore(prisma, audit),
      providerGateway(delayedProvider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    const retryRequest = {
      projectId,
      adjudicationSessionId: retrySession.id,
      retryOfAssistantRunId: failedRun.id,
    };
    const first = delayedService.retryProposal(principal, retryRequest);
    await providerStarted;
    const pending = await prisma.assistantRun.findFirstOrThrow({
      where: {
        organizationId,
        projectId,
        adjudicationSessionId: retrySession.id,
        sourceRequirementId: requirementIds.retryRace,
        retryOfAssistantRunId: failedRun.id,
      },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });

    await expect(delayedService.retryProposal(principal, retryRequest)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(proposalCalls).toBe(1);

    releaseProvider();
    const firstResult = await first;
    expect(firstResult).toMatchObject({ id: pending.id, status: 'PROPOSED' });
    const retryProposalTurns = await prisma.advisorTurn.findMany({
      where: {
        organizationId,
        adjudicationSessionId: retrySession.id,
        kind: 'ASSISTANT_PROPOSAL',
      },
    });
    expect(retryProposalTurns).toHaveLength(1);

    await expect(delayedService.retryProposal(principal, retryRequest)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(proposalCalls).toBe(1);
    await expect(
      prisma.assistantRun.create({
        data: { id: uuidv7(), ...directRetryRunData },
      }),
    ).rejects.toThrow(/already has its advisor proposal/i);

    const leaseDetail = await delayedService.detail(principal, {
      projectId,
      adjudicationSessionId: retrySession.id,
    });
    const staleInput = AdjudicationAdvisorQuestionInputSchema.parse({
      organizationId: leaseDetail.session.organizationId,
      programId: leaseDetail.session.programId,
      projectId: leaseDetail.session.projectId,
      adjudicationSessionId: leaseDetail.session.id,
      requirementSetId: leaseDetail.session.requirementSetId,
      sourceRequirementId: leaseDetail.session.sourceRequirementId,
      engagementPackRevision: leaseDetail.engagementPackRevision,
      requirement: leaseDetail.requirement,
      currentAssessment: leaseDetail.currentAssessment,
      tailoringScheme: leaseDetail.tailoringScheme,
      relevantClaims: leaseDetail.claims.filter((claim) => claim.supersededAt === null),
      linkedEvidenceSummaries: leaseDetail.linkedEvidenceSummaries,
      operation: 'ASK_FOCUSED_QUESTION',
      humanQuestion: null,
      additionalContext: null,
    });
    const staleRunId = uuidv7();
    const staleRequestedAt = new Date(Date.now() - 16 * 60 * 1000);
    await prisma.$transaction(async (transaction) => {
      await transaction.assistantRun.create({
        data: {
          id: staleRunId,
          organizationId,
          kind: 'ADJUDICATION_ADVISOR',
          programId: leaseDetail.session.programId,
          projectId,
          requirementSetId: leaseDetail.session.requirementSetId,
          sourceRequirementId: leaseDetail.session.sourceRequirementId,
          tailoringSchemeId: leaseDetail.tailoringScheme.id,
          adjudicationSessionId: retrySession.id,
          inputAssessmentId: null,
          retryOfAssistantRunId: null,
          actorPersonId: actor.personId,
          actorSessionId,
          model: failedSourceRun.model,
          reasoningLevel: failedSourceRun.reasoningLevel,
          promptTemplateVersion: failedSourceRun.promptTemplateVersion,
          inputSnapshot: asJson(staleInput),
          inputSha256: jsonHash(staleInput),
          requestedAt: staleRequestedAt,
        },
      });
      await audit.record(transaction, {
        organizationId,
        actorPersonId: actor.personId,
        actorSessionId,
        assistantRunId: staleRunId,
        action: 'adjudication.advisor.requested',
        objectType: 'AssistantRun',
        objectId: staleRunId,
        summary: 'Created an expired synthetic advisor reservation for lease recovery coverage.',
        details: {
          fixture: 'd0054-abandoned-advisor-lease',
          requestedAt: staleRequestedAt.toISOString(),
        },
      });
    });

    const recovered = await delayedService.askFocusedQuestion(principal, {
      projectId,
      adjudicationSessionId: retrySession.id,
      sourceRequirementId: requirementIds.retryRace,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    expect(recovered.status).toBe('QUESTIONED');
    await expect(
      prisma.assistantRunFailure.findFirstOrThrow({
        where: { organizationId, assistantRunId: staleRunId },
      }),
    ).resolves.toMatchObject({ code: 'ABANDONED' });
  });

  it('rejects a raw advisor run whose input hash does not match its immutable input snapshot', async () => {
    const detail = await service.detail(principal, {
      projectId,
      adjudicationSessionId: legacyFirst.sessionId,
    });
    const sourceRun = await prisma.assistantRun.findUniqueOrThrow({
      where: { id: legacyFirst.proposalRunId },
    });
    // Build a currently valid question input. The source/session validator
    // deliberately runs before the digest guard, so this isolates the forged
    // hash from every other admission and context rule.
    const input = AdjudicationAdvisorQuestionInputSchema.parse({
      organizationId: detail.session.organizationId,
      programId: detail.session.programId,
      projectId: detail.session.projectId,
      adjudicationSessionId: detail.session.id,
      requirementSetId: detail.session.requirementSetId,
      sourceRequirementId: detail.session.sourceRequirementId,
      engagementPackRevision: detail.engagementPackRevision,
      requirement: detail.requirement,
      currentAssessment: detail.currentAssessment,
      tailoringScheme: detail.tailoringScheme,
      relevantClaims: detail.claims.filter((claim) => claim.supersededAt === null),
      linkedEvidenceSummaries: detail.linkedEvidenceSummaries,
      operation: 'ASK_FOCUSED_QUESTION',
      humanQuestion: null,
      additionalContext: null,
    });

    await expect(
      prisma.assistantRun.create({
        data: {
          id: uuidv7(),
          organizationId: sourceRun.organizationId,
          kind: sourceRun.kind,
          programId: sourceRun.programId,
          projectId: sourceRun.projectId,
          requirementSetId: sourceRun.requirementSetId,
          sourceRequirementId: sourceRun.sourceRequirementId,
          tailoringSchemeId: sourceRun.tailoringSchemeId,
          adjudicationSessionId: sourceRun.adjudicationSessionId,
          inputAssessmentId: sourceRun.inputAssessmentId,
          retryOfAssistantRunId: null,
          actorPersonId: sourceRun.actorPersonId,
          actorSessionId: sourceRun.actorSessionId,
          model: sourceRun.model,
          reasoningLevel: sourceRun.reasoningLevel,
          promptTemplateVersion: sourceRun.promptTemplateVersion,
          inputSnapshot: asJson(input),
          inputSha256: '0'.repeat(64),
          requestedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/inputSha256.*canonical input snapshot/i);
  });

  it('rejects a raw assistant proposal that omits its required package/action pair', async () => {
    const deterministicProvider = new FakeAdjudicationAdvisorProvider();
    const failingService = new AdjudicationService(
      new PrismaAdjudicationStore(prisma, audit),
      providerGateway({
        ...fakeProviderDescriptor,
        askFocusedQuestion: (input) => deterministicProvider.askFocusedQuestion(input),
        async propose() {
          throw new TailoringAssistantProviderError(
            'MODEL_TIMEOUT',
            'Synthetic timeout used to retain an answer without a proposal.',
          );
        },
      } satisfies TailoringAssistantProvider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    const artifactSession = await service.createSession(principal, {
      projectId,
      engagementPackRevisionId,
      requirementSetId,
      sourceRequirementId: requirementIds.artifactPair,
    });
    await failingService.askFocusedQuestion(principal, {
      projectId,
      adjudicationSessionId: artifactSession.id,
      sourceRequirementId: requirementIds.artifactPair,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    const afterQuestion = await failingService.detail(principal, {
      projectId,
      adjudicationSessionId: artifactSession.id,
    });
    const question = required(
      afterQuestion.advisorTurns.find((turn) => turn.kind === 'ASSISTANT_QUESTION'),
      'artifact-pair focused question',
    );
    if (question.kind !== 'ASSISTANT_QUESTION') {
      throw new Error('The artifact-pair session did not retain its focused question.');
    }
    const failedRun = await failingService.answerAndPropose(principal, {
      projectId,
      adjudicationSessionId: artifactSession.id,
      advisorQuestionTurnId: question.id,
      answer:
        'The proposal transport is intentionally unavailable before this raw invariant write.',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    expect(failedRun.status).toBe('FAILED');
    const sourceRun = await prisma.assistantRun.findUniqueOrThrow({ where: { id: failedRun.id } });
    const input = AdjudicationAdvisorProposalInputSchema.parse(sourceRun.inputSnapshot);
    const proposalOutput = AdjudicationAdvisorProposalOutputSchema.parse(
      (await deterministicProvider.propose(input)).output,
    );
    const proposedAction = required(
      proposalOutput.proposedActions[0],
      'artifact-pair deterministic proposed action',
    );
    const runId = uuidv7();
    const proposalTurnId = uuidv7();
    let proposalInsertReached = false;

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.assistantRun.create({
          data: {
            id: runId,
            organizationId,
            kind: 'ADJUDICATION_ADVISOR',
            programId: sourceRun.programId,
            projectId: sourceRun.projectId,
            requirementSetId: sourceRun.requirementSetId,
            sourceRequirementId: sourceRun.sourceRequirementId,
            tailoringSchemeId: sourceRun.tailoringSchemeId,
            adjudicationSessionId: sourceRun.adjudicationSessionId,
            inputAssessmentId: sourceRun.inputAssessmentId,
            retryOfAssistantRunId: sourceRun.id,
            actorPersonId: sourceRun.actorPersonId,
            actorSessionId: sourceRun.actorSessionId,
            model: sourceRun.model,
            reasoningLevel: sourceRun.reasoningLevel,
            promptTemplateVersion: sourceRun.promptTemplateVersion,
            inputSnapshot: asJson(input),
            inputSha256: jsonHash(input),
            requestedAt: new Date(),
          },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: runId,
          action: 'adjudication.advisor.requested',
          objectType: 'AssistantRun',
          objectId: runId,
          summary: 'Created a direct-invariant advisor proposal run.',
          details: { fixture: 'd0054-proposal-artifact-pair' },
        });
        await transaction.advisorTurn.create({
          data: {
            id: proposalTurnId,
            organizationId,
            projectId,
            adjudicationSessionId: artifactSession.id,
            sourceRequirementId: requirementIds.artifactPair,
            kind: 'ASSISTANT_PROPOSAL',
            replyToAdvisorTurnId: input.advisorAnswerTurnId,
            assistantRunId: runId,
            actorPersonId: actor.personId,
            actorSessionId,
            renderedMessage: proposalOutput.renderedMessage,
            messageSha256: sha256(proposalOutput.renderedMessage),
            outputSnapshot: asJson(proposalOutput),
            outputSha256: jsonHash(proposalOutput),
            proposedApplicability: proposalOutput.proposedContractDisposition.applicability,
            proposedTailoringSchemeId: proposalOutput.proposedContractDisposition.tailoringSchemeId,
            proposedTailoringCodeId: proposalOutput.proposedContractDisposition.tailoringCodeId,
            proposedRationale: proposalOutput.proposedContractDisposition.rationale,
            identifiedEvidenceNeeds: asJson(proposalOutput.identifiedEvidenceNeeds),
            possibleGap: proposalOutput.possibleGap,
            proposedClosureAction: proposalOutput.proposedClosureAction,
            citedSupportingSourceText: asJson(proposalOutput.citedSupportingSourceText),
            assumptions: asJson(proposalOutput.assumptions),
            uncertainty: proposalOutput.uncertainty,
            confidence: proposalOutput.confidence,
            proposedWorkPackageTitle: proposalOutput.proposedWorkPackage.title,
            proposedWorkPackageObjective: proposalOutput.proposedWorkPackage.objective,
            proposedActionTitle: proposedAction.title,
            proposedActionDescription: proposedAction.description,
          },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: runId,
          action: 'adjudication.advisor.proposed',
          objectType: 'AdvisorTurn',
          objectId: proposalTurnId,
          summary: 'Created a direct-invariant advisor proposal without artifacts.',
          details: { fixture: 'd0054-proposal-artifact-pair' },
        });
        proposalInsertReached = true;
        // Deliberately omit the WorkPackage and ActionRecord. The deferred
        // database guard must reject the otherwise well-shaped proposal at
        // commit, then roll this transaction back atomically.
      }),
    ).rejects.toThrow(/requires exactly one.*(WorkPackage|ActionRecord)/i);

    expect(proposalInsertReached).toBe(true);
    await expect(
      prisma.advisorTurn.findUniqueOrThrow({ where: { id: proposalTurnId } }),
    ).rejects.toThrow();
  });

  it('rejects a raw proposed action without its WorkPackage link before a unique index can mask it', async () => {
    const action = await prisma.actionRecord.findUniqueOrThrow({
      where: { id: primary.actionRecordId },
    });

    await expect(
      prisma.actionRecord.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          workPackageId: null,
          advisorProposalTurnId: primary.proposalTurnId,
          title: action.title,
          description: action.description,
          details: asJson(action.details),
          state: 'PROPOSED',
          createdByPersonId: actor.personId,
          acceptedByPersonId: null,
          acceptedAt: null,
          confirmedByPersonId: null,
          confirmedAt: null,
          workItemId: null,
          supersededAt: null,
        },
      }),
    ).rejects.toThrow(/new action record must be the exact non-authoritative advisor proposal/i);
  });

  it('rejects a direct advisor turn whose output hash does not match its snapshot', async () => {
    const question = await prisma.advisorTurn.findUniqueOrThrow({
      where: { id: primary.questionTurnId },
    });
    if (
      question.assistantRunId === null ||
      question.outputSnapshot === null ||
      question.outputSha256 === null ||
      question.citedSupportingSourceText === null ||
      question.assumptions === null
    ) {
      throw new Error('The Phase 1 question fixture must carry an immutable assistant output.');
    }

    await expect(
      prisma.advisorTurn.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          kind: 'ASSISTANT_QUESTION',
          replyToAdvisorTurnId: null,
          assistantRunId: question.assistantRunId,
          actorPersonId: actor.personId,
          actorSessionId,
          renderedMessage: question.renderedMessage,
          messageSha256: question.messageSha256,
          outputSnapshot: asJson(question.outputSnapshot),
          outputSha256: '0'.repeat(64),
        },
      }),
    ).rejects.toThrow(/outputSha256.*canonical output snapshot/i);
  });

  it('rejects a raw focused question whose snapshot omits a required key', async () => {
    const question = await prisma.advisorTurn.findUniqueOrThrow({
      where: { id: primary.questionTurnId },
    });
    if (
      question.assistantRunId === null ||
      question.outputSnapshot === null ||
      question.citedSupportingSourceText === null ||
      question.assumptions === null
    ) {
      throw new Error('The Phase 1 question fixture must carry a complete assistant output.');
    }
    const malformedSnapshot = JSON.parse(JSON.stringify(question.outputSnapshot)) as Record<
      string,
      unknown
    >;
    delete malformedSnapshot['uncertainty'];

    await expect(
      prisma.advisorTurn.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          kind: 'ASSISTANT_QUESTION',
          replyToAdvisorTurnId: null,
          assistantRunId: question.assistantRunId,
          actorPersonId: actor.personId,
          actorSessionId,
          renderedMessage: question.renderedMessage,
          messageSha256: question.messageSha256,
          outputSnapshot: asJson(malformedSnapshot),
          outputSha256: jsonHash(malformedSnapshot),
          citedSupportingSourceText: asJson(question.citedSupportingSourceText),
          assumptions: asJson(question.assumptions),
          uncertainty: question.uncertainty,
        },
      }),
    ).rejects.toThrow(/focused advisor question.*canonical.*shape/i);
  });

  it('rejects a terminal advisor turn that changes the matching run actor session', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO "advisor_turns" (
          "advisor_turn_id", "organization_id", "project_id", "adjudication_session_id",
          "source_requirement_id", "kind", "reply_to_advisor_turn_id", "assistant_run_id",
          "actor_person_id", "actor_session_id", "rendered_message", "message_sha256",
          "output_snapshot", "output_sha256", "proposed_applicability",
          "proposed_tailoring_scheme_id", "proposed_tailoring_code_id", "proposed_rationale",
          "identified_evidence_needs", "possible_gap", "proposed_closure_action",
          "cited_supporting_source_text", "assumptions", "uncertainty", "confidence",
          "proposed_work_package_title", "proposed_work_package_objective",
          "proposed_action_title", "proposed_action_description", "created_at"
        )
        SELECT
          ${uuidv7()}::uuid, source."organization_id", source."project_id",
          source."adjudication_session_id", source."source_requirement_id", source."kind",
          source."reply_to_advisor_turn_id", source."assistant_run_id", source."actor_person_id",
          ${alternateActorSessionId}::uuid, source."rendered_message", source."message_sha256",
          source."output_snapshot", source."output_sha256", source."proposed_applicability",
          source."proposed_tailoring_scheme_id", source."proposed_tailoring_code_id",
          source."proposed_rationale", source."identified_evidence_needs", source."possible_gap",
          source."proposed_closure_action", source."cited_supporting_source_text", source."assumptions",
          source."uncertainty", source."confidence", source."proposed_work_package_title",
          source."proposed_work_package_objective", source."proposed_action_title",
          source."proposed_action_description", source."created_at"
        FROM "advisor_turns" source
        WHERE source."organization_id" = ${organizationId}::uuid
          AND source."advisor_turn_id" = ${primary.questionTurnId}::uuid
      `,
    ).rejects.toThrow(/first terminal result|matching advisor run/i);
  });

  it('rejects a raw credential in an adjudication ActivityEvent durable payload', async () => {
    const event = {
      organizationId,
      actorPersonId: actor.personId,
      actorSessionId,
      action: 'adjudication.advisor.requested',
      objectType: 'AssistantRun',
      objectId: uuidv7(),
      correlationId: `d0054-secret-${randomUUID().slice(0, 8)}`,
    };

    await expect(
      prisma.activityEvent.create({
        data: {
          id: uuidv7(),
          ...event,
          summary: 'A raw audit summary must not retain sk-abcdefghijklmnop.',
          details: {},
        },
      }),
    ).rejects.toThrow(/credentials|presigned/i);

    await expect(
      prisma.activityEvent.create({
        data: {
          id: uuidv7(),
          ...event,
          summary: 'A raw audit record with a secret in JSON must fail.',
          details: { accidentalToken: 'sk-abcdefghijklmnop' },
        },
      }),
    ).rejects.toThrow(/credentials|presigned/i);

    await expect(
      prisma.activityEvent.create({
        data: {
          id: uuidv7(),
          ...event,
          correlationId: 'sk-abcdefghijklmnop',
          summary: 'A raw audit record with a secret correlation must fail.',
          details: {},
        },
      }),
    ).rejects.toThrow(/credentials|presigned/i);
  });

  it('rejects a raw credential in the full advisor-run input, including verbatim source text', async () => {
    const run = await prisma.assistantRun.findUniqueOrThrow({
      where: { id: primary.proposalRunId },
    });
    if (run.adjudicationSessionId === null) {
      throw new Error('The Phase 1 proposal run must remain linked to its adjudication session.');
    }
    const inputSnapshot = JSON.parse(JSON.stringify(run.inputSnapshot)) as {
      requirement?: { verbatimText?: string };
    };
    if (inputSnapshot.requirement === undefined) {
      throw new Error('The Phase 1 proposal run must preserve its source requirement snapshot.');
    }
    inputSnapshot.requirement.verbatimText = 'A raw source must not preserve sk-abcdefghijklmnop.';

    await expect(
      prisma.assistantRun.create({
        data: {
          id: uuidv7(),
          organizationId,
          kind: 'ADJUDICATION_ADVISOR',
          programId: run.programId,
          projectId,
          requirementSetId,
          sourceRequirementId: primary.sourceRequirementId,
          tailoringSchemeId,
          adjudicationSessionId: run.adjudicationSessionId,
          inputAssessmentId: null,
          retryOfAssistantRunId: null,
          actorPersonId: actor.personId,
          actorSessionId,
          model: run.model,
          reasoningLevel: run.reasoningLevel,
          promptTemplateVersion: run.promptTemplateVersion,
          inputSnapshot: asJson(inputSnapshot),
          inputSha256: '0'.repeat(64),
          requestedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/credentials|presigned/i);
  });

  it('rejects a raw Phase 1 row whose actor session is not owned by its actor', async () => {
    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({ createdSessionId: uuidv7() }),
      }),
    ).rejects.toThrow(/created_session|foreign key|auth_sessions/i);
  });

  it('permits only live approved claims and rejects secrets in every durable claim payload', async () => {
    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({
          approvalState: 'DRAFT',
          approvedByPersonId: null,
          approvedAt: null,
        }),
      }),
    ).rejects.toThrow(/approval|supersession|approved/i);

    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({
          statement: 'A raw statement must not preserve sk-abcdefghijklmnop.',
        }),
      }),
    ).rejects.toThrow(/credentials|presigned/i);

    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({
          structuredValue: { accidentalToken: 'sk-abcdefghijklmnop' },
        }),
      }),
    ).rejects.toThrow(/credentials|presigned/i);

    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({
          sourceLabel: 'signed source sk-abcdefghijklmnop',
        }),
      }),
    ).rejects.toThrow(/credentials|presigned/i);
  });

  it('rejects raw claims that exceed the shared text and structured-value bounds', async () => {
    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({ statement: ' '.repeat(8) }),
      }),
    ).rejects.toThrow(/bounded shared claim shape/i);

    const oversizedStructuredValue = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`field-${index}`, index]),
    );
    await expect(
      prisma.sessionClaim.create({
        data: directApprovedClaimData({
          statement: 'A valid raw claim whose structured object is deliberately oversized.',
          structuredValue: oversizedStructuredValue,
        }),
      }),
    ).rejects.toThrow(/bounded shared claim shape/i);
  });

  it('rejects a raw non-review session before it can consume a matrix cell', async () => {
    await expect(
      prisma.adjudicationSession.create({
        data: {
          ...directSessionData(requirementIds.configuredOut),
          state: 'FROZEN',
          frozenByPersonId: actor.personId,
          frozenAt: new Date(),
        },
      }),
    ).rejects.toThrow(/Phase 1 adjudication session must begin IN_REVIEW/i);
  });

  it('rejects closed or rewritten proposal lifecycle states outside Phase 1', async () => {
    await expect(
      prisma.workPackage.update({
        where: { id: primary.workPackageId },
        data: { state: 'CLOSED' },
      }),
    ).rejects.toThrow(/Phase 1 WorkPackage state|state transition/i);

    await expect(
      prisma.actionRecord.update({
        where: { id: primary.actionRecordId },
        data: { title: 'A raw writer cannot rewrite an accepted proposal.' },
      }),
    ).rejects.toThrow(/Phase 1 ActionRecord state|state transition|proposal identity/i);
  });

  it('rejects a raw contract judgment with missing facts and a null applicability scalar', async () => {
    await expect(
      prisma.requirementJudgment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: legacyFirst.sessionId,
          sourceRequirementId: legacyFirst.sourceRequirementId,
          dimension: 'CONTRACT_DISPOSITION',
          advisorProposalTurnId: legacyFirst.proposalTurnId,
          value: asJson({
            // `applicability` is intentionally absent. The table scalar is
            // also null, which the earlier no-extra-keys check allowed.
            tailoringSchemeId,
            tailoringCodeId: null,
            rationale: null,
            scopeBasisSessionClaimId: null,
            evidenceDocumentRevisionIds: [],
          }),
          applicability: null,
          tailoringSchemeId,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: null,
          actionRecordId: null,
          accountableActor: null,
          responsibilityRationale: null,
          acceptedByPersonId: actor.personId,
          acceptedSessionId: actorSessionId,
          supersedesJudgmentId: null,
        },
      }),
    ).rejects.toThrow(/Contract judgment facts are incomplete/i);
  });

  it('rejects a raw readiness lifecycle trigger whose expectedAt is not an ISO instant', async () => {
    await expect(
      prisma.requirementJudgment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: legacyFirst.sessionId,
          sourceRequirementId: legacyFirst.sourceRequirementId,
          dimension: 'EXECUTION_READINESS',
          advisorProposalTurnId: legacyFirst.proposalTurnId,
          value: asJson({
            implementationFact: 'IMPLEMENTED',
            verificationFact: 'VERIFIED',
            evidenceFact: 'ACCEPTED',
            lifecycleTrigger: {
              description: 'Wait for the human-recorded review date.',
              expectedAt: 'not-an-iso-instant',
              sourceSessionClaimId: null,
            },
            openActionRecordIds: [],
            externalDependency: null,
            basisSessionClaimIds: [],
          }),
          applicability: null,
          tailoringSchemeId: null,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: 'Wait for the human-recorded review date.',
          actionRecordId: null,
          accountableActor: null,
          responsibilityRationale: null,
          acceptedByPersonId: actor.personId,
          acceptedSessionId: actorSessionId,
          supersedesJudgmentId: null,
        },
      }),
    ).rejects.toThrow(/lifecycle trigger is malformed/i);
  });

  it('recognizes the shared millisecond ISO datetime form used by durable lifecycle facts', async () => {
    const rows = await prisma.$queryRaw<Array<{ isValid: boolean }>>`
      SELECT forgeops_adjudication_optional_iso_datetime_is_valid(
        ${JSON.stringify('2026-08-07T12:34:56.789Z')}::jsonb
      ) AS "isValid"
    `;
    expect(rows[0]?.isValid).toBe(true);
  });

  it('rejects a raw readiness tuple that selects an action-required pack mapping without an action', async () => {
    await expect(
      prisma.requirementJudgment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: legacyFirst.sessionId,
          sourceRequirementId: legacyFirst.sourceRequirementId,
          dimension: 'EXECUTION_READINESS',
          advisorProposalTurnId: legacyFirst.proposalTurnId,
          value: asJson({
            implementationFact: 'NOT_STARTED',
            verificationFact: 'NOT_STARTED',
            evidenceFact: 'NOT_COLLECTED',
            lifecycleTrigger: null,
            openActionRecordIds: [],
            externalDependency: null,
            basisSessionClaimIds: [],
          }),
          applicability: null,
          tailoringSchemeId: null,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: null,
          actionRecordId: null,
          accountableActor: null,
          responsibilityRationale: null,
          acceptedByPersonId: actor.personId,
          acceptedSessionId: actorSessionId,
          supersedesJudgmentId: null,
        },
      }),
    ).rejects.toThrow(/readiness mapping requires an open action/i);
  });

  it('rejects an overlapping readiness mapping before an immutable pack revision can be created', async () => {
    const revision = await prisma.engagementPackRevision.findUniqueOrThrow({
      where: { id: engagementPackRevisionId },
    });
    const malformedConfiguration = JSON.parse(JSON.stringify(revision.configuration)) as {
      readinessMappings: Array<Record<string, unknown>>;
    };
    const firstMapping = malformedConfiguration.readinessMappings[0];
    if (firstMapping === undefined) {
      throw new Error('The direct-invariant engagement pack must define a readiness mapping.');
    }
    malformedConfiguration.readinessMappings.push({
      ...firstMapping,
      id: 'synthetic-direct-overlapping-mapping',
    });

    await expect(
      prisma.engagementPackRevision.create({
        data: {
          id: uuidv7(),
          organizationId,
          engagementPackId,
          projectId,
          requirementSetId,
          sourceDocumentRevisionId: documentRevisionId,
          revision: 2,
          configuration: asJson(malformedConfiguration),
          contentSha256: jsonHash(malformedConfiguration),
          supersedesEngagementPackRevisionId: null,
          createdByPersonId: actor.personId,
          createdSessionId: actorSessionId,
        },
      }),
    ).rejects.toThrow(/overlapping readiness mappings/i);
  });

  it('binds an immutable pack revision to its canonical configuration bytes and controlled terms', async () => {
    const revision = await prisma.engagementPackRevision.findUniqueOrThrow({
      where: { id: engagementPackRevisionId },
    });
    const configuration = JSON.parse(JSON.stringify(revision.configuration)) as Record<
      string,
      unknown
    >;

    await expect(
      prisma.engagementPackRevision.create({
        data: {
          id: uuidv7(),
          organizationId,
          engagementPackId,
          projectId,
          requirementSetId,
          sourceDocumentRevisionId: documentRevisionId,
          revision: 2,
          configuration: asJson(configuration),
          contentSha256: '0'.repeat(64),
          supersedesEngagementPackRevisionId: null,
          createdByPersonId: actor.personId,
          createdSessionId: actorSessionId,
        },
      }),
    ).rejects.toThrow(/safe canonical configuration/i);

    const malformedConfiguration = JSON.parse(JSON.stringify(configuration)) as {
      terminology: Record<string, string>;
      responsibilityRoleNames: string[];
      outputTemplateId: string | null;
    };
    malformedConfiguration.terminology[' padded-key '] = 'Human-controlled value';
    malformedConfiguration.responsibilityRoleNames = ['Synthetic accountable human adjudicator'];
    malformedConfiguration.outputTemplateId = ' padded-template ';

    await expect(
      prisma.engagementPackRevision.create({
        data: {
          id: uuidv7(),
          organizationId,
          engagementPackId,
          projectId,
          requirementSetId,
          sourceDocumentRevisionId: documentRevisionId,
          revision: 2,
          configuration: asJson(malformedConfiguration),
          contentSha256: jsonHash(malformedConfiguration),
          supersedesEngagementPackRevisionId: null,
          createdByPersonId: actor.personId,
          createdSessionId: actorSessionId,
        },
      }),
    ).rejects.toThrow(/safe canonical configuration/i);
  });

  it('rejects a raw credential hidden in a native judgment payload', async () => {
    await expect(
      prisma.requirementJudgment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          adjudicationSessionId: legacyFirst.sessionId,
          sourceRequirementId: legacyFirst.sourceRequirementId,
          dimension: 'EXECUTION_READINESS',
          advisorProposalTurnId: legacyFirst.proposalTurnId,
          value: asJson({
            implementationFact: 'IMPLEMENTED',
            verificationFact: 'VERIFIED',
            evidenceFact: 'ACCEPTED',
            lifecycleTrigger: null,
            openActionRecordIds: [],
            externalDependency: 'sk-abcdefghijklmnop',
            basisSessionClaimIds: [],
          }),
          applicability: null,
          tailoringSchemeId: null,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: null,
          actionRecordId: null,
          accountableActor: null,
          responsibilityRationale: null,
          acceptedByPersonId: actor.personId,
          acceptedSessionId: actorSessionId,
          supersedesJudgmentId: null,
        },
      }),
    ).rejects.toThrow(/credentials|presigned/i);
  });

  it('rejects a source requirement outside the immutable pack scope through normal and direct writes', async () => {
    const command = {
      projectId,
      engagementPackRevisionId,
      requirementSetId,
      sourceRequirementId: requirementIds.configuredOut,
    };
    await expect(service.createSession(principal, command)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      prisma.adjudicationSession.create({ data: directSessionData(requirementIds.configuredOut) }),
    ).rejects.toThrow(
      /pack revision configured for its selected scheme and source requirement|pack revision/i,
    );
  });

  it('rejects a second active Phase 1 session for one matrix cell through normal and direct writes', async () => {
    const command = {
      projectId,
      engagementPackRevisionId,
      requirementSetId,
      sourceRequirementId: invalidScope.sourceRequirementId,
    };
    await expect(service.createSession(principal, command)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: expect.stringMatching(/active adjudication session/i),
    });
    await expect(
      prisma.adjudicationSession.create({
        data: directSessionData(invalidScope.sourceRequirementId),
      }),
    ).rejects.toThrow(/unique constraint|adjudication_sessions_one_active_per_matrix_cell|P2002/i);
  });

  it('rejects a second Phase 1 session after a current native contract judgment through normal and direct writes', async () => {
    const command = {
      projectId,
      engagementPackRevisionId,
      requirementSetId,
      sourceRequirementId: primary.sourceRequirementId,
    };
    await expect(service.createSession(principal, command)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    await expect(
      prisma.adjudicationSession.create({ data: directSessionData(primary.sourceRequirementId) }),
    ).rejects.toThrow(/without a current native contract judgment|native contract judgment/i);
  });

  it('rejects a direct mutable rewrite of an append-only claim', async () => {
    await expect(
      prisma.sessionClaim.update({
        where: { id: approvedScopeClaimId },
        data: { statement: 'A raw writer cannot rewrite durable adjudication facts.' },
      }),
    ).rejects.toThrow(/immutable|superseded|append-only/i);
  });

  it('supersedes a session-wide claim through the normal append-only path and rejects a raw partial retirement', async () => {
    const predecessor = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: null,
      kind: 'CONTEXT',
      statement: 'Synthetic session-wide claim revision one.',
      structuredValue: { revision: 1 },
      sourceLabel: 'Synthetic session-wide source',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
    });
    const successor = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: null,
      kind: 'CONTEXT',
      statement: 'Synthetic session-wide claim revision two.',
      structuredValue: { revision: 2 },
      sourceLabel: 'Synthetic session-wide source',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
      supersedesSessionClaimId: predecessor.id,
    });
    const [retired, persistedSuccessor, auditRow] = await Promise.all([
      prisma.sessionClaim.findUniqueOrThrow({ where: { id: predecessor.id } }),
      prisma.sessionClaim.findUniqueOrThrow({ where: { id: successor.id } }),
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          action: 'adjudication.claim.superseded',
          objectType: 'SessionClaim',
          objectId: successor.id,
        },
      }),
    ]);
    expect(retired).toMatchObject({
      sourceRequirementId: null,
      approvalState: 'SUPERSEDED',
      supersededAt: expect.any(Date),
    });
    expect(persistedSuccessor).toMatchObject({
      sourceRequirementId: null,
      logicalId: retired.logicalId,
      supersedesClaimId: predecessor.id,
      approvalState: 'APPROVED',
      supersededAt: null,
    });
    expect(auditRow).not.toBeNull();

    const rawPredecessor = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: null,
      kind: 'CONTEXT',
      statement: 'Synthetic session-wide raw-retirement predecessor.',
      structuredValue: { fixture: 'raw-partial-retirement' },
      sourceLabel: null,
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
    });
    await expect(
      prisma.sessionClaim.update({
        where: { id: rawPredecessor.id },
        data: { supersededAt: new Date() },
      }),
    ).rejects.toThrow(/current approved claim may transition to SUPERSEDED|immutable/i);
  });

  it('requires the same-transaction audit event for a direct Phase 1 write', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.sessionClaim.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            adjudicationSessionId: primary.sessionId,
            sourceRequirementId: primary.sourceRequirementId,
            logicalId: uuidv7(),
            kind: 'CONTEXT',
            statement: 'A raw claim without its event must fail at commit.',
            structuredValue: {},
            sourceLabel: null,
            sourceDocumentRevisionId: null,
            evidenceDocumentRevisionId: null,
            confidence: 'CONFIRMED',
            approvalState: 'APPROVED',
            ownerPersonId: null,
            effectiveAt: null,
            approvedByPersonId: actor.personId,
            approvedAt: new Date(),
            createdByPersonId: actor.personId,
            createdSessionId: actorSessionId,
            supersedesClaimId: null,
          },
        });
      }),
    ).rejects.toThrow(/ActivityEvent|same transaction/i);
  });

  it('rejects a second direct human answer to the same focused question', async () => {
    const rawAnswer = 'A second raw answer must not create a fork in the transcript.';
    await expect(
      prisma.$executeRaw`
        INSERT INTO "advisor_turns" (
          "advisor_turn_id", "organization_id", "project_id", "adjudication_session_id",
          "source_requirement_id", "kind", "reply_to_advisor_turn_id", "assistant_run_id",
          "actor_person_id", "actor_session_id", "rendered_message", "message_sha256",
          "output_snapshot", "output_sha256", "proposed_applicability",
          "proposed_tailoring_scheme_id", "proposed_tailoring_code_id", "proposed_rationale",
          "identified_evidence_needs", "possible_gap", "proposed_closure_action",
          "cited_supporting_source_text", "assumptions", "uncertainty", "confidence",
          "proposed_work_package_title", "proposed_work_package_objective",
          "proposed_action_title", "proposed_action_description", "created_at"
        )
        SELECT
          ${uuidv7()}::uuid, source."organization_id", source."project_id",
          source."adjudication_session_id", source."source_requirement_id", source."kind",
          source."reply_to_advisor_turn_id", source."assistant_run_id", source."actor_person_id",
          source."actor_session_id", ${rawAnswer}::text, ${sha256(rawAnswer)}::char(64),
          source."output_snapshot", source."output_sha256", source."proposed_applicability",
          source."proposed_tailoring_scheme_id", source."proposed_tailoring_code_id",
          source."proposed_rationale", source."identified_evidence_needs", source."possible_gap",
          source."proposed_closure_action", source."cited_supporting_source_text", source."assumptions",
          source."uncertainty", source."confidence", source."proposed_work_package_title",
          source."proposed_work_package_objective", source."proposed_action_title",
          source."proposed_action_description", source."created_at"
        FROM "advisor_turns" source
        WHERE source."organization_id" = ${organizationId}::uuid
          AND source."advisor_turn_id" = ${primary.answerTurnId}::uuid
      `,
    ).rejects.toThrow(/exactly one human answer|focused assistant question/i);
  });

  it('cannot accept an older proposal action while a newer proposal is selected', async () => {
    await service.askFocusedQuestion(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
      sourceRequirementId: invalidScope.sourceRequirementId,
      humanQuestion: 'What additional human context should be considered before disposition?',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    const afterQuestion = await service.detail(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
    });
    const latestQuestion = [...afterQuestion.advisorTurns]
      .reverse()
      .find((turn) => turn.kind === 'ASSISTANT_QUESTION');
    if (latestQuestion === undefined || latestQuestion.question === null) {
      throw new Error('The newer invalid-scope advisor question was not persisted.');
    }

    await service.answerAndPropose(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
      advisorQuestionTurnId: latestQuestion.id,
      answer: 'The original action remains a proposal owned by the earlier advisor run.',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    const afterProposal = await service.detail(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
    });
    const latestProposal = [...afterProposal.advisorTurns]
      .reverse()
      .find((turn) => turn.kind === 'ASSISTANT_PROPOSAL');
    if (latestProposal === undefined || latestProposal.id === invalidScope.proposalTurnId) {
      throw new Error('The invalid-scope fixture must retain a distinct later advisor proposal.');
    }

    await expect(
      service.acceptJudgments(principal, {
        projectId,
        adjudicationSessionId: invalidScope.sessionId,
        sourceRequirementId: invalidScope.sourceRequirementId,
        advisorProposalTurnId: latestProposal.id,
        expectedCurrentJudgmentIds: {
          contractDisposition: null,
          executionReadiness: null,
          responsibilityAuthority: null,
        },
        contractDisposition: {
          applicability: 'UNDETERMINED',
          tailoringSchemeId,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisSessionClaimId: null,
          evidenceDocumentRevisionIds: [],
        },
        executionReadiness: {
          implementationFact: 'NOT_STARTED',
          verificationFact: 'NOT_STARTED',
          evidenceFact: 'NOT_COLLECTED',
          lifecycleTrigger: null,
          // This immutable action belongs to the first proposal, not the
          // currently selected later proposal.
          openActionRecordIds: [invalidScope.actionRecordId],
          externalDependency: null,
          basisSessionClaimIds: [],
        },
        responsibilityAuthority: {
          obligatedActor: 'Synthetic accountable human adjudicator',
          performingOrganization: 'Synthetic organization',
          decisionAuthority: 'Synthetic human adjudication authority',
          supportingOrganization: null,
          externalDependency: null,
          confidence: 'TBD',
          basisSessionClaimIds: [],
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/selected advisor proposal/i),
    });

    const [olderAction, judgmentCount, acceptanceEventCount] = await Promise.all([
      prisma.actionRecord.findUniqueOrThrow({ where: { id: invalidScope.actionRecordId } }),
      prisma.requirementJudgment.count({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: invalidScope.sessionId,
        },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId,
          objectType: 'ActionRecord',
          objectId: invalidScope.actionRecordId,
          action: 'adjudication.action.accepted',
        },
      }),
    ]);
    expect(olderAction.state).toBe('PROPOSED');
    expect(judgmentCount).toBe(0);
    expect(acceptanceEventCount).toBe(0);
  });

  it('rejects a raw NOT_APPLICABLE judgment backed by a non-scope claim', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        await recordDirectJudgmentTriplet(transaction, invalidScope, {
          applicability: 'NOT_APPLICABLE',
          rationale: 'A raw writer attempted to treat generic context as approved scope evidence.',
          scopeBasisClaimId: nonScopeClaimId,
        });
      }),
    ).rejects.toThrow(/scope-basis|scope basis|approved/i);
  });

  it('permits an approved session-wide scope basis for NOT_APPLICABLE, while a wrong-row scope claim still fails', async () => {
    const sessionWideScope = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
      sourceRequirementId: null,
      kind: 'SCOPE_BASIS',
      statement: 'Synthetic session-wide approved scope basis for a human N/A judgment.',
      structuredValue: { fixture: 'session-wide-scope-basis' },
      sourceLabel: 'Synthetic session-wide scope source',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
    });
    const judgments = await service.acceptJudgments(principal, {
      projectId,
      adjudicationSessionId: invalidScope.sessionId,
      sourceRequirementId: invalidScope.sourceRequirementId,
      advisorProposalTurnId: invalidScope.proposalTurnId,
      expectedCurrentJudgmentIds: {
        contractDisposition: null,
        executionReadiness: null,
        responsibilityAuthority: null,
      },
      contractDisposition: {
        applicability: 'NOT_APPLICABLE',
        tailoringSchemeId,
        tailoringCodeId: null,
        rationale: 'The approved session scope basis excludes this synthetic requirement.',
        scopeBasisSessionClaimId: sessionWideScope.id,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'NOT_REQUIRED',
        verificationFact: 'NOT_REQUIRED',
        evidenceFact: 'NOT_REQUIRED',
        lifecycleTrigger: null,
        openActionRecordIds: [],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Synthetic accountable human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Synthetic human adjudication authority',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'CONFIRMED',
        basisSessionClaimIds: [],
      },
    });
    expect(judgments.contractDisposition).toMatchObject({
      value: {
        applicability: 'NOT_APPLICABLE',
        scopeBasisSessionClaimId: sessionWideScope.id,
      },
    });

    const wrongRowScope = await service.recordClaim(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: primary.sourceRequirementId,
      kind: 'SCOPE_BASIS',
      statement: 'Synthetic scope basis that belongs to a different session row.',
      structuredValue: { fixture: 'wrong-row-scope-basis' },
      sourceLabel: 'Synthetic row-specific scope source',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
    });
    await expect(
      prisma.$transaction(async (transaction) => {
        await recordDirectJudgmentTriplet(transaction, legacyFirst, {
          applicability: 'NOT_APPLICABLE',
          rationale: 'A raw writer cannot borrow a scope basis from another session row.',
          scopeBasisClaimId: wrongRowScope.id,
        });
      }),
    ).rejects.toThrow(/foreign key|scope-basis|scope basis|session/i);
  });

  it('rejects current generic and legacy contract authority in the generic-first order', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO tailoring_assessments (
          tailoring_assessment_id, organization_id, project_id, source_requirement_id,
          applicability, tailoring_scheme_id, code, rationale, adjudicated_by_person_id,
          supersedes_assessment_id, assistant_run_id, assistant_proposal_id
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${projectId}::uuid,
          ${primary.sourceRequirementId}::uuid, 'UNDETERMINED'::"Applicability",
          ${tailoringSchemeId}::uuid, NULL, NULL, ${actor.personId}::uuid,
          NULL, NULL, NULL
        )
      `,
    ).rejects.toThrow(
      /both a current legacy TailoringAssessment and native contract judgment|dual authority/i,
    );
  });

  it('rejects current generic and legacy contract authority in the legacy-first order', async () => {
    await prisma.tailoringAssessment.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        sourceRequirementId: legacyFirst.sourceRequirementId,
        applicability: 'UNDETERMINED',
        tailoringSchemeId,
        code: null,
        rationale: null,
        adjudicatedByPersonId: actor.personId,
        supersedesAssessmentId: null,
        assistantRunId: null,
        assistantProposalId: null,
      },
    });

    await expect(
      prisma.$transaction(async (transaction) => {
        await recordDirectJudgmentTriplet(transaction, legacyFirst, {
          applicability: 'UNDETERMINED',
          rationale: null,
          scopeBasisClaimId: null,
        });
      }),
    ).rejects.toThrow(
      /both a current legacy TailoringAssessment and native contract judgment|dual authority/i,
    );
  });

  it('rejects action confirmation without a matching immutable link and without package lockstep', async () => {
    const now = new Date();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.workPackage.update({
          where: { id: primary.workPackageId },
          data: {
            state: 'CONFIRMED',
            confirmedByPersonId: actor.personId,
            confirmedAt: now,
          },
        });
        await transaction.actionRecord.update({
          where: { id: primary.actionRecordId },
          data: {
            state: 'CONFIRMED',
            confirmedByPersonId: actor.personId,
            confirmedAt: now,
            workItemId,
          },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.work_package.confirmed',
          objectType: 'WorkPackage',
          objectId: primary.workPackageId,
          summary: 'Raw confirmation fixture without a confirmation link.',
          details: { fixture: 'd0054-direct-invariant' },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.action.confirmed',
          objectType: 'ActionRecord',
          objectId: primary.actionRecordId,
          summary: 'Raw confirmation fixture without a confirmation link.',
          details: { fixture: 'd0054-direct-invariant' },
        });
      }),
    ).rejects.toThrow(/confirmation link/i);

    const sameNow = new Date();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.actionRecord.update({
          where: { id: primary.actionRecordId },
          data: {
            state: 'CONFIRMED',
            confirmedByPersonId: actor.personId,
            confirmedAt: sameNow,
            workItemId,
          },
        });
        await transaction.actionRecordConfirmationLink.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            adjudicationSessionId: primary.sessionId,
            actionRecordId: primary.actionRecordId,
            workItemId,
            confirmedByPersonId: actor.personId,
            confirmedAt: sameNow,
          },
        });
        await audit.record(transaction, {
          organizationId,
          actorPersonId: actor.personId,
          actorSessionId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.action.confirmed',
          objectType: 'ActionRecord',
          objectId: primary.actionRecordId,
          summary: 'Raw confirmation fixture with a package left behind.',
          details: { fixture: 'd0054-direct-invariant' },
        });
      }),
    ).rejects.toThrow(/same-session package state|same state|linked ActionRecord/i);
  });

  it('confirms the accepted action only through its durable WorkItem link and audit', async () => {
    const confirmed = await service.confirmAction(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      actionRecordId: primary.actionRecordId,
      workItemId,
    });
    expect(confirmed).toMatchObject({ id: primary.actionRecordId, state: 'CONFIRMED' });
    expect(confirmed.confirmationLink).toMatchObject({
      actionRecordId: primary.actionRecordId,
      workItemId,
      confirmedByPersonId: actor.personId,
    });
    const [
      packageRow,
      actionRow,
      packageAcceptanceAudit,
      actionAcceptanceAudit,
      packageAudit,
      actionAudit,
    ] = await Promise.all([
      prisma.workPackage.findUniqueOrThrow({ where: { id: primary.workPackageId } }),
      prisma.actionRecord.findUniqueOrThrow({ where: { id: primary.actionRecordId } }),
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.work_package.accepted',
          objectType: 'WorkPackage',
          objectId: primary.workPackageId,
        },
      }),
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.action.accepted',
          objectType: 'ActionRecord',
          objectId: primary.actionRecordId,
        },
      }),
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.work_package.confirmed',
          objectType: 'WorkPackage',
          objectId: primary.workPackageId,
        },
      }),
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          assistantRunId: primary.proposalRunId,
          action: 'adjudication.action.confirmed',
          objectType: 'ActionRecord',
          objectId: primary.actionRecordId,
        },
      }),
    ]);
    expect(packageRow.state).toBe('CONFIRMED');
    expect(actionRow.state).toBe('CONFIRMED');
    expect(packageAcceptanceAudit).toMatchObject({ assistantRunId: primary.proposalRunId });
    expect(actionAcceptanceAudit).toMatchObject({ assistantRunId: primary.proposalRunId });
    expect(packageAudit).toMatchObject({ assistantRunId: primary.proposalRunId });
    expect(actionAudit).toMatchObject({ assistantRunId: primary.proposalRunId });

    if (confirmed.confirmationLink === null) {
      throw new Error('A confirmed action must expose its immutable confirmation link.');
    }
    const sessions = await new PrismaAdjudicationStore(prisma, audit).list(organizationId, {
      projectId,
      status: null,
    });
    const primaryListItem = required(
      sessions.find((item) => item.session.id === primary.sessionId),
      'primary session in the derived-recency list',
    );
    expect(Date.parse(primaryListItem.updatedAt)).toBeGreaterThanOrEqual(
      Date.parse(confirmed.confirmationLink.confirmedAt),
    );
    expect(Date.parse(primaryListItem.updatedAt)).toBeGreaterThan(
      Date.parse(primaryListItem.session.updatedAt),
    );
    expect(sessions[0]?.session.id).toBe(primary.sessionId);
  });

  it('retains a confirmed action through a later judgment edit without accepting it again', async () => {
    const [actionBefore, packageBefore, actionAcceptCountBefore, packageAcceptCountBefore] =
      await Promise.all([
        prisma.actionRecord.findUniqueOrThrow({ where: { id: primary.actionRecordId } }),
        prisma.workPackage.findUniqueOrThrow({ where: { id: primary.workPackageId } }),
        prisma.activityEvent.count({
          where: {
            organizationId,
            action: 'adjudication.action.accepted',
            objectType: 'ActionRecord',
            objectId: primary.actionRecordId,
          },
        }),
        prisma.activityEvent.count({
          where: {
            organizationId,
            action: 'adjudication.work_package.accepted',
            objectType: 'WorkPackage',
            objectId: primary.workPackageId,
          },
        }),
      ]);
    expect(actionBefore.state).toBe('CONFIRMED');
    expect(packageBefore.state).toBe('CONFIRMED');

    const currentBeforeEdit = await service.detail(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
    });

    const edited = await service.acceptJudgments(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
      sourceRequirementId: primary.sourceRequirementId,
      advisorProposalTurnId: primary.proposalTurnId,
      expectedCurrentJudgmentIds: {
        contractDisposition: required(
          currentBeforeEdit.currentJudgments.contractDisposition,
          'current primary contract judgment before edit',
        ).id,
        executionReadiness: required(
          currentBeforeEdit.currentJudgments.executionReadiness,
          'current primary readiness judgment before edit',
        ).id,
        responsibilityAuthority: required(
          currentBeforeEdit.currentJudgments.responsibilityAuthority,
          'current primary responsibility judgment before edit',
        ).id,
      },
      contractDisposition: {
        applicability: 'UNDETERMINED',
        tailoringSchemeId,
        tailoringCodeId: null,
        rationale: null,
        scopeBasisSessionClaimId: null,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'NOT_STARTED',
        verificationFact: 'NOT_STARTED',
        evidenceFact: 'NOT_COLLECTED',
        lifecycleTrigger: null,
        openActionRecordIds: [primary.actionRecordId],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Synthetic accountable human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Synthetic human adjudication authority after a confirmed action review',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'TBD',
        basisSessionClaimIds: [],
      },
    });
    expect(edited.executionReadiness).toMatchObject({
      value: { openActionRecordIds: [primary.actionRecordId] },
    });

    const [
      actionAfter,
      packageAfter,
      actionRecords,
      readinessJudgment,
      actionAcceptCountAfter,
      packageAcceptCountAfter,
    ] = await Promise.all([
      prisma.actionRecord.findUniqueOrThrow({ where: { id: primary.actionRecordId } }),
      prisma.workPackage.findUniqueOrThrow({ where: { id: primary.workPackageId } }),
      prisma.actionRecord.findMany({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
        },
      }),
      prisma.requirementJudgment.findFirstOrThrow({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: primary.sessionId,
          sourceRequirementId: primary.sourceRequirementId,
          dimension: 'EXECUTION_READINESS',
          supersededAt: null,
        },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'adjudication.action.accepted',
          objectType: 'ActionRecord',
          objectId: primary.actionRecordId,
        },
      }),
      prisma.activityEvent.count({
        where: {
          organizationId,
          action: 'adjudication.work_package.accepted',
          objectType: 'WorkPackage',
          objectId: primary.workPackageId,
        },
      }),
    ]);
    expect(actionAfter).toMatchObject({
      id: primary.actionRecordId,
      state: 'CONFIRMED',
      acceptedAt: actionBefore.acceptedAt,
      confirmedAt: actionBefore.confirmedAt,
      workItemId,
    });
    expect(packageAfter).toMatchObject({
      id: primary.workPackageId,
      state: 'CONFIRMED',
      acceptedAt: packageBefore.acceptedAt,
      confirmedAt: packageBefore.confirmedAt,
    });
    expect(actionRecords).toHaveLength(1);
    expect(readinessJudgment.actionRecordId).toBe(primary.actionRecordId);
    expect(actionAcceptCountAfter).toBe(actionAcceptCountBefore);
    expect(packageAcceptCountAfter).toBe(packageAcceptCountBefore);
  });

  it('blocks incomplete freeze previews and retains exactly four immutable hashed artifacts', async () => {
    const store = new PrismaAdjudicationStore(prisma, audit);
    const incomplete = await store.previewFreeze(organizationId, projectId, invalidScope.sessionId);
    expect(incomplete?.eligible).toBe(false);
    expect(
      incomplete?.failures.some((failure) =>
        ['MISSING_JUDGMENT', 'UNCONFIRMED_ACTION'].includes(failure.code),
      ),
    ).toBe(true);

    const preview = await store.previewFreeze(organizationId, projectId, primary.sessionId);
    expect(preview).toMatchObject({
      eligible: true,
      membershipCount: 1,
      currentJudgmentCount: 3,
      unresolvedStalenessCount: 0,
      openActionCount: 1,
      failures: [],
    });

    const freeze = await service.freeze(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
    });
    expect(freeze.artifacts).toHaveLength(4);
    expect(freeze.artifacts.map((artifact) => artifact.kind).sort()).toEqual([
      'CONTRACT_DISPOSITION',
      'IMPLEMENTATION_GUIDE',
      'READINESS_ROADMAP',
      'RECONCILIATION_REPORT',
    ]);

    const snapshotBytes = Buffer.from(freeze.snapshotBase64, 'base64');
    expect(createHash('sha256').update(snapshotBytes).digest('hex')).toBe(freeze.snapshotSha256);
    for (const artifact of freeze.artifacts) {
      const content = Buffer.from(artifact.contentBase64, 'base64');
      expect(createHash('sha256').update(content).digest('hex')).toBe(artifact.contentSha256);
    }

    const persistedSession = await prisma.adjudicationSession.findUniqueOrThrow({
      where: { id: primary.sessionId },
    });
    expect(persistedSession.state).toBe('FROZEN');
    expect(persistedSession.frozenByPersonId).toBe(actor.personId);

    const reread = await service.findFreeze(principal, {
      projectId,
      adjudicationSessionId: primary.sessionId,
    });
    expect(reread.id).toBe(freeze.id);
    await expect(
      prisma.adjudicationFreezeArtifact.update({
        where: { id: freeze.artifacts[0]!.id },
        data: { rendererVersion: 'tampered' },
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      prisma.adjudicationFreeze.update({
        where: { id: freeze.id },
        data: { snapshotSha256: '0'.repeat(64) },
      }),
    ).rejects.toThrow(/immutable/i);
  });
});
