// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  WorkItemAttachmentCreateRequestSchema,
  WorkItemCommentCreateRequestSchema,
  WorkItemCreateRequestSchema,
  WorkItemDuplicateQuerySchema,
  WorkItemIdParamSchema,
  WorkItemQuerySchema,
  WorkItemProjectFilterSchema,
  WorkItemTransitionRequestSchema,
  WorkItemUpdateRequestSchema,
  WorkDependencyCreateRequestSchema,
  WorkDependencyIdParamSchema,
  type WorkDependency,
  type WorkDependencyList,
  type AuthenticatedPrincipal,
  type WorkItem,
  type WorkItemAttachment,
  type WorkItemComment,
  type WorkItemDetail,
  type WorkItemDuplicateCandidate,
  type WorkItemPage,
  WorkPriorityConflictIdParamSchema,
  WorkPriorityConflictQuerySchema,
  WorkPriorityConflictResolutionRequestSchema,
  type WorkPriorityConflict,
  type PersonalWorkDashboard,
  type ManagerWorkDashboard,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { WorkService } from './work.service';

type WorkOperations = Pick<
  WorkService,
  | 'addAttachment'
  | 'addComment'
  | 'create'
  | 'detail'
  | 'listDependencies'
  | 'createDependency'
  | 'deleteDependency'
  | 'duplicateCandidates'
  | 'list'
  | 'personalDashboard'
  | 'managerDashboard'
  | 'listPriorityConflicts'
  | 'query'
  | 'resolvePriorityConflict'
  | 'transition'
  | 'update'
>;

@Controller('work-items')
export class WorkController {
  constructor(
    @Inject(WorkService)
    private readonly work: WorkOperations,
  ) {}

  @Get()
  @RequireAction('work.item.read')
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId?: string,
  ): Promise<WorkItem[]> {
    return this.work.list(principal, parseRequest(WorkItemProjectFilterSchema, projectId));
  }

  /**
   * M1.2 triage queue. Declared before `:workItemId` because Nest matches
   * routes in declaration order and `queue` would otherwise be parsed as a
   * work-item id and rejected by the uuid schema.
   */
  @Get('queue')
  @RequireAction('work.item.read')
  queue(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<WorkItemPage> {
    return this.work.query(principal, parseRequest(WorkItemQuerySchema, query ?? {}));
  }

  /** M1.2 duplicate candidates — advisory, never a gate on creation. */
  @Get('duplicates')
  @RequireAction('work.item.read')
  duplicates(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<WorkItemDuplicateCandidate[]> {
    return this.work.duplicateCandidates(
      principal,
      parseRequest(WorkItemDuplicateQuerySchema, query ?? {}),
    );
  }

  @Get('priority-conflicts')
  @RequireAction('work.priority_conflict.read')
  priorityConflicts(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<WorkPriorityConflict[]> {
    return this.work.listPriorityConflicts(
      principal,
      parseRequest(WorkPriorityConflictQuerySchema, query ?? {}),
    );
  }

  @Get('dashboard/personal')
  @RequireAction('work.dashboard.personal.read')
  personalDashboard(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<PersonalWorkDashboard> {
    return this.work.personalDashboard(principal);
  }

  @Get('dashboard/manager')
  @RequireAction('work.dashboard.manager.read')
  managerDashboard(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<ManagerWorkDashboard> {
    return this.work.managerDashboard(principal);
  }

  @Post('priority-conflicts/:conflictId/resolution')
  @RequireAction('work.priority_conflict.resolve')
  resolvePriorityConflict(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('conflictId') conflictId: string,
    @Body() body: unknown,
  ): Promise<WorkPriorityConflict> {
    return this.work.resolvePriorityConflict(
      principal,
      parseRequest(WorkPriorityConflictIdParamSchema, conflictId),
      parseRequest(WorkPriorityConflictResolutionRequestSchema, body),
    );
  }

  @Get(':workItemId')
  @RequireAction('work.item.read')
  detail(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
  ): Promise<WorkItemDetail> {
    return this.work.detail(principal, parseRequest(WorkItemIdParamSchema, workItemId));
  }

  @Get(':workItemId/dependencies')
  @RequireAction('work.dependency.read')
  listDependencies(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
  ): Promise<WorkDependencyList> {
    return this.work.listDependencies(principal, parseRequest(WorkItemIdParamSchema, workItemId));
  }

  @Post(':workItemId/dependencies')
  @RequireAction('work.dependency.create')
  createDependency(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Body() body: unknown,
  ): Promise<WorkDependency> {
    return this.work.createDependency(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkDependencyCreateRequestSchema, body),
    );
  }

  @Delete(':workItemId/dependencies/:dependencyId')
  @RequireAction('work.dependency.delete')
  deleteDependency(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Param('dependencyId') dependencyId: string,
  ): Promise<WorkDependency> {
    return this.work.deleteDependency(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkDependencyIdParamSchema, dependencyId),
    );
  }

  @Post()
  @RequireAction('work.item.create')
  create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<WorkItem> {
    return this.work.create(principal, parseRequest(WorkItemCreateRequestSchema, body));
  }

  @Patch(':workItemId')
  @RequireAction('work.item.update')
  update(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Body() body: unknown,
  ): Promise<WorkItem> {
    return this.work.update(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkItemUpdateRequestSchema, body),
    );
  }

  @Post(':workItemId/transitions')
  @RequireAction('work.item.transition')
  transition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Body() body: unknown,
  ): Promise<WorkItem> {
    return this.work.transition(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkItemTransitionRequestSchema, body),
    );
  }

  @Post(':workItemId/comments')
  @RequireAction('work.comment.create')
  addComment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Body() body: unknown,
  ): Promise<WorkItemComment> {
    return this.work.addComment(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkItemCommentCreateRequestSchema, body),
    );
  }

  @Post(':workItemId/attachments')
  @RequireAction('work.attachment.create')
  addAttachment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('workItemId') workItemId: string,
    @Body() body: unknown,
  ): Promise<WorkItemAttachment> {
    return this.work.addAttachment(
      principal,
      parseRequest(WorkItemIdParamSchema, workItemId),
      parseRequest(WorkItemAttachmentCreateRequestSchema, body),
    );
  }
}
