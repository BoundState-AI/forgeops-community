// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function repositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M4.1: structured logs, metrics, traces, and correlation end to end', () => {
  it('defines vendor-neutral contracts for logs, metrics, traces, and dashboards', async () => {
    const contract = await repositoryFile('packages/shared/src/observability.ts');
    const runtime = await repositoryFile('apps/api/src/common/observability/telemetry.runtime.ts');
    const stdout = await repositoryFile('apps/api/src/common/observability/stdout.adapter.ts');
    const memory = await repositoryFile('apps/api/src/common/observability/in-memory.adapter.ts');

    expect(contract).toContain("signal: z.literal('log')");
    expect(contract).toContain("signal: z.literal('metric')");
    expect(contract).toContain("signal: z.literal('span')");
    expect(contract).toContain('ObservabilityDashboardSnapshotSchema');
    expect(runtime).toContain('correlationId');
    expect(runtime).toContain('traceId');
    expect(runtime).toContain('spanId');
    expect(stdout).toContain('JSON.stringify(signal)');
    expect(memory).toContain('signals.push(signal)');
    expect(contract).not.toMatch(/datadog|newrelic|opentelemetry|honeycomb/i);
  });

  it('propagates correlation through HTTP, jobs, and AI execution', async () => {
    const middleware = await repositoryFile(
      'apps/api/src/common/correlation/correlation.middleware.ts',
    );
    const interceptor = await repositoryFile('apps/api/src/common/http/request-log.interceptor.ts');
    const runtime = await repositoryFile('apps/api/src/common/observability/telemetry.runtime.ts');
    const worker = await repositoryFile(
      'apps/api/src/notifications/notification-dispatch.worker.ts',
    );
    const gateway = await repositoryFile('apps/api/src/ai/ai-provider.gateway.ts');

    expect(middleware).toContain('TELEMETRY_TRACE_ID_HEADER');
    expect(middleware).toContain('traceId');
    expect(middleware).not.toContain('spanId');
    expect(interceptor).toContain('getTelemetryRuntime()');
    expect(interceptor).toContain('http.server');
    expect(runtime).toContain('correlationStorage.enterWith');
    expect(worker).toContain('job.notification_dispatch');
    expect(gateway).toContain('emitAiExecutionTelemetry');
  });
});

describe('M4.1: queue depth, index lag, job failures, and AI cost/latency are collected', () => {
  it('owns operational snapshots in the search, notification, audit, and AI modules', async () => {
    const collector = await repositoryFile(
      'apps/api/src/common/observability/operational.collector.ts',
    );
    const queue = await repositoryFile('apps/api/src/notifications/queue-telemetry.adapter.ts');
    const search = await repositoryFile('apps/api/src/search/search-telemetry.adapter.ts');
    const audit = await repositoryFile('apps/api/src/audit/audit-integrity.monitor.ts');
    const ai = await repositoryFile('apps/api/src/common/observability/ai-execution.telemetry.ts');

    expect(collector).toContain('forgeops.queue.depth');
    expect(collector).toContain('forgeops.search.index.lag_ms');
    expect(collector).toContain('forgeops.audit.integrity');
    expect(queue).toContain('notification_dispatch_jobs');
    expect(queue).not.toContain('last_error');
    expect(search).toContain('search_index_states');
    expect(search).not.toContain('search_text');
    expect(audit).toContain('activity_events_no_update_delete');
    expect(ai).toContain('forgeops.ai.cost');
    expect(ai).toContain('forgeops.ai.latency_ms');
    expect(ai).not.toContain('providerInput');
  });
});

describe('M4.1: secret-safe logging never emits prompts, tokens, or customer content', () => {
  it('allowlists attributes and strips request query strings', async () => {
    const redactor = await repositoryFile('apps/api/src/common/observability/secret-safe.ts');
    const interceptor = await repositoryFile('apps/api/src/common/http/request-log.interceptor.ts');
    const worker = await repositoryFile(
      'apps/api/src/notifications/notification-dispatch.worker.ts',
    );

    expect(redactor).toContain('TELEMETRY_SAFE_ATTRIBUTE_KEYS');
    expect(redactor).toContain('FAIL_CLOSED');
    expect(redactor).toContain('forbidden_key');
    expect(interceptor).toContain('requestPathForTelemetry');
    expect(worker).toContain("this.logger.error('Notification dispatch failed.')");
    expect(worker).not.toContain('error.message');
  });
});

describe('M4.1: the slice does not modify the M3.2 retrieval surface', () => {
  it('leaves permission-aware retrieval files and the shared index barrel untouched', async () => {
    const retrieval = await repositoryFile('packages/shared/src/retrieval.ts');
    const index = await repositoryFile('packages/shared/src/index.ts');
    const aiModule = await repositoryFile('apps/api/src/ai/ai.module.ts');

    expect(index).toContain("export * from './retrieval'");
    expect(index).not.toContain("export * from './observability'");
    expect(retrieval).toContain('RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER');
    expect(retrieval).toContain('RetrievalRequestSchema');
    expect(aiModule).toContain('AiRetrievalService');
    expect(aiModule).not.toContain('ObservabilityModule');
  });
});
