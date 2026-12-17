// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function repositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M3.1: provider abstraction and execution records are mechanically enforced', () => {
  it('keeps raw providers out of domain services', async () => {
    const services = await Promise.all(
      [
        'apps/api/src/tailoring/tailoring-assistant.service.ts',
        'apps/api/src/tailoring/extraction.service.ts',
        'apps/api/src/adjudication/adjudication.service.ts',
      ].map(repositoryFile),
    );
    const combined = services.join('\n');

    expect(combined).toContain('AiProviderGateway');
    expect(combined).not.toMatch(/TAILORING_ASSISTANT_PROVIDER|ORACLE_EXTRACTION_PROVIDER/);
    expect(combined).not.toMatch(/this\.(?:provider|recorder)\./);
    expect(combined).not.toMatch(/process\.env\[['"]FORGEOPS_.*PROVIDER/);
  });

  it('requires adjudication domain admission before an execution can be recorded as successful', async () => {
    const gateway = await repositoryFile('apps/api/src/ai/ai-provider.gateway.ts');
    const service = await repositoryFile('apps/api/src/adjudication/adjudication.service.ts');

    expect(gateway).toContain('isOutputAdmissible');
    expect(gateway).toContain('DOMAIN_REJECTED_OUTPUT');
    expect(service).toContain('proposalOutputIsAdmissible');
    expect(service).toContain('!containsSensitiveOperationalValue(output)');
  });

  it('allows the seeded synthetic tenant to exercise fake and production-default assistant routes', async () => {
    const seed = await repositoryFile('apps/api/prisma/seed.ts');

    expect(seed).toContain("allowedProviders: [{ kind: 'fake' }, { kind: 'openai' }]");
  });

  it('routes every current consequential provider operation through one gateway', async () => {
    const gateway = await repositoryFile('apps/api/src/ai/ai-provider.gateway.ts');

    for (const task of [
      'TAILORING_PROPOSAL',
      'ADJUDICATION_FOCUSED_QUESTION',
      'ADJUDICATION_PROPOSAL',
      'ORACLE_EXTRACTION_SUBMIT',
      'ORACLE_EXTRACTION_STATUS',
      'ORACLE_EXTRACTION_RESULT',
      'ORACLE_EXTRACTION_CANCEL',
    ]) {
      expect(gateway).toContain(`'${task}'`);
    }
    for (const call of [
      'assistantProvider.propose',
      'assistantProvider.askFocusedQuestion',
      'extractionProvider.submit',
      'extractionProvider.getStatus',
      'extractionProvider.fetchResult',
      'extractionProvider.cancel',
    ]) {
      expect(gateway).toContain(call);
    }
    expect(gateway).toContain('await this.store.append');
    expect(gateway).toContain('getAllowedProviderKinds');
  });

  it('fails builds on provider or AI ledger ownership bypasses', async () => {
    const dependencyCruiser = await repositoryFile('.dependency-cruiser.cjs');
    const semgrep = await repositoryFile('quality/semgrep.yml');

    expect(dependencyCruiser).toContain('ai-providers-only-through-gateway');
    expect(dependencyCruiser).toContain('ai-execution-store-owned-by-ai-module');
    expect(semgrep).toContain('forgeops-no-ai-execution-record-create-outside-ai-module');
    expect(semgrep).toContain('forgeops-no-raw-ai-provider-import-outside-ai-module');
  });

  it('enforces tenant-linked append-only storage in PostgreSQL', async () => {
    const migration = await repositoryFile(
      'apps/api/prisma/migrations/20260816100000_m3_1_ai_execution_records/migration.sql',
    );

    expect(migration).toContain('CREATE TABLE "ai_execution_records"');
    expect(migration).toContain('ai_execution_records_actor_person_fkey');
    expect(migration).toContain('ai_execution_records_actor_session_fkey');
    expect(migration).toContain('ai_execution_records_assistant_run_fkey');
    expect(migration).toContain('ai_execution_records_extraction_run_fkey');
    expect(migration).toContain('ai_execution_records_exactly_one_run_check');
    expect(migration).toContain('ai_execution_records_task_run_kind_check');
    expect(migration).toContain('ai_execution_records_org_assistant_run_key');
    expect(migration).toContain('ai_execution_records_input_reference_check');
    expect(migration).toContain('ai_execution_records_match_domain_run');
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON "ai_execution_records"');
    expect(migration).toContain('BEFORE TRUNCATE ON "ai_execution_records"');
  });

  it('keeps the canonical provenance header first on every new M3.1 authored file', async () => {
    const authoredFiles = [
      'apps/api/src/ai/ai-execution.store.ts',
      'apps/api/src/ai/ai-provider.contract.ts',
      'apps/api/src/ai/ai-provider.gateway.spec.ts',
      'apps/api/src/ai/ai-provider.gateway.ts',
      'apps/api/src/ai/ai.module.ts',
      'apps/api/src/ai/prisma-ai-execution.store.spec.ts',
      'apps/api/src/ai/prisma-ai-execution.store.ts',
      'packages/shared/src/ai-execution.spec.ts',
      'packages/shared/src/ai-execution.ts',
      'test/acceptance/m3-1-ai-provider-boundary.spec.ts',
    ];

    for (const path of authoredFiles) {
      const firstLines = (await repositoryFile(path)).split(/\r?\n/).slice(0, 12).join('\n');
      expect(firstLines, path).toContain('Copyright 2026 BoundState Inc.');
      expect(firstLines, path).toContain('SPDX-License-Identifier: Apache-2.0');
    }
  });
});
