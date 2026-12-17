// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiExecutionRecord,
  AiExecutionRecordInput,
  AiProviderKind,
  AiTask,
} from '@forgeops/shared';

/**
 * Sole boundary for appending AIExecutionRecord rows.
 * Append-only: only create/insert paths are exposed.
 * All other modules use this interface; direct Prisma writes to the model
 * are prohibited by architecture rules and Semgrep.
 */
export const AI_EXECUTION_STORE = Symbol('AI_EXECUTION_STORE');

export interface AiExecutionStore {
  append(input: AiExecutionRecordInput): Promise<AiExecutionRecord>;
  /**
   * Load and strictly validate the tenant's AI provider allowlist for a task.
   * Returns only well-formed, known provider kinds that are explicitly listed
   * for the task (or for all tasks if no task filter). Unknown shapes, missing
   * sections, or non-array lists yield an empty list (fail closed).
   */
  getAllowedProviderKinds(
    organizationId: string,
    task: AiTask,
  ): Promise<ReadonlyArray<AiProviderKind>>;
}
