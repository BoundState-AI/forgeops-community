// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../generated/prisma/client';

// Stores receive the generated client's types and SQL helper through this module
// so the architecture rule keeps every other import of the generated client out.
export { Prisma } from '../../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env['DATABASE_URL'];

    if (!connectionString) {
      throw new Error('DATABASE_URL is required to initialize the database adapter.');
    }

    super({
      adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC' }),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
