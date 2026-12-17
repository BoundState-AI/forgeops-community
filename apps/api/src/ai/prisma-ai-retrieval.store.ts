// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { RetrievalRecordKind, RetrievalScope } from '@forgeops/shared';

import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  AiRetrievalStore,
  RetrievalAuthorizedBatch,
  RetrievalAuthorizedCandidate,
  RetrievalCandidateRef,
  RetrievalCatalog,
} from './ai-retrieval.store';

const UNCONTROLLED = 'UNCONTROLLED';

interface NarrativeDraftCatalogRow {
  id: string;
  version: number;
  updatedAt: Date;
}

@Injectable()
export class PrismaAiRetrievalStore implements AiRetrievalStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listCandidateRefs(params: {
    organizationId: string;
    kinds: readonly RetrievalRecordKind[];
    scope: RetrievalScope;
    candidateLimit: number;
    includeControlled: boolean;
    workAssigneePersonId?: string;
  }): Promise<RetrievalCatalog> {
    const candidateLimit = Math.min(Math.max(params.candidateLimit, 1), 200);

    return this.prisma.$transaction(
      async (transaction) => {
        const indexState = await transaction.searchIndexState.findUnique({
          where: { organizationId: params.organizationId },
          select: { permissionVersion: true, status: true },
        });
        if (!indexState || indexState.status !== 'READY') {
          return rebuildingCatalog(indexState?.permissionVersion ?? 0);
        }

        const refs: RetrievalCandidateRef[] = [];

        if (params.kinds.includes('WORK_ITEM') && scopeSupportsWorkItems(params.scope)) {
          const workItems = await transaction.workItem.findMany({
            where: {
              organizationId: params.organizationId,
              ...(params.scope.kind === 'PROJECT' ? { projectId: params.scope.projectId } : {}),
              ...(!params.includeControlled ? { securityClassification: UNCONTROLLED } : {}),
              ...(params.workAssigneePersonId
                ? {
                    OR: [
                      { accountableOwnerPersonId: params.workAssigneePersonId },
                      { executorPersonId: params.workAssigneePersonId },
                    ],
                    state: { notIn: ['COMPLETE', 'VERIFIED', 'CLOSED', 'CANCELLED'] },
                  }
                : {}),
            },
            select: {
              id: true,
              version: true,
              securityClassification: true,
              updatedAt: true,
            },
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
            take: candidateLimit,
          });
          const snapshots =
            workItems.length === 0
              ? []
              : await transaction.workItemVersionSnapshot.findMany({
                  where: {
                    organizationId: params.organizationId,
                    OR: workItems.map((workItem) => ({
                      workItemId: workItem.id,
                      version: workItem.version,
                    })),
                  },
                  select: { id: true, workItemId: true, version: true },
                });
          const snapshotsByWorkVersion = new Map(
            snapshots.map((snapshot) => [
              workVersionKey(snapshot.workItemId, snapshot.version),
              snapshot,
            ]),
          );

          for (const workItem of workItems) {
            const snapshot = snapshotsByWorkVersion.get(
              workVersionKey(workItem.id, workItem.version),
            );
            if (!snapshot) {
              return rebuildingCatalog(indexState.permissionVersion);
            }
            refs.push({
              recordKind: 'WORK_ITEM',
              recordId: workItem.id,
              revisionId: snapshot.id,
              revisionVersion: snapshot.version,
              organizationId: params.organizationId,
              permissionVersion: indexState.permissionVersion,
              securityClassification: workItem.securityClassification,
              sourceVersion: versionStamp(workItem.version, workItem.updatedAt),
            });
          }
        }

        if (
          params.kinds.includes('SOURCE_REQUIREMENT') &&
          scopeSupportsRequirements(params.scope)
        ) {
          const requirements = await transaction.sourceRequirement.findMany({
            where: {
              organizationId: params.organizationId,
              ...(params.scope.kind === 'REQUIREMENT_SET'
                ? { requirementSetId: params.scope.requirementSetId }
                : {}),
              ...(params.scope.kind === 'DOCUMENT_REVISION'
                ? { documentRevisionId: params.scope.documentRevisionId }
                : {}),
            },
            select: {
              id: true,
              requirementSetId: true,
              documentRevisionId: true,
              createdAt: true,
            },
            orderBy: [{ requirementSetId: 'asc' }, { ordinal: 'asc' }, { id: 'asc' }],
            take: candidateLimit,
          });
          const revisionIds = [
            ...new Set(requirements.map((requirement) => requirement.documentRevisionId)),
          ];
          const revisions =
            revisionIds.length === 0
              ? []
              : await transaction.documentRevision.findMany({
                  where: { organizationId: params.organizationId, id: { in: revisionIds } },
                  select: { id: true, version: true, updatedAt: true },
                });
          const revisionsById = new Map(revisions.map((revision) => [revision.id, revision]));

          for (const requirement of requirements) {
            const revision = revisionsById.get(requirement.documentRevisionId);
            if (!revision) {
              return rebuildingCatalog(indexState.permissionVersion);
            }
            refs.push({
              recordKind: 'SOURCE_REQUIREMENT',
              recordId: requirement.id,
              revisionId: requirement.documentRevisionId,
              revisionVersion: revision.version,
              organizationId: params.organizationId,
              permissionVersion: indexState.permissionVersion,
              securityClassification: UNCONTROLLED,
              sourceVersion: requirementVersionStamp(requirement.createdAt, revision.updatedAt),
            });
          }
        }

        if (params.kinds.includes('NARRATIVE_DOCUMENT')) {
          const matrixFilters = [
            Prisma.sql`matrix."organization_id" = ${params.organizationId}::uuid`,
          ];
          if (params.scope.kind === 'PROJECT') {
            matrixFilters.push(Prisma.sql`matrix."project_id" = ${params.scope.projectId}::uuid`);
          } else if (params.scope.kind === 'REQUIREMENT_SET') {
            matrixFilters.push(
              Prisma.sql`matrix."requirement_set_id" = ${params.scope.requirementSetId}::uuid`,
            );
          } else if (params.scope.kind === 'DOCUMENT_REVISION') {
            matrixFilters.push(
              Prisma.sql`matrix."source_document_revision_id" = ${params.scope.documentRevisionId}::uuid`,
            );
          }
          const drafts = await transaction.$queryRaw<NarrativeDraftCatalogRow[]>(Prisma.sql`
            SELECT draft."narrative_document_draft_id" AS id,
                   draft."version" AS version,
                   draft."updated_at" AS "updatedAt"
              FROM "narrative_document_drafts" AS draft
              JOIN "matrix_revisions" AS matrix
                ON matrix."organization_id" = draft."organization_id"
               AND matrix."matrix_revision_id" = draft."matrix_revision_id"
             WHERE ${Prisma.join(matrixFilters, ' AND ')}
             ORDER BY draft."updated_at" DESC, draft."narrative_document_draft_id" ASC
             LIMIT ${candidateLimit}
          `);
          const draftIds = drafts.map((draft) => draft.id);
          const artifacts =
            draftIds.length === 0
              ? []
              : await transaction.narrativeDocumentArtifact.findMany({
                  where: {
                    organizationId: params.organizationId,
                    narrativeDocumentDraftId: { in: draftIds },
                  },
                  select: { id: true, narrativeDocumentDraftId: true, version: true },
                });
          const artifactsByDraftVersion = new Map(
            artifacts.map((artifact) => [
              workVersionKey(artifact.narrativeDocumentDraftId, artifact.version),
              artifact,
            ]),
          );

          for (const draft of drafts) {
            const artifact = artifactsByDraftVersion.get(workVersionKey(draft.id, draft.version));
            if (!artifact) {
              return rebuildingCatalog(indexState.permissionVersion);
            }
            refs.push({
              recordKind: 'NARRATIVE_DOCUMENT',
              recordId: draft.id,
              revisionId: artifact.id,
              revisionVersion: artifact.version,
              organizationId: params.organizationId,
              permissionVersion: indexState.permissionVersion,
              securityClassification: UNCONTROLLED,
              sourceVersion: versionStamp(draft.version, draft.updatedAt),
            });
          }
        }

        return {
          availability: 'READY',
          permissionVersion: indexState.permissionVersion,
          refs: refs.sort((left, right) => refKey(left).localeCompare(refKey(right))),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async fetchAuthorized(params: {
    organizationId: string;
    permissionVersion: number;
    refs: readonly RetrievalCandidateRef[];
  }): Promise<RetrievalAuthorizedBatch> {
    return this.prisma.$transaction(
      async (transaction) => {
        const indexState = await transaction.searchIndexState.findUnique({
          where: { organizationId: params.organizationId },
          select: { permissionVersion: true, status: true },
        });
        if (
          !indexState ||
          indexState.status !== 'READY' ||
          indexState.permissionVersion !== params.permissionVersion ||
          params.refs.some(
            (ref) =>
              ref.organizationId !== params.organizationId ||
              ref.permissionVersion !== params.permissionVersion,
          )
        ) {
          return rebuildingBatch();
        }

        const candidates: RetrievalAuthorizedCandidate[] = [];
        const workRefs = params.refs.filter((ref) => ref.recordKind === 'WORK_ITEM');
        const requirementRefs = params.refs.filter(
          (ref) => ref.recordKind === 'SOURCE_REQUIREMENT',
        );
        const narrativeRefs = params.refs.filter((ref) => ref.recordKind === 'NARRATIVE_DOCUMENT');

        if (workRefs.length > 0) {
          const snapshots = await transaction.workItemVersionSnapshot.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: workRefs.map((ref) => ref.revisionId) },
            },
            select: {
              id: true,
              workItemId: true,
              version: true,
              displayId: true,
              title: true,
              description: true,
              state: true,
            },
          });
          const workItems = await transaction.workItem.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: workRefs.map((ref) => ref.recordId) },
            },
            select: {
              id: true,
              version: true,
              securityClassification: true,
              updatedAt: true,
            },
          });
          const snapshotsById = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
          const workItemsById = new Map(workItems.map((workItem) => [workItem.id, workItem]));

          for (const ref of workRefs) {
            const snapshot = snapshotsById.get(ref.revisionId);
            const workItem = workItemsById.get(ref.recordId);
            if (
              !snapshot ||
              snapshot.workItemId !== ref.recordId ||
              snapshot.version !== ref.revisionVersion ||
              !workItem ||
              workItem.version !== snapshot.version ||
              workItem.securityClassification !== ref.securityClassification ||
              versionStamp(workItem.version, workItem.updatedAt) !== ref.sourceVersion
            ) {
              return rebuildingBatch();
            }
            candidates.push({
              recordKind: 'WORK_ITEM',
              recordId: ref.recordId,
              revisionId: ref.revisionId,
              organizationId: params.organizationId,
              displayId: snapshot.displayId,
              title: snapshot.title,
              text: `${snapshot.title}\nState: ${snapshot.state}\n${snapshot.description}`.trim(),
            });
          }
        }

        if (requirementRefs.length > 0) {
          const requirements = await transaction.sourceRequirement.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: requirementRefs.map((ref) => ref.recordId) },
            },
            select: {
              id: true,
              documentRevisionId: true,
              sourceTag: true,
              verbatimText: true,
              createdAt: true,
            },
          });
          const revisions = await transaction.documentRevision.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: requirementRefs.map((ref) => ref.revisionId) },
            },
            select: { id: true, version: true, updatedAt: true },
          });
          const requirementsById = new Map(
            requirements.map((requirement) => [requirement.id, requirement]),
          );
          const revisionsById = new Map(revisions.map((revision) => [revision.id, revision]));

          for (const ref of requirementRefs) {
            const requirement = requirementsById.get(ref.recordId);
            const revision = revisionsById.get(ref.revisionId);
            if (
              !requirement ||
              requirement.documentRevisionId !== ref.revisionId ||
              !revision ||
              revision.version !== ref.revisionVersion ||
              ref.securityClassification !== UNCONTROLLED ||
              requirementVersionStamp(requirement.createdAt, revision.updatedAt) !==
                ref.sourceVersion
            ) {
              return rebuildingBatch();
            }
            candidates.push({
              recordKind: 'SOURCE_REQUIREMENT',
              recordId: ref.recordId,
              revisionId: ref.revisionId,
              organizationId: params.organizationId,
              displayId: requirement.sourceTag,
              title: requirement.sourceTag,
              text: requirement.verbatimText,
            });
          }
        }

        if (narrativeRefs.length > 0) {
          const artifacts = await transaction.narrativeDocumentArtifact.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: narrativeRefs.map((ref) => ref.revisionId) },
            },
            select: { id: true, narrativeDocumentDraftId: true, version: true },
          });
          const drafts = await transaction.narrativeDocumentDraft.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: narrativeRefs.map((ref) => ref.recordId) },
            },
            select: { id: true, version: true, kind: true, content: true, updatedAt: true },
          });
          const artifactsById = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
          const draftsById = new Map(drafts.map((draft) => [draft.id, draft]));

          for (const ref of narrativeRefs) {
            const artifact = artifactsById.get(ref.revisionId);
            const draft = draftsById.get(ref.recordId);
            if (
              !artifact ||
              artifact.narrativeDocumentDraftId !== ref.recordId ||
              artifact.version !== ref.revisionVersion ||
              !draft ||
              draft.version !== artifact.version ||
              ref.securityClassification !== UNCONTROLLED ||
              versionStamp(draft.version, draft.updatedAt) !== ref.sourceVersion
            ) {
              return rebuildingBatch();
            }
            const title = `${draft.kind} v${draft.version}`;
            candidates.push({
              recordKind: 'NARRATIVE_DOCUMENT',
              recordId: ref.recordId,
              revisionId: ref.revisionId,
              organizationId: params.organizationId,
              displayId: title,
              title,
              text: JSON.stringify(draft.content),
            });
          }
        }

        const candidatesByKey = new Map(
          candidates.map((candidate) => [candidateKey(candidate), candidate]),
        );
        const ordered = params.refs.map((ref) => candidatesByKey.get(refKey(ref)));
        if (ordered.some((candidate) => candidate === undefined)) {
          return rebuildingBatch();
        }

        return {
          availability: 'READY',
          candidates: ordered as RetrievalAuthorizedCandidate[],
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}

