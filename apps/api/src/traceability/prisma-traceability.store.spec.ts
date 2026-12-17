// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  TraceabilityReportSnapshotV1Schema,
  traceabilitySnapshotCanonicalJson,
  type TraceabilityReportSnapshotV1,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaTraceabilityStore } from './prisma-traceability.store';
import { sha256Hex, TRACEABILITY_ARTIFACT_RENDERER_VERSION } from './traceability-artifacts';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const requirementSetId = '0190f000-0000-7000-8000-000000000003';
const personId = '0190f000-0000-7000-8000-000000000004';
const reportId = '0190f000-0000-7000-8000-000000000005';
const timestamp = new Date('2026-08-15T12:00:00.000Z');

function makeSnapshot(rowCount = 1): TraceabilityReportSnapshotV1 {
  const rows = Array.from({ length: rowCount }, (_, index) => ({
    requirement: {
      sourceOrdinal: index,
      sourceRequirementId: `0190f000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`,
      sourceTag: `SYN-${String(index + 1).padStart(3, '0')}`,
      sourceLocator: `§${index + 1}`,
      verbatimText: 'The synthetic system shall retain evidence.',
      documentRevisionId: '0190f000-0000-7000-8000-000000000011',
    },
    interpretation: {
      assessmentId: null,
      rationale: null,
      tailoringCodeId: null,
      tailoringCodeLabel: null,
      tailoringCodeDefinition: null,
    },
    applicability: {
      value: 'APPLICABLE' as const,
      assessmentId: null,
      approverPersonId: null,
    },
    owners: [],
    actions: [],
    methods: [],
    results: [],
    evidence: [],
    decisions: [],
    risks: [],
    gaps: [],
  }));
  return TraceabilityReportSnapshotV1Schema.parse({
    schemaVersion: '1',
    capturedAt: timestamp.toISOString(),
    capturedByPersonId: personId,
    organizationId,
    projectId,
    requirementSetId,
    rows,
    gapSummary: {
      totalRequirements: rows.length,
      byCode: {
        MISSING_OWNER: { count: 0, requirementIds: [] },
        MISSING_METHOD: { count: 0, requirementIds: [] },
        MISSING_RESULT: { count: 0, requirementIds: [] },
        MISSING_EVIDENCE: { count: 0, requirementIds: [] },
      },
    },
  });
}

function snapshotHash(snapshot: TraceabilityReportSnapshotV1): string {
  return sha256Hex(new TextEncoder().encode(traceabilitySnapshotCanonicalJson(snapshot)));
}

function artifactRows(id: string, csv: Uint8Array, xlsx: Uint8Array) {
  return [
    {
      id: '0190f000-0000-7000-8000-000000000021',
      organizationId,
      traceabilityReportId: id,
      format: 'CSV',
      content: Buffer.from(csv),
      contentSha256: sha256Hex(csv),
      rendererVersion: TRACEABILITY_ARTIFACT_RENDERER_VERSION,
      createdAt: timestamp,
    },
    {
      id: '0190f000-0000-7000-8000-000000000022',
      organizationId,
      traceabilityReportId: id,
      format: 'XLSX',
      content: Buffer.from(xlsx),
      contentSha256: sha256Hex(xlsx),
      rendererVersion: TRACEABILITY_ARTIFACT_RENDERER_VERSION,
      createdAt: timestamp,
    },
  ];
}

function reportRow(snapshot: TraceabilityReportSnapshotV1, id = reportId) {
  return {
    id,
    organizationId,
    projectId,
    requirementSetId,
    schemaVersion: '1',
    snapshot,
    snapshotSha256: snapshotHash(snapshot),
    capturedAt: timestamp,
    capturedByPersonId: personId,
    createdAt: timestamp,
    transactionId: 1n,
  };
}

