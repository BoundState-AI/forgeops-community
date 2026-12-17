// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import {
  EvidenceRecordCreateRequestSchema,
  EvidenceBundleCreateWithRevisionRequestSchema,
  EvidenceBundleRevisionCreateRequestSchema,
  EvidenceVerificationCreateRequestSchema,
  type AuthenticatedPrincipal,
  type EvidenceRecord,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceBundleMember,
  type EvidenceVerificationEvent,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { EvidenceService } from './evidence.service';

@Controller('evidence')
export class EvidenceController {
  constructor(@Inject(EvidenceService) private readonly svc: EvidenceService) {}

  @Post('records')
  @RequireAction('evidence.record.create')
  async createRecord(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<EvidenceRecord> {
    const req = parseRequest(EvidenceRecordCreateRequestSchema, body);
    return this.svc.createRecord(principal, req);
  }

  @Get('records')
  @RequireAction('evidence.read')
  async listRecords(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<EvidenceRecord[]> {
    return this.svc.listRecords(principal);
  }

  @Post('bundles')
  @RequireAction('evidence.bundle.revision.create')
  async createBundle(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: { linkedRequirementId?: string | null; linkedWorkItemId?: string | null },
  ): Promise<EvidenceBundle> {
    return this.svc.createBundle(
      principal,
      body?.linkedRequirementId ?? null,
      body?.linkedWorkItemId ?? null,
    );
  }

  @Post('bundles/with-revision')
  @RequireAction('evidence.bundle.revision.create')
  async createBundleWithRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<{
    bundle: EvidenceBundle;
    revision: EvidenceBundleRevision;
    members: EvidenceBundleMember[];
  }> {
    const request = parseRequest(EvidenceBundleCreateWithRevisionRequestSchema, body);
    return this.svc.createBundleWithRevision(principal, request);
  }

  @Get('bundles')
  @RequireAction('evidence.read')
  async listBundles(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<EvidenceBundle[]> {
    return this.svc.listBundles(principal);
  }

  @Post('bundles/:bundleId/revisions')
  @RequireAction('evidence.bundle.revision.create')
  async createBundleRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('bundleId') bundleId: string,
    @Body() body: unknown,
  ): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }> {
    const req = parseRequest(EvidenceBundleRevisionCreateRequestSchema, body);
    return this.svc.createBundleRevision(principal, bundleId, req);
  }

  @Get('bundles/:bundleId/revisions')
  @RequireAction('evidence.read')
  async listBundleRevisions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('bundleId') bundleId: string,
  ): Promise<EvidenceBundleRevision[]> {
    return this.svc.listBundleRevisions(principal, bundleId);
  }

  @Get('bundle-revisions/:revId/members')
  @RequireAction('evidence.read')
  async listMembers(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revId') bundleRevisionId: string,
  ): Promise<EvidenceBundleMember[]> {
    return this.svc.listMembers(principal, bundleRevisionId);
  }

  @Post('records/:id/verify')
  @RequireAction('evidence.verify')
  async verifyRecord(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<EvidenceVerificationEvent> {
    const req = parseRequest(EvidenceVerificationCreateRequestSchema, body);
    return this.svc.verify(principal, 'EvidenceRecord', id, req);
  }

  @Get('records/:id/verifications')
  @RequireAction('evidence.read')
  async listRecordVerifications(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<EvidenceVerificationEvent[]> {
    return this.svc.listVerifications(principal, 'EvidenceRecord', id);
  }

  @Post('bundle-revisions/:id/verify')
  @RequireAction('evidence.verify')
  async verifyBundleRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<EvidenceVerificationEvent> {
    const req = parseRequest(EvidenceVerificationCreateRequestSchema, body);
    return this.svc.verify(principal, 'EvidenceBundleRevision', id, req);
  }

  @Get('bundle-revisions/:id/verifications')
  @RequireAction('evidence.read')
  async listBundleRevisionVerifications(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<EvidenceVerificationEvent[]> {
    return this.svc.listVerifications(principal, 'EvidenceBundleRevision', id);
  }
}
