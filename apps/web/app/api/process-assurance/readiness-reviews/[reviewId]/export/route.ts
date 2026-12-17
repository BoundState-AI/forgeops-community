// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProcessAssuranceReadinessArtifactParamsSchema } from '@forgeops/shared';

import {
  fetchProcessAssuranceReadinessArtifact,
  ForgeOpsApiError,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';

export async function GET(
  _request: Request,
  context: { params: Promise<{ reviewId: string }> },
): Promise<Response> {
  const parsed = ProcessAssuranceReadinessArtifactParamsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return Response.json(
      { code: 'BAD_REQUEST', message: 'The readiness review selector is invalid.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }
  try {
    const artifact = await withSession((token) =>
      fetchProcessAssuranceReadinessArtifact(token, parsed.data.reviewId),
    );
    const exact = new Uint8Array(artifact.content.byteLength);
    exact.set(artifact.content);
    return new Response(exact.buffer, {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition':
          artifact.contentDisposition ??
          `attachment; filename="readiness-go-${parsed.data.reviewId}.json"`,
        'content-type': artifact.contentType ?? 'application/json; charset=utf-8',
      },
    });
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return Response.json(
        { code: error.code, message: error.message },
        { status: error.status, headers: { 'cache-control': 'no-store' } },
      );
    }
    throw error;
  }
}
