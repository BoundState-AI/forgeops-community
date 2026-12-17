// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  CanonicalizeSourceIntakeRequestSchema,
  ReleaseCanonicalSourceRequestSchema,
  SourceCanonicalizationCollectionSchema,
  SourceCanonicalizationListQuerySchema,
  SourceCanonicalizationIdempotencyKeySchema,
  SourceCanonicalizationResultSchema,
  SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES,
  type AuthenticatedPrincipal,
  type CanonicalizeSourceIntakeRequest,
  type SourceCanonicalizationCollection,
  type SourceCanonicalizationResult,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { SOURCE_OBJECT_STORE, type SourceObjectStore } from '../source-intake/source-intake.ports';
import { SourceUploadInspector } from '../source-intake/source-upload-inspector';
import { abortableRead, abortableSourceBytes } from '../source-intake/source-read-cancellation';
import {
  SOURCE_CANONICALIZATION_MAX_BYTES,
  SourceCanonicalizationError,
} from './source-canonicalization.contract';
import {
  SOURCE_CANONICALIZATION_STORE,
  type AcceptedCanonicalizationSource,
  type CanonicalizationDocumentSelection,
  type CanonicalizationQuarantineCode,
  type SourceCanonicalizationStore,
  type TerminalCanonicalizationOutcome,
} from './prisma-source-canonicalization.store';
import {
  SOURCE_CANONICALIZATION_PARSER_REGISTRY,
  type SourceCanonicalizationParserRegistry,
} from './source-canonicalization.registry';

const CREATE_ACTION = 'tailoring.canonical_source.freeze' satisfies PolicyAction;
const READ_ACTION = 'tailoring.source_intake.read' satisfies PolicyAction;
export const SOURCE_CANONICALIZATION_READ_TIMEOUT_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

class CanonicalizationPipelineError extends Error {
  constructor(readonly code: CanonicalizationQuarantineCode) {
    super(code);
    this.name = 'CanonicalizationPipelineError';
  }
}

