// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { SOURCE_INTAKE_ADMISSION, type SourceIntakeAdmission } from './source-intake-admission';
import {
  SOURCE_INTAKE_STORE,
  SOURCE_MALWARE_SCANNER,
  SOURCE_OBJECT_STORE,
  type InternalSourceIntake,
  type MalwareScanResult,
  type MultipartPart,
  type SourceIntakeRecord,
  type SourceIntakeStore,
  type SourceMalwareScanner,
  type SourceObjectStore,
  type SourceUploadMetadata,
  type SourceUploadResponse,
} from './source-intake.ports';
import {
  extensionFromFileName,
  SourceUploadInspector,
  validateUploadMetadata,
} from './source-upload-inspector';

export const SOURCE_INTAKE_BUCKET = Symbol('SOURCE_INTAKE_BUCKET');
const CREATE_ACTION = 'tailoring.source_intake.create' satisfies PolicyAction;
const READ_ACTION = 'tailoring.source_intake.read' satisfies PolicyAction;
const RETRY_ACTION = 'tailoring.source_intake.scan_retry' satisfies PolicyAction;
const READ_PROJECT_ROLES = new Set([
  'ENGINEER',
  'QUALITY_ENGINEER',
  'DOCUMENT_CONTROLLER_ADMIN',
  'PROGRAM_PROJECT_MANAGER',
]);
const MUTATE_PROJECT_ROLES = new Set(['DOCUMENT_CONTROLLER_ADMIN']);
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const PART_BYTES = 8 * 1024 * 1024;

