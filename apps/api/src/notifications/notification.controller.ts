// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import {
  NotificationIdParamSchema,
  NotificationQuerySchema,
  type AuthenticatedPrincipal,
  type Notification,
  type NotificationDigest,
  type NotificationPage,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { NotificationService } from './notification.service';

type NotificationOperations = Pick<NotificationService, 'digest' | 'list' | 'markRead'>;

@Controller('notifications')
export class NotificationController {
  constructor(
    @Inject(NotificationService)
    private readonly notifications: NotificationOperations,
  ) {}

  @Get()
  @RequireAction('notifications.read')
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<NotificationPage> {
    return this.notifications.list(principal, parseRequest(NotificationQuerySchema, query ?? {}));
  }

  @Get('digest')
  @RequireAction('notifications.read')
  digest(@CurrentPrincipal() principal: AuthenticatedPrincipal): Promise<NotificationDigest> {
    return this.notifications.digest(principal);
  }

  @Post(':notificationId/read')
  @RequireAction('notifications.read_state.update')
  markRead(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('notificationId') notificationId: string,
    @Body() _body: unknown,
  ): Promise<Notification> {
    return this.notifications.markRead(
      principal,
      parseRequest(NotificationIdParamSchema, notificationId),
    );
  }
}
