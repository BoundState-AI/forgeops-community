// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/** M1.5b is deliberately an in-app vertical; external channels are follow-up integrations. */
export const NotificationChannelSchema = z.literal('IN_APP');
export type NotificationChannel = z.infer<typeof NotificationChannelSchema>;

export const NotificationKindSchema = z.enum([
  'WORK_TRANSITION',
  'WORK_COMMENT',
  'PRIORITY_CONFLICT',
  'PRIORITY_CONFLICT_RESOLVED',
]);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

/** Narrow parsers for the JSON details used by the supported source events. */
export const NotificationTransitionDetailsSchema = z.object({
  toState: z.string().trim().min(1).max(60),
});
export type NotificationTransitionDetails = z.infer<typeof NotificationTransitionDetailsSchema>;

export const NotificationCommentDetailsSchema = z.object({
  workItemId: z.uuid(),
});
export type NotificationCommentDetails = z.infer<typeof NotificationCommentDetailsSchema>;

export const NotificationConflictDetailsSchema = z.object({
  executionHolderPersonId: z.uuid(),
  managerPersonId: z.uuid(),
});
export type NotificationConflictDetails = z.infer<typeof NotificationConflictDetailsSchema>;

export const NOTIFICATION_PAGE_LIMIT = 25;
export const NOTIFICATION_MAX_QUERY_OFFSET = 10_000;
export const NOTIFICATION_EVENT_SCAN_LIMIT = 250;
export const NOTIFICATION_DISPATCH_WINDOW_DAYS = 30;
export const NOTIFICATION_DIGEST_WINDOW_HOURS = 24;
export const NOTIFICATION_DIGEST_GROUP_LIMIT = 20;
export const NOTIFICATION_DISPATCH_BATCH_LIMIT = 50;
export const NOTIFICATION_DISPATCH_LEASE_SECONDS = 120;
export const NOTIFICATION_DISPATCH_MAX_ATTEMPTS = 8;
export const NOTIFICATION_DISPATCH_RETRY_BASE_SECONDS = 5;

const QueryInteger = z
  .union([z.number().int(), z.string().regex(/^\d{1,6}$/)])
  .transform((value) => (typeof value === 'number' ? value : Number(value)));

export const NotificationQuerySchema = z.object({
  unreadOnly: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .optional(),
  limit: QueryInteger.pipe(z.number().int().min(1).max(NOTIFICATION_PAGE_LIMIT)).default(
    NOTIFICATION_PAGE_LIMIT,
  ),
  offset: QueryInteger.pipe(z.number().int().min(0).max(NOTIFICATION_MAX_QUERY_OFFSET)).default(0),
});
export type NotificationQuery = z.infer<typeof NotificationQuerySchema>;

export const NotificationIdParamSchema = z.uuid();

export const NotificationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  recipientPersonId: z.uuid(),
  sourceActivityEventId: z.uuid(),
  channel: NotificationChannelSchema,
  kind: NotificationKindSchema,
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(1000),
  resourceType: z.string().trim().min(1).max(120),
  resourceId: z.uuid(),
  occurredAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationPageSchema = z.object({
  items: z.array(NotificationSchema).max(NOTIFICATION_PAGE_LIMIT),
  total: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(NOTIFICATION_PAGE_LIMIT),
  offset: z.number().int().min(0).max(NOTIFICATION_MAX_QUERY_OFFSET),
  hasMore: z.boolean(),
});
export type NotificationPage = z.infer<typeof NotificationPageSchema>;

export const NotificationDigestGroupSchema = z.object({
  kind: NotificationKindSchema,
  label: z.string().trim().min(1).max(120),
  count: z.number().int().positive(),
  unreadCount: z.number().int().nonnegative(),
  latestOccurredAt: z.iso.datetime(),
});
export type NotificationDigestGroup = z.infer<typeof NotificationDigestGroupSchema>;

export const NotificationDigestSchema = z.object({
  organizationId: z.uuid(),
  personId: z.uuid(),
  generatedAt: z.iso.datetime(),
  windowStart: z.iso.datetime(),
  windowEnd: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
  groups: z.array(NotificationDigestGroupSchema).max(NOTIFICATION_DIGEST_GROUP_LIMIT),
  groupsHasMore: z.boolean(),
});
export type NotificationDigest = z.infer<typeof NotificationDigestSchema>;

export const NOTIFICATION_KIND_LABELS: Readonly<Record<NotificationKind, string>> = Object.freeze({
  WORK_TRANSITION: 'Work transitions',
  WORK_COMMENT: 'Work comments',
  PRIORITY_CONFLICT: 'Priority conflicts',
  PRIORITY_CONFLICT_RESOLVED: 'Resolved priority conflicts',
});
