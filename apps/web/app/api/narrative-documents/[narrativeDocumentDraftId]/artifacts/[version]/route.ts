// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { NarrativeDocumentArtifactPathSchema, NarrativeDocumentKindSchema } from '@forgeops/shared';

import {
  fetchNarrativeDocumentArtifact,
  ForgeOpsApiError,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';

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
 * The rendered narrative document is a stored artifact. Keep its binary
 * download on the web origin so authorization flows through the authenticated
 * session. The optional kind query parameter only names the fallback file.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ narrativeDocumentDraftId: string; version: string }> },
): Promise<Response> {
  const selector = NarrativeDocumentArtifactPathSchema.safeParse(await context.params);

  if (!selector.success) {
    return Response.json(
      { code: 'BAD_REQUEST', message: 'The narrative document artifact selector is not valid.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }

  const kind = NarrativeDocumentKindSchema.safeParse(new URL(request.url).searchParams.get('kind'));
  const kindSlug = kind.success
    ? kind.data.toLowerCase().replaceAll('_', '-')
    : 'narrative-document';

  try {
    const artifact = await withSession((sessionToken) =>
      fetchNarrativeDocumentArtifact(
        sessionToken,
        selector.data.narrativeDocumentDraftId,
        selector.data.version,
      ),
    );

    return new Response(bodyFromExactBytes(artifact.content), {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition':
          artifact.contentDisposition ??
          `attachment; filename="forgeops-${kindSlug}-${selector.data.narrativeDocumentDraftId}-v${selector.data.version}.docx"`,
        'content-type':
          artifact.contentType ??
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    });
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return errorResponse(error);
    }

    throw error;
  }
}
