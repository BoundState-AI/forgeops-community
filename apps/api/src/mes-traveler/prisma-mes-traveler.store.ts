// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  Mes0VisibilitySchema,
  Mes3ErpWorkOrderAssociationSchema,
  Mes3ErpWorkOrderObservationSchema,
  Mes3SupersessionDispositionSchema,
  Mes3TravelerDefinitionSchema,
  Mes3TravelerInstanceSchema,
  Mes3TravelerOperationSchema,
  Mes3TravelerRevisionBindingSchema,
  Mes3TravelerRevisionSchema,
  evaluateMes3ErpObservationGate,
  type Mes0Visibility,
  type Mes3ErpWorkOrderAssociation,
  type Mes3ErpWorkOrderObservation,
  type Mes3SupersessionDisposition,
  type Mes3TravelerDefinition,
  type Mes3TravelerInstance,
  type Mes3TravelerOperation,
  type Mes3TravelerRevision,
  type Mes3TravelerRevisionBinding,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  MesTravelerDefinitionDetail,
  MesTravelerDraftSeed,
  MesTravelerInstanceDetail,
  MesTravelerStore,
} from './mes-traveler.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

function isIdempotencyClaimConflict(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    (error as { code?: unknown }).code !== 'P2002'
  ) {
    return false;
  }
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return (
    target === 'idempotency_records_organization_id_scope_key_key' ||
    (Array.isArray(target) &&
      ['organization_id', 'scope', 'key'].every((column) => target.includes(column)))
  );
}

function isMes3PersistenceConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'P2002' || code === 'P2039';
}

function asVisibility(value: unknown): Mes0Visibility {
  return Mes0VisibilitySchema.parse(value);
}

function txBinding(value: bigint | number | string): string {
  return `txid:${String(value)}`;
}

function mapOperation(row: {
  id: string;
  organizationId: string;
  revisionId: string;
  sequence: number;
  operationKind: string;
  displayId: string;
  instructionDocumentId: string;
  instructionRevisionId: string;
  mandatory: boolean;
  predecessorSequences: unknown;
  processBaselineJson: unknown;
  executionContractJson: unknown;
}): Mes3TravelerOperation {
  return Mes3TravelerOperationSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    revisionId: row.revisionId,
    sequence: row.sequence,
    operationKind: row.operationKind,
    displayId: row.displayId,
    instructionDocumentId: row.instructionDocumentId,
    instructionRevisionId: row.instructionRevisionId,
    mandatory: row.mandatory,
    predecessorSequences: row.predecessorSequences,
    processBaseline: row.processBaselineJson ?? null,
    ...(row.executionContractJson === null || row.executionContractJson === undefined
      ? {}
      : { executionContract: row.executionContractJson }),
  });
}

function mapRevision(
  row: {
    id: string;
    organizationId: string;
    projectId: string;
    definitionId: string;
    revisionNumber: number;
    state: string;
    processFamily: string | null;
    processBaselineId: string | null;
    derivationRelationshipId: string | null;
    contentDigestSha256: string;
    releasedAt: Date | null;
    releasedByPersonId: string | null;
    releasedBySessionId: string | null;
    supersededAt: Date | null;
    supersededByRevisionId: string | null;
    supersededByPersonId: string | null;
    supersededBySessionId: string | null;
    visibilityJson: unknown;
    createdAt: Date;
    updatedAt: Date;
  },
  operations: Mes3TravelerOperation[],
): Mes3TravelerRevision {
  return Mes3TravelerRevisionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    definitionId: row.definitionId,
    revisionNumber: row.revisionNumber,
    state: row.state,
    processFamily: row.processFamily,
    processBaselineId: row.processBaselineId,
    derivationRelationshipId: row.derivationRelationshipId,
    contentDigestSha256: row.contentDigestSha256,
    operations,
    releasedAt: row.releasedAt?.toISOString() ?? null,
    releasedByPersonId: row.releasedByPersonId,
    releasedBySessionId: row.releasedBySessionId,
    supersededAt: row.supersededAt?.toISOString() ?? null,
    supersededByRevisionId: row.supersededByRevisionId,
    supersededByPersonId: row.supersededByPersonId,
    supersededBySessionId: row.supersededBySessionId,
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapDefinition(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  processFamily: string | null;
  currentReleasedRevisionId: string | null;
  visibilityJson: unknown | null;
  createdAt: Date;
  updatedAt: Date;
}): Mes3TravelerDefinition {
  return Mes3TravelerDefinitionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    processFamily: row.processFamily,
    currentReleasedRevisionId: row.currentReleasedRevisionId,
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapBinding(row: {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  revisionId: string;
  bindingKind: string;
  supersedesBindingId: string | null;
  dispositionId: string | null;
  contentDigestSha256: string;
  actorPersonId: string;
  actorSessionId: string;
  visibilityJson: unknown;
  boundAt: Date;
  transactionId: bigint;
}): Mes3TravelerRevisionBinding {
  return Mes3TravelerRevisionBindingSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    travelerInstanceId: row.travelerInstanceId,
    travelerRevisionId: row.revisionId,
    bindingKind: row.bindingKind,
    supersedesBindingId: row.supersedesBindingId,
    supersessionDispositionId: row.dispositionId,
    revisionContentDigestSha256: row.contentDigestSha256,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    boundAt: row.boundAt.toISOString(),
    transactionBinding: txBinding(row.transactionId),
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.boundAt.toISOString(),
  });
}

