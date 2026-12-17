// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { AiModule } from '../ai/ai.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { DirectoryModule } from '../directory/directory.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { DecisionsController } from './decisions.controller';
import { DecisionsService } from './decisions.service';
import { PrismaDecisionsStore } from './prisma-decisions.store';
import { DECISIONS_STORE } from './decisions.store';

@Module({
  imports: [
    AuditModule,
    AiModule,
    DatabaseModule,
    DirectoryModule,
    PolicyModule,
    ProgramsModule,
    RelationshipsModule,
  ],
  controllers: [DecisionsController],
  providers: [
    PrismaDecisionsStore,
    { provide: DECISIONS_STORE, useExisting: PrismaDecisionsStore },
    DecisionsService,
  ],
  exports: [DecisionsService],
})
export class DecisionsModule {}