describe('Prisma traceability store', () => {
  it('computes exact hashes and writes report, artifacts, and audit in one transaction', async () => {
    const snapshot = makeSnapshot(2);
    const csv = new Uint8Array([1, 2, 3]);
    const xlsx = new Uint8Array([4, 5, 6]);
    let createdId = '';
    const transaction = {
      traceabilityReport: {
        create: vi.fn().mockImplementation(({ data }) => {
          createdId = data.id;
          return Promise.resolve({ ...reportRow(snapshot, data.id), ...data });
        }),
      },
      traceabilityReportArtifact: {
        createMany: vi.fn(),
        findMany: vi
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(artifactRows(where.traceabilityReportId, csv, xlsx)),
          ),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const store = new PrismaTraceabilityStore(prisma, audit);

    const result = await store.captureReport({
      organizationId,
      actorPersonId: personId,
      actorSessionId: null,
      snapshot,
      csvBytes: csv,
      xlsxBytes: xlsx,
    });

    expect(result.id).toBe(createdId);
    expect(result.snapshotSha256).toBe(snapshotHash(snapshot));
    expect(transaction.traceabilityReportArtifact.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ format: 'CSV', contentSha256: sha256Hex(csv) }),
        expect.objectContaining({ format: 'XLSX', contentSha256: sha256Hex(xlsx) }),
      ]),
    });
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'traceability.report.capture',
        objectType: 'TraceabilityReport',
        objectId: createdId,
      }),
    );
  });

  it('rejects invalid bounds and attribution before opening a transaction', async () => {
    const valid = makeSnapshot();
    const empty = {
      ...valid,
      rows: [],
      gapSummary: { ...valid.gapSummary, totalRequirements: 0 },
    } as unknown as TraceabilityReportSnapshotV1;
    const wrongTenant = { ...valid, organizationId: reportId };
    const prisma = { $transaction: vi.fn() } as unknown as PrismaService;
    const store = new PrismaTraceabilityStore(prisma, {
      record: vi.fn(),
    } as unknown as AuditService);
    const input = {
      organizationId,
      actorPersonId: personId,
      actorSessionId: null,
      csvBytes: new Uint8Array(),
      xlsxBytes: new Uint8Array(),
    };

    await expect(store.captureReport({ ...input, snapshot: empty })).rejects.toThrow();
    await expect(store.captureReport({ ...input, snapshot: wrongTenant })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns tenant-scoped list metadata without snapshot bodies', async () => {
    const snapshot = makeSnapshot();
    const csv = new Uint8Array([1]);
    const xlsx = new Uint8Array([2]);
    const prisma = {
      traceabilityReport: { findMany: vi.fn().mockResolvedValue([reportRow(snapshot)]) },
      traceabilityReportArtifact: {
        findMany: vi.fn().mockResolvedValue(artifactRows(reportId, csv, xlsx)),
      },
    } as unknown as PrismaService;
    const store = new PrismaTraceabilityStore(prisma, {
      record: vi.fn(),
    } as unknown as AuditService);

    const result = await store.listReports(organizationId, projectId, requirementSetId);

    expect(result).toHaveLength(1);
    expect(result[0]).not.toHaveProperty('snapshot');
    expect(result[0]?.rowCount).toBe(1);
    expect(prisma.traceabilityReport.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId, projectId, requirementSetId } }),
    );
  });

  it('fails closed when a stored snapshot hash is invalid', async () => {
    const snapshot = makeSnapshot();
    const row = { ...reportRow(snapshot), snapshotSha256: '0'.repeat(64) };
    const prisma = {
      traceabilityReport: { findFirst: vi.fn().mockResolvedValue(row) },
      traceabilityReportArtifact: {
        findMany: vi
          .fn()
          .mockResolvedValue(artifactRows(reportId, new Uint8Array([1]), new Uint8Array([2]))),
      },
    } as unknown as PrismaService;
    const store = new PrismaTraceabilityStore(prisma, {
      record: vi.fn(),
    } as unknown as AuditService);

    await expect(store.getReport(organizationId, reportId)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('returns exact tenant-scoped artifact bytes and rejects a hash mismatch', async () => {
    const bytes = new Uint8Array([9, 8, 7]);
    const row = artifactRows(reportId, bytes, new Uint8Array([2]))[0];
    const findFirst = vi.fn().mockResolvedValue(row);
    const prisma = {
      traceabilityReportArtifact: { findFirst },
    } as unknown as PrismaService;
    const store = new PrismaTraceabilityStore(prisma, {
      record: vi.fn(),
    } as unknown as AuditService);

    await expect(store.getArtifact(organizationId, reportId, 'CSV')).resolves.toMatchObject({
      artifact: { format: 'CSV', contentSha256: sha256Hex(bytes) },
      bytes,
    });
    expect(findFirst).toHaveBeenCalledWith({
      where: { organizationId, traceabilityReportId: reportId, format: 'CSV' },
    });

    findFirst.mockResolvedValueOnce({ ...row, contentSha256: '0'.repeat(64) });
    await expect(store.getArtifact(organizationId, reportId, 'CSV')).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('returns null for tenant-scoped report and artifact misses', async () => {
    const prisma = {
      traceabilityReport: { findFirst: vi.fn().mockResolvedValue(null) },
      traceabilityReportArtifact: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const store = new PrismaTraceabilityStore(prisma, {
      record: vi.fn(),
    } as unknown as AuditService);

    await expect(store.getReport(organizationId, reportId)).resolves.toBeNull();
    await expect(store.getArtifact(organizationId, reportId, 'XLSX')).resolves.toBeNull();
  });
});
