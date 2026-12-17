// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'node:buffer';

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import type { SourceIntakeRecord } from './source-intake.ports';
import { SourceIntakeService } from './source-intake.service';

const CREATE_ACTION = 'tailoring.source_intake.create' satisfies PolicyAction;
const READ_ACTION = 'tailoring.source_intake.read' satisfies PolicyAction;
const RETRY_ACTION = 'tailoring.source_intake.scan_retry' satisfies PolicyAction;

@Controller('projects/:projectId/source-intakes')
export class SourceIntakeController {
  constructor(@Inject(SourceIntakeService) private readonly service: SourceIntakeService) {}

  @Post()
  @RequireAction(CREATE_ACTION)
  async createIntent(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<SourceIntakeRecord> {
    return this.service.createIntent(principal, projectId, body, idempotencyKey ?? '');
  }

  @Get()
  @RequireAction(READ_ACTION)
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ): Promise<SourceIntakeRecord[]> {
    return this.service.list(principal, projectId);
  }

  @Get(':sourceId')
  @RequireAction(READ_ACTION)
  async detail(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceId') sourceId: string,
  ): Promise<SourceIntakeRecord> {
    return this.service.detail(principal, projectId, sourceId);
  }

  @Post(':sourceId/scan-retry')
  @RequireAction(RETRY_ACTION)
  async retryScan(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceId') sourceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<SourceIntakeRecord> {
    return this.service.retryScan(principal, projectId, sourceId, idempotencyKey ?? '');
  }
}

export function parseContentLength(value: string | undefined): number {
  if (!value || !/^[1-9][0-9]*$/u.test(value)) {
    throw new BadRequestException('A positive numeric Content-Length header is required.');
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new BadRequestException('Content-Length exceeds the supported numeric range.');
  }
  return parsed;
}

export function parseContentDigest(value: string | undefined): string | null {
  if (value === undefined) return null;
  const match = /^sha-256=:([A-Za-z0-9+/]{43}=):$/iu.exec(value.trim());
  if (!match?.[1]) {
    throw new BadRequestException('Content-Digest must use sha-256=:base64: syntax.');
  }
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.byteLength !== 32 || bytes.toString('base64') !== match[1]) {
    throw new BadRequestException('Content-Digest must contain one canonical SHA-256 value.');
  }
  return bytes.toString('hex');
}
