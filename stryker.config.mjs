// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export default {
  plugins: ['@stryker-mutator/typescript-checker', '@stryker-mutator/vitest-runner'],
  mutate: [
    'apps/api/src/audit/audit.service.ts',
    'apps/api/src/common/correlation/correlation-context.ts',
    'apps/api/src/common/correlation/correlation.middleware.ts',
    'apps/api/src/common/http/request-validation.ts',
    'apps/api/src/health/health.service.ts',
    'apps/api/src/identity/credentials/password-hasher.ts',
    'apps/api/src/identity/session-cookie.ts',
    'apps/api/src/identity/session-token.ts',
    'apps/api/src/identity/session.service.ts',
    'apps/api/src/policy/policy.guard.ts',
    'apps/api/src/programs/programs.service.ts',
    'apps/api/src/tailoring/tailoring-assistant.provider.ts',
    'apps/api/src/tailoring/tailoring-assistant.service.ts',
    'apps/api/src/tailoring/tailoring-demo-fixture.ts',
    'apps/api/src/tailoring/tailoring.service.ts',
    'apps/api/src/tailoring/canonical-source.ts',
    'apps/api/src/tailoring/canonical-source.store.ts',
    'apps/api/src/tailoring/candidate-review.ts',
    'apps/api/src/tailoring/oracle-extraction.provider.ts',
    'apps/api/src/tailoring/extraction.service.ts',
    'apps/api/src/tailoring/extraction.store.ts',
    'apps/api/src/work/work-transition.contract.ts',
    'apps/api/src/work/work.service.ts',
    'apps/api/src/policy/policy.service.ts',
    'apps/api/src/policy/marking-policy.adapter.ts',
    'apps/api/src/audit/marking-audit.adapter.ts',
    'packages/policy/src/policy.ts',
    'packages/policy/src/markings.ts',
    'packages/shared/src/markings.ts',
    'packages/policy/src/work-transitions.ts',
    'packages/shared/src/audit.ts',
    'packages/shared/src/auth.ts',
    'packages/shared/src/directory.ts',
    'packages/shared/src/extraction.ts',
    'packages/shared/src/health.ts',
    'packages/shared/src/organization.ts',
    'packages/shared/src/programs.ts',
    'packages/shared/src/work.ts',
    'packages/shared/src/work-lifecycle.ts',
  ],
  testRunner: 'vitest',
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  // The test harness never needs local secrets. Do not copy the root runtime
  // environment into any Stryker sandbox (the API test configuration supplies
  // its deterministic values explicitly).
  ignorePatterns: ['/.env'],
  // Module-load mutations require a full test-environment reload. The separate
  // role-policy gate below exercises the static authorization map at 100%; this
  // broad gate keeps the expanded T5 runtime mutants viable in the 90-minute
  // nightly budget.
  ignoreStatic: true,
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html'],
  thresholds: {
    high: 90,
    low: 80,
    break: 70,
  },
  tempDirName: '.stryker-tmp',
  vitest: {
    configFile: 'vitest.stryker.config.ts',
  },
};
