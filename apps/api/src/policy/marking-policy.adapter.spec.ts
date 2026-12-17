// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { createSyntheticMarking } from '@forgeops/policy';

import { MarkingPolicyAdapter } from './marking-policy.adapter';
import { DEFAULT_POLICY_ENGINE, PolicyService } from './policy.service';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000020';
const highlyRestricted = createSyntheticMarking('SYNTHETIC_HIGHLY_RESTRICTED');
const unrestricted = createSyntheticMarking('SYNTHETIC_UNCONTROLLED');

const admin = {
  organizationId,
  personId,
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN' as const],
  markingClearance: {
    taxonomyVersion: 'synthetic-m4.3.1' as const,
    maxLevel: 'SYNTHETIC_HIGHLY_RESTRICTED' as const,
    compartments: [],
    exclusiveRegimes: [],
    personStatus: 'SYNTHETIC_DOMESTIC' as const,
    foreignPersonException: false,
    exportEligible: true,
  },
};

describe('M4.3: policy adapter marking checks', () => {
  const adapter = new MarkingPolicyAdapter(new PolicyService(DEFAULT_POLICY_ENGINE));

  it('propagates a highly restricted source onto every derivative kind used by §33.10', () => {
    expect(adapter.propagate([highlyRestricted], 'ai_prompt').marking).toEqual(highlyRestricted);
    expect(adapter.propagate([highlyRestricted], 'embedding').marking).toEqual(highlyRestricted);
    expect(adapter.inherit([unrestricted, highlyRestricted]).marking).toEqual(highlyRestricted);
    expect(adapter.aggregate([highlyRestricted], unrestricted).outcome).toBe('CONFLICT');
  });

  it('denies a viewer who lacks clearance for a marked work item', () => {
    const decision = adapter.decideAccess({
      principal: { organizationId, personId, roleKeys: [] },
      action: 'work.item.read',
      organizationId,
      resourceMarking: highlyRestricted,
    });

    expect(decision).toEqual({ effect: 'DENY', reason: 'marking-clearance-missing' });
  });

  it('allows a named-authority downgrade only with rationale', () => {
    expect(
      adapter.decideDowngrade({
        principal: admin,
        organizationId,
        currentMarking: highlyRestricted,
        requestedMarking: unrestricted,
        rationale: 'Synthetic review-only declassification.',
      }),
    ).toEqual({ effect: 'ALLOW' });

    expect(
      adapter.decideDowngrade({
        principal: { organizationId, personId, roleKeys: ['ENGINEER'] },
        organizationId,
        currentMarking: highlyRestricted,
        requestedMarking: unrestricted,
        rationale: 'Synthetic review-only declassification.',
      }),
    ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });

    expect(
      adapter.decideDowngrade({
        principal: admin,
        organizationId,
        currentMarking: highlyRestricted,
        requestedMarking: unrestricted,
        rationale: '',
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-downgrade-rationale-missing' });
  });
});
