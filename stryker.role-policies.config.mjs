// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

const policySource = readFileSync(
  new URL('./packages/policy/src/policy.ts', import.meta.url),
  'utf8',
);

function markerLine(marker) {
  const index = policySource.indexOf(marker);
  if (index === -1) {
    throw new Error(`Role-policy mutation marker not found: ${marker}`);
  }
  return policySource.slice(0, index).split('\n').length;
}

const actionPoliciesStart = markerLine('export const ACTION_POLICIES = {');
const actionPoliciesEnd = markerLine('} satisfies Record<PolicyAction, ActionPolicy>;');

export default {
  plugins: ['@stryker-mutator/typescript-checker', '@stryker-mutator/vitest-runner'],
  // Keep static role-map mutations in a focused gate. The explicit individual
  // role tests make each authorization literal independently accountable.
  mutate: [
    `packages/policy/src/policy.ts:${String(actionPoliciesStart)}-${String(actionPoliciesEnd)}`,
  ],
  testRunner: 'vitest',
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  testFiles: ['packages/policy/src/policy.role-mutation.spec.ts'],
  ignorePatterns: ['/.env'],
  ignoreStatic: false,
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html'],
  thresholds: {
    high: 100,
    low: 100,
    break: 100,
  },
  tempDirName: '.stryker-role-policies-tmp',
  vitest: {
    configFile: 'vitest.stryker.config.ts',
  },
};
