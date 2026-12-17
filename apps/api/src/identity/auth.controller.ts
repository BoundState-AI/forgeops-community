// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  CredentialsLoginRequestSchema,
  OidcCallbackQuerySchema,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import type { Response } from 'express';

import { PublicRoute } from '../common/http/public-route.decorator';
import { parseRequest } from '../common/http/request-validation';
import { RequireAction } from '../policy/require-action.decorator';
import { CurrentPrincipal } from './current-principal.decorator';
import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from './identity.config';
import { IdentityService } from './identity.service';
import { SESSION_COOKIE_NAME } from './session-cookie';
import { SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(IdentityService)
    private readonly identity: IdentityService,
    @Inject(SessionService)
    private readonly sessions: SessionService,
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
  ) {}

  @PublicRoute()
  @Post('credentials/login')
  async credentialsLogin(
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthenticatedPrincipal> {
    const session = await this.identity.authenticateCredentials(
      parseRequest(CredentialsLoginRequestSchema, body),
    );

    this.setSessionCookie(response, session.token, session.principal.expiresAt);
    return session.principal;
  }

  @PublicRoute()
  @Get('entra/start')
  async entraStart(
    @Query('returnTo') returnTo: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const start = await this.identity.beginEntra(returnTo ?? '/directory');
    response.redirect(HttpStatus.FOUND, start.authorizationUrl);
  }

  @PublicRoute()
  @Get('entra/callback')
  async entraCallback(@Query() query: unknown, @Res() response: Response): Promise<void> {
    const session = await this.identity.completeEntra(parseRequest(OidcCallbackQuerySchema, query));

    this.setSessionCookie(response, session.token, session.principal.expiresAt);
    response.redirect(
      HttpStatus.FOUND,
      new URL(session.returnTo, this.configuration.webOrigin).toString(),
    );
  }

  @Get('me')
  @RequireAction('identity.principal.read')
  me(@CurrentPrincipal() principal: AuthenticatedPrincipal): AuthenticatedPrincipal {
    return principal;
  }

  @Post('logout')
  @RequireAction('identity.session.revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.revoke(principal);
    response.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.configuration.secureCookies,
      path: '/',
    });
  }

  private setSessionCookie(response: Response, token: string, expiresAt: string): void {
    response.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.configuration.secureCookies,
      path: '/',
      expires: new Date(expiresAt),
    });
  }
}
