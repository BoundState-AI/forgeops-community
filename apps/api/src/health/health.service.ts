// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { HealthResponseSchema, type HealthResponse } from '@forgeops/shared';

import {
  DATABASE_HEALTH,
  type DatabaseHealthPort,
} from '../infrastructure/database/database-health.port';

const API_COMMIT_ENVIRONMENT_KEYS = [
  'RAILWAY_GIT_COMMIT_SHA',
  'VERCEL_GIT_COMMIT_SHA',
  'GIT_COMMIT_SHA',
  'FORGEOPS_API_COMMIT_SHA',
] as const;

export function resolveApiCommitId(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  for (const key of API_COMMIT_ENVIRONMENT_KEYS) {
    const candidate = environment[key]?.trim().toLowerCase();
    if (candidate !== undefined && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(DATABASE_HEALTH)
    private readonly databaseHealth: DatabaseHealthPort,
  ) {}

  liveness(now = new Date()): HealthResponse {
    return HealthResponseSchema.parse({
      service: 'forgeops-api',
      status: 'ok',
      timestamp: now.toISOString(),
    });
  }

  deploymentRevision() {
    return {
      service: 'forgeops-api' as const,
      deployment: { commitId: resolveApiCommitId() },
    };
  }

  async readiness(now = new Date()): Promise<HealthResponse> {
    try {
      await this.databaseHealth.ping();

      return HealthResponseSchema.parse({
        service: 'forgeops-api',
        status: 'ok',
        timestamp: now.toISOString(),
        checks: {
          database: 'ok',
        },
      });
    } catch {
      return HealthResponseSchema.parse({
        service: 'forgeops-api',
        status: 'unavailable',
        timestamp: now.toISOString(),
        checks: {
          database: 'unavailable',
        },
      });
    }
  }
}