@Injectable()
export class SourceIntakeService {
  constructor(
    @Inject(SOURCE_INTAKE_STORE) private readonly store: SourceIntakeStore,
    @Inject(SOURCE_OBJECT_STORE) private readonly objects: SourceObjectStore,
    @Inject(SOURCE_MALWARE_SCANNER) private readonly scanner: SourceMalwareScanner,
    @Inject(SOURCE_INTAKE_BUCKET) private readonly bucket: string,
    @Inject(SOURCE_INTAKE_ADMISSION) private readonly admission: SourceIntakeAdmission,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async createIntent(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    metadataValue: unknown,
    idempotencyKeyValue: string,
  ): Promise<SourceIntakeRecord> {
    this.admission.assertAvailable();
    this.authorize(principal, CREATE_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const metadata = validateUploadMetadata(metadataValue);
    const idempotencyKey = this.idempotency(idempotencyKeyValue);
    const actorSessionId = this.session(principal);
    const access = await this.projectAccess(principal, projectId, MUTATE_PROJECT_ROLES);
    const id = uuidv7();
    const sanitizedFileName = sanitizeSourceFileName(metadata.fileName);
    const objectKey = deriveSourceObjectKey(principal.organizationId, projectId, id);
    const requestFingerprint = fingerprint({ projectId, metadata });
    const result = await this.store.createIntent({
      id,
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      actorSessionId,
      governanceClassification: access.governanceClassification,
      idempotencyKey,
      requestFingerprint,
      metadata,
      extension: extensionFromFileName(metadata.fileName),
      sanitizedFileName,
      bucket: this.bucket,
      objectKey,
      retainedUntil: retentionDate(metadata),
    });
    return result.source;
  }

  async uploadContent(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    sourceIdValue: string,
    idempotencyKeyValue: string,
    contentLength: number,
    contentDigestSha256: string | null,
    body: AsyncIterable<Uint8Array>,
  ): Promise<SourceUploadResponse> {
    this.admission.assertAvailable();
    this.authorize(principal, CREATE_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const sourceId = this.uuid(sourceIdValue, 'Source intake');
    const idempotencyKey = this.idempotency(idempotencyKeyValue);
    const actorSessionId = this.session(principal);
    await this.projectAccess(principal, projectId, MUTATE_PROJECT_ROLES);
    const identity = {
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      actorSessionId,
    };
    const uploadAttemptId = uuidv7();
    const provisionalFingerprint = fingerprint({ projectId, sourceId, kind: 'content' });
    const begun = await this.store.beginContent({
      ...identity,
      sourceId,
      uploadAttemptId,
      idempotencyKey,
      provisionalFingerprint,
    });
    const source = begun.source;
    let multipartUploadId: string | null = null;
    let objectCompleted = false;
    try {
      if (contentLength !== source.declaredByteLength) {
        throw new ForgeOpsError(
          'VALIDATION',
          'Content-Length must exactly match the declared source byte length.',
        );
      }
      if (
        source.clientSha256 &&
        contentDigestSha256 &&
        source.clientSha256 !== contentDigestSha256
      ) {
        throw new ForgeOpsError(
          'VALIDATION',
          'The metadata and Content-Digest SHA-256 values do not agree.',
        );
      }
      if (begun.kind === 'VERIFY_REPLAY') {
        const inspected = await this.inspectWithoutObject(source, body);
        this.verifyClientDigests(source.clientSha256, contentDigestSha256, inspected.sha256);
        const replay = await this.store.prepareContent({
          ...identity,
          sourceId,
          uploadAttemptId,
          idempotencyKey,
          finalFingerprint: contentFingerprint(projectId, sourceId, inspected),
          mediaType: inspected.mediaType,
          byteLength: inspected.byteLength,
          pageCount: inspected.pageCount,
          sha256: inspected.sha256,
        });
        if (replay.kind !== 'REPLAYED') {
          throw new ForgeOpsError('VERSION_CONFLICT', 'The exact content replay was not stable.');
        }
        return { outcome: 'REPLAYED', source: replay.source };
      }
      const multipart = await this.beginObject(source);
      multipartUploadId = multipart.multipartUploadId;
      if (begun.kind === 'STARTED') {
        await this.store.attachMultipart({
          ...identity,
          sourceId,
          uploadAttemptId,
          multipartUploadId,
        });
      }
      const inspector = new SourceUploadInspector(metadataFromIntent(source));
      const parts = await this.writeParts(source, multipartUploadId, inspector.inspect(body));
      const inspected = inspector.finish();
      this.verifyClientDigests(source.clientSha256, contentDigestSha256, inspected.sha256);
      const prepared = await this.store.prepareContent({
        ...identity,
        sourceId,
        uploadAttemptId,
        idempotencyKey,
        finalFingerprint: contentFingerprint(projectId, sourceId, inspected),
        mediaType: inspected.mediaType,
        byteLength: inspected.byteLength,
        pageCount: inspected.pageCount,
        sha256: inspected.sha256,
      });
      if (prepared.kind === 'REPLAYED') {
        await this.abortObject(source, multipartUploadId);
        multipartUploadId = null;
        return { outcome: 'REPLAYED', source: prepared.source };
      }
      if (prepared.kind === 'DUPLICATE_PENDING') {
        await this.abortObject(source, multipartUploadId);
        multipartUploadId = null;
        const duplicate = await this.store.recordDuplicate({
          ...identity,
          sourceId,
          canonicalId: prepared.canonicalId,
          uploadAttemptId,
          idempotencyKey,
          mediaType: inspected.mediaType,
          byteLength: inspected.byteLength,
          pageCount: inspected.pageCount,
          sha256: inspected.sha256,
        });
        return { outcome: 'DUPLICATE', source: duplicate };
      }
      const completed = await this.objects.complete({
        bucket: source.bucket,
        objectKey: source.objectKey,
        multipartUploadId,
        parts,
      });
      objectCompleted = true;
      await this.store.recordObjectComplete({
        ...identity,
        sourceId,
        uploadAttemptId,
        objectVersion: completed.objectVersion,
        storageEtag: completed.etag,
      });
      const object = await this.store.markScanning({ ...identity, sourceId });
      const scan = await this.scan(object);
      const finalized = await this.store.recordScan({
        ...identity,
        sourceId,
        idempotencyKey,
        scanAttemptId: object.scanAttemptId,
        scan,
      });
      return { outcome: outcomeFor(finalized), source: finalized };
    } catch (error) {
      if (!objectCompleted) {
        let abortConfirmed = multipartUploadId === null;
        if (multipartUploadId) {
          try {
            await this.abortObject(source, multipartUploadId);
            abortConfirmed = true;
          } catch {
            abortConfirmed = false;
          }
        }
        if (begun.kind === 'STARTED' && abortConfirmed) {
          await this.store
            .failContent({
              ...identity,
              sourceId,
              uploadAttemptId,
              idempotencyKey,
              failureCode: failureCode(error),
              retryable: !(error instanceof ForgeOpsError && error.code === 'VALIDATION'),
            })
            .catch(() => undefined);
        }
      }
      throw error;
    }
  }

  async list(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
  ): Promise<SourceIntakeRecord[]> {
    this.admission.assertAvailable();
    this.authorize(principal, READ_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    await this.projectAccess(principal, projectId, READ_PROJECT_ROLES);
    return this.store.list(principal.organizationId, projectId);
  }

  async detail(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    sourceIdValue: string,
  ): Promise<SourceIntakeRecord> {
    this.admission.assertAvailable();
    this.authorize(principal, READ_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const sourceId = this.uuid(sourceIdValue, 'Source intake');
    await this.projectAccess(principal, projectId, READ_PROJECT_ROLES);
    const source = await this.store.find(principal.organizationId, projectId, sourceId);
    if (!source) throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
    return publicSource(source);
  }

  async retryScan(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    sourceIdValue: string,
    idempotencyKeyValue: string,
  ): Promise<SourceIntakeRecord> {
    this.admission.assertAvailable();
    this.authorize(principal, RETRY_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const sourceId = this.uuid(sourceIdValue, 'Source intake');
    const idempotencyKey = this.idempotency(idempotencyKeyValue);
    const actorSessionId = this.session(principal);
    await this.projectAccess(principal, projectId, MUTATE_PROJECT_ROLES);
    const identity = {
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      actorSessionId,
    };
    const claim = await this.store.claimScanRetry({
      ...identity,
      sourceId,
      idempotencyKey,
      requestFingerprint: fingerprint({ projectId, sourceId }),
    });
    if (!claim) throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
    if (claim.kind === 'REPLAYED') return claim.source;
    const scan = await this.scan(claim.source);
    const result = await this.store.completeScanRetry({
      ...identity,
      sourceId,
      idempotencyKey,
      scanAttemptId: claim.source.scanAttemptId,
      scan,
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
    return result;
  }

  /** Worker-facing stale-attempt reconciler; it aborts invisible multipart state for safe retry. */
  async reconcileInterruptedUploads(before: Date): Promise<number> {
    this.admission.assertAvailable();
    const recoverable = await this.store.listRecoverable(before);
    let reconciled = 0;
    for (const source of recoverable) {
      let ready = source;
      if (source.uploadState === 'UPLOADING') {
        const head = await this.objects.head({
          bucket: source.bucket,
          objectKey: source.objectKey,
          objectVersion: source.objectVersion,
        });
        if (
          head.exists &&
          head.objectVersion !== null &&
          head.etag !== null &&
          source.uploadAttemptId &&
          source.byteLength !== null &&
          head.byteLength === source.byteLength
        ) {
          ready = await this.store.recordObjectComplete({
            organizationId: source.organizationId,
            projectId: source.projectId,
            sourceId: source.id,
            actorPersonId: source.createdByPersonId,
            actorSessionId: source.actorSessionId,
            uploadAttemptId: source.uploadAttemptId,
            objectVersion: head.objectVersion,
            storageEtag: head.etag,
          });
        } else {
          if (source.multipartUploadId) {
            try {
              await this.abortObject(source, source.multipartUploadId);
            } catch {
              continue;
            }
          }
          await this.store.markReconciledFailure({
            organizationId: source.organizationId,
            projectId: source.projectId,
            sourceId: source.id,
            failureCode: 'INTERRUPTED_UPLOAD',
          });
          reconciled += 1;
          continue;
        }
      }
      if (ready.uploadState === 'OBJECT_COMPLETE') {
        ready = await this.store.markScanning({
          organizationId: ready.organizationId,
          projectId: ready.projectId,
          sourceId: ready.id,
          actorPersonId: ready.createdByPersonId,
          actorSessionId: ready.actorSessionId,
        });
      } else if (ready.uploadState === 'SCANNING') {
        const claimed = await this.store.claimScanRecovery({
          organizationId: ready.organizationId,
          projectId: ready.projectId,
          sourceId: ready.id,
          expectedScanAttemptId: ready.scanAttemptId,
          before,
        });
        if (!claimed) continue;
        ready = claimed;
      }
      if (!ready.scanAttemptId) continue;
      const scan = await this.scan(ready);
      const completed = await this.store.recordReconciledScan({
        organizationId: ready.organizationId,
        projectId: ready.projectId,
        sourceId: ready.id,
        scanAttemptId: ready.scanAttemptId,
        scan,
      });
      if (completed) reconciled += 1;
    }
    return reconciled;
  }

  async reapStaleMultipart(before: Date): Promise<number> {
    this.admission.assertAvailable();
    return this.objects.reapStaleMultipart({ before });
  }

  private async writeParts(
    source: InternalSourceIntake,
    multipartUploadId: string,
    body: AsyncIterable<Uint8Array>,
  ): Promise<MultipartPart[]> {
    const parts: MultipartPart[] = [];
    let buffers: Uint8Array[] = [];
    let buffered = 0;
    for await (const chunk of body) {
      let offset = 0;
      while (offset < chunk.byteLength) {
        const take = Math.min(PART_BYTES - buffered, chunk.byteLength - offset);
        buffers.push(chunk.subarray(offset, offset + take));
        buffered += take;
        offset += take;
        if (buffered === PART_BYTES) {
          parts.push(
            await this.writePart(source, multipartUploadId, parts.length + 1, buffers, buffered),
          );
          buffers = [];
          buffered = 0;
        }
      }
    }
    if (buffered > 0) {
      parts.push(
        await this.writePart(source, multipartUploadId, parts.length + 1, buffers, buffered),
      );
    }
    if (parts.length === 0) throw new ForgeOpsError('VALIDATION', 'The uploaded source is empty.');
    return parts;
  }

  private async inspectWithoutObject(
    source: InternalSourceIntake,
    body: AsyncIterable<Uint8Array>,
  ): Promise<ReturnType<SourceUploadInspector['finish']>> {
    const inspector = new SourceUploadInspector(metadataFromIntent(source));
    for await (const chunk of inspector.inspect(body)) {
      // Consume and validate the replay stream without creating a second object version.
      void chunk;
    }
    return inspector.finish();
  }

  private async writePart(
    source: InternalSourceIntake,
    multipartUploadId: string,
    partNumber: number,
    buffers: readonly Uint8Array[],
    byteLength: number,
  ): Promise<MultipartPart> {
    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const buffer of buffers) {
      bytes.set(buffer, offset);
      offset += buffer.byteLength;
    }
    return this.objects.writePart({
      bucket: source.bucket,
      objectKey: source.objectKey,
      multipartUploadId,
      partNumber,
      bytes,
    });
  }

  private beginObject(source: InternalSourceIntake): Promise<{ multipartUploadId: string }> {
    return this.objects.begin({
      bucket: source.bucket,
      objectKey: source.objectKey,
      mediaType: source.declaredMediaType,
      retentionUntil: source.retainedUntil ? new Date(source.retainedUntil) : null,
    });
  }

  private abortObject(source: InternalSourceIntake, multipartUploadId: string): Promise<void> {
    return this.objects.abort({
      bucket: source.bucket,
      objectKey: source.objectKey,
      multipartUploadId,
    });
  }

  private async scan(source: InternalSourceIntake): Promise<MalwareScanResult> {
    if (
      !source.sha256 ||
      !source.byteLength ||
      !source.mediaType ||
      !source.objectVersion ||
      !source.storageEtag
    ) {
      return {
        state: 'FAILED',
        engine: 'FORGEOPS',
        signatureVersion: null,
        reason: 'The stored object metadata is incomplete.',
      };
    }
    try {
      const head = await this.objects.head({
        bucket: source.bucket,
        objectKey: source.objectKey,
        objectVersion: source.objectVersion,
      });
      if (
        !head.exists ||
        head.objectVersion !== source.objectVersion ||
        head.etag !== source.storageEtag ||
        head.byteLength !== source.byteLength
      ) {
        return {
          state: 'FAILED',
          engine: 'FORGEOPS',
          signatureVersion: null,
          reason: 'Stored object lineage did not match intake metadata.',
        };
      }
      const result: unknown = await this.scanner.scan({
        bucket: source.bucket,
        objectKey: source.objectKey,
        objectVersion: source.objectVersion,
        sha256: source.sha256,
        byteLength: source.byteLength,
        mediaType: source.mediaType,
      });
      return normalizeScanResult(result);
    } catch {
      return {
        state: 'UNAVAILABLE',
        engine: 'UNAVAILABLE',
        signatureVersion: null,
        reason: 'Malware scanning is unavailable; the source remains quarantined.',
      };
    }
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private async projectAccess(
    principal: AuthenticatedPrincipal,
    projectId: string,
    allowedRoles: ReadonlySet<string>,
  ): Promise<{ roleKeys: string[]; governanceClassification: string }> {
    const access = await this.store.projectAccess(
      principal.organizationId,
      projectId,
      principal.personId,
    );
    if (!access || !access.roleKeys.some((role) => allowedRoles.has(role))) {
      throw new ForgeOpsError('NOT_FOUND', 'The project was not found.');
    }
    return access;
  }

  private idempotency(value: string): string {
    const parsed = value.trim();
    if (!IDEMPOTENCY_KEY.test(parsed)) {
      throw new ForgeOpsError('VALIDATION', 'A valid Idempotency-Key header is required.');
    }
    return parsed;
  }

  private verifyClientDigests(
    metadataDigest: string | null,
    contentDigest: string | null,
    authoritativeDigest: string,
  ): void {
    if (
      (metadataDigest !== null && metadataDigest !== authoritativeDigest) ||
      (contentDigest !== null && contentDigest !== authoritativeDigest)
    ) {
      throw new ForgeOpsError(
        'VALIDATION',
        'The client-provided SHA-256 does not match the authoritative streamed digest.',
      );
    }
  }

  private session(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'An authenticated session is required.');
    }
    return principal.sessionId;
  }

  private uuid(value: string, label: string): string {
    if (!UUID.test(value)) throw new ForgeOpsError('VALIDATION', `${label} must be a UUID.`);
    return value.toLowerCase();
  }
}

export function sanitizeSourceFileName(fileName: string): string {
  const normalized = fileName.normalize('NFKC').replace(/[^A-Za-z0-9._-]+/gu, '_');
  const collapsed = normalized.replace(/_+/gu, '_').replace(/^[_.]+|[_.]+$/gu, '');
  const extension = extensionFromFileName(fileName);
  const suffix = `.${extension}`;
  const stem = (
    collapsed.toLowerCase().endsWith(suffix) ? collapsed.slice(0, -suffix.length) : collapsed
  )
    .slice(0, 180 - suffix.length)
    .replace(/[._-]+$/gu, '');
  return `${stem || 'source'}${suffix}`;
}

export function deriveSourceObjectKey(
  organizationId: string,
  projectId: string,
  intakeId: string,
): string {
  return `organizations/${organizationId}/projects/${projectId}/source-intakes/${intakeId}/original`;
}

function metadataFromIntent(source: InternalSourceIntake): SourceUploadMetadata {
  return {
    fileName: source.fileName,
    mediaType: source.declaredMediaType,
    byteLength: source.declaredByteLength,
    clientSha256: source.clientSha256,
    retention: source.retention,
  };
}

function retentionDate(metadata: SourceUploadMetadata): Date | null {
  if (metadata.retention.policy === 'PROJECT_LIFETIME') return null;
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + metadata.retention.days);
  return date;
}

function fingerprint(value: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function contentFingerprint(
  projectId: string,
  sourceId: string,
  inspected: { sha256: string; byteLength: number; mediaType: string },
): string {
  return fingerprint({
    projectId,
    sourceId,
    sha256: inspected.sha256,
    byteLength: inspected.byteLength,
    mediaType: inspected.mediaType,
  });
}

function outcomeFor(source: SourceIntakeRecord): SourceUploadResponse['outcome'] {
  if (source.status === 'ACCEPTED') return source.duplicateOfId ? 'DUPLICATE' : 'STORED';
  if (source.status === 'FAILED' || source.status === 'REJECTED') return 'FAILED';
  return 'QUARANTINED';
}

function failureCode(error: unknown): string {
  if (error instanceof ForgeOpsError) return `SOURCE_${error.code}`.slice(0, 80);
  return 'SOURCE_UPLOAD_UNAVAILABLE';
}

function normalizeScanResult(value: unknown): MalwareScanResult {
  if (!value || typeof value !== 'object') throw new Error('Invalid malware scanner response.');
  const result = value as Record<string, unknown>;
  const state = result['state'];
  const engine = result['engine'];
  const signatureVersion = result['signatureVersion'];
  if (
    typeof engine !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,80}$/u.test(engine) ||
    (signatureVersion !== null &&
      (typeof signatureVersion !== 'string' || signatureVersion.length > 120))
  ) {
    throw new Error('Invalid malware scanner identity.');
  }
  if (state === 'CLEAN') return { state, engine, signatureVersion };
  if (state === 'INFECTED') {
    return { state, engine, signatureVersion, reason: 'Malware signature detected.' };
  }
  if (state === 'UNAVAILABLE') {
    return { state, engine, signatureVersion, reason: 'Malware scanning is unavailable.' };
  }
  if (state === 'FAILED') {
    return { state, engine, signatureVersion, reason: 'Malware scanning failed closed.' };
  }
  throw new Error('Invalid malware scanner state.');
}

function publicSource(source: InternalSourceIntake): SourceIntakeRecord {
  const {
    organizationId,
    actorSessionId,
    bucket,
    objectKey,
    objectVersion,
    storageEtag,
    uploadAttemptId,
    multipartUploadId,
    governanceClassification,
    ...value
  } = source;
  void organizationId;
  void actorSessionId;
  void bucket;
  void objectKey;
  void objectVersion;
  void storageEtag;
  void uploadAttemptId;
  void multipartUploadId;
  void governanceClassification;
  return value;
}
