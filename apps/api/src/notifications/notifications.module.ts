// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { ObservabilityModule } from '../common/observability/observability.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { NotificationController } from './notification.controller';
import { NotificationDispatchWorker } from './notification-dispatch.worker';
import { QueueTelemetryAdapter } from './queue-telemetry.adapter';
import { PrismaNotificationStore } from './prisma-notification.store';
import {
  NOTIFICATION_DISPATCHER,
  PrismaNotificationDispatcher,
} from './prisma-notification.dispatcher';
import { NotificationService } from './notification.service';
import { NOTIFICATION_STORE } from './notification.store';

@Module({
  imports: [DatabaseModule, PolicyModule, ObservabilityModule],
  controllers: [NotificationController],
  providers: [
    PrismaNotificationStore,
    {
      provide: NOTIFICATION_STORE,
      useExisting: PrismaNotificationStore,
    },
    PrismaNotificationDispatcher,
    {
      provide: NOTIFICATION_DISPATCHER,
      useExisting: PrismaNotificationDispatcher,
    },
    QueueTelemetryAdapter,
    NotificationDispatchWorker,
    NotificationService,
  ],
})
export class NotificationsModule {}
