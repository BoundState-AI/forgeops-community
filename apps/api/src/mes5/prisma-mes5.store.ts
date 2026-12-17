// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps Prisma MES5 store
 * Purpose: Implements atomic genealogy, acceptance, and issued as-built
 * persistence for MEX-12..16 and MEX-12A.
 */

import { Inject, Injectable } from '@nestjs/common';
import {
  MES5_GENERATOR_VERSION,
  MES5_SYNTHETIC_VISIBILITY,
  Mes5AcceptanceResultSchema,
  Mes5AsBuiltManifestSchema,
  Mes5AsBuiltSourceRefSchema,
  Mes5GenealogyEventSchema,
  Mes5IdentitySchema,
  Mes5PersistedGenealogyEdgeSchema,
  assertMes5QuantityConservation,
  canonicalizeJson,
  evaluateMes5Genealogy,
  hashCanonicalJson,
  mes5IdentityStatus,
  mes5QuantityNumber,
  mes5QuantityText,
  resolveMes4aOperationContract,
  type Mes4aOperationContract,
  type Mes5AcceptanceReason,
  type Mes5AcceptanceResult,
  type Mes5AsBuiltDocument,
  type Mes5AsBuiltExportRequest,
  type Mes5AsBuiltManifest,
  type Mes5GenealogyCommand,
  type Mes5GenealogyEvent,
  type Mes5Identity,
  type Mes5IdentityCreateRequest,
  type Mes5LedgerIdentity,
  type Mes5QuantityLedger,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  Mes5Artifact,
  Mes5GenealogyDetail,
  Mes5MutationContext,
  Mes5Store,
  Mes5GenealogyWriteResult,
} from './mes5.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

type IdentityRow = {
  id: string;
  organizationId: string;
  projectId: string;
  identityKind: string;
  displayId: string;
  quantityUnit: string;
  issuedQuantity: unknown;
  remainingQuantity: unknown;
  consumedQuantity: unknown;
  transferredQuantity: unknown;
  scrappedQuantity: unknown;
  quarantinedQuantity: unknown;
  serializedUnitIdentityId: string | null;
  travelerInstanceId: string | null;
  feedstockLotId: string | null;
  markingJson: unknown;
  markingKnown: boolean;
  derivedFromGenealogy: boolean;
};

type EdgeRow = {
  id: string;
  organizationId: string;
  projectId: string;
  edgeType: string;
  ancestorIdentityId: string | null;
  descendantIdentityId: string | null;
  operationInstanceId: string | null;
  quantity: unknown;
  quantityUnit: string;
  erpInventoryDecrement: boolean;
  sourceDigestSha256: string;
  actorPersonId: string;
  actorSessionId: string;
  createdAt: Date;
};

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_key, candidate: unknown) =>
      typeof candidate === 'bigint' ? String(candidate) : candidate,
    ),
  ) as Prisma.InputJsonValue;
}

function decimal(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed))
    throw new ForgeOpsError('INTERNAL', 'MES5 returned a non-numeric quantity.');
  return parsed;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

function refusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function mapIdentity(row: IdentityRow): Mes5Identity {
  const ledger: Mes5LedgerIdentity = {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    identityKind: row.identityKind as Mes5LedgerIdentity['identityKind'],
    quantityUnit: row.quantityUnit,
    issuedQuantity: decimal(row.issuedQuantity),
    remainingQuantity: decimal(row.remainingQuantity),
    consumedQuantity: decimal(row.consumedQuantity),
    transferredQuantity: decimal(row.transferredQuantity),
    scrappedQuantity: decimal(row.scrappedQuantity),
    quarantinedQuantity: decimal(row.quarantinedQuantity),
    serializedUnitIdentityId: row.serializedUnitIdentityId,
    feedstockLotId: row.feedstockLotId,
    markingKnown: row.markingKnown,
  };
  return Mes5IdentitySchema.parse({
    kind: 'MES5_IDENTITY',
    contractVersion: 'forgeops-mes5-genealogy/1.0.0',
    ...ledger,
    displayId: row.displayId,
    status: mes5IdentityStatus(ledger),
    travelerInstanceId: row.travelerInstanceId,
    marking: row.markingJson,
    derivedFromGenealogy: row.derivedFromGenealogy,
    visibility: MES5_SYNTHETIC_VISIBILITY,
  });
}

function mapEdge(row: EdgeRow): Mes5GenealogyEvent {
  return Mes5PersistedGenealogyEdgeSchema.parse({
    kind: 'MES5_GENEALOGY_EVENT',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    edgeType: row.edgeType,
    ancestorIdentityId: row.ancestorIdentityId,
    descendantIdentityId: row.descendantIdentityId,
    operationInstanceId: row.operationInstanceId,
    quantity: decimal(row.quantity),
    quantityUnit: row.quantityUnit,
    erpInventoryDecrement: row.erpInventoryDecrement,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: row.createdAt.toISOString(),
    sourceDigestSha256: row.sourceDigestSha256,
  });
}

function ledgerIdentity(row: IdentityRow): Mes5LedgerIdentity {
  const mapped = mapIdentity(row);
  return {
    id: mapped.id,
    organizationId: mapped.organizationId,
    projectId: mapped.projectId,
    identityKind: mapped.identityKind,
    quantityUnit: mapped.quantityUnit,
    issuedQuantity: mapped.issuedQuantity,
    remainingQuantity: mapped.remainingQuantity,
    consumedQuantity: mapped.consumedQuantity,
    transferredQuantity: mapped.transferredQuantity,
    scrappedQuantity: mapped.scrappedQuantity,
    quarantinedQuantity: mapped.quarantinedQuantity,
    serializedUnitIdentityId: mapped.serializedUnitIdentityId,
    feedstockLotId: mapped.feedstockLotId,
    markingKnown: mapped.markingKnown,
  };
}

function changedLedgerFields(identity: Mes5LedgerIdentity) {
  return {
    issuedQuantity: mes5QuantityText(identity.issuedQuantity),
    remainingQuantity: mes5QuantityText(identity.remainingQuantity),
    consumedQuantity: mes5QuantityText(identity.consumedQuantity),
    transferredQuantity: mes5QuantityText(identity.transferredQuantity),
    scrappedQuantity: mes5QuantityText(identity.scrappedQuantity),
    quarantinedQuantity: mes5QuantityText(identity.quarantinedQuantity),
  };
}

function operationContract(value: unknown, operationKind: string): Mes4aOperationContract {
  if (typeof value === 'object' && value !== null) {
    const parsed = Mes4aOperationContractSchemaSafe(value);
    if (parsed !== null) return parsed;
  }
  try {
    return resolveMes4aOperationContract({ operationKind: operationKind as never });
  } catch {
    return {
      requiredBuyoffRoles: [],
      requiredActualNames: [],
      disagreementTolerance: { amount: 0, unit: 'UNSPECIFIED' },
    };
  }
}

function Mes4aOperationContractSchemaSafe(value: unknown): Mes4aOperationContract | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as {
    requiredBuyoffRoles?: unknown;
    requiredActualNames?: unknown;
    disagreementTolerance?: unknown;
  };
  if (
    !Array.isArray(candidate.requiredBuyoffRoles) ||
    !Array.isArray(candidate.requiredActualNames) ||
    typeof candidate.disagreementTolerance !== 'object' ||
    candidate.disagreementTolerance === null
  )
    return null;
  const tolerance = candidate.disagreementTolerance as { amount?: unknown; unit?: unknown };
  if (typeof tolerance.amount !== 'number' || typeof tolerance.unit !== 'string') return null;
  if (
    !candidate.requiredBuyoffRoles.every(
      (role): role is Mes4aOperationContract['requiredBuyoffRoles'][number] =>
        typeof role === 'string',
    )
  )
    return null;
  if (!candidate.requiredActualNames.every((name): name is string => typeof name === 'string'))
    return null;
  return {
    requiredBuyoffRoles:
      candidate.requiredBuyoffRoles as Mes4aOperationContract['requiredBuyoffRoles'],
    requiredActualNames: candidate.requiredActualNames,
    disagreementTolerance: { amount: tolerance.amount, unit: tolerance.unit },
  };
}

function uuidArrayFromJson(value: unknown, key: string): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const candidate = (value as Record<string, unknown>)[key];
  return Array.isArray(candidate)
    ? candidate.filter((item): item is string => typeof item === 'string')
    : [];
}

