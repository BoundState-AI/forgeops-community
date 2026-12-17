// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseHealthPort } from '../infrastructure/database/database-health.port';
import { PUBLIC_ROUTE_METADATA } from '../common/http/public-route.decorator';
import { REQUIRED_ACTION_METADATA } from '../policy/require-action.decorator';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

function createController(databaseHealth: DatabaseHealthPort): HealthController {
  return new HealthController(new HealthService(databaseHealth));
}

function createResponse(): Response {
  return {
    status: vi.fn(),
  } as unknown as Response;
}

describe('M0.1: health controller transport behavior', () => {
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

  it('returns the liveness response', () => {
    const controller = createController({
      ping: vi.fn(),
    });

    expect(controller.liveness()).toMatchObject({
      service: 'forgeops-api',
      status: 'ok',
    });
  });

  it('keeps deployment identity on the authenticated route', () => {
    const controller = createController({ ping: vi.fn() });

    expect(controller.deploymentRevision()).toEqual({
      service: 'forgeops-api',
      deployment: { commitId: null },
    });
    expect(Reflect.getMetadata(PUBLIC_ROUTE_METADATA, controller.liveness)).toBe(true);
    expect(
      Reflect.getMetadata(PUBLIC_ROUTE_METADATA, controller.deploymentRevision),
    ).toBeUndefined();
    expect(Reflect.getMetadata(REQUIRED_ACTION_METADATA, controller.deploymentRevision)).toBe(
      'identity.principal.read',
    );
  });

  it('leaves the success status unchanged when the database is ready', async () => {
    const controller = createController({
      ping: vi.fn().mockResolvedValue(undefined),
    });
    const response = createResponse();

    await expect(controller.readiness(response)).resolves.toMatchObject({
      status: 'ok',
      checks: {
        database: 'ok',
      },
    });
    expect(response.status).not.toHaveBeenCalled();
  });

  it('sets HTTP 503 when readiness fails closed', async () => {
    const controller = createController({
      ping: vi.fn().mockRejectedValue(new Error('database unavailable')),
    });
    const response = createResponse();

    await expect(controller.readiness(response)).resolves.toMatchObject({
      status: 'unavailable',
      checks: {
        database: 'unavailable',
      },
    });
    expect(response.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
