// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS,
  TELEMETRY_SAFE_ATTRIBUTE_KEYS,
  TelemetryAttributesSchema,
  type TelemetryAttributes,
} from '@forgeops/shared/observability';

export const TELEMETRY_REDACTION_MODE = 'FAIL_CLOSED';

const FORBIDDEN_KEY_ALIASES = new Set<string>([
  ...TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS,
  'authorization',
  'access_token',
  'refresh_token',
  'id_token',
  'api_key',
  'apikey',
  'client_secret',
  'private_key',
  'rawpayload',
  'raw_payload',
  'requestbody',
  'responsebody',
  'prompttext',
  'prompt_text',
]);

const SECRET_VALUE_PATTERN =
  /bearer\s+[a-z0-9._~+/=-]+|sk-[a-z0-9]+|api[_-]?key\s*[=:]|password\s*[=:]|-----begin/i;

export type RedactionOutcome =
  | { ok: true; attributes: TelemetryAttributes }
  | { ok: false; reason: 'forbidden_key' | 'unsafe_value' | 'schema_rejected' };

function normalizeKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isForbiddenKey(key: string): boolean {
  if ((TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS as readonly string[]).includes(key)) {
    return true;
  }
  return FORBIDDEN_KEY_ALIASES.has(normalizeKey(key));
}

function isAllowlistedKey(key: string): boolean {
  return (TELEMETRY_SAFE_ATTRIBUTE_KEYS as readonly string[]).includes(key);
}

function isSafeString(value: string): boolean {
  if (value.length > 200) {
    return false;
  }
  if (SECRET_VALUE_PATTERN.test(value)) {
    return false;
  }
  if (value.includes('?') || value.includes('=')) {
    return false;
  }
  return true;
}

export function redactTelemetryAttributes(input: Record<string, unknown>): RedactionOutcome {
  const candidate: Record<string, string | number | boolean | null> = {};

  for (const [key, value] of Object.entries(input)) {
    if (isForbiddenKey(key) || !isAllowlistedKey(key)) {
      return { ok: false, reason: 'forbidden_key' };
    }
    if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      if (typeof value === 'number' && !Number.isFinite(value)) {
        return { ok: false, reason: 'unsafe_value' };
      }
      candidate[key] = value;
      continue;
    }
    if (typeof value !== 'string' || !isSafeString(value)) {
      return { ok: false, reason: 'unsafe_value' };
    }
    candidate[key] = value;
  }

  const parsed = TelemetryAttributesSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, reason: 'schema_rejected' };
  }

  return { ok: true, attributes: parsed.data };
}

export function requestPathWithoutQuery(rawPath: string): string {
  const [path] = rawPath.split('?');
  return path && path.length > 0 ? path : '/';
}

export function requestPathForTelemetry(routePath: unknown, baseUrl: unknown): string {
  if (typeof routePath !== 'string' || routePath.length === 0) {
    return '/unresolved-route';
  }

  const base = typeof baseUrl === 'string' ? requestPathWithoutQuery(baseUrl) : '';
  const route = requestPathWithoutQuery(routePath);
  const normalizedBase = base === '/' ? '' : base.replace(/\/$/, '');
  const normalizedRoute = route.startsWith('/') ? route : `/${route}`;
  return `${normalizedBase}${normalizedRoute}` || '/';
}
