// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { type Prisma, type PrismaService } from '../../src/infrastructure/database/prisma.service';

export async function deleteWorkItemsForTest(
  prisma: PrismaService,
  where: Prisma.WorkItemWhereInput,
): Promise<void> {
  const workItems = await prisma.workItem.findMany({ where, select: { id: true } });
  const workItemIds = workItems.map((workItem) => workItem.id);
  if (workItemIds.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    await transaction.$executeRawUnsafe(
      'ALTER TABLE work_item_version_snapshots DISABLE TRIGGER work_item_version_snapshots_no_update_delete',
    );
    await transaction.workItemVersionSnapshot.deleteMany({
      where: { workItemId: { in: workItemIds } },
    });
    await transaction.workItem.deleteMany({ where: { id: { in: workItemIds } } });
    await transaction.$executeRawUnsafe(
      'ALTER TABLE work_item_version_snapshots ENABLE TRIGGER work_item_version_snapshots_no_update_delete',
    );
  });
}
