// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createParamDecorator, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import type { AuthenticatedRequest } from './authenticated-request';

export function currentPrincipalFactory(
  _data: unknown,
  context: ExecutionContext,
): AuthenticatedPrincipal {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

  if (!request.principal) {
    throw new UnauthorizedException('Authentication required.');
  }

  return request.principal;
}

export const CurrentPrincipal = createParamDecorator(currentPrincipalFactory);
