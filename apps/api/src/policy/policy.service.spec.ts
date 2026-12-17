// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_POLICY_ENGINE,
  PolicyService,
  type PolicyEngine,
  type PolicyRequest,
} from './policy.service';

const organizationId = '0190f000-0000-7000-8000-000000000001';

function request(overrides: Partial<PolicyRequest> = {}): PolicyRequest {
  return {
    principal: {
      organizationId,
      personId: '0190f000-0000-7000-8000-000000000020',
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    },
    action: 'directory.role_assignment.assign',
    resource: {
      organizationId,
    },
    ...overrides,
  };
}

describe('M0.3: policy-service-down yields deny', () => {
  it('denies when the engine throws instead of deciding', () => {
    const failingEngine: PolicyEngine = () => {
      throw new Error('policy backend unreachable');
    };
    const service = new PolicyService(failingEngine);

    expect(service.decide(request())).toEqual({
      effect: 'DENY',
      reason: 'policy-service-unavailable',
    });
    expect(() => service.authorize(request())).toThrow(ForbiddenException);
  });

  it('denies an indeterminate or malformed engine result', () => {
    const indeterminateEngine = (() => undefined) as unknown as PolicyEngine;
    const malformedEngine = (() => ({ effect: 'MAYBE' })) as unknown as PolicyEngine;
    const malformedDecisionWithReason = (() => ({
      effect: 'MAYBE',
      reason: 'forged-engine-reason',
    })) as unknown as PolicyEngine;
    const denialWithoutReason = (() => ({ effect: 'DENY' })) as unknown as PolicyEngine;

    expect(new PolicyService(indeterminateEngine).decide(request())).toEqual({
      effect: 'DENY',
      reason: 'policy-service-unavailable',
    });
    expect(new PolicyService(malformedEngine).decide(request())).toEqual({
      effect: 'DENY',
      reason: 'policy-service-unavailable',
    });
    expect(new PolicyService(malformedDecisionWithReason).decide(request())).toEqual({
      effect: 'DENY',
      reason: 'policy-service-unavailable',
    });
    expect(new PolicyService(denialWithoutReason).decide(request())).toEqual({
      effect: 'DENY',
      reason: 'policy-service-unavailable',
    });
  });
});

describe('M0.3: the policy service is the central authorization decision', () => {
  it('allows and denies through the real engine', () => {
    const service = new PolicyService(DEFAULT_POLICY_ENGINE);

    expect(service.decide(request())).toEqual({ effect: 'ALLOW' });
    expect(() => service.authorize(request())).not.toThrow();

    const denied = request({
      principal: {
        organizationId,
        personId: '0190f000-0000-7000-8000-000000000021',
        roleKeys: ['ENGINEER'],
      },
    });

    // The engine's own deny reason is preserved — a denial must never be
    // laundered into the unavailable fallback.
    expect(service.decide(denied)).toEqual({
      effect: 'DENY',
      reason: 'required-role-missing',
    });
    expect(() => service.authorize(denied)).toThrow(ForbiddenException);
    expect(() => service.authorize(denied)).toThrow('The requested action is not permitted.');
  });

  it('denies a marked resource when the caller has no clearance', () => {
    const service = new PolicyService(DEFAULT_POLICY_ENGINE);
    const marked = request({
      action: 'work.item.read',
      principal: {
        organizationId,
        personId: '0190f000-0000-7000-8000-000000000021',
        roleKeys: ['ENGINEER'],
      },
      resource: {
        organizationId,
        marking: {
          taxonomyVersion: 'synthetic-m4.3.1',
          level: 'SYNTHETIC_RESTRICTED',
          compartments: [],
        },
      },
    });

    expect(service.decide(marked)).toEqual({
      effect: 'DENY',
      reason: 'marking-clearance-missing',
    });
  });
});
