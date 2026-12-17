// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import {
  createMesErpWorkOrderAdapterFromEnvironment,
  MES_ERP_WORK_ORDER_ADAPTER,
} from './mes-erp-adapter.port';
import { MesTravelerController } from './mes-traveler.controller';
import { MesTravelerService } from './mes-traveler.service';
import { MES_TRAVELER_STORE } from './mes-traveler.store';
import { PrismaMesTravelerStore } from './prisma-mes-traveler.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule, ProgramsModule],
  controllers: [MesTravelerController],
  providers: [
    PrismaMesTravelerStore,
    { provide: MES_TRAVELER_STORE, useExisting: PrismaMesTravelerStore },
    {
      provide: MES_ERP_WORK_ORDER_ADAPTER,
      useFactory: createMesErpWorkOrderAdapterFromEnvironment,
    },
    MesTravelerService,
  ],
  exports: [MesTravelerService, MES_TRAVELER_STORE],
})
export class MesTravelerModule {}
