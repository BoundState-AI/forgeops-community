// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import {
  BlendFeedstockLotsRequestSchema,
  CompareCharacterizationRequestSchema,
  ConditionFeedstockLotRequestSchema,
  CreateFeedstockContainerRequestSchema,
  CreateFeedstockProductRequestSchema,
  CreateFeedstockWaiverRequestSchema,
  CreatePowderSampleRequestSchema,
  EvaluateFeedstockG1RequestSchema,
  ImportCharacterizationRequestSchema,
  IssueFeedstockPassportRequestSchema,
  ReceiveFeedstockLotRequestSchema,
  RecordContainerCustodyRequestSchema,
  RecordExposureEventRequestSchema,
  SplitFeedstockLotRequestSchema,
  type AuthenticatedPrincipal,
  type BlendFeedstockLotsRequest,
  type CharacterizationComparison,
  type CharacterizationResult,
  type CompareCharacterizationRequest,
  type ConditionFeedstockLotRequest,
  type CreateFeedstockContainerRequest,
  type CreateFeedstockProductRequest,
  type CreateFeedstockWaiverRequest,
  type CreatePowderSampleRequest,
  type EvaluateFeedstockG1Request,
  type ExposureEvent,
  type FeedstockContainer,
  type FeedstockLot,
  type FeedstockPassportDetail,
  type FeedstockProduct,
  type FeedstockWaiver,
  type FeedstockWorkbench,
  type ImportCharacterizationRequest,
  type IssueFeedstockPassportRequest,
  type PowderSample,
  type ReceiveFeedstockLotRequest,
  type RecordContainerCustodyRequest,
  type RecordExposureEventRequest,
  type SplitFeedstockLotRequest,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { FeedstockService } from './feedstock.service';

@Controller('process-assurance')
export class FeedstockController {
  constructor(
    @Inject(FeedstockService)
    private readonly feedstock: FeedstockService,
  ) {}

  @Get('projects/:projectId/pilots/:pilotId/feedstock')
  @RequireAction('processAssurance.feedstock.read')
  readWorkbench(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('pilotId') pilotId: string,
  ): Promise<FeedstockWorkbench> {
    return this.feedstock.readWorkbench(principal, projectId, pilotId);
  }

