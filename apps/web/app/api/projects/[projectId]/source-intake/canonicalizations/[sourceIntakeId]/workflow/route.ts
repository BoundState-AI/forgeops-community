// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  CanonicalSourceWorkflowRequestSchema,
  CreateDocumentReviewRequestSchema,
  DocumentReviewSchema,
  ExtractionRunWithCandidatesSchema,
  RequestExtractionRunSchema,
  SourceCanonicalizationCollectionSchema,
  SourceCanonicalizationIdempotencyKeySchema,
  SourceCanonicalizationResultSchema,
} from '@forgeops/shared';

import { sourceIntakePath } from '../../../../../../../../lib/source-intake-api';
import { readBoundedSourceIntakeMetadata } from '../../../../../source-intake-metadata';
import { proxySourceIntake } from '../../../../../source-intake-proxy';

type Context = { params: Promise<{ projectId: string; sourceIntakeId: string }> };
const headers = { 'cache-control': 'private, no-store' };

export async function POST(request: Request, context: Context): Promise<Response> {
  const key = SourceCanonicalizationIdempotencyKeySchema.safeParse(
    request.headers.get('idempotency-key')?.trim(),
  );
  if (!key.success) return failure(400, 'BAD_REQUEST', 'A valid Idempotency-Key is required.');
  const metadata = await readBoundedSourceIntakeMetadata(request);
  if (metadata instanceof Response) return metadata;
  let decoded: unknown;
  try {
    decoded = JSON.parse(metadata) as unknown;
  } catch {
    return failure(400, 'BAD_REQUEST', 'Workflow metadata must be valid JSON.');
  }
  const parsed = CanonicalSourceWorkflowRequestSchema.safeParse(decoded);
  if (!parsed.success) return failure(400, 'BAD_REQUEST', 'Invalid controlled workflow command.');
  const command = parsed.data;
  const { projectId, sourceIntakeId } = await context.params;
  const collectionResponse = await proxySourceIntake(
    request,
    sourceIntakePath(
      projectId,
      `/canonicalizations?${new URLSearchParams({ sourceIntakeIds: sourceIntakeId })}`,
    ),
    { method: 'GET', cache: 'no-store' },
  );
  if (!collectionResponse.ok) return upstreamFailure(collectionResponse);
  const collection = SourceCanonicalizationCollectionSchema.safeParse(
    await collectionResponse.json().catch(() => null),
  );
  if (
    !collection.success ||
    !collection.data.complete ||
    collection.data.items.some(
      (item) => item.projectId !== projectId || item.sourceIntakeId !== sourceIntakeId,
    )
  ) {
    return failure(502, 'UPSTREAM_CONTRACT_ERROR', 'The source lineage response was invalid.');
  }
  const artifact = collection.data.items.find(
    (item) => item.sourceIntakeId === sourceIntakeId,
  )?.artifact;
  if (!artifact) return failure(404, 'NOT_FOUND', 'A successful canonical source is required.');
  if (
    artifact.id !== command.canonicalSourceArtifactId ||
    artifact.documentRevision.version !== command.expectedDocumentVersion
  ) {
    return failure(409, 'VERSION_CONFLICT', 'The controlled revision changed. Reload its status.');
  }
  const revision = artifact.documentRevision;
  const expectedState = { REVIEW: 'DRAFT', RELEASE: 'APPROVED', EXTRACT: 'RELEASED' }[
    command.action
  ];
  // RELEASE replays must reach the authoritative idempotency check even after release.
  if (
    revision.state !== expectedState &&
    !(command.action === 'RELEASE' && revision.state === 'RELEASED')
  ) {
    return failure(409, 'INVALID_STATE', 'Reload the revision before this workflow action.');
  }
  let path: string;
  let body: unknown;
  if (command.action === 'REVIEW') {
    path = '/document-reviews';
    body = CreateDocumentReviewRequestSchema.parse({
      documentRevisionId: revision.id,
      mode: 'ROLE_BASED',
      assignments: [{ sequence: 1, roleKey: 'QUALITY_ENGINEER' }],
    });
  } else if (command.action === 'RELEASE') {
    path = sourceIntakePath(
      projectId,
      `/canonicalizations/${encodeURIComponent(sourceIntakeId)}/release`,
    );
    body = { canonicalSourceArtifactId: artifact.id, expectedDocumentVersion: revision.version };
  } else {
    path = '/tailoring/extraction-runs';
    body = RequestExtractionRunSchema.parse({
      documentRevisionId: revision.id,
      canonicalSourceArtifactId: artifact.id,
      rulePack: command.rulePack,
    });
  }
  const response = await proxySourceIntake(request, path, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', 'idempotency-key': key.data },
    body: JSON.stringify(body),
  });
  if (!response.ok) return upstreamFailure(response);
  const result: unknown = await response.json().catch(() => null);
  let nextPath: string | null = null;
  if (command.action === 'REVIEW') {
    const review = DocumentReviewSchema.safeParse(result);
    if (
      !review.success ||
      review.data.documentRevisionId !== revision.id ||
      review.data.targetDocumentVersion !== revision.version
    )
      return invalidResponse();
    nextPath = `/document-reviews#review-${review.data.id}`;
  } else if (command.action === 'EXTRACT') {
    const run = ExtractionRunWithCandidatesSchema.safeParse(result);
    if (
      !run.success ||
      run.data.documentRevisionId !== revision.id ||
      run.data.canonicalSourceArtifactId !== artifact.id ||
      run.data.originalSourceFileSha256 !== artifact.originalSourceFileSha256 ||
      run.data.canonicalContentSha256 !== artifact.canonicalContentSha256
    )
      return invalidResponse();
    nextPath = `/extraction-runs/${run.data.id}`;
  } else {
    const released = SourceCanonicalizationResultSchema.safeParse(result);
    if (
      !released.success ||
      released.data.attempt.projectId !== projectId ||
      released.data.attempt.sourceIntakeId !== sourceIntakeId ||
      released.data.attempt.artifact?.id !== artifact.id ||
      released.data.attempt.artifact.documentRevision.state !== 'RELEASED'
    )
      return invalidResponse();
  }
  return Response.json({ nextPath }, { headers });
}

function failure(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status, headers });
}

function invalidResponse(): Response {
  return failure(
    502,
    'UPSTREAM_CONTRACT_ERROR',
    'The workflow result is unknown. Reload before retrying.',
  );
}

async function upstreamFailure(response: Response): Promise<Response> {
  const value: unknown = await response.json().catch(() => null);
  const record = value && typeof value === 'object' ? value : null;
  const code =
    record && 'code' in record && typeof record.code === 'string' && record.code.length <= 100
      ? record.code
      : 'UPSTREAM_ERROR';
  const message =
    record &&
    'message' in record &&
    typeof record.message === 'string' &&
    record.message.length <= 500
      ? record.message
      : 'The workflow action could not be confirmed. Reload before retrying.';
  return failure(response.status, code, message);
}
