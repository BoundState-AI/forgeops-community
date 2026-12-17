// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProcessAssuranceQualificationArtifactParamsSchema } from '@forgeops/shared';

import {
  fetchProcessAssuranceQualificationArtifact,
  ForgeOpsApiError,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';

export async function GET(
  _request: Request,
  context: { params: Promise<{ packageId: string }> },
): Promise<Response> {
  const parsed = ProcessAssuranceQualificationArtifactParamsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return Response.json(
      { code: 'BAD_REQUEST', message: 'The qualification package selector is invalid.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }
  try {
    const artifact = await withSession((token) =>
      fetchProcessAssuranceQualificationArtifact(token, parsed.data.packageId),
    );
    const exact = new Uint8Array(artifact.content.byteLength);
    exact.set(artifact.content);
    return new Response(exact.buffer, {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition':
          artifact.contentDisposition ??
          `attachment; filename="qualification-claim-${parsed.data.packageId}.json"`,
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
