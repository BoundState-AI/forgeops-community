// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  RequirementTraceSchema,
  TRACE_GAP_CODES,
  TRACE_LIMITS,
  TraceabilityGapSummarySchema,
  TraceabilityReportSnapshotV1Schema,
  type AuthenticatedPrincipal,
  type Decision,
  type DecisionRevision,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceRecord,
  type EvidenceVerificationEvent,
  type MatrixRow,
  type RelationshipListItem,
  type RequirementTrace,
  type Risk,
  type RiskRevision,
  type TraceGapCode,
  type TraceRequest,
  type TraceabilityGapSummary,
  type TraceabilityReport,
  type TraceabilityReportArtifactFormat,
  type TraceabilityReportListItem,
  type TraceabilityScope,
  type WorkItem,
  type WorkItemDetail,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DecisionsService } from '../decisions/decisions.service';
import { DirectoryService } from '../directory/directory.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { RisksService } from '../risks/risks.service';
import { TailoringService } from '../tailoring/tailoring.service';
import { WorkService } from '../work/work.service';
import type { WorkItemVersionSnapshot } from '../work/work.store';
import { TRACEABILITY_RENDERERS, type TraceabilityRenderers } from './traceability-renderers';
import {
  TRACEABILITY_STORE,
  type TraceabilityArtifactDownload,
  type TraceabilityStore,
} from './traceability.store';

interface TraceScopeData {
  matrixRows: MatrixRow[];
  relationships: RelationshipListItem[];
  workItems: WorkItem[];
  workItemVersionSnapshots: WorkItemVersionSnapshot[];
  evidenceRecords: EvidenceRecord[];
  evidenceBundles: EvidenceBundle[];
  people: Array<{ id: string; displayName: string }>;
}

interface TraceCaches {
  workDetails: Map<string, Promise<WorkItemDetail>>;
  bundleRevisions: Map<string, Promise<EvidenceBundleRevision[]>>;
  verifications: Map<string, Promise<EvidenceVerificationEvent[]>>;
  decisions: Map<string, Promise<{ decision: Decision; revision: DecisionRevision } | null>>;
  risks: Map<string, Promise<{ risk: Risk; revision: RiskRevision } | null>>;
}

interface EvidenceCandidate {
  objectType: 'EvidenceRecord' | 'EvidenceBundle';
  objectId: string;
  relationshipId: string | null;
  bundleRevisionId: string | null;
  supportsCurrentScope: boolean;
  sortTime: string;
  sortId: string;
}

function compareText(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

function compareRelationships(left: RelationshipListItem, right: RelationshipListItem): number {
  return compareText(left.createdAt, right.createdAt) || compareText(left.id, right.id);
}

function compareMatrixRows(left: MatrixRow, right: MatrixRow): number {
  return (
    left.requirement.ordinal - right.requirement.ordinal ||
    compareText(left.requirement.sourceTag, right.requirement.sourceTag) ||
    compareText(left.requirement.id, right.requirement.id)
  );
}

function formatSourceLocator(row: MatrixRow): string {
  const locator = row.requirement.locator;
  const parts: string[] = [];
  if (locator.page !== null) parts.push(`page ${locator.page}`);
  if (locator.section !== null) parts.push(`section ${locator.section}`);
  for (const key of Object.keys(locator.additional).sort()) {
    parts.push(`${key}=${locator.additional[key] ?? ''}`);
  }
  return parts.length > 0 ? parts.join('; ') : `requirement ${row.requirement.sourceTag}`;
}

function latestVerification(events: EvidenceVerificationEvent[]): EvidenceVerificationEvent | null {
  return (
    [...events]
      .sort(
        (left, right) =>
          compareText(left.verifiedAt, right.verifiedAt) || compareText(left.id, right.id),
      )
      .at(-1) ?? null
  );
}

function latestBundleRevision(revisions: EvidenceBundleRevision[]): EvidenceBundleRevision | null {
  return (
    [...revisions]
      .sort(
        (left, right) =>
          left.revisionNumber - right.revisionNumber || compareText(left.id, right.id),
      )
      .at(-1) ?? null
  );
}

function orderedGaps(gaps: TraceGapCode[]): TraceGapCode[] {
  return [...gaps].sort(
    (left, right) => TRACE_GAP_CODES.indexOf(left) - TRACE_GAP_CODES.indexOf(right),
  );
}

function gapSummary(traces: RequirementTrace[]): TraceabilityGapSummary {
  const byCode = Object.fromEntries(
    TRACE_GAP_CODES.map((code) => {
      const requirementIds = traces
        .filter((trace) => trace.gaps.includes(code))
        .map((trace) => trace.requirement.sourceRequirementId);
      return [code, { count: requirementIds.length, requirementIds }];
    }),
  );
  return TraceabilityGapSummarySchema.parse({ totalRequirements: traces.length, byCode });
}

function emptyCaches(): TraceCaches {
  return {
    workDetails: new Map(),
    bundleRevisions: new Map(),
    verifications: new Map(),
    decisions: new Map(),
    risks: new Map(),
  };
}

function chunked<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
    chunks.push(items.slice(index, index + TRACE_LIMITS.MAX_BULK_ENDPOINTS));
  }
  return chunks;
}

