// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  registerOperationalSource,
  unregisterOperationalSource,
  type QueueDepthSnapshot,
  type QueueTelemetrySource,
} from '../common/observability/telemetry';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';

type QueueCountRow = {
  state: string;
  count: number;
};

@Injectable()
export class QueueTelemetryAdapter implements QueueTelemetrySource, OnModuleInit, OnModuleDestroy {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    registerOperationalSource('queue', this);
  }

  onModuleDestroy(): void {
    unregisterOperationalSource('queue');
  }

  async snapshotQueueDepth(): Promise<QueueDepthSnapshot> {
    const rows = await this.prisma.$queryRaw<QueueCountRow[]>(Prisma.sql`
      SELECT job."state"::text AS state,
             COUNT(*)::int AS count
        FROM "notification_dispatch_jobs" AS job
    GROUP BY job."state"
    `);

    const counts = new Map(rows.map((row) => [row.state, row.count]));
    const pendingCount = counts.get('PENDING') ?? 0;
    const processingCount = counts.get('PROCESSING') ?? 0;
    const failedJobCount = counts.get('FAILED') ?? 0;
    const deadLetterCount = counts.get('DEAD_LETTER') ?? 0;

    return {
      pendingCount,
      processingCount,
      failedJobCount,
      deadLetterCount,
      queueDepth: pendingCount + processingCount,
    };
  }
}
