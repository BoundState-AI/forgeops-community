// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  BaselineCaptureRequestSchema,
  BaselineImpactEvaluationRequestSchema,
  BaselineReproduceResultSchema,
  BaselineSnapshotV1Schema,
  baselineSnapshotCanonicalJson,
  type AuthenticatedPrincipal,
  type BaselineCaptureRequest,
  type BaselineDeltaEntry,
  type BaselineImpactBatch,
  type BaselineImpactItem,
  type BaselineListQuery,
  type BaselineReproduceResult,
  type BaselineSnapshotV1,
  type ConfigurationBaseline,
  type EvidenceBundle,
  type EvidenceRecord,
  type MatrixRow,
  type RelationshipEndpoint,
  type RelationshipListItem,
  type WorkItem,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { EvidenceService } from '../evidence/evidence.service';
import { PolicyService } from '../policy/policy.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { TailoringService } from '../tailoring/tailoring.service';
import { WorkService } from '../work/work.service';
import { BASELINES_STORE, type BaselineImpactInput, type BaselinesStore } from './baselines.store';

const MAX_BASELINE_MEMBERS = 500;
const IMPACT_OBJECT_TYPES = [
  'SourceRequirement',
  'WorkItem',
  'EvidenceRecord',
  'EvidenceBundle',
] as const;
const IMPACT_OBJECT_TYPE_SET = new Set<string>(IMPACT_OBJECT_TYPES);

