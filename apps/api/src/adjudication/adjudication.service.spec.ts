// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AdjudicationAdvisorProposalInput,
  AdjudicationAdvisorProposalOutput,
  AdjudicationAdvisorQuestionInput,
  AdjudicationAdvisorQuestionOutput,
  AdjudicationAdvisorRunSummary,
  AdjudicationSession,
  AdjudicationSessionCandidate,
  AdjudicationSessionCandidateQuery,
  AdjudicationSessionDetail,
  AdjudicationSessionListItem,
  AdjudicationSessionListQuery,
  AdjudicationJudgmentAcceptRequest,
  AdvisorTurn,
  CurrentRequirementJudgments,
  SessionClaim,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { AiProviderGateway } from '../ai/ai-provider.gateway';
import type { AiExecutionStore } from '../ai/ai-execution.store';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { FakeOracleExtractionProvider } from '../tailoring/oracle-extraction.provider';
import {
  FakeTailoringAssistantProvider,
  type TailoringAssistantProvider,
} from '../tailoring/tailoring-assistant.provider';
import { AdjudicationService } from './adjudication.service';
import type { AiExecutionRecord, AiExecutionRecordInput, AiTask } from '@forgeops/shared';

class NoopAiExecutionStore implements AiExecutionStore {
  async append(input: AiExecutionRecordInput): Promise<AiExecutionRecord> {
    return {
      id: '0190f000-0000-7000-8000-0000000000aa',
      organizationId: input.organizationId,
      occurredAt: new Date(),
      actorPersonId: input.actorPersonId ?? null,
      actorSessionId: input.actorSessionId ?? null,
      correlationId: input.correlationId ?? null,
      task: input.task,
      providerKind: input.providerKind,
      model: input.model ?? null,
      engine: input.engine,
      promptTemplateVersion: input.promptTemplateVersion,
      inputReference: input.inputReference,
      retrievalScope: input.retrievalScope,
      policyContext: input.policyContext,
      outputHash: input.outputHash ?? null,
      citations: input.citations,
      tokenUsage: input.tokenUsage ?? null,
      cost: input.cost ?? null,
      latencyMs: input.latencyMs ?? null,
      limitations: input.limitations ?? null,
      outcome: input.outcome,
      failureCode: input.failureCode ?? null,
      assistantRunId: input.assistantRunId ?? null,
      extractionRunId: input.extractionRunId ?? null,
      aiInteractionRunId: input.aiInteractionRunId ?? null,
    };
  }
  async getAllowedProviderKinds(_organizationId: string, _task: AiTask) {
    return ['fake'] as const;
  }
}

const noopAiStore: AiExecutionStore = new NoopAiExecutionStore();
function gateway(provider: TailoringAssistantProvider): AiProviderGateway {
  return new AiProviderGateway(noopAiStore, provider, new FakeOracleExtractionProvider());
}
import type {
  AdjudicationActionConfirmationResult,
  AdjudicationActionConfirmationWrite,
  AdjudicationAdvisorContextLoad,
  AdjudicationAnswerAndRunCreate,
  AdjudicationAnswerRunResult,
  AdjudicationClaimResult,
  AdjudicationFailureWrite,
  AdjudicationJudgmentResult,
  AdjudicationJudgmentWrite,
  AdjudicationProposalWrite,
  AdjudicationQuestionRunResult,
  AdjudicationQuestionWrite,
  AdjudicationRunCreate,
  AdjudicationSessionCreateResult,
  AdjudicationStore,
} from './adjudication.store';

