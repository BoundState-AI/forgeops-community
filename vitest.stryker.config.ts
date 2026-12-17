// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

// Mutation runs execute only the in-process unit specs: the DB-backed
// integration suite needs a live PostgreSQL instance the nightly mutation
// runner does not provision, and file-grep acceptance specs cannot kill
// code mutants. The mutate list in stryker.config.mjs stays the source of
// truth for what must survive mutation review.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['apps/*/src/**/*.spec.ts', 'packages/*/src/**/*.spec.ts'],
  },
});
