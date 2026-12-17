// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsController } from './programs.controller';
import { ProgramsService } from './programs.service';
import { PROGRAMS_STORE } from './programs.store';
import { PrismaProgramsStore } from './prisma-programs.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [ProgramsController],
  providers: [
    PrismaProgramsStore,
    {
      provide: PROGRAMS_STORE,
      useExisting: PrismaProgramsStore,
    },
    ProgramsService,
  ],
  exports: [ProgramsService],
})
export class ProgramsModule {}
