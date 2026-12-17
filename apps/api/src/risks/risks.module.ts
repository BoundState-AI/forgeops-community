// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { DirectoryModule } from '../directory/directory.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { RisksController } from './risks.controller';
import { RisksService } from './risks.service';
import { PrismaRisksStore } from './prisma-risks.store';
import { RISKS_STORE } from './risks.store';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    DirectoryModule,
    PolicyModule,
    ProgramsModule,
    RelationshipsModule,
  ],
  controllers: [RisksController],
  providers: [
    PrismaRisksStore,
    { provide: RISKS_STORE, useExisting: PrismaRisksStore },
    RisksService,
  ],
  exports: [RisksService],
})
export class RisksModule {}
