// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DirectoryModule } from '../directory/directory.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { PrismaWorkStore } from './prisma-work.store';
import { WorkController } from './work.controller';
import { WorkService } from './work.service';
import { WORK_STORE } from './work.store';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    PolicyModule,
    DirectoryModule,
    EvidenceModule,
    ProgramsModule,
  ],
  controllers: [WorkController],
  providers: [
    PrismaWorkStore,
    {
      provide: WORK_STORE,
      useExisting: PrismaWorkStore,
    },
    WorkService,
  ],
  exports: [WorkService, PrismaWorkStore],
})
export class WorkModule {}
