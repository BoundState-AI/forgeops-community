// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { type Prisma, type PrismaService } from '../../src/infrastructure/database/prisma.service';

type AppendOnlyTable =
  | 'activity_events'
  | 'relationships'
  | 'relationship_state_events'
  | 'decisions'
  | 'decision_revisions'
  | 'decision_alternatives'
  | 'decision_consulted_participants'
  | 'evidence_records'
  | 'risks'
  | 'risk_revisions'
  | 'traceability_reports'
  | 'traceability_report_artifacts';

async function withDisabledTriggers<T>(
  transaction: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
  tables: readonly AppendOnlyTable[],
  fn: () => Promise<T>,
): Promise<T> {
  for (const table of tables) {
    await transaction.$executeRawUnsafe(
      `ALTER TABLE ${table} DISABLE TRIGGER ${table}_no_update_delete`,
    );
  }
  const result = await fn();
  for (const table of tables) {
    await transaction.$executeRawUnsafe(
      `ALTER TABLE ${table} ENABLE TRIGGER ${table}_no_update_delete`,
    );
  }
  return result;
}

export async function deleteActivityEventsForTest(
  prisma: PrismaService,
  eventIds: readonly string[],
): Promise<void> {
  if (eventIds.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    await withDisabledTriggers(transaction, ['activity_events'], async () => {
      await transaction.activityEvent.deleteMany({ where: { id: { in: [...eventIds] } } });
    });
  });
}

export async function deleteEvidenceRecordsForTest(
  prisma: PrismaService,
  evidenceRecordIds: readonly string[],
): Promise<void> {
  if (evidenceRecordIds.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    await withDisabledTriggers(transaction, ['evidence_records'], async () => {
      await transaction.evidenceRecord.deleteMany({
        where: { id: { in: [...evidenceRecordIds] } },
      });
    });
  });
}

export async function deleteDecisionsForTest(
  prisma: PrismaService,
  where: Prisma.DecisionWhereInput,
): Promise<void> {
  const decisions = await prisma.decision.findMany({ where, select: { id: true } });
  const ids = decisions.map((d) => d.id);
  if (ids.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    const protectedTables = [
      'decisions',
      'decision_alternatives',
      'decision_consulted_participants',
      'decision_revisions',
    ] as const;
    await withDisabledTriggers(transaction, protectedTables, async () => {
      await transaction.decisionAlternative.deleteMany({
        where: { revision: { decisionId: { in: ids } } },
      });
      await transaction.decisionConsultedParticipant.deleteMany({
        where: { revision: { decisionId: { in: ids } } },
      });
      await transaction.decisionRevision.deleteMany({ where: { decisionId: { in: ids } } });
      await transaction.decision.deleteMany({ where: { id: { in: ids } } });
    });
  });
}

export async function deleteRisksForTest(
  prisma: PrismaService,
  where: Prisma.RiskWhereInput,
): Promise<void> {
  const risks = await prisma.risk.findMany({ where, select: { id: true } });
  const ids = risks.map((r) => r.id);
  if (ids.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    const protectedTables = ['risks', 'risk_revisions'] as const;
    await withDisabledTriggers(transaction, protectedTables, async () => {
      await transaction.riskRevision.deleteMany({ where: { riskId: { in: ids } } });
      await transaction.risk.deleteMany({ where: { id: { in: ids } } });
    });
  });
}

export async function deleteRelationshipsForTest(
  prisma: PrismaService,
  relationshipIds: readonly string[],
): Promise<void> {
  if (relationshipIds.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    await withDisabledTriggers(
      transaction,
      ['relationship_state_events', 'relationships'],
      async () => {
        await transaction.relationshipStateEvent.deleteMany({
          where: { relationshipId: { in: [...relationshipIds] } },
        });
        await transaction.relationship.deleteMany({ where: { id: { in: [...relationshipIds] } } });
      },
    );
  });
}

export async function deleteTraceabilityReportsForTest(
  prisma: PrismaService,
  where: Prisma.TraceabilityReportWhereInput,
): Promise<void> {
  const reports = await prisma.traceabilityReport.findMany({ where, select: { id: true } });
  const ids = reports.map((r) => r.id);
  if (ids.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    const artifactTable = ['traceability_report_artifacts'] as const;
    const reportTable = ['traceability_reports'] as const;
    await withDisabledTriggers(transaction, artifactTable, async () => {
      await transaction.traceabilityReportArtifact.deleteMany({
        where: { traceabilityReportId: { in: ids } },
      });
    });
    await withDisabledTriggers(transaction, reportTable, async () => {
      await transaction.traceabilityReport.deleteMany({ where: { id: { in: ids } } });
    });
  });
}
