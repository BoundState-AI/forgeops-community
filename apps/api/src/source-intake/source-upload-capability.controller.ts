// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Controller, Header, Headers, Inject, Param, Post, Put, Req, Body } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Request } from 'express';

import { PublicRoute } from '../common/http/public-route.decorator';
import { allowedWebOrigin } from '../common/http/same-origin.middleware';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { parseContentDigest, parseContentLength } from './source-intake.controller';
import type { SourceUploadCapabilityResponse, SourceUploadResponse } from './source-intake.ports';
import { SourceUploadCapabilityService } from './source-upload-capability.service';

const CREATE_ACTION = 'tailoring.source_intake.create' as PolicyAction;

@Controller('projects/:projectId/source-intakes/:sourceId/upload-capability')
export class SourceUploadCapabilityController {
  constructor(
    @Inject(SourceUploadCapabilityService)
    private readonly service: SourceUploadCapabilityService,
  ) {}

  @Post()
  @RequireAction(CREATE_ACTION)
  @Header('Cache-Control', 'private, no-store')
  async mint(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceId') sourceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<SourceUploadCapabilityResponse> {
    return this.service.mint(principal, projectId, sourceId, idempotencyKey ?? '', body);
  }
}

@Controller('source-intake-uploads/:sourceId/content')
export class SourceUploadContentController {
  constructor(
    @Inject(SourceUploadCapabilityService)
    private readonly service: SourceUploadCapabilityService,
  ) {}

  @Put()
  @PublicRoute()
  @Header('Cache-Control', 'private, no-store')
  async upload(
    @Param('sourceId') sourceId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('content-type') contentType: string | undefined,
    @Headers('content-length') contentLength: string | undefined,
    @Headers('content-digest') contentDigest: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Headers('sec-fetch-site') fetchSite: string | undefined,
    @Headers('sec-fetch-mode') fetchMode: string | undefined,
    @Headers('sec-fetch-dest') fetchDest: string | undefined,
    @Req() request: Request,
  ): Promise<SourceUploadResponse> {
    this.service.assertAvailable();
    if (contentType?.toLowerCase() !== 'application/octet-stream') {
      throw new ForgeOpsError(
        'VALIDATION',
        'Source content must use application/octet-stream transport encoding.',
      );
    }
    return this.service.upload({
      authorization,
      browserRequest: { origin, fetchSite, fetchMode, fetchDest },
      allowedOrigin: allowedWebOrigin(),
      method: request.method,
      sourceId,
      idempotencyKey: idempotencyKey ?? '',
      contentLength: parseContentLength(contentLength),
      contentDigestSha256: parseContentDigest(contentDigest),
      body: request as Request & AsyncIterable<Uint8Array>,
    });
  }
}