interface ImpactEvaluation {
  items: BaselineImpactInput[];
  truncated: boolean;
  truncatedAtDepth: number | null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function compareSnapshots(
  stored: BaselineSnapshotV1,
  current: BaselineSnapshotV1,
): BaselineDeltaEntry[] {
  const delta: BaselineDeltaEntry[] = [];
  const compare = <T extends { [key: string]: unknown }>(
    objectType: BaselineDeltaEntry['objectType'],
    storedItems: readonly T[],
    currentItems: readonly T[],
    idOf: (item: T) => string,
  ) => {
    const currentById = new Map(currentItems.map((item) => [idOf(item), item]));
    for (const item of storedItems) {
      const id = idOf(item);
      const currentItem = currentById.get(id);
      if (!currentItem) {
        delta.push({
          objectType,
          objectId: id,
          reason: 'The captured object is no longer current.',
        });
      } else if (JSON.stringify(item) !== JSON.stringify(currentItem)) {
        delta.push({
          objectType,
          objectId: id,
          reason: 'The live state differs from the captured state.',
        });
      }
      currentById.delete(id);
    }
    for (const [id] of currentById) {
      delta.push({
        objectType,
        objectId: id,
        reason: 'A new object entered the live baseline scope.',
      });
    }
  };

  compare('SourceRequirement', stored.requirements, current.requirements, (item) =>
    String(item.sourceRequirementId),
  );
  compare('WorkItem', stored.actions, current.actions, (item) => String(item.workItemId));
  compare(
    'EvidenceRecord',
    stored.evidence.filter((item) => item.evidenceObjectType === 'EvidenceRecord'),
    current.evidence.filter((item) => item.evidenceObjectType === 'EvidenceRecord'),
    (item) => String(item.evidenceObjectId),
  );
  compare(
    'EvidenceBundle',
    stored.evidence.filter((item) => item.evidenceObjectType === 'EvidenceBundle'),
    current.evidence.filter((item) => item.evidenceObjectType === 'EvidenceBundle'),
    (item) => String(item.evidenceObjectId),
  );
  return delta;
}

function objectKey(endpoint: { objectType: string; objectId: string }): string {
  return `${endpoint.objectType}:${endpoint.objectId}`;
}

function deltaKindFor(entry: BaselineDeltaEntry): BaselineImpactInput['deltaKind'] {
  if (entry.objectType === 'EvidenceBundle') return 'EVIDENCE_SUPERSEDED';
  if (entry.objectType === 'WorkItem') return 'PIN_MOVED';
  return 'REVISION_RELEASED';
}

export function buildImpactEvaluation(
  delta: readonly BaselineDeltaEntry[],
  relationships: readonly RelationshipListItem[],
  maxDepth: number,
): ImpactEvaluation {
  const orderedDelta = [...delta].sort((left, right) =>
    `${left.objectType}|${left.objectId}`.localeCompare(`${right.objectType}|${right.objectId}`),
  );
  const items: BaselineImpactInput[] = [];
  const seen = new Set<string>();
  let truncatedAtDepth: number | null = null;

  for (const entry of orderedDelta) {
    const key = objectKey(entry);
    if (seen.has(key)) continue;
    if (items.length === MAX_BASELINE_MEMBERS) {
      truncatedAtDepth = 1;
      break;
    }
    seen.add(key);
    items.push({
      affectedObjectType: entry.objectType,
      affectedObjectId: entry.objectId,
      deltaKind: deltaKindFor(entry),
      depth: 1,
      reason: entry.reason,
    });
  }

  if (maxDepth === 1 || truncatedAtDepth !== null) {
    return { items, truncated: truncatedAtDepth !== null, truncatedAtDepth };
  }

  const adjacency = new Map<
    string,
    Map<string, { endpoint: RelationshipEndpoint; relationship: RelationshipListItem }>
  >();
  const addNeighbor = (
    from: RelationshipEndpoint,
    to: RelationshipEndpoint,
    relationship: RelationshipListItem,
  ) => {
    if (
      !IMPACT_OBJECT_TYPE_SET.has(from.objectType) ||
      !IMPACT_OBJECT_TYPE_SET.has(to.objectType)
    ) {
      return;
    }
    const fromKey = objectKey(from);
    const toKey = objectKey(to);
    const neighbors = adjacency.get(fromKey) ?? new Map();
    const prior = neighbors.get(toKey);
    if (!prior || relationship.id.localeCompare(prior.relationship.id) < 0) {
      neighbors.set(toKey, { endpoint: to, relationship });
    }
    adjacency.set(fromKey, neighbors);
  };

  for (const relationship of relationships
    .filter((item) => item.effectiveState === 'ACTIVE')
    .sort((left, right) => left.id.localeCompare(right.id))) {
    addNeighbor(relationship.source, relationship.target, relationship);
    addNeighbor(relationship.target, relationship.source, relationship);
  }

  let frontier = items.map((item) => ({
    objectType: item.affectedObjectType,
    objectId: item.affectedObjectId,
  }));
  for (let depth = 2; depth <= maxDepth && frontier.length > 0; depth += 1) {
    const nextFrontier: Array<{ objectType: string; objectId: string }> = [];
    for (const source of frontier.sort((left, right) =>
      objectKey(left).localeCompare(objectKey(right)),
    )) {
      const neighbors = [...(adjacency.get(objectKey(source))?.values() ?? [])].sort(
        (left, right) => objectKey(left.endpoint).localeCompare(objectKey(right.endpoint)),
      );
      for (const neighbor of neighbors) {
        const key = objectKey(neighbor.endpoint);
        if (seen.has(key)) continue;
        if (items.length === MAX_BASELINE_MEMBERS) {
          truncatedAtDepth = depth;
          return { items, truncated: true, truncatedAtDepth };
        }
        seen.add(key);
        items.push({
          affectedObjectType: neighbor.endpoint.objectType,
          affectedObjectId: neighbor.endpoint.objectId,
          deltaKind: 'SUPERSEDED',
          depth,
          reason: `Impacted through ${neighbor.relationship.type} from ${source.objectType} ${source.objectId}.`,
        });
        nextFrontier.push({
          objectType: neighbor.endpoint.objectType,
          objectId: neighbor.endpoint.objectId,
        });
      }
    }
    frontier = nextFrontier;
  }

  return { items, truncated: false, truncatedAtDepth: null };
}

@Injectable()
export class BaselinesService {
  constructor(
    @Inject(BASELINES_STORE) private readonly store: BaselinesStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(TailoringService) private readonly tailoring: TailoringService,
    @Inject(WorkService) private readonly work: WorkService,
    @Inject(EvidenceService) private readonly evidence: EvidenceService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
  ) {}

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
      throw new ForgeOpsError('FORBIDDEN', decision.reason);
    }
  }

  async capture(
    principal: AuthenticatedPrincipal,
    request: BaselineCaptureRequest,
  ): Promise<ConfigurationBaseline> {
    this.authorize(principal, 'baseline.capture');
    const parsed = BaselineCaptureRequestSchema.parse(request);
    const snapshot = await this.collectCanonicalSnapshot(
      principal,
      parsed.projectId,
      parsed.requirementSetId,
    );
    const snapshotCanonicalJson = baselineSnapshotCanonicalJson(snapshot);
    return this.store.capture({
      organizationId: principal.organizationId,
      purpose: parsed.purpose,
      projectId: parsed.projectId,
      requirementSetId: parsed.requirementSetId,
      capturedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      snapshot,
      snapshotSha256: sha256(snapshotCanonicalJson),
      snapshotCanonicalJson,
    });
  }

  async get(principal: AuthenticatedPrincipal, id: string): Promise<ConfigurationBaseline> {
    this.authorize(principal, 'baseline.read');
    const stored = await this.store.load(principal.organizationId, id);
    if (!stored) throw new ForgeOpsError('NOT_FOUND', 'The configuration baseline was not found.');
    return stored.baseline;
  }

  async listOwned(
    principal: AuthenticatedPrincipal,
    query: BaselineListQuery,
  ): Promise<ConfigurationBaseline[]> {
    this.authorize(principal, 'baseline.read');
    return this.store.listOwned(principal.organizationId, principal.personId, {
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.requirementSetId ? { requirementSetId: query.requirementSetId } : {}),
    });
  }

  async reproduce(principal: AuthenticatedPrincipal, id: string): Promise<BaselineReproduceResult> {
    this.authorize(principal, 'baseline.reproduce');
    const stored = await this.store.load(principal.organizationId, id);
    if (!stored) throw new ForgeOpsError('NOT_FOUND', 'The configuration baseline was not found.');

    const current = await this.collectCanonicalSnapshot(
      principal,
      stored.baseline.projectId,
      stored.baseline.requirementSetId,
    );
    const delta = await this.computePinAwareDelta(principal, stored.baseline.snapshot, current);
    return BaselineReproduceResultSchema.parse({
      baseline: stored.baseline,
      storedSnapshot: stored.baseline.snapshot,
      storedSha256: stored.baseline.snapshotSha256,
      storedSnapshotHashValid:
        sha256(stored.snapshotCanonicalJson) === stored.baseline.snapshotSha256,
      matchesCurrent: delta.length === 0,
      delta,
    });
  }

  async evaluateImpact(
    principal: AuthenticatedPrincipal,
    baselineId: string,
    maxDepth = 3,
  ): Promise<{ batch: BaselineImpactBatch; items: BaselineImpactItem[] }> {
    this.authorize(principal, 'baseline.impact.read');
    const parsedMaxDepth = BaselineImpactEvaluationRequestSchema.parse({ maxDepth }).maxDepth;
    const reproduction = await this.reproduce(principal, baselineId);
    const relationships = await this.relationships.list(principal);
    const evaluation = buildImpactEvaluation(reproduction.delta, relationships, parsedMaxDepth);
    return this.store.recordImpactEvaluation({
      organizationId: principal.organizationId,
      baselineId,
      ownerPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      maxDepth: parsedMaxDepth,
      scopedObjectTypes: [...IMPACT_OBJECT_TYPES],
      items: evaluation.items,
      truncated: evaluation.truncated,
      truncatedAtDepth: evaluation.truncatedAtDepth,
    });
  }

  async listImpact(
    principal: AuthenticatedPrincipal,
    baselineId: string,
  ): Promise<BaselineImpactBatch[]> {
    this.authorize(principal, 'baseline.impact.read');
    return this.store.listImpactBatches(principal.organizationId, baselineId, principal.personId);
  }

  private async collectCanonicalSnapshot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    requirementSetId: string,
  ): Promise<BaselineSnapshotV1> {
    const [matrix, workItems, relationships, records, bundles] = await Promise.all([
      this.tailoring.matrix(principal, { projectId, requirementSetId }),
      this.work.list(principal, projectId),
      this.relationships.list(principal),
      this.evidence.listRecords(principal),
      this.evidence.listBundles(principal),
    ]);
    const requirementIds = new Set(matrix.map((row) => row.requirement.id));
    const implementsEdges = relationships.filter(
      (edge) =>
        edge.type === 'IMPLEMENTS' &&
        edge.effectiveState === 'ACTIVE' &&
        requirementIds.has(edge.source.objectId),
    );
    const actionIds = new Set(implementsEdges.map((edge) => edge.target.objectId));
    const actions = workItems.filter((item) => actionIds.has(item.id));
    const actionIdSet = new Set(actions.map((item) => item.id));

    const requirementSnapshots = matrix
      .map((row: MatrixRow) => ({
        sourceRequirementId: row.requirement.id,
        sourceTag: row.requirement.sourceTag,
        documentRevisionId: row.requirement.documentRevisionId,
        currentAssessmentId: row.assessment?.id ?? null,
        applicability: row.requirementStatus.applicability.value,
        implementationAxisVersionId: row.requirementStatus.implementation.axisVersionId,
        implementationStatus: row.requirementStatus.implementation.status,
        verificationAxisVersionId: row.requirementStatus.verification.axisVersionId,
        verificationStatus: row.requirementStatus.verification.status,
        evidenceAxisVersionId: row.requirementStatus.evidence.axisVersionId,
        evidenceStatus: row.requirementStatus.evidence.status,
      }))
      .sort((left, right) =>
        `${left.sourceTag}|${left.sourceRequirementId}`.localeCompare(
          `${right.sourceTag}|${right.sourceRequirementId}`,
        ),
      );
    const actionSnapshots = actions
      .map((item: WorkItem) => ({
        workItemId: item.id,
        workItemVersion: item.version,
        state: item.state,
        implementsRelationshipIds: implementsEdges
          .filter((edge) => edge.target.objectId === item.id)
          .map((edge) => edge.id)
          .sort(),
      }))
      .sort((left, right) => left.workItemId.localeCompare(right.workItemId));

    const evidenceSnapshots = await this.collectEvidenceSnapshots(
      principal,
      records,
      bundles,
      requirementIds,
      actionIdSet,
    );
    if (
      requirementSnapshots.length + actionSnapshots.length + evidenceSnapshots.length >
      MAX_BASELINE_MEMBERS
    ) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `The baseline scope exceeds the ${MAX_BASELINE_MEMBERS}-object M2.4 bound.`,
      );
    }
    return BaselineSnapshotV1Schema.parse({
      schemaVersion: '1',
      projectId,
      requirementSetId,
      requirements: requirementSnapshots,
      actions: actionSnapshots,
      evidence: evidenceSnapshots,
    });
  }

  private async computePinAwareDelta(
    principal: AuthenticatedPrincipal,
    stored: BaselineSnapshotV1,
    current: BaselineSnapshotV1,
  ): Promise<BaselineDeltaEntry[]> {
    const delta = compareSnapshots(stored, current);
    const changed = new Set(delta.map((entry) => `${entry.objectType}:${entry.objectId}`));

    for (const evidence of stored.evidence) {
      if (evidence.evidenceObjectType !== 'EvidenceBundle') continue;
      const bundleKey = `${evidence.evidenceObjectType}:${evidence.evidenceObjectId}`;
      if (changed.has(bundleKey)) continue;

      for (const member of evidence.memberPins) {
        const isCurrent = await this.relationships.endpointPinIsCurrent(principal.organizationId, {
          objectType: member.objectType,
          objectId: member.objectId,
          revision: member.pinnedRevision,
        });
        if (isCurrent) continue;
        delta.push({
          objectType: 'EvidenceBundle',
          objectId: evidence.evidenceObjectId,
          reason: `Captured member pin ${member.objectType} ${member.objectId} is no longer current.`,
        });
        changed.add(bundleKey);
        break;
      }
    }

    return delta.sort((left, right) =>
      `${left.objectType}|${left.objectId}`.localeCompare(`${right.objectType}|${right.objectId}`),
    );
  }

  private async collectEvidenceSnapshots(
    principal: AuthenticatedPrincipal,
    records: EvidenceRecord[],
    bundles: EvidenceBundle[],
    requirementIds: Set<string>,
    actionIds: Set<string>,
  ): Promise<BaselineSnapshotV1['evidence']> {
    const inScope = (requirementId: string | null, workItemId: string | null) =>
      (requirementId !== null && requirementIds.has(requirementId)) ||
      (workItemId !== null && actionIds.has(workItemId));
    const snapshots: BaselineSnapshotV1['evidence'] = [];
    for (const record of records.filter((item) =>
      inScope(item.linkedRequirementId, item.linkedWorkItemId),
    )) {
      const events = await this.evidence.listVerifications(principal, 'EvidenceRecord', record.id);
      const latest = events.at(-1) ?? null;
      snapshots.push({
        evidenceObjectType: 'EvidenceRecord',
        evidenceObjectId: record.id,
        bundleRevisionId: null,
        contentSha256: record.contentHash,
        completeness: null,
        latestVerificationEventId: latest?.id ?? null,
        latestVerificationOutcome: latest?.outcome ?? null,
        linkedRequirementId: record.linkedRequirementId,
        linkedWorkItemId: record.linkedWorkItemId,
        memberPins: [],
      });
    }
    for (const bundle of bundles.filter((item) =>
      inScope(item.linkedRequirementId, item.linkedWorkItemId),
    )) {
      const revisions = await this.evidence.listBundleRevisions(principal, bundle.id);
      const current = revisions.at(-1);
      if (!current) continue;
      const [members, events] = await Promise.all([
        this.evidence.listMembers(principal, current.id),
        this.evidence.listVerifications(principal, 'EvidenceBundleRevision', current.id),
      ]);
      const latest = events.at(-1) ?? null;
      snapshots.push({
        evidenceObjectType: 'EvidenceBundle',
        evidenceObjectId: bundle.id,
        bundleRevisionId: current.id,
        contentSha256: current.manifestSha256,
        completeness: current.completeness,
        latestVerificationEventId: latest?.id ?? null,
        latestVerificationOutcome: latest?.outcome ?? null,
        linkedRequirementId: bundle.linkedRequirementId,
        linkedWorkItemId: bundle.linkedWorkItemId,
        memberPins: members
          .map((member) => ({
            objectType: member.memberObjectType,
            objectId: member.memberObjectId,
            pinnedRevision: member.pinnedRevision,
          }))
          .sort((left, right) =>
            `${left.objectType}|${left.objectId}`.localeCompare(
              `${right.objectType}|${right.objectId}`,
            ),
          ),
      });
    }
    return snapshots.sort((left, right) =>
      `${left.evidenceObjectType}|${left.evidenceObjectId}|${left.bundleRevisionId ?? ''}`.localeCompare(
        `${right.evidenceObjectType}|${right.evidenceObjectId}|${right.bundleRevisionId ?? ''}`,
      ),
    );
  }
}
