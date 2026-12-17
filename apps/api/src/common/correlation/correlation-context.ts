// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { AsyncLocalStorage } from 'node:async_hooks';

import { CorrelationIdSchema } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

export interface CorrelationContext {
  correlationId: string;
  traceId?: string;
  spanId?: string;
}

export const correlationStorage = new AsyncLocalStorage<CorrelationContext>();

export function currentCorrelationId(): string | null {
  return correlationStorage.getStore()?.correlationId ?? null;
}

export function currentTraceId(): string | null {
  const store = correlationStorage.getStore();
  return store?.traceId ?? store?.correlationId ?? null;
}

export function currentSpanId(): string | null {
  return correlationStorage.getStore()?.spanId ?? null;
}

/**
 * Accepts a well-formed inbound correlation identifier so distributed
 * callers can propagate their own; everything else gets a fresh UUIDv7.
 */
export function resolveCorrelationId(inbound: unknown): string {
  const parsed = CorrelationIdSchema.safeParse(inbound);

  return parsed.success ? parsed.data : uuidv7();
}
