// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { MarkingClearance } from '@forgeops/shared/markings';
import {
  evaluatePolicy,
  type PolicyAction,
  type PolicyDecision,
  type PolicyResource,
} from '@forgeops/policy';

export type PolicyEngine = (input: unknown) => PolicyDecision;

export const POLICY_ENGINE = Symbol('POLICY_ENGINE');

export const DEFAULT_POLICY_ENGINE: PolicyEngine = evaluatePolicy;

export interface PolicyRequest {
  principal: Pick<AuthenticatedPrincipal, 'organizationId' | 'personId' | 'roleKeys'> & {
    markingClearance?: MarkingClearance;
  };
  action: PolicyAction;
  resource: PolicyResource;
}

/**
 * Fail-closed wrapper around the pure engine: an engine fault, a malformed
 * decision, or anything other than an explicit ALLOW is a deny.
 */
@Injectable()
export class PolicyService {
  constructor(
    @Inject(POLICY_ENGINE)
    private readonly engine: PolicyEngine,
  ) {}

  decide(request: PolicyRequest): PolicyDecision {
    try {
      const decision = this.engine({
        principal: {
          organizationId: request.principal.organizationId,
          personId: request.principal.personId,
          roleKeys: request.principal.roleKeys,
          ...(request.principal.markingClearance !== undefined
            ? { markingClearance: request.principal.markingClearance }
            : {}),
        },
        action: request.action,
        resource: request.resource,
      });

      if (decision.effect === 'ALLOW') {
        return decision;
      }

      if (decision.effect === 'DENY' && typeof decision.reason === 'string') {
        return decision;
      }

      return denyUnavailable();
    } catch {
      return denyUnavailable();
    }
  }

  authorize(request: PolicyRequest): void {
    const decision = this.decide(request);

    if (decision.effect !== 'ALLOW') {
      throw new ForbiddenException('The requested action is not permitted.');
    }
  }
}

function denyUnavailable(): PolicyDecision {
  return { effect: 'DENY', reason: 'policy-service-unavailable' };
}
