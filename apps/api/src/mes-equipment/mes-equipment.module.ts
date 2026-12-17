// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { MesEquipmentController } from './mes-equipment.controller';
import { MesEquipmentService } from './mes-equipment.service';
import { MES_EQUIPMENT_STORE } from './mes-equipment.store';
import { PrismaMesEquipmentStore } from './prisma-mes-equipment.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule, ProgramsModule],
  controllers: [MesEquipmentController],
  providers: [
    PrismaMesEquipmentStore,
    { provide: MES_EQUIPMENT_STORE, useExisting: PrismaMesEquipmentStore },
    MesEquipmentService,
  ],
  exports: [MesEquipmentService, MES_EQUIPMENT_STORE],
})
export class MesEquipmentModule {}
