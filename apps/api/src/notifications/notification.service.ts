// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type {
  AuthenticatedPrincipal,
  Notification,
  NotificationDigest,
  NotificationPage,
  NotificationQuery,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { NOTIFICATION_STORE, type NotificationStore } from './notification.store';

@Injectable()
export class NotificationService {
  constructor(
    @Inject(NOTIFICATION_STORE)
    private readonly store: NotificationStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async list(
    principal: AuthenticatedPrincipal,
    query: NotificationQuery,
  ): Promise<NotificationPage> {
    this.authorize(principal, 'notifications.read');
    return this.store.list(principal.organizationId, principal.personId, query);
  }

  async digest(principal: AuthenticatedPrincipal): Promise<NotificationDigest> {
    this.authorize(principal, 'notifications.read');
    return this.store.digest(principal.organizationId, principal.personId);
  }

  async markRead(principal: AuthenticatedPrincipal, notificationId: string): Promise<Notification> {
    this.authorize(principal, 'notifications.read_state.update');

    const notification = await this.store.markRead(
      principal.organizationId,
      principal.personId,
      notificationId,
      new Date(),
    );

    if (!notification) {
      throw new ForgeOpsError('NOT_FOUND', 'The notification is unavailable.');
    }

    return notification;
  }

  private authorize(
    principal: AuthenticatedPrincipal,
    action: 'notifications.read' | 'notifications.read_state.update',
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }
}
