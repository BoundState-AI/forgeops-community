// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHmac, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { RoleKeySchema, type AuthenticatedPrincipal, type RoleKey } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { SourceUploadCapabilityResponse } from './source-intake.ports';

export const SOURCE_UPLOAD_CAPABILITY_SECRET = Symbol('SOURCE_UPLOAD_CAPABILITY_SECRET');
export const SOURCE_UPLOAD_PUBLIC_API_ORIGIN = Symbol('SOURCE_UPLOAD_PUBLIC_API_ORIGIN');
export const SOURCE_UPLOAD_ALLOW_LOCAL_HTTP = Symbol('SOURCE_UPLOAD_ALLOW_LOCAL_HTTP');
export const SOURCE_UPLOAD_CAPABILITY_CLOCK = Symbol('SOURCE_UPLOAD_CAPABILITY_CLOCK');
export const SOURCE_UPLOAD_CAPABILITY_ID_FACTORY = Symbol('SOURCE_UPLOAD_CAPABILITY_ID_FACTORY');

export const SOURCE_UPLOAD_CAPABILITY_TTL_SECONDS = 5 * 60;
const CLOCK_SKEW_SECONDS = 30;
const TOKEN_PREFIX = 'fo1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SHA256 = /^[a-f0-9]{64}$/u;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u;

export type SourceUploadCapabilityClock = () => Date;
export type SourceUploadCapabilityIdFactory = () => string;

export interface SourceUploadCapabilityClaims {
  version: 1;
  issuer: 'forgeops';
  audience: 'source-intake-upload';
  jti: string;
  organizationId: string;
  projectId: string;
  sourceId: string;
  actorPersonId: string;
  actorSessionId: string;
  actorRoleKeys: RoleKey[];
  declaredByteLength: number;
  declaredSha256: string;
  idempotencyKey: string;
  method: 'PUT';
  path: string;
  issuedAt: number;
  expiresAt: number;
}

export interface ExpectedSourceUploadRequest {
  method: string;
  path: string;
  sourceId: string;
  idempotencyKey: string;
  contentLength: number;
  contentDigestSha256: string | null;
}

export interface SourceUploadBrowserRequest {
  origin: string | undefined;
  fetchSite: string | undefined;
  fetchMode: string | undefined;
  fetchDest: string | undefined;
}

@Injectable()
export class SourceUploadCapabilityCodec {
  private readonly secret: Uint8Array;
  private readonly publicApiOrigin: string;

  constructor(
    @Inject(SOURCE_UPLOAD_CAPABILITY_SECRET) secret: string,
    @Inject(SOURCE_UPLOAD_PUBLIC_API_ORIGIN) publicApiOrigin: string,
    @Inject(SOURCE_UPLOAD_CAPABILITY_CLOCK)
    private readonly clock: SourceUploadCapabilityClock = () => new Date(),
    @Inject(SOURCE_UPLOAD_CAPABILITY_ID_FACTORY)
    private readonly idFactory: SourceUploadCapabilityIdFactory = uuidv7,
    @Inject(SOURCE_UPLOAD_ALLOW_LOCAL_HTTP)
    allowLocalHttp = false,
  ) {
    this.secret = Buffer.from(secret, 'utf8');
    if (this.secret.byteLength < 32) {
      throw new Error('SOURCE_INTAKE_CAPABILITY_SECRET must contain at least 32 bytes.');
    }
    this.publicApiOrigin = parsePublicApiOrigin(publicApiOrigin, allowLocalHttp);
  }

