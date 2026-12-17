// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR module
 * Purpose: Wires the controlled NCR API, Prisma store, MES4A execution read
 * path, and linked corrective WorkItem path.
 */

import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { MesCompetencyModule } from '../mes-competency/mes-competency.module';
import { MesExecutionModule } from '../mes-execution/mes-execution.module';
import { PolicyModule } from '../policy/policy.module';
import { WorkModule } from '../work/work.module';
import { MesNcrController } from './mes-ncr.controller';
import { MesNcrService } from './mes-ncr.service';
import { MES_NCR_STORE } from './mes-ncr.store';
import { PrismaMesNcrStore } from './prisma-mes-ncr.store';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    MesCompetencyModule,
    MesExecutionModule,
    PolicyModule,
    WorkModule,
  ],
  controllers: [MesNcrController],
  providers: [
    PrismaMesNcrStore,
    { provide: MES_NCR_STORE, useExisting: PrismaMesNcrStore },
    MesNcrService,
  ],
  exports: [MesNcrService, MES_NCR_STORE],
})
export class MesNcrModule {}
