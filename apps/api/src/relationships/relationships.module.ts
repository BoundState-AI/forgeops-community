// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { RelationshipsController } from './relationships.controller';
import { RelationshipsService } from './relationships.service';
import { PrismaRelationshipsStore } from './prisma-relationships.store';
import { RELATIONSHIPS_STORE } from './relationships.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [RelationshipsController],
  providers: [
    PrismaRelationshipsStore,
    {
      provide: RELATIONSHIPS_STORE,
      useExisting: PrismaRelationshipsStore,
    },
    RelationshipsService,
  ],
  exports: [RelationshipsService, RELATIONSHIPS_STORE],
})
export class RelationshipsModule {}
