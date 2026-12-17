// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  aggregateMarkings,
  createSyntheticMarking,
  inheritMarking,
  propagateMarking,
} from '../../packages/policy/src/markings';
import { evaluatePolicy } from '../../packages/policy/src/policy';

const repositoryRoot = process.cwd();

async function repositoryFile(path: string): Promise<string> {
  return (await readFile(join(repositoryRoot, path), 'utf8')).replaceAll('\r\n', '\n');
}

describe('M4.3: §20.7 controlled-marking taxonomy with inheritance/aggregation/propagation', () => {
  it('Given two synthetic sources of different ranks, when a derivative is inherited, then the result is the most restrictive source', () => {
    const inherited = inheritMarking([
      createSyntheticMarking('SYNTHETIC_UNCONTROLLED'),
      createSyntheticMarking('SYNTHETIC_RESTRICTED'),
    ]);
    const aggregated = aggregateMarkings(
      [createSyntheticMarking('SYNTHETIC_INTERNAL')],
      createSyntheticMarking('SYNTHETIC_HIGHLY_RESTRICTED'),
    );
    const propagated = propagateMarking(
      [createSyntheticMarking('SYNTHETIC_RESTRICTED', ['SYNTHETIC_COMPARTMENT_RED'])],
      'search_chunk',
    );

    expect(inherited.marking?.level).toBe('SYNTHETIC_RESTRICTED');
    expect(aggregated.marking?.level).toBe('SYNTHETIC_HIGHLY_RESTRICTED');
    expect(propagated.marking).toEqual(
      createSyntheticMarking('SYNTHETIC_RESTRICTED', ['SYNTHETIC_COMPARTMENT_RED']),
    );
  });

  it('keeps the taxonomy synthetic and isolated from the M3.2 retrieval barrel', async () => {
    const contract = await repositoryFile('packages/shared/src/markings.ts');
    const engine = await repositoryFile('packages/policy/src/markings.ts');
    const sharedIndex = await repositoryFile('packages/shared/src/index.ts');

    expect(contract).toContain('taxonomyVersion: z.literal(SYNTHETIC_MARKING_TAXONOMY_VERSION)');
    expect(contract).toContain('SYNTHETIC_HIGHLY_RESTRICTED');
    expect(contract).toContain("z.enum([\n  'SYNTHETIC_UNCONTROLLED'");
    expect(engine).toContain('inheritMarking');
    expect(engine).toContain('aggregateMarkings');
    expect(engine).toContain('propagateMarking');
    expect(sharedIndex).not.toContain("export * from './markings'");
  });
});

describe('M4.3: fail-closed handling of conflicts or unknown markings', () => {
  it('Given an unknown, contradictory, or incomparable marking, when evaluation runs, then no weaker marking is emitted', () => {
    expect(inheritMarking(['CUI'])).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
    expect(
      inheritMarking([
        createSyntheticMarking('SYNTHETIC_RESTRICTED', [], 'SYNTHETIC_REGIME_NORTH'),
        createSyntheticMarking('SYNTHETIC_RESTRICTED', [], 'SYNTHETIC_REGIME_SOUTH'),
      ]),
    ).toEqual({
      outcome: 'CONFLICT',
      marking: null,
      reason: 'marking-conflict',
    });
    expect(
      aggregateMarkings(
        [createSyntheticMarking('SYNTHETIC_RESTRICTED')],
        createSyntheticMarking('SYNTHETIC_UNCONTROLLED'),
      ),
    ).toEqual({
      outcome: 'CONFLICT',
      marking: null,
      reason: 'marking-conflict',
    });
    expect(propagateMarking([], 'export').outcome).toBe('UNKNOWN');
  });
});

describe('M4.3: policy and audit integration', () => {
  it('Given a marked resource, when policy evaluates access or downgrade, then the second gate can only deny', () => {
    const organizationId = '0190f000-0000-7000-8000-000000000001';
    const personId = '0190f000-0000-7000-8000-000000000020';
    const restricted = createSyntheticMarking('SYNTHETIC_RESTRICTED');

    expect(
      evaluatePolicy({
        principal: { organizationId, personId, roleKeys: [] },
        action: 'work.item.read',
        resource: { organizationId, marking: restricted },
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-clearance-missing' });

    expect(
      evaluatePolicy({
        principal: { organizationId, personId, roleKeys: ['ENGINEER'] },
        action: 'marking.downgrade',
        resource: {
          organizationId,
          marking: restricted,
          requestedMarking: createSyntheticMarking('SYNTHETIC_UNCONTROLLED'),
          markingRationale: 'Synthetic review-only declassification.',
        },
      }),
    ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
  });

  it('wires adapters and records the exception-zone review requirement', async () => {
    const policyAdapter = await repositoryFile('apps/api/src/policy/marking-policy.adapter.ts');
    const auditAdapter = await repositoryFile('apps/api/src/audit/marking-audit.adapter.ts');
    const plan = await repositoryFile('docs/workflows.md');

    expect(policyAdapter).toContain('class MarkingPolicyAdapter');
    expect(policyAdapter).toContain('Explicit human review is required before merge.');
    expect(auditAdapter).toContain('class MarkingAuditAdapter');
    expect(auditAdapter).toContain('retainedMarking');
    expect(plan).toContain('exception-zone review');
    expect(plan).toContain('required before merge');
    expect(plan).toContain('marking / classification logic');
  });
});
