// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS } from '@forgeops/shared/observability';

import {
  redactTelemetryAttributes,
  requestPathForTelemetry,
  requestPathWithoutQuery,
} from './secret-safe';

describe('M4.1: secret-safe logging never emits prompts, tokens, or customer content', () => {
  it('keeps allowlisted identifiers and numeric operational values', () => {
    const redacted = redactTelemetryAttributes({
      event: 'http_request',
      path: '/api/v1/health/live',
      statusCode: 200,
      durationMs: 9,
    });

    expect(redacted).toEqual({
      ok: true,
      attributes: {
        event: 'http_request',
        path: '/api/v1/health/live',
        statusCode: 200,
        durationMs: 9,
      },
    });
  });

  it('fail-closed drops forbidden keys instead of emitting a redacted payload', () => {
    for (const key of [
      'prompt',
      'token',
      'payload',
      'body',
      'content',
      'secret',
      'authorization',
    ]) {
      expect(redactTelemetryAttributes({ [key]: 'synthetic-secret' })).toMatchObject({
        ok: false,
        reason: 'forbidden_key',
      });
    }
  });

  it('drops bearer tokens, API keys, and query-shaped values', () => {
    expect(
      redactTelemetryAttributes({
        path: 'Bearer abcdefghijklmnop',
      }).ok,
    ).toBe(false);
    expect(
      redactTelemetryAttributes({
        path: 'sk-syntheticsecretvalue',
      }).ok,
    ).toBe(false);
    expect(
      redactTelemetryAttributes({
        path: '/api/v1/search?q=hidden',
      }).ok,
    ).toBe(false);
  });

  it('strips query strings from request paths', () => {
    expect(requestPathWithoutQuery('/api/v1/search?q=hidden&token=abc')).toBe('/api/v1/search');
  });

  it('uses route templates and fails closed when no route template is available', () => {
    expect(requestPathForTelemetry('/projects/:projectId/work/:workId', '/api/v1')).toBe(
      '/api/v1/projects/:projectId/work/:workId',
    );
    expect(requestPathForTelemetry(undefined, '/api/v1/private-value')).toBe('/unresolved-route');
  });

  it('property: any forbidden key causes the entire attribute bag to be dropped', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS), (key) => {
        const result = redactTelemetryAttributes({
          event: 'http_request',
          [key]: 'synthetic-forbidden',
        });
        return result.ok === false;
      }),
    );
  });
});
