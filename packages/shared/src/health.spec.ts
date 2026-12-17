// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { DeploymentRevisionResponseSchema, HealthResponseSchema } from './health';

describe('shared health contract', () => {
  it('accepts the public liveness contract', () => {
    const result = HealthResponseSchema.parse({
      service: 'forgeops-api',
      status: 'ok',
      timestamp: '2026-07-23T21:00:00.000Z',
    });

    expect(result.status).toBe('ok');
  });

  it('rejects an unknown service name', () => {
    const result = HealthResponseSchema.safeParse({
      service: 'other-api',
      status: 'ok',
      timestamp: '2026-07-23T21:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown status and database check values', () => {
    expect(
      HealthResponseSchema.safeParse({
        service: 'forgeops-api',
        status: '',
        timestamp: '2026-07-23T21:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      HealthResponseSchema.safeParse({
        service: 'forgeops-api',
        status: 'ok',
        timestamp: '2026-07-23T21:00:00.000Z',
        checks: {
          database: 'broken',
        },
      }).success,
    ).toBe(false);
  });

  it('accepts an ISO timestamp with an explicit UTC offset', () => {
    const result = HealthResponseSchema.safeParse({
      service: 'forgeops-api',
      status: 'ok',
      timestamp: '2026-07-23T21:00:00+05:30',
    });

    expect(result.success).toBe(true);
  });

  it('keeps deployment identity on its authenticated contract', () => {
    expect(
      DeploymentRevisionResponseSchema.parse({
        service: 'forgeops-api',
        deployment: { commitId: 'efa4c442000952e81c142c95c650abfddadd5d3f' },
      }).deployment.commitId,
    ).toBe('efa4c442000952e81c142c95c650abfddadd5d3f');

    const result = DeploymentRevisionResponseSchema.safeParse({
      service: 'forgeops-api',
      deployment: { commitId: 'production-latest' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects deployment identity on the public health contract', () => {
    expect(
      HealthResponseSchema.safeParse({
        service: 'forgeops-api',
        status: 'ok',
        timestamp: '2026-07-23T21:00:00.000Z',
        deployment: { commitId: 'efa4c442' },
      }).success,
    ).toBe(false);
  });
});