  issue(input: {
    principal: AuthenticatedPrincipal;
    projectId: string;
    sourceId: string;
    declaredByteLength: number;
    declaredSha256: string;
    idempotencyKey: string;
  }): SourceUploadCapabilityResponse {
    const issuedAt = Math.floor(this.clock().getTime() / 1_000);
    const sessionExpiresAt = Math.floor(Date.parse(input.principal.expiresAt) / 1_000);
    const expiresAt = Math.min(issuedAt + SOURCE_UPLOAD_CAPABILITY_TTL_SECONDS, sessionExpiresAt);
    if (!Number.isSafeInteger(sessionExpiresAt) || expiresAt <= issuedAt) this.invalid();
    const path = sourceUploadPath(input.sourceId);
    const claims: SourceUploadCapabilityClaims = {
      version: 1,
      issuer: 'forgeops',
      audience: 'source-intake-upload',
      jti: this.idFactory(),
      organizationId: input.principal.organizationId,
      projectId: input.projectId,
      sourceId: input.sourceId,
      actorPersonId: input.principal.personId,
      actorSessionId: input.principal.sessionId,
      actorRoleKeys: [...input.principal.roleKeys],
      declaredByteLength: input.declaredByteLength,
      declaredSha256: input.declaredSha256,
      idempotencyKey: input.idempotencyKey,
      method: 'PUT',
      path,
      issuedAt,
      expiresAt,
    };
    if (!parseClaims(claims)) throw new Error('Source upload capability claims are invalid.');
    const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signingInput = `${TOKEN_PREFIX}.${encoded}`;
    const signature = this.sign(signingInput);
    return {
      uploadUrl: `${this.publicApiOrigin}${path}`,
      capability: `${signingInput}.${signature}`,
      expiresAt: new Date(expiresAt * 1_000).toISOString(),
    };
  }

  verify(
    value: string | undefined,
    expected: ExpectedSourceUploadRequest,
  ): SourceUploadCapabilityClaims {
    try {
      const token = readBearer(value);
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || token.length > 4_096) this.invalid();
      const encoded = parts[1] ?? '';
      const suppliedSignature = parts[2] ?? '';
      const signingInput = `${TOKEN_PREFIX}.${encoded}`;
      const expectedSignature = this.sign(signingInput);
      if (!safeEqual(suppliedSignature, expectedSignature)) this.invalid();
      const bytes = Buffer.from(encoded, 'base64url');
      if (bytes.toString('base64url') !== encoded) this.invalid();
      const claims = parseClaims(JSON.parse(bytes.toString('utf8')) as unknown);
      if (!claims) this.invalid();
      const now = Math.floor(this.clock().getTime() / 1_000);
      if (
        claims.issuedAt > now + CLOCK_SKEW_SECONDS ||
        claims.expiresAt <= now ||
        claims.expiresAt <= claims.issuedAt ||
        claims.expiresAt - claims.issuedAt > SOURCE_UPLOAD_CAPABILITY_TTL_SECONDS ||
        claims.method !== expected.method ||
        claims.path !== expected.path ||
        claims.sourceId !== expected.sourceId ||
        claims.idempotencyKey !== expected.idempotencyKey ||
        claims.declaredByteLength !== expected.contentLength ||
        claims.declaredSha256 !== expected.contentDigestSha256
      ) {
        this.invalid();
      }
      return claims;
    } catch (error) {
      if (error instanceof ForgeOpsError) throw error;
      return this.invalid();
    }
  }

  private sign(value: string): string {
    return createHmac('sha256', this.secret).update(value, 'utf8').digest('base64url');
  }

  private invalid(): never {
    throw new ForgeOpsError('UNAUTHENTICATED', 'The upload capability is invalid or expired.');
  }
}

export function assertSourceUploadBrowserRequest(
  request: SourceUploadBrowserRequest,
  allowedOrigin: string,
  allowLocalHttp = false,
): void {
  const expectedOrigin = parsePublicApiOrigin(allowedOrigin, allowLocalHttp);
  const fetchSite = request.fetchSite?.toLowerCase();
  if (
    request.origin !== expectedOrigin ||
    !fetchSite ||
    !['same-origin', 'same-site', 'cross-site'].includes(fetchSite) ||
    request.fetchMode?.toLowerCase() !== 'cors' ||
    request.fetchDest?.toLowerCase() !== 'empty'
  ) {
    throw new ForgeOpsError(
      'FORBIDDEN',
      'The source upload request was not issued by the web application.',
    );
  }
}

