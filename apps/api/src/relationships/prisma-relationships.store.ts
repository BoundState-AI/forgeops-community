// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  EndpointRevisionRefSchema,
  RelationshipSchema,
  RelationshipStateEventActionSchema,
  RelationshipStateEventSchema,
  type Relationship,
  type RelationshipListItem,
  type RelationshipStateEvent,
  type EndpointRevisionRef,
  type RelationshipTypeKey,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { RelationshipsStore, PrismaTx } from './relationships.store';

type RelationshipRow = Prisma.RelationshipGetPayload<Record<string, never>>;

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function isAiAcceptanceConstraintViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return [
    'Relationship AI provenance is invalid or already rejected',
    'Relationship does not match its immutable AI proposal',
    'Relationship AI proposal citations are invalid',
    'Relationship AI proposal must cite both typed endpoints',
    'Relationship AI proposal citation kind is invalid',
    'Relationship AI proposal citation is stale',
  ].some((message) => error.message.includes(message));
}

function toJson(value: EndpointRevisionRef | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : value;
}

function mapRelationship(row: RelationshipRow): Relationship {
  return RelationshipSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    type: row.type,
    source: {
      objectType: row.sourceObjectType,
      objectId: row.sourceObjectId,
      revision: EndpointRevisionRefSchema.nullable().parse(row.sourceRevisionRef),
    },
    target: {
      objectType: row.targetObjectType,
      objectId: row.targetObjectId,
      revision: EndpointRevisionRefSchema.nullable().parse(row.targetRevisionRef),
    },
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
    validFrom: row.validFrom.toISOString(),
    validTo: row.validTo ? row.validTo.toISOString() : null,
    confidence: row.confidence != null ? Number(row.confidence) : null,
    sourceRationale: row.sourceRationale,
    originatingAiExecutionRecordId: row.originatingAiExecutionRecordId ?? null,
    originatingAiProposalId: row.originatingAiProposalId ?? null,
  });
}

@Injectable()
export class PrismaRelationshipsStore implements RelationshipsStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async create(data: Parameters<RelationshipsStore['create']>[0]): Promise<Relationship> {
    const id = uuidv7();
    const now = new Date();

