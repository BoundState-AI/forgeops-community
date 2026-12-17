// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  BlockerEscalationStateSchema,
  PriorityClassSchema,
  WorkItemDisplayIdSchema,
  WorkPriorityConflictSchema,
  WORK_PRIORITY_CONFLICT_QUEUE_LIMIT,
} from './work';
import { WorkItemStateSchema } from './work-lifecycle';

/** M1.5a keeps dashboard reads bounded until cursor pagination is designed. */
export const WORK_DASHBOARD_RECORD_LIMIT = 50;
export const WORK_DASHBOARD_GROUP_LIMIT = 100;
export const WORK_DASHBOARD_DUE_SOON_DAYS = 7;
export const WORK_DASHBOARD_STALLED_DAYS = 7;

export const WorkDashboardMetricKeySchema = z.enum([
  'ASSIGNED_WORK',
  'AWAITING_RESPONSE',
  'DUE_SOON',
  'OVERDUE',
  'BLOCKED_WORK',
  'REVIEWS_AWAITING_ACTION',
  'OVERDUE_WORK',
  'STALLED_WORK',
  'UNASSIGNED_WORK',
]);
export type WorkDashboardMetricKey = z.infer<typeof WorkDashboardMetricKeySchema>;

export const WorkDashboardRecordSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  displayId: WorkItemDisplayIdSchema,
  title: z.string().trim().min(1).max(200),
  state: WorkItemStateSchema,
  priority: PriorityClassSchema.nullable(),
  targetDate: z.iso.datetime().nullable(),
  accountableOwnerPersonId: z.uuid().nullable(),
  executorPersonId: z.uuid().nullable(),
  blockerDescription: z.string().trim().min(1).max(2000).nullable(),
  escalationState: BlockerEscalationStateSchema.nullable(),
  updatedAt: z.iso.datetime(),
});
export type WorkDashboardRecord = z.infer<typeof WorkDashboardRecordSchema>;

export const WorkDashboardMetricSchema = z.object({
  key: WorkDashboardMetricKeySchema,
  label: z.string().trim().min(1).max(120),
  count: z.number().int().nonnegative(),
  records: z.array(WorkDashboardRecordSchema).max(WORK_DASHBOARD_RECORD_LIMIT),
  hasMore: z.boolean(),
});
export type WorkDashboardMetric = z.infer<typeof WorkDashboardMetricSchema>;

export const WorkDashboardGroupSchema = z.object({
  key: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(160),
  count: z.number().int().nonnegative(),
  records: z.array(WorkDashboardRecordSchema).max(WORK_DASHBOARD_RECORD_LIMIT),
  hasMore: z.boolean(),
});
export type WorkDashboardGroup = z.infer<typeof WorkDashboardGroupSchema>;

export const PersonalWorkDashboardSchema = z.object({
  organizationId: z.uuid(),
  personId: z.uuid(),
  generatedAt: z.iso.datetime(),
  metrics: z.array(WorkDashboardMetricSchema).max(20),
  priorityConflicts: z.array(WorkPriorityConflictSchema).max(WORK_PRIORITY_CONFLICT_QUEUE_LIMIT),
});
export type PersonalWorkDashboard = z.infer<typeof PersonalWorkDashboardSchema>;

export const ManagerWorkDashboardSchema = z.object({
  organizationId: z.uuid(),
  generatedAt: z.iso.datetime(),
  metrics: z.array(WorkDashboardMetricSchema).max(20),
  workload: z.array(WorkDashboardGroupSchema).max(WORK_DASHBOARD_GROUP_LIMIT),
  workloadHasMore: z.boolean(),
  priorityDistribution: z.array(WorkDashboardGroupSchema).max(WORK_DASHBOARD_GROUP_LIMIT),
  priorityDistributionHasMore: z.boolean(),
  blockedByCause: z.array(WorkDashboardGroupSchema).max(WORK_DASHBOARD_GROUP_LIMIT),
  blockedByCauseHasMore: z.boolean(),
  priorityConflicts: z.array(WorkPriorityConflictSchema).max(WORK_PRIORITY_CONFLICT_QUEUE_LIMIT),
});
export type ManagerWorkDashboard = z.infer<typeof ManagerWorkDashboardSchema>;