function quantityArrayFromJson(value: unknown, key: string): Array<number | string> {
  if (typeof value !== 'object' || value === null) return [];
  const candidate = (value as Record<string, unknown>)[key];
  return Array.isArray(candidate)
    ? candidate.filter(
        (item): item is number | string =>
          (typeof item === 'number' && Number.isFinite(item)) || typeof item === 'string',
      )
    : [];
}

function deterministicSourceId(sourceType: string, value: Prisma.InputJsonValue): string {
  const candidate =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>).id
      : undefined;
  // Preserve the same UUID versions accepted by the issued reference contract,
  // including the UUIDv7 identities generated for new platform records.
  const sourceId = Mes5AsBuiltSourceRefSchema.shape.sourceId.safeParse(candidate);
  if (sourceId.success) return sourceId.data;
  const digest = hashCanonicalJson({ sourceType, value });
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

@Injectable()
export class PrismaMes5Store implements Mes5Store {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listInstanceGenealogy(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<Mes5GenealogyDetail | null> {
    const instance = await this.prisma.travelerInstance.findFirst({
      where: { organizationId, id: travelerInstanceId },
    });
    if (!instance) return null;
    const projectId = instance.projectId;
    const seedIdentities = await this.prisma.mes5GenealogyIdentity.findMany({
      where: { organizationId, projectId, travelerInstanceId },
      orderBy: { createdAt: 'asc' },
    });
    const seedIdentityIds = seedIdentities.map((identity) => identity.id);
    const allEdges =
      seedIdentityIds.length === 0
        ? []
        : await this.prisma.mes5GenealogyEdge.findMany({
            where: { organizationId, projectId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const relatedIds = new Set(seedIdentityIds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of allEdges) {
        const endpoints = [edge.ancestorIdentityId, edge.descendantIdentityId].filter(
          (id): id is string => id !== null,
        );
        if (!endpoints.some((id) => relatedIds.has(id))) continue;
        for (const id of endpoints) {
          if (!relatedIds.has(id)) {
            relatedIds.add(id);
            changed = true;
          }
        }
      }
    }
    const identities = await this.prisma.mes5GenealogyIdentity.findMany({
      where: { organizationId, projectId, id: { in: [...relatedIds] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const edges = allEdges.filter((edge) =>
      [edge.ancestorIdentityId, edge.descendantIdentityId].some(
        (id): id is string => id !== null && relatedIds.has(id),
      ),
    );
    return {
      identities: identities.map((identity) => mapIdentity(identity)),
      edges: edges.map((edge) => mapEdge(edge)),
    };
  }

  async registerIdentity(
    params: Mes5MutationContext & {
      projectId: string;
      identityId: string;
      request: Mes5IdentityCreateRequest;
    },
  ): Promise<Mes5Identity | null> {
    const existing = await this.prisma.mes5GenealogyIdentity.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 identity idempotency key was reused for different content.',
        );
      return mapIdentity(existing);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const issued = params.request.issuedQuantity;
        if (params.request.identityKind === 'SERIALIZED_UNIT' && issued > 0) {
          if (!params.request.travelerInstanceId || !params.request.serializedUnitIdentityId) {
            refusal(
              'UNKNOWN_IDENTITY',
              'A serialized MES5 identity requires both the MES3 serial and traveler instance.',
            );
          }
          const instance = await tx.travelerInstance.findFirst({
            where: {
              organizationId: params.organizationId,
              projectId: params.projectId,
              id: params.request.travelerInstanceId,
            },
          });
          if (
            !instance ||
            instance.serializedUnitIdentityId !== params.request.serializedUnitIdentityId
          )
            refusal(
              'SCOPE_MISMATCH',
              'MES5 serialized identity must match the MES3 traveler serial in the same project.',
            );
        } else if (params.request.identityKind === 'LOT_CONTROLLED' && issued > 0) {
          if (!params.request.feedstockLotId) {
            refusal(
              'UNKNOWN_IDENTITY',
              'A lot-controlled MES5 identity requires a qualified feedstock lot.',
            );
          }
          const lot = await tx.feedstockLot.findFirst({
            where: {
              organizationId: params.organizationId,
              projectId: params.projectId,
              id: params.request.feedstockLotId,
            },
          });
          if (!lot)
            refusal(
              'UNKNOWN_IDENTITY',
              'The qualified feedstock lot is not registered in this project.',
            );
        }
        const created = await tx.mes5GenealogyIdentity.create({
          data: {
            id: params.identityId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            identityKind: params.request.identityKind,
            displayId: params.request.displayId,
            quantityUnit: params.request.quantityUnit,
            issuedQuantity: mes5QuantityText(issued),
            remainingQuantity: mes5QuantityText(issued),
            consumedQuantity: '0',
            transferredQuantity: '0',
            scrappedQuantity: '0',
            quarantinedQuantity: '0',
            serializedUnitIdentityId: params.request.serializedUnitIdentityId ?? null,
            travelerInstanceId: params.request.travelerInstanceId ?? null,
            feedstockLotId: params.request.feedstockLotId ?? null,
            markingJson: asJson(params.request.marking ?? MES5_SYNTHETIC_VISIBILITY.marking),
            markingKnown: params.request.markingKnown,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.genealogy.write',
          objectType: 'Mes5GenealogyIdentity',
          objectId: params.identityId,
          summary: 'Registered a MES5 serialized or lot-controlled identity.',
          details: {
            identityKind: params.request.identityKind,
            displayId: params.request.displayId,
            issuedQuantity: issued,
          },
        });
        return created;
      });
      return mapIdentity(row);
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes5GenealogyIdentity.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced) throw error;
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 identity idempotency key was reused for different content.',
        );
      return mapIdentity(raced);
    }
  }

  async appendGenealogy(
    params: Mes5MutationContext & {
      projectId: string;
      operationId: string;
      edgeId: string;
      request: Mes5GenealogyCommand;
    },
  ): Promise<Mes5GenealogyWriteResult | null> {
    const existing = await this.prisma.mes5GenealogyOperation.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 genealogy idempotency key was reused for different content.',
        );
      return this.loadGenealogyWriteResult(params.organizationId, existing.id);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        let outputId = params.request.descendantIdentityId ?? null;
        const ancestorIds =
          params.request.ancestorIdentityIds ??
          (params.request.ancestorIdentityId ? [params.request.ancestorIdentityId] : []);
        if (params.request.outputIdentity) {
          if (outputId !== null)
            refusal(
              'IDENTITY_REUSE',
              'A genealogy output is either newly created or references an existing identity, never both.',
            );
          outputId = uuidv7();
          const output = params.request.outputIdentity;
          if (output.issuedQuantity !== 0)
            refusal(
              'IDENTITY_REUSE',
              'A genealogy output identity must begin unissued and receive quantity from its edge.',
            );
          const outputKey = `${params.idempotencyKey}:output`.slice(0, 200);
          const outputFingerprint = hashCanonicalJson({ request: params.request, outputId });
          await tx.mes5GenealogyIdentity.create({
            data: {
              id: outputId,
              organizationId: params.organizationId,
              projectId: params.projectId,
              identityKind: output.identityKind,
              displayId: output.displayId,
              quantityUnit: output.quantityUnit,
              issuedQuantity: '0',
              remainingQuantity: '0',
              consumedQuantity: '0',
              transferredQuantity: '0',
              scrappedQuantity: '0',
              quarantinedQuantity: '0',
              serializedUnitIdentityId: output.serializedUnitIdentityId ?? null,
              travelerInstanceId: output.travelerInstanceId ?? null,
              feedstockLotId: output.feedstockLotId ?? null,
              markingJson: asJson(output.marking ?? MES5_SYNTHETIC_VISIBILITY.marking),
              markingKnown: output.markingKnown,
              derivedFromGenealogy: true,
              idempotencyKey: outputKey,
              requestFingerprint: outputFingerprint,
              createdByPersonId: params.actorPersonId,
              createdBySessionId: params.actorSessionId,
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.genealogy.write',
            objectType: 'Mes5GenealogyIdentity',
            objectId: outputId,
            summary: 'Registered an unissued MES5 genealogy output identity.',
            details: { outputOfOperation: params.operationId, displayId: output.displayId },
          });
        }

        const eventBase = {
          kind: 'MES5_GENEALOGY_EVENT' as const,
          id: params.edgeId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          edgeType: params.request.edgeType,
          ancestorIdentityId: ancestorIds[0] ?? null,
          ancestorIdentityIds: ancestorIds.length > 1 ? ancestorIds : undefined,
          ancestorQuantities: params.request.ancestorQuantities,
          descendantIdentityId: outputId,
          operationInstanceId: params.request.operationInstanceId ?? null,
          quantity: params.request.quantity,
          quantityUnit: params.request.quantityUnit,
          erpInventoryDecrement: false as const,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: new Date().toISOString(),
        };
        const identityIds = [...ancestorIds, eventBase.descendantIdentityId]
          .filter((id): id is string => id !== null)
          .filter((id, index, all) => all.indexOf(id) === index)
          .sort();
        for (const identityId of identityIds) {
          await tx.$queryRaw(
            Prisma.sql`SELECT 1 FROM "mes5_genealogy_identities" WHERE "organization_id" = ${params.organizationId}::uuid AND "mes5_genealogy_identity_id" = ${identityId}::uuid FOR UPDATE`,
          );
        }
        const locked =
          identityIds.length === 0
            ? []
            : await tx.mes5GenealogyIdentity.findMany({
                where: { organizationId: params.organizationId, id: { in: identityIds } },
              });
        if (locked.length !== identityIds.length)
          refusal(
            'UNKNOWN_IDENTITY',
            'Every genealogy endpoint must be a registered MES5 identity.',
          );
        if (locked.some((identity) => identity.projectId !== params.projectId))
          refusal('SCOPE_MISMATCH', 'Genealogy edges cannot cross project or organization scope.');

        const sourceSnapshot = {
          edgeType: eventBase.edgeType,
          ancestorIdentityIds: ancestorIds,
          ancestorQuantities:
            params.request.ancestorQuantities ?? ancestorIds.map(() => eventBase.quantity),
          quantity: eventBase.quantity,
          quantityUnit: eventBase.quantityUnit,
          operationInstanceId: eventBase.operationInstanceId,
          evidenceRecordIds: params.request.evidenceRecordIds,
          identities: locked
            .map((identity) => mapIdentity(identity))
            .sort((left, right) => left.id.localeCompare(right.id)),
        };
        if (params.request.evidenceRecordIds.length > 0) {
          const evidence = await tx.evidenceRecord.findMany({
            where: {
              organizationId: params.organizationId,
              id: { in: params.request.evidenceRecordIds },
            },
          });
          if (evidence.length !== new Set(params.request.evidenceRecordIds).size) {
            refusal(
              'UNKNOWN_IDENTITY',
              'Every MES5 genealogy evidence reference must belong to the same organization.',
            );
          }
        }
        const event = Mes5GenealogyEventSchema.parse({
          ...eventBase,
          sourceDigestSha256: hashCanonicalJson(sourceSnapshot),
        });
        if (event.operationInstanceId) {
          const operation = await tx.mesOperationInstance.findFirst({
            where: {
              organizationId: params.organizationId,
              projectId: params.projectId,
              id: event.operationInstanceId,
            },
          });
          if (!operation)
            refusal(
              'OPERATION_BINDING_MISSING',
              'Genealogy must bind to an operation in the same project.',
            );
        }
        const ledger: Record<string, Mes5LedgerIdentity> = Object.fromEntries(
          locked.map((identity) => [identity.id, ledgerIdentity(identity)]),
        );
        const evaluated = evaluateMes5Genealogy(ledger, event);
        if (!evaluated.ok) refusal(evaluated.code, evaluated.message);
        const conserved = assertMes5QuantityConservation(evaluated.value);
        if (!conserved.ok) refusal(conserved.code, conserved.message);

        await tx.mes5GenealogyOperation.create({
          data: {
            id: params.operationId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            operationType: event.edgeType,
            sourceSnapshot: asJson(sourceSnapshot),
            sourceSnapshotSha256: event.sourceDigestSha256,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.genealogy.write',
          objectType: 'Mes5GenealogyOperation',
          objectId: params.operationId,
          summary: `Committed MES5 ${event.edgeType.toLowerCase()} genealogy operation.`,
          details: { edgeId: params.edgeId, sourceDigestSha256: event.sourceDigestSha256 },
        });

        await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes5_projection', 'on', true)`);
        const beforeById = new Map(
          locked.map((identity) => [identity.id, ledgerIdentity(identity)]),
        );
        for (const identityId of identityIds) {
          const before = beforeById.get(identityId);
          const after = evaluated.value[identityId];
          if (!before || !after) continue;
          const beforeDigest = hashCanonicalJson(changedLedgerFields(before));
          const afterDigest = hashCanonicalJson(changedLedgerFields(after));
          if (beforeDigest === afterDigest) continue;
          await tx.mes5GenealogyIdentity.update({
            where: { id: identityId },
            data: changedLedgerFields(after),
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.genealogy.write',
            objectType: 'Mes5GenealogyIdentity',
            objectId: identityId,
            summary: 'Advanced a MES5 quantity ledger in the same transaction as its edge.',
            details: {
              operationId: params.operationId,
              edgeId: params.edgeId,
              beforeDigest,
              afterDigest,
            },
          });
        }
        const edgeAncestors = ancestorIds.length > 0 ? ancestorIds : [null];
        const edgeIds = [params.edgeId, ...edgeAncestors.slice(1).map(() => uuidv7())];
        const edgeEvents = edgeAncestors.map((ancestorIdentityId, index) =>
          Mes5PersistedGenealogyEdgeSchema.parse({
            ...event,
            id: edgeIds[index],
            ancestorIdentityId,
            ancestorIdentityIds: undefined,
            ancestorQuantities: undefined,
            quantity: event.ancestorQuantities?.[index] ?? event.quantity,
          }),
        );
        const primaryEdge = edgeEvents[0];
        if (!primaryEdge) {
          throw new ForgeOpsError('INTERNAL', 'A genealogy operation did not produce an edge.');
        }
        for (const edgeEvent of edgeEvents) {
          await tx.mes5GenealogyEdge.create({
            data: {
              id: edgeEvent.id,
              organizationId: params.organizationId,
              projectId: params.projectId,
              operationId: params.operationId,
              edgeType: edgeEvent.edgeType,
              ancestorIdentityId: edgeEvent.ancestorIdentityId,
              descendantIdentityId: edgeEvent.descendantIdentityId,
              operationInstanceId: edgeEvent.operationInstanceId,
              quantity: mes5QuantityText(mes5QuantityNumber(edgeEvent.quantity)),
              quantityUnit: edgeEvent.quantityUnit,
              erpInventoryDecrement: false,
              sourceDigestSha256: edgeEvent.sourceDigestSha256,
              actorPersonId: params.actorPersonId,
              actorSessionId: params.actorSessionId,
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.genealogy.write',
            objectType: 'Mes5GenealogyEdge',
            objectId: edgeEvent.id,
            summary: `Recorded an append-only MES5 ${edgeEvent.edgeType.toLowerCase()} edge.`,
            details: {
              operationId: params.operationId,
              ancestorIdentityId: edgeEvent.ancestorIdentityId,
              descendantIdentityId: edgeEvent.descendantIdentityId,
              quantity: edgeEvent.quantity,
              quantityUnit: edgeEvent.quantityUnit,
            },
          });
        }
        const resultIdentities = await tx.mes5GenealogyIdentity.findMany({
          where: { organizationId: params.organizationId, id: { in: identityIds } },
        });
        return {
          operationId: params.operationId,
          edge: primaryEdge,
          edges: edgeEvents,
          identities: resultIdentities.map((identity) => mapIdentity(identity)),
        };
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes5GenealogyOperation.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced) throw error;
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 genealogy idempotency key was reused for different content.',
        );
      return this.loadGenealogyWriteResult(params.organizationId, raced.id);
    }
  }

  private async loadGenealogyWriteResult(
    organizationId: string,
    operationId: string,
  ): Promise<Mes5GenealogyWriteResult> {
    const edges = await this.prisma.mes5GenealogyEdge.findMany({
      where: { organizationId, operationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const edge = edges[0];
    if (!edge)
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The MES5 idempotent operation has no committed edge.',
      );
    const ids = edges
      .flatMap((candidate) => [candidate.ancestorIdentityId, candidate.descendantIdentityId])
      .filter((id): id is string => id !== null)
      .filter((id, index, all) => all.indexOf(id) === index);
    const identities = await this.prisma.mes5GenealogyIdentity.findMany({
      where: { organizationId, id: { in: ids } },
    });
    return {
      operationId,
      edge: mapEdge(edge),
      edges: edges.map((candidate) => mapEdge(candidate)),
      identities: identities.map((identity) => mapIdentity(identity)),
    };
  }

  async evaluateAcceptance(
    params: Mes5MutationContext & {
      travelerInstanceId: string;
      request: { cutoff?: string };
      evaluationId: string;
    },
  ): Promise<Mes5AcceptanceResult | null> {
    const cutoff = new Date(params.request.cutoff ?? new Date().toISOString());
    const existing = await this.prisma.mes5AcceptanceEvaluation.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 acceptance idempotency key was reused for different content.',
        );
      return this.mapAcceptance(existing);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const instance = await tx.travelerInstance.findFirst({
          where: { organizationId: params.organizationId, id: params.travelerInstanceId },
        });
        if (!instance) return null;
        const projectId = instance.projectId;
        const computed = await this.collectAsBuilt(
          tx,
          params.organizationId,
          projectId,
          params.travelerInstanceId,
          cutoff,
        );
        if (!computed) return null;
        const result = Mes5AcceptanceResultSchema.parse({
          ...computed.acceptance,
          issuedArtifactId: null,
        });
        await tx.mes5AcceptanceEvaluation.create({
          data: {
            id: params.evaluationId,
            organizationId: params.organizationId,
            projectId,
            travelerInstanceId: params.travelerInstanceId,
            cutoff,
            evaluatedAt: new Date(computed.acceptance.evaluatedAt),
            accepted: result.accepted,
            reasons: asJson(result.reasons),
            sourceDigestSha256: result.sourceDigestSha256,
            issuedArtifactId: null,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.acceptance.evaluate',
          objectType: 'Mes5AcceptanceEvaluation',
          objectId: params.evaluationId,
          summary: result.accepted
            ? 'Accepted the MES5 traveler through all deterministic gates.'
            : 'Recorded a fail-closed MES5 acceptance result.',
          details: {
            travelerInstanceId: params.travelerInstanceId,
            cutoff: cutoff.toISOString(),
            reasonCodes: result.reasons.map((reason) => reason.code),
            sourceDigestSha256: result.sourceDigestSha256,
          },
        });
        return result;
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes5AcceptanceEvaluation.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced) throw error;
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 acceptance idempotency key was reused for different content.',
        );
      return this.mapAcceptance(raced);
    }
  }

