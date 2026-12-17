// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { BuildInitiationsController } from './build-initiations.controller';
import { BuildInitiationsService } from './build-initiations.service';
import { BUILD_INITIATIONS_STORE } from './build-initiations.store';
import { PrismaBuildInitiationsStore } from './prisma-build-initiations.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [BuildInitiationsController],
  providers: [
    PrismaBuildInitiationsStore,
    {
      provide: BUILD_INITIATIONS_STORE,
      useExisting: PrismaBuildInitiationsStore,
    },
    BuildInitiationsService,
  ],
  exports: [BuildInitiationsService],
})
export class BuildInitiationsModule {}
