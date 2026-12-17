// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { PUBLIC_ROUTE_METADATA } from '../common/http/public-route.decorator';
import type { AuthenticatedRequest } from './authenticated-request';
import { readSessionCookie } from './session-cookie';
import { SessionService } from './session.service';

type MetadataReflector = Pick<Reflector, 'getAllAndOverride'>;
type SessionResolver = Pick<SessionService, 'resolve'>;

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: MetadataReflector,
    @Inject(SessionService)
    private readonly sessions: SessionResolver,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const publicRoute = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (publicRoute) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readSessionCookie(request.headers.cookie);

    if (!token) {
      throw new UnauthorizedException('Authentication required.');
    }

    const principal = await this.sessions.resolve(token);

    if (!principal) {
      throw new UnauthorizedException('Authentication required.');
    }

    request.principal = principal;
    return true;
  }
}
