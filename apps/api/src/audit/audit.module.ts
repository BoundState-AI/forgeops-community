// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DatabaseModule } from '../infrastructure/database/database.module';
import { AuditIntegrityMonitor } from './audit-integrity.monitor';
import {
  AUDIT_CLOCK,
  AUDIT_ID_FACTORY,
  AuditService,
  SYSTEM_AUDIT_CLOCK,
  UUID_V7_AUDIT_ID_FACTORY,
} from './audit.service';
import { MarkingAuditAdapter } from './marking-audit.adapter';

@Module({
  imports: [DatabaseModule],
  providers: [
    {
      provide: AUDIT_CLOCK,
      useValue: SYSTEM_AUDIT_CLOCK,
    },
    {
      provide: AUDIT_ID_FACTORY,
      useValue: UUID_V7_AUDIT_ID_FACTORY,
    },
    AuditService,
    AuditIntegrityMonitor,
    MarkingAuditAdapter,
  ],
  exports: [AuditService, MarkingAuditAdapter],
})
export class AuditModule {}
