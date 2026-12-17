// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MatrixRevisionArtifactPathSchema,
  type MatrixRevisionArtifactFormat,
} from '@forgeops/shared';

import { fetchMatrixRevisionArtifact, ForgeOpsApiError } from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';

function fallbackContentType(format: MatrixRevisionArtifactFormat): string {
  switch (format) {
    case 'CSV':
      return 'text/csv; charset=utf-8';
    case 'XLSX':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'DOCX':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
}

function errorResponse(error: ForgeOpsApiError): Response {
  return Response.json(
    { code: error.code, message: error.message },
    { status: error.status, headers: { 'cache-control': 'no-store' } },
  );
}

function bodyFromExactBytes(content: Uint8Array): ArrayBuffer {
  const body = new Uint8Array(content.byteLength);
  body.set(content);

  return body.buffer;
}

/**
 * Browser downloads need the web-origin session cookie. This narrow proxy
 * forwards only validated artifact selectors and returns the API's exact
 * stored bytes without parsing or regenerating them.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ matrixRevisionId: string; format: string }> },
): Promise<Response> {
  const selector = MatrixRevisionArtifactPathSchema.safeParse(await context.params);

  if (!selector.success) {
    return Response.json(
      { code: 'BAD_REQUEST', message: 'The matrix revision artifact selector is not valid.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }

  try {
    const artifact = await withSession((sessionToken) =>
      fetchMatrixRevisionArtifact(
        sessionToken,
        selector.data.matrixRevisionId,
        selector.data.format,
      ),
    );

    return new Response(bodyFromExactBytes(artifact.content), {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition':
          artifact.contentDisposition ??
          `attachment; filename="forgeops-matrix-revision-${selector.data.matrixRevisionId}.${selector.data.format.toLowerCase()}"`,
        'content-type': artifact.contentType ?? fallbackContentType(selector.data.format),
      },
    });
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return errorResponse(error);
    }

    throw error;
  }
}
