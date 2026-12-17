// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { WorkItemStateSchema, type WorkItemState } from './work-lifecycle';

/** M1.4's bounded dependency vocabulary. */
export const WorkDependencyTypeSchema = z.enum([
  'FINISH_TO_START',
  'APPROVAL',
  'EVIDENCE',
  'EXTERNAL',
]);
export type WorkDependencyType = z.infer<typeof WorkDependencyTypeSchema>;

/** Satisfaction is derived from the predecessor's current lifecycle state. */
export const WorkDependencyStatusSchema = z.enum(['OPEN', 'SATISFIED']);
export type WorkDependencyStatus = z.infer<typeof WorkDependencyStatusSchema>;

export const WORK_DEPENDENCY_LIST_LIMIT = 200;

/**
 * A dependency is stored as predecessor → successor. Endpoint display facts
 * are returned with the edge so a bounded work-item detail does not need a
 * second request or trust an unscoped client-side join.
 */
export const WorkDependencySchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  predecessorWorkItemId: z.uuid(),
  predecessorDisplayId: z.string().trim().min(1).max(24),
  predecessorTitle: z.string().trim().min(1).max(200),
  predecessorState: WorkItemStateSchema,
  successorWorkItemId: z.uuid(),
  successorDisplayId: z.string().trim().min(1).max(24),
  successorTitle: z.string().trim().min(1).max(200),
  successorState: WorkItemStateSchema,
  type: WorkDependencyTypeSchema,
  status: WorkDependencyStatusSchema,
  rationale: z.string().trim().min(1).max(2000).nullable(),
  externalReference: z.string().trim().min(1).max(200).nullable(),
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type WorkDependency = z.infer<typeof WorkDependencySchema>;

export const WorkDependencyCreateRequestSchema = z.object({
  predecessorWorkItemId: z.uuid(),
  type: WorkDependencyTypeSchema,
  rationale: z.string().trim().min(1).max(2000).optional(),
  externalReference: z.string().trim().min(1).max(200).optional(),
});
export type WorkDependencyCreateRequest = z.infer<typeof WorkDependencyCreateRequestSchema>;

export const WorkDependencyListSchema = z.object({
  incoming: z.array(WorkDependencySchema).max(WORK_DEPENDENCY_LIST_LIMIT),
  outgoing: z.array(WorkDependencySchema).max(WORK_DEPENDENCY_LIST_LIMIT),
});
export type WorkDependencyList = z.infer<typeof WorkDependencyListSchema>;

export const WorkDependencyIdParamSchema = z.uuid();

/** The first lifecycle state that satisfies each dependency type. */
const DEPENDENCY_SATISFACTION_RANK: Readonly<Record<WorkDependencyType, number>> = Object.freeze({
  FINISH_TO_START: 7, // COMPLETE
  APPROVAL: 3, // APPROVED
  EVIDENCE: 9, // VERIFIED
  EXTERNAL: 10, // CLOSED
});

const WORK_STATE_RANK: Readonly<Partial<Record<WorkItemState, number>>> = Object.freeze({
  DRAFT: 0,
  SUBMITTED: 1,
  TRIAGED: 2,
  APPROVED: 3,
  PLANNED: 4,
  READY: 5,
  IN_PROGRESS: 6,
  COMPLETE: 7,
  IN_REVIEW: 8,
  VERIFIED: 9,
  CLOSED: 10,
});

/**
 * Pure satisfaction rule shared by API mapping, transition guards, and tests.
 * CANCELLED deliberately has no rank: cancelling a predecessor cannot make
 * dependent work safe to start.
 */
export function isWorkDependencySatisfied(
  type: WorkDependencyType,
  predecessorState: WorkItemState,
): boolean {
  const rank = WORK_STATE_RANK[predecessorState];
  return rank !== undefined && rank >= DEPENDENCY_SATISFACTION_RANK[type];
}

export function workDependencyStatus(
  type: WorkDependencyType,
  predecessorState: WorkItemState,
): WorkDependencyStatus {
  return isWorkDependencySatisfied(type, predecessorState) ? 'SATISFIED' : 'OPEN';
}

export interface WorkDependencyGraphEdge {
  predecessorWorkItemId: string;
  successorWorkItemId: string;
}

/**
 * Returns true when adding predecessor → successor would make a cycle. The
 * candidate closes a cycle exactly when the successor can already reach the
 * predecessor. Kept pure so the API transaction and property tests exercise
 * the same algorithm.
 */
export function workDependencyWouldCreateCycle(
  edges: readonly WorkDependencyGraphEdge[],
  predecessorWorkItemId: string,
  successorWorkItemId: string,
): boolean {
  if (predecessorWorkItemId === successorWorkItemId) {
    return true;
  }

  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const successors = outgoing.get(edge.predecessorWorkItemId) ?? [];
    successors.push(edge.successorWorkItemId);
    outgoing.set(edge.predecessorWorkItemId, successors);
  }

  const visited = new Set<string>();
  const pending = [successorWorkItemId];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || visited.has(current)) {
      continue;
    }

    if (current === predecessorWorkItemId) {
      return true;
    }

    visited.add(current);
    pending.push(...(outgoing.get(current) ?? []));
  }

  return false;
}