const ORG = '0190f000-0000-7000-8000-000000000001';
const OTHER_ORG = '0190f000-0000-7000-8000-000000000002';
const PERSON = '0190f000-0000-7000-8000-000000000003';
const PROGRAM = '0190f000-0000-7000-8000-000000000004';
const PROJECT = '0190f000-0000-7000-8000-000000000005';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000006';
const REQUIREMENT = '0190f000-0000-7000-8000-000000000007';
const DOCUMENT_REVISION = '0190f000-0000-7000-8000-000000000008';
const SCHEME = '0190f000-0000-7000-8000-000000000009';
const PACK = '0190f000-0000-7000-8000-000000000010';
const PACK_REVISION = '0190f000-0000-7000-8000-000000000011';
const SESSION = '0190f000-0000-7000-8000-000000000012';
const QUESTION_TURN = '0190f000-0000-7000-8000-000000000013';
const ANSWER_TURN = '0190f000-0000-7000-8000-000000000014';
const PROPOSAL_TURN = '0190f000-0000-7000-8000-000000000015';
const CLAIM = '0190f000-0000-7000-8000-000000000016';
const CODE = 'APPLY_AS_WRITTEN';
const VERBATIM = '  Synthetic requirement shall preserve this exact text.\n';

function principal(organizationId = ORG, roleKeys: string[] = ['QUALITY_ENGINEER']) {
  return {
    organizationId,
    personId: PERSON,
    sessionId: '0190f000-0000-7000-8000-000000000099',
    displayName: 'Quality adjudicator',
    email: 'quality@example.test',
    roleKeys,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function session(): AdjudicationSession {
  return {
    id: SESSION,
    organizationId: ORG,
    programId: PROGRAM,
    projectId: PROJECT,
    engagementPackRevisionId: PACK_REVISION,
    requirementSetId: REQUIREMENT_SET,
    documentRevisionId: DOCUMENT_REVISION,
    sourceRequirementId: REQUIREMENT,
    tailoringSchemeId: SCHEME,
    status: 'IN_REVIEW',
    createdByPersonId: PERSON,
    createdBySessionId: null,
    createdAt: '2026-08-07T12:00:00.000Z',
    updatedAt: '2026-08-07T12:00:00.000Z',
    frozenByPersonId: null,
    frozenAt: null,
    supersededAt: null,
  };
}

function question(input: AdjudicationAdvisorQuestionInput): AdjudicationAdvisorQuestionOutput {
  return {
    renderedMessage: 'Which approved basis establishes the requirement scope?',
    focusedQuestion: 'Which approved basis establishes the requirement scope?',
    citedSupportingSourceText: [
      {
        sourceKind: 'REQUIREMENT',
        sourceId: input.sourceRequirementId,
        sourceTag: input.requirement.sourceTag,
        locator: null,
        quotedText: input.requirement.verbatimText,
      },
    ],
    assumptions: [],
    uncertainty: 'A human must make the authority decision.',
  };
}

function proposal(input: AdjudicationAdvisorProposalInput): AdjudicationAdvisorProposalOutput {
  return {
    authoritative: false,
    renderedMessage: 'This is an advisory proposal only.',
    proposedContractDisposition: {
      applicability: 'APPLICABLE',
      tailoringSchemeId: input.tailoringScheme.id,
      tailoringCodeId: CODE,
      rationale: 'The immutable source text remains applicable.',
      scopeBasisSessionClaimId: null,
      evidenceDocumentRevisionIds: [],
    },
    proposedExecutionReadiness: {
      implementationFact: 'NOT_STARTED',
      verificationFact: 'NOT_STARTED',
      evidenceFact: 'NOT_COLLECTED',
      lifecycleTrigger: null,
      openActionRecordIds: [],
      externalDependency: null,
      basisSessionClaimIds: [],
    },
    proposedResponsibilityAuthority: {
      obligatedActor: 'Human adjudicator',
      performingOrganization: 'Synthetic organization',
      decisionAuthority: 'Human adjudicator',
      supportingOrganization: null,
      externalDependency: null,
      confidence: 'TBD',
      basisSessionClaimIds: [],
    },
    proposedWorkPackage: {
      title: 'Resolve the synthetic adjudication uncertainty',
      objective: 'Establish a human-reviewed basis for the requirement facts.',
      ownerOrganization: 'Synthetic organization',
      responsibleRole: 'Human adjudicator',
      affectedSourceRequirementIds: [input.sourceRequirementId],
      dependencyDescription: null,
      deliverable: 'A human-reviewed adjudication record.',
      evidenceExpectation: 'Approved supporting records.',
      exitCriteria: 'A human has recorded the required native judgments.',
      gateOrApprovalPoint: null,
      authoritative: false,
    },
    proposedActions: [
      {
        workPackageId: null,
        sourceRequirementId: input.sourceRequirementId,
        title: 'Collect synthetic adjudication evidence',
        description: 'Collect the facts needed for a human adjudication.',
        ownerOrganization: 'Synthetic organization',
        responsibleRole: 'Human adjudicator',
        responsiblePersonId: null,
        priority: null,
        dueAt: null,
        lifecycleTrigger: null,
        deliverable: 'A reviewed evidence set.',
        objectiveExitCriteria: 'Evidence is available for human review.',
        evidenceExpectation: 'Approved supporting records.',
        approvalAuthority: null,
        dependencyDescription: null,
        authoritative: false,
      },
    ],
    identifiedEvidenceNeeds: [],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: [
      {
        sourceKind: 'REQUIREMENT',
        sourceId: input.sourceRequirementId,
        sourceTag: input.requirement.sourceTag,
        locator: null,
        quotedText: input.requirement.verbatimText,
      },
    ],
    assumptions: [],
    uncertainty: 'Human acceptance is still required.',
    confidence: 1,
  };
}

function detail(
  turns: AdvisorTurn[] = [],
  latest: AdjudicationAdvisorRunSummary | null = null,
): AdjudicationSessionDetail {
  return {
    session: session(),
    engagementPackRevision: {
      id: PACK_REVISION,
      organizationId: ORG,
      engagementPackId: PACK,
      revision: 1,
      configuration: {
        tailoringSchemeId: SCHEME,
        sourceRequirementIds: [REQUIREMENT],
        terminology: { authority: 'Human authority' },
        readinessMappings: [
          {
            id: 'ready',
            label: 'Ready',
            definition: 'Synthetic readiness facts are complete.',
            implementationFacts: ['IMPLEMENTED'],
            verificationFacts: ['VERIFIED'],
            evidenceFacts: ['ACCEPTED'],
            requiresLifecycleTrigger: false,
            requiresOpenAction: false,
          },
        ],
        responsibilityRoleNames: ['Human adjudicator'],
        outputTemplateId: null,
      },
      contentSha256: 'a'.repeat(64),
      supersedesEngagementPackRevisionId: null,
      createdByPersonId: PERSON,
      createdAt: '2026-08-07T12:00:00.000Z',
    },
    requirement: {
      id: REQUIREMENT,
      organizationId: ORG,
      documentRevisionId: DOCUMENT_REVISION,
      sourceTag: 'SYN-T2-003',
      verbatimText: VERBATIM,
      sourceModality: 'shall',
      locator: { page: 3, section: 'T2.3', additional: { synthetic: 'yes' } },
      parentId: null,
      ordinal: 3,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-07T12:00:00.000Z',
    },
    currentAssessment: null,
    tailoringScheme: {
      id: SCHEME,
      projectId: PROJECT,
      name: 'Synthetic scheme',
      description: null,
      codes: [
        {
          id: CODE,
          label: 'Apply as written',
          definition: 'The requirement applies without modification.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
      ],
    },
    claims: [
      {
        id: CLAIM,
        organizationId: ORG,
        projectId: PROJECT,
        adjudicationSessionId: SESSION,
        logicalId: CLAIM,
        sourceRequirementId: null,
        kind: 'SCOPE_BASIS',
        statement: 'Synthetic scope basis.',
        structuredValue: {},
        sourceLabel: 'Synthetic scope',
        sourceDocumentRevisionId: null,
        evidenceDocumentRevisionId: null,
        confidence: 'CONFIRMED',
        approvalState: 'APPROVED',
        ownerPersonId: null,
        effectiveAt: null,
        approvedByPersonId: PERSON,
        approvedAt: '2026-08-07T12:00:00.000Z',
        supersedesSessionClaimId: null,
        supersededAt: null,
        createdByPersonId: PERSON,
        createdBySessionId: null,
        createdAt: '2026-08-07T12:00:00.000Z',
      },
    ],
    linkedEvidenceSummaries: [],
    advisorTurns: turns,
    latestAdvisorRun: latest,
    currentJudgments: {
      contractDisposition: null,
      executionReadiness: null,
      responsibilityAuthority: null,
    },
    workPackages: [],
    actionRecords: [],
  };
}

class FakeStore implements AdjudicationStore {
  workspace = detail();
  readonly questionWrites: AdjudicationQuestionWrite[] = [];
  readonly proposalWrites: AdjudicationProposalWrite[] = [];
  readonly failureWrites: AdjudicationFailureWrite[] = [];
  readonly answerWrites: AdjudicationAnswerAndRunCreate[] = [];
  readonly judgmentWrites: AdjudicationJudgmentWrite[] = [];
  recordClaimCalls = 0;
  lastRun: AdjudicationAdvisorRunSummary | null = null;
  retryInput: AdjudicationAdvisorProposalInput | null = null;
  transactionOpen = false;

  async list(
    _organizationId: string,
    _query: AdjudicationSessionListQuery,
  ): Promise<readonly AdjudicationSessionListItem[]> {
    return [];
  }

  async listCandidates(
    _organizationId: string,
    _query: AdjudicationSessionCandidateQuery,
  ): Promise<readonly AdjudicationSessionCandidate[]> {
    return [];
  }

  async findDetail(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationSessionDetail | null> {
    if (organizationId !== ORG || projectId !== PROJECT || adjudicationSessionId !== SESSION) {
      return null;
    }
    return this.workspace;
  }

  async loadAdvisorContext(): Promise<AdjudicationAdvisorContextLoad | null> {
    return { kind: 'FOUND', detail: this.workspace };
  }

  async loadFailedProposalRetryInput(): Promise<AdjudicationAdvisorProposalInput | null> {
    return this.retryInput;
  }

  async createSession(): Promise<AdjudicationSessionCreateResult> {
    return { kind: 'CREATED', session: session() };
  }

  async recordClaim(): Promise<AdjudicationClaimResult> {
    this.recordClaimCalls += 1;
    return { kind: 'RECORDED', claim: this.workspace.claims[0] as SessionClaim };
  }

  async createQuestionRun(write: AdjudicationRunCreate): Promise<AdjudicationQuestionRunResult> {
    this.transactionOpen = true;
    const run: AdjudicationAdvisorRunSummary = {
      id: write.id,
      organizationId: write.organizationId,
      projectId: write.input.projectId,
      adjudicationSessionId: write.input.adjudicationSessionId,
      sourceRequirementId: write.input.sourceRequirementId,
      operation: write.input.operation,
      status: 'PENDING',
      retryOfAssistantRunId: write.retryOfAssistantRunId,
      model: write.model,
      reasoningLevel: 'high',
      promptTemplateVersion: write.promptTemplateVersion,
      requestedAt: write.requestedAt.toISOString(),
      failure: null,
    };
    this.lastRun = run;
    this.workspace = { ...this.workspace, latestAdvisorRun: run };
    this.transactionOpen = false;
    return { kind: 'CREATED', run };
  }

  async createAnswerAndProposalRun(
    write: AdjudicationAnswerAndRunCreate,
  ): Promise<AdjudicationAnswerRunResult> {
    this.answerWrites.push(write);
    const answer: AdvisorTurn = {
      id: write.answerTurnId,
      organizationId: ORG,
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      kind: 'HUMAN_ANSWER',
      assistantRunId: null,
      replyToAdvisorTurnId: write.questionTurnId,
      question: null,
      answer: { answer: write.answer },
      proposal: null,
      createdByPersonId: PERSON,
      createdBySessionId: null,
      createdAt: '2026-08-07T12:01:00.000Z',
    };
    this.workspace = { ...this.workspace, advisorTurns: [...this.workspace.advisorTurns, answer] };
    const created = await this.createQuestionRun(write);
    // The in-memory fake does not model the real store's question-admission
    // gate; its answer/proposal method retains the narrower production result.
    return created.kind === 'ADVISOR_CYCLE_ACTIVE' ? { kind: 'CONTEXT_CONFLICT' } : created;
  }

  async recordQuestion(write: AdjudicationQuestionWrite): Promise<AdjudicationAdvisorRunSummary> {
    this.questionWrites.push(write);
    const turn: AdvisorTurn = {
      id: QUESTION_TURN,
      organizationId: ORG,
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      kind: 'ASSISTANT_QUESTION',
      assistantRunId: write.assistantRunId,
      replyToAdvisorTurnId: null,
      question: write.output,
      answer: null,
      proposal: null,
      createdByPersonId: PERSON,
      createdBySessionId: null,
      createdAt: '2026-08-07T12:00:00.000Z',
    };
    const latest = { ...this.requireRun(), status: 'QUESTIONED' as const };
    this.lastRun = latest;
    this.workspace = {
      ...this.workspace,
      advisorTurns: [...this.workspace.advisorTurns, turn],
      latestAdvisorRun: latest,
    };
    return latest;
  }

  async recordProposal(write: AdjudicationProposalWrite): Promise<AdjudicationAdvisorRunSummary> {
    this.proposalWrites.push(write);
    const turn: AdvisorTurn = {
      id: PROPOSAL_TURN,
      organizationId: ORG,
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      kind: 'ASSISTANT_PROPOSAL',
      assistantRunId: write.assistantRunId,
      replyToAdvisorTurnId:
        this.workspace.advisorTurns.find((turn) => turn.kind === 'HUMAN_ANSWER')?.id ?? ANSWER_TURN,
      question: null,
      answer: null,
      proposal: write.output,
      createdByPersonId: PERSON,
      createdBySessionId: null,
      createdAt: '2026-08-07T12:02:00.000Z',
    };
    const latest = { ...this.requireRun(), status: 'PROPOSED' as const };
    this.lastRun = latest;
    this.workspace = {
      ...this.workspace,
      advisorTurns: [...this.workspace.advisorTurns, turn],
      latestAdvisorRun: latest,
    };
    return latest;
  }

  async recordFailure(write: AdjudicationFailureWrite): Promise<AdjudicationAdvisorRunSummary> {
    this.failureWrites.push(write);
    const latest = { ...this.requireRun(), status: 'FAILED' as const, failure: write.failure };
    this.lastRun = latest;
    this.workspace = { ...this.workspace, latestAdvisorRun: latest };
    return latest;
  }

  async recordJudgments(write: AdjudicationJudgmentWrite): Promise<AdjudicationJudgmentResult> {
    this.judgmentWrites.push(write);
    return {
      kind: 'RECORDED',
      judgments: this.workspace.currentJudgments as CurrentRequirementJudgments,
      actions: [],
    };
  }

  async confirmAction(
    _write: AdjudicationActionConfirmationWrite,
  ): Promise<AdjudicationActionConfirmationResult> {
    return { kind: 'NOT_FOUND' };
  }

  private requireRun(): AdjudicationAdvisorRunSummary {
    if (this.lastRun === null) {
      throw new Error('A test attempted to persist output without a run.');
    }
    return this.lastRun;
  }
}

describe('AdjudicationService', () => {
  let store: FakeStore;
  let provider: TailoringAssistantProvider;
  let service: AdjudicationService;

  beforeEach(() => {
    store = new FakeStore();
    provider = new FakeTailoringAssistantProvider({
      question: (input: AdjudicationAdvisorQuestionInput) => {
        expect(store.transactionOpen).toBe(false);
        return question(input);
      },
      proposal,
    });
    service = new AdjudicationService(
      store,
      gateway(provider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
  });

  it('preserves exact verbatim source text and closes the provenance transaction before the model call', async () => {
    await service.askFocusedQuestion(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });

    const fake = provider as FakeTailoringAssistantProvider;
    expect(fake.questionCalls).toHaveLength(1);
    expect(fake.questionCalls[0]?.requirement.verbatimText).toBe(VERBATIM);
    expect(store.questionWrites[0]?.output.citedSupportingSourceText[0]?.quotedText).toBe(VERBATIM);
    expect(store.failureWrites).toEqual([]);
  });

  it('fails closed before persistence or model access when durable adjudication text contains an operational secret', async () => {
    const secret = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    store.workspace = {
      ...store.workspace,
      requirement: { ...store.workspace.requirement, verbatimText: `${VERBATIM}${secret}` },
    };

    await expect(
      service.askFocusedQuestion(principal(), {
        projectId: PROJECT,
        adjudicationSessionId: SESSION,
        sourceRequirementId: REQUIREMENT,
        humanQuestion: null,
        additionalContext: null,
        retryOfAssistantRunId: null,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Advisor context cannot contain API credentials or presigned URLs.',
    });
    expect((provider as FakeTailoringAssistantProvider).questionCalls).toEqual([]);
    expect(store.lastRun).toBeNull();
    expect(store.questionWrites).toEqual([]);

    store.workspace = detail();
    await expect(
      service.recordClaim(principal(), {
        projectId: PROJECT,
        adjudicationSessionId: SESSION,
        sourceRequirementId: null,
        kind: 'CONTEXT',
        statement: `Secret-bearing claim ${secret}`,
        structuredValue: { nested: secret },
        sourceLabel: secret,
        sourceDocumentRevisionId: null,
        evidenceDocumentRevisionId: null,
        confidence: 'CONFIRMED',
        ownerPersonId: null,
        effectiveAt: null,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Session claims cannot contain API credentials or presigned URLs.',
    });
    expect(store.recordClaimCalls).toBe(0);

    await expect(
      service.acceptJudgments(principal(), {
        projectId: PROJECT,
        adjudicationSessionId: SESSION,
        sourceRequirementId: REQUIREMENT,
        advisorProposalTurnId: PROPOSAL_TURN,
        expectedCurrentJudgmentIds: {
          contractDisposition: null,
          executionReadiness: null,
          responsibilityAuthority: null,
        },
        contractDisposition: {
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME,
          tailoringCodeId: CODE,
          rationale: secret,
          scopeBasisSessionClaimId: null,
          evidenceDocumentRevisionIds: [],
        },
        executionReadiness: {
          implementationFact: 'NOT_STARTED',
          verificationFact: 'NOT_STARTED',
          evidenceFact: 'NOT_COLLECTED',
          lifecycleTrigger: {
            description: secret,
            expectedAt: null,
            sourceSessionClaimId: null,
          },
          openActionRecordIds: [],
          externalDependency: secret,
          basisSessionClaimIds: [],
        },
        responsibilityAuthority: {
          obligatedActor: secret,
          performingOrganization: secret,
          decisionAuthority: secret,
          supportingOrganization: secret,
          externalDependency: secret,
          confidence: 'TBD',
          basisSessionClaimIds: [],
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Authoritative judgment facts cannot contain API credentials or presigned URLs.',
    });
    expect(store.judgmentWrites).toEqual([]);
  });

  it('requires a rationale when the selected tailoring code requires one', async () => {
    await expect(
      service.acceptJudgments(principal(), {
        projectId: PROJECT,
        adjudicationSessionId: SESSION,
        sourceRequirementId: REQUIREMENT,
        advisorProposalTurnId: PROPOSAL_TURN,
        expectedCurrentJudgmentIds: {
          contractDisposition: null,
          executionReadiness: null,
          responsibilityAuthority: null,
        },
        contractDisposition: {
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME,
          tailoringCodeId: CODE,
          rationale: null,
          scopeBasisSessionClaimId: null,
          evidenceDocumentRevisionIds: [],
        },
        executionReadiness: {
          implementationFact: 'IMPLEMENTED',
          verificationFact: 'VERIFIED',
          evidenceFact: 'ACCEPTED',
          lifecycleTrigger: null,
          openActionRecordIds: [],
          externalDependency: null,
          basisSessionClaimIds: [],
        },
        responsibilityAuthority: {
          obligatedActor: 'Human adjudicator',
          performingOrganization: 'Synthetic organization',
          decisionAuthority: 'Human adjudicator',
          supportingOrganization: null,
          externalDependency: null,
          confidence: 'CONFIRMED',
          basisSessionClaimIds: [],
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code requires a rationale.',
    });
    expect(store.judgmentWrites).toEqual([]);
  });

  it('requires exactly one frozen readiness mapping and its lifecycle/action prerequisites before a judgment write', async () => {
    const command: AdjudicationJudgmentAcceptRequest = {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      advisorProposalTurnId: PROPOSAL_TURN,
      expectedCurrentJudgmentIds: {
        contractDisposition: null,
        executionReadiness: null,
        responsibilityAuthority: null,
      },
      contractDisposition: {
        applicability: 'APPLICABLE',
        tailoringSchemeId: SCHEME,
        tailoringCodeId: CODE,
        rationale: 'The synthetic requirement applies as written.',
        scopeBasisSessionClaimId: null,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'IMPLEMENTED',
        verificationFact: 'VERIFIED',
        evidenceFact: 'ACCEPTED',
        lifecycleTrigger: null,
        openActionRecordIds: [],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Human adjudicator',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'CONFIRMED',
        basisSessionClaimIds: [],
      },
    };
    const configuration = store.workspace.engagementPackRevision.configuration;
    const mapping = configuration.readinessMappings[0];
    if (mapping === undefined) {
      throw new Error('The test fixture requires one readiness mapping.');
    }

    store.workspace = {
      ...store.workspace,
      engagementPackRevision: {
        ...store.workspace.engagementPackRevision,
        configuration: {
          ...configuration,
          readinessMappings: [
            { ...mapping, requiresLifecycleTrigger: true, requiresOpenAction: true },
          ],
        },
      },
    };
    await expect(service.acceptJudgments(principal(), command)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected readiness mapping requires a lifecycle trigger.',
    });

    const withLifecycle = {
      ...command,
      executionReadiness: {
        ...command.executionReadiness,
        lifecycleTrigger: {
          description: 'Await the next synthetic lifecycle gate.',
          expectedAt: null,
          sourceSessionClaimId: null,
        },
      },
    };
    await expect(service.acceptJudgments(principal(), withLifecycle)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected readiness mapping requires at least one open action.',
    });

    store.workspace = {
      ...store.workspace,
      engagementPackRevision: {
        ...store.workspace.engagementPackRevision,
        configuration: {
          ...configuration,
          readinessMappings: [mapping, { ...mapping, id: 'ambiguous-ready' }],
        },
      },
    };
    await expect(service.acceptJudgments(principal(), command)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'The execution-readiness facts do not select exactly one immutable engagement-pack mapping.',
    });

    store.workspace = detail();
    await expect(
      service.acceptJudgments(principal(), {
        ...command,
        executionReadiness: {
          ...command.executionReadiness,
          implementationFact: 'NOT_STARTED',
          verificationFact: 'NOT_STARTED',
          evidenceFact: 'NOT_COLLECTED',
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'The execution-readiness facts do not select exactly one immutable engagement-pack mapping.',
    });
    expect(store.judgmentWrites).toEqual([]);
  });

  it('records a visible failure without writing a proposal when model output is malformed', async () => {
    provider = new FakeTailoringAssistantProvider({ question: { malformed: true } });
    service = new AdjudicationService(
      store,
      gateway(provider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );

    const run = await service.askFocusedQuestion(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });

    expect(run.status).toBe('FAILED');
    expect(store.failureWrites[0]?.failure.code).toBe('MALFORMED_OUTPUT');
    expect(store.questionWrites).toHaveLength(0);
    expect(store.proposalWrites).toHaveLength(0);
    expect(store.judgmentWrites).toHaveLength(0);
  });

  it('persists the human answer byte-for-byte before requesting a proposal', async () => {
    await service.askFocusedQuestion(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    const answer = '  answer with intentional leading and trailing whitespace  \n';
    await service.answerAndPropose(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      advisorQuestionTurnId: QUESTION_TURN,
      answer,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });

    expect(store.answerWrites[0]?.answer).toBe(answer);
    const fake = provider as FakeTailoringAssistantProvider;
    expect(fake.proposalCalls[0]?.answer.answer).toBe(answer);
  });

  it('rejects a model code not defined by the frozen scheme and leaves authority unchanged', async () => {
    provider = new FakeTailoringAssistantProvider({
      question,
      proposal: (input: AdjudicationAdvisorProposalInput) => ({
        ...proposal(input),
        proposedContractDisposition: {
          ...proposal(input).proposedContractDisposition,
          tailoringCodeId: 'INVENTED-CODE',
        },
      }),
    });
    service = new AdjudicationService(
      store,
      gateway(provider),
      new PolicyService(DEFAULT_POLICY_ENGINE),
    );
    await service.askFocusedQuestion(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
    await service.answerAndPropose(principal(), {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      advisorQuestionTurnId: QUESTION_TURN,
      answer: 'Human answer.',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });

    expect(store.failureWrites.at(-1)?.failure.code).toBe('UNSUPPORTED_CODE');
    expect(store.proposalWrites).toHaveLength(0);
    expect(store.judgmentWrites).toHaveLength(0);
  });

  it('does not let confidence authorize a human acceptance', async () => {
    const command: AdjudicationJudgmentAcceptRequest = {
      projectId: PROJECT,
      adjudicationSessionId: SESSION,
      sourceRequirementId: REQUIREMENT,
      advisorProposalTurnId: PROPOSAL_TURN,
      expectedCurrentJudgmentIds: {
        contractDisposition: null,
        executionReadiness: null,
        responsibilityAuthority: null,
      },
      contractDisposition: {
        applicability: 'APPLICABLE',
        tailoringSchemeId: SCHEME,
        tailoringCodeId: CODE,
        rationale: 'Human rationale.',
        scopeBasisSessionClaimId: null,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'IMPLEMENTED',
        verificationFact: 'VERIFIED',
        evidenceFact: 'ACCEPTED',
        lifecycleTrigger: null,
        openActionRecordIds: [],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Human adjudicator',
        performingOrganization: 'Synthetic organization',
        decisionAuthority: 'Human adjudicator',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'CONFIRMED',
        basisSessionClaimIds: [],
      },
    };

    await expect(
      service.acceptJudgments(principal(ORG, ['PROGRAM_PROJECT_MANAGER']), command),
    ).rejects.toThrow('not permitted');
    expect(store.judgmentWrites).toHaveLength(0);
  });

  it('does not reveal an adjudication session across tenants', async () => {
    await expect(
      service.detail(principal(OTHER_ORG), { projectId: PROJECT, adjudicationSessionId: SESSION }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
