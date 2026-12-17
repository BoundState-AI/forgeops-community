// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ApiErrorSchema } from '@forgeops/shared';
import type { NextFunction, Request, Response } from 'express';

import { currentCorrelationId } from '../correlation/correlation-context';

/** Methods that cannot change state, and so need no origin check. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function allowedWebOrigin(): string {
  return process.env['WEB_ORIGIN'] ?? 'http://localhost:3000';
}

/**
 * Rejects a state-changing request that a browser has told us came from
 * somewhere else.
 *
 * CORS already refuses cross-origin requests that require a preflight — which
 * is every request carrying `content-type: application/json`, and therefore
 * every request the web client makes. What CORS cannot refuse is a **simple**
 * request: a cross-site HTML form posting `application/x-www-form-urlencoded`
 * is dispatched without a preflight, reaches the handler, and its response is
 * applied to the victim's browser even though the attacker may not read it. For
 * a cookie-authenticated login that is enough — the `Set-Cookie` lands, and the
 * victim is now signed in as the attacker.
 *
 * Removing the urlencoded parser (see `main.ts`) is the primary fix: with no
 * parser, a form body cannot become a request this API understands. This is the
 * second layer, and it is the one that keeps holding if some later endpoint
 * becomes simple-request compatible.
 *
 * A missing `Origin` is allowed. Browsers attach it to every unsafe-method
 * request, so absence means the caller is not a browser — a script, a test, or
 * another service — and those cases are governed by holding a session token,
 * not by where they claim to come from. Rejecting them would break server-side
 * callers while doing nothing about the browser attack, since a browser cannot
 * suppress the header. This is stated rather than assumed because "fail closed"
 * would otherwise argue for the opposite, and here it would trade a real
 * capability for no security.
 */
export function sameOriginMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (SAFE_METHODS.has(request.method)) {
    next();
    return;
  }

  const origin = request.headers.origin;

  if (typeof origin === 'string' && origin !== allowedWebOrigin()) {
    // The standard error shape, not an ad-hoc one. A rejection the client cannot
    // parse is a rejection whose reason is discarded — `forgeops-api.ts` falls
    // back to a generic message and the specific code never reaches anybody.
    // Parsed here so drift from `ApiErrorSchema` fails loudly rather than
    // producing a 403 that only looks right.
    const body = ApiErrorSchema.parse({
      statusCode: 403,
      code: 'FORBIDDEN_ORIGIN',
      message: 'This request did not come from an allowed origin.',
      correlationId: currentCorrelationId() ?? null,
    });

    response.status(403).json(body);
    return;
  }

  next();
}
