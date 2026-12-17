// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PolicyModule } from '../policy/policy.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { TailoringModule } from '../tailoring/tailoring.module';
import { WorkModule } from '../work/work.module';
import { BaselinesController } from './baselines.controller';
import { BaselinesService } from './baselines.service';
import { PrismaBaselinesStore } from './prisma-baselines.store';
import { BASELINES_STORE } from './baselines.store';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    EvidenceModule,
    PolicyModule,
    RelationshipsModule,
    TailoringModule,
    WorkModule,
  ],
  controllers: [BaselinesController],
  providers: [
    PrismaBaselinesStore,
    { provide: BASELINES_STORE, useExisting: PrismaBaselinesStore },
    BaselinesService,
  ],
  exports: [BaselinesService, BASELINES_STORE],
})
export class BaselinesModule {}
