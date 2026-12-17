// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DATABASE_HEALTH } from './database-health.port';
import { PrismaDatabaseHealthAdapter } from './prisma-database-health.adapter';
import { PrismaService } from './prisma.service';

@Module({
  providers: [
    PrismaService,
    PrismaDatabaseHealthAdapter,
    {
      provide: DATABASE_HEALTH,
      useExisting: PrismaDatabaseHealthAdapter,
    },
  ],
  exports: [DATABASE_HEALTH, PrismaService],
})
export class DatabaseModule {}
