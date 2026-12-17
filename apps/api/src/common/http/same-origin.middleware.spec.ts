// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ApiErrorSchema } from '@forgeops/shared';
import type { NextFunction, Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { allowedWebOrigin, sameOriginMiddleware } from './same-origin.middleware';

function call(method: string, origin?: string) {
  const next = vi.fn() as unknown as NextFunction;
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const response = { status } as unknown as Response;
  const request = { method, headers: origin === undefined ? {} : { origin } } as unknown as Request;

  sameOriginMiddleware(request, response, next);

  return { next: next as unknown as ReturnType<typeof vi.fn>, status, json };
}

afterEach(() => {
  delete process.env['WEB_ORIGIN'];
});

describe('audit remediation: a state-changing request may not come from another origin', () => {
  it('refuses an unsafe method sent from a foreign origin', () => {
    // The cross-site form POST that made login CSRF work. CORS cannot refuse it
    // because a form body is a simple request and never preflights.
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      const { next, status, json } = call(method, 'https://attacker.invalid');

      expect(next, method).not.toHaveBeenCalled();
      expect(status, method).toHaveBeenCalledWith(403);
      // The standard shape, so the web client reads the reason rather than
      // falling back to a generic message.
      expect(ApiErrorSchema.safeParse(json.mock.calls[0]?.[0]).success, method).toBe(true);
      expect(json.mock.calls[0]?.[0]).toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_ORIGIN',
      });
    }
  });

  it('allows an unsafe method from the configured web origin', () => {
    process.env['WEB_ORIGIN'] = 'https://forgeops.invalid';
    const { next, status } = call('POST', 'https://forgeops.invalid');

    expect(next).toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it('leaves safe methods alone, even from a foreign origin', () => {
    // A GET cannot change state, and blocking it would break nothing an
    // attacker needs while breaking legitimate cross-origin reads.
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const { next, status } = call(method, 'https://attacker.invalid');

      expect(next, method).toHaveBeenCalled();
      expect(status, method).not.toHaveBeenCalled();
    }
  });

  it('allows a request with no origin, which is not a browser', () => {
    // Deliberate, and the one place this middleware does not fail closed:
    // browsers attach Origin to every unsafe-method request, so absence means
    // the caller is a script, a test or another service. Those are governed by
    // holding a session token. Refusing them would break server-side callers
    // while doing nothing about the browser attack, because a browser cannot
    // suppress the header.
    const { next, status } = call('POST');

    expect(next).toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it('carries a correlation id so the rejection can be traced', () => {
    // The middleware runs after correlation is established, and a rejection with
    // no correlation id cannot be tied back to the request that caused it.
    const { json } = call('POST', 'https://attacker.invalid');
    const body = json.mock.calls[0]?.[0] as { correlationId: string | null };

    expect(body).toHaveProperty('correlationId');
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
  });

  it('defaults the allowed origin to the local web app', () => {
    expect(allowedWebOrigin()).toBe('http://localhost:3000');
    process.env['WEB_ORIGIN'] = 'https://forgeops.invalid';
    expect(allowedWebOrigin()).toBe('https://forgeops.invalid');
  });
});