function scopeSupportsWorkItems(scope: RetrievalScope): boolean {
  return scope.kind === 'ORGANIZATION' || scope.kind === 'PROJECT';
}

function scopeSupportsRequirements(scope: RetrievalScope): boolean {
  return (
    scope.kind === 'ORGANIZATION' ||
    scope.kind === 'REQUIREMENT_SET' ||
    scope.kind === 'DOCUMENT_REVISION'
  );
}

function rebuildingCatalog(permissionVersion: number): RetrievalCatalog {
  return { availability: 'REBUILDING', permissionVersion, refs: [] };
}

function rebuildingBatch(): RetrievalAuthorizedBatch {
  return { availability: 'REBUILDING', candidates: [] };
}

function versionStamp(version: number, updatedAt: Date): string {
  return `${version}:${updatedAt.toISOString()}`;
}

function requirementVersionStamp(createdAt: Date, revisionUpdatedAt: Date): string {
  return `${createdAt.toISOString()}:${revisionUpdatedAt.toISOString()}`;
}

function workVersionKey(recordId: string, version: number): string {
  return `${recordId}:${version}`;
}

function refKey(
  ref: Pick<RetrievalCandidateRef, 'recordKind' | 'recordId' | 'revisionId'>,
): string {
  return `${ref.recordKind}:${ref.recordId}:${ref.revisionId}`;
}

function candidateKey(
  candidate: Pick<RetrievalAuthorizedCandidate, 'recordKind' | 'recordId' | 'revisionId'>,
): string {
  return `${candidate.recordKind}:${candidate.recordId}:${candidate.revisionId}`;
}
