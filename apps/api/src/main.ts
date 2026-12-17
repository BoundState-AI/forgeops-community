// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import './config/environment';
import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { correlationMiddleware } from './common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from './common/http/forgeops-exception.filter';
import { configureJsonBodyParser } from './common/http/json-body-parser';
import { allowedWebOrigin, sameOriginMiddleware } from './common/http/same-origin.middleware';

async function bootstrap(): Promise<void> {
  // JSON only, deliberately. Nest registers a urlencoded parser by default, and
  // that parser is what made a cross-site HTML form POST a working attack: a
  // form body is a CORS *simple* request, so it is dispatched with no preflight,
  // reaches the handler, and its `Set-Cookie` is applied to the victim's browser
  // — planting the attacker's session. Every request this API is meant to serve
  // carries `application/json`, which browsers must preflight and CORS then
  // refuses cross-origin. Removing the parser removes the capability rather than
  // adding a check that has to be remembered.
  //
  // Registered through the adapter rather than by importing `express` directly:
  // express reaches this package only as a transitive dependency of
  // @nestjs/platform-express, so a direct import type-checks against
  // @types/express and then fails to resolve at run time under pnpm's isolated
  // linker — the API would not boot on a clean install.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: true,
    bodyParser: false,
  });

  // Correlation first, and before anything that can terminate a request. Both
  // the origin check and the JSON parser reject without reaching a controller,
  // and a rejection carrying no correlation id cannot be tied back to the
  // request that caused it — which is most of what a correlation id is for.
  app.use(correlationMiddleware);
  app.use(sameOriginMiddleware);
  configureJsonBodyParser(app);
  app.useGlobalFilters(new ForgeOpsExceptionFilter());
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: allowedWebOrigin(),
    credentials: true,
  });

  // Railway and other container platforms provide PORT. API_PORT remains the
  // explicit ForgeOps override used by local development and customer-hosted
  // profiles, while PORT keeps the same image portable across managed hosts.
  const port = Number.parseInt(process.env['API_PORT'] ?? process.env['PORT'] ?? '4000', 10);
  const host = process.env['API_HOST'] ?? '0.0.0.0';

  await app.listen(port, host);
}

void bootstrap();
