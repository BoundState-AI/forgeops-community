// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Integration fixtures share one PostgreSQL schema and a few append-only
    // cleanup paths must temporarily alter table triggers. Running files in
    // parallel permits a DDL/DML lock cycle across otherwise isolated
    // fixtures, so keep the suite deterministic until that database design is
    // replaced with per-worker schemas.
    fileParallelism: false,
    include: ['apps/**/*.spec.ts', 'packages/**/*.spec.ts', 'test/acceptance/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      all: true,
      include: [
        'apps/api/src/{ai,audit,build-initiations,common,directory,document-reviews,health,identity,mes-traveler,notifications,policy,process-assurance,programs,source-canonicalization,source-intake,tailoring,work}/**/*.ts',
        'packages/policy/src/**/*.ts',
        'packages/shared/src/**/*.ts',
      ],
      exclude: ['**/*.module.ts', '**/*.spec.ts', '**/index.ts'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage',
      // D-0082 retains a transparent, fixed floor without treating small
      // repository-wide percentage changes as release-blocking regressions.
      // Authorization, tenant-isolation, audit, and data-integrity behavior is
      // protected by its named unit, integration, acceptance, and E2E tests.
      thresholds: {
        branches: 75,
        functions: 75,
        lines: 75,
        statements: 75,
      },
    },
  },
});
