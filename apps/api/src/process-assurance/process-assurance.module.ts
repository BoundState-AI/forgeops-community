// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DirectoryModule } from '../directory/directory.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { ProgramsModule } from '../programs/programs.module';
import { WorkModule } from '../work/work.module';
import { FeedstockController } from './feedstock.controller';
import { FeedstockService } from './feedstock.service';
import { PrismaProcessAssuranceStore } from './prisma-process-assurance.store';
import { ProcessAssuranceController } from './process-assurance.controller';
import { ProcessAssuranceService } from './process-assurance.service';
import { PROCESS_ASSURANCE_STORE } from './process-assurance.store';
import { ProcessEvidenceController } from './process-evidence.controller';
import { ProcessEvidenceService } from './process-evidence.service';
import { PrismaQualificationStore } from './prisma-qualification.store';
import { PrismaReadinessStore } from './prisma-readiness.store';
import { QualificationController } from './qualification.controller';
import { QualificationService } from './qualification.service';
import { QUALIFICATION_STORE } from './qualification.store';
import { ReadinessController } from './readiness.controller';
import { ReadinessService } from './readiness.service';
import { READINESS_STORE } from './readiness.store';

@Module({
  imports: [
    DatabaseModule,
    PolicyModule,
    AuditModule,
    DirectoryModule,
    EvidenceModule,
    ProgramsModule,
    WorkModule,
  ],
  controllers: [
    ProcessAssuranceController,
    FeedstockController,
    ProcessEvidenceController,
    ReadinessController,
    QualificationController,
  ],
  providers: [
    PrismaProcessAssuranceStore,
    {
      provide: PROCESS_ASSURANCE_STORE,
      useExisting: PrismaProcessAssuranceStore,
    },
    ProcessAssuranceService,
    FeedstockService,
    ProcessEvidenceService,
    PrismaReadinessStore,
    {
      provide: READINESS_STORE,
      useExisting: PrismaReadinessStore,
    },
    ReadinessService,
    PrismaQualificationStore,
    {
      provide: QUALIFICATION_STORE,
      useExisting: PrismaQualificationStore,
    },
    QualificationService,
  ],
  exports: [
    ProcessAssuranceService,
    FeedstockService,
    ProcessEvidenceService,
    ReadinessService,
    QualificationService,
    PrismaProcessAssuranceStore,
  ],
})
export class ProcessAssuranceModule {}