function relationshipIdentity(relationship: RelationshipListItem): string {
  return [
    relationship.id,
    relationship.type,
    relationship.source.objectType,
    relationship.source.objectId,
    relationship.target.objectType,
    relationship.target.objectId,
  ].join(':');
}

@Injectable()
export class TraceabilityService {
  constructor(
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(ProgramsService) private readonly programs: ProgramsService,
    @Inject(TailoringService) private readonly tailoring: TailoringService,
    @Inject(WorkService) private readonly work: WorkService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
    @Inject(EvidenceService) private readonly evidence: EvidenceService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(DecisionsService) private readonly decisions: DecisionsService,
    @Inject(RisksService) private readonly risks: RisksService,
    @Inject(TRACEABILITY_STORE) private readonly store: TraceabilityStore,
    @Inject(TRACEABILITY_RENDERERS) private readonly renderers: TraceabilityRenderers,
  ) {}

  async getRequirementTrace(
    principal: AuthenticatedPrincipal,
    request: TraceRequest,
  ): Promise<RequirementTrace> {
    this.authorize(principal, 'traceability.read');
    const matrixRows = await this.loadMatrix(principal, request);
    this.assertRowLimit(matrixRows.length, 'trace scope');
    const row = matrixRows.find(
      (candidate) => candidate.requirement.id === request.sourceRequirementId,
    );
    if (!row) {
      throw new ForgeOpsError('NOT_FOUND', 'The requirement is unavailable in this scope.');
    }
    const scope = await this.loadScope(principal, request, [row]);
    return this.buildTrace(principal, scope, row, emptyCaches());
  }

  async listGaps(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
  ): Promise<TraceabilityGapSummary> {
    this.authorize(principal, 'traceability.read');
    const matrixRows = await this.loadMatrix(principal, request);
    this.assertRowLimit(matrixRows.length, 'gap view');
    if (matrixRows.length === 0) return gapSummary([]);
    const scope = await this.loadScope(principal, request, matrixRows);
    return gapSummary(await this.buildAllTraces(principal, scope));
  }

  async captureReport(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
  ): Promise<TraceabilityReport> {
    this.authorize(principal, 'traceability.report.capture');
    const matrixRows = await this.loadMatrix(principal, request);
    if (matrixRows.length === 0) {
      throw new ForgeOpsError('BAD_REQUEST', 'The requirement set contains no requirements.');
    }
    this.assertRowLimit(matrixRows.length, 'report');
    const scope = await this.loadScope(principal, request, matrixRows);

    const traces = await this.buildAllTraces(principal, scope);
    const snapshot = TraceabilityReportSnapshotV1Schema.parse({
      schemaVersion: '1',
      capturedAt: new Date().toISOString(),
      capturedByPersonId: principal.personId,
      organizationId: principal.organizationId,
      projectId: request.projectId,
      requirementSetId: request.requirementSetId,
      rows: traces,
      gapSummary: gapSummary(traces),
    });

    let csvBytes: Uint8Array;
    let xlsxBytes: Uint8Array;
    try {
      csvBytes = this.renderers.csv(snapshot);
      xlsxBytes = this.renderers.xlsx(snapshot);
    } catch (error) {
      if (error instanceof ForgeOpsError) throw error;
      throw new ForgeOpsError('INTERNAL', 'The traceability artifacts could not be rendered.');
    }

    return this.store.captureReport({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      snapshot,
      csvBytes,
      xlsxBytes,
    });
  }

  async listReports(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
  ): Promise<TraceabilityReportListItem[]> {
    this.authorize(principal, 'traceability.read');
    await this.validateScope(principal, request);
    return this.store.listReports(
      principal.organizationId,
      request.projectId,
      request.requirementSetId,
    );
  }

  async getReport(
    principal: AuthenticatedPrincipal,
    reportId: string,
  ): Promise<TraceabilityReport> {
    this.authorize(principal, 'traceability.read');
    const report = await this.store.getReport(principal.organizationId, reportId);
    if (!report) throw new ForgeOpsError('NOT_FOUND', 'The traceability report is unavailable.');
    return report;
  }

