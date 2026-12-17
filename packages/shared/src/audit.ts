// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

export const CorrelationIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,64}$/);
export type CorrelationId = z.infer<typeof CorrelationIdSchema>;

export const ActivityEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  occurredAt: z.iso.datetime(),
  actorPersonId: z.uuid().nullable(),
  actorSessionId: z.uuid().nullable(),
  action: z.string().trim().min(1).max(120),
  objectType: z.string().trim().min(1).max(120),
  objectId: z.uuid(),
  assistantRunId: z.uuid().nullable().default(null),
  correlationId: CorrelationIdSchema,
  summary: z.string().trim().min(1).max(500),
  details: z.record(z.string(), z.json()),
});
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;
