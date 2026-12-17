// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  DEFAULT_REQUIREMENT_STATUS_PROJECTION,
  MatrixRowSchema,
  type AuthenticatedPrincipal,
  type Decision,
  type DecisionRevision,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceRecord,
  type EvidenceVerificationEvent,
  type MatrixRow,
  type RelationshipEndpoint,
  type RelationshipListItem,
  type RelationshipTypeKey,
  type Risk,
  type RiskRevision,
  type TraceabilityReport,
  type WorkItem,
  type WorkItemDetail,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { DecisionsService } from '../decisions/decisions.service';
import type { DirectoryService } from '../directory/directory.service';
import type { EvidenceService } from '../evidence/evidence.service';
import type { PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import type { RisksService } from '../risks/risks.service';
import type { TailoringService } from '../tailoring/tailoring.service';
import type { WorkService } from '../work/work.service';
import type { WorkItemVersionSnapshot } from '../work/work.store';
import type { TraceabilityRenderers } from './traceability-renderers';
import { TraceabilityService } from './traceability.service';
import type { TraceabilityStore } from './traceability.store';

function uuid(value: number): string {
  return `0190f000-0000-7000-8000-${value.toString(16).padStart(12, '0')}`;
}

const organizationId = uuid(1);
const personId = uuid(2);
const sessionId = uuid(3);
const projectId = uuid(4);
const requirementSetId = uuid(5);
const requirementId = uuid(10);
const actionId = uuid(20);
const methodId = uuid(21);
const ownerId = uuid(22);
const evidenceRecordId = uuid(30);
const evidenceBundleId = uuid(31);
const evidenceBundleRevisionId = uuid(32);
const decisionId = uuid(40);
const decisionRevisionId = uuid(41);
const riskId = uuid(42);
const riskRevisionId = uuid(43);
const timestamp = '2026-08-15T12:00:00.000Z';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic Quality Engineer',
  email: 'quality@synthetic.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};

function matrixRow(
  options: {
    id?: string;
    ordinal?: number;
    sourceTag?: string;
    applicability?: 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNDETERMINED';
  } = {},
): MatrixRow {
  const sourceRequirementId = options.id ?? requirementId;
  const applicability = options.applicability ?? 'APPLICABLE';
  const assessmentId = uuid(100 + (options.ordinal ?? 1));
  return MatrixRowSchema.parse({
    requirement: {
      id: sourceRequirementId,
      organizationId,
      documentRevisionId: uuid(6),
      sourceTag: options.sourceTag ?? 'SYN-1.1',
      verbatimText: 'The synthetic system shall retain traceable verification evidence.',
      sourceModality: 'shall',
      locator: {
        page: 8,
        section: '1.1',
        structuralKind: 'CLAUSE',
        offsetStart: null,
        offsetEnd: null,
        lineStart: null,
        lineEnd: null,
        additional: { paragraph: 'a' },
      },
      parentId: null,
      ordinal: options.ordinal ?? 1,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: timestamp,
    },
    assessment: {
      id: assessmentId,
      organizationId,
      projectId,
      sourceRequirementId,
      applicability,
      tailoringSchemeId: null,
      code: 'SYNTHETIC',
      rationale: 'Synthetic applicability interpretation.',
      adjudicatedByPersonId: personId,
      adjudicatedAt: timestamp,
      supersedesAssessmentId: null,
      supersededAt: null,
      applicabilityRequestId: applicability === 'NOT_APPLICABLE' ? assessmentId : null,
      assistantRunId: null,
      assistantProposalId: null,
    },
    requirementStatus: {
      ...DEFAULT_REQUIREMENT_STATUS_PROJECTION,
      applicability: {
        value: applicability,
        source: 'EXPLICIT',
        assessmentId,
        inheritedFromRequirementId: null,
        approverPersonId: applicability === 'NOT_APPLICABLE' ? ownerId : null,
      },
    },
    assessmentCode: {
      id: 'SYNTHETIC',
      label: 'Synthetic interpretation',
      definition: 'A bounded synthetic assessment.',
      requiresRationale: true,
      requiresEvidence: false,
      countsAsGap: false,
      requiresExternalAcceptance: false,
      isTerminal: true,
    },
    evidenceLinks: [],
    gap: null,
    activeTailoringScheme: null,
    assistantRun: null,
    depth: 0,
  });
}

function workItem(id: string, overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    id,
    organizationId,
    displayId: id === actionId ? 'WORK-000001' : 'WORK-000002',
    title: id === actionId ? 'Implement synthetic control' : 'Verify synthetic control',
    description: 'Execute the bounded synthetic verification method.',
    type: id === actionId ? 'TASK' : 'TEST_ACTIVITY',
    state: id === actionId ? 'IN_PROGRESS' : 'VERIFIED',
    requesterUrgency: 'P2',
    priority: 'P2',
    projectId,
    requesterPersonId: personId,
    approverPersonId: ownerId,
    accountableOwnerPersonId: ownerId,
    executorPersonId: ownerId,
    requestedDate: timestamp,
    targetDate: '2026-08-20T12:00:00.000Z',
    nextAction: 'Complete the synthetic work.',
    acceptanceCriteria: 'The synthetic verification passes.',
    securityClassification: 'UNCONTROLLED',
    estimatedEffortHours: null,
    remainingEffortHours: null,
    plannedStart: null,
    plannedFinish: null,
    actualStart: null,
    actualFinish: null,
    riskLevel: null,
    confidence: null,
    costEstimate: null,
    tags: [],
    location: null,
    requiredSkills: [],
    externalReference: null,
    stateBeforeBlock: null,
    blockerDescription: null,
    blockerOwnerPersonId: null,
    dateBlocked: null,
    expectedResolutionDate: null,
    blockerImpact: null,
    escalationState: null,
    version: id === actionId ? 3 : 2,
    createdAt: timestamp,
    updatedAt: timestamp,
    contributorPersonIds: [],
    reviewerPersonIds: [],
    ...overrides,
  };
}