  async issueAsBuilt(
    params: Mes5MutationContext & {
      travelerInstanceId: string;
      request: Mes5AsBuiltExportRequest;
      artifactId: string;
    },
  ): Promise<Mes5Artifact | null> {
    const cutoff = new Date(params.request.cutoff ?? new Date().toISOString());
    const existingByKey = await this.prisma.mes5AsBuiltArtifact.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existingByKey) {
      if (existingByKey.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES5 as-built idempotency key was reused for different content.',
        );
      return this.mapArtifact(existingByKey);
    }
    const instance = await this.prisma.travelerInstance.findFirst({
      where: { organizationId: params.organizationId, id: params.travelerInstanceId },
    });
    if (!instance) return null;
    const projectId = instance.projectId;
    const existingAtCutoff = await this.prisma.mes5AsBuiltArtifact.findFirst({
      where: {
        organizationId: params.organizationId,
        projectId,
        travelerInstanceId: params.travelerInstanceId,
        cutoff,
      },
    });
    if (existingAtCutoff) return this.mapArtifact(existingAtCutoff);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const computed = await this.collectAsBuilt(
          tx,
          params.organizationId,
          projectId,
          params.travelerInstanceId,
          cutoff,
        );
        if (!computed) return null;
        if (!computed.acceptance.accepted)
          refusal(
            'GATE_OPEN_ITEM',
            'An MES5 as-built artifact cannot be issued while acceptance gates are open.',
          );
        const content = Buffer.from(canonicalizeJson(computed.document), 'utf8');
        const contentSha256 = hashCanonicalJson(computed.document);
        const inputSnapshotSha256 = hashCanonicalJson(computed.document);
        await tx.mes5AsBuiltArtifact.create({
          data: {
            id: params.artifactId,
            organizationId: params.organizationId,
            projectId,
            travelerInstanceId: params.travelerInstanceId,
            cutoff,
            manifest: asJson(computed.manifest),
            content,
            contentSha256,
            inputSnapshot: asJson(computed.document),
            inputSnapshotSha256,
            markingJson: asJson(computed.manifest.marking),
            generatorVersion: MES5_GENERATOR_VERSION,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            issuedByPersonId: params.actorPersonId,
            issuedBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.as-built.export',
          objectType: 'Mes5AsBuiltArtifact',
          objectId: params.artifactId,
          summary: 'Issued an immutable MES5 as-built artifact.',
          details: {
            travelerInstanceId: params.travelerInstanceId,
            cutoff: cutoff.toISOString(),
            contentSha256,
            sourceDigestSha256: computed.acceptance.sourceDigestSha256,
          },
        });
        const artifact = await tx.mes5AsBuiltArtifact.findFirst({
          where: { organizationId: params.organizationId, id: params.artifactId },
        });
        return artifact ? this.mapArtifact(artifact) : null;
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes5AsBuiltArtifact.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (raced) {
        if (raced.requestFingerprint !== params.requestFingerprint)
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'MES5 as-built idempotency key was reused for different content.',
          );
        return this.mapArtifact(raced);
      }
      const cutoffArtifact = await this.prisma.mes5AsBuiltArtifact.findFirst({
        where: {
          organizationId: params.organizationId,
          projectId,
          travelerInstanceId: params.travelerInstanceId,
          cutoff,
        },
      });
      if (cutoffArtifact) return this.mapArtifact(cutoffArtifact);
      throw error;
    }
  }

  async loadArtifact(organizationId: string, artifactId: string): Promise<Mes5Artifact | null> {
    const row = await this.prisma.mes5AsBuiltArtifact.findFirst({
      where: { organizationId, id: artifactId },
    });
    return row ? this.mapArtifact(row) : null;
  }

  async loadLatestArtifact(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<Mes5Artifact | null> {
    const row = await this.prisma.mes5AsBuiltArtifact.findFirst({
      where: { organizationId, travelerInstanceId },
      orderBy: [{ cutoff: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    return row ? this.mapArtifact(row) : null;
  }

  private mapAcceptance(row: {
    travelerInstanceId: string;
    organizationId: string;
    projectId: string;
    cutoff: Date;
    evaluatedAt: Date;
    accepted: boolean;
    reasons: unknown;
    sourceDigestSha256: string;
    issuedArtifactId: string | null;
  }): Mes5AcceptanceResult {
    return Mes5AcceptanceResultSchema.parse({
      contractVersion: 'forgeops-mes5-genealogy/1.0.0',
      travelerInstanceId: row.travelerInstanceId,
      organizationId: row.organizationId,
      projectId: row.projectId,
      evaluatedAt: row.evaluatedAt.toISOString(),
      cutoff: row.cutoff.toISOString(),
      accepted: row.accepted,
      reasons: row.reasons,
      sourceDigestSha256: row.sourceDigestSha256,
      issuedArtifactId: row.issuedArtifactId,
    });
  }

  private mapArtifact(row: {
    id: string;
    organizationId: string;
    projectId: string;
    travelerInstanceId: string;
    cutoff: Date;
    manifest: unknown;
    content: Uint8Array;
    contentSha256: string;
    inputSnapshot: unknown;
    inputSnapshotSha256: string;
    markingJson: unknown;
    generatorVersion: string;
    issuedByPersonId: string;
    issuedBySessionId: string;
    createdAt: Date;
  }): Mes5Artifact {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      travelerInstanceId: row.travelerInstanceId,
      cutoff: row.cutoff.toISOString(),
      manifest: Mes5AsBuiltManifestSchema.parse(row.manifest),
      content: row.content,
      contentSha256: row.contentSha256,
      inputSnapshot: (row.inputSnapshot && typeof row.inputSnapshot === 'object'
        ? row.inputSnapshot
        : {}) as Record<string, unknown>,
      inputSnapshotSha256: row.inputSnapshotSha256,
      marking: row.markingJson,
      generatorVersion: row.generatorVersion,
      issuedByPersonId: row.issuedByPersonId,
      issuedBySessionId: row.issuedBySessionId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async collectAsBuilt(
    tx: TransactionClient,
    organizationId: string,
    projectId: string,
    travelerInstanceId: string,
    cutoff: Date,
  ): Promise<{
    acceptance: Omit<Mes5AcceptanceResult, 'issuedArtifactId'>;
    manifest: Mes5AsBuiltManifest;
    document: Mes5AsBuiltDocument;
  } | null> {
    const instance = await tx.travelerInstance.findFirst({
      where: { organizationId, projectId, id: travelerInstanceId, createdAt: { lte: cutoff } },
    });
    if (!instance) return null;
    const binding = await tx.travelerInstanceRevisionBinding.findFirst({
      where: { organizationId, projectId, travelerInstanceId, boundAt: { lte: cutoff } },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
    });
    const revision = binding
      ? await tx.travelerRevision.findFirst({
          where: {
            organizationId,
            projectId,
            id: binding.revisionId,
            createdAt: { lte: cutoff },
          },
        })
      : null;
    const definition = await tx.travelerDefinition.findFirst({
      where: {
        organizationId,
        projectId,
        id: instance.definitionId,
        createdAt: { lte: cutoff },
      },
    });
    const erpAssociation = await tx.travelerErpWorkOrderAssociation.findFirst({
      where: {
        organizationId,
        projectId,
        travelerInstanceId,
        associatedAt: { lte: cutoff },
      },
      orderBy: [{ associatedAt: 'desc' }, { id: 'desc' }],
    });
    const erpObservation = erpAssociation
      ? await tx.travelerErpWorkOrderObservation.findFirst({
          where: {
            organizationId,
            projectId,
            id: erpAssociation.observationId,
            createdAt: { lte: cutoff },
          },
        })
      : null;
    const revisionOperations = revision
      ? await tx.travelerRevisionOperation.findMany({
          where: { organizationId, projectId, revisionId: revision.id, createdAt: { lte: cutoff } },
          orderBy: [{ sequence: 'asc' }, { id: 'asc' }],
        })
      : [];
    const operationRows = await tx.mesOperationInstance.findMany({
      where: { organizationId, projectId, travelerInstanceId, createdAt: { lte: cutoff } },
      orderBy: [{ sequence: 'asc' }, { executionCycle: 'asc' }],
    });
    const operationIds = operationRows.map((operation) => operation.id);
    const transitionRows =
      operationIds.length === 0
        ? []
        : await tx.mesOperationTransition.findMany({
            where: {
              organizationId,
              projectId,
              operationInstanceId: { in: operationIds },
              commitTime: { lte: cutoff },
            },
            orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
          });
    const actualRows =
      operationIds.length === 0
        ? []
        : await tx.mesProcessValue.findMany({
            where: {
              organizationId,
              projectId,
              operationInstanceId: { in: operationIds },
              commitTime: { lte: cutoff },
            },
            orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
          });
    const buyoffRows =
      operationIds.length === 0
        ? []
        : await tx.mesOperationBuyoff.findMany({
            where: {
              organizationId,
              projectId,
              operationInstanceId: { in: operationIds },
              commitTime: { lte: cutoff },
            },
            orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
          });
    const startCheckRows =
      operationIds.length === 0
        ? []
        : await tx.mesOperationStartCheck.findMany({
            where: {
              organizationId,
              projectId,
              operationInstanceId: { in: operationIds },
              commitTime: { lte: cutoff },
            },
            orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
          });

    const allIdentities = await tx.mes5GenealogyIdentity.findMany({
      where: { organizationId, projectId, createdAt: { lte: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const allEdges = await tx.mes5GenealogyEdge.findMany({
      where: { organizationId, projectId, createdAt: { lte: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const allEdgesForBase = await tx.mes5GenealogyEdge.findMany({
      where: { organizationId, projectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const serialIdentityId = instance.serializedUnitIdentityId;
    const mes5SerialIdentityIds = allIdentities
      .filter(
        (identity) =>
          identity.serializedUnitIdentityId === serialIdentityId ||
          identity.travelerInstanceId === travelerInstanceId,
      )
      .map((identity) => identity.id);
    const relatedIds = new Set<string>([serialIdentityId, ...mes5SerialIdentityIds]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of allEdges) {
        const endpoints = [edge.ancestorIdentityId, edge.descendantIdentityId].filter(
          (id): id is string => id !== null,
        );
        if (endpoints.some((id) => relatedIds.has(id))) {
          for (const id of endpoints) {
            if (!relatedIds.has(id)) {
              relatedIds.add(id);
              changed = true;
            }
          }
        }
      }
    }
    const identityRows = allIdentities.filter((identity) => relatedIds.has(identity.id));
    const edgeRows = allEdges.filter((edge) => {
      const endpoints = [edge.ancestorIdentityId, edge.descendantIdentityId].filter(
        (id): id is string => id !== null,
      );
      return endpoints.some((id) => relatedIds.has(id));
    });
    const genealogyOperationIds = [...new Set(edgeRows.map((edge) => edge.operationId))];
    const genealogyOperationRows =
      genealogyOperationIds.length === 0
        ? []
        : await tx.mes5GenealogyOperation.findMany({
            where: {
              organizationId,
              projectId,
              id: { in: genealogyOperationIds },
              createdAt: { lte: cutoff },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });

    const snapshotLedger: Record<string, Mes5LedgerIdentity> = Object.fromEntries(
      identityRows.map((identity) => {
        const incomingIssued = allEdgesForBase
          .filter(
            (edge) =>
              edge.descendantIdentityId === identity.id &&
              ['ISSUE', 'SPLIT', 'MERGE', 'TRANSFORM'].includes(edge.edgeType),
          )
          .reduce((total, edge) => total + decimal(edge.quantity), 0);
        const initialIssued = Math.max(0, decimal(identity.issuedQuantity) - incomingIssued);
        return [
          identity.id,
          {
            id: identity.id,
            organizationId: identity.organizationId,
            projectId: identity.projectId,
            identityKind: identity.identityKind as Mes5LedgerIdentity['identityKind'],
            quantityUnit: identity.quantityUnit,
            issuedQuantity: initialIssued,
            remainingQuantity: initialIssued,
            consumedQuantity: 0,
            transferredQuantity: 0,
            scrappedQuantity: 0,
            quarantinedQuantity: 0,
            serializedUnitIdentityId: identity.serializedUnitIdentityId,
            feedstockLotId: identity.feedstockLotId,
            markingKnown: identity.markingKnown,
          } satisfies Mes5LedgerIdentity,
        ];
      }),
    );
    let genealogyAtCutoff: Mes5QuantityLedger = snapshotLedger;
    let genealogyInvalid = false;
    const edgeRowsByOperation = new Map<string, typeof edgeRows>();
    for (const edge of edgeRows) {
      const operationEdges = edgeRowsByOperation.get(edge.operationId) ?? [];
      operationEdges.push(edge);
      edgeRowsByOperation.set(edge.operationId, operationEdges);
    }
    const replayedOperationIds = new Set<string>();
    for (const operation of genealogyOperationRows) {
      const operationEdges = edgeRowsByOperation.get(operation.id) ?? [];
      if (operationEdges.length === 0) continue;
      const firstEdge = operationEdges[0];
      if (!firstEdge) continue;
      const sourceSnapshot = operation.sourceSnapshot;
      const ancestorIdentityIds = uuidArrayFromJson(sourceSnapshot, 'ancestorIdentityIds');
      const ancestorQuantities = quantityArrayFromJson(sourceSnapshot, 'ancestorQuantities');
      const replayEvent = Mes5GenealogyEventSchema.parse({
        ...mapEdge(firstEdge),
        ...(operationEdges.length > 1 || ancestorIdentityIds.length > 1
          ? {
              ancestorIdentityIds:
                ancestorIdentityIds.length > 0
                  ? ancestorIdentityIds
                  : operationEdges.flatMap((edge) =>
                      edge.ancestorIdentityId ? [edge.ancestorIdentityId] : [],
                    ),
              ancestorQuantities:
                ancestorQuantities.length > 0
                  ? ancestorQuantities
                  : operationEdges.map((edge) => decimal(edge.quantity)),
            }
          : {}),
      });
      const evaluated = evaluateMes5Genealogy(genealogyAtCutoff, replayEvent);
      replayedOperationIds.add(operation.id);
      if (!evaluated.ok) {
        genealogyInvalid = true;
        break;
      }
      genealogyAtCutoff = evaluated.value;
    }
    if (!genealogyInvalid && edgeRows.some((edge) => !replayedOperationIds.has(edge.operationId)))
      genealogyInvalid = true;
    const snapshotIdentityRows = identityRows.map((identity) => {
      const ledger = genealogyAtCutoff[identity.id];
      return ledger
        ? {
            ...identity,
            issuedQuantity: mes5QuantityText(ledger.issuedQuantity),
            remainingQuantity: mes5QuantityText(ledger.remainingQuantity),
            consumedQuantity: mes5QuantityText(ledger.consumedQuantity),
            transferredQuantity: mes5QuantityText(ledger.transferredQuantity),
            scrappedQuantity: mes5QuantityText(ledger.scrappedQuantity),
            quarantinedQuantity: mes5QuantityText(ledger.quarantinedQuantity),
          }
        : identity;
    });

    const ncrRows = await tx.mesNcr.findMany({
      where: {
        organizationId,
        projectId,
        sourceTravelerInstanceId: travelerInstanceId,
        createdAt: { lte: cutoff },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const ncrIds = ncrRows.map((ncr) => ncr.id);
    const ncrTransitions =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrTransition.findMany({
            where: {
              organizationId,
              projectId,
              ncrId: { in: ncrIds },
              observedAt: { lte: cutoff },
            },
            orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
          });
    const ncrContainments =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrContainment.findMany({
            where: {
              organizationId,
              projectId,
              ncrId: { in: ncrIds },
              observedAt: { lte: cutoff },
            },
            orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
          });
    const ncrScopes =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrAffectedScope.findMany({
            where: {
              organizationId,
              projectId,
              ncrId: { in: ncrIds },
              observedAt: { lte: cutoff },
            },
            orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
          });
    const ncrDecisions =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrBoardDecision.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrVotes =
      ncrDecisions.length === 0
        ? []
        : await tx.mesNcrBoardVote.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrDispositionOperations =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrDispositionOperation.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrEscapes =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrEscapeRecord.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrEffectiveness =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrEffectivenessEvent.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrPackages =
      ncrIds.length === 0
        ? []
        : await tx.mesNcrDispositionPackage.findMany({
            where: { organizationId, projectId, ncrId: { in: ncrIds }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const ncrStateAtCutoff = new Map(ncrRows.map((ncr) => [ncr.id, 'OPEN']));
    for (const transition of ncrTransitions)
      ncrStateAtCutoff.set(transition.ncrId, transition.toState);
    const containmentAtCutoff = new Map(
      ncrRows.map((ncr) => [
        ncr.id,
        { recordHoldState: 'OPEN', physicalQuarantineState: 'RELEASED' },
      ]),
    );
    for (const containment of ncrContainments) {
      const current = containmentAtCutoff.get(containment.ncrId);
      if (!current) continue;
      const state = containment.action === 'PLACE' ? 'OPEN' : 'RELEASED';
      if (containment.kind === 'RECORD_HOLD') current.recordHoldState = state;
      else current.physicalQuarantineState = state;
    }
    const latestApprovedDecision = new Map<string, (typeof ncrDecisions)[number]>();
    for (const decision of ncrDecisions) {
      if (decision.approved) latestApprovedDecision.set(decision.ncrId, decision);
    }
    const latestAcceptedScope = new Map<string, (typeof ncrScopes)[number]>();
    for (const scope of ncrScopes) {
      if (scope.decision !== 'REJECT') latestAcceptedScope.set(scope.ncrId, scope);
      else latestAcceptedScope.delete(scope.ncrId);
    }
    const ncrAtCutoff = ncrRows.map((ncr) => {
      const containment = containmentAtCutoff.get(ncr.id);
      const decision = latestApprovedDecision.get(ncr.id);
      const scope = latestAcceptedScope.get(ncr.id);
      const state = ncrStateAtCutoff.get(ncr.id) ?? 'OPEN';
      const closedAt =
        state === 'CLOSED' && ncr.closedAt && ncr.closedAt <= cutoff ? ncr.closedAt : null;
      return {
        ...ncr,
        state,
        recordHoldState: containment?.recordHoldState ?? 'OPEN',
        physicalQuarantineState: containment?.physicalQuarantineState ?? 'RELEASED',
        disposition: decision?.disposition ?? null,
        acceptanceBlocked: state !== 'CLOSED',
        acceptedAffectedItems: scope?.acceptedItems ?? [],
        closureWorkItemId: closedAt ? ncr.closureWorkItemId : null,
        closedAt,
        updatedAt: ncr.createdAt,
      };
    });
    const closureWorkItemIds = ncrAtCutoff
      .map((ncr) => ncr.closureWorkItemId)
      .filter((id): id is string => id !== null);
    const closureWorkItems =
      closureWorkItemIds.length === 0
        ? []
        : await tx.workItem.findMany({
            where: {
              organizationId,
              projectId,
              id: { in: closureWorkItemIds },
              createdAt: { lte: cutoff },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const closureWorkItemSnapshots =
      closureWorkItemIds.length === 0
        ? []
        : await tx.workItemVersionSnapshot.findMany({
            where: {
              organizationId,
              workItemId: { in: closureWorkItemIds },
              snapshotAt: { lte: cutoff },
            },
            orderBy: [{ snapshotAt: 'asc' }, { id: 'asc' }],
          });
    const closureWorkItemTransitions =
      closureWorkItemIds.length === 0
        ? []
        : await tx.workItemTransition.findMany({
            where: {
              organizationId,
              workItemId: { in: closureWorkItemIds },
              occurredAt: { lte: cutoff },
            },
            orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
          });
    const closureWorkItemStateAtCutoff = new Map<string, string>();
    for (const workItem of closureWorkItems) {
      const snapshots = closureWorkItemSnapshots.filter(
        (snapshot) => snapshot.workItemId === workItem.id,
      );
      const transitions = closureWorkItemTransitions.filter(
        (transition) => transition.workItemId === workItem.id,
      );
      const latestSnapshot = snapshots.at(-1);
      const latestTransition = transitions.at(-1);
      closureWorkItemStateAtCutoff.set(
        workItem.id,
        latestTransition?.toState ?? latestSnapshot?.state ?? workItem.state,
      );
    }
    const effectiveClosureWorkItems = closureWorkItems.map((workItem) => ({
      ...workItem,
      state: closureWorkItemStateAtCutoff.get(workItem.id) ?? workItem.state,
    }));

    const instructionRevisionIds = [
      ...new Set(revisionOperations.map((operation) => operation.instructionRevisionId)),
    ];
    const instructionRevisions =
      instructionRevisionIds.length === 0
        ? []
        : await tx.documentRevision.findMany({
            where: {
              organizationId,
              id: { in: instructionRevisionIds },
              createdAt: { lte: cutoff },
            },
          });
    const baselineIds = [revision?.processBaselineId].filter(
      (id): id is string => id !== undefined,
    );
    const baselines =
      baselineIds.length === 0
        ? []
        : await tx.configurationBaseline.findMany({
            where: { organizationId, id: { in: baselineIds }, createdAt: { lte: cutoff } },
          });
    const deviations = await tx.qualificationDeviation.findMany({
      where: { organizationId, projectId, createdAt: { lte: cutoff } },
      orderBy: { createdAt: 'asc' },
    });
    const requiredEvidenceIds = [
      ...genealogyOperationRows.flatMap((operation) =>
        uuidArrayFromJson(operation.sourceSnapshot, 'evidenceRecordIds'),
      ),
      ...operationRows.flatMap((operation) => [
        ...uuidArrayFromJson(operation.executionContractJson, 'requiredEvidenceIds'),
        ...uuidArrayFromJson(operation.executionContractJson, 'evidenceRecordIds'),
      ]),
      ...revisionOperations.flatMap((operation) => [
        ...uuidArrayFromJson(operation.executionContractJson, 'requiredEvidenceIds'),
        ...uuidArrayFromJson(operation.processBaselineJson, 'requiredEvidenceIds'),
      ]),
    ];
    const evidenceIdsToLoad = [...new Set(requiredEvidenceIds)];
    const evidenceRecords =
      evidenceIdsToLoad.length === 0
        ? []
        : await tx.evidenceRecord.findMany({
            where: { organizationId, id: { in: evidenceIdsToLoad }, createdAt: { lte: cutoff } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const evidenceIds = evidenceRecords.map((record) => record.id);
    const evidenceVerifications =
      evidenceIds.length === 0
        ? []
        : await tx.evidenceVerificationEvent.findMany({
            where: {
              organizationId,
              evidenceObjectId: { in: evidenceIds },
              verifiedAt: { lte: cutoff },
            },
            orderBy: [{ verifiedAt: 'asc' }, { id: 'asc' }],
          });

    const reasons: Mes5AcceptanceReason[] = [];
    const addReason = (
      code: Mes5AcceptanceReason['code'],
      message: string,
      subjectId: string | null,
    ) => {
      if (!reasons.some((reason) => reason.code === code && reason.subjectId === subjectId))
        reasons.push({ code, message, subjectId });
    };
    if (!binding || !revision || !definition)
      addReason(
        'TRAVELER_INCOMPLETE',
        'The traveler, released revision, or point-in-time binding is missing.',
        travelerInstanceId,
      );
    const association = erpAssociation;
    if (!association)
      addReason(
        'TRAVELER_INCOMPLETE',
        'The MES3 traveler has no ERP observation association.',
        travelerInstanceId,
      );

    const requiredOperations = revisionOperations.filter((operation) => operation.mandatory);
    const stateAtCutoff = (operationId: string, _fallback: string): string => {
      const candidates = transitionRows.filter(
        (transition) => transition.operationInstanceId === operationId,
      );
      const latest = candidates.at(-1);
      return latest?.toState ?? 'PLANNED';
    };
    for (const required of requiredOperations) {
      const candidates = operationRows.filter(
        (operation) => operation.sequence === required.sequence,
      );
      const operation = candidates.sort(
        (left, right) => right.executionCycle - left.executionCycle,
      )[0];
      if (!operation) {
        addReason(
          'OPERATION_MISSING',
          `Mandatory operation ${required.displayId} has no execution instance.`,
          required.id,
        );
        continue;
      }
      const state = stateAtCutoff(operation.id, operation.state);
      if (!['COMPLETE', 'SKIPPED'].includes(state))
        addReason(
          'OPERATION_INCOMPLETE',
          `Operation ${operation.displayId} is ${state}, not complete.`,
          operation.id,
        );
      const contract = operationContract(operation.executionContractJson, operation.operationKind);
      const operationBuyoffs = buyoffRows.filter(
        (buyoff) => buyoff.operationInstanceId === operation.id,
      );
      if (state !== 'SKIPPED') {
        for (const role of contract.requiredBuyoffRoles) {
          if (!operationBuyoffs.some((buyoff) => buyoff.role === role))
            addReason(
              'BUYOFF_MISSING',
              `Operation ${operation.displayId} is missing its ${role} buyoff.`,
              operation.id,
            );
        }
        for (const name of contract.requiredActualNames) {
          const values = actualRows.filter(
            (actual) => actual.operationInstanceId === operation.id && actual.name === name,
          );
          const supersededIds = new Set(
            values.flatMap((value) => (value.supersedesId ? [value.supersedesId] : [])),
          );
          const active = values.filter((value) => !supersededIds.has(value.id));
          if (!active.some((value) => value.captureStatus === 'COMPLETE'))
            addReason(
              'OPERATION_INCOMPLETE',
              `Operation ${operation.displayId} is missing a complete ${name} actual.`,
              operation.id,
            );
        }
      }
      const starts = startCheckRows.filter((check) => check.operationInstanceId === operation.id);
      if (state !== 'SKIPPED' && starts.length === 0)
        addReason(
          'OPERATION_INCOMPLETE',
          `Operation ${operation.displayId} has no committed start check.`,
          operation.id,
        );
      if (starts.some((check) => !check.markingKnown))
        addReason(
          'MARKING_UNKNOWN',
          `Operation ${operation.displayId} has an unknown marking start check.`,
          operation.id,
        );
    }
    const buyoffActors = new Map<string, string>();
    for (const buyoff of buyoffRows) {
      const previousRole = buyoffActors.get(
        `${buyoff.operationInstanceId}:${buyoff.actorPersonId}`,
      );
      if (previousRole && previousRole !== buyoff.role)
        addReason(
          'BUYOFF_INDEPENDENCE',
          'One person cannot occupy independent buyoff roles on the same operation.',
          buyoff.operationInstanceId,
        );
      buyoffActors.set(`${buyoff.operationInstanceId}:${buyoff.actorPersonId}`, buyoff.role);
    }
    for (const correction of actualRows.filter((actual) => actual.supersedesId !== null)) {
      if (correction.captureStatus !== 'COMPLETE' || !correction.correctionRationale)
        addReason(
          'CORRECTION_IMPACT_UNRESOLVED',
          'An actual correction lacks a complete replacement and rationale.',
          correction.id,
        );
    }

    for (const ncr of ncrAtCutoff) {
      if (ncr.recordHoldState === 'OPEN')
        addReason('RECORD_HOLD_OPEN', 'A record hold remains open.', ncr.id);
      if (ncr.physicalQuarantineState === 'OPEN')
        addReason('PHYSICAL_QUARANTINE_OPEN', 'A physical quarantine remains open.', ncr.id);
      if (!Array.isArray(ncr.acceptedAffectedItems) || ncr.acceptedAffectedItems.length === 0)
        addReason(
          'SCOPE_MISMATCH',
          `NCR ${ncr.displayId} has no human-accepted affected scope.`,
          ncr.id,
        );
      if (!['CLOSED', 'VOIDED'].includes(ncr.state))
        addReason('NCR_OPEN', `NCR ${ncr.displayId} is not closed or voided.`, ncr.id);
      if (ncr.markingKnown === false)
        addReason('MARKING_UNKNOWN', `NCR ${ncr.displayId} has unknown marking.`, ncr.id);
      if (ncr.closureWorkItemId) {
        const workItemState = closureWorkItemStateAtCutoff.get(ncr.closureWorkItemId);
        if (!workItemState || !['COMPLETE', 'VERIFIED', 'CLOSED'].includes(workItemState))
          addReason('NCR_OPEN', `NCR ${ncr.displayId} corrective WorkItem is incomplete.`, ncr.id);
        const effectiveness = ncrEffectiveness.find(
          (event) =>
            event.ncrId === ncr.id &&
            event.workItemId === ncr.closureWorkItemId &&
            (event.waiver !== null || event.verifiedAt <= cutoff),
        );
        if (!effectiveness)
          addReason(
            'NCR_OPEN',
            `NCR ${ncr.displayId} has no dated CAPA effectiveness verification or waiver.`,
            ncr.id,
          );
      }
      if (ncr.disposition === 'USE_AS_IS') {
        const decision = ncrDecisions
          .filter((candidate) => candidate.ncrId === ncr.id && candidate.approved)
          .at(-1);
        if (!decision)
          addReason(
            'NCR_UNAUTHORIZED_AS_IS',
            `NCR ${ncr.displayId} has no approved authority for USE_AS_IS.`,
            ncr.id,
          );
        else {
          const votes = ncrVotes.filter(
            (vote) => vote.decisionId === decision.id && vote.vote === 'APPROVE',
          );
          const people = new Set(votes.map((vote) => vote.personId));
          if (
            decision.quorum <= 0 ||
            votes.length < decision.quorum ||
            people.size !== votes.length ||
            decision.authority === null
          )
            addReason(
              'NCR_UNAUTHORIZED_AS_IS',
              `NCR ${ncr.displayId} does not satisfy independent authority and quorum.`,
              ncr.id,
            );
        }
      }
      if (ncr.disposition === 'SCRAP')
        addReason('SCRAP_REJECTED', `NCR ${ncr.displayId} is dispositioned to scrap.`, ncr.id);
      if (ncr.disposition === 'REWORK' || ncr.disposition === 'REPAIR') {
        const link = ncrDispositionOperations
          .filter(
            (operation) =>
              operation.ncrId === ncr.id && operation.dispositionKind === ncr.disposition,
          )
          .at(-1);
        const linkedState = link ? stateAtCutoff(link.operationInstanceId, 'PLANNED') : null;
        if (!link || linkedState === null || !['COMPLETE', 'SKIPPED'].includes(linkedState))
          addReason(
            'NCR_OPEN',
            `NCR ${ncr.displayId} disposition operation is incomplete.`,
            ncr.id,
          );
      }
    }
    if (genealogyInvalid)
      addReason(
        'GENEALOGY_INVALID',
        'The point-in-time genealogy cannot be reconstructed from its append-only edges.',
        travelerInstanceId,
      );
    const connectedIdentityRows = snapshotIdentityRows.map((identity) => mapIdentity(identity));
    for (const identity of connectedIdentityRows) {
      if (identity.markingKnown === false)
        addReason(
          'MARKING_UNKNOWN',
          `Identity ${identity.displayId} has unknown marking.`,
          identity.id,
        );
      if (identity.scrappedQuantity > 0)
        addReason(
          'SCRAP_REJECTED',
          `Scrapped identity ${identity.displayId} blocks acceptance.`,
          identity.id,
        );
      if (identity.quarantinedQuantity > 0)
        addReason(
          'PHYSICAL_QUARANTINE_OPEN',
          `Quarantined identity ${identity.displayId} blocks acceptance.`,
          identity.id,
        );
      if (
        identity.issuedQuantity === 0 &&
        edgeRows.some((edge) => edge.ancestorIdentityId === identity.id)
      )
        addReason(
          'IDENTITY_UNISSUED',
          `Unissued identity ${identity.displayId} appears in genealogy.`,
          identity.id,
        );
    }

    const latestEvidenceVerification = new Map<string, (typeof evidenceVerifications)[number]>();
    for (const verification of evidenceVerifications)
      latestEvidenceVerification.set(verification.evidenceObjectId, verification);
    for (const evidenceId of requiredEvidenceIds) {
      const evidence = evidenceRecords.find((record) => record.id === evidenceId);
      const verified =
        evidence && latestEvidenceVerification.get(evidence.id)?.outcome === 'VERIFIED';
      if (!verified)
        addReason(
          'EVIDENCE_UNVERIFIED',
          `Required evidence ${evidenceId} is not verified.`,
          evidenceId,
        );
    }

    const sourceGroups: Array<{ sourceType: string; rows: readonly unknown[] }> = [
      { sourceType: 'TravelerInstance', rows: [instance] },
      { sourceType: 'TravelerInstanceRevisionBinding', rows: binding ? [binding] : [] },
      { sourceType: 'TravelerDefinition', rows: definition ? [definition] : [] },
      { sourceType: 'TravelerRevision', rows: revision ? [revision] : [] },
      { sourceType: 'TravelerRevisionOperation', rows: revisionOperations },
      { sourceType: 'DocumentRevision', rows: instructionRevisions },
      { sourceType: 'ConfigurationBaseline', rows: baselines },
      {
        sourceType: 'TravelerErpWorkOrderAssociation',
        rows: erpAssociation ? [erpAssociation] : [],
      },
      {
        sourceType: 'TravelerErpWorkOrderObservation',
        rows: erpObservation ? [erpObservation] : [],
      },
      { sourceType: 'MesOperationInstance', rows: operationRows },
      { sourceType: 'MesOperationStartCheck', rows: startCheckRows },
      { sourceType: 'MesOperationTransition', rows: transitionRows },
      { sourceType: 'MesProcessValue', rows: actualRows },
      { sourceType: 'MesOperationBuyoff', rows: buyoffRows },
      { sourceType: 'Mes5GenealogyIdentity', rows: snapshotIdentityRows },
      { sourceType: 'Mes5GenealogyOperation', rows: genealogyOperationRows },
      { sourceType: 'Mes5GenealogyEdge', rows: edgeRows },
      { sourceType: 'MesNcr', rows: ncrAtCutoff },
      { sourceType: 'MesNcrTransition', rows: ncrTransitions },
      { sourceType: 'MesNcrContainment', rows: ncrContainments },
      { sourceType: 'MesNcrAffectedScope', rows: ncrScopes },
      { sourceType: 'MesNcrBoardDecision', rows: ncrDecisions },
      { sourceType: 'MesNcrBoardVote', rows: ncrVotes },
      { sourceType: 'MesNcrDispositionOperation', rows: ncrDispositionOperations },
      { sourceType: 'MesNcrEscapeRecord', rows: ncrEscapes },
      { sourceType: 'MesNcrEffectivenessEvent', rows: ncrEffectiveness },
      { sourceType: 'MesNcrDispositionPackage', rows: ncrPackages },
      { sourceType: 'WorkItem', rows: effectiveClosureWorkItems },
      { sourceType: 'WorkItemVersionSnapshot', rows: closureWorkItemSnapshots },
      { sourceType: 'WorkItemTransition', rows: closureWorkItemTransitions },
      { sourceType: 'QualificationDeviation', rows: deviations },
      { sourceType: 'EvidenceRecord', rows: evidenceRecords },
      { sourceType: 'EvidenceVerificationEvent', rows: evidenceVerifications },
    ];
    const sourceRecords = sourceGroups
      .flatMap(({ sourceType, rows }) =>
        rows.map((row) => {
          const safe = asJson(row);
          const id = deterministicSourceId(sourceType, safe);
          return {
            sourceType,
            sourceId: id,
            sourceDigestSha256: hashCanonicalJson(safe),
            value: safe,
          };
        }),
      )
      .sort((left, right) =>
        `${left.sourceType}:${left.sourceId}`.localeCompare(
          `${right.sourceType}:${right.sourceId}`,
        ),
      );
    const evidenceLinks = evidenceRecords
      .map((record) => ({ evidenceRecordId: record.id, contentHash: record.contentHash }))
      .sort((left, right) => left.evidenceRecordId.localeCompare(right.evidenceRecordId));
    const marking =
      connectedIdentityRows.find(
        (identity) =>
          identity.serializedUnitIdentityId === serialIdentityId ||
          identity.travelerInstanceId === travelerInstanceId,
      )?.marking ?? MES5_SYNTHETIC_VISIBILITY.marking;
    const markingKnown =
      connectedIdentityRows.every((identity) => identity.markingKnown) &&
      startCheckRows.every((check) => check.markingKnown) &&
      ncrRows.every((ncr) => ncr.markingKnown);
    if (!markingKnown)
      addReason(
        'MARKING_UNKNOWN',
        'One or more as-built marking records are unknown.',
        travelerInstanceId,
      );
    const correctionImpact = actualRows
      .filter((actual) => actual.supersedesId !== null)
      .map((actual) => ({
        actualId: actual.id,
        supersedesId: actual.supersedesId,
        impact: 'APPEND_ONLY_CORRECTION',
      }));
    const sourceSnapshot = {
      contractVersion: 'forgeops-mes5-genealogy/1.0.0',
      travelerInstanceId,
      organizationId,
      projectId,
      cutoff: cutoff.toISOString(),
      sourceRecords,
      correctionImpact,
    };
    const sourceDigestSha256 = hashCanonicalJson(sourceSnapshot);
    const evaluatedAt = new Date().toISOString();
    const acceptance = {
      contractVersion: 'forgeops-mes5-genealogy/1.0.0' as const,
      travelerInstanceId,
      organizationId,
      projectId,
      evaluatedAt,
      cutoff: cutoff.toISOString(),
      accepted: reasons.length === 0,
      reasons,
      sourceDigestSha256,
    } satisfies Omit<Mes5AcceptanceResult, 'issuedArtifactId'>;
    const manifest = Mes5AsBuiltManifestSchema.parse({
      contractVersion: 'forgeops-mes5-genealogy/1.0.0',
      artifactKind: 'MES5_AS_BUILT',
      travelerInstanceId,
      organizationId,
      projectId,
      cutoff: cutoff.toISOString(),
      sourceRecords: sourceRecords.map(({ sourceType, sourceId, sourceDigestSha256: digest }) => ({
        sourceType,
        sourceId,
        sourceDigestSha256: digest,
      })),
      evidenceLinks,
      marking,
      markingKnown,
      acceptance: {
        accepted: acceptance.accepted,
        reasonCodes: reasons.map((reason) => reason.code),
      },
    });
    const document: Mes5AsBuiltDocument = {
      manifest,
      traveler: asJson({
        instance,
        binding,
        revision,
        definition,
        revisionOperations,
        instructionRevisions,
        baselines,
        erpAssociation,
        erpObservation,
      }),
      execution: asJson({
        operations: operationRows,
        startChecks: startCheckRows,
        transitions: transitionRows,
        actuals: actualRows,
        buyoffs: buyoffRows,
      }),
      genealogy: asJson({
        identities: snapshotIdentityRows,
        operations: genealogyOperationRows,
        edges: edgeRows,
      }),
      quality: asJson({
        ncrs: ncrAtCutoff,
        transitions: ncrTransitions,
        containments: ncrContainments,
        scopes: ncrScopes,
        decisions: ncrDecisions,
        votes: ncrVotes,
        dispositionOperations: ncrDispositionOperations,
        escapes: ncrEscapes,
        effectiveness: ncrEffectiveness,
        packages: ncrPackages,
        closureWorkItems: effectiveClosureWorkItems,
        closureWorkItemSnapshots,
        closureWorkItemTransitions,
        deviations,
        correctionImpact,
      }),
      evidence: asJson({ records: evidenceRecords, verifications: evidenceVerifications }),
    };
    return { acceptance, manifest, document };
  }
}