@Injectable()
export class SourceCanonicalizationService {
  constructor(
    @Inject(SOURCE_CANONICALIZATION_STORE)
    private readonly store: SourceCanonicalizationStore,
    @Inject(SOURCE_OBJECT_STORE) private readonly objects: SourceObjectStore,
    @Inject(SOURCE_CANONICALIZATION_PARSER_REGISTRY)
    private readonly parsers: SourceCanonicalizationParserRegistry,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async create(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    requestValue: unknown,
    idempotencyKeyValue: string,
  ): Promise<SourceCanonicalizationResult> {
    this.authorize(principal, CREATE_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const request = this.request(requestValue);
    const idempotencyKey = this.idempotency(idempotencyKeyValue);
    const sessionId = this.session(principal);
    const startedAt = new Date();
    const source = await this.store.findAcceptedSource({
      organizationId: principal.organizationId,
      projectId,
      sourceIntakeId: request.sourceIntakeId,
      actorPersonId: principal.personId,
    });
    if (!source) {
      throw new ForgeOpsError('NOT_FOUND', 'The accepted source intake was not found.');
    }

    const operationId = uuidv7();
    const envelope = {
      operationId,
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      createdSessionId: sessionId,
      idempotencyKey,
      requestFingerprint: requestFingerprint(projectId, request),
      profile: this.parsers.profile,
      startedAt,
      source,
      parser: this.parsers.parserFor(source),
    };
    const begun = await this.store.beginOperation(envelope);
    if (begun.kind === 'REPLAYED') {
      return SourceCanonicalizationResultSchema.parse({
        outcome: 'REPLAYED',
        attempt: begun.summary,
      });
    }

    envelope.startedAt = begun.startedAt;
    let parser: ReturnType<SourceCanonicalizationParserRegistry['parserFor']> = null;
    let outcome: TerminalCanonicalizationOutcome;
    try {
      const bytes = await this.readAcceptedObject(source);
      parser = this.parsers.parserFor(source);
      const canonical = await this.parsers.canonicalize({
        bytes,
        extension: source.extension,
        mediaType: source.mediaType,
        expectedByteLength: source.byteLength,
        expectedSha256: source.sha256,
        expectedPageCount: source.pageCount,
      });
      if (canonical.canonicalBytes.byteLength > SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES) {
        throw new SourceCanonicalizationError(
          'LIMIT_EXCEEDED',
          'Canonical source output exceeds the controlled limit.',
        );
      }
      outcome = {
        state: 'SUCCEEDED',
        canonicalSourceArtifactId: uuidv7(),
        canonical,
      };
    } catch (error) {
      const failureCode = sanitizePipelineFailure(error);
      outcome = {
        state:
          failureCode === 'ENGINE_FAILURE'
            ? 'FAILED'
            : failureCode === 'SOURCE_OBJECT_UNAVAILABLE' ||
                failureCode === 'CANONICALIZATION_UNAVAILABLE'
              ? 'RETRYABLE'
              : 'QUARANTINED',
        failureCode,
      };
    }

    const result = await this.store.persistTerminal({
      ...envelope,
      attemptId: uuidv7(),
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      createdSessionId: sessionId,
      idempotencyKey,
      requestFingerprint: requestFingerprint(projectId, request),
      profile: this.parsers.profile,
      parser,
      startedAt: begun.startedAt,
      completedAt: new Date(),
      source,
      document: documentSelection(request),
      outcome,
    });
    return SourceCanonicalizationResultSchema.parse({
      outcome: result.kind === 'REPLAYED' ? 'REPLAYED' : result.summary.state,
      attempt: result.summary,
    });
  }

  async release(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    sourceIntakeIdValue: string,
    requestValue: unknown,
    idempotencyKeyValue: string,
  ): Promise<SourceCanonicalizationResult> {
    this.authorize(principal, CREATE_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const sourceIntakeId = this.uuid(sourceIntakeIdValue, 'Source intake');
    const parsed = ReleaseCanonicalSourceRequestSchema.safeParse(requestValue);
    if (!parsed.success)
      throw new ForgeOpsError(
        'VALIDATION',
        'Release requires the exact canonical artifact and reviewed document version.',
      );
    const idempotencyKey = this.idempotency(idempotencyKeyValue);
    const createdSessionId = this.session(principal);
    const source = await this.store.findAcceptedSource({
      organizationId: principal.organizationId,
      projectId,
      sourceIntakeId,
      actorPersonId: principal.personId,
    });
    if (!source) throw new ForgeOpsError('NOT_FOUND', 'The accepted source intake was not found.');
    const request = {
      ...parsed.data,
      canonicalSourceArtifactId: parsed.data.canonicalSourceArtifactId.toLowerCase(),
    };
    const attempt = await this.store.release({
      ...request,
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      createdSessionId,
      source,
      idempotencyKey,
      requestFingerprint: createHash('sha256')
        .update(JSON.stringify({ projectId, sourceIntakeId, ...request }))
        .digest('hex'),
    });
    return SourceCanonicalizationResultSchema.parse({ outcome: 'REPLAYED', attempt });
  }

  async list(
    principal: AuthenticatedPrincipal,
    projectIdValue: string,
    queryValue: unknown = {},
  ): Promise<SourceCanonicalizationCollection> {
    this.authorize(principal, READ_ACTION);
    const projectId = this.uuid(projectIdValue, 'Project');
    const query = SourceCanonicalizationListQuerySchema.safeParse(queryValue);
    if (!query.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'Invalid canonicalization source filter.');
    }
    const summaries = await this.store.listTerminal({
      organizationId: principal.organizationId,
      projectId,
      actorPersonId: principal.personId,
      ...(query.data.sourceIntakeIds ? { sourceIntakeIds: query.data.sourceIntakeIds } : {}),
    });
    if (!summaries) {
      throw new ForgeOpsError('NOT_FOUND', 'The canonicalization project was not found.');
    }
    return SourceCanonicalizationCollectionSchema.parse(summaries);
  }

  private async readAcceptedObject(source: AcceptedCanonicalizationSource): Promise<Uint8Array> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new CanonicalizationPipelineError('SOURCE_OBJECT_UNAVAILABLE')),
      SOURCE_CANONICALIZATION_READ_TIMEOUT_MS,
    );
    try {
      return await abortableRead(
        this.readVerifiedObject(source, controller.signal),
        controller.signal,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async readVerifiedObject(
    source: AcceptedCanonicalizationSource,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    let head: Awaited<ReturnType<SourceObjectStore['head']>>;
    try {
      head = await this.objects.head({
        bucket: source.bucket,
        objectKey: source.objectKey,
        objectVersion: source.objectVersion,
        signal,
      });
    } catch {
      throw new CanonicalizationPipelineError('SOURCE_OBJECT_UNAVAILABLE');
    }
    signal.throwIfAborted();
    if (
      !head.exists ||
      head.objectVersion !== source.objectVersion ||
      head.etag !== source.storageEtag ||
      head.byteLength !== source.byteLength
    ) {
      throw new CanonicalizationPipelineError('SOURCE_OBJECT_MISMATCH');
    }

    return this.readExactObject(source, signal);
  }

  private async readExactObject(
    source: AcceptedCanonicalizationSource,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    let stream: AsyncIterable<Uint8Array>;
    try {
      stream = await this.objects.openRead({
        bucket: source.bucket,
        objectKey: source.objectKey,
        objectVersion: source.objectVersion,
        signal,
      });
    } catch {
      throw new CanonicalizationPipelineError('SOURCE_OBJECT_UNAVAILABLE');
    }

    const hash = createHash('sha256');
    const chunks: Uint8Array[] = [];
    let byteLength = 0;
    try {
      for await (const chunk of abortableSourceBytes(stream, signal)) {
        if (!(chunk instanceof Uint8Array)) {
          throw new CanonicalizationPipelineError('SOURCE_OBJECT_UNAVAILABLE');
        }
        byteLength += chunk.byteLength;
        if (byteLength > source.byteLength || byteLength > SOURCE_CANONICALIZATION_MAX_BYTES) {
          throw new CanonicalizationPipelineError('SOURCE_SIZE_MISMATCH');
        }
        hash.update(chunk);
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof CanonicalizationPipelineError) throw error;
      throw new CanonicalizationPipelineError('SOURCE_OBJECT_UNAVAILABLE');
    }
    if (byteLength !== source.byteLength) {
      throw new CanonicalizationPipelineError('SOURCE_SIZE_MISMATCH');
    }
    if (hash.digest('hex') !== source.sha256) {
      throw new CanonicalizationPipelineError('SOURCE_DIGEST_MISMATCH');
    }

    const inspector = new SourceUploadInspector({
      fileName: `source.${source.extension}`,
      mediaType: source.mediaType,
      byteLength: source.byteLength,
      clientSha256: source.sha256,
      retention: { policy: 'PROJECT_LIFETIME' },
    });
    try {
      const stream = async function* (): AsyncIterable<Uint8Array> {
        for (const chunk of chunks) yield chunk;
      };
      for await (const _chunk of inspector.inspect(stream())) {
        void _chunk;
        /* Inspector verifies all admitted bytes. */
      }
      const inspected = inspector.finish();
      if (inspected.mediaType !== source.mediaType || inspected.pageCount !== source.pageCount)
        throw new CanonicalizationPipelineError('SOURCE_OBJECT_MISMATCH');
    } catch (error) {
      if (error instanceof CanonicalizationPipelineError) throw error;
      throw new CanonicalizationPipelineError('UNSUPPORTED_MEDIA');
    }

    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  private request(value: unknown): CanonicalizeSourceIntakeRequest {
    const parsed = CanonicalizeSourceIntakeRequestSchema.safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'VALIDATION',
        'Canonicalization requires exactly one bind or create document revision request.',
      );
    }
    return 'documentRevisionId' in parsed.data
      ? {
          sourceIntakeId: parsed.data.sourceIntakeId.toLowerCase(),
          documentRevisionId: parsed.data.documentRevisionId.toLowerCase(),
        }
      : {
          sourceIntakeId: parsed.data.sourceIntakeId.toLowerCase(),
          document: parsed.data.document,
        };
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private idempotency(value: string): string {
    const parsed = SourceCanonicalizationIdempotencyKeySchema.safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError('VALIDATION', 'A valid Idempotency-Key header is required.');
    }
    return parsed.data;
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

function documentSelection(
  request: CanonicalizeSourceIntakeRequest,
): CanonicalizationDocumentSelection {
  if ('documentRevisionId' in request) {
    return { kind: 'BIND', documentRevisionId: request.documentRevisionId };
  }
  return {
    kind: 'CREATE',
    ...request.document,
    documentId: uuidv7(),
    documentRevisionId: uuidv7(),
  };
}

function requestFingerprint(projectId: string, request: CanonicalizeSourceIntakeRequest): string {
  return createHash('sha256').update(JSON.stringify({ projectId, request })).digest('hex');
}

export function sanitizePipelineFailure(error: unknown): CanonicalizationQuarantineCode {
  if (error instanceof SourceCanonicalizationError) return error.code;
  if (error instanceof CanonicalizationPipelineError) return error.code;
  return 'ENGINE_FAILURE';
}