    try {
      return await this.prisma.$transaction(async (tx: PrismaTx) => {
        // Insert core canonical row
        const row = await tx.relationship.create({
          data: {
            id,
            organizationId: data.organizationId,
            type: data.type,
            sourceObjectType: data.source.objectType,
            sourceObjectId: data.source.objectId,
            sourceRevisionKind: data.source.revision?.kind ?? null,
            sourceRevisionRef: toJson(data.source.revision),
            targetObjectType: data.target.objectType,
            targetObjectId: data.target.objectId,
            targetRevisionKind: data.target.revision?.kind ?? null,
            targetRevisionRef: toJson(data.target.revision),
            createdByPersonId: data.createdByPersonId,
            createdBySessionId: data.actorSessionId ?? null,
            validFrom: data.validFrom,
            validTo: data.validTo ?? null,
            confidence: data.confidence ?? null,
            sourceRationale: data.sourceRationale ?? null,
            originatingAiExecutionRecordId: data.originatingAiExecutionRecordId ?? null,
            originatingAiProposalId: data.originatingAiProposalId ?? null,
          },
        });

        // ACTIVE state event atomically (invariant: create always starts ACTIVE)
        const stateId = uuidv7();
        await tx.relationshipStateEvent.create({
          data: {
            id: stateId,
            organizationId: data.organizationId,
            relationshipId: id,
            action: 'ACTIVATE',
            effectiveAt: now,
            actorPersonId: data.createdByPersonId,
            actorSessionId: data.actorSessionId,
            rationale: null,
          },
        });

        // Same-transaction ActivityEvent (invariant 1)
        await this.audit.record(tx, {
          organizationId: data.organizationId,
          actorPersonId: data.createdByPersonId,
          actorSessionId: data.actorSessionId,
          action: 'relationship.create',
          objectType: 'Relationship',
          objectId: id,
          summary: `Created ${data.type} relationship`,
          details: {
            type: data.type,
            sourceObjectId: data.source.objectId,
            targetObjectId: data.target.objectId,
          },
        });

        return mapRelationship(row);
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new ForgeOpsError('CONFLICT', 'The authoritative relationship already exists.');
      }
      if (isAiAcceptanceConstraintViolation(error)) {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The relationship proposal is stale, invalid, or already dispositioned.',
        );
      }
      throw error;
    }
  }

  async list(
    organizationId: string,
    filters?: {
      endpointIds?: readonly string[];
      types?: readonly RelationshipTypeKey[];
      limit?: number;
    },
  ): Promise<RelationshipListItem[]> {
    const endpointIds = filters?.endpointIds ? [...new Set(filters.endpointIds)] : undefined;
    const rows = await this.prisma.relationship.findMany({
      where: {
        organizationId,
        ...(endpointIds
          ? {
              OR: [
                { sourceObjectId: { in: endpointIds } },
                { targetObjectId: { in: endpointIds } },
              ],
            }
          : {}),
        ...(filters?.types ? { type: { in: [...filters.types] } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      ...(filters?.limit === undefined ? {} : { take: filters.limit }),
      include: { stateEvents: { orderBy: { effectiveAt: 'desc' }, take: 1 } },
    });

    const items: RelationshipListItem[] = [];
    for (const r of rows) {
      const latest = r.stateEvents[0];
      const effectiveState: 'ACTIVE' | 'RETIRED' | 'SUSPENDED' = latest
        ? latest.action === 'RETIRE'
          ? 'RETIRED'
          : latest.action === 'SUSPEND'
            ? 'SUSPENDED'
            : 'ACTIVE'
        : 'ACTIVE';

      const base = mapRelationship(r);

      const item: RelationshipListItem = { ...base, effectiveState };

      // Real pin delta computation for revisioned endpoints
      if (base.source.revision) {
        const d = await this.computePinDelta({
          organizationId,
          objectType: base.source.objectType,
          objectId: base.source.objectId,
          storedRevision: base.source.revision,
        });
        if (d) {
          item.pinDelta = { ...(item.pinDelta ?? {}), source: d };
        }
      }
      if (base.target.revision) {
        const d = await this.computePinDelta({
          organizationId,
          objectType: base.target.objectType,
          objectId: base.target.objectId,
          storedRevision: base.target.revision,
        });
        if (d) {
          item.pinDelta = { ...(item.pinDelta ?? {}), target: d };
        }
      }

      items.push(item);
    }
    return items;
  }

  async retire(params: {
    organizationId: string;
    relationshipId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    rationale: string;
    effectiveAt: Date;
  }): Promise<RelationshipStateEvent | null> {
    const id = uuidv7();

    return await this.prisma.$transaction(async (tx: PrismaTx) => {
      // Reject already-retired (latest state must not be RETIRE)
      const latest = await tx.relationshipStateEvent.findFirst({
        where: { organizationId: params.organizationId, relationshipId: params.relationshipId },
        orderBy: { effectiveAt: 'desc' },
      });
      if (latest && latest.action === 'RETIRE') {
        return null;
      }

      const evtRow = await tx.relationshipStateEvent.create({
        data: {
          id,
          organizationId: params.organizationId,
          relationshipId: params.relationshipId,
          action: 'RETIRE',
          effectiveAt: params.effectiveAt,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId ?? null,
          rationale: params.rationale,
        },
      });

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'relationship.retire',
        objectType: 'Relationship',
        objectId: params.relationshipId,
        summary: 'Retired relationship',
        details: { rationale: params.rationale },
      });

      return RelationshipStateEventSchema.parse({
        id: evtRow.id,
        organizationId: evtRow.organizationId,
        relationshipId: evtRow.relationshipId,
        action: RelationshipStateEventActionSchema.parse(evtRow.action),
        effectiveAt: evtRow.effectiveAt.toISOString(),
        actorPersonId: evtRow.actorPersonId,
        rationale: evtRow.rationale,
        createdAt: evtRow.createdAt.toISOString(),
      });
    });
  }

  async findById(organizationId: string, id: string): Promise<Relationship | null> {
    const r = await this.prisma.relationship.findFirst({ where: { organizationId, id } });
    if (!r) return null;
    return mapRelationship(r);
  }

  async computePinDelta(params: {
    organizationId: string;
    objectType: Parameters<RelationshipsStore['computePinDelta']>[0]['objectType'];
    objectId: string;
    storedRevision: EndpointRevisionRef | null;
  }): Promise<{ expected: EndpointRevisionRef; current: EndpointRevisionRef | null } | null> {
    const { organizationId, objectType, objectId, storedRevision } = params;
    if (!storedRevision) return null;

    const kind = storedRevision.kind;
    if (objectType === 'Document' && kind === 'DOCUMENT_REVISION') {
      const currentHead = await this.prisma.documentRevision.findFirst({
        where: { organizationId, documentId: objectId, state: 'RELEASED' },
        orderBy: [{ releasedAt: 'desc' }, { createdAt: 'desc' }],
        select: { id: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'DOCUMENT_REVISION' }> | null =
        currentHead ? { kind: 'DOCUMENT_REVISION', revisionId: currentHead.id } : null;
      if (current?.revisionId === storedRevision.revisionId) return null;
      return { expected: storedRevision, current };
    }
    if (objectType === 'WorkItem' && kind === 'WORK_ITEM_VERSION') {
      const wi = await this.prisma.workItem.findFirst({
        where: { organizationId, id: objectId },
        select: { version: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'WORK_ITEM_VERSION' }> | null = wi
        ? { kind: 'WORK_ITEM_VERSION', version: wi.version }
        : null;
      if (current?.version === storedRevision.version) return null;
      return { expected: storedRevision, current };
    }
    if (objectType === 'EvidenceBundle' && kind === 'EVIDENCE_BUNDLE_REV') {
      const currentHead = await this.prisma.evidenceBundleRevision.findFirst({
        where: { organizationId, bundleId: objectId },
        orderBy: { revisionNumber: 'desc' },
        select: { id: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'EVIDENCE_BUNDLE_REV' }> | null =
        currentHead ? { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId: currentHead.id } : null;
      if (current?.bundleRevisionId === storedRevision.bundleRevisionId) return null;
      return { expected: storedRevision, current };
    }
    if (objectType === 'Decision' && kind === 'DECISION_REVISION') {
      const currentHead = await this.prisma.decisionRevision.findFirst({
        where: { organizationId, decisionId: objectId },
        orderBy: { revisionNumber: 'desc' },
        select: { id: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'DECISION_REVISION' }> | null =
        currentHead ? { kind: 'DECISION_REVISION', revisionId: currentHead.id } : null;
      if (current?.revisionId === storedRevision.revisionId) return null;
      return { expected: storedRevision, current };
    }
    if (objectType === 'Risk' && kind === 'RISK_REVISION') {
      const currentHead = await this.prisma.riskRevision.findFirst({
        where: { organizationId, riskId: objectId },
        orderBy: { revisionNumber: 'desc' },
        select: { id: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'RISK_REVISION' }> | null = currentHead
        ? { kind: 'RISK_REVISION', revisionId: currentHead.id }
        : null;
      if (current?.revisionId === storedRevision.revisionId) return null;
      return { expected: storedRevision, current };
    }
    if (objectType === 'ConfigurationBaseline' && kind === 'CONFIGURATION_BASELINE') {
      const baseline = await this.prisma.configurationBaseline.findFirst({
        where: { organizationId, id: objectId },
        select: { id: true },
      });
      const current: Extract<EndpointRevisionRef, { kind: 'CONFIGURATION_BASELINE' }> | null =
        baseline ? { kind: 'CONFIGURATION_BASELINE', baselineId: baseline.id } : null;
      if (current?.baselineId === storedRevision.baselineId) return null;
      return { expected: storedRevision, current };
    }
    return null;
  }
}