  async getArtifact(
    principal: AuthenticatedPrincipal,
    reportId: string,
    format: TraceabilityReportArtifactFormat,
  ): Promise<TraceabilityArtifactDownload> {
    this.authorize(principal, 'traceability.report.export');
    const artifact = await this.store.getArtifact(principal.organizationId, reportId, format);
    if (!artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The traceability artifact is unavailable.');
    }
    return artifact;
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const decision = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'The action is not authorized.');
    }
  }

  private async validateScope(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
  ): Promise<MatrixRow[]> {
    await this.programs.assertProjectInOrganization(principal.organizationId, request.projectId);
    return this.tailoring.matrix(principal, request);
  }

  private async loadMatrix(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
  ): Promise<MatrixRow[]> {
    return [...(await this.validateScope(principal, request))].sort(compareMatrixRows);
  }

  private async loadScope(
    principal: AuthenticatedPrincipal,
    request: TraceabilityScope,
    matrixRows: MatrixRow[],
  ): Promise<TraceScopeData> {
    const requirementIds = matrixRows.map((row) => row.requirement.id);
    const requirementIdSet = new Set(requirementIds);
    const initialRelationships = await this.readRelationships(principal, requirementIds);
    const linkedWorkIds = new Set<string>();
    for (const relationship of initialRelationships) {
      if (
        relationship.effectiveState === 'ACTIVE' &&
        relationship.type === 'IMPLEMENTS' &&
        relationship.source.objectType === 'SourceRequirement' &&
        requirementIdSet.has(relationship.source.objectId) &&
        relationship.target.objectType === 'WorkItem'
      ) {
        linkedWorkIds.add(relationship.target.objectId);
      }
      if (
        relationship.effectiveState === 'ACTIVE' &&
        relationship.type === 'VERIFIES' &&
        relationship.source.objectType === 'WorkItem' &&
        relationship.target.objectType === 'SourceRequirement' &&
        requirementIdSet.has(relationship.target.objectId)
      ) {
        linkedWorkIds.add(relationship.source.objectId);
      }
    }

    const workIds = [...linkedWorkIds].sort(compareText);
    const workRelationships = await this.readRelationships(principal, workIds);
    const relationshipMap = new Map<string, RelationshipListItem>();
    for (const relationship of [...initialRelationships, ...workRelationships]) {
      if (relationship.effectiveState === 'ACTIVE') {
        relationshipMap.set(relationshipIdentity(relationship), relationship);
      }
    }
    const workItems = await this.readWorkItems(principal, request.projectId, workIds);
    const scopedWorkIds = new Set(workItems.map((workItem) => workItem.id));
    const relationships = [...relationshipMap.values()]
      .filter(
        (relationship) =>
          (relationship.source.objectType !== 'WorkItem' ||
            scopedWorkIds.has(relationship.source.objectId)) &&
          (relationship.target.objectType !== 'WorkItem' ||
            scopedWorkIds.has(relationship.target.objectId)),
      )
      .sort(compareRelationships);
    const workItemVersionSnapshots = await this.readWorkItemVersionSnapshots(
      principal,
      relationships.flatMap((relationship) => {
        if (
          relationship.type === 'IMPLEMENTS' &&
          relationship.source.objectType === 'SourceRequirement' &&
          requirementIdSet.has(relationship.source.objectId) &&
          relationship.target.objectType === 'WorkItem' &&
          relationship.target.revision?.kind === 'WORK_ITEM_VERSION'
        ) {
          return [
            {
              workItemId: relationship.target.objectId,
              version: relationship.target.revision.version,
            },
          ];
        }
        if (
          relationship.type === 'VERIFIES' &&
          relationship.source.objectType === 'WorkItem' &&
          relationship.source.revision?.kind === 'WORK_ITEM_VERSION' &&
          relationship.target.objectType === 'SourceRequirement' &&
          requirementIdSet.has(relationship.target.objectId)
        ) {
          return [
            {
              workItemId: relationship.source.objectId,
              version: relationship.source.revision.version,
            },
          ];
        }
        return [];
      }),
    );
    const evidenceObjectIds = relationships
      .filter(
        (relationship) =>
          relationship.type === 'EVIDENCE_FOR' &&
          (relationship.source.objectType === 'EvidenceRecord' ||
            relationship.source.objectType === 'EvidenceBundle'),
      )
      .map((relationship) => relationship.source.objectId);
    const { records: evidenceRecords, bundles: evidenceBundles } = await this.readEvidence(
      principal,
      [...requirementIds, ...workIds],
      evidenceObjectIds,
    );
    const people = await this.readPeople(
      principal,
      workItemVersionSnapshots.flatMap((snapshot) =>
        snapshot.accountableOwnerPersonId ? [snapshot.accountableOwnerPersonId] : [],
      ),
    );
    return {
      matrixRows,
      relationships,
      workItems,
      workItemVersionSnapshots,
      evidenceRecords,
      evidenceBundles,
      people,
    };
  }

  private async readRelationships(
    principal: AuthenticatedPrincipal,
    endpointIds: readonly string[],
  ): Promise<RelationshipListItem[]> {
    const relationshipMap = new Map<string, RelationshipListItem>();
    for (const endpointChunk of chunked([...new Set(endpointIds)])) {
      for (const relationship of await this.relationships.listForEndpoints(
        principal,
        endpointChunk,
      )) {
        relationshipMap.set(relationshipIdentity(relationship), relationship);
      }
    }
    return [...relationshipMap.values()];
  }

  private async readWorkItems(
    principal: AuthenticatedPrincipal,
    projectId: string,
    workItemIds: readonly string[],
  ): Promise<WorkItem[]> {
    const workById = new Map<string, WorkItem>();
    for (const workChunk of chunked([...new Set(workItemIds)])) {
      for (const workItem of await this.work.listByIds(principal, projectId, workChunk)) {
        workById.set(workItem.id, workItem);
      }
    }
    return [...workById.values()];
  }

  private async readWorkItemVersionSnapshots(
    principal: AuthenticatedPrincipal,
    refs: readonly { workItemId: string; version: number }[],
  ): Promise<WorkItemVersionSnapshot[]> {
    const snapshots = new Map<string, WorkItemVersionSnapshot>();
    const distinctRefs = Array.from(
      new Map(refs.map((ref) => [`${ref.workItemId}:${ref.version}`, ref] as const)).values(),
    );
    for (const refChunk of chunked(distinctRefs)) {
      for (const snapshot of await this.work.getVersionSnapshots(principal, refChunk)) {
        snapshots.set(`${snapshot.workItemId}:${snapshot.version}`, snapshot);
      }
    }
    return [...snapshots.values()];
  }

  private async readEvidence(
    principal: AuthenticatedPrincipal,
    subjectIds: readonly string[],
    evidenceObjectIds: readonly string[],
  ): Promise<{ records: EvidenceRecord[]; bundles: EvidenceBundle[] }> {
    const records = new Map<string, EvidenceRecord>();
    const bundles = new Map<string, EvidenceBundle>();
    for (const subjectChunk of chunked([...new Set(subjectIds)])) {
      const result = await this.evidence.listTraceObjects(principal, subjectChunk, []);
      for (const record of result.records) records.set(record.id, record);
      for (const bundle of result.bundles) bundles.set(bundle.id, bundle);
    }
    for (const evidenceChunk of chunked([...new Set(evidenceObjectIds)])) {
      const result = await this.evidence.listTraceObjects(principal, [], evidenceChunk);
      for (const record of result.records) records.set(record.id, record);
      for (const bundle of result.bundles) bundles.set(bundle.id, bundle);
    }
    return { records: [...records.values()], bundles: [...bundles.values()] };
  }

  private async readPeople(
    principal: AuthenticatedPrincipal,
    personIds: readonly string[],
  ): Promise<Array<{ id: string; displayName: string }>> {
    const people = new Map<string, { id: string; displayName: string }>();
    for (const personChunk of chunked([...new Set(personIds)])) {
      for (const person of await this.directory.peopleByIds(principal, personChunk)) {
        people.set(person.id, person);
      }
    }
    return [...people.values()];
  }

  private async buildAllTraces(
    principal: AuthenticatedPrincipal,
    scope: TraceScopeData,
  ): Promise<RequirementTrace[]> {
    const caches = emptyCaches();
    const traces: RequirementTrace[] = [];
    for (const row of scope.matrixRows) {
      traces.push(await this.buildTrace(principal, scope, row, caches));
    }
    return traces;
  }

  private async buildTrace(
    principal: AuthenticatedPrincipal,
    scope: TraceScopeData,
    row: MatrixRow,
    caches: TraceCaches,
  ): Promise<RequirementTrace> {
    const requirementId = row.requirement.id;
    const implementationRelationships = scope.relationships.filter(
      (relationship) =>
        relationship.type === 'IMPLEMENTS' &&
        relationship.source.objectType === 'SourceRequirement' &&
        relationship.source.objectId === requirementId &&
        relationship.target.objectType === 'WorkItem',
    );
    const verificationRelationships = scope.relationships.filter(
      (relationship) =>
        relationship.type === 'VERIFIES' &&
        relationship.source.objectType === 'WorkItem' &&
        relationship.target.objectType === 'SourceRequirement' &&
        relationship.target.objectId === requirementId,
    );
    this.assertTraceLimit(
      implementationRelationships.length,
      TRACE_LIMITS.MAX_IMPL_PER_REQ,
      'implementation relationships',
    );
    this.assertTraceLimit(
      verificationRelationships.length,
      TRACE_LIMITS.MAX_VERIF_PER_REQ,
      'verification relationships',
    );

    const workById = new Map(scope.workItems.map((workItem) => [workItem.id, workItem]));
    const snapshotByRef = new Map(
      scope.workItemVersionSnapshots.map((snapshot) => [
        `${snapshot.workItemId}:${snapshot.version}`,
        snapshot,
      ]),
    );
    const personById = new Map(scope.people.map((person) => [person.id, person]));
    const actions: RequirementTrace['actions'] = [];
    const owners: RequirementTrace['owners'] = [];
    const methods: RequirementTrace['methods'] = [];
    const results: RequirementTrace['results'] = [];
    const linkedWorkIds = new Set<string>();
    const currentWorkIds = new Set<string>();

    for (const relationship of implementationRelationships) {
      const revision = relationship.target.revision;
      if (!revision || revision.kind !== 'WORK_ITEM_VERSION') {
        throw new ForgeOpsError('INTERNAL', 'An implementation relationship has no work pin.');
      }
      const workItem = workById.get(relationship.target.objectId);
      if (!workItem) {
        throw new ForgeOpsError('INTERNAL', 'An implementation work item is outside the scope.');
      }
      const snapshot = snapshotByRef.get(`${workItem.id}:${revision.version}`);
      if (!snapshot) {
        throw new ForgeOpsError(
          'WORK_ITEM_SNAPSHOT_INTEGRITY',
          'Pinned work item snapshot is unavailable.',
        );
      }
      const pinCurrent = revision.version === workItem.version;
      linkedWorkIds.add(workItem.id);
      if (pinCurrent) currentWorkIds.add(workItem.id);
      actions.push({
        relationshipId: relationship.id,
        workItemId: workItem.id,
        displayId: snapshot.displayId,
        pinnedVersion: revision.version,
        currentVersion: workItem.version,
        title: snapshot.title,
        state: snapshot.state,
        pinCurrent,
      });
      owners.push({
        workItemId: workItem.id,
        displayId: snapshot.displayId,
        accountableOwnerPersonId: snapshot.accountableOwnerPersonId,
        accountableOwnerName: snapshot.accountableOwnerPersonId
          ? (personById.get(snapshot.accountableOwnerPersonId)?.displayName ?? null)
          : null,
      });
    }

    for (const relationship of verificationRelationships) {
      const revision = relationship.source.revision;
      if (!revision || revision.kind !== 'WORK_ITEM_VERSION') {
        throw new ForgeOpsError('INTERNAL', 'A verification relationship has no work pin.');
      }
      const workItem = workById.get(relationship.source.objectId);
      if (!workItem) {
        throw new ForgeOpsError('INTERNAL', 'A verification work item is outside the scope.');
      }
      const snapshot = snapshotByRef.get(`${workItem.id}:${revision.version}`);
      if (!snapshot) {
        throw new ForgeOpsError(
          'WORK_ITEM_SNAPSHOT_INTEGRITY',
          'Pinned work item snapshot is unavailable.',
        );
      }
      const pinCurrent = revision.version === workItem.version;
      linkedWorkIds.add(workItem.id);
      if (pinCurrent) currentWorkIds.add(workItem.id);
      methods.push({
        relationshipId: relationship.id,
        workItemId: workItem.id,
        displayId: snapshot.displayId,
        pinnedVersion: revision.version,
        currentVersion: workItem.version,
        type: snapshot.type,
        description: snapshot.description,
        acceptanceCriteria: snapshot.acceptanceCriteria,
        pinCurrent,
      });
      if (pinCurrent && workItem.state === 'VERIFIED') {
        const detail = await this.workDetail(principal, workItem.id, caches);
        const verifiedAt = [...detail.transitions]
          .filter((transition) => transition.toState === 'VERIFIED')
          .sort(
            (left, right) =>
              compareText(left.occurredAt, right.occurredAt) || compareText(left.id, right.id),
          )
          .at(-1)?.occurredAt;
        results.push({
          workItemId: workItem.id,
          displayId: snapshot.displayId,
          state: workItem.state,
          verifiedAt: verifiedAt ?? null,
        });
      }
    }

    const evidenceResult = await this.resolveEvidence(
      principal,
      scope,
      row.requirement.id,
      linkedWorkIds,
      currentWorkIds,
      caches,
    );
    const governance = await this.resolveGovernance(
      principal,
      scope.relationships,
      row.requirement.id,
      linkedWorkIds,
      caches,
    );
    const applicability =
      row.assessment?.applicability ?? row.requirementStatus.applicability.value;
    const gaps: TraceGapCode[] = [];
    if (applicability === 'APPLICABLE') {
      const currentActions = actions.filter((action) => action.pinCurrent);
      if (
        currentActions.length === 0 ||
        currentActions.some(
          (action) =>
            !owners.find((owner) => owner.workItemId === action.workItemId)
              ?.accountableOwnerPersonId,
        )
      ) {
        gaps.push('MISSING_OWNER');
      }
      const currentMethods = methods.filter((method) => method.pinCurrent);
      if (currentMethods.length === 0) gaps.push('MISSING_METHOD');
      if (currentMethods.length > 0 && results.length === 0) gaps.push('MISSING_RESULT');
      if (!evidenceResult.hasSupportedCurrentEvidence) gaps.push('MISSING_EVIDENCE');
    }

    return RequirementTraceSchema.parse({
      requirement: {
        sourceOrdinal: row.requirement.ordinal,
        sourceRequirementId: row.requirement.id,
        sourceTag: row.requirement.sourceTag,
        sourceLocator: formatSourceLocator(row),
        verbatimText: row.requirement.verbatimText,
        documentRevisionId: row.requirement.documentRevisionId,
      },
      interpretation: {
        assessmentId: row.assessment?.id ?? null,
        rationale: row.assessment?.rationale ?? null,
        tailoringCodeId: row.assessment?.code ?? null,
        tailoringCodeLabel: row.assessmentCode?.label ?? null,
        tailoringCodeDefinition: row.assessmentCode?.definition ?? null,
      },
      applicability: {
        value: applicability,
        assessmentId: row.assessment?.id ?? row.requirementStatus.applicability.assessmentId,
        approverPersonId:
          row.assessment?.adjudicatedByPersonId ??
          row.requirementStatus.applicability.approverPersonId,
      },
      owners,
      actions,
      methods,
      results,
      evidence: evidenceResult.evidence,
      decisions: governance.decisions,
      risks: governance.risks,
      gaps: orderedGaps(gaps),
    });
  }

  private async resolveEvidence(
    principal: AuthenticatedPrincipal,
    scope: TraceScopeData,
    requirementId: string,
    linkedWorkIds: Set<string>,
    currentWorkIds: Set<string>,
    caches: TraceCaches,
  ): Promise<{
    evidence: RequirementTrace['evidence'];
    hasSupportedCurrentEvidence: boolean;
  }> {
    const candidates = new Map<string, EvidenceCandidate>();
    const relationshipCandidates = scope.relationships.filter(
      (relationship) =>
        relationship.type === 'EVIDENCE_FOR' &&
        (relationship.source.objectType === 'EvidenceRecord' ||
          relationship.source.objectType === 'EvidenceBundle') &&
        ((relationship.target.objectType === 'SourceRequirement' &&
          relationship.target.objectId === requirementId) ||
          (relationship.target.objectType === 'WorkItem' &&
            linkedWorkIds.has(relationship.target.objectId))),
    );
    for (const relationship of relationshipCandidates) {
      const objectType = relationship.source.objectType;
      if (objectType !== 'EvidenceRecord' && objectType !== 'EvidenceBundle') {
        throw new ForgeOpsError('INTERNAL', 'An evidence relationship has an invalid source.');
      }
      const key = `${objectType}:${relationship.source.objectId}`;
      const bundleRevisionId =
        objectType === 'EvidenceBundle' &&
        relationship.source.revision?.kind === 'EVIDENCE_BUNDLE_REV'
          ? relationship.source.revision.bundleRevisionId
          : null;
      if (objectType === 'EvidenceBundle' && bundleRevisionId === null) {
        throw new ForgeOpsError('INTERNAL', 'An evidence bundle relationship has no revision pin.');
      }
      const supportsCurrentScope =
        relationship.target.objectType === 'SourceRequirement' ||
        currentWorkIds.has(relationship.target.objectId);
      const existing = candidates.get(key);
      if (existing) {
        if (
          objectType === 'EvidenceBundle' &&
          existing.bundleRevisionId !== null &&
          existing.bundleRevisionId !== bundleRevisionId
        ) {
          throw new ForgeOpsError(
            'INTERNAL',
            'One evidence bundle resolves through conflicting active revision pins.',
          );
        }
        existing.supportsCurrentScope ||= supportsCurrentScope;
        continue;
      }
      candidates.set(key, {
        objectType,
        objectId: relationship.source.objectId,
        relationshipId: relationship.id,
        bundleRevisionId,
        supportsCurrentScope,
        sortTime: relationship.createdAt,
        sortId: relationship.id,
      });
    }

    for (const record of [...scope.evidenceRecords].sort(
      (left, right) =>
        compareText(left.capturedAt, right.capturedAt) || compareText(left.id, right.id),
    )) {
      const linkedToRequirement = record.linkedRequirementId === requirementId;
      const linkedToWork =
        record.linkedWorkItemId !== null && linkedWorkIds.has(record.linkedWorkItemId);
      if (!linkedToRequirement && !linkedToWork) continue;
      const key = `EvidenceRecord:${record.id}`;
      const existing = candidates.get(key);
      const supportsCurrentScope =
        linkedToRequirement ||
        (record.linkedWorkItemId !== null && currentWorkIds.has(record.linkedWorkItemId));
      if (existing) {
        existing.supportsCurrentScope ||= supportsCurrentScope;
      } else {
        candidates.set(key, {
          objectType: 'EvidenceRecord',
          objectId: record.id,
          relationshipId: null,
          bundleRevisionId: null,
          supportsCurrentScope,
          sortTime: record.capturedAt,
          sortId: record.id,
        });
      }
    }

    for (const bundle of [...scope.evidenceBundles].sort((left, right) =>
      compareText(left.id, right.id),
    )) {
      const linkedToRequirement = bundle.linkedRequirementId === requirementId;
      const linkedToWork =
        bundle.linkedWorkItemId !== null && linkedWorkIds.has(bundle.linkedWorkItemId);
      if (!linkedToRequirement && !linkedToWork) continue;
      const key = `EvidenceBundle:${bundle.id}`;
      const existing = candidates.get(key);
      const supportsCurrentScope =
        linkedToRequirement ||
        (bundle.linkedWorkItemId !== null && currentWorkIds.has(bundle.linkedWorkItemId));
      if (existing) {
        existing.supportsCurrentScope ||= supportsCurrentScope;
      } else {
        candidates.set(key, {
          objectType: 'EvidenceBundle',
          objectId: bundle.id,
          relationshipId: null,
          bundleRevisionId: null,
          supportsCurrentScope,
          sortTime: '',
          sortId: bundle.id,
        });
      }
    }

    this.assertTraceLimit(candidates.size, TRACE_LIMITS.MAX_EVIDENCE_PER_REQ, 'evidence objects');
    const recordById = new Map(scope.evidenceRecords.map((record) => [record.id, record]));
    const bundleById = new Map(scope.evidenceBundles.map((bundle) => [bundle.id, bundle]));
    const orderedCandidates = [...candidates.values()].sort(
      (left, right) =>
        compareText(left.sortTime, right.sortTime) || compareText(left.sortId, right.sortId),
    );
    const evidence: RequirementTrace['evidence'] = [];
    let hasSupportedCurrentEvidence = false;
    for (const candidate of orderedCandidates) {
      if (candidate.objectType === 'EvidenceRecord') {
        const record = recordById.get(candidate.objectId);
        if (!record)
          throw new ForgeOpsError('INTERNAL', 'A linked evidence record is unavailable.');
        const verification = latestVerification(
          await this.verifications(principal, 'EvidenceRecord', record.id, caches),
        );
        const supported = verification?.outcome === 'VERIFIED';
        evidence.push({
          relationshipId: candidate.relationshipId,
          evidenceObjectType: 'EvidenceRecord',
          evidenceObjectId: record.id,
          bundleRevisionId: null,
          kind: record.kind,
          contentSha256: record.contentHash,
          latestVerificationOutcome: verification?.outcome ?? null,
          supported,
        });
        hasSupportedCurrentEvidence ||= supported && candidate.supportsCurrentScope;
        continue;
      }

      const bundle = bundleById.get(candidate.objectId);
      if (!bundle) throw new ForgeOpsError('INTERNAL', 'A linked evidence bundle is unavailable.');
      const revisions = await this.bundleRevisions(principal, bundle.id, caches);
      const revision = candidate.bundleRevisionId
        ? (revisions.find((item) => item.id === candidate.bundleRevisionId) ?? null)
        : latestBundleRevision(revisions);
      if (!revision) {
        throw new ForgeOpsError('INTERNAL', 'A linked evidence bundle revision is unavailable.');
      }
      const verification = latestVerification(
        await this.verifications(principal, 'EvidenceBundleRevision', revision.id, caches),
      );
      const supported =
        revision.completeness === 'COMPLETE' && verification?.outcome === 'VERIFIED';
      evidence.push({
        relationshipId: candidate.relationshipId,
        evidenceObjectType: 'EvidenceBundle',
        evidenceObjectId: bundle.id,
        bundleRevisionId: revision.id,
        kind: null,
        contentSha256: revision.manifestSha256,
        latestVerificationOutcome: verification?.outcome ?? null,
        supported,
      });
      hasSupportedCurrentEvidence ||= supported && candidate.supportsCurrentScope;
    }
    return { evidence, hasSupportedCurrentEvidence };
  }

  private async resolveGovernance(
    principal: AuthenticatedPrincipal,
    relationships: RelationshipListItem[],
    requirementId: string,
    linkedWorkIds: Set<string>,
    caches: TraceCaches,
  ): Promise<{
    decisions: RequirementTrace['decisions'];
    risks: RequirementTrace['risks'];
  }> {
    const candidates = relationships.filter(
      (relationship) =>
        relationship.type === 'AFFECTS' &&
        (relationship.source.objectType === 'Decision' ||
          relationship.source.objectType === 'Risk') &&
        ((relationship.target.objectType === 'SourceRequirement' &&
          relationship.target.objectId === requirementId) ||
          (relationship.target.objectType === 'WorkItem' &&
            linkedWorkIds.has(relationship.target.objectId))),
    );
    this.assertTraceLimit(
      candidates.length,
      TRACE_LIMITS.MAX_DECISION_RISK_LINKS_PER_REQ,
      'decision and risk links',
    );
    const decisions: RequirementTrace['decisions'] = [];
    const risks: RequirementTrace['risks'] = [];
    for (const relationship of candidates) {
      if (relationship.source.objectType === 'Decision') {
        const revision = relationship.source.revision;
        if (!revision || revision.kind !== 'DECISION_REVISION') {
          throw new ForgeOpsError('INTERNAL', 'A decision relationship has no revision pin.');
        }
        const resolved = await this.decisionRevision(
          principal,
          relationship.source.objectId,
          revision.revisionId,
          caches,
        );
        if (!resolved)
          throw new ForgeOpsError('INTERNAL', 'A pinned decision revision is unavailable.');
        decisions.push({
          relationshipId: relationship.id,
          decisionId: resolved.decision.id,
          revisionId: resolved.revision.id,
          displayId: resolved.decision.displayId,
          selectedOption: resolved.revision.selectedOption,
        });
      } else {
        const revision = relationship.source.revision;
        if (!revision || revision.kind !== 'RISK_REVISION') {
          throw new ForgeOpsError('INTERNAL', 'A risk relationship has no revision pin.');
        }
        const resolved = await this.riskRevision(
          principal,
          relationship.source.objectId,
          revision.revisionId,
          caches,
        );
        if (!resolved)
          throw new ForgeOpsError('INTERNAL', 'A pinned risk revision is unavailable.');
        risks.push({
          relationshipId: relationship.id,
          riskId: resolved.risk.id,
          revisionId: resolved.revision.id,
          displayId: resolved.risk.displayId,
          state: resolved.revision.state,
          score: resolved.revision.riskScore,
        });
      }
    }
    return { decisions, risks };
  }

  private assertTraceLimit(count: number, maximum: number, subject: string): void {
    if (count > maximum) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `The trace exceeds the ${maximum}-${subject} limit.`,
      );
    }
  }

  private assertRowLimit(count: number, subject: string): void {
    if (count > TRACE_LIMITS.MAX_ROWS_PER_REPORT) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `The ${subject} exceeds ${TRACE_LIMITS.MAX_ROWS_PER_REPORT} rows.`,
      );
    }
  }

  private workDetail(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    caches: TraceCaches,
  ): Promise<WorkItemDetail> {
    const cached = caches.workDetails.get(workItemId);
    if (cached) return cached;
    const pending = this.work.detail(principal, workItemId);
    caches.workDetails.set(workItemId, pending);
    return pending;
  }

  private bundleRevisions(
    principal: AuthenticatedPrincipal,
    bundleId: string,
    caches: TraceCaches,
  ): Promise<EvidenceBundleRevision[]> {
    const cached = caches.bundleRevisions.get(bundleId);
    if (cached) return cached;
    const pending = this.evidence.listBundleRevisions(principal, bundleId);
    caches.bundleRevisions.set(bundleId, pending);
    return pending;
  }

  private verifications(
    principal: AuthenticatedPrincipal,
    objectType: 'EvidenceRecord' | 'EvidenceBundleRevision',
    objectId: string,
    caches: TraceCaches,
  ): Promise<EvidenceVerificationEvent[]> {
    const key = `${objectType}:${objectId}`;
    const cached = caches.verifications.get(key);
    if (cached) return cached;
    const pending = this.evidence.listVerifications(principal, objectType, objectId);
    caches.verifications.set(key, pending);
    return pending;
  }

  private decisionRevision(
    principal: AuthenticatedPrincipal,
    decisionId: string,
    revisionId: string,
    caches: TraceCaches,
  ): Promise<{ decision: Decision; revision: DecisionRevision } | null> {
    const key = `${decisionId}:${revisionId}`;
    const cached = caches.decisions.get(key);
    if (cached) return cached;
    const pending = this.decisions.resolvePinnedRevision(principal, decisionId, revisionId);
    caches.decisions.set(key, pending);
    return pending;
  }

  private riskRevision(
    principal: AuthenticatedPrincipal,
    riskId: string,
    revisionId: string,
    caches: TraceCaches,
  ): Promise<{ risk: Risk; revision: RiskRevision } | null> {
    const key = `${riskId}:${revisionId}`;
    const cached = caches.risks.get(key);
    if (cached) return cached;
    const pending = this.risks.resolvePinnedRevision(principal, riskId, revisionId);
    caches.risks.set(key, pending);
    return pending;
  }
}