function mapInstance(
  row: {
    id: string;
    organizationId: string;
    projectId: string;
    definitionId: string;
    displayId: string;
    cardinality: string;
    serializedUnitIdentityId: string;
    serializedUnitDisplayId: string;
    visibilityJson: unknown;
    createdAt: Date;
  },
  currentBindingId: string,
  associationId: string | null,
  projectionUpdatedAt: Date,
): Mes3TravelerInstance {
  return Mes3TravelerInstanceSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    definitionId: row.definitionId,
    currentRevisionBindingId: currentBindingId,
    displayId: row.displayId,
    cardinality: row.cardinality,
    serializedUnitIdentityId: row.serializedUnitIdentityId,
    serializedUnitDisplayId: row.serializedUnitDisplayId,
    state: associationId ? 'OPEN' : 'PENDING_ASSOCIATION',
    erpWorkOrderAssociationId: associationId,
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.createdAt.toISOString(),
    updatedAt: projectionUpdatedAt.toISOString(),
  });
}

function mapObservation(row: {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  adapterKind: string;
  adapterContractVersion: string;
  sourceShape: string;
  sourceSystem: string;
  externalWorkOrderId: string;
  expectedObservedRevision: string | null;
  observedRevision: string | null;
  observedStatus: string | null;
  observedPartDisplayId: string | null;
  observedQuantity: number | { toNumber(): number } | null;
  observedQuantityUnit: string | null;
  observationTime: Date;
  observationTimeSource: string;
  forgeopsCommittedAt: Date;
  synchronizationStatus: string;
  adapterStatus: string;
  snapshotDigestSha256: string;
  correlationId: string;
  idempotencyKey: string;
  actorPersonId: string;
  actorSessionId: string;
  visibilityJson: unknown;
  createdAt: Date;
  transactionId: bigint;
}): Mes3ErpWorkOrderObservation {
  return Mes3ErpWorkOrderObservationSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    travelerInstanceId: row.travelerInstanceId,
    adapterKind: row.adapterKind,
    adapterContractVersion: row.adapterContractVersion,
    sourceShape: row.sourceShape,
    sourceSystem: row.sourceSystem,
    externalWorkOrderId: row.externalWorkOrderId,
    expectedObservedRevision: row.expectedObservedRevision,
    observedRevision: row.observedRevision,
    observedStatus: row.observedStatus,
    observedPartDisplayId: row.observedPartDisplayId,
    observedQuantity:
      typeof row.observedQuantity === 'number'
        ? row.observedQuantity
        : (row.observedQuantity?.toNumber() ?? null),
    observedQuantityUnit: row.observedQuantityUnit,
    observationTime: row.observationTime.toISOString(),
    observationTimeSource: row.observationTimeSource,
    forgeopsCommittedAt: row.forgeopsCommittedAt.toISOString(),
    synchronizationStatus: row.synchronizationStatus,
    adapterStatus: row.adapterStatus,
    snapshotDigestSha256: row.snapshotDigestSha256,
    correlationId: row.correlationId,
    idempotencyKey: row.idempotencyKey,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    transactionBinding: txBinding(row.transactionId),
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.createdAt.toISOString(),
  });
}

function deriveCurrentBindingRow<
  TBinding extends { id: string; supersedesBindingId: string | null },
>(bindingRows: readonly TBinding[]): TBinding {
  const supersededBindingIds = new Set(
    bindingRows.flatMap((binding) =>
      binding.supersedesBindingId === null ? [] : [binding.supersedesBindingId],
    ),
  );
  const currentBindings = bindingRows.filter((binding) => !supersededBindingIds.has(binding.id));
  if (currentBindings.length !== 1) {
    throw new ForgeOpsError(
      'INTERNAL',
      'Traveler instance revision-binding lineage must have exactly one current leaf.',
    );
  }
  const currentBinding = currentBindings[0];
  if (!currentBinding) {
    throw new ForgeOpsError('INTERNAL', 'Traveler instance revision-binding leaf is missing.');
  }
  return currentBinding;
}

function latestProjectionTime(...timestamps: Array<Date | null | undefined>): Date {
  return new Date(
    Math.max(...timestamps.flatMap((timestamp) => (timestamp ? [timestamp.getTime()] : []))),
  );
}

function mapAssociation(row: {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  observationId: string;
  expectedExternalWorkOrderId: string;
  expectedObservedRevision: string | null;
  observationSnapshotDigestSha256: string;
  actorPersonId: string;
  actorSessionId: string;
  visibilityJson: unknown;
  associatedAt: Date;
  transactionId: bigint;
}): Mes3ErpWorkOrderAssociation {
  return Mes3ErpWorkOrderAssociationSchema.parse({
    ...row,
    associatedAt: row.associatedAt.toISOString(),
    transactionBinding: txBinding(row.transactionId),
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.associatedAt.toISOString(),
  });
}

