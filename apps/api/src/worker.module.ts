// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { NotificationsModule } from './notifications/notifications.module';
import { SourceIntakeRecoveryWorker } from './source-intake/source-intake-recovery.worker';
import { SourceIntakeModule } from './source-intake/source-intake.module';

@Module({
  imports: [NotificationsModule, SourceIntakeModule.register()],
  providers: [SourceIntakeRecoveryWorker],
})
export class WorkerModule {}
