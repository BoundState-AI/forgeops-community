// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { DirectoryController } from './directory.controller';
import { DirectoryService } from './directory.service';
import { DIRECTORY_STORE } from './directory.store';
import { PrismaDirectoryStore } from './prisma-directory.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [DirectoryController],
  providers: [
    PrismaDirectoryStore,
    {
      provide: DIRECTORY_STORE,
      useExisting: PrismaDirectoryStore,
    },
    DirectoryService,
  ],
  exports: [DirectoryService],
})
export class DirectoryModule {}
