// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Authenticated same-origin download for an issued MES5 as-built artifact.
 * The browser never receives the API-origin session cookie; this route forwards
 * the server-held session and returns the exact issued bytes.
 */

import { Buffer } from 'node:buffer';

import { fetchMesAsBuiltArtifact } from '../../../../../../lib/mes-api';
import { requireSessionToken } from '../../../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ artifactId: string }> },
) {
  const sessionToken = await requireSessionToken();
  const { artifactId } = await params;
  const artifact = await fetchMesAsBuiltArtifact(sessionToken, artifactId);
  const filename = `mes5-as-built-${artifact.travelerInstanceId}-${artifact.contentSha256.slice(0, 12)}.json`;

  return new Response(Buffer.from(artifact.content, 'base64'), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
      'x-forgeops-artifact-digest': artifact.contentSha256,
    },
  });
}
