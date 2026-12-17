// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('MES0: contract and pilot fixture are in place', () => {
  it('keeps the named done-when specs in the suite', async () => {
    const contract = await readRepositoryFile('packages/shared/src/mes0.spec.ts');
    const adapters = await readRepositoryFile('packages/shared/src/mes0-adapters.spec.ts');

    expect(contract).toContain("describe('MES0: deterministic replay yields the same digest'");
    expect(contract).toContain("describe('MES0: tenant and project scope is required'");
    expect(contract).toContain(
      "describe('MES0: serialized traveler cardinality is one instance one serial'",
    );
    expect(contract).toContain("describe('MES0: lot traveler cardinality is one instance one lot'");
    expect(contract).toContain("describe('MES0: operation instances are distinct from WorkItem'");
    expect(contract).toContain(
      "describe('MES0: hold, stop, skip, rework, repair, and scrap follow the bounded state machine'",
    );
    expect(contract).toContain("describe('MES0: quantity conservation and no double-consume'");
    expect(contract).toContain("describe('MES0: value-role disagreement cannot satisfy a gate'");
    expect(contract).toContain("describe('MES0: CS3 envelopes are referenced by composition'");
    expect(contract).toContain("describe('MES0: external timestamp skew fails closed'");
    expect(contract).toContain(
      "describe('MES0: synthetic and read-only markings fail closed on unknown'",
    );
    expect(adapters).toContain(
      "describe('MES0: stale and malformed adapter responses fail closed'",
    );
    expect(adapters).toContain("describe('MES0: ERP adapter has no write path'");
  });

  it('keeps MES0 generic approval rules while MES3/MES4A own persistence', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const sharedIndex = await readRepositoryFile('packages/shared/src/index.ts');
    const mes0 = await readRepositoryFile('packages/shared/src/mes0.ts');

    // MES0 forbade premature MES persistence. MES3 introduces Traveler* tables
    // and MES4A introduces execution projections without inventing a
    // MES-prefixed approval primitive.
    expect(schema).not.toMatch(/model\s+MesTraveler\b/);
    expect(schema).toMatch(/model\s+MesOperationInstance\b/);
    expect(schema).not.toMatch(/model\s+MesApprovalEvent\b/);
    expect(schema).toMatch(/model\s+ApprovalEvent\b/);
    expect(schema).toMatch(/model\s+TravelerDefinition\b/);
    expect(schema).toMatch(/model\s+TravelerRevision\b/);
    expect(mes0).toContain("A_APPROVAL_CONTRACT: 'GENERIC_APPROVAL_EVENT'");
    expect(mes0).not.toContain('MesApprovalEvent');
    expect(sharedIndex).toContain("export * from './mes0'");
    expect(sharedIndex).toContain("export * from './mes0-adapters'");
    expect(sharedIndex).not.toContain("export * from './mes0-fixtures'");
    expect(sharedIndex).toContain("export * from './mes3-traveler'");
  });

  it('keeps the synthetic handoff and forbids live wiring in this slice', async () => {
    const handoff = await readRepositoryFile('docs/workflows.md');
    const adapters = await readRepositoryFile('packages/shared/src/mes0-adapters.ts');
    const fixtures = await readRepositoryFile('packages/shared/src/mes0-fixtures.ts');

    expect(handoff).toContain('synthetic pump cover');
    expect(handoff).toContain('idempotencyKey');
    expect(handoff).toContain('forgeopsCommitTime');
    expect(handoff).toContain('no machine commands');
    expect(adapters).not.toMatch(/https?:\/\//);
    expect(adapters).not.toContain('fetch(');
    expect(fixtures).not.toMatch(/ExampleCorp/);
    expect(fixtures).not.toMatch(/customer/i);
  });
});
