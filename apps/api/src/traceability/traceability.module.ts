// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { DecisionsModule } from '../decisions/decisions.module';
import { DirectoryModule } from '../directory/directory.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { RisksModule } from '../risks/risks.module';
import { TailoringModule } from '../tailoring/tailoring.module';
import { WorkModule } from '../work/work.module';
import { PrismaTraceabilityStore } from './prisma-traceability.store';
import { TRACEABILITY_STORE } from './traceability.store';
import { TraceabilityController } from './traceability.controller';
import { SYSTEM_TRACEABILITY_RENDERERS, TRACEABILITY_RENDERERS } from './traceability-renderers';
import { TraceabilityService } from './traceability.service';

@Module({
  imports: [
    AuditModule,
    DatabaseModule,
    PolicyModule,
    ProgramsModule,
    DirectoryModule,
    TailoringModule,
    WorkModule,
    RelationshipsModule,
    EvidenceModule,
    DecisionsModule,
    RisksModule,
  ],
  controllers: [TraceabilityController],
  providers: [
    PrismaTraceabilityStore,
    {
      provide: TRACEABILITY_STORE,
      useExisting: PrismaTraceabilityStore,
    },
    {
      provide: TRACEABILITY_RENDERERS,
      useValue: SYSTEM_TRACEABILITY_RENDERERS,
    },
    TraceabilityService,
  ],
  exports: [TraceabilityService],
})
export class TraceabilityModule {}