  @Post('products')
  @RequireAction('processAssurance.feedstock.manage')
  createProduct(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockProduct> {
    const request = parseRequest<CreateFeedstockProductRequest>(
      CreateFeedstockProductRequestSchema,
      body,
    );
    return this.feedstock.createProduct(principal, request, idempotencyKey ?? '');
  }

  @Post('lots')
  @RequireAction('processAssurance.feedstock.manage')
  receiveLot(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockLot> {
    const request = parseRequest<ReceiveFeedstockLotRequest>(
      ReceiveFeedstockLotRequestSchema,
      body,
    );
    return this.feedstock.receiveLot(principal, request, idempotencyKey ?? '');
  }

  @Post('lots/:id/split')
  @RequireAction('processAssurance.feedstock.manage')
  splitLot(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') lotId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockLot[]> {
    const request = parseRequest<SplitFeedstockLotRequest>(SplitFeedstockLotRequestSchema, body);
    return this.feedstock.splitLot(principal, lotId, request, idempotencyKey ?? '');
  }

  @Post('lots/blend')
  @RequireAction('processAssurance.feedstock.manage')
  blendLots(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockLot[]> {
    const request = parseRequest<BlendFeedstockLotsRequest>(BlendFeedstockLotsRequestSchema, body);
    return this.feedstock.blendLots(principal, request, idempotencyKey ?? '');
  }

  @Post('lots/:id/condition')
  @RequireAction('processAssurance.feedstock.manage')
  conditionLot(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') lotId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockLot[]> {
    const request = parseRequest<ConditionFeedstockLotRequest>(
      ConditionFeedstockLotRequestSchema,
      body,
    );
    return this.feedstock.conditionLot(principal, lotId, request, idempotencyKey ?? '');
  }

  @Post('containers')
  @RequireAction('processAssurance.feedstock.manage')
  createContainer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockContainer> {
    const request = parseRequest<CreateFeedstockContainerRequest>(
      CreateFeedstockContainerRequestSchema,
      body,
    );
    return this.feedstock.createContainer(principal, request, idempotencyKey ?? '');
  }

  @Get('containers/:id')
  @RequireAction('processAssurance.feedstock.read')
  readContainer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') containerId: string,
  ): Promise<FeedstockPassportDetail> {
    return this.feedstock.readContainerDetail(principal, containerId);
  }

  @Post('containers/:id/custody')
  @RequireAction('processAssurance.feedstock.manage')
  recordCustody(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') containerId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockContainer> {
    const request = parseRequest<RecordContainerCustodyRequest>(
      RecordContainerCustodyRequestSchema,
      body,
    );
    return this.feedstock.recordCustody(principal, containerId, request, idempotencyKey ?? '');
  }

  @Post('containers/:id/exposures')
  @RequireAction('processAssurance.feedstock.manage')
  recordExposure(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') containerId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ExposureEvent> {
    const request = parseRequest<RecordExposureEventRequest>(
      RecordExposureEventRequestSchema,
      body,
    );
    return this.feedstock.recordExposure(principal, containerId, request, idempotencyKey ?? '');
  }

  @Post('containers/:id/g1')
  @RequireAction('processAssurance.gate.evaluate')
  evaluateG1(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') containerId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockPassportDetail> {
    const request = parseRequest<EvaluateFeedstockG1Request>(EvaluateFeedstockG1RequestSchema, {
      ...(typeof body === 'object' && body !== null ? body : {}),
      containerId,
    });
    return this.feedstock.evaluateG1(principal, request, idempotencyKey ?? '');
  }

  @Post('samples')
  @RequireAction('processAssurance.feedstock.manage')
  createSample(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<PowderSample> {
    const request = parseRequest<CreatePowderSampleRequest>(CreatePowderSampleRequestSchema, body);
    return this.feedstock.createSample(principal, request, idempotencyKey ?? '');
  }

  @Post('characterizations/import')
  @RequireAction('processAssurance.feedstock.characterize')
  importCharacterization(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<CharacterizationResult> {
    const request = parseRequest<ImportCharacterizationRequest>(
      ImportCharacterizationRequestSchema,
      body,
    );
    return this.feedstock.importCharacterization(principal, request, idempotencyKey ?? '');
  }

  @Post('characterizations/compare')
  @RequireAction('processAssurance.feedstock.read')
  compare(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<CharacterizationComparison> {
    const request = parseRequest<CompareCharacterizationRequest>(
      CompareCharacterizationRequestSchema,
      body,
    );
    return this.feedstock.compareCharacterization(principal, request);
  }

  @Post('passports')
  @RequireAction('processAssurance.passport.issue')
  issuePassport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockPassportDetail> {
    const request = parseRequest<IssueFeedstockPassportRequest>(
      IssueFeedstockPassportRequestSchema,
      body,
    );
    return this.feedstock.issuePassport(principal, request, idempotencyKey ?? '');
  }

  @Get('passports/:id')
  @RequireAction('processAssurance.feedstock.read')
  readPassport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') passportId: string,
  ): Promise<FeedstockPassportDetail> {
    return this.feedstock.readPassport(principal, passportId);
  }

  @Get('passports/:id/export')
  @RequireAction('processAssurance.artifact.export')
  async exportPassport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') passportId: string,
  ): Promise<StreamableFile> {
    const detail = await this.feedstock.readPassport(principal, passportId);
    if (!detail.artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock passport has no issued artifact.');
    }
    const artifact = await this.feedstock.readArtifact(principal, detail.artifact.id);
    return new StreamableFile(Buffer.from(artifact.content), {
      type: 'application/json; charset=utf-8',
      disposition: `attachment; filename="feedstock-passport-${artifact.id}.json"`,
    });
  }

  @Post('waivers')
  @RequireAction('processAssurance.feedstock.manage')
  createWaiver(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<FeedstockWaiver> {
    const request = parseRequest<CreateFeedstockWaiverRequest>(
      CreateFeedstockWaiverRequestSchema,
      body,
    );
    return this.feedstock.createWaiver(principal, request, idempotencyKey ?? '');
  }
}
