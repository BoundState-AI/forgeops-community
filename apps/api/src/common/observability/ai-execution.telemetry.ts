// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiCost,
  AiExecutionOutcome,
  AiProviderKind,
  AiTask,
  AiTokenUsage,
} from '@forgeops/shared';

import { getTelemetryRuntime } from './telemetry.runtime';

export interface SafeAiExecutionTelemetry {
  task: AiTask;
  providerKind: AiProviderKind;
  model: string | null;
  engine: string;
  promptTemplateVersion: string;
  outcome: AiExecutionOutcome;
  failureCode: string | null;
  latencyMs: number;
  cost: AiCost | null;
  tokenUsage: AiTokenUsage | null;
}

export function emitAiExecutionTelemetry(execution: SafeAiExecutionTelemetry): void {
  const telemetry = getTelemetryRuntime();

  telemetry.record('forgeops.ai.latency_ms', execution.latencyMs, 'histogram', {
    task: execution.task,
    providerKind: execution.providerKind,
    outcome: execution.outcome,
  });

  if (execution.cost !== null) {
    const amount = Number(execution.cost.amount);
    if (Number.isFinite(amount)) {
      telemetry.increment('forgeops.ai.cost', amount, {
        currency: execution.cost.currency,
        task: execution.task,
        providerKind: execution.providerKind,
      });
    }
  }

  if (execution.tokenUsage !== null) {
    telemetry.record(
      'forgeops.ai.token_count',
      execution.tokenUsage.totalTokens ??
        (execution.tokenUsage.promptTokens ?? 0) + (execution.tokenUsage.completionTokens ?? 0),
      'histogram',
      {
        task: execution.task,
        promptTokenCount: execution.tokenUsage.promptTokens ?? 0,
        completionTokenCount: execution.tokenUsage.completionTokens ?? 0,
        totalTokenCount:
          execution.tokenUsage.totalTokens ??
          (execution.tokenUsage.promptTokens ?? 0) + (execution.tokenUsage.completionTokens ?? 0),
      },
    );
  }

  if (execution.outcome !== 'SUCCEEDED') {
    telemetry.increment('forgeops.ai.response_errors', 1, {
      task: execution.task,
      outcome: execution.outcome,
      failureCode: execution.failureCode ?? 'UNKNOWN',
    });
  }

  const logAttributes: Record<string, string | number> = {
    task: execution.task,
    providerKind: execution.providerKind,
    engine: execution.engine,
    promptTemplateVersion: execution.promptTemplateVersion,
    outcome: execution.outcome,
    latencyMs: execution.latencyMs,
  };
  if (execution.model !== null) {
    logAttributes['model'] = execution.model;
  }
  if (execution.failureCode !== null) {
    logAttributes['failureCode'] = execution.failureCode;
  }
  telemetry.log('ai_execution', logAttributes);
}
