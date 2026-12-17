// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { MesCompetencyController } from './mes-competency.controller';
import { MesCompetencyService } from './mes-competency.service';
import { MES_COMPETENCY_STORE } from './mes-competency.store';
import { PrismaMesCompetencyStore } from './prisma-mes-competency.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [MesCompetencyController],
  providers: [
    PrismaMesCompetencyStore,
    { provide: MES_COMPETENCY_STORE, useExisting: PrismaMesCompetencyStore },
    MesCompetencyService,
  ],
  exports: [MesCompetencyService, MES_COMPETENCY_STORE],
})
export class MesCompetencyModule {}
