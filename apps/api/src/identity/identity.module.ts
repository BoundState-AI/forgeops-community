// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { AuthController } from './auth.controller';
import { CredentialsAuthProvider } from './credentials/credentials-auth.provider';
import { EntraOidcAuthProvider } from './entra/entra-oidc-auth.provider';
import { EntraOidcClientFactory, OIDC_CLIENT_FACTORY } from './entra/oidc-client.factory';
import { IDENTITY_CONFIGURATION, loadIdentityConfiguration } from './identity.config';
import { IdentityService } from './identity.service';
import { IDENTITY_STORE } from './identity.store';
import { PrismaIdentityStore } from './prisma-identity.store';
import { SessionAuthGuard } from './session-auth.guard';
import {
  SECURE_SESSION_TOKEN_FACTORY,
  SESSION_CLOCK,
  SESSION_ID_FACTORY,
  SESSION_TOKEN_FACTORY,
  SessionService,
  SYSTEM_CLOCK,
  UUID_V7_ID_FACTORY,
} from './session.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [AuthController],
  providers: [
    {
      provide: IDENTITY_CONFIGURATION,
      useFactory: loadIdentityConfiguration,
    },
    PrismaIdentityStore,
    {
      provide: IDENTITY_STORE,
      useExisting: PrismaIdentityStore,
    },
    EntraOidcClientFactory,
    {
      provide: OIDC_CLIENT_FACTORY,
      useExisting: EntraOidcClientFactory,
    },
    CredentialsAuthProvider,
    EntraOidcAuthProvider,
    {
      provide: SESSION_CLOCK,
      useValue: SYSTEM_CLOCK,
    },
    {
      provide: SESSION_ID_FACTORY,
      useValue: UUID_V7_ID_FACTORY,
    },
    {
      provide: SESSION_TOKEN_FACTORY,
      useValue: SECURE_SESSION_TOKEN_FACTORY,
    },
    SessionService,
    IdentityService,
    {
      provide: APP_GUARD,
      useClass: SessionAuthGuard,
    },
  ],
  exports: [IDENTITY_CONFIGURATION, IDENTITY_STORE, SessionService, IdentityService],
})
export class IdentityModule {}
