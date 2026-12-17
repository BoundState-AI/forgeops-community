// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { WorkItem } from '@forgeops/shared';

/**
 * CLOSED actions remain useful historical/proven closure actions. CANCELLED
 * actions cannot establish closure and are rejected by the API/database, so
 * never present them as selectable candidates in the first place.
 */
export function eligibleClosureActionWorkItems<T extends Pick<WorkItem, 'state'>>(
  workItems: readonly T[],
): T[] {
  return workItems.filter((item) => item.state !== 'CANCELLED');
}
