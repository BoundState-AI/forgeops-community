// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import type { TailoringAssistantInput, TailoringAssistantProposal } from '@forgeops/shared';
import {
  canonicalNotApplicablePayload,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaIdentityStore } from '../../src/identity/prisma-identity.store';
import type { Prisma } from '../../src/generated/prisma/client';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaTailoringAssistantStore } from '../../src/tailoring/prisma-tailoring-assistant.store';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import type { RecordAssistantDispositionResult } from '../../src/tailoring/tailoring-assistant.store';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const actorSessionId = uuidv7();
const codeId = 'T2-APPLY-AS-WRITTEN';
const crossSchemeCodeId = 'T2-OTHER-SCHEME-CODE';

const projectId = uuidv7();
const schemelessProjectId = uuidv7();
const documentId = uuidv7();
const documentRevisionId = uuidv7();
const requirementSetId = uuidv7();
const activeSchemeId = uuidv7();
const activeCodeRowId = uuidv7();
const otherSchemeId = uuidv7();
const otherCodeRowId = uuidv7();
const foreignOrganizationId = uuidv7();
const foreignProgramId = uuidv7();
const foreignProjectId = uuidv7();

const requirementIds = {
  alteredSnapshot: uuidv7(),
  missingRunAudit: uuidv7(),
  unsupportedCode: uuidv7(),
  terminalResult: uuidv7(),
  missingDisposition: uuidv7(),
  accept: uuidv7(),
  edit: uuidv7(),
  inactiveSnapshotNoCode: uuidv7(),
  reject: uuidv7(),
  legacyCompatibility: uuidv7(),
  inactiveSchemeMigration: uuidv7(),
  newCodeWithoutScheme: uuidv7(),
  forgedProposalAudit: uuidv7(),
  forgedDispositionAudit: uuidv7(),
  currentAssessmentRace: uuidv7(),
  invalidStructuredProposal: uuidv7(),
  invalidInputShape: uuidv7(),
  staleDispositionPredecessor: uuidv7(),
  matrixProposed: uuidv7(),
  matrixFailed: uuidv7(),
  matrixUntouched: uuidv7(),
  supersedeOnAccept: uuidv7(),
  predecessorConflict: uuidv7(),
  concurrentDisposition: uuidv7(),
  naUnapproved: uuidv7(),
  naReplay: uuidv7(),
  naAssistantSuccess: uuidv7(),
} as const;

const requirementRows = [
  {
    id: requirementIds.alteredSnapshot,
    sourceTag: 'T2-SNAPSHOT',
    verbatimText: 'The assistant input snapshot shall preserve this exact source text.',
  },
  {
    id: requirementIds.missingRunAudit,
    sourceTag: 'T2-RUN-AUDIT',
    verbatimText: 'Every assistant request shall have an activity event in its transaction.',
  },
  {
    id: requirementIds.unsupportedCode,
    sourceTag: 'T2-CODE',
    verbatimText: 'A proposal shall use only a code defined by its selected scheme.',
  },
  {
    id: requirementIds.terminalResult,
    sourceTag: 'T2-TERMINAL',
    verbatimText: 'A run shall have either one proposal or one failure, never both.',
  },
  {
    id: requirementIds.missingDisposition,
    sourceTag: 'T2-DISPOSITION-GUARD',
    verbatimText: 'An assistant-linked assessment shall have a matching human disposition.',
  },
  {
    id: requirementIds.accept,
    sourceTag: 'T2-ACCEPT',
    verbatimText: 'The accepted proposal shall become the authoritative assessment unchanged.',
  },
  {
    id: requirementIds.edit,
    sourceTag: 'T2-EDIT',
    verbatimText: 'A human may edit a proposal before accepting an assessment.',
  },
  {
    id: requirementIds.inactiveSnapshotNoCode,
    sourceTag: 'T2-INACTIVE-SNAPSHOT-NO-CODE',
    verbatimText:
      'A pending assistant disposition may retain its immutable scheme snapshot after activation changes.',
  },
  {
    id: requirementIds.reject,
    sourceTag: 'T2-REJECT',
    verbatimText: 'A rejected proposal shall leave the authoritative matrix unchanged.',
  },
  {
    id: requirementIds.legacyCompatibility,
    sourceTag: 'T2-LEGACY-COMPATIBILITY',
    verbatimText: 'A historical T1 assessment shall remain supersedable after the T2 upgrade.',
  },
  {
    id: requirementIds.inactiveSchemeMigration,
    sourceTag: 'T2-INACTIVE-SCHEME-MIGRATION',
    verbatimText:
      'A historical assessment may move from an inactive tailoring scheme to the active scheme.',
  },
  {
    id: requirementIds.newCodeWithoutScheme,
    sourceTag: 'T2-SCHEME-REQUIRED',
    verbatimText: 'A post-T2 assessment code shall identify its governing tailoring scheme.',
  },
  {
    id: requirementIds.forgedProposalAudit,
    sourceTag: 'T2-PROPOSAL-TRANSACTION',
    verbatimText: 'A proposal audit event shall be committed with the proposal it describes.',
  },
  {
    id: requirementIds.forgedDispositionAudit,
    sourceTag: 'T2-DISPOSITION-TRANSACTION',
    verbatimText: 'A disposition audit event shall be committed with the disposition it describes.',
  },
  {
    id: requirementIds.currentAssessmentRace,
    sourceTag: 'T2-CURRENT-ASSESSMENT',
    verbatimText: 'The assistant input shall accurately state the current matrix assessment.',
  },
  {
    id: requirementIds.invalidStructuredProposal,
    sourceTag: 'T2-STRUCTURED-PROPOSAL',
    verbatimText: 'Every persisted assistant proposal shall remain valid structured data.',
  },
  {
    id: requirementIds.invalidInputShape,
    sourceTag: 'T2-INPUT-SHAPE',
    verbatimText: 'Every persisted assistant input shall retain its validated request shape.',
  },
  {
    id: requirementIds.staleDispositionPredecessor,
    sourceTag: 'T2-DISPOSITION-PREDECESSOR',
    verbatimText:
      'An accepted assistant assessment shall supersede exactly the assessment the run saw.',
  },
  {
    id: requirementIds.matrixProposed,
    sourceTag: 'T2-MATRIX-PROPOSED',
    verbatimText: 'The matrix shall present the newest assistant summary for this cell.',
  },
  {
    id: requirementIds.matrixFailed,
    sourceTag: 'T2-MATRIX-FAILED',
    verbatimText: 'The matrix shall present a visible assistant failure for this cell.',
  },
  {
    id: requirementIds.matrixUntouched,
    sourceTag: 'T2-MATRIX-UNTOUCHED',
    verbatimText: 'A cell the assistant never touched shall present no assistant summary.',
  },
  {
    id: requirementIds.supersedeOnAccept,
    sourceTag: 'T2-SUPERSEDE-ON-ACCEPT',
    verbatimText: 'Accepting a proposal shall supersede the assessment the run was shown.',
  },
  {
    id: requirementIds.predecessorConflict,
    sourceTag: 'T2-PREDECESSOR-CONFLICT',
    verbatimText: 'Accepting a proposal shall fail when a newer assessment already governs.',
  },
  {
    id: requirementIds.concurrentDisposition,
    sourceTag: 'T2-CONCURRENT-DISPOSITION',
    verbatimText: 'Exactly one concurrent adjudication of a proposal shall be recorded.',
  },
  {
    id: requirementIds.naUnapproved,
    sourceTag: 'M2.3-NA-UNAPPROVED',
    verbatimText: 'An assistant N/A proposal shall require an independently approved request.',
  },
  {
    id: requirementIds.naReplay,
    sourceTag: 'M2.3-NA-REPLAY',
    verbatimText: 'An approved N/A request shall not be replayable against another version.',
  },
  {
    id: requirementIds.naAssistantSuccess,
    sourceTag: 'M2.3-NA-ASSISTANT-SUCCESS',
    verbatimText: 'An approved exact N/A request may be consumed by its assistant disposition.',
  },
] as const;

