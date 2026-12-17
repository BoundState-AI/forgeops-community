// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { SOURCE_INTAKE_ADMISSION, type SourceIntakeAdmission } from './source-intake-admission';
import {
  SOURCE_INTAKE_STORE,
  type SourceIntakeStore,
  type SourceUploadCapabilityResponse,
  type SourceUploadResponse,
} from './source-intake.ports';
import { SourceIntakeService } from './source-intake.service';
import {
  assertSourceUploadBrowserRequest,
  SOURCE_UPLOAD_ALLOW_LOCAL_HTTP,
  sourceUploadPath,
  SourceUploadCapabilityCodec,
  type SourceUploadBrowserRequest,
} from './source-upload-capability';

const CREATE_ACTION = 'tailoring.source_intake.create' as PolicyAction;
const MUTATE_PROJECT_ROLES = new Set(['DOCUMENT_CONTROLLER_ADMIN']);
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

@Injectable()
export class SourceUploadCapabilityService {
  constructor(
    @Inject(SOURCE_INTAKE_STORE) private readonly store: SourceIntakeStore,
    @Inject(SourceIntakeService) private readonly intake: SourceIntakeService,
    @Inject(SourceUploadCapabilityCodec) private readonly capabilities: SourceUploadCapabilityCodec,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(SOURCE_INTAKE_ADMISSION) private readonly admission: SourceIntakeAdmission,
    @Inject(SOURCE_UPLOAD_ALLOW_LOCAL_HTTP) private readonly allowLocalHttp = false,
  ) {}

  assertAvailable(): void {
    this.admission.assertAvailable();
  }

  async mint(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    sourceIdValue: string,
    idempotencyKeyValue: string,
    body: unknown,
  ): Promise<SourceUploadCapabilityResponse> {
    this.assertAvailable();
    this.authorize(principal);
    const projectId = uuid(projectIdValue, 'Project');
    const sourceId = uuid(sourceIdValue, 'Source intake');
    const idempotencyKey = idempotency(idempotencyKeyValue);
    const declaredSha256 = capabilityDigest(body);
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'An authenticated session is required.');
    }
    const access = await this.store.projectAccess(
      principal.organizationId,
      projectId,
      principal.personId,
    );
    if (!access || !access.roleKeys.some((role) => MUTATE_PROJECT_ROLES.has(role))) {
      throw new ForgeOpsError('NOT_FOUND', 'The project was not found.');
    }
    const source = await this.store.find(principal.organizationId, projectId, sourceId);
    if (!source) throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
    if (source.clientSha256 && source.clientSha256 !== declaredSha256) {
      throw new ForgeOpsError(
        'VALIDATION',
        'The upload capability digest does not match the source intent.',
      );
    }
    return this.capabilities.issue({
      principal,
      projectId,
      sourceId,
      declaredByteLength: source.declaredByteLength,
      declaredSha256,
      idempotencyKey,
    });
  }

  async upload(input: {
    authorization: string | undefined;
    browserRequest: SourceUploadBrowserRequest;
    allowedOrigin: string;
    method: string;
    sourceId: string;
    idempotencyKey: string;
    contentLength: number;
    contentDigestSha256: string | null;
    body: AsyncIterable<Uint8Array>;
  }): Promise<SourceUploadResponse> {
    this.assertAvailable();
    assertSourceUploadBrowserRequest(
      input.browserRequest,
      input.allowedOrigin,
      this.allowLocalHttp,
    );
    const sourceId = uuid(input.sourceId, 'Source intake');
    const idempotencyKeyValue = idempotency(input.idempotencyKey);
    const claims = this.capabilities.verify(input.authorization, {
      method: input.method,
      path: sourceUploadPath(sourceId),
      sourceId,
      idempotencyKey: idempotencyKeyValue,
      contentLength: input.contentLength,
      contentDigestSha256: input.contentDigestSha256,
    });
    if (
      !(await this.store.consumeUploadCapability({
        organizationId: claims.organizationId,
        personId: claims.actorPersonId,
        sessionId: claims.actorSessionId,
        sourceId: claims.sourceId,
        jti: claims.jti,
        requestFingerprint: claims.declaredSha256,
      }))
    ) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'The upload capability is invalid or expired.');
    }
    const principal: AuthenticatedPrincipal = {
      organizationId: claims.organizationId,
      personId: claims.actorPersonId,
      sessionId: claims.actorSessionId,
      displayName: 'Delegated source upload',
      email: 'source-upload@forgeops.invalid',
      roleKeys: claims.actorRoleKeys,
      expiresAt: new Date(claims.expiresAt * 1_000).toISOString(),
    };
    return this.intake.uploadContent(
      principal,
      claims.projectId,
      claims.sourceId,
      idempotencyKeyValue,
      input.contentLength,
      input.contentDigestSha256,
      input.body,
    );
  }

  private authorize(principal: AuthenticatedPrincipal): void {
    this.policy.authorize({
      principal,
      action: CREATE_ACTION,
      resource: { organizationId: principal.organizationId },
    });
  }
}

function capabilityDigest(value: unknown): string {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 1 ||
    typeof value['contentDigestSha256'] !== 'string' ||
    !SHA256.test(value['contentDigestSha256'])
  ) {
    throw new ForgeOpsError(
      'VALIDATION',
      'A lowercase hexadecimal contentDigestSha256 value is required.',
    );
  }
  return value['contentDigestSha256'];
}

function idempotency(value: string): string {
  const parsed = value.trim();
  if (!IDEMPOTENCY_KEY.test(parsed)) {
    throw new ForgeOpsError('VALIDATION', 'A valid Idempotency-Key header is required.');
  }
  return parsed;
}

function uuid(value: string, label: string): string {
  if (!UUID.test(value)) throw new ForgeOpsError('VALIDATION', `${label} must be a UUID.`);
  return value.toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