function versionSnapshot(
  item: WorkItem,
  overrides: Partial<WorkItemVersionSnapshot> = {},
): WorkItemVersionSnapshot {
  return {
    workItemId: item.id,
    version: item.version,
    displayId: item.displayId,
    title: item.title,
    description: item.description,
    type: item.type,
    state: item.state,
    accountableOwnerPersonId: item.accountableOwnerPersonId,
    acceptanceCriteria: item.acceptanceCriteria,
    ...overrides,
  };
}

function relationship(
  id: string,
  type: RelationshipTypeKey,
  source: RelationshipEndpoint,
  target: RelationshipEndpoint,
  createdAt = timestamp,
): RelationshipListItem {
  return {
    id,
    organizationId,
    type,
    source,
    target,
    createdByPersonId: personId,
    createdAt,
    validFrom: createdAt,
    validTo: null,
    confidence: null,
    sourceRationale: null,
    effectiveState: 'ACTIVE',
  };
}

const implementation = relationship(
  uuid(50),
  'IMPLEMENTS',
  { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
  {
    objectType: 'WorkItem',
    objectId: actionId,
    revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
  },
);
const verification = relationship(
  uuid(51),
  'VERIFIES',
  {
    objectType: 'WorkItem',
    objectId: methodId,
    revision: { kind: 'WORK_ITEM_VERSION', version: 2 },
  },
  { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
);
const evidenceLink = relationship(
  uuid(52),
  'EVIDENCE_FOR',
  { objectType: 'EvidenceRecord', objectId: evidenceRecordId, revision: null },
  {
    objectType: 'WorkItem',
    objectId: methodId,
    revision: { kind: 'WORK_ITEM_VERSION', version: 2 },
  },
);
const decisionLink = relationship(
  uuid(53),
  'AFFECTS',
  {
    objectType: 'Decision',
    objectId: decisionId,
    revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
  },
  {
    objectType: 'WorkItem',
    objectId: actionId,
    revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
  },
);
const riskLink = relationship(
  uuid(54),
  'AFFECTS',
  {
    objectType: 'Risk',
    objectId: riskId,
    revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
  },
  { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
);

const evidenceRecord: EvidenceRecord = {
  id: evidenceRecordId,
  organizationId,
  kind: 'Synthetic test result',
  contentHash: 'a'.repeat(64),
  originatingSystem: 'Synthetic harness',
  dataReference: 'synthetic://evidence/1',
  validityConditions: null,
  capturedAt: timestamp,
  capturedByPersonId: personId,
  linkedRequirementId: null,
  linkedWorkItemId: null,
};

const evidenceBundle: EvidenceBundle = {
  id: evidenceBundleId,
  organizationId,
  linkedRequirementId: null,
  linkedWorkItemId: null,
};

const bundleRevision: EvidenceBundleRevision = {
  id: evidenceBundleRevisionId,
  organizationId,
  bundleId: evidenceBundleId,
  revisionNumber: 1,
  manifestSha256: 'b'.repeat(64),
  completeness: 'COMPLETE',
  validityConditions: null,
  originatingSystem: 'Synthetic harness',
  capturedAt: timestamp,
  capturedByPersonId: personId,
  previousRevisionId: null,
};

function verificationEvent(
  objectType: 'EvidenceRecord' | 'EvidenceBundleRevision',
  objectId: string,
  outcome: 'VERIFIED' | 'FAILED' | 'RETRACTED' = 'VERIFIED',
): EvidenceVerificationEvent {
  return {
    id: uuid(60 + (outcome === 'VERIFIED' ? 1 : outcome === 'FAILED' ? 2 : 3)),
    organizationId,
    evidenceObjectType: objectType,
    evidenceObjectId: objectId,
    outcome,
    verifiedByPersonId: ownerId,
    verifiedAt: timestamp,
    rationale: 'Synthetic verification rationale.',
  };
}

const decision: Decision = {
  id: decisionId,
  organizationId,
  projectId,
  displayId: 'DEC-000001',
  createdByPersonId: personId,
  createdAt: timestamp,
};
const decisionRevision: DecisionRevision = {
  id: decisionRevisionId,
  organizationId,
  decisionId,
  revisionNumber: 1,
  question: 'Which synthetic route is controlled?',
  context: null,
  constraints: null,
  selectedOption: 'Route A',
  rationale: 'Route A is reproducible.',
  evidenceSummary: null,
  dissentOrUncertainty: null,
  decisionOwnerPersonId: ownerId,
  decisionAuthorityPersonId: ownerId,
  decisionDate: timestamp,
  reconsiderationTrigger: null,
  reviewDate: null,
  recordedByPersonId: personId,
  predecessorRevisionId: null,
  createdAt: timestamp,
};
const risk: Risk = {
  id: riskId,
  organizationId,
  projectId,
  displayId: 'RISK-000001',
  createdByPersonId: personId,
  createdAt: timestamp,
};
const riskRevision: RiskRevision = {
  id: riskRevisionId,
  organizationId,
  riskId,
  revisionNumber: 1,
  title: 'Synthetic delivery risk',
  description: 'Synthetic delivery could be late.',
  cause: 'Synthetic delay',
  event: 'Late delivery',
  consequence: 'Verification delay',
  likelihood: 3,
  severity: 4,
  detectability: null,
  riskScore: 12,
  mitigationOwnerPersonId: ownerId,
  mitigationPlan: 'Track synthetic delivery.',
  residualLikelihood: 2,
  residualSeverity: 3,
  residualScore: 6,
  reviewDate: timestamp,
  state: 'MITIGATING',
  rationale: 'Synthetic initial assessment.',
  recordedByPersonId: personId,
  predecessorRevisionId: null,
  createdAt: timestamp,
};

interface SetupOptions {
  allow?: boolean;
  rows?: MatrixRow[];
  relationships?: RelationshipListItem[];
  workItems?: WorkItem[];
  workItemVersionSnapshots?: WorkItemVersionSnapshot[];
  people?: Array<{ id: string; displayName: string }>;
  records?: EvidenceRecord[];
  bundles?: EvidenceBundle[];
  bundleRevisions?: EvidenceBundleRevision[];
  verificationEvents?: EvidenceVerificationEvent[];
  renderCsv?: TraceabilityRenderers['csv'];
  renderXlsx?: TraceabilityRenderers['xlsx'];
}

function setup(options: SetupOptions = {}) {
  const rows = options.rows ?? [matrixRow()];
  const relationshipsData = options.relationships ?? [
    implementation,
    verification,
    evidenceLink,
    decisionLink,
    riskLink,
  ];
  const workItems = options.workItems ?? [workItem(actionId), workItem(methodId)];
  const workItemVersionSnapshots =
    options.workItemVersionSnapshots ?? workItems.map((item) => versionSnapshot(item));
  const peopleData = options.people ?? [{ id: ownerId, displayName: 'Synthetic Owner' }];
  const records = options.records ?? [evidenceRecord];
  const bundles = options.bundles ?? [];
  const bundleRevisions = options.bundleRevisions ?? [bundleRevision];
  const verificationEvents = options.verificationEvents ?? [
    verificationEvent('EvidenceRecord', evidenceRecordId),
  ];
  const policy = {
    decide: vi.fn().mockReturnValue({
      effect: options.allow === false ? 'DENY' : 'ALLOW',
      reason: 'synthetic policy decision',
    }),
  } as unknown as PolicyService;
  const programs = {
    assertProjectInOrganization: vi.fn(),
  } as unknown as ProgramsService;
  const tailoring = {
    matrix: vi.fn().mockResolvedValue(rows),
  } as unknown as TailoringService;
  const relationships = {
    listForEndpoints: vi.fn(async (_principal: AuthenticatedPrincipal, endpointIds: string[]) => {
      const ids = new Set(endpointIds);
      return relationshipsData.filter(
        (item) => ids.has(item.source.objectId) || ids.has(item.target.objectId),
      );
    }),
  } as unknown as RelationshipsService;
  const work = {
    listByIds: vi.fn(
      async (_principal: AuthenticatedPrincipal, _projectId: string, ids: string[]) => {
        const selected = new Set(ids);
        return workItems.filter((item) => selected.has(item.id));
      },
    ),
    getVersionSnapshots: vi.fn(
      async (
        _principal: AuthenticatedPrincipal,
        refs: readonly { workItemId: string; version: number }[],
      ) => {
        const selected = new Set(refs.map((ref) => `${ref.workItemId}:${ref.version}`));
        return workItemVersionSnapshots.filter((snapshot) =>
          selected.has(`${snapshot.workItemId}:${snapshot.version}`),
        );
      },
    ),
    detail: vi.fn(
      async (_principal: AuthenticatedPrincipal, id: string): Promise<WorkItemDetail> => {
        const item = workItems.find((candidate) => candidate.id === id);
        if (!item) throw new Error('unexpected work detail');
        return {
          workItem: item,
          comments: [],
          attachments: [],
          transitions: [
            {
              id: uuid(70),
              organizationId,
              workItemId: id,
              fromState: 'IN_REVIEW',
              toState: 'VERIFIED',
              actorPersonId: ownerId,
              contractVersion: '1',
              rationale: 'Synthetic verification passed.',
              reasonCode: null,
              cancellationReferenceWorkItemId: null,
              blockerResolutionSummary: null,
              stateBeforeBlock: null,
              correlationId: 'synthetic-verification',
              workItemVersion: item.version,
              occurredAt: timestamp,
            },
          ],
        };
      },
    ),
  } as unknown as WorkService;
  const evidence = {
    listTraceObjects: vi.fn(
      async (_principal: AuthenticatedPrincipal, subjectIds: string[], objectIds: string[]) => {
        const subjects = new Set(subjectIds);
        const objects = new Set(objectIds);
        return {
          records: records.filter(
            (record) =>
              objects.has(record.id) ||
              (record.linkedRequirementId !== null && subjects.has(record.linkedRequirementId)) ||
              (record.linkedWorkItemId !== null && subjects.has(record.linkedWorkItemId)),
          ),
          bundles: bundles.filter(
            (bundle) =>
              objects.has(bundle.id) ||
              (bundle.linkedRequirementId !== null && subjects.has(bundle.linkedRequirementId)) ||
              (bundle.linkedWorkItemId !== null && subjects.has(bundle.linkedWorkItemId)),
          ),
        };
      },
    ),
    listBundleRevisions: vi.fn().mockResolvedValue(bundleRevisions),
    listVerifications: vi.fn(
      async (
        _principal: AuthenticatedPrincipal,
        objectType: 'EvidenceRecord' | 'EvidenceBundleRevision',
        objectId: string,
      ) =>
        verificationEvents.filter(
          (event) => event.evidenceObjectType === objectType && event.evidenceObjectId === objectId,
        ),
    ),
  } as unknown as EvidenceService;
  const directory = {
    peopleByIds: vi.fn(async (_principal: AuthenticatedPrincipal, ids: string[]) => {
      const selected = new Set(ids);
      return peopleData.filter((person) => selected.has(person.id));
    }),
  } as unknown as DirectoryService;
  const decisions = {
    resolvePinnedRevision: vi.fn(
      async (_principal: AuthenticatedPrincipal, rootId: string, revisionId: string) =>
        rootId === decisionId && revisionId === decisionRevisionId
          ? { decision, revision: decisionRevision }
          : null,
    ),
  } as unknown as DecisionsService;
  const risks = {
    resolvePinnedRevision: vi.fn(
      async (_principal: AuthenticatedPrincipal, rootId: string, revisionId: string) =>
        rootId === riskId && revisionId === riskRevisionId
          ? { risk, revision: riskRevision }
          : null,
    ),
  } as unknown as RisksService;
  const store = {
    captureReport: vi.fn().mockResolvedValue({ id: uuid(80) } as TraceabilityReport),
    listReports: vi.fn().mockResolvedValue([]),
    getReport: vi.fn().mockResolvedValue(null),
    getArtifact: vi.fn().mockResolvedValue(null),
  } as unknown as TraceabilityStore;
  const renderers = {
    csv: vi.fn(options.renderCsv ?? (() => new Uint8Array([1, 2]))),
    xlsx: vi.fn(options.renderXlsx ?? (() => new Uint8Array([3, 4]))),
  } satisfies TraceabilityRenderers;
  return {
    service: new TraceabilityService(
      policy,
      programs,
      tailoring,
      work,
      relationships,
      evidence,
      directory,
      decisions,
      risks,
      store,
      renderers,
    ),
    policy,
    programs,
    tailoring,
    work,
    relationships,
    evidence,
    directory,
    decisions,
    risks,
    store,
    renderers,
  };
}

describe('traceability service', () => {
  it('renders the complete authoritative chain with exact pins and no gaps', async () => {
    const fixture = setup();

    const trace = await fixture.service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace).toMatchObject({
      requirement: {
        sourceRequirementId: requirementId,
        sourceLocator: 'page 8; section 1.1; paragraph=a',
      },
      owners: [{ accountableOwnerPersonId: ownerId, accountableOwnerName: 'Synthetic Owner' }],
      actions: [{ workItemId: actionId, pinnedVersion: 3, currentVersion: 3, pinCurrent: true }],
      methods: [{ workItemId: methodId, pinnedVersion: 2, currentVersion: 2, pinCurrent: true }],
      results: [{ workItemId: methodId, state: 'VERIFIED', verifiedAt: timestamp }],
      evidence: [
        {
          evidenceObjectId: evidenceRecordId,
          contentSha256: 'a'.repeat(64),
          latestVerificationOutcome: 'VERIFIED',
          supported: true,
        },
      ],
      decisions: [{ decisionId, revisionId: decisionRevisionId, selectedOption: 'Route A' }],
      risks: [{ riskId, revisionId: riskRevisionId, state: 'MITIGATING', score: 12 }],
      gaps: [],
    });
    expect(fixture.tailoring.matrix).toHaveBeenCalledTimes(1);
    expect(fixture.work.listByIds).toHaveBeenCalledWith(principal, projectId, [actionId, methodId]);
    expect(fixture.work.getVersionSnapshots).toHaveBeenCalledWith(principal, [
      { workItemId: actionId, version: 3 },
      { workItemId: methodId, version: 2 },
    ]);
    expect(fixture.decisions.resolvePinnedRevision).toHaveBeenCalledWith(
      principal,
      decisionId,
      decisionRevisionId,
    );
  });

  it('derives owner, method, and evidence gaps without inventing a result gap', async () => {
    const { service } = setup({ relationships: [], workItems: [], records: [] });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.gaps).toEqual(['MISSING_OWNER', 'MISSING_METHOD', 'MISSING_EVIDENCE']);
    expect(trace.results).toEqual([]);
  });

  it('ignores relationships to work items outside the requested project', async () => {
    const outsideActionId = uuid(24);
    const outsideMethodId = uuid(25);
    const fixture = setup({
      relationships: [
        relationship(
          uuid(26),
          'IMPLEMENTS',
          { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
          {
            objectType: 'WorkItem',
            objectId: outsideActionId,
            revision: { kind: 'WORK_ITEM_VERSION', version: 1 },
          },
        ),
        relationship(
          uuid(27),
          'VERIFIES',
          {
            objectType: 'WorkItem',
            objectId: outsideMethodId,
            revision: { kind: 'WORK_ITEM_VERSION', version: 1 },
          },
          { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
        ),
      ],
      workItems: [],
      workItemVersionSnapshots: [],
      records: [],
    });

    const trace = await fixture.service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.actions).toEqual([]);
    expect(trace.methods).toEqual([]);
    expect(trace.gaps).toEqual(['MISSING_OWNER', 'MISSING_METHOD', 'MISSING_EVIDENCE']);
    expect(fixture.work.getVersionSnapshots).not.toHaveBeenCalled();
  });

  it('flags a missing result when a current verification method has not reached VERIFIED', async () => {
    const { service } = setup({
      relationships: [verification],
      workItems: [workItem(methodId, { state: 'IN_REVIEW' })],
      records: [],
    });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.gaps).toEqual(['MISSING_OWNER', 'MISSING_RESULT', 'MISSING_EVIDENCE']);
  });

  it('never derives execution gaps for a NOT_APPLICABLE requirement', async () => {
    const row = matrixRow({ applicability: 'NOT_APPLICABLE' });
    const { service } = setup({ rows: [row], relationships: [], workItems: [], records: [] });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.applicability.value).toBe('NOT_APPLICABLE');
    expect(trace.gaps).toEqual([]);
  });

  it('keeps stale work and evidence visible without treating them as complete', async () => {
    const staleImplementation = {
      ...implementation,
      target: {
        ...implementation.target,
        revision: { kind: 'WORK_ITEM_VERSION' as const, version: 2 },
      },
    };
    const staleVerification = {
      ...verification,
      source: {
        ...verification.source,
        revision: { kind: 'WORK_ITEM_VERSION' as const, version: 1 },
      },
    };
    const action = workItem(actionId);
    const method = workItem(methodId);
    const { service } = setup({
      relationships: [staleImplementation, staleVerification, evidenceLink],
      workItems: [action, method],
      workItemVersionSnapshots: [
        versionSnapshot(action, { version: 2 }),
        versionSnapshot(method, { version: 1 }),
      ],
    });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.actions[0]?.pinCurrent).toBe(false);
    expect(trace.methods[0]?.pinCurrent).toBe(false);
    expect(trace.evidence[0]?.supported).toBe(true);
    expect(trace.gaps).toEqual(['MISSING_OWNER', 'MISSING_METHOD', 'MISSING_EVIDENCE']);
  });

  it('renders stale WorkItem pins from their historical snapshots, never live content', async () => {
    const historicalOwnerId = uuid(23);
    const liveAction = workItem(actionId, {
      version: 4,
      title: 'Current implementation title',
      state: 'COMPLETE',
      accountableOwnerPersonId: ownerId,
    });
    const liveMethod = workItem(methodId, {
      version: 3,
      type: 'TASK',
      description: 'Current verification description.',
      acceptanceCriteria: 'Current verification criteria.',
    });
    const pinnedImplementation = {
      ...implementation,
      target: {
        ...implementation.target,
        revision: { kind: 'WORK_ITEM_VERSION' as const, version: 3 },
      },
    };
    const pinnedVerification = {
      ...verification,
      source: {
        ...verification.source,
        revision: { kind: 'WORK_ITEM_VERSION' as const, version: 2 },
      },
    };
    const { service } = setup({
      relationships: [pinnedImplementation, pinnedVerification],
      workItems: [liveAction, liveMethod],
      workItemVersionSnapshots: [
        versionSnapshot(liveAction, {
          version: 3,
          title: 'Historical implementation title',
          state: 'IN_PROGRESS',
          accountableOwnerPersonId: historicalOwnerId,
        }),
        versionSnapshot(liveMethod, {
          version: 2,
          type: 'TEST_ACTIVITY',
          description: 'Historical verification description.',
          acceptanceCriteria: 'Historical verification criteria.',
        }),
      ],
      people: [
        { id: ownerId, displayName: 'Current Owner' },
        { id: historicalOwnerId, displayName: 'Historical Owner' },
      ],
    });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.actions[0]).toMatchObject({
      pinnedVersion: 3,
      currentVersion: 4,
      title: 'Historical implementation title',
      state: 'IN_PROGRESS',
      pinCurrent: false,
    });
    expect(trace.owners[0]).toMatchObject({
      accountableOwnerPersonId: historicalOwnerId,
      accountableOwnerName: 'Historical Owner',
    });
    expect(trace.methods[0]).toMatchObject({
      pinnedVersion: 2,
      currentVersion: 3,
      type: 'TEST_ACTIVITY',
      description: 'Historical verification description.',
      acceptanceCriteria: 'Historical verification criteria.',
      pinCurrent: false,
    });
  });

  it('fails closed when an authoritative pinned WorkItem snapshot is missing', async () => {
    const { service } = setup({ workItemVersionSnapshots: [] });

    await expect(
      service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      }),
    ).rejects.toMatchObject({ code: 'WORK_ITEM_SNAPSHOT_INTEGRITY' });
  });

  it.each(['FAILED', 'RETRACTED'] as const)(
    'keeps latest %s evidence visible and leaves MISSING_EVIDENCE open',
    async (outcome) => {
      const { service } = setup({
        verificationEvents: [verificationEvent('EvidenceRecord', evidenceRecordId, outcome)],
      });

      const trace = await service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      });

      expect(trace.evidence[0]).toMatchObject({
        latestVerificationOutcome: outcome,
        supported: false,
      });
      expect(trace.gaps).toEqual(['MISSING_EVIDENCE']);
    },
  );

  it('accepts a verified direct evidence subject link without manufacturing a relationship', async () => {
    const directRecord = { ...evidenceRecord, linkedRequirementId: requirementId };
    const { service } = setup({
      relationships: [implementation, verification],
      records: [directRecord],
    });

    const trace = await service.getRequirementTrace(principal, {
      projectId,
      requirementSetId,
      sourceRequirementId: requirementId,
    });

    expect(trace.evidence).toEqual([
      expect.objectContaining({
        relationshipId: null,
        evidenceObjectId: evidenceRecordId,
        supported: true,
      }),
    ]);
    expect(trace.gaps).toEqual([]);
  });

  it('fails closed when one bundle resolves through conflicting active revision pins', async () => {
    const secondRevisionId = uuid(33);
    const first = relationship(
      uuid(55),
      'EVIDENCE_FOR',
      {
        objectType: 'EvidenceBundle',
        objectId: evidenceBundleId,
        revision: { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId: evidenceBundleRevisionId },
      },
      { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
    );
    const second = relationship(
      uuid(56),
      'EVIDENCE_FOR',
      {
        objectType: 'EvidenceBundle',
        objectId: evidenceBundleId,
        revision: { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId: secondRevisionId },
      },
      { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
    );
    const { service } = setup({
      relationships: [first, second],
      bundles: [evidenceBundle],
      records: [],
    });

    await expect(
      service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it.each([
    ['implementation relationships', 'IMPLEMENTS'] as const,
    ['verification relationships', 'VERIFIES'] as const,
    ['evidence objects', 'EVIDENCE_FOR'] as const,
    ['decision and risk links', 'AFFECTS'] as const,
  ])('rejects more than 50 %s instead of truncating', async (_subject, type) => {
    const relationships = Array.from({ length: 51 }, (_, index) => {
      const objectId = uuid(1_000 + index);
      if (type === 'IMPLEMENTS') {
        return relationship(
          uuid(2_000 + index),
          type,
          { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
          { objectType: 'WorkItem', objectId, revision: { kind: 'WORK_ITEM_VERSION', version: 1 } },
        );
      }
      if (type === 'VERIFIES') {
        return relationship(
          uuid(2_000 + index),
          type,
          { objectType: 'WorkItem', objectId, revision: { kind: 'WORK_ITEM_VERSION', version: 1 } },
          { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
        );
      }
      if (type === 'EVIDENCE_FOR') {
        return relationship(
          uuid(2_000 + index),
          type,
          { objectType: 'EvidenceRecord', objectId, revision: null },
          { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
        );
      }
      return relationship(
        uuid(2_000 + index),
        type,
        {
          objectType: 'Risk',
          objectId,
          revision: { kind: 'RISK_REVISION', revisionId: uuid(3_000 + index) },
        },
        { objectType: 'SourceRequirement', objectId: requirementId, revision: null },
      );
    });
    const workItems =
      type === 'IMPLEMENTS' || type === 'VERIFIES'
        ? relationships.map((item, index) =>
            workItem(
              item.source.objectType === 'WorkItem' ? item.source.objectId : item.target.objectId,
              {
                displayId: `WORK-${(index + 10).toString().padStart(6, '0')}`,
                version: 1,
                state: 'IN_REVIEW',
              },
            ),
          )
        : [];
    const records =
      type === 'EVIDENCE_FOR'
        ? relationships.map((item) => ({ ...evidenceRecord, id: item.source.objectId }))
        : [];
    const { service } = setup({ relationships, workItems, records });

    await expect(
      service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      }),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
  });

  it('denies before any scope service is called', async () => {
    const fixture = setup({ allow: false });

    await expect(
      fixture.service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(fixture.programs.assertProjectInOrganization).not.toHaveBeenCalled();
    expect(fixture.tailoring.matrix).not.toHaveBeenCalled();
  });

  it('rejects an oversized requirement set before loading cross-module trace data', async () => {
    const fixture = setup({
      rows: Array.from({ length: 501 }, (_, index) =>
        matrixRow({
          id: uuid(4_000 + index),
          ordinal: index,
          sourceTag: `SYN-${index}`,
        }),
      ),
    });

    await expect(
      fixture.service.getRequirementTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
      }),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
    expect(fixture.relationships.listForEndpoints).not.toHaveBeenCalled();
  });

  it('captures one ordered immutable snapshot with an exact gap summary', async () => {
    const secondRequirementId = uuid(11);
    const fixture = setup({
      rows: [
        matrixRow({ id: requirementId, ordinal: 2, sourceTag: 'SYN-2' }),
        matrixRow({ id: secondRequirementId, ordinal: 1, sourceTag: 'SYN-1' }),
      ],
      relationships: [],
      workItems: [],
      records: [],
    });

    await fixture.service.captureReport(principal, { projectId, requirementSetId });

    expect(fixture.tailoring.matrix).toHaveBeenCalledTimes(1);
    expect(fixture.renderers.csv).toHaveBeenCalledTimes(1);
    const capture = vi.mocked(fixture.store.captureReport).mock.calls[0]?.[0];
    expect(capture?.snapshot.rows.map((row) => row.requirement.sourceRequirementId)).toEqual([
      secondRequirementId,
      requirementId,
    ]);
    expect(capture?.snapshot.gapSummary.byCode.MISSING_OWNER).toEqual({
      count: 2,
      requirementIds: [secondRequirementId, requirementId],
    });
    expect(capture).toMatchObject({
      organizationId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      csvBytes: new Uint8Array([1, 2]),
      xlsxBytes: new Uint8Array([3, 4]),
    });
  });

  it('writes nothing when an artifact renderer fails', async () => {
    const fixture = setup({
      renderCsv: () => {
        throw new Error('synthetic renderer failure');
      },
    });

    await expect(
      fixture.service.captureReport(principal, { projectId, requirementSetId }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(fixture.renderers.xlsx).not.toHaveBeenCalled();
    expect(fixture.store.captureReport).not.toHaveBeenCalled();
  });
});