let prisma: PrismaService;
let store: PrismaTailoringAssistantStore;
let tailoringStore: PrismaTailoringStore;
let programId: string;
let initialized = false;
const persistedRunIds: string[] = [];
const authoritativeAssessmentAuditObjectIds: string[] = [];
const applicabilityRequestIds: string[] = [];
const applicabilityApprovalIds: string[] = [];
const dispositionRaceGateClassId = 2_431_677;
const dispositionRaceGateObjectId = 9_820_413;
const assistantRequestEpochMs = Date.now();
let assistantRequestOrdinal = 0;

interface AdvisoryWaiters {
  gateWaiters: bigint;
  otherWaiters: bigint;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function inputFor(sourceRequirementId: string): Promise<TailoringAssistantInput> {
  const loaded = await store.loadContext(
    organizationId,
    projectId,
    requirementSetId,
    sourceRequirementId,
  );

  if (loaded.kind !== 'FOUND') {
    throw new Error(`Expected assistant context for ${sourceRequirementId}, got ${loaded.kind}.`);
  }

  return {
    organizationId,
    programId: loaded.programId,
    projectId,
    requirementSetId,
    sourceRequirementId,
    requirement: loaded.requirement,
    currentAssessment: loaded.currentAssessment,
    tailoringScheme: loaded.tailoringScheme,
    scopeClaims: loaded.scopeClaims,
    evidenceSummaries: loaded.evidenceSummaries,
    humanQuestion: null,
    additionalContext: null,
  };
}

function directRunData(
  id: string,
  input: TailoringAssistantInput,
  overrides: Partial<{
    organizationId: string;
    programId: string;
    projectId: string;
    requirementSetId: string;
    sourceRequirementId: string;
    tailoringSchemeId: string;
    inputAssessmentId: string | null;
  }> = {},
) {
  return {
    id,
    organizationId: overrides.organizationId ?? organizationId,
    programId: overrides.programId ?? input.programId,
    projectId: overrides.projectId ?? input.projectId,
    requirementSetId: overrides.requirementSetId ?? input.requirementSetId,
    sourceRequirementId: overrides.sourceRequirementId ?? input.sourceRequirementId,
    tailoringSchemeId: overrides.tailoringSchemeId ?? input.tailoringScheme.id,
    inputAssessmentId: overrides.inputAssessmentId ?? null,
    retryOfAssistantRunId: null,
    actorPersonId,
    actorSessionId,
    model: 'gpt-5.6-terra',
    reasoningLevel: 'high',
    promptTemplateVersion: 't2-assistant-integration-v1',
    inputSnapshot: asJson(input),
    inputSha256: 'a'.repeat(64),
    requestedAt: new Date(),
  };
}

function proposalFor(
  input: TailoringAssistantInput,
  overrides: Partial<TailoringAssistantProposal> = {},
): TailoringAssistantProposal {
  return {
    proposedApplicability: 'APPLICABLE',
    proposedTailoringCodeId: codeId,
    proposedRationale: 'The source wording applies directly to the project.',
    identifiedEvidenceNeeds: [
      'Evidence that the engineering implementation follows the source text.',
    ],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: [input.requirement.verbatimText],
    assumptions: ['The active scheme remains the governing tailoring scheme.'],
    uncertainty: 'A human adjudicator must decide the authoritative assessment.',
    confidence: 0.999,
    ...overrides,
  };
}

function directProposalData(
  assistantRunId: string,
  proposal: TailoringAssistantProposal,
  tailoringSchemeId = activeSchemeId,
) {
  return {
    id: uuidv7(),
    organizationId,
    assistantRunId,
    tailoringSchemeId,
    proposedApplicability: proposal.proposedApplicability,
    proposedTailoringCodeId: proposal.proposedTailoringCodeId,
    proposedRationale: proposal.proposedRationale,
    identifiedEvidenceNeeds: asJson(proposal.identifiedEvidenceNeeds),
    possibleGap: proposal.possibleGap,
    proposedClosureAction: proposal.proposedClosureAction,
    citedSupportingSourceText: asJson(proposal.citedSupportingSourceText),
    assumptions: asJson(proposal.assumptions),
    uncertainty: proposal.uncertainty,
    confidence: proposal.confidence,
    outputSnapshot: asJson(proposal),
    outputSha256: 'b'.repeat(64),
  };
}

async function createRunFor(sourceRequirementId: string) {
  const input = await inputFor(sourceRequirementId);
  // Each test case represents an independent caller window. Advance the
  // persisted request time beyond both production admission windows so one
  // intentionally incomplete fixture cannot rate-limit a later invariant
  // test. Admission-control behavior is tested at its own boundary.
  const requestedAt = new Date(assistantRequestEpochMs + assistantRequestOrdinal * 5 * 60_000);
  assistantRequestOrdinal += 1;
  const run = await store.createRun({
    id: uuidv7(),
    organizationId,
    actorPersonId,
    actorSessionId,
    retryOfAssistantRunId: null,
    input,
    inputSha256: 'a'.repeat(64),
    model: 'gpt-5.6-terra',
    reasoningLevel: 'high',
    promptTemplateVersion: 't2-assistant-integration-v1',
    requestedAt,
  });
  persistedRunIds.push(run.id);

  return { input, run };
}

async function recordProposal(
  assistantRunId: string,
  input: TailoringAssistantInput,
  overrides: Partial<TailoringAssistantProposal> = {},
) {
  const proposal = proposalFor(input, overrides);
  await store.recordProposal({
    organizationId,
    actorPersonId,
    actorSessionId,
    assistantRunId,
    proposal,
    outputSha256: 'b'.repeat(64),
  });

  const stored = await prisma.assistantProposal.findFirstOrThrow({
    where: { organizationId, assistantRunId },
  });

  return { proposal, stored };
}

async function createApprovedNotApplicableRequest(
  sourceRequirementId: string,
  rationale: string,
  supersedesAssessmentId: string | null = null,
) {
  const payloadDigest = sha256(
    canonicalNotApplicablePayload({
      tailoringSchemeId: activeSchemeId,
      code: null,
      rationale,
      supersedesAssessmentId,
    }),
  );
  const created = await tailoringStore.createApplicabilityRequest({
    organizationId,
    actorPersonId,
    actorSessionId,
    request: {
      projectId,
      sourceRequirementId,
      tailoringSchemeId: activeSchemeId,
      code: null,
      rationale,
      supersedesAssessmentId,
    },
    payloadDigest,
  });
  if (created.kind !== 'CREATED') {
    throw new Error(`Expected applicability request to be created, got ${created.kind}.`);
  }
  applicabilityRequestIds.push(created.request.id);

  const approved = await tailoringStore.approveApplicabilityRequest({
    organizationId,
    actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    actorSessionId: null,
    requestId: created.request.id,
  });
  if (approved.kind !== 'APPROVED') {
    throw new Error(`Expected applicability request to be approved, got ${approved.kind}.`);
  }
  applicabilityApprovalIds.push(approved.approval.id);

  return created.request;
}

function requireRecorded(
  result: RecordAssistantDispositionResult,
): Extract<RecordAssistantDispositionResult, { kind: 'RECORDED' }> {
  if (result.kind !== 'RECORDED') {
    throw new Error(`Expected a recorded assistant disposition, got ${result.kind}.`);
  }

  return result;
}

/**
 * Observe the two distinct contention points that make this regression test
 * meaningful: the first writer waits at the test-only insert gate, while the
 * second waits on the production cell lock. Without the production lock both
 * writers would reach the gate after observing no disposition.
 */
async function waitForDispositionRaceContention(): Promise<{
  gateWaiters: number;
  otherWaiters: number;
}> {
  const deadline = Date.now() + 5_000;

  while (Date.now() < deadline) {
    const rows = await prisma.$queryRawUnsafe<AdvisoryWaiters[]>(
      `SELECT
         count(*) FILTER (
           WHERE classid = $1::int AND objid = $2::int AND NOT granted
         ) AS "gateWaiters",
         count(*) FILTER (
           WHERE NOT granted AND NOT (classid = $1::int AND objid = $2::int)
         ) AS "otherWaiters"
       FROM pg_locks
      WHERE locktype = 'advisory'`,
      dispositionRaceGateClassId,
      dispositionRaceGateObjectId,
    );
    const observed = rows[0];
    const gateWaiters = Number(observed?.gateWaiters ?? 0n);
    const otherWaiters = Number(observed?.otherWaiters ?? 0n);

    if (gateWaiters === 1 && otherWaiters >= 1) {
      return { gateWaiters, otherWaiters };
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }

  throw new Error('Timed out waiting for concurrent assistant dispositions to contend.');
}

async function precreateAssistantActivityEvent(
  assistantRunId: string,
  action: string,
  objectType: string,
  objectId: string,
) {
  // This deliberately commits before the future object. It has every ordinary
  // foreign key and content field correct, so only the transaction identity
  // invariant can distinguish it from an audit event written by the store.
  await prisma.$transaction(async (transaction) => {
    await transaction.activityEvent.create({
      data: {
        id: uuidv7(),
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId,
        action,
        objectType,
        objectId,
        correlationId: 't2-forged-future-audit',
        summary: `Forged prior ${objectType} audit event for regression coverage.`,
        details: {},
      },
    });
  });
}

async function expectRunAudit(assistantRunId: string, dispositionAction: string) {
  const events = await prisma.activityEvent.findMany({
    where: { organizationId, assistantRunId },
  });

  const expectedActions = [
    'tailoring.assistant.requested',
    'tailoring.assistant.proposed',
    dispositionAction,
  ];
  if (dispositionAction !== 'tailoring.assistant.rejected') {
    expectedActions.push('tailoring.assessments.record');
  }
  expect(events.map((event) => event.action).sort()).toEqual(expectedActions.sort());
  expect(
    events.every(
      (event) =>
        event.assistantRunId === assistantRunId &&
        event.actorPersonId === actorPersonId &&
        event.actorSessionId === actorSessionId,
    ),
  ).toBe(true);
}

beforeAll(async () => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  store = new PrismaTailoringAssistantStore(prisma, audit);
  tailoringStore = new PrismaTailoringStore(prisma, audit, store);
  // Assistant rows now carry a tenant- and actor-bound auth-session FK. Use
  // the production identity store so this legacy T2 fixture exercises the
  // same invariant as a real authenticated request instead of a dangling UUID.
  const identityStore = new PrismaIdentityStore(prisma, audit);
  await identityStore.createSession({
    id: actorSessionId,
    organizationId,
    personId: actorPersonId,
    identityId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.identityId,
    tokenHash: sha256(`synthetic-t2-assistant-${actorSessionId}`),
    expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  });
  const existingProgram = await prisma.program.findFirstOrThrow({ where: { organizationId } });
  programId = existingProgram.id;

  await prisma.project.create({
    data: {
      id: projectId,
      organizationId,
      programId,
      name: `T2 Assistant Integration ${randomUUID().slice(0, 8)}`,
      description: 'A project isolated for assistant persistence invariants.',
    },
  });
  await prisma.project.create({
    data: {
      id: schemelessProjectId,
      organizationId,
      programId,
      name: `T2 Schemeless ${randomUUID().slice(0, 8)}`,
      description: 'Has no active tailoring scheme, so the assistant must refuse it.',
    },
  });
  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `T2-ASSIST-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic T2 assistant source document',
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
      authoredByPersonId: actorPersonId,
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
      sourceFileName: 't2-assistant-integration.csv',
      importedByPersonId: actorPersonId,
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
      locatorSection: `T2.${String(ordinal + 1)}`,
      locatorAdditional: {},
      parentId: null,
      ordinal,
      provenance: 'STRUCTURED_IMPORT' as const,
    })),
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringScheme.create({
      data: {
        id: activeSchemeId,
        organizationId,
        projectId,
        name: 'T2 active scheme',
        description: 'The only active scheme for this isolated project.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: activeCodeRowId,
        organizationId,
        tailoringSchemeId: activeSchemeId,
        codeId,
        label: 'Apply as written',
        definition: 'The requirement applies without a tailoring change.',
      },
    });
    await transaction.tailoringScheme.create({
      data: {
        id: otherSchemeId,
        organizationId,
        projectId,
        name: 'T2 inactive comparison scheme',
        description: 'Supplies a deliberately cross-scheme code for the FK test.',
        isActive: false,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: otherCodeRowId,
        organizationId,
        tailoringSchemeId: otherSchemeId,
        codeId: crossSchemeCodeId,
        label: 'Other scheme code',
        definition: 'Must not be usable by a proposal for the active scheme.',
      },
    });
  });

  await prisma.projectScopeClaim.create({
    data: {
      id: uuidv7(),
      organizationId,
      projectId,
      sourceRequirementId: null,
      statement: 'The project fabricates one synthetic cold-spray assembly.',
      sourceLabel: 'Scope declaration §1',
    },
  });
  await prisma.organization.create({
    data: {
      id: foreignOrganizationId,
      legalName: 'Synthetic T2 foreign organization',
      displayName: 'Synthetic T2 foreign',
      timezone: 'UTC',
      dataRetentionPolicy: {},
      securityConfiguration: {},
    },
  });
  await prisma.program.create({
    data: {
      id: foreignProgramId,
      organizationId: foreignOrganizationId,
      name: 'Synthetic T2 foreign program',
      description: 'Cross-tenant foreign-key fixture.',
    },
  });
  await prisma.project.create({
    data: {
      id: foreignProjectId,
      organizationId: foreignOrganizationId,
      programId: foreignProgramId,
      name: 'Synthetic T2 foreign project',
      description: 'Cross-tenant foreign-key fixture.',
    },
  });
  initialized = true;
});

afterAll(async () => {
  try {
    if (!initialized) {
      return;
    }

    // Immutable records are intentionally awkward to remove. Keep every
    // suppression and deletion in one transaction: a failed cleanup rolls the
    // ALTER TABLE commands back too, rather than leaving a guard disabled.
    await prisma.$transaction(async (tx) => {
      const immutableTriggers = [
        ['activity_events', 'activity_events_no_update_delete'],
        ['assistant_dispositions', 'assistant_dispositions_immutable'],
        ['assistant_proposals', 'assistant_proposals_immutable'],
        ['assistant_run_failures', 'assistant_run_failures_immutable'],
        ['assistant_runs', 'assistant_runs_immutable'],
        ['tailoring_assessments', 'tailoring_assessments_no_delete'],
        ['source_requirements', 'source_requirements_no_delete'],
        ['tailoring_codes', 'tailoring_codes_immutable'],
        ['tailoring_schemes', 'tailoring_schemes_immutable'],
        ['project_scope_claims', 'project_scope_claims_immutable'],
        ['tailoring_evidence_links', 'tailoring_evidence_links_immutable'],
        ['tailoring_applicability_approvals', 'ta_approvals_no_delete'],
        ['tailoring_applicability_requests', 'ta_requests_no_delete'],
      ] as const;

      for (const [table, trigger] of immutableTriggers) {
        await tx.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
      }

      await tx.activityEvent.deleteMany({
        where: {
          organizationId,
          OR: [
            { assistantRunId: { in: persistedRunIds } },
            {
              objectId: {
                in: [
                  ...authoritativeAssessmentAuditObjectIds,
                  ...applicabilityRequestIds,
                  ...applicabilityApprovalIds,
                  actorSessionId,
                ],
              },
            },
          ],
        },
      });
      await tx.assistantDisposition.deleteMany({
        where: { organizationId, assistantRunId: { in: persistedRunIds } },
      });
      // T3 evidence links carry a tenant/project/requirement/assessment FK,
      // so remove them before the assessment history they support.
      await tx.tailoringEvidenceLink.deleteMany({ where: { organizationId, projectId } });
      // Accepted assessments point at their run/proposal, while runs may point
      // at the historic assessment they saw. Remove the former before their
      // proposal/run parents; remove the latter only after the runs are gone.
      await tx.tailoringAssessment.deleteMany({
        where: { organizationId, projectId, assistantRunId: { in: persistedRunIds } },
      });
      await tx.assistantProposal.deleteMany({
        where: { organizationId, assistantRunId: { in: persistedRunIds } },
      });
      await tx.assistantRunFailure.deleteMany({
        where: { organizationId, assistantRunId: { in: persistedRunIds } },
      });
      await tx.assistantRun.deleteMany({ where: { organizationId, id: { in: persistedRunIds } } });
      // Runs retain the exact assessment that was current in their immutable
      // input snapshot, so remove them before their fixture assessments.
      await tx.tailoringAssessment.deleteMany({ where: { organizationId, projectId } });
      await tx.tailoringApplicabilityApproval.deleteMany({
        where: { organizationId, id: { in: applicabilityApprovalIds } },
      });
      // M2.3 repair: delete applicability requests BEFORE the actor session to
      // satisfy ta_requests_requester_session_fkey (RESTRICT). The FK is
      // (organization_id, requester_person_id, requester_session_id) -> auth_sessions.
      await tx.tailoringApplicabilityRequest.deleteMany({
        where: { organizationId, id: { in: applicabilityRequestIds } },
      });
      await tx.authSession.deleteMany({ where: { organizationId, id: actorSessionId } });
      await tx.projectScopeClaim.deleteMany({ where: { organizationId, projectId } });
      await tx.sourceRequirement.deleteMany({ where: { organizationId, requirementSetId } });
      await tx.tailoringCode.deleteMany({
        where: { id: { in: [activeCodeRowId, otherCodeRowId] } },
      });
      await tx.tailoringScheme.deleteMany({
        where: { id: { in: [activeSchemeId, otherSchemeId] } },
      });

      for (const [table, trigger] of [...immutableTriggers].reverse()) {
        await tx.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
      }
    });

    await prisma.requirementSet.delete({ where: { id: requirementSetId } });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
      );
      await tx.documentRevision.delete({ where: { id: documentRevisionId } });
      await tx.$executeRawUnsafe(
        'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
      );
    });
    await prisma.document.delete({ where: { id: documentId } });
    await prisma.project.delete({ where: { id: projectId } });
    await prisma.project.delete({ where: { id: schemelessProjectId } });
    await prisma.project.delete({ where: { id: foreignProjectId } });
    await prisma.program.delete({ where: { id: foreignProgramId } });
    await prisma.organization.delete({ where: { id: foreignOrganizationId } });
    // Actor session deletion occurs after requests/approvals in the transaction above.
    // If any session deletion is needed outside, it must follow request cleanup.
  } finally {
    await prisma.$disconnect();
  }
});

describe('T2: database invariants resist direct writes', () => {
  it('keeps AssistantRun project and program references within the stated tenant', async () => {
    const input = await inputFor(requirementIds.alteredSnapshot);
    const crossTenantInput = {
      ...input,
      programId: foreignProgramId,
      projectId: foreignProjectId,
    };

    await expect(
      prisma.assistantRun.create({
        data: directRunData(uuidv7(), crossTenantInput, {
          programId: foreignProgramId,
          projectId: foreignProjectId,
        }),
      }),
      // The database validates the frozen input before its composite foreign
      // keys. Prisma's PostgreSQL adapter surfaces that trigger rejection as
      // P2039, whereas the native engine may report the following FK rejection
      // as P2003. Both prove this cross-tenant write cannot persist; the M2
      // suite separately asserts the tenant-carrying FK shape itself.
    ).rejects.toMatchObject({ code: expect.stringMatching(/^P20(?:03|39)$/) });
  });

  it('rejects an altered immutable requirement snapshot even through raw SQL', async () => {
    const input = await inputFor(requirementIds.alteredSnapshot);
    const alteredInput = {
      ...input,
      requirement: {
        ...input.requirement,
        verbatimText: `${input.requirement.verbatimText} Altered by a raw writer.`,
      },
    };

    await expect(
      prisma.$executeRaw`
        INSERT INTO assistant_runs (
          assistant_run_id, organization_id, program_id, project_id,
          requirement_set_id, source_requirement_id, tailoring_scheme_id,
          input_assessment_id, retry_of_assistant_run_id, actor_person_id,
          actor_session_id, model, reasoning_level, prompt_template_version,
          input_snapshot, input_sha256
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${programId}::uuid, ${projectId}::uuid,
          ${requirementSetId}::uuid, ${requirementIds.alteredSnapshot}::uuid, ${activeSchemeId}::uuid,
          NULL, NULL, ${actorPersonId}::uuid,
          ${actorSessionId}::uuid, 'gpt-5.6-terra', 'high', 't2-assistant-integration-v1',
          ${JSON.stringify(alteredInput)}::jsonb, ${'a'.repeat(64)}::char(64)
        )
      `,
    ).rejects.toThrow(/requirement snapshot must exactly match immutable SourceRequirement/i);
  });

  it('rejects a direct AssistantRun that lacks its same-transaction request audit event', async () => {
    const input = await inputFor(requirementIds.missingRunAudit);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.assistantRun.create({ data: directRunData(uuidv7(), input) });
      }),
    ).rejects.toThrow(/requires ActivityEvent/i);
  });

  it('rejects a run snapshot that omits an assessment current at insert time', async () => {
    const assessmentResult = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.currentAssessmentRace,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'This committed assessment makes a stale null snapshot invalid.',
        supersedesAssessmentId: null,
      },
    });
    expect(assessmentResult.kind).toBe('RECORDED');
    if (assessmentResult.kind !== 'RECORDED') {
      return;
    }
    authoritativeAssessmentAuditObjectIds.push(assessmentResult.assessment.id);

    const currentInput = await inputFor(requirementIds.currentAssessmentRace);
    expect(currentInput.currentAssessment).not.toBeNull();
    const staleInput = { ...currentInput, currentAssessment: null };

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.assistantRun.create({ data: directRunData(uuidv7(), staleInput) });
      }),
    ).rejects.toThrow(/omitted the current matrix assessment/i);
  });

  it('rejects an assistant input snapshot that fails the shared structured shape', async () => {
    const input = await inputFor(requirementIds.invalidInputShape);
    const malformedInput = { ...input, humanQuestion: '\t' };

    await expect(
      prisma.assistantRun.create({ data: directRunData(uuidv7(), malformedInput) }),
    ).rejects.toThrow(/input snapshot shape|assistant_runs_input_snapshot_shape_is_valid/i);
  });

  it('rejects a proposal that tries to reuse a correctly shaped audit event committed earlier', async () => {
    const { input, run } = await createRunFor(requirementIds.forgedProposalAudit);
    const proposal = proposalFor(input);
    const proposalId = uuidv7();

    await precreateAssistantActivityEvent(
      run.id,
      'tailoring.assistant.proposed',
      'AssistantProposal',
      proposalId,
    );

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          INSERT INTO assistant_proposals (
            assistant_proposal_id, organization_id, assistant_run_id, tailoring_scheme_id,
            proposed_applicability, proposed_tailoring_code_id, proposed_rationale,
            identified_evidence_needs, possible_gap, proposed_closure_action,
            cited_supporting_source_text, assumptions, uncertainty, confidence,
            output_snapshot, output_sha256
          ) VALUES (
            ${proposalId}::uuid, ${organizationId}::uuid, ${run.id}::uuid, ${activeSchemeId}::uuid,
            ${proposal.proposedApplicability}::"Applicability", ${proposal.proposedTailoringCodeId},
            ${proposal.proposedRationale}, ${JSON.stringify(proposal.identifiedEvidenceNeeds)}::jsonb,
            ${proposal.possibleGap}, ${proposal.proposedClosureAction},
            ${JSON.stringify(proposal.citedSupportingSourceText)}::jsonb,
            ${JSON.stringify(proposal.assumptions)}::jsonb, ${proposal.uncertainty},
            ${proposal.confidence}::decimal, ${JSON.stringify(proposal)}::jsonb,
            ${'b'.repeat(64)}::char(64)
          )
        `;
      }),
    ).rejects.toThrow(/same transaction/i);
  });

  it('rejects a REJECT disposition that tries to reuse a correctly shaped audit event committed earlier', async () => {
    const { input, run } = await createRunFor(requirementIds.forgedDispositionAudit);
    const { stored: proposal } = await recordProposal(run.id, input);
    const dispositionId = uuidv7();

    await precreateAssistantActivityEvent(
      run.id,
      'tailoring.assistant.rejected',
      'AssistantDisposition',
      dispositionId,
    );

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.$executeRaw`
          INSERT INTO assistant_dispositions (
            assistant_disposition_id, organization_id, assistant_run_id, assistant_proposal_id,
            action, actor_person_id, actor_session_id, tailoring_assessment_id, rejection_reason
          ) VALUES (
            ${dispositionId}::uuid, ${organizationId}::uuid, ${run.id}::uuid, ${proposal.id}::uuid,
            'REJECT'::"AssistantDispositionAction", ${actorPersonId}::uuid, ${actorSessionId}::uuid,
            NULL, 'A raw writer cannot borrow an audit event from an earlier transaction.'
          )
        `;
      }),
    ).rejects.toThrow(/same transaction/i);
  });

  it('rejects undefined and cross-scheme proposal code IDs through the database key', async () => {
    const { input, run } = await createRunFor(requirementIds.unsupportedCode);

    for (const invalidCode of ['T2-NOT-DEFINED', crossSchemeCodeId]) {
      const proposal = proposalFor(input, { proposedTailoringCodeId: invalidCode });

      await expect(
        prisma.assistantProposal.create({ data: directProposalData(run.id, proposal) }),
      ).rejects.toMatchObject({ code: 'P2003' });
    }
  });

  it('rejects a proposal snapshot that does not exactly reconstruct its immutable fields', async () => {
    const { input, run } = await createRunFor(requirementIds.unsupportedCode);
    const proposal = proposalFor(input);

    await expect(
      prisma.assistantProposal.create({
        data: {
          ...directProposalData(run.id, proposal),
          outputSnapshot: asJson({}),
        },
      }),
    ).rejects.toThrow(/output snapshot must exactly match/i);
  });

  it('rejects raw proposal fields that would fail the shared structured contract on read', async () => {
    const { input, run } = await createRunFor(requirementIds.invalidStructuredProposal);
    const proposal = proposalFor(input);
    const malformedEvidenceNeeds = [42];

    await expect(
      prisma.assistantProposal.create({
        data: {
          ...directProposalData(run.id, proposal),
          identifiedEvidenceNeeds: asJson(malformedEvidenceNeeds),
          outputSnapshot: asJson({
            ...proposal,
            identifiedEvidenceNeeds: malformedEvidenceNeeds,
          }),
        },
      }),
    ).rejects.toThrow(/structured_fields_are_valid|structured/i);

    const excessPrecision = proposalFor(input, { confidence: 0.9999 });
    await expect(
      prisma.assistantProposal.create({ data: directProposalData(run.id, excessPrecision) }),
    ).rejects.toThrow(/confidence_range|confidence/i);
  });

  it('rejects credentials and presigned URLs at the mutable evidence-context boundary', async () => {
    const assessmentId = uuidv7();
    await prisma.tailoringAssessment.create({
      data: {
        id: assessmentId,
        organizationId,
        projectId,
        sourceRequirementId: requirementIds.invalidInputShape,
        applicability: 'UNDETERMINED',
        tailoringSchemeId: null,
        code: null,
        rationale: null,
        adjudicatedByPersonId: actorPersonId,
        supersedesAssessmentId: null,
      },
    });

    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirementIds.invalidInputShape,
          tailoringAssessmentId: assessmentId,
          artifactDocumentRevisionId: documentRevisionId,
          summary: 'Evidence at https://example.test/object?X-Amz-Signature=temporary-signature',
          sourceLabel: null,
        },
      }),
    ).rejects.toThrow(/context must be normalized/i);
  });

  it('allows only one terminal proposal or failure for an immutable run', async () => {
    const { input, run } = await createRunFor(requirementIds.terminalResult);
    await recordProposal(run.id, input);

    await expect(
      prisma.assistantRunFailure.create({
        data: {
          id: uuidv7(),
          organizationId,
          assistantRunId: run.id,
          code: 'MODEL_TIMEOUT',
          message: 'A direct second terminal result must be refused.',
          occurredAt: new Date(),
        },
      }),
    ).rejects.toThrow(/already has a terminal (proposal|result)/i);
  });

  it('rejects an assistant-linked assessment without a matching human disposition', async () => {
    const { input, run } = await createRunFor(requirementIds.missingDisposition);
    const { stored: proposal } = await recordProposal(run.id, input);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirementIds.missingDisposition,
          applicability: 'APPLICABLE',
          tailoringSchemeId: activeSchemeId,
          code: codeId,
          rationale: 'A raw write cannot become an assistant-derived decision.',
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          assistantRunId: run.id,
          assistantProposalId: proposal.id,
        },
      }),
    ).rejects.toThrow(/requires a matching human AssistantDisposition/i);
  });

  it('allows a legacy code-bearing assessment to be superseded after T2', async () => {
    const legacyAssessmentId = uuidv7();

    // Simulate a row that predates T2. User triggers are disabled only while
    // constructing the historical fixture; the transaction rolls that change
    // back if the insert fails, and the actual supersession below uses the
    // ordinary store and its database guards.
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments DISABLE TRIGGER USER');
      await transaction.tailoringAssessment.create({
        data: {
          id: legacyAssessmentId,
          organizationId,
          projectId,
          sourceRequirementId: requirementIds.legacyCompatibility,
          applicability: 'APPLICABLE',
          tailoringSchemeId: null,
          code: 'T1-LEGACY-FREE-TEXT',
          rationale: 'A T1 assessment recorded before tailoring schemes existed.',
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          assistantRunId: null,
          assistantProposalId: null,
        },
      });
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments ENABLE TRIGGER USER');
    });

    const result = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.legacyCompatibility,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'The active T2 scheme defines the replacement code.',
        supersedesAssessmentId: legacyAssessmentId,
      },
    });

    expect(result.kind).toBe('RECORDED');
    if (result.kind !== 'RECORDED') {
      return;
    }

    authoritativeAssessmentAuditObjectIds.push(result.assessment.id);
    expect(result.assessment).toMatchObject({
      supersedesAssessmentId: legacyAssessmentId,
      tailoringSchemeId: activeSchemeId,
      code: codeId,
    });
    await expect(
      prisma.tailoringAssessment.findUniqueOrThrow({ where: { id: legacyAssessmentId } }),
    ).resolves.toMatchObject({ supersededAt: expect.any(Date) });
  });

  it('allows a historical inactive-scheme assessment to move to the active scheme', async () => {
    const historicalAssessmentId = uuidv7();

    // The inactive vocabulary is historical data, not a valid target for a
    // new decision. Model its pre-T3 row directly, then exercise the normal
    // store path for the successor under the active scheme.
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments DISABLE TRIGGER USER');
      await transaction.tailoringAssessment.create({
        data: {
          id: historicalAssessmentId,
          organizationId,
          projectId,
          sourceRequirementId: requirementIds.inactiveSchemeMigration,
          applicability: 'APPLICABLE',
          tailoringSchemeId: otherSchemeId,
          code: crossSchemeCodeId,
          rationale: 'The historical scheme defined this original assessment code.',
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          assistantRunId: null,
          assistantProposalId: null,
        },
      });
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments ENABLE TRIGGER USER');
    });

    const moved = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.inactiveSchemeMigration,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'The active scheme now defines the superseding assessment code.',
        supersedesAssessmentId: historicalAssessmentId,
      },
    });
    expect(moved.kind).toBe('RECORDED');
    if (moved.kind !== 'RECORDED') {
      return;
    }

    authoritativeAssessmentAuditObjectIds.push(moved.assessment.id);
    expect(moved.assessment).toMatchObject({
      supersedesAssessmentId: historicalAssessmentId,
      tailoringSchemeId: activeSchemeId,
      code: codeId,
    });
    await expect(
      prisma.tailoringAssessment.findUniqueOrThrow({ where: { id: historicalAssessmentId } }),
    ).resolves.toMatchObject({
      tailoringSchemeId: otherSchemeId,
      code: crossSchemeCodeId,
      supersededAt: expect.any(Date),
    });
  });

  it('rejects a new code-bearing assessment that omits its tailoring scheme', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO tailoring_assessments (
          tailoring_assessment_id, organization_id, project_id, source_requirement_id,
          applicability, tailoring_scheme_id, code, rationale, adjudicated_by_person_id,
          supersedes_assessment_id, assistant_run_id, assistant_proposal_id
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${projectId}::uuid,
          ${requirementIds.newCodeWithoutScheme}::uuid, 'APPLICABLE'::"Applicability", NULL,
          'T2-RAW-WITHOUT-SCHEME', 'A direct post-T2 write must name its governing scheme.',
          ${actorPersonId}::uuid, NULL, NULL, NULL
        )
      `,
    ).rejects.toThrow(/code.*scheme|scheme.*code/i);
  });

  it('rejects a raw accepting disposition that supersedes a newer assessment than its run saw', async () => {
    const initial = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.staleDispositionPredecessor,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'The first human assessment is the run predecessor.',
        supersedesAssessmentId: null,
      },
    });
    if (initial.kind !== 'RECORDED') {
      throw new Error(`Expected the initial assessment, got ${initial.kind}.`);
    }
    authoritativeAssessmentAuditObjectIds.push(initial.assessment.id);

    const { input, run } = await createRunFor(requirementIds.staleDispositionPredecessor);
    const { proposal, stored: proposalRow } = await recordProposal(run.id, input);
    const newer = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.staleDispositionPredecessor,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'A later human decision makes the proposal predecessor stale.',
        supersedesAssessmentId: initial.assessment.id,
      },
    });
    if (newer.kind !== 'RECORDED') {
      throw new Error(`Expected the newer assessment, got ${newer.kind}.`);
    }
    authoritativeAssessmentAuditObjectIds.push(newer.assessment.id);

    const staleAssessmentId = uuidv7();
    const dispositionId = uuidv7();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.update({
          where: { id: newer.assessment.id },
          data: { supersededAt: new Date() },
        });
        await transaction.tailoringAssessment.create({
          data: {
            id: staleAssessmentId,
            organizationId,
            projectId,
            sourceRequirementId: requirementIds.staleDispositionPredecessor,
            applicability: proposal.proposedApplicability,
            tailoringSchemeId: activeSchemeId,
            code: proposal.proposedTailoringCodeId,
            rationale: proposal.proposedRationale,
            adjudicatedByPersonId: actorPersonId,
            supersedesAssessmentId: newer.assessment.id,
            assistantRunId: run.id,
            assistantProposalId: proposalRow.id,
          },
        });
        await transaction.assistantDisposition.create({
          data: {
            id: dispositionId,
            organizationId,
            assistantRunId: run.id,
            assistantProposalId: proposalRow.id,
            action: 'ACCEPT',
            actorPersonId,
            actorSessionId,
            assessmentId: staleAssessmentId,
            rejectionReason: null,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: uuidv7(),
            organizationId,
            actorPersonId,
            actorSessionId,
            assistantRunId: run.id,
            action: 'tailoring.assistant.accepted',
            objectType: 'AssistantDisposition',
            objectId: dispositionId,
            correlationId: 't2-stale-predecessor-regression',
            summary: 'A raw stale acceptance must fail its database predecessor guard.',
            details: {},
          },
        });
      }),
    ).rejects.toThrow(/supersede the assessment captured by AssistantRun/i);
  });
});

describe('T2: assistant dispositions preserve human authority and audit linkage', () => {
  it('accepts the immutable proposal unchanged and links its assessment and audit event', async () => {
    const { input, run } = await createRunFor(requirementIds.accept);
    const { proposal } = await recordProposal(run.id, input);
    expect(run.inputSnapshot.currentAssessment).toBeNull();
    await expect(
      prisma.tailoringAssessment.findFirst({
        where: {
          organizationId,
          projectId,
          sourceRequirementId: requirementIds.accept,
          supersededAt: null,
        },
        select: { id: true },
      }),
    ).resolves.toBeNull();
    const result = requireRecorded(
      await store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
      }),
    );
    const assessment = await prisma.tailoringAssessment.findUniqueOrThrow({
      where: { id: result.disposition.assessmentId as string },
    });

    expect(result.disposition.action).toBe('ACCEPT');
    expect(assessment).toMatchObject({
      projectId,
      sourceRequirementId: requirementIds.accept,
      applicability: proposal.proposedApplicability,
      code: proposal.proposedTailoringCodeId,
      rationale: proposal.proposedRationale,
      assistantRunId: run.id,
    });
    await expectRunAudit(run.id, 'tailoring.assistant.accepted');
  });

  it('records human-edited values without replacing the immutable proposal', async () => {
    const { input, run } = await createRunFor(requirementIds.edit);
    const { stored: proposal } = await recordProposal(run.id, input);
    const rationale = 'The project scope excludes the subsystem named by this requirement.';
    const request = await createApprovedNotApplicableRequest(requirementIds.edit, rationale);
    const result = requireRecorded(
      await store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'EDIT_AND_ACCEPT',
        rejectionReason: null,
        assessment: {
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale,
        },
        applicabilityRequestId: request.id,
        evidence: [],
      }),
    );
    const assessment = await prisma.tailoringAssessment.findUniqueOrThrow({
      where: { id: result.disposition.assessmentId as string },
    });

    expect(result.disposition.action).toBe('EDIT_AND_ACCEPT');
    expect(assessment).toMatchObject({
      applicability: 'NOT_APPLICABLE',
      code: null,
      rationale,
      applicabilityRequestId: request.id,
      assistantRunId: run.id,
      assistantProposalId: proposal.id,
    });
    expect(proposal.proposedApplicability).toBe('APPLICABLE');
    await expectRunAudit(run.id, 'tailoring.assistant.edited_and_accepted');
  });

  it('allows a code-free assistant disposition to retain its now-inactive immutable scheme snapshot', async () => {
    const { input, run } = await createRunFor(requirementIds.inactiveSnapshotNoCode);
    const { proposal } = await recordProposal(run.id, input, {
      proposedTailoringCodeId: null,
      proposedRationale: 'The human may accept this code-free proposal after reviewing the source.',
    });

    await prisma.tailoringScheme.update({
      where: { id: activeSchemeId },
      data: { isActive: false },
    });
    try {
      const result = requireRecorded(
        await store.recordDisposition({
          organizationId,
          actorPersonId,
          actorSessionId,
          assistantRunId: run.id,
          action: 'ACCEPT',
          rejectionReason: null,
          assessment: null,
        }),
      );
      const assessment = await prisma.tailoringAssessment.findUniqueOrThrow({
        where: { id: result.disposition.assessmentId as string },
      });

      expect(assessment).toMatchObject({
        tailoringSchemeId: activeSchemeId,
        code: null,
        rationale: proposal.proposedRationale,
        assistantRunId: run.id,
      });
      await expectRunAudit(run.id, 'tailoring.assistant.accepted');
    } finally {
      await prisma.tailoringScheme.update({
        where: { id: activeSchemeId },
        data: { isActive: true },
      });
    }
  });

  it('preserves a rejected proposal and audit event without changing the matrix', async () => {
    const { input, run } = await createRunFor(requirementIds.reject);
    const { stored: proposal } = await recordProposal(run.id, input);
    const result = requireRecorded(
      await store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'REJECT',
        rejectionReason: 'The human adjudicator found the cited evidence insufficient.',
        assessment: null,
      }),
    );

    expect(result.disposition).toMatchObject({
      action: 'REJECT',
      assistantProposalId: proposal.id,
      assessmentId: null,
      rejectionReason: 'The human adjudicator found the cited evidence insufficient.',
    });
    expect(
      await prisma.tailoringAssessment.count({
        where: { organizationId, projectId, sourceRequirementId: requirementIds.reject },
      }),
    ).toBe(0);
    await expectRunAudit(run.id, 'tailoring.assistant.rejected');
  });
});

describe('T2: assistant store read paths stay tenant-scoped and truthful', () => {
  it('loads context only for a real in-tenant project, requirement, and active scheme', async () => {
    await expect(
      store.loadContext(
        organizationId,
        foreignProjectId,
        requirementSetId,
        requirementIds.matrixUntouched,
      ),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      store.loadContext(organizationId, projectId, requirementSetId, uuidv7()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      store.loadContext(
        organizationId,
        schemelessProjectId,
        requirementSetId,
        requirementIds.matrixUntouched,
      ),
    ).resolves.toEqual({ kind: 'NO_ACTIVE_SCHEME' });

    const loaded = await store.loadContext(
      organizationId,
      projectId,
      requirementSetId,
      requirementIds.supersedeOnAccept,
    );
    expect(loaded).toMatchObject({ kind: 'FOUND' });
    if (loaded.kind !== 'FOUND') {
      return;
    }
    expect(loaded.scopeClaims).toContainEqual(
      expect.objectContaining({
        statement: 'The project fabricates one synthetic cold-spray assembly.',
        sourceRequirementId: null,
      }),
    );
    // T3 deliberately excludes legacy free-text evidence from a new assistant
    // context until it is tied to the current assessment and frozen artifact.
    expect(loaded.evidenceSummaries).toEqual([]);
  });

  it('verifies retry lineage against the exact matrix cell and reconstructs a failed run', async () => {
    const { run } = await createRunFor(requirementIds.matrixFailed);

    await expect(
      store.retryIsAvailable(
        organizationId,
        projectId,
        requirementSetId,
        requirementIds.matrixFailed,
        run.id,
      ),
    ).resolves.toBe(true);
    await expect(
      store.retryIsAvailable(
        organizationId,
        projectId,
        requirementSetId,
        requirementIds.matrixProposed,
        run.id,
      ),
    ).resolves.toBe(false);

    await store.recordFailure({
      organizationId,
      actorPersonId,
      actorSessionId,
      assistantRunId: run.id,
      failure: {
        code: 'MODEL_TIMEOUT',
        message: 'The tailoring assistant timed out.',
        occurredAt: new Date().toISOString(),
      },
    });

    const reconstructed = await store.findRun(organizationId, run.id);
    expect(reconstructed).toMatchObject({
      status: 'FAILED',
      proposal: null,
      failure: { code: 'MODEL_TIMEOUT' },
      disposition: null,
    });
    await expect(store.findRun(organizationId, uuidv7())).resolves.toBeNull();
  });

  it('refuses to attach a terminal result to a run that never existed', async () => {
    const input = await inputFor(requirementIds.matrixUntouched);

    await expect(
      store.recordProposal({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: uuidv7(),
        proposal: proposalFor(input),
        outputSha256: 'b'.repeat(64),
      }),
    ).rejects.toThrow(/disappeared/i);
    await expect(
      store.recordFailure({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: uuidv7(),
        failure: {
          code: 'MODEL_UNAVAILABLE',
          message: 'The tailoring assistant is temporarily unavailable.',
          occurredAt: new Date().toISOString(),
        },
      }),
    ).rejects.toThrow(/disappeared/i);
  });

  it('presents only the latest, redacted assistant summary on each matrix row', async () => {
    // An older pending run, then a newer proposed-and-accepted one: the matrix
    // must show the newest run only, without the private input snapshot.
    await createRunFor(requirementIds.matrixProposed);
    const { input, run } = await createRunFor(requirementIds.matrixProposed);
    await recordProposal(run.id, input, { confidence: null });
    requireRecorded(
      await store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
      }),
    );

    const rows = await tailoringStore.matrix(organizationId, { projectId, requirementSetId });
    const byRequirement = new Map(rows.map((row) => [row.requirement.id, row]));
    const proposedRow = byRequirement.get(requirementIds.matrixProposed);
    const failedRow = byRequirement.get(requirementIds.matrixFailed);
    const untouchedRow = byRequirement.get(requirementIds.matrixUntouched);

    expect(proposedRow?.assistantRun).toMatchObject({
      id: run.id,
      status: 'PROPOSED',
      proposal: { confidence: null },
      disposition: { action: 'ACCEPT' },
    });
    expect(proposedRow?.assistantRun).not.toHaveProperty('inputSnapshot');
    expect(proposedRow?.assistantRun).not.toHaveProperty('inputSha256');
    expect(proposedRow?.activeTailoringScheme).toMatchObject({ id: activeSchemeId });
    expect(failedRow?.assistantRun).toMatchObject({
      status: 'FAILED',
      failure: { code: 'MODEL_TIMEOUT' },
    });
    expect(untouchedRow?.assistantRun).toBeNull();

    await expect(
      store.latestRunSummaries(organizationId, projectId, requirementSetId, []),
    ).resolves.toEqual(new Map());
  });

  it('accepting supersedes exactly the assessment the run was shown', async () => {
    const initial = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.supersedeOnAccept,
        applicability: 'UNDETERMINED',
        tailoringSchemeId: null,
        code: null,
        rationale: null,
        supersedesAssessmentId: null,
      },
    });
    expect(initial.kind).toBe('RECORDED');
    if (initial.kind !== 'RECORDED') {
      return;
    }
    authoritativeAssessmentAuditObjectIds.push(initial.assessment.id);

    await prisma.tailoringEvidenceLink.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        sourceRequirementId: requirementIds.supersedeOnAccept,
        tailoringAssessmentId: initial.assessment.id,
        artifactDocumentRevisionId: documentRevisionId,
        summary: 'A synthetic process record covers this current assessment.',
        sourceLabel: null,
      },
    });

    const { input, run } = await createRunFor(requirementIds.supersedeOnAccept);
    expect(input.currentAssessment?.id).toBe(initial.assessment.id);
    expect(input.scopeClaims.map((claim) => claim.sourceRequirementId)).toContain(null);
    expect(input.evidenceSummaries).toMatchObject([
      {
        sourceRequirementId: requirementIds.supersedeOnAccept,
        tailoringAssessmentId: initial.assessment.id,
        artifactDocumentRevisionId: documentRevisionId,
        sourceLabel: null,
      },
    ]);
    await recordProposal(run.id, input);
    const result = requireRecorded(
      await store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
      }),
    );

    const accepted = await prisma.tailoringAssessment.findUniqueOrThrow({
      where: { id: result.disposition.assessmentId as string },
    });
    expect(accepted.supersedesAssessmentId).toBe(initial.assessment.id);
    await expect(
      prisma.tailoringAssessment.findUniqueOrThrow({ where: { id: initial.assessment.id } }),
    ).resolves.toMatchObject({ supersededAt: expect.any(Date) });
  });

  it('records exactly one of two concurrent adjudications, the loser as a typed verdict', async () => {
    const { input, run } = await createRunFor(requirementIds.concurrentDisposition);
    await recordProposal(run.id, input);
    const gateFunction = `forgeops_t2_disposition_gate_${randomUUID().replaceAll('-', '')}`;
    const gateTrigger = `t2_disposition_gate_${randomUUID().replaceAll('-', '')}`;
    let attempts:
      | [ReturnType<typeof store.recordDisposition>, ReturnType<typeof store.recordDisposition>]
      | undefined;

    const adjudicate = () =>
      store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'REJECT',
        rejectionReason: 'Concurrent adjudication regression fixture.',
        assessment: null,
      });

    try {
      // The barrier is deliberately after the disposition's existence check.
      // With the fixed code, one request waits here and the other waits on the
      // cell lock. With the old pre-lock check, both requests saw no prior
      // disposition, then the loser surfaced a raw unique-constraint error.
      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION ${gateFunction}() RETURNS trigger
           LANGUAGE plpgsql AS $$
         BEGIN
           IF NEW.assistant_run_id = '${run.id}'::uuid THEN
             PERFORM pg_advisory_xact_lock(${String(dispositionRaceGateClassId)}, ${String(dispositionRaceGateObjectId)});
           END IF;
           RETURN NEW;
         END;
         $$`,
      );
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER ${gateTrigger}
           BEFORE INSERT ON assistant_dispositions
           FOR EACH ROW EXECUTE FUNCTION ${gateFunction}()`,
      );

      const contention = await prisma.$transaction(async (gate) => {
        await gate.$executeRawUnsafe(
          `SELECT pg_advisory_xact_lock(${String(dispositionRaceGateClassId)}, ${String(dispositionRaceGateObjectId)})`,
        );
        attempts = [adjudicate(), adjudicate()];
        return waitForDispositionRaceContention();
      });

      if (!attempts) {
        throw new Error('The concurrent assistant disposition attempts were not started.');
      }

      const settled = await Promise.allSettled(attempts);
      expect(contention).toEqual({ gateWaiters: 1, otherWaiters: expect.any(Number) });
      expect(contention.otherWaiters).toBeGreaterThanOrEqual(1);
      expect(settled.every((outcome) => outcome.status === 'fulfilled')).toBe(true);

      const outcomes = settled.map((outcome) => {
        if (outcome.status === 'rejected') {
          throw outcome.reason;
        }
        return outcome.value;
      });
      expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual([
        'ALREADY_DISPOSED',
        'RECORDED',
      ]);
      expect(
        await prisma.assistantDisposition.count({
          where: { organizationId, assistantRunId: run.id },
        }),
      ).toBe(1);
    } finally {
      if (attempts) {
        await Promise.allSettled(attempts);
      }
      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${gateTrigger} ON assistant_dispositions`,
      );
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${gateFunction}()`);
    }
  });

  it('refuses to accept over an assessment the run never saw', async () => {
    const { input, run } = await createRunFor(requirementIds.predecessorConflict);
    await recordProposal(run.id, input);

    const manual = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.predecessorConflict,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'A human recorded a judgement after the run had loaded its context.',
        supersedesAssessmentId: null,
      },
    });
    expect(manual.kind).toBe('RECORDED');
    if (manual.kind !== 'RECORDED') {
      return;
    }
    authoritativeAssessmentAuditObjectIds.push(manual.assessment.id);

    await expect(
      store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
      }),
    ).resolves.toEqual({
      kind: 'PREDECESSOR_CONFLICT',
      currentAssessmentId: manual.assessment.id,
    });
  });
});

describe('M2.3: assistant explicit applicability request and concurrency/replay regression', () => {
  it('M2.3: an N/A request cannot become authoritative without a separate quality approver', async () => {
    const rationale = 'The assistant must not make this N/A proposal authoritative by itself.';
    const { input, run } = await createRunFor(requirementIds.naUnapproved);
    await recordProposal(run.id, input, {
      proposedApplicability: 'NOT_APPLICABLE',
      proposedTailoringCodeId: null,
      proposedRationale: rationale,
    });

    await expect(
      store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
        applicabilityRequestId: null,
        evidence: [],
      }),
    ).resolves.toEqual({ kind: 'NA_APPROVAL_REQUIRED' });
  });

  it('M2.3: an approval token cannot be replayed against a different assessment payload or version (assistant path)', async () => {
    const rationale = 'Assistant replay regression test.';
    const request = await createApprovedNotApplicableRequest(requirementIds.naReplay, rationale);

    const manual = await tailoringStore.recordAssessment({
      organizationId,
      actorPersonId,
      actorSessionId,
      assessment: {
        projectId,
        sourceRequirementId: requirementIds.naReplay,
        applicability: 'APPLICABLE',
        tailoringSchemeId: activeSchemeId,
        code: codeId,
        rationale: 'Superseding before assistant replay attempt.',
        supersedesAssessmentId: null,
      },
    });
    expect(manual.kind).toBe('RECORDED');
    if (manual.kind !== 'RECORDED') {
      throw new Error(`Expected replay predecessor to record, got ${manual.kind}.`);
    }

    const { input, run } = await createRunFor(requirementIds.naReplay);
    await recordProposal(run.id, input, {
      proposedApplicability: 'NOT_APPLICABLE',
      proposedTailoringCodeId: null,
      proposedRationale: rationale,
    });

    await expect(
      store.recordDisposition({
        organizationId,
        actorPersonId,
        actorSessionId,
        assistantRunId: run.id,
        action: 'ACCEPT',
        rejectionReason: null,
        assessment: null,
        applicabilityRequestId: request.id,
        evidence: [],
      }),
    ).resolves.toEqual({
      kind: 'PREDECESSOR_CONFLICT',
      currentAssessmentId: manual.assessment.id,
    });

    await expect(
      prisma.tailoringAssessment.findUniqueOrThrow({ where: { id: manual.assessment.id } }),
    ).resolves.toMatchObject({ supersededAt: null });
  });

  it('M2.3: an approved exact N/A request records assistant assessment audit atomically', async () => {
    const rationale = 'The approved assistant proposal is outside the project boundary.';
    const request = await createApprovedNotApplicableRequest(
      requirementIds.naAssistantSuccess,
      rationale,
    );
    const { input, run } = await createRunFor(requirementIds.naAssistantSuccess);
    await recordProposal(run.id, input, {
      proposedApplicability: 'NOT_APPLICABLE',
      proposedTailoringCodeId: null,
      proposedRationale: rationale,
    });

    const result = await store.recordDisposition({
      organizationId,
      actorPersonId,
      actorSessionId,
      assistantRunId: run.id,
      action: 'ACCEPT',
      rejectionReason: null,
      assessment: null,
      applicabilityRequestId: request.id,
      evidence: [],
    });

    expect(result).toMatchObject({
      kind: 'RECORDED',
      disposition: { assessmentId: request.id },
    });
    await expect(
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          assistantRunId: run.id,
          action: 'tailoring.assessments.record',
          objectId: request.id,
        },
      }),
    ).resolves.not.toBeNull();
  });
});
