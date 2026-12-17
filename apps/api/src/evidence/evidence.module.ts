// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';
import { PrismaEvidenceStore } from './prisma-evidence.store';
import { EVIDENCE_STORE } from './evidence.store';
import { EVIDENCE_GATE } from '../work/evidence-gate.port';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule, RelationshipsModule],
  controllers: [EvidenceController],
  providers: [
    PrismaEvidenceStore,
    {
      provide: EVIDENCE_STORE,
      useExisting: PrismaEvidenceStore,
    },
    EvidenceService,
    {
      provide: EVIDENCE_GATE,
      useExisting: EvidenceService,
    },
  ],
  exports: [EvidenceService, EVIDENCE_STORE, EVIDENCE_GATE],
})
export class EvidenceModule {}
