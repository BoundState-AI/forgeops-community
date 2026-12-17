// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'apps/api/prisma/schema.prisma',
  migrations: {
    path: 'apps/api/prisma/migrations',
    seed: 'pnpm --filter @forgeops/api exec node --import tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
    /**
     * A scratch database Prisma builds the migration history into so it can diff
     * the tree against the schema. Never written to by the application, and
     * dropped and recreated on each use.
     *
     * Required because this project writes triggers, CHECK constraints and
     * composite foreign keys as raw SQL that `schema.prisma` cannot express, so
     * migrations are authored by diffing and then extending rather than by
     * `migrate dev` alone.
     */
    shadowDatabaseUrl: process.env['SHADOW_DATABASE_URL'],
  },
});
