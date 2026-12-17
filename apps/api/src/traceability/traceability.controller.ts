// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import {
  TraceRequestSchema,
  TraceabilityReportArtifactFormatSchema,
  TraceabilityReportCaptureRequestSchema,
  TraceabilityReportIdSchema,
  TraceabilityScopeSchema,
  type AuthenticatedPrincipal,
  type RequirementTrace,
  type TraceabilityGapSummary,
  type TraceabilityReport,
  type TraceabilityReportListItem,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { TraceabilityService } from './traceability.service';

@Controller('traceability')
export class TraceabilityController {
  constructor(@Inject(TraceabilityService) private readonly service: TraceabilityService) {}

  @Get('trace')
  @RequireAction('traceability.read')
  async getTrace(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<RequirementTrace> {
    return this.service.getRequirementTrace(principal, parseRequest(TraceRequestSchema, query));
  }

  @Get('gaps')
  @RequireAction('traceability.read')
  async listGaps(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<TraceabilityGapSummary> {
    return this.service.listGaps(principal, parseRequest(TraceabilityScopeSchema, query));
  }

  @Post('reports')
  @RequireAction('traceability.report.capture')
  async capture(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<TraceabilityReport> {
    return this.service.captureReport(
      principal,
      parseRequest(TraceabilityReportCaptureRequestSchema, body),
    );
  }

  @Get('reports')
  @RequireAction('traceability.read')
  async listReports(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<TraceabilityReportListItem[]> {
    const scope = parseRequest(TraceabilityScopeSchema, query);
    return this.service.listReports(principal, scope);
  }

  @Get('reports/:reportId')
  @RequireAction('traceability.read')
  async getReport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reportId') reportId: string,
  ): Promise<TraceabilityReport> {
    return this.service.getReport(principal, parseRequest(TraceabilityReportIdSchema, reportId));
  }

  @Get('reports/:reportId/artifacts/:format')
  @RequireAction('traceability.report.export')
  async downloadArtifact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reportId') reportId: string,
    @Param('format') format: string,
  ): Promise<StreamableFile> {
    const parsedReportId = parseRequest(TraceabilityReportIdSchema, reportId);
    const parsedFormat = parseRequest(TraceabilityReportArtifactFormatSchema, format.toUpperCase());
    const download = await this.service.getArtifact(principal, parsedReportId, parsedFormat);
    const extension = parsedFormat === 'CSV' ? 'csv' : 'xlsx';
    const contentType =
      parsedFormat === 'CSV'
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return new StreamableFile(Buffer.from(download.bytes), {
      type: contentType,
      disposition: `attachment; filename="forgeops-traceability-${parsedReportId}.${extension}"`,
    });
  }
}
