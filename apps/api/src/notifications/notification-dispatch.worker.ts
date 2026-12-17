// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import {
  correlationStorage,
  currentCorrelationId,
  currentTraceId,
} from '../common/correlation/correlation-context';
import { getTelemetryRuntime } from '../common/observability/telemetry.runtime';
import {
  NOTIFICATION_DISPATCHER,
  type NotificationDispatcher,
} from './prisma-notification.dispatcher';

const POLL_INTERVAL_MS = 1000;

/**
 * A small durable worker loop that is safe to run in every API replica. The
 * dispatcher claims with PostgreSQL SKIP LOCKED, so replicas do not duplicate
 * work while a crashed lease remains recoverable.
 */
@Injectable()
export class NotificationDispatchWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDispatchWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    @Inject(NOTIFICATION_DISPATCHER)
    private readonly dispatcher: NotificationDispatcher,
  ) {}

  onModuleInit(): void {
    if (process.env['FORGEOPS_NOTIFICATIONS_WORKER_ENABLED']?.toLowerCase() === 'false') {
      this.logger.log('Notification dispatch worker disabled by configuration.');
      return;
    }

    void this.tick();
    this.timer = setInterval(() => void this.tick(), POLL_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    await this.inFlight;
  }

  private tick(): Promise<void> {
    if (this.inFlight) {
      return this.inFlight;
    }

    const correlationId = currentCorrelationId() ?? uuidv7();
    const traceId = currentTraceId() ?? correlationId;

    this.inFlight = correlationStorage.run({ correlationId, traceId }, async () => {
      const telemetry = getTelemetryRuntime();
      const span = telemetry.startSpan('job.notification_dispatch', {
        jobName: 'notification_dispatch',
      });
      try {
        const result = await this.dispatcher.dispatchPending();
        if (result.claimedJobs > 0) {
          this.logger.log(
            JSON.stringify({
              event: 'notification_dispatch',
              correlationId,
              claimedJobs: result.claimedJobs,
              deliveredNotifications: result.deliveredNotifications,
              skippedEvents: result.skippedEvents,
            }),
          );
        }
        span.end('OK');
      } catch (error: unknown) {
        const errorClass = error instanceof Error ? error.name : 'Error';
        telemetry.increment('forgeops.job.failures', 1, {
          jobName: 'notification_dispatch',
          errorClass,
        });
        telemetry.log('job_failure', {
          jobName: 'notification_dispatch',
          errorClass,
        });
        this.logger.error('Notification dispatch failed.');
        span.end('ERROR', { errorClass });
      } finally {
        this.inFlight = undefined;
      }
    });

    return this.inFlight;
  }
}
