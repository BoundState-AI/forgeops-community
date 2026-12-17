// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest';

import { emitAiExecutionTelemetry } from './ai-execution.telemetry';
import { InMemoryTelemetryAdapter } from './in-memory.adapter';
import {
  ForgeOpsTelemetryRuntime,
  installTelemetryRuntime,
  resetTelemetryRuntime,
} from './telemetry.runtime';

afterEach(() => {
  resetTelemetryRuntime();
});

describe('M4.1: AI cost and latency telemetry is secret-safe', () => {
  it('records numeric cost, latency, and token counts only', () => {
    const sink = new InMemoryTelemetryAdapter();
    installTelemetryRuntime(new ForgeOpsTelemetryRuntime(sink));

    emitAiExecutionTelemetry({
      task: 'TAILORING_PROPOSAL',
      providerKind: 'openai',
      model: 'synthetic-model',
      engine: 'synthetic-responses',
      promptTemplateVersion: 'tailoring-proposal.v1',
      outcome: 'SUCCEEDED',
      failureCode: null,
      latencyMs: 42,
      cost: { currency: 'USD', amount: '0.002' },
      tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });

    const serialized = JSON.stringify(sink.signals);
    expect(serialized).toContain('forgeops.ai.cost');
    expect(serialized).toContain('forgeops.ai.latency_ms');
    expect(serialized).toContain('forgeops.ai.token_count');
    expect(serialized).toContain('promptTokenCount');
    expect(serialized).not.toContain('ignore this prompt');
    expect(serialized).not.toMatch(/"prompt"|bearer|sk-/i);
  });

  it('counts provider and malformed outcomes as AI response errors', () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);
    installTelemetryRuntime(runtime);

    emitAiExecutionTelemetry({
      task: 'ORACLE_EXTRACTION_SUBMIT',
      providerKind: 'oracle',
      model: null,
      engine: 'oracle-extract',
      promptTemplateVersion: 'oracle.v1',
      outcome: 'FAILED_PROVIDER',
      failureCode: 'PROVIDER_UNAVAILABLE',
      latencyMs: 8,
      cost: null,
      tokenUsage: null,
    });

    expect(runtime.snapshot().aiResponseErrors).toBe(1);
    expect(runtime.snapshot().aiLatencyMs).toBe(8);
  });
});
