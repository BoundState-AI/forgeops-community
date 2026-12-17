// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { PrismaSearchStore } from './prisma-search.store';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { SearchTelemetryAdapter } from './search-telemetry.adapter';
import { SEARCH_STORE } from './search.store';

@Module({
  imports: [DatabaseModule, PolicyModule],
  controllers: [SearchController],
  providers: [
    PrismaSearchStore,
    {
      provide: SEARCH_STORE,
      useExisting: PrismaSearchStore,
    },
    SearchService,
    SearchTelemetryAdapter,
  ],
})
export class SearchModule {}
