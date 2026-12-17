// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  TraceabilityReportArtifactFormatSchema,
  TraceabilityReportIdSchema,
  type TraceabilityReportArtifactFormat,
} from '@forgeops/shared';

import {
  fetchTraceabilityReportArtifact,
  ForgeOpsApiError,
} from '../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../lib/session';

function fallbackContentType(format: TraceabilityReportArtifactFormat): string {
  switch (format) {
    case 'CSV':
      return 'text/csv; charset=utf-8';
    case 'XLSX':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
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
 * forwards only validated traceability artifact selectors and returns the
 * API's exact stored bytes without parsing or regenerating them.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ reportId: string; format: string }> },
): Promise<Response> {
  const params = await context.params;
  const reportId = TraceabilityReportIdSchema.safeParse(params.reportId);
  const format = TraceabilityReportArtifactFormatSchema.safeParse(
    String(params.format).toUpperCase(),
  );

  if (!reportId.success || !format.success) {
    return Response.json(
      { code: 'BAD_REQUEST', message: 'The traceability artifact selector is not valid.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }

  try {
    const artifact = await withSession((sessionToken) =>
      fetchTraceabilityReportArtifact(sessionToken, reportId.data, format.data),
    );

    return new Response(bodyFromExactBytes(artifact.content), {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition':
          artifact.contentDisposition ??
          `attachment; filename="forgeops-traceability-${reportId.data}.${format.data.toLowerCase()}"`,
        'content-type': artifact.contentType ?? fallbackContentType(format.data),
      },
    });
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return errorResponse(error);
    }

    throw error;
  }
}
