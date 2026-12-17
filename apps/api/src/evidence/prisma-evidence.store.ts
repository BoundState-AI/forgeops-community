// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  EndpointRevisionRefSchema,
  EvidenceRecordSchema,
  EvidenceBundleSchema,
  EvidenceBundleRevisionSchema,
  EvidenceBundleMemberSchema,
  EvidenceVerificationEventSchema,
  type EndpointRevisionRef,
  type EvidenceRecord,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceBundleMember,
  type EvidenceVerificationEvent,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { EvidenceStore, PrismaTx } from './evidence.store';

function toJson(value: EndpointRevisionRef | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : value;
}

@Injectable()
export class PrismaEvidenceStore implements EvidenceStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createRecord(data: {
    organizationId: string;
    kind: string;
    contentHash: string;
    originatingSystem: string;
    dataReference: string;
    validityConditions?: string | null;
    capturedByPersonId: string;
    actorSessionId: string | null;
    linkedRequirementId?: string | null;
    linkedWorkItemId?: string | null;
  }): Promise<EvidenceRecord> {
    const id = uuidv7();
    const now = new Date();

    return await this.prisma.$transaction(async (tx: PrismaTx) => {
      const row = await tx.evidenceRecord.create({
        data: {
          id,
          organizationId: data.organizationId,
          kind: data.kind,
          contentHash: data.contentHash,
          originatingSystem: data.originatingSystem,
          dataReference: data.dataReference,
          validityConditions: data.validityConditions ?? null,
          capturedAt: now,
          capturedByPersonId: data.capturedByPersonId,
          capturedBySessionId: data.actorSessionId ?? null,
          linkedRequirementId: data.linkedRequirementId ?? null,
          linkedWorkItemId: data.linkedWorkItemId ?? null,
        },
      });

      await this.audit.record(tx, {
        organizationId: data.organizationId,
        actorPersonId: data.capturedByPersonId,
        actorSessionId: data.actorSessionId,
        action: 'evidence.record.create',
        objectType: 'EvidenceRecord',
        objectId: id,
        summary: `Created evidence record ${data.kind}`,
        details: { kind: data.kind, contentHash: data.contentHash },
      });

      return EvidenceRecordSchema.parse({
        id: row.id,
        organizationId: row.organizationId,
        kind: row.kind,
        contentHash: row.contentHash,
        originatingSystem: row.originatingSystem,
        dataReference: row.dataReference,
        validityConditions: row.validityConditions,
        capturedAt: row.capturedAt.toISOString(),
        capturedByPersonId: row.capturedByPersonId,
        linkedRequirementId: row.linkedRequirementId,
        linkedWorkItemId: row.linkedWorkItemId,
      });
    });
  }

  private async insertBundle(
    transaction: PrismaTx,
    data: Parameters<EvidenceStore['createBundle']>[0],
    id: string,
  ): Promise<EvidenceBundle> {
    const row = await transaction.evidenceBundle.create({
      data: {
        id,
        organizationId: data.organizationId,
        linkedRequirementId: data.linkedRequirementId ?? null,
        linkedWorkItemId: data.linkedWorkItemId ?? null,
        createdByPersonId: data.capturedByPersonId,
        createdBySessionId: data.actorSessionId ?? null,
      },
    });
    await this.audit.record(transaction, {
      organizationId: data.organizationId,
      actorPersonId: data.capturedByPersonId,
      actorSessionId: data.actorSessionId,
      action: 'evidence.bundle.create',
      objectType: 'EvidenceBundle',
      objectId: id,
      summary: 'Created evidence bundle.',
      details: {
        linkedRequirementId: data.linkedRequirementId ?? null,
        linkedWorkItemId: data.linkedWorkItemId ?? null,
      },
    });
    return EvidenceBundleSchema.parse({
      id: row.id,
      organizationId: row.organizationId,
      linkedRequirementId: row.linkedRequirementId,
      linkedWorkItemId: row.linkedWorkItemId,
    });
  }

  async createBundle(data: Parameters<EvidenceStore['createBundle']>[0]): Promise<EvidenceBundle> {
    const id = uuidv7();
    return this.prisma.$transaction((transaction: PrismaTx) =>
      this.insertBundle(transaction, data, id),
    );
  }

  private async insertBundleRevision(
    transaction: PrismaTx,
    params: Parameters<EvidenceStore['createBundleRevision']>[0],
    capturedAt: Date,
  ): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }> {
    const previous = await transaction.evidenceBundleRevision.findFirst({
      where: { organizationId: params.organizationId, bundleId: params.bundleId },
      orderBy: { revisionNumber: 'desc' },
    });
    const nextRevisionNumber = (previous?.revisionNumber ?? 0) + 1;
    const revisionId = uuidv7();
    const revisionRow = await transaction.evidenceBundleRevision.create({
      data: {
        id: revisionId,
        organizationId: params.organizationId,
        bundleId: params.bundleId,
        revisionNumber: nextRevisionNumber,
        manifestSha256: params.manifestSha256,
        completeness: params.completeness,
        validityConditions: params.validityConditions ?? null,
        originatingSystem: params.originatingSystem,
        capturedAt,
        capturedByPersonId: params.capturedByPersonId,
        capturedBySessionId: params.actorSessionId ?? null,
        previousRevisionId: previous?.id ?? null,
      },
    });

    const members: EvidenceBundleMember[] = [];
    for (const member of params.members) {
      await transaction.evidenceBundleMember.create({
        data: {
          bundleRevisionId: revisionId,
          organizationId: params.organizationId,
          memberObjectType: member.memberObjectType,
          memberObjectId: member.memberObjectId,
          pinnedRevisionKind: member.pinnedRevision?.kind ?? null,
          pinnedRevisionRef: toJson(member.pinnedRevision),
          memberContentHash: member.memberContentHash ?? null,
        },
      });
      members.push(
        EvidenceBundleMemberSchema.parse({
          bundleRevisionId: revisionId,
          organizationId: params.organizationId,
          memberObjectType: member.memberObjectType,
          memberObjectId: member.memberObjectId,
          pinnedRevision: member.pinnedRevision,
          memberContentHash: member.memberContentHash ?? null,
        }),
      );
    }

    await this.audit.record(transaction, {
      organizationId: params.organizationId,
      actorPersonId: params.capturedByPersonId,
      actorSessionId: params.actorSessionId,
      action: 'evidence.bundle.revision.create',
      objectType: 'EvidenceBundleRevision',
      objectId: revisionId,
      summary: `Created bundle revision ${nextRevisionNumber}`,
      details: {
        bundleId: params.bundleId,
        revisionNumber: nextRevisionNumber,
        manifestSha256: params.manifestSha256,
      },
    });

    const revision = EvidenceBundleRevisionSchema.parse({
      id: revisionRow.id,
      organizationId: revisionRow.organizationId,
      bundleId: revisionRow.bundleId,
      revisionNumber: revisionRow.revisionNumber,
      manifestSha256: revisionRow.manifestSha256,
      completeness: revisionRow.completeness,
      validityConditions: revisionRow.validityConditions,
      originatingSystem: revisionRow.originatingSystem,
      capturedAt: revisionRow.capturedAt.toISOString(),
      capturedByPersonId: revisionRow.capturedByPersonId,
      previousRevisionId: revisionRow.previousRevisionId,
    });
    return { revision, members };
  }

  async createBundleRevision(
    params: Parameters<EvidenceStore['createBundleRevision']>[0],
  ): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }> {
    const capturedAt = new Date();
    return this.prisma.$transaction((transaction: PrismaTx) =>
      this.insertBundleRevision(transaction, params, capturedAt),
    );
  }

  async createBundleWithRevision(
    params: Parameters<EvidenceStore['createBundleWithRevision']>[0],
  ): Promise<{
    bundle: EvidenceBundle;
    revision: EvidenceBundleRevision;
    members: EvidenceBundleMember[];
  }> {
    const bundleId = uuidv7();
    const capturedAt = new Date();
    return this.prisma.$transaction(async (transaction: PrismaTx) => {
      const bundle = await this.insertBundle(transaction, params, bundleId);
      const revision = await this.insertBundleRevision(
        transaction,
        { ...params, bundleId },
        capturedAt,
      );
      return { bundle, ...revision };
    });
  }

  async appendVerification(params: {
    organizationId: string;
    evidenceObjectType: 'EvidenceRecord' | 'EvidenceBundleRevision';
    evidenceObjectId: string;
    outcome: 'VERIFIED' | 'FAILED' | 'RETRACTED';
    verifiedByPersonId: string;
    actorSessionId: string | null;
    rationale: string;
  }): Promise<EvidenceVerificationEvent> {
    const id = uuidv7();
    const now = new Date();

    return await this.prisma.$transaction(async (tx: PrismaTx) => {
      const row = await tx.evidenceVerificationEvent.create({
        data: {
          id,
          organizationId: params.organizationId,
          evidenceObjectType: params.evidenceObjectType,
          evidenceObjectId: params.evidenceObjectId,
          outcome: params.outcome,
          verifiedByPersonId: params.verifiedByPersonId,
          verifiedBySessionId: params.actorSessionId ?? null,
          verifiedAt: now,
          rationale: params.rationale,
        },
      });

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.verifiedByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'evidence.verify',
        objectType: 'EvidenceVerificationEvent',
        objectId: id,
        summary: `Evidence verification ${params.outcome}`,
        details: {
          evidenceObjectType: params.evidenceObjectType,
          evidenceObjectId: params.evidenceObjectId,
          outcome: params.outcome,
        },
      });

      return EvidenceVerificationEventSchema.parse({
        id: row.id,
        organizationId: row.organizationId,
        evidenceObjectType: row.evidenceObjectType,
        evidenceObjectId: row.evidenceObjectId,
        outcome: row.outcome,
        verifiedByPersonId: row.verifiedByPersonId,
        verifiedAt: row.verifiedAt.toISOString(),
        rationale: row.rationale,
      });
    });
  }

  async getRecord(organizationId: string, id: string): Promise<EvidenceRecord | null> {
    const r = await this.prisma.evidenceRecord.findFirst({ where: { organizationId, id } });
    if (!r) return null;
    return EvidenceRecordSchema.parse({
      id: r.id,
      organizationId: r.organizationId,
      kind: r.kind,
      contentHash: r.contentHash,
      originatingSystem: r.originatingSystem,
      dataReference: r.dataReference,
      validityConditions: r.validityConditions,
      capturedAt: r.capturedAt.toISOString(),
      capturedByPersonId: r.capturedByPersonId,
      linkedRequirementId: r.linkedRequirementId,
      linkedWorkItemId: r.linkedWorkItemId,
    });
  }

  async getBundle(organizationId: string, id: string): Promise<EvidenceBundle | null> {
    const b = await this.prisma.evidenceBundle.findFirst({ where: { organizationId, id } });
    if (!b) return null;
    return EvidenceBundleSchema.parse({
      id: b.id,
      organizationId: b.organizationId,
      linkedRequirementId: b.linkedRequirementId,
      linkedWorkItemId: b.linkedWorkItemId,
    });
  }

  async getBundleRevision(
    organizationId: string,
    id: string,
  ): Promise<EvidenceBundleRevision | null> {
    const r = await this.prisma.evidenceBundleRevision.findFirst({ where: { organizationId, id } });
    if (!r) return null;
    return EvidenceBundleRevisionSchema.parse({
      id: r.id,
      organizationId: r.organizationId,
      bundleId: r.bundleId,
      revisionNumber: r.revisionNumber,
      manifestSha256: r.manifestSha256,
      completeness: r.completeness,
      validityConditions: r.validityConditions,
      originatingSystem: r.originatingSystem,
      capturedAt: r.capturedAt.toISOString(),
      capturedByPersonId: r.capturedByPersonId,
      previousRevisionId: r.previousRevisionId,
    });
  }

  async listBundleRevisions(
    organizationId: string,
    bundleId: string,
  ): Promise<EvidenceBundleRevision[]> {
    const rows = await this.prisma.evidenceBundleRevision.findMany({
      where: { organizationId, bundleId },
      orderBy: { revisionNumber: 'asc' },
    });
    return rows.map((r) =>
      EvidenceBundleRevisionSchema.parse({
        id: r.id,
        organizationId: r.organizationId,
        bundleId: r.bundleId,
        revisionNumber: r.revisionNumber,
        manifestSha256: r.manifestSha256,
        completeness: r.completeness,
        validityConditions: r.validityConditions,
        originatingSystem: r.originatingSystem,
        capturedAt: r.capturedAt.toISOString(),
        capturedByPersonId: r.capturedByPersonId,
        previousRevisionId: r.previousRevisionId,
      }),
    );
  }

  async listMembers(
    organizationId: string,
    bundleRevisionId: string,
  ): Promise<EvidenceBundleMember[]> {
    const rows = await this.prisma.evidenceBundleMember.findMany({
      where: { organizationId, bundleRevisionId },
    });
    return rows.map((m) =>
      EvidenceBundleMemberSchema.parse({
        bundleRevisionId: m.bundleRevisionId,
        organizationId: m.organizationId,
        memberObjectType: m.memberObjectType,
        memberObjectId: m.memberObjectId,
        pinnedRevision: EndpointRevisionRefSchema.nullable().parse(m.pinnedRevisionRef),
        memberContentHash: m.memberContentHash,
      }),
    );
  }

  async listVerifications(
    organizationId: string,
    evidenceObjectType: string,
    evidenceObjectId: string,
  ): Promise<EvidenceVerificationEvent[]> {
    const rows = await this.prisma.evidenceVerificationEvent.findMany({
      where: { organizationId, evidenceObjectType, evidenceObjectId },
      orderBy: [{ verifiedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((v) =>
      EvidenceVerificationEventSchema.parse({
        id: v.id,
        organizationId: v.organizationId,
        evidenceObjectType: v.evidenceObjectType,
        evidenceObjectId: v.evidenceObjectId,
        outcome: v.outcome,
        verifiedByPersonId: v.verifiedByPersonId,
        verifiedAt: v.verifiedAt.toISOString(),
        rationale: v.rationale,
      }),
    );
  }

  async findLatestVerification(
    organizationId: string,
    evidenceObjectType: string,
    evidenceObjectId: string,
  ): Promise<EvidenceVerificationEvent | null> {
    const v = await this.prisma.evidenceVerificationEvent.findFirst({
      where: { organizationId, evidenceObjectType, evidenceObjectId },
      orderBy: [{ verifiedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!v) return null;
    return EvidenceVerificationEventSchema.parse({
      id: v.id,
      organizationId: v.organizationId,
      evidenceObjectType: v.evidenceObjectType,
      evidenceObjectId: v.evidenceObjectId,
      outcome: v.outcome,
      verifiedByPersonId: v.verifiedByPersonId,
      verifiedAt: v.verifiedAt.toISOString(),
      rationale: v.rationale,
    });
  }

  async listRecords(organizationId: string): Promise<EvidenceRecord[]> {
    const rows = await this.prisma.evidenceRecord.findMany({
      where: { organizationId },
      orderBy: { capturedAt: 'desc' },
    });
    return rows.map((r) =>
      EvidenceRecordSchema.parse({
        id: r.id,
        organizationId: r.organizationId,
        kind: r.kind,
        contentHash: r.contentHash,
        originatingSystem: r.originatingSystem,
        dataReference: r.dataReference,
        validityConditions: r.validityConditions,
        capturedAt: r.capturedAt.toISOString(),
        capturedByPersonId: r.capturedByPersonId,
        linkedRequirementId: r.linkedRequirementId,
        linkedWorkItemId: r.linkedWorkItemId,
      }),
    );
  }

  async listBundles(organizationId: string): Promise<EvidenceBundle[]> {
    const rows = await this.prisma.evidenceBundle.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((bundle) =>
      EvidenceBundleSchema.parse({
        id: bundle.id,
        organizationId: bundle.organizationId,
        linkedRequirementId: bundle.linkedRequirementId,
        linkedWorkItemId: bundle.linkedWorkItemId,
      }),
    );
  }

  async listTraceObjects(
    organizationId: string,
    subjectIds: readonly string[],
    evidenceObjectIds: readonly string[],
  ): Promise<{ records: EvidenceRecord[]; bundles: EvidenceBundle[] }> {
    const distinctSubjectIds = [...new Set(subjectIds)];
    const distinctEvidenceObjectIds = [...new Set(evidenceObjectIds)];
    const subjectWhere = [
      { linkedRequirementId: { in: distinctSubjectIds } },
      { linkedWorkItemId: { in: distinctSubjectIds } },
    ];
    const [recordRows, bundleRows] = await Promise.all([
      this.prisma.evidenceRecord.findMany({
        where: {
          organizationId,
          OR: [{ id: { in: distinctEvidenceObjectIds } }, ...subjectWhere],
        },
        orderBy: [{ capturedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.evidenceBundle.findMany({
        where: {
          organizationId,
          OR: [{ id: { in: distinctEvidenceObjectIds } }, ...subjectWhere],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    return {
      records: recordRows.map((record) =>
        EvidenceRecordSchema.parse({
          id: record.id,
          organizationId: record.organizationId,
          kind: record.kind,
          contentHash: record.contentHash,
          originatingSystem: record.originatingSystem,
          dataReference: record.dataReference,
          validityConditions: record.validityConditions,
          capturedAt: record.capturedAt.toISOString(),
          capturedByPersonId: record.capturedByPersonId,
          linkedRequirementId: record.linkedRequirementId,
          linkedWorkItemId: record.linkedWorkItemId,
        }),
      ),
      bundles: bundleRows.map((bundle) =>
        EvidenceBundleSchema.parse({
          id: bundle.id,
          organizationId: bundle.organizationId,
          linkedRequirementId: bundle.linkedRequirementId,
          linkedWorkItemId: bundle.linkedWorkItemId,
        }),
      ),
    };
  }

  async listBundlesForWorkItem(
    organizationId: string,
    workItemId: string,
  ): Promise<EvidenceBundle[]> {
    const rows = await this.prisma.evidenceBundle.findMany({
      where: { organizationId, linkedWorkItemId: workItemId },
    });
    return rows.map((b) =>
      EvidenceBundleSchema.parse({
        id: b.id,
        organizationId: b.organizationId,
        linkedRequirementId: b.linkedRequirementId,
        linkedWorkItemId: b.linkedWorkItemId,
      }),
    );
  }

  async findLatestBundleRevision(
    organizationId: string,
    bundleId: string,
  ): Promise<EvidenceBundleRevision | null> {
    const r = await this.prisma.evidenceBundleRevision.findFirst({
      where: { organizationId, bundleId },
      orderBy: { revisionNumber: 'desc' },
    });
    if (!r) return null;
    return EvidenceBundleRevisionSchema.parse({
      id: r.id,
      organizationId: r.organizationId,
      bundleId: r.bundleId,
      revisionNumber: r.revisionNumber,
      manifestSha256: r.manifestSha256,
      completeness: r.completeness,
      validityConditions: r.validityConditions,
      originatingSystem: r.originatingSystem,
      capturedAt: r.capturedAt.toISOString(),
      capturedByPersonId: r.capturedByPersonId,
      previousRevisionId: r.previousRevisionId,
    });
  }
}
