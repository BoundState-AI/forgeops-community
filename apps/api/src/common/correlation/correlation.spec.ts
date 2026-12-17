// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

import {
  correlationStorage,
  currentCorrelationId,
  currentSpanId,
  resolveCorrelationId,
} from './correlation-context';
import { correlationMiddleware } from './correlation.middleware';

const wellFormed = '0190f000-0000-7000-8000-000000000099';

describe('M0.3: correlation identifiers travel with the request', () => {
  it('propagates a well-formed inbound identifier and regenerates malformed ones', () => {
    expect(resolveCorrelationId(wellFormed)).toBe(wellFormed);
    expect(resolveCorrelationId('bad value')).not.toBe('bad value');
    expect(resolveCorrelationId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveCorrelationId('short')).not.toBe('short');
  });

  it('returns null outside a correlation scope and the identifier inside one', () => {
    expect(currentCorrelationId()).toBeNull();

    correlationStorage.run({ correlationId: wellFormed }, () => {
      expect(currentCorrelationId()).toBe(wellFormed);
    });
  });

  it('sets the response header and opens the async scope for downstream handlers', () => {
    const setHeader = vi.fn();
    let observed: string | null = null;
    let observedSpanId: string | null = 'not-observed';
    const next: NextFunction = () => {
      observed = currentCorrelationId();
      observedSpanId = currentSpanId();
    };

    correlationMiddleware(
      { headers: { 'x-correlation-id': wellFormed } } as unknown as Request,
      { setHeader } as unknown as Response,
      next,
    );

    expect(setHeader).toHaveBeenCalledWith('x-correlation-id', wellFormed);
    expect(setHeader).toHaveBeenCalledWith('x-trace-id', wellFormed);
    expect(observed).toBe(wellFormed);
    expect(observedSpanId).toBeNull();
  });
});
