// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Module
 * Purpose: Wires the bounded execution controller, service, and Prisma store.
 */

import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { MesCompetencyModule } from '../mes-competency/mes-competency.module';
import { MesEquipmentModule } from '../mes-equipment/mes-equipment.module';
import { MesTravelerModule } from '../mes-traveler/mes-traveler.module';
import { PolicyModule } from '../policy/policy.module';
import { MesExecutionController } from './mes-execution.controller';
import { MesExecutionService } from './mes-execution.service';
import { MES_EXECUTION_STORE } from './mes-execution.store';
import { PrismaMesExecutionStore } from './prisma-mes-execution.store';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    MesTravelerModule,
    MesCompetencyModule,
    MesEquipmentModule,
    PolicyModule,
  ],
  controllers: [MesExecutionController],
  providers: [
    PrismaMesExecutionStore,
    { provide: MES_EXECUTION_STORE, useExisting: PrismaMesExecutionStore },
    MesExecutionService,
  ],
  exports: [MesExecutionService, MES_EXECUTION_STORE],
})
export class MesExecutionModule {}