function mapDisposition(row: {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  disposition: string;
  fromRevisionId: string;
  targetRevisionId: string | null;
  rationale: string;
  actorPersonId: string;
  actorSessionId: string;
  authorityRoleKeys: string[];
  committedAt: Date;
  inputDigestSha256: string;
  contentDigestSha256: string;
  visibilityJson: unknown;
  createdAt: Date;
  transactionId: bigint;
}): Mes3SupersessionDisposition {
  return Mes3SupersessionDispositionSchema.parse({
    ...row,
    committedAt: row.committedAt.toISOString(),
    transactionBinding: txBinding(row.transactionId),
    visibility: asVisibility(row.visibilityJson),
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class PrismaMesTravelerStore implements MesTravelerStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null> {
    const existing = await this.prisma.idempotencyRecord.findFirst({
      where: { organizationId, scope, key },
    });
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint) return 'mismatch';
    return { resultRef: existing.status === 'COMPLETED' ? existing.resultRef : null };
  }

  async loadDraftSeed(
    organizationId: string,
    revisionId: string,
  ): Promise<MesTravelerDraftSeed | null> {
    const revision = await this.prisma.travelerRevision.findFirst({
      where: { organizationId, id: revisionId },
      include: { operations: { orderBy: { sequence: 'asc' } } },
    });
    if (!revision) return null;
    if (revision.originType !== 'MES3' && revision.originType !== 'BUILD_INITIATION') {
      throw new ForgeOpsError('INTERNAL', 'Traveler revision has an unsupported origin type.');
    }
    return {
      id: revision.id,
      originType: revision.originType,
      state: revision.state,
      processFamily: revision.processFamily,
      processBaselineId: revision.processBaselineId,
      contentDigestSha256: revision.contentDigestSha256,
      operations: revision.operations.map(mapOperation),
    };
  }

  async createDraft(
    params: Parameters<MesTravelerStore['createDraft']>[0],
  ): Promise<{ definition: Mes3TravelerDefinition; revision: Mes3TravelerRevision }> {
    const revisionId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.draft.create',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        await tx.travelerDefinition.create({
          data: {
            id: params.definitionId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.displayId,
            processFamily: params.processFamily,
            visibilityJson: params.visibility,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await tx.travelerRevision.create({
          data: {
            id: params.revisionId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            definitionId: params.definitionId,
            revisionNumber: 1,
            processFamily: params.processFamily,
            processBaselineId: params.processBaselineId,
            contentDigestSha256: params.contentDigestSha256,
            visibilityJson: params.visibility,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.insertOperations(
          tx,
          params.organizationId,
          params.projectId,
          params.revisionId,
          params.operations,
        );
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.draft',
          objectType: 'TravelerDefinition',
          objectId: params.definitionId,
          summary: `Drafted traveler ${params.displayId}`,
          details: { revisionId: params.revisionId },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.draft',
          objectType: 'TravelerRevision',
          objectId: params.revisionId,
          summary: 'Drafted traveler revision 1',
          details: {
            definitionId: params.definitionId,
            processBaselineId: params.processBaselineId,
            contentDigestSha256: params.contentDigestSha256,
          },
        });
        return params.revisionId;
      },
    );
    const revision = await this.loadRevision(params.organizationId, revisionId);
    if (!revision) throw new ForgeOpsError('INTERNAL', 'Drafted revision could not be loaded.');
    const detail = await this.loadDefinition(params.organizationId, revision.definitionId);
    if (!detail) throw new ForgeOpsError('INTERNAL', 'Drafted definition could not be loaded.');
    return { definition: detail.definition, revision };
  }

  async updateDraftRevision(
    params: Parameters<MesTravelerStore['updateDraftRevision']>[0],
  ): Promise<Mes3TravelerRevision | null> {
    const revisionId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.draft.update',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            definitionId: string;
            projectId: string;
            state: string;
            digest: string;
            originType: string;
            processFamily: string | null;
          }>
        >(Prisma.sql`
          SELECT "traveler_revision_id" AS id, "project_id" AS "projectId",
                 "definition_id" AS "definitionId", state::text AS state,
                 "content_digest_sha256" AS digest, "origin_type" AS "originType",
                 "process_family" AS "processFamily"
            FROM "traveler_revisions"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_revision_id" = ${params.revisionId}::uuid
           FOR UPDATE
        `);
        const current = rows[0];
        if (!current) return null as unknown as string;
        if (current.state !== 'DRAFT') {
          throw new ForgeOpsError('CONFLICT', 'Released traveler revisions are immutable.', {
            code: 'REVISION_IMMUTABLE',
          });
        }
        if (
          params.expectedContentDigestSha256 &&
          params.expectedContentDigestSha256 !== current.digest
        ) {
          throw new ForgeOpsError('VERSION_CONFLICT', 'Traveler draft content digest mismatch.');
        }
        if (params.processFamily !== undefined) {
          if (
            current.originType !== 'BUILD_INITIATION' ||
            (current.processFamily !== null && current.processFamily !== params.processFamily) ||
            !params.visibility
          ) {
            throw new ForgeOpsError(
              'CONFLICT',
              'Only an unconfigured build-intake traveler can establish its process family.',
              { code: 'PROCESS_FAMILY_IMMUTABLE' },
            );
          }
          await tx.travelerDefinition.update({
            where: { id: current.definitionId },
            data: {
              processFamily: params.processFamily,
              visibilityJson: params.visibility,
              updatedAt: new Date(),
            },
          });
        }
        if (params.operations) {
          await tx.travelerRevisionOperation.deleteMany({
            where: { organizationId: params.organizationId, revisionId: params.revisionId },
          });
          await this.insertOperations(
            tx,
            params.organizationId,
            current.projectId,
            params.revisionId,
            params.operations,
          );
        }
        await tx.travelerRevision.update({
          where: { id: params.revisionId },
          data: {
            ...(params.processFamily
              ? {
                  processFamily: params.processFamily,
                  visibilityJson: params.visibility,
                }
              : {}),
            ...(params.processBaselineId ? { processBaselineId: params.processBaselineId } : {}),
            contentDigestSha256: params.contentDigestSha256,
            updatedAt: new Date(),
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.draft.update',
          objectType: 'TravelerRevision',
          objectId: params.revisionId,
          summary: 'Updated traveler draft revision',
          details: { contentDigestSha256: params.contentDigestSha256 },
        });
        return params.revisionId;
      },
    );
    return this.loadRevision(params.organizationId, revisionId);
  }

  async releaseRevision(
    params: Parameters<MesTravelerStore['releaseRevision']>[0],
  ): Promise<Mes3TravelerRevision | null> {
    const revisionId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.release',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            definitionId: string;
            projectId: string;
            processBaselineId: string | null;
            state: string;
            digest: string;
          }>
        >(Prisma.sql`
          SELECT r."traveler_revision_id" AS id,
                 r."definition_id" AS "definitionId",
                 r."project_id" AS "projectId",
                 r."process_baseline_id" AS "processBaselineId",
                 r.state::text AS state,
                 r."content_digest_sha256" AS digest
            FROM "traveler_revisions" r
           WHERE r."organization_id" = ${params.organizationId}::uuid
             AND r."traveler_revision_id" = ${params.revisionId}::uuid
           FOR UPDATE
        `);
        const revision = rows[0];
        if (!revision) return null as unknown as string;
        if (revision.state !== 'DRAFT') {
          throw new ForgeOpsError('CONFLICT', 'Only draft traveler revisions can be released.', {
            code: 'REVISION_NOT_DRAFT',
          });
        }
        if (revision.digest !== params.expectedContentDigestSha256) {
          throw new ForgeOpsError('VERSION_CONFLICT', 'Traveler release digest mismatch.');
        }
        if (!revision.processBaselineId) {
          throw new ForgeOpsError(
            'CONFLICT',
            'Traveler intake must be configured before release.',
            {
              code: 'BUILD_TRAVELER_INTAKE_INCOMPLETE',
            },
          );
        }
        const definitions = await tx.$queryRaw<
          Array<{ currentReleasedRevisionId: string | null }>
        >(Prisma.sql`
          SELECT "current_released_revision_id" AS "currentReleasedRevisionId"
            FROM "traveler_definitions"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_definition_id" = ${revision.definitionId}::uuid
           FOR UPDATE
        `);
        const previousRevisionId = definitions[0]?.currentReleasedRevisionId ?? null;
        const now = new Date();

        await tx.relationship.create({
          data: {
            id: params.relationshipId,
            organizationId: params.organizationId,
            type: 'DERIVES_FROM',
            sourceObjectType: 'TravelerRevision',
            sourceObjectId: params.revisionId,
            sourceRevisionKind: null,
            sourceRevisionRef: Prisma.DbNull,
            targetObjectType: 'ConfigurationBaseline',
            targetObjectId: revision.processBaselineId,
            targetRevisionKind: 'CONFIGURATION_BASELINE',
            targetRevisionRef: {
              kind: 'CONFIGURATION_BASELINE',
              baselineId: revision.processBaselineId,
            },
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
            validFrom: now,
            sourceRationale: 'MES3 exact immutable process-baseline derivation pin.',
          },
        });
        await tx.relationshipStateEvent.create({
          data: {
            id: params.relationshipStateEventId,
            organizationId: params.organizationId,
            relationshipId: params.relationshipId,
            action: 'ACTIVATE',
            effectiveAt: now,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'relationship.create',
          objectType: 'Relationship',
          objectId: params.relationshipId,
          summary: 'Pinned traveler revision to its process baseline',
          details: {
            sourceRevisionId: params.revisionId,
            processBaselineId: revision.processBaselineId,
          },
        });

        if (previousRevisionId && previousRevisionId !== params.revisionId) {
          await tx.travelerRevision.update({
            where: { id: previousRevisionId },
            data: {
              state: 'SUPERSEDED',
              supersededAt: now,
              supersededByRevisionId: params.revisionId,
              supersededByPersonId: params.actorPersonId,
              supersededBySessionId: params.actorSessionId,
              updatedAt: now,
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.traveler.supersede',
            objectType: 'TravelerRevision',
            objectId: previousRevisionId,
            summary: 'Superseded traveler revision by releasing its successor',
            details: { supersededByRevisionId: params.revisionId },
          });
        }
        await tx.travelerRevision.update({
          where: { id: params.revisionId },
          data: {
            state: 'RELEASED',
            derivationRelationshipId: params.relationshipId,
            releasedAt: now,
            releasedByPersonId: params.actorPersonId,
            releasedBySessionId: params.actorSessionId,
            updatedAt: now,
          },
        });
        await tx.travelerDefinition.update({
          where: { id: revision.definitionId },
          data: { currentReleasedRevisionId: params.revisionId, updatedAt: now },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.release',
          objectType: 'TravelerRevision',
          objectId: params.revisionId,
          summary: 'Released traveler revision',
          details: {
            definitionId: revision.definitionId,
            relationshipId: params.relationshipId,
            processBaselineId: revision.processBaselineId,
            contentDigestSha256: revision.digest,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.release',
          objectType: 'TravelerDefinition',
          objectId: revision.definitionId,
          summary: 'Advanced current released traveler revision',
          details: { currentReleasedRevisionId: params.revisionId },
        });
        return params.revisionId;
      },
    );
    return this.loadRevision(params.organizationId, revisionId);
  }

  async createSuccessorDraft(
    params: Parameters<MesTravelerStore['createSuccessorDraft']>[0],
  ): Promise<{ predecessor: Mes3TravelerRevision; draft: Mes3TravelerRevision } | null> {
    const draftId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.successor.create',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{
            definitionId: string;
            projectId: string;
            revisionNumber: number;
            processFamily: string;
            processBaselineId: string;
            state: string;
            visibilityJson: unknown;
            originType: string;
            buildInitiationRevisionId: string | null;
            workPlanId: string | null;
          }>
        >(Prisma.sql`
          SELECT "definition_id" AS "definitionId", "project_id" AS "projectId",
                 "revision_number" AS "revisionNumber", "process_family" AS "processFamily",
                 "process_baseline_id" AS "processBaselineId", state::text AS state,
                 "visibility_json" AS "visibilityJson", "origin_type" AS "originType",
                 "build_initiation_revision_id" AS "buildInitiationRevisionId",
                 "work_plan_id" AS "workPlanId"
            FROM "traveler_revisions"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_revision_id" = ${params.predecessorRevisionId}::uuid
           FOR UPDATE
        `);
        const predecessor = rows[0];
        if (!predecessor) return null as unknown as string;
        if (predecessor.state !== 'RELEASED') {
          throw new ForgeOpsError('CONFLICT', 'A successor requires a released predecessor.', {
            code: 'REVISION_NOT_RELEASED',
          });
        }
        await tx.travelerRevision.create({
          data: {
            id: params.newRevisionId,
            organizationId: params.organizationId,
            projectId: predecessor.projectId,
            definitionId: predecessor.definitionId,
            previousRevisionId: params.predecessorRevisionId,
            revisionNumber: predecessor.revisionNumber + 1,
            processFamily: predecessor.processFamily,
            processBaselineId: predecessor.processBaselineId,
            contentDigestSha256: params.contentDigestSha256,
            visibilityJson: asVisibility(predecessor.visibilityJson),
            originType: predecessor.originType,
            buildInitiationRevisionId: predecessor.buildInitiationRevisionId,
            workPlanId: predecessor.workPlanId,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.insertOperations(
          tx,
          params.organizationId,
          predecessor.projectId,
          params.newRevisionId,
          params.operations,
        );
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.successor.create',
          objectType: 'TravelerRevision',
          objectId: params.newRevisionId,
          summary: 'Created successor traveler draft without changing its predecessor',
          details: {
            predecessorRevisionId: params.predecessorRevisionId,
            rationale: params.rationale,
          },
        });
        return params.newRevisionId;
      },
    );
    const [predecessor, draft] = await Promise.all([
      this.loadRevision(params.organizationId, params.predecessorRevisionId),
      this.loadRevision(params.organizationId, draftId),
    ]);
    return predecessor && draft ? { predecessor, draft } : null;
  }

  async instantiate(
    params: Parameters<MesTravelerStore['instantiate']>[0],
  ): Promise<Mes3TravelerInstance | null> {
    const instanceId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.instantiate',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const revisions = await tx.$queryRaw<
          Array<{
            definitionId: string;
            projectId: string;
            state: string;
            digest: string;
          }>
        >(Prisma.sql`
          SELECT "definition_id" AS "definitionId", "project_id" AS "projectId",
                 state::text AS state, "content_digest_sha256" AS digest
            FROM "traveler_revisions"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_revision_id" = ${params.revisionId}::uuid
           FOR SHARE
        `);
        const revision = revisions[0];
        if (!revision) return null as unknown as string;
        if (revision.state !== 'RELEASED') {
          throw new ForgeOpsError('CONFLICT', 'Instances require a released traveler revision.', {
            code: 'REVISION_NOT_RELEASED',
          });
        }
        await tx.travelerInstance.create({
          data: {
            id: params.instanceId,
            organizationId: params.organizationId,
            projectId: revision.projectId,
            definitionId: revision.definitionId,
            displayId: params.displayId,
            cardinality: params.cardinality,
            serializedUnitIdentityId: params.serializedUnitIdentityId,
            serializedUnitDisplayId: params.serializedUnitDisplayId,
            visibilityJson: params.visibility,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await tx.travelerInstanceRevisionBinding.create({
          data: {
            id: params.bindingId,
            organizationId: params.organizationId,
            projectId: revision.projectId,
            travelerInstanceId: params.instanceId,
            revisionId: params.revisionId,
            bindingKind: 'INITIAL',
            contentDigestSha256: revision.digest,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            visibilityJson: params.visibility,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.instantiate',
          objectType: 'TravelerInstance',
          objectId: params.instanceId,
          summary: `Instantiated traveler ${params.displayId}`,
          details: {
            revisionId: params.revisionId,
            serializedUnitIdentityId: params.serializedUnitIdentityId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.revision.bind',
          objectType: 'TravelerInstanceRevisionBinding',
          objectId: params.bindingId,
          summary: 'Pinned traveler instance to its initial released revision',
          details: { instanceId: params.instanceId, revisionId: params.revisionId },
        });
        return params.instanceId;
      },
    );
    return (await this.loadInstance(params.organizationId, instanceId))?.instance ?? null;
  }

  async observeErp(
    params: Parameters<MesTravelerStore['observeErp']>[0],
  ): Promise<Mes3ErpWorkOrderObservation | null> {
    const observationId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.observe_erp',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const instances = await tx.$queryRaw<Array<{ projectId: string }>>(Prisma.sql`
          SELECT "project_id" AS "projectId"
            FROM "traveler_instances"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_instance_id" = ${params.instanceId}::uuid
           FOR SHARE
        `);
        const instance = instances[0];
        if (!instance) return null as unknown as string;
        await tx.travelerErpWorkOrderObservation.create({
          data: {
            id: params.observationId,
            organizationId: params.organizationId,
            projectId: instance.projectId,
            travelerInstanceId: params.instanceId,
            adapterKind: 'ERP_WORK_ORDER',
            adapterContractVersion: params.adapterContractVersion,
            sourceShape: params.sourceShape,
            sourceSystem: params.sourceSystem,
            mode: 'READ_ONLY',
            externalWorkOrderId: params.externalWorkOrderId,
            expectedObservedRevision: params.expectedObservedRevision,
            observedRevision: params.observedRevision,
            observedStatus: params.observedStatus,
            observedPartDisplayId: params.observedPartDisplayId,
            observedQuantity: params.observedQuantity,
            observedQuantityUnit: params.observedQuantityUnit,
            observationTime: new Date(params.observationTime),
            observationTimeSource: params.observationTimeSource,
            forgeopsCommittedAt: new Date(params.forgeopsCommittedAt),
            synchronizationStatus: params.synchronizationStatus,
            adapterStatus: params.adapterStatus,
            snapshotDigestSha256: params.snapshotDigestSha256,
            correlationId: params.correlationId,
            idempotencyKey: params.idempotencyKey,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            visibilityJson: params.visibility,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.observe_erp',
          objectType: 'TravelerErpWorkOrderObservation',
          objectId: params.observationId,
          summary: 'Recorded immutable read-only ERP work-order observation',
          details: {
            instanceId: params.instanceId,
            adapterStatus: params.adapterStatus,
            synchronizationStatus: params.synchronizationStatus,
            snapshotDigestSha256: params.snapshotDigestSha256,
          },
        });
        return params.observationId;
      },
    );
    return this.loadErpObservation(params.organizationId, observationId);
  }

  async associateErpObservation(
    params: Parameters<MesTravelerStore['associateErpObservation']>[0],
  ): Promise<Mes3ErpWorkOrderAssociation | null> {
    const associationId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.associate_erp',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const instances = await tx.$queryRaw<Array<{ projectId: string }>>(Prisma.sql`
          SELECT "project_id" AS "projectId"
            FROM "traveler_instances"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_instance_id" = ${params.instanceId}::uuid
           FOR UPDATE
        `);
        const instance = instances[0];
        if (!instance) return null as unknown as string;
        const observations = await tx.travelerErpWorkOrderObservation.findMany({
          where: {
            organizationId: params.organizationId,
            projectId: instance.projectId,
            travelerInstanceId: params.instanceId,
            id: params.observationId,
          },
          take: 1,
        });
        const observation = observations[0];
        if (!observation) return null as unknown as string;
        const gate = evaluateMes3ErpObservationGate({
          adapterStatus: observation.adapterStatus,
          synchronizationStatus: observation.synchronizationStatus,
          externalWorkOrderId: observation.externalWorkOrderId,
          expectedExternalWorkOrderId: params.expectedExternalWorkOrderId,
          observedRevision: observation.observedRevision,
          expectedObservedRevision: params.expectedObservedRevision ?? undefined,
        });
        if (!gate.ok) throw new ForgeOpsError('CONFLICT', gate.message, { code: gate.code });
        await tx.travelerErpWorkOrderAssociation.create({
          data: {
            id: params.associationId,
            organizationId: params.organizationId,
            projectId: instance.projectId,
            travelerInstanceId: params.instanceId,
            observationId: params.observationId,
            expectedExternalWorkOrderId: params.expectedExternalWorkOrderId,
            expectedObservedRevision: params.expectedObservedRevision,
            observationSnapshotDigestSha256: observation.snapshotDigestSha256,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            visibilityJson: params.visibility,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.associate_erp',
          objectType: 'TravelerErpWorkOrderAssociation',
          objectId: params.associationId,
          summary: 'Pinned a current ERP observation to the traveler instance',
          details: {
            instanceId: params.instanceId,
            observationId: params.observationId,
            snapshotDigestSha256: observation.snapshotDigestSha256,
          },
        });
        return params.associationId;
      },
    );
    const row = await this.prisma.travelerErpWorkOrderAssociation.findFirst({
      where: { organizationId: params.organizationId, id: associationId },
    });
    return row ? mapAssociation(row) : null;
  }

  async recordDisposition(params: Parameters<MesTravelerStore['recordDisposition']>[0]): Promise<{
    disposition: Mes3SupersessionDisposition;
    migrationBinding: Mes3TravelerRevisionBinding | null;
  } | null> {
    const dispositionId = await this.withIdempotency(
      {
        organizationId: params.organizationId,
        scope: 'mes.traveler.disposition',
        key: params.idempotencyKey,
        fingerprint: params.requestFingerprint,
      },
      async (tx) => {
        const instances = await tx.$queryRaw<
          Array<{ projectId: string; definitionId: string }>
        >(Prisma.sql`
          SELECT "project_id" AS "projectId", "definition_id" AS "definitionId"
            FROM "traveler_instances"
           WHERE "organization_id" = ${params.organizationId}::uuid
             AND "traveler_instance_id" = ${params.instanceId}::uuid
           FOR UPDATE
        `);
        const instance = instances[0];
        if (!instance) return null as unknown as string;
        const bindingRows = await tx.travelerInstanceRevisionBinding.findMany({
          where: { organizationId: params.organizationId, travelerInstanceId: params.instanceId },
        });
        const currentBinding = deriveCurrentBindingRow(bindingRows);
        if (currentBinding.revisionId !== params.fromRevisionId) {
          throw new ForgeOpsError(
            'CONFLICT',
            'Disposition source must equal the current immutable revision binding.',
            { code: 'DISPOSITION_INVALID' },
          );
        }
        let targetDigest: string | null = null;
        if (params.disposition === 'MIGRATE_TO_NEW_REVISION') {
          if (!params.targetRevisionId || !params.migrationBindingId) {
            throw new ForgeOpsError('BAD_REQUEST', 'Migration requires target and binding IDs.', {
              code: 'DISPOSITION_INVALID',
            });
          }
          const target = await tx.travelerRevision.findFirst({
            where: {
              organizationId: params.organizationId,
              projectId: instance.projectId,
              definitionId: instance.definitionId,
              id: params.targetRevisionId,
              state: 'RELEASED',
            },
          });
          if (!target) {
            throw new ForgeOpsError(
              'CONFLICT',
              'Migration target must be a released revision of the same definition.',
              { code: 'DISPOSITION_INVALID' },
            );
          }
          targetDigest = target.contentDigestSha256;
        } else if (params.targetRevisionId || params.migrationBindingId) {
          throw new ForgeOpsError(
            'BAD_REQUEST',
            'Complete-under-old must not carry migration targets.',
            { code: 'DISPOSITION_INVALID' },
          );
        }
        await tx.travelerSupersessionDisposition.create({
          data: {
            id: params.dispositionId,
            organizationId: params.organizationId,
            projectId: instance.projectId,
            travelerInstanceId: params.instanceId,
            disposition: params.disposition,
            fromRevisionId: params.fromRevisionId,
            targetRevisionId: params.targetRevisionId,
            rationale: params.rationale,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            authoritySeat: params.authorityRoleKeys.includes('QUALITY_ENGINEER')
              ? 'QUALITY'
              : 'PROCESS',
            authorityRoleKeys: [...params.authorityRoleKeys],
            inputDigestSha256: params.inputDigestSha256,
            contentDigestSha256: params.contentDigestSha256,
            visibilityJson: params.visibility,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.traveler.disposition',
          objectType: 'TravelerSupersessionDisposition',
          objectId: params.dispositionId,
          summary: 'Recorded explicit traveler supersession disposition',
          details: {
            instanceId: params.instanceId,
            disposition: params.disposition,
            fromRevisionId: params.fromRevisionId,
            targetRevisionId: params.targetRevisionId,
          },
        });
        if (params.migrationBindingId && params.targetRevisionId && targetDigest) {
          await tx.travelerInstanceRevisionBinding.create({
            data: {
              id: params.migrationBindingId,
              organizationId: params.organizationId,
              projectId: instance.projectId,
              travelerInstanceId: params.instanceId,
              revisionId: params.targetRevisionId,
              bindingKind: 'MIGRATION',
              supersedesBindingId: currentBinding.id,
              dispositionId: params.dispositionId,
              contentDigestSha256: targetDigest,
              actorPersonId: params.actorPersonId,
              actorSessionId: params.actorSessionId,
              visibilityJson: params.visibility,
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.traveler.revision.migrate',
            objectType: 'TravelerInstanceRevisionBinding',
            objectId: params.migrationBindingId,
            summary: 'Appended explicit traveler revision migration binding',
            details: {
              dispositionId: params.dispositionId,
              supersedesBindingId: currentBinding.id,
              targetRevisionId: params.targetRevisionId,
            },
          });
        }
        return params.dispositionId;
      },
    );
    const dispositionRow = await this.prisma.travelerSupersessionDisposition.findFirst({
      where: { organizationId: params.organizationId, id: dispositionId },
    });
    if (!dispositionRow) return null;
    const bindingRow = params.migrationBindingId
      ? await this.prisma.travelerInstanceRevisionBinding.findFirst({
          where: { organizationId: params.organizationId, id: params.migrationBindingId },
        })
      : null;
    return {
      disposition: mapDisposition(dispositionRow),
      migrationBinding: bindingRow ? mapBinding(bindingRow) : null,
    };
  }

  async loadDefinition(
    organizationId: string,
    definitionId: string,
  ): Promise<MesTravelerDefinitionDetail | null> {
    const definition = await this.prisma.travelerDefinition.findFirst({
      where: { organizationId, id: definitionId },
    });
    if (!definition || !definition.processFamily || !definition.visibilityJson) return null;
    const revisions = await this.prisma.travelerRevision.findMany({
      where: { organizationId, definitionId },
      orderBy: { revisionNumber: 'asc' },
      include: { operations: { orderBy: { sequence: 'asc' } } },
    });
    return {
      definition: mapDefinition(definition),
      revisions: revisions.map((revision) => {
        if (
          !revision.processFamily ||
          !revision.processBaselineId ||
          !revision.visibilityJson ||
          revision.operations.length === 0
        ) {
          throw new ForgeOpsError(
            'INTERNAL',
            'Configured traveler contains an incomplete revision.',
          );
        }
        return mapRevision(revision, revision.operations.map(mapOperation));
      }),
    };
  }

  async loadRevision(
    organizationId: string,
    revisionId: string,
  ): Promise<Mes3TravelerRevision | null> {
    const revision = await this.prisma.travelerRevision.findFirst({
      where: { organizationId, id: revisionId },
      include: { operations: { orderBy: { sequence: 'asc' } } },
    });
    if (
      !revision ||
      !revision.processFamily ||
      !revision.processBaselineId ||
      !revision.visibilityJson ||
      revision.operations.length === 0
    ) {
      return null;
    }
    return mapRevision(revision, revision.operations.map(mapOperation));
  }

  async loadErpObservation(
    organizationId: string,
    observationId: string,
  ): Promise<Mes3ErpWorkOrderObservation | null> {
    const row = await this.prisma.travelerErpWorkOrderObservation.findFirst({
      where: { organizationId, id: observationId },
    });
    return row ? mapObservation(row) : null;
  }

  async loadInstance(
    organizationId: string,
    instanceId: string,
  ): Promise<MesTravelerInstanceDetail | null> {
    const instance = await this.prisma.travelerInstance.findFirst({
      where: { organizationId, id: instanceId },
    });
    if (!instance) return null;
    const [bindingRows, observationRows, association, dispositionRows] = await Promise.all([
      this.prisma.travelerInstanceRevisionBinding.findMany({
        where: { organizationId, travelerInstanceId: instanceId },
        orderBy: [{ boundAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.travelerErpWorkOrderObservation.findMany({
        where: { organizationId, travelerInstanceId: instanceId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.travelerErpWorkOrderAssociation.findFirst({
        where: { organizationId, travelerInstanceId: instanceId },
      }),
      this.prisma.travelerSupersessionDisposition.findMany({
        where: { organizationId, travelerInstanceId: instanceId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const currentBindingRow = deriveCurrentBindingRow(bindingRows);
    const bindings = bindingRows.map(mapBinding);
    const currentBinding = mapBinding(currentBindingRow);
    const boundRevision = await this.loadRevision(
      organizationId,
      currentBinding.travelerRevisionId,
    );
    if (!boundRevision) {
      throw new ForgeOpsError('INTERNAL', 'Traveler instance binding revision is missing.');
    }
    const observations = observationRows.map(mapObservation);
    const associatedObservation = association
      ? (observations.find((observation) => observation.id === association.observationId) ?? null)
      : null;
    return {
      instance: mapInstance(
        instance,
        currentBinding.id,
        association?.id ?? null,
        latestProjectionTime(
          instance.createdAt,
          currentBindingRow.boundAt,
          association?.associatedAt,
        ),
      ),
      currentBinding,
      boundRevision,
      erpAssociation: association ? mapAssociation(association) : null,
      associatedObservation,
      revisionBindings: bindings,
      erpObservations: observations,
      dispositions: dispositionRows.map(mapDisposition),
    };
  }

  async listInstances(organizationId: string, projectId?: string): Promise<Mes3TravelerInstance[]> {
    const rows = await this.prisma.travelerInstance.findMany({
      where: {
        organizationId,
        ...(projectId === undefined ? {} : { projectId }),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (rows.length === 0) return [];

    const instanceIds = rows.map((row) => row.id);
    const [bindingRows, associationRows] = await Promise.all([
      this.prisma.travelerInstanceRevisionBinding.findMany({
        where: { organizationId, travelerInstanceId: { in: instanceIds } },
        orderBy: [{ boundAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.travelerErpWorkOrderAssociation.findMany({
        where: { organizationId, travelerInstanceId: { in: instanceIds } },
        orderBy: [{ associatedAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const bindingsByInstance = new Map<string, typeof bindingRows>();
    for (const row of bindingRows) {
      const existing = bindingsByInstance.get(row.travelerInstanceId);
      if (existing) existing.push(row);
      else bindingsByInstance.set(row.travelerInstanceId, [row]);
    }
    const associationsByInstance = new Map<string, (typeof associationRows)[number]>();
    for (const row of associationRows) {
      associationsByInstance.set(row.travelerInstanceId, row);
    }

    return rows.map((row) => {
      const bindings = bindingsByInstance.get(row.id) ?? [];
      const currentBinding = deriveCurrentBindingRow(bindings);
      const association = associationsByInstance.get(row.id);
      return mapInstance(
        row,
        currentBinding.id,
        association?.id ?? null,
        latestProjectionTime(row.createdAt, currentBinding.boundAt, association?.associatedAt),
      );
    });
  }

  async assertReleasedRevisionState(organizationId: string, revisionId: string) {
    const revision = await this.prisma.travelerRevision.findFirst({
      where: { organizationId, id: revisionId },
      select: { state: true },
    });
    return revision?.state ?? null;
  }

  async assertInstanceState(organizationId: string, instanceId: string) {
    const instance = await this.loadInstance(organizationId, instanceId);
    return instance?.instance.state ?? null;
  }

  private async insertOperations(
    tx: TransactionClient,
    organizationId: string,
    projectId: string,
    revisionId: string,
    operations: readonly {
      id: string;
      sequence: number;
      operationKind: string;
      displayId: string;
      instructionDocumentId: string;
      instructionRevisionId: string;
      mandatory: boolean;
      predecessorSequences: number[];
      processBaseline: unknown;
      executionContract?: unknown;
    }[],
  ): Promise<void> {
    for (const operation of operations) {
      await tx.travelerRevisionOperation.create({
        data: {
          id: operation.id,
          organizationId,
          projectId,
          revisionId,
          sequence: operation.sequence,
          operationKind: operation.operationKind,
          displayId: operation.displayId,
          instructionDocumentId: operation.instructionDocumentId,
          instructionRevisionId: operation.instructionRevisionId,
          mandatory: operation.mandatory,
          predecessorSequences: operation.predecessorSequences,
          processBaselineJson:
            operation.processBaseline === null || operation.processBaseline === undefined
              ? Prisma.DbNull
              : (operation.processBaseline as Prisma.InputJsonValue),
          executionContractJson:
            operation.executionContract === null || operation.executionContract === undefined
              ? Prisma.DbNull
              : (operation.executionContract as Prisma.InputJsonValue),
        },
      });
    }
  }

  private async withIdempotency(
    claim: { organizationId: string; scope: string; key: string; fingerprint: string },
    execute: (transaction: TransactionClient) => Promise<string>,
  ): Promise<string> {
    const run = () =>
      this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.idempotencyRecord.findFirst({
          where: {
            organizationId: claim.organizationId,
            scope: claim.scope,
            key: claim.key,
          },
        });
        if (existing) {
          if (existing.requestFingerprint !== claim.fingerprint) {
            throw new ForgeOpsError(
              'IDEMPOTENCY_KEY_REUSED',
              'This idempotency key was already used for a different command.',
            );
          }
          if (existing.status === 'COMPLETED' && existing.resultRef) {
            return existing.resultRef;
          }
          throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent command is incomplete.');
        }
        await transaction.idempotencyRecord.create({
          data: {
            id: uuidv7(),
            organizationId: claim.organizationId,
            scope: claim.scope,
            key: claim.key,
            requestFingerprint: claim.fingerprint,
            status: 'IN_FLIGHT',
          },
        });
        const resultRef = await execute(transaction);
        if (!resultRef) throw new ForgeOpsError('NOT_FOUND', 'Traveler resource was not found.');
        await transaction.idempotencyRecord.update({
          where: {
            organizationId_scope_key: {
              organizationId: claim.organizationId,
              scope: claim.scope,
              key: claim.key,
            },
          },
          data: { status: 'COMPLETED', resultRef, completedAt: new Date() },
        });
        return resultRef;
      });
    try {
      return await run();
    } catch (error) {
      if (!isIdempotencyClaimConflict(error)) {
        if (isMes3PersistenceConflict(error)) {
          throw new ForgeOpsError(
            'CONFLICT',
            'The MES3 command conflicts with an immutable database invariant.',
          );
        }
        throw error;
      }
      const existing = await this.prisma.idempotencyRecord.findFirst({
        where: {
          organizationId: claim.organizationId,
          scope: claim.scope,
          key: claim.key,
        },
      });
      if (!existing || existing.requestFingerprint !== claim.fingerprint) {
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different command.',
        );
      }
      if (existing.status === 'COMPLETED' && existing.resultRef) return existing.resultRef;
      throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent command is incomplete.');
    }
  }
}
