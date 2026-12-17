// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const HealthStatusSchema = z.enum(['ok', 'unavailable']);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const CommitIdentifierSchema = z
  .string()
  .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u, 'Expected a full hexadecimal Git commit identifier.');

export const DeploymentRevisionResponseSchema = z
  .object({
    service: z.literal('forgeops-api'),
    deployment: z.object({
      commitId: CommitIdentifierSchema.nullable(),
    }),
  })
  .strict();
export type DeploymentRevisionResponse = z.infer<typeof DeploymentRevisionResponseSchema>;

export const HealthResponseSchema = z
  .object({
    service: z.literal('forgeops-api'),
    status: HealthStatusSchema,
    timestamp: z.iso.datetime({ offset: true }),
    checks: z
      .object({
        database: HealthStatusSchema.optional(),
      })
      .optional(),
  })
  .strict();

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
