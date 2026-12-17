// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M0.1: clone → install → compose → seed → app runs', () => {
  it('pins the required monorepo applications and packages', async () => {
    const workspace = await readRepositoryFile('pnpm-workspace.yaml');

    expect(workspace).toContain('apps/*');
    expect(workspace).toContain('packages/*');
    await expect(readRepositoryFile('apps/api/package.json')).resolves.toContain('@nestjs/core');
    await expect(readRepositoryFile('apps/web/package.json')).resolves.toContain('"next"');
    await expect(readRepositoryFile('packages/shared/package.json')).resolves.toContain('"zod"');
  });

  it('defines PostgreSQL 16 and the development-only S3-compatible service', async () => {
    const compose = await readRepositoryFile('compose.yaml');

    expect(compose).toContain('postgres:16.14-alpine3.24');
    expect(compose).toContain('quay.io/minio/minio:');
    expect(compose).toContain('pg_isready');
  });

  it('defines falsifiable quality gates in CI', async () => {
    const workflow = await readRepositoryFile('.github/workflows/ci.yml');

    expect(workflow).toContain('pnpm lint');
    expect(workflow).toContain('pnpm typecheck');
    expect(workflow).toContain('pnpm test:coverage');
    expect(workflow).toContain('pnpm test:migration');
    expect(workflow).toContain('playwright install');
    expect(workflow).toContain('pnpm test:e2e');
    expect(workflow).toContain('semgrep scan');
  });

  it('keeps the seed unmistakably synthetic', async () => {
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');

    expect(seed).toContain('Synthetic Forgeworks Organization');
    expect(seed).toContain('controlledDataAdmitted: false');
    expect(seed).not.toMatch(/ExampleCorp|NASA|customer/i);
  });
});
