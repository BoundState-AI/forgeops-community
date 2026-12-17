// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Notification,
  NotificationDigest,
  NotificationPage,
  NotificationQuery,
} from '@forgeops/shared';

export const NOTIFICATION_STORE = Symbol('NOTIFICATION_STORE');

export interface NotificationStore {
  list(
    organizationId: string,
    personId: string,
    query: NotificationQuery,
  ): Promise<NotificationPage>;
  digest(organizationId: string, personId: string, now?: Date): Promise<NotificationDigest>;
  markRead(
    organizationId: string,
    personId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<Notification | null>;
}
