// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseHealthPort } from '../infrastructure/database/database-health.port';
import { HealthService, resolveApiCommitId } from './health.service';

const fixedNow = new Date('2026-07-23T21:00:00.000Z');

describe('M0.1: API health contract', () => {
  beforeEach(() => {
    for (const key of [
      'RAILWAY_GIT_COMMIT_SHA',
      'VERCEL_GIT_COMMIT_SHA',
      'GIT_COMMIT_SHA',
      'FORGEOPS_API_COMMIT_SHA',
    ]) {
      vi.stubEnv(key, undefined);
    }
  });

  afterEach(() => vi.unstubAllEnvs());

  it('reports liveness without consulting the database', () => {
    const databaseHealth: DatabaseHealthPort = {
      ping: vi.fn(),
    };
    const service = new HealthService(databaseHealth);

    expect(service.liveness(fixedNow)).toEqual({
      service: 'forgeops-api',
      status: 'ok',
      timestamp: fixedNow.toISOString(),
    });
    expect(databaseHealth.ping).not.toHaveBeenCalled();
  });

  it('reports readiness when PostgreSQL responds', async () => {
    const databaseHealth: DatabaseHealthPort = {
      ping: vi.fn().mockResolvedValue(undefined),
    };
    const service = new HealthService(databaseHealth);

    await expect(service.readiness(fixedNow)).resolves.toEqual({
      service: 'forgeops-api',
      status: 'ok',
      timestamp: fixedNow.toISOString(),
      checks: {
        database: 'ok',
      },
    });
  });

  it('fails readiness closed without leaking the database error', async () => {
    const databaseHealth: DatabaseHealthPort = {
      ping: vi.fn().mockRejectedValue(new Error('sensitive connection detail')),
    };
    const service = new HealthService(databaseHealth);

    await expect(service.readiness(fixedNow)).resolves.toEqual({
      service: 'forgeops-api',
      status: 'unavailable',
      timestamp: fixedNow.toISOString(),
      checks: {
        database: 'unavailable',
      },
    });
  });

  it('resolves the immutable API commit without accepting mutable labels', () => {
    expect(
      resolveApiCommitId({
        RAILWAY_GIT_COMMIT_SHA: '7080A3E34ADD5D3FEFA4C442000952E81C142C95',
        FORGEOPS_API_COMMIT_SHA: 'efa4c442',
      }),
    ).toBe('7080a3e34add5d3fefa4c442000952e81c142c95');
    expect(resolveApiCommitId({ FORGEOPS_API_COMMIT_SHA: 'main' })).toBeNull();
  });

  it('returns deployment identity separately from public probes', () => {
    const service = new HealthService({ ping: vi.fn() });

    expect(service.deploymentRevision()).toEqual({
      service: 'forgeops-api',
      deployment: { commitId: null },
    });
  });

  it.each([
    'RAILWAY_GIT_COMMIT_SHA',
    'VERCEL_GIT_COMMIT_SHA',
    'GIT_COMMIT_SHA',
    'FORGEOPS_API_COMMIT_SHA',
  ])('returns the immutable deployment identity from %s', (key) => {
    const commitId = '7080a3e34add5d3fefa4c442000952e81c142c95';
    vi.stubEnv(key, commitId);
    const service = new HealthService({ ping: vi.fn() });

    expect(service.deploymentRevision()).toEqual({
      service: 'forgeops-api',
      deployment: { commitId },
    });
    expect(service.liveness(fixedNow)).not.toHaveProperty('deployment');
  });
});
