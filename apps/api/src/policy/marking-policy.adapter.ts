// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
// Marking policy. Explicit human review is required before merge.
import { Inject, Injectable } from '@nestjs/common';
import {
  aggregateMarkings,
  inheritMarking,
  propagateMarking,
  type MarkingEvaluation,
  type PolicyAction,
  type PolicyDecision,
} from '@forgeops/policy';
import type { MarkingClearance, MarkingDerivativeKind } from '@forgeops/shared/markings';

import { PolicyService } from './policy.service';
import type { PolicyRequest } from './policy.service';

export interface MarkedAccessRequest {
  principal: PolicyRequest['principal'] & { markingClearance?: MarkingClearance };
  action: PolicyAction;
  organizationId: string;
  resourceMarking: unknown;
}

export interface MarkedDowngradeRequest {
  principal: PolicyRequest['principal'];
  organizationId: string;
  currentMarking: unknown;
  requestedMarking: unknown;
  rationale: string;
}

@Injectable()
export class MarkingPolicyAdapter {
  constructor(@Inject(PolicyService) private readonly policy: PolicyService) {}

  inherit(sources: readonly unknown[]): MarkingEvaluation {
    return inheritMarking(sources);
  }

  aggregate(members: readonly unknown[], declared?: unknown): MarkingEvaluation {
    return aggregateMarkings(members, declared);
  }

  propagate(sources: readonly unknown[], derivativeKind: MarkingDerivativeKind): MarkingEvaluation {
    return propagateMarking(sources, derivativeKind);
  }

  decideAccess(request: MarkedAccessRequest): PolicyDecision {
    return this.policy.decide({
      principal: request.principal,
      action: request.action,
      resource: {
        organizationId: request.organizationId,
        marking: request.resourceMarking,
      },
    });
  }

  decideDowngrade(request: MarkedDowngradeRequest): PolicyDecision {
    return this.policy.decide({
      principal: request.principal,
      action: 'marking.downgrade',
      resource: {
        organizationId: request.organizationId,
        marking: request.currentMarking,
        requestedMarking: request.requestedMarking,
        markingRationale: request.rationale,
      },
    });
  }
}
