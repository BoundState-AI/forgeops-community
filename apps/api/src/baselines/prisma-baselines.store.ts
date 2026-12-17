// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  BaselineImpactBatchSchema,
  BaselineImpactItemSchema,
  BaselineImpactBatchStatusSchema,
  BaselinePurposeSchema,
  BaselineSchemaVersion,
  BaselineSnapshotV1Schema,
  ConfigurationBaselineSchema,
  type BaselineImpactBatch,
  type BaselineImpactItem,
  type BaselineSnapshotV1,
  type ConfigurationBaseline,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infrastructure/database/prisma.service';
import type { BaselineImpactInput, BaselinesStore, StoredBaseline } from './baselines.store';

function mapBaseline(row: {
  id: string;
  organizationId: string;
  purpose: string;
  schemaVersion: string;
  capturedAt: Date;
  capturedByPersonId: string;
  projectId: string;
  requirementSetId: string;
  snapshotCanonicalJson: string;
  snapshotSha256: string;
}): StoredBaseline {
  const snapshot = BaselineSnapshotV1Schema.parse(JSON.parse(row.snapshotCanonicalJson));
  return {
    baseline: ConfigurationBaselineSchema.parse({
      id: row.id,
      organizationId: row.organizationId,
      purpose: BaselinePurposeSchema.parse(row.purpose),
      schemaVersion: BaselineSchemaVersion,
      capturedAt: row.capturedAt.toISOString(),
      capturedByPersonId: row.capturedByPersonId,
      projectId: row.projectId,
      requirementSetId: row.requirementSetId,
      snapshot,
      snapshotSha256: row.snapshotSha256,
    }),
    snapshotCanonicalJson: row.snapshotCanonicalJson,
  };
}

function mapImpactBatch(row: {
  id: string;
  baselineId: string;
  organizationId: string;
  ownerPersonId: string;
  maxDepth: number;
  scopedObjectTypes: string[];
  status: string;
  itemCount: number;
  truncatedAtDepth: number | null;
  createdAt: Date;
  evaluatedAt: Date | null;
}): BaselineImpactBatch {
  return BaselineImpactBatchSchema.parse({
    ...row,
    status: BaselineImpactBatchStatusSchema.parse(row.status),
    createdAt: row.createdAt.toISOString(),
    evaluatedAt: row.evaluatedAt?.toISOString() ?? null,
  });
}

@Injectable()
export class PrismaBaselinesStore implements BaselinesStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async capture(params: {
    organizationId: string;
    purpose: Parameters<BaselinesStore['capture']>[0]['purpose'];
    projectId: string;
    requirementSetId: string;
    capturedByPersonId: string;
    actorSessionId: string | null;
    snapshot: BaselineSnapshotV1;
    snapshotSha256: string;
    snapshotCanonicalJson: string;
  }): Promise<ConfigurationBaseline> {
    const id = uuidv7();
    const capturedAt = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const row = await transaction.configurationBaseline.create({
        data: {
          id,
          organizationId: params.organizationId,
          purpose: params.purpose,
          schemaVersion: BaselineSchemaVersion,
          capturedAt,
          capturedByPersonId: params.capturedByPersonId,
          capturedBySessionId: params.actorSessionId ?? null,
          projectId: params.projectId,
          requirementSetId: params.requirementSetId,
          snapshotCanonicalJson: params.snapshotCanonicalJson,
          snapshotSha256: params.snapshotSha256,
        },
      });
      await this.audit.record(transaction, {
        organizationId: params.organizationId,
        actorPersonId: params.capturedByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'baseline.capture',
        objectType: 'ConfigurationBaseline',
        objectId: id,
        summary: `Captured ${params.purpose.toLowerCase()} configuration baseline.`,
        details: {
          projectId: params.projectId,
          requirementSetId: params.requirementSetId,
          snapshotSha256: params.snapshotSha256,
        },
      });
      return mapBaseline(row).baseline;
    });
  }

  async load(organizationId: string, id: string): Promise<StoredBaseline | null> {
    const row = await this.prisma.configurationBaseline.findFirst({
      where: { organizationId, id },
    });
    return row ? mapBaseline(row) : null;
  }

  async listOwned(
    organizationId: string,
    capturedByPersonId: string,
    filters: { projectId?: string; requirementSetId?: string },
  ): Promise<ConfigurationBaseline[]> {
    const rows = await this.prisma.configurationBaseline.findMany({
      where: {
        organizationId,
        capturedByPersonId,
        ...(filters.projectId ? { projectId: filters.projectId } : {}),
        ...(filters.requirementSetId ? { requirementSetId: filters.requirementSetId } : {}),
      },
      orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => mapBaseline(row).baseline);
  }

  async recordImpactEvaluation(params: {
    organizationId: string;
    baselineId: string;
    ownerPersonId: string;
    actorSessionId: string | null;
    maxDepth: number;
    scopedObjectTypes: string[];
    items: BaselineImpactInput[];
    truncated: boolean;
    truncatedAtDepth: number | null;
  }): Promise<{ batch: BaselineImpactBatch; items: BaselineImpactItem[] }> {
    const batchId = uuidv7();
    const evaluatedAt = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const batchRow = await transaction.baselineImpactBatch.create({
        data: {
          id: batchId,
          organizationId: params.organizationId,
          baselineId: params.baselineId,
          ownerPersonId: params.ownerPersonId,
          ownerSessionId: params.actorSessionId ?? null,
          maxDepth: params.maxDepth,
          scopedObjectTypes: params.scopedObjectTypes,
          status: params.truncated ? 'TRUNCATED' : 'COMPLETE',
          itemCount: params.items.length,
          truncatedAtDepth: params.truncatedAtDepth,
          createdAt: evaluatedAt,
          evaluatedAt,
        },
      });
      const items: BaselineImpactItem[] = [];
      for (const input of params.items) {
        const row = await transaction.baselineImpactItem.create({
          data: {
            id: uuidv7(),
            organizationId: params.organizationId,
            batchId,
            affectedObjectType: input.affectedObjectType,
            affectedObjectId: input.affectedObjectId,
            deltaKind: input.deltaKind,
            depth: input.depth,
            reason: input.reason,
          },
        });
        items.push(
          BaselineImpactItemSchema.parse({
            id: row.id,
            batchId: row.batchId,
            organizationId: row.organizationId,
            affectedObjectType: row.affectedObjectType,
            affectedObjectId: row.affectedObjectId,
            deltaKind: row.deltaKind,
            depth: row.depth,
            reason: row.reason,
          }),
        );
      }
      await this.audit.record(transaction, {
        organizationId: params.organizationId,
        actorPersonId: params.ownerPersonId,
        actorSessionId: params.actorSessionId,
        action: 'baseline.impact.evaluate',
        objectType: 'ConfigurationBaseline',
        objectId: params.baselineId,
        summary: 'Evaluated bounded configuration-baseline impact.',
        details: {
          batchId,
          maxDepth: params.maxDepth,
          itemCount: params.items.length,
          truncated: params.truncated,
          truncatedAtDepth: params.truncatedAtDepth,
        },
      });
      return { batch: mapImpactBatch(batchRow), items };
    });
  }

  async listImpactBatches(
    organizationId: string,
    baselineId: string,
    ownerPersonId?: string,
  ): Promise<BaselineImpactBatch[]> {
    const rows = await this.prisma.baselineImpactBatch.findMany({
      where: {
        organizationId,
        baselineId,
        ...(ownerPersonId ? { ownerPersonId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapImpactBatch);
  }
}
