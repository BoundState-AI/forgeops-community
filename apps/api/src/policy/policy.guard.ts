// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PolicyAction } from '@forgeops/policy';

import { PUBLIC_ROUTE_METADATA } from '../common/http/public-route.decorator';
import type { AuthenticatedRequest } from '../identity/authenticated-request';
import { PolicyService } from './policy.service';
import { REQUIRED_ACTION_METADATA } from './require-action.decorator';

type MetadataReflector = Pick<Reflector, 'getAllAndOverride'>;
type PolicyDecider = Pick<PolicyService, 'decide'>;

/**
 * Transport-level enforcement wired through the central policy service.
 * Every non-public route must declare a policy action; an undeclared route
 * or a non-ALLOW decision denies. Service-layer authorization remains the
 * authoritative check — this guard is defense in depth over the same engine.
 */
@Injectable()
export class PolicyGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: MetadataReflector,
    @Inject(PolicyService)
    private readonly policy: PolicyDecider,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const publicRoute = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (publicRoute) {
      return true;
    }

    const action = this.reflector.getAllAndOverride<PolicyAction | undefined>(
      REQUIRED_ACTION_METADATA,
      [context.getHandler(), context.getClass()],
    );
    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().principal;

    if (!action || !principal) {
      throw new ForbiddenException('The requested action is not permitted.');
    }

    const decision = this.policy.decide({
      principal,
      action,
      resource: {
        organizationId: principal.organizationId,
      },
    });

    if (decision.effect !== 'ALLOW') {
      throw new ForbiddenException('The requested action is not permitted.');
    }

    return true;
  }
}
