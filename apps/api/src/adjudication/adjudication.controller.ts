// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type {
  ActionRecord,
  AdjudicationAdvisorRunSummary,
  AdjudicationSession,
  AdjudicationSessionDetail,
  AdjudicationSessionListItem,
  AdjudicationSessionRequirement,
  AdjudicationFreeze,
  AdjudicationFreezePreview,
  AdjudicationStalenessFlag,
  AdjudicationStalenessResolution,
  AuthenticatedPrincipal,
  CurrentRequirementJudgments,
  SessionClaim,
} from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { AdjudicationService } from './adjudication.service';

type AdjudicationOperations = Pick<
  AdjudicationService,
  | 'list'
  | 'listCandidates'
  | 'detail'
  | 'membership'
  | 'listStaleness'
  | 'freezePreview'
  | 'freeze'
  | 'findFreeze'
  | 'resolveStaleness'
  | 'createSession'
  | 'recordClaim'
  | 'askFocusedQuestion'
  | 'answerAndPropose'
  | 'retryProposal'
  | 'acceptJudgments'
  | 'confirmAction'
>;

/**
 * Route IDs are not a second source of truth: require each body selector to
 * agree with the routed session/action identity before it reaches the service.
 */
function bindRouteId(
  body: unknown,
  field: 'adjudicationSessionId' | 'actionRecordId' | 'stalenessFlagId',
  id: string,
): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException('Invalid request.');
  }
  const command = body as Record<string, unknown>;
  if (field in command && command[field] !== id) {
    throw new BadRequestException('Route and command identifiers do not match.');
  }
  return { ...command, [field]: id };
}

@Controller('adjudication-sessions')
export class AdjudicationController {
  constructor(
    @Inject(AdjudicationService)
    private readonly adjudication: AdjudicationOperations,
  ) {}

  @Get()
  @RequireAction('adjudication.sessions.read')
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<readonly AdjudicationSessionListItem[]> {
    return this.adjudication.list(principal, query);
  }

  @Get('candidates')
  @RequireAction('adjudication.sessions.read')
  candidates(@CurrentPrincipal() principal: AuthenticatedPrincipal, @Query() query: unknown) {
    return this.adjudication.listCandidates(principal, query);
  }

  @Get(':adjudicationSessionId')
  @RequireAction('adjudication.sessions.read')
  detail(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Query('projectId') projectId: string | undefined,
  ): Promise<AdjudicationSessionDetail> {
    return this.adjudication.detail(principal, { projectId, adjudicationSessionId });
  }

  @Get(':adjudicationSessionId/membership')
  @RequireAction('adjudication.sessions.read')
  membership(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Query('projectId') projectId: string | undefined,
  ): Promise<readonly AdjudicationSessionRequirement[]> {
    return this.adjudication.membership(principal, { projectId, adjudicationSessionId });
  }

  @Get(':adjudicationSessionId/staleness')
  @RequireAction('adjudication.sessions.read')
  staleness(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Query('projectId') projectId: string | undefined,
    @Query('unresolvedOnly') unresolvedOnly: string | undefined,
  ): Promise<readonly AdjudicationStalenessFlag[]> {
    return this.adjudication.listStaleness(principal, {
      projectId,
      adjudicationSessionId,
      unresolvedOnly: unresolvedOnly === undefined ? true : unresolvedOnly !== 'false',
    });
  }

  @Post()
  @RequireAction('adjudication.sessions.manage')
  create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<AdjudicationSession> {
    return this.adjudication.createSession(principal, body);
  }

  @Get(':adjudicationSessionId/freeze/preview')
  @RequireAction('adjudication.sessions.read')
  freezePreview(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Query('projectId') projectId: string | undefined,
  ): Promise<AdjudicationFreezePreview> {
    return this.adjudication.freezePreview(principal, { projectId, adjudicationSessionId });
  }

  @Get(':adjudicationSessionId/freeze')
  @RequireAction('adjudication.sessions.read')
  findFreeze(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Query('projectId') projectId: string | undefined,
  ): Promise<AdjudicationFreeze> {
    return this.adjudication.findFreeze(principal, { projectId, adjudicationSessionId });
  }

  @Post(':adjudicationSessionId/freeze')
  @RequireAction('adjudication.sessions.manage')
  freeze(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<AdjudicationFreeze> {
    const command = bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId) as {
      projectId?: unknown;
      adjudicationSessionId: string;
    };
    return this.adjudication.freeze(principal, command);
  }

  @Post(':adjudicationSessionId/claims')
  @RequireAction('adjudication.claims.record')
  recordClaim(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<SessionClaim> {
    return this.adjudication.recordClaim(
      principal,
      bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId),
    );
  }

  @Post(':adjudicationSessionId/advisor/questions')
  @RequireAction('adjudication.advisor.request')
  askFocusedQuestion(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    return this.adjudication.askFocusedQuestion(
      principal,
      bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId),
    );
  }

  @Post(':adjudicationSessionId/advisor-answers')
  @RequireAction('adjudication.advisor.request')
  answerAndPropose(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    return this.adjudication.answerAndPropose(
      principal,
      bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId),
    );
  }

  @Post(':adjudicationSessionId/advisor/proposals/retry')
  @RequireAction('adjudication.advisor.request')
  retryProposal(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    return this.adjudication.retryProposal(
      principal,
      bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId),
    );
  }

  @Post(':adjudicationSessionId/judgments')
  @RequireAction('adjudication.judgments.record')
  acceptJudgments(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Body() body: unknown,
  ): Promise<CurrentRequirementJudgments> {
    return this.adjudication.acceptJudgments(
      principal,
      bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId),
    );
  }

  @Post(':adjudicationSessionId/staleness/:stalenessFlagId/resolve')
  @RequireAction('adjudication.judgments.record')
  resolveStaleness(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Param('stalenessFlagId') stalenessFlagId: string,
    @Body() body: unknown,
  ): Promise<AdjudicationStalenessResolution> {
    const sessionBound = bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId);
    return this.adjudication.resolveStaleness(
      principal,
      bindRouteId(sessionBound, 'stalenessFlagId', stalenessFlagId),
    );
  }

  @Post(':adjudicationSessionId/actions/:actionRecordId/confirm')
  @RequireAction('adjudication.actions.confirm')
  confirmAction(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('adjudicationSessionId') adjudicationSessionId: string,
    @Param('actionRecordId') actionRecordId: string,
    @Body() body: unknown,
  ): Promise<ActionRecord> {
    const sessionBound = bindRouteId(body, 'adjudicationSessionId', adjudicationSessionId);
    return this.adjudication.confirmAction(
      principal,
      bindRouteId(sessionBound, 'actionRecordId', actionRecordId),
    );
  }
}
