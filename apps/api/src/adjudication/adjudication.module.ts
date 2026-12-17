// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { AdjudicationController } from './adjudication.controller';
import { AdjudicationService } from './adjudication.service';
import { ADJUDICATION_STORE } from './adjudication.store';
import { PrismaAdjudicationStore } from './prisma-adjudication.store';

@Module({
  imports: [AiModule, AuditModule, DatabaseModule, PolicyModule],
  controllers: [AdjudicationController],
  providers: [
    PrismaAdjudicationStore,
    {
      provide: ADJUDICATION_STORE,
      useExisting: PrismaAdjudicationStore,
    },
    AdjudicationService,
  ],
  exports: [AdjudicationService],
})
export class AdjudicationModule {}