export function sourceUploadPath(sourceId: string): string {
  if (!UUID.test(sourceId)) throw new Error('Source upload path requires a UUID source identity.');
  return `/api/v1/source-intake-uploads/${sourceId.toLowerCase()}/content`;
}

function parseClaims(value: unknown): SourceUploadCapabilityClaims | null {
  if (!isRecord(value) || !hasExactKeys(value, CLAIM_KEYS)) return null;
  const actorRoleKeys = value['actorRoleKeys'];
  if (
    value['version'] !== 1 ||
    value['issuer'] !== 'forgeops' ||
    value['audience'] !== 'source-intake-upload' ||
    typeof value['jti'] !== 'string' ||
    !UUID.test(value['jti']) ||
    typeof value['organizationId'] !== 'string' ||
    !UUID.test(value['organizationId']) ||
    typeof value['projectId'] !== 'string' ||
    !UUID.test(value['projectId']) ||
    typeof value['sourceId'] !== 'string' ||
    !UUID.test(value['sourceId']) ||
    typeof value['actorPersonId'] !== 'string' ||
    !UUID.test(value['actorPersonId']) ||
    typeof value['actorSessionId'] !== 'string' ||
    !UUID.test(value['actorSessionId']) ||
    !Array.isArray(actorRoleKeys) ||
    actorRoleKeys.length < 1 ||
    actorRoleKeys.length > 32 ||
    new Set(actorRoleKeys).size !== actorRoleKeys.length ||
    actorRoleKeys.some((role) => !RoleKeySchema.safeParse(role).success) ||
    typeof value['declaredByteLength'] !== 'number' ||
    !Number.isSafeInteger(value['declaredByteLength']) ||
    value['declaredByteLength'] <= 0 ||
    typeof value['declaredSha256'] !== 'string' ||
    !SHA256.test(value['declaredSha256']) ||
    typeof value['idempotencyKey'] !== 'string' ||
    !IDEMPOTENCY_KEY.test(value['idempotencyKey']) ||
    value['method'] !== 'PUT' ||
    typeof value['path'] !== 'string' ||
    value['path'] !== sourceUploadPath(value['sourceId']) ||
    typeof value['issuedAt'] !== 'number' ||
    !Number.isSafeInteger(value['issuedAt']) ||
    typeof value['expiresAt'] !== 'number' ||
    !Number.isSafeInteger(value['expiresAt'])
  ) {
    return null;
  }
  return value as unknown as SourceUploadCapabilityClaims;
}

const CLAIM_KEYS = [
  'actorPersonId',
  'actorRoleKeys',
  'actorSessionId',
  'audience',
  'declaredByteLength',
  'declaredSha256',
  'expiresAt',
  'idempotencyKey',
  'issuedAt',
  'issuer',
  'jti',
  'method',
  'organizationId',
  'path',
  'projectId',
  'sourceId',
  'version',
] as const;

function readBearer(value: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9._-]{32,4096})$/u.exec(value ?? '');
  if (!match?.[1]) {
    throw new ForgeOpsError('UNAUTHENTICATED', 'The upload capability is invalid or expired.');
  }
  return match[1];
}

function safeEqual(left: string, right: string): boolean {
  const supplied = Buffer.from(left, 'base64url');
  const expected = Buffer.from(right, 'base64url');
  const canonical = supplied.byteLength === 32 && supplied.toString('base64url') === left;
  const candidate = supplied.byteLength === expected.byteLength ? supplied : Buffer.alloc(32);
  return timingSafeEqual(candidate, expected) && canonical;
}

function parsePublicApiOrigin(value: string, allowLocalHttp: boolean): string {
  try {
    const parsed = new URL(value);
    const localHttp =
      allowLocalHttp &&
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (
      (parsed.protocol !== 'https:' && !localHttp) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error('invalid origin');
    }
    return parsed.origin;
  } catch {
    throw new Error('Source upload origin must be an exact HTTPS origin.');
  }
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
