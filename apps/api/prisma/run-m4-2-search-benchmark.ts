// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { config as loadEnv } from 'dotenv';

loadEnv({ path: ['../../.env', '.env'] });

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import {
  PILOT_ACTIVE_WORK_ITEMS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type SearchPerformanceReport,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/audit/audit.service';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { InMemorySearchStore } from '../src/search/in-memory-search.store';
import {
  renderSearchPerformanceReport,
  runSearchBenchmark,
} from '../src/search/search-benchmark.harness';
import { countActiveWorkItems, measureLiveSearchPath } from '../src/search/search-benchmark.live';
import { buildSyntheticSearchCorpus } from '../src/search/synthetic-search-corpus';
import { PrismaWorkStore } from '../src/work/prisma-work.store';

const DEFAULT_DATABASE_URL =
  'postgresql://forgeops:forgeops_local_only@localhost:5432/forgeops?schema=public';
const DISPOSABLE_DATABASE = 'forgeops_m42_bench';
const GOVERNED_CREATE_CONCURRENCY = 10;
const cwd = process.cwd().replaceAll('\\', '/');
const repositoryRoot = cwd.endsWith('/apps/api') ? resolve(process.cwd(), '../..') : process.cwd();
const reportPath = resolve(repositoryRoot, 'docs/reviews/M4_2_SEARCH_MEASUREMENT.md');

async function main(): Promise<void> {
  const inProcess = await runInProcessBenchmark();
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, renderSearchPerformanceReport(inProcess), 'utf8');

  const live = await runLiveBenchmark();
  const report = live ?? inProcess;
  await writeFile(reportPath, renderSearchPerformanceReport(report), 'utf8');
  process.stdout.write(
    `${report.backendDecision} (${report.measurements[0]?.evidence ?? 'PENDING'})\n`,
  );
}

async function runInProcessBenchmark(): Promise<SearchPerformanceReport> {
  const corpus = buildSyntheticSearchCorpus({ workItemCount: PILOT_ACTIVE_WORK_ITEMS });
  return runSearchBenchmark({
    store: new InMemorySearchStore(corpus),
    organizationId: corpus.organizationId,
    corpusWorkItems: corpus.documents.length,
    warmupIterations: 1,
    timedIterations: 8,
  });
}

async function runLiveBenchmark(): Promise<SearchPerformanceReport | null> {
  const sourceUrl = process.env['DATABASE_URL'] ?? DEFAULT_DATABASE_URL;
  const fullLoad = process.env['FORGEOPS_M42_FULL_LOAD']?.trim().toLowerCase() === 'true';

  if (fullLoad) {
    const disposableUrl = await createDisposableClone(sourceUrl);
    if (disposableUrl) {
      try {
        return await measureAgainstUrl(disposableUrl, true);
      } finally {
        await dropDisposableClone(sourceUrl);
      }
    }
  }

  try {
    return await measureAgainstUrl(sourceUrl, false);
  } catch {
    return null;
  }
}

async function measureAgainstUrl(
  databaseUrl: string,
  loadPilotCorpus: boolean,
): Promise<SearchPerformanceReport> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  try {
    if (loadPilotCorpus) {
      await loadPilotWorkItems(prisma as unknown as PrismaService);
    }
    return await measureLiveSearchPath({
      prisma: prisma as unknown as PrismaService,
      warmupIterations: 2,
      timedIterations: 12,
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function loadPilotWorkItems(prisma: PrismaService): Promise<number> {
  const databaseRows = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  if (databaseRows[0]?.database_name !== DISPOSABLE_DATABASE) {
    throw new Error('Pilot corpus loading is restricted to the disposable benchmark database.');
  }

  const activeWorkItems = await countActiveWorkItems(prisma);
  if (activeWorkItems >= PILOT_ACTIVE_WORK_ITEMS) {
    return activeWorkItems;
  }

  const corpus = buildSyntheticSearchCorpus({
    workItemCount: PILOT_ACTIVE_WORK_ITEMS - activeWorkItems,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
  });
  const store = new PrismaWorkStore(prisma, new AuditService(() => new Date(), uuidv7));

  for (let offset = 0; offset < corpus.documents.length; offset += GOVERNED_CREATE_CONCURRENCY) {
    const batch = corpus.documents.slice(offset, offset + GOVERNED_CREATE_CONCURRENCY);
    await Promise.all(
      batch.map((document) =>
        store.create({
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          requesterPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: null,
          title: document.title,
          normalizedTitle: document.title
            .toLocaleLowerCase()
            .replace(/[^a-z0-9]+/gu, ' ')
            .trim(),
          externalReference: null,
          description: document.searchText,
          type: document.type,
          projectId: SYNTHETIC_PROJECT_ID,
          requesterUrgency: document.priority,
          initialState: document.state,
          requestedDate: new Date('2026-08-16T00:00:00.000Z'),
          targetDate: null,
          nextAction: null,
          acceptanceCriteria: null,
          securityClassification: 'UNCONTROLLED',
        }),
      ),
    );
  }

  return countActiveWorkItems(prisma);
}

async function createDisposableClone(sourceUrl: string): Promise<string | null> {
  const parsed = new URL(sourceUrl);
  const sourceDatabase = parsed.pathname.replace(/^\//u, '').split('?')[0] ?? 'forgeops';
  const admin = new Client({ connectionString: withDatabase(sourceUrl, 'postgres') });

  try {
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(DISPOSABLE_DATABASE)}`);
    await admin.query(
      `CREATE DATABASE ${quoteIdent(DISPOSABLE_DATABASE)} TEMPLATE ${quoteIdent(sourceDatabase)}`,
    );
    return withDatabase(sourceUrl, DISPOSABLE_DATABASE);
  } catch {
    return null;
  } finally {
    await admin.end().catch(() => undefined);
  }
}

async function dropDisposableClone(sourceUrl: string): Promise<void> {
  const admin = new Client({ connectionString: withDatabase(sourceUrl, 'postgres') });
  try {
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DISPOSABLE_DATABASE],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(DISPOSABLE_DATABASE)}`);
  } catch {
    return;
  } finally {
    await admin.end().catch(() => undefined);
  }
}

function withDatabase(connectionString: string, database: string): string {
  const parsed = new URL(connectionString);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'benchmark failed'}\n`);
  process.exitCode = 1;
});
