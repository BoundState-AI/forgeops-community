// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
const MAX_SOURCE_INTAKE_METADATA_BYTES = 16 * 1024;

export async function readBoundedSourceIntakeMetadata(
  request: Request,
): Promise<string | Response> {
  const declared = request.headers.get('content-length');
  if (
    declared &&
    (!/^[0-9]+$/u.test(declared) || Number(declared) > MAX_SOURCE_INTAKE_METADATA_BYTES)
  )
    return metadataTooLarge();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    byteLength += result.value.byteLength;
    if (byteLength > MAX_SOURCE_INTAKE_METADATA_BYTES) {
      await reader.cancel();
      return metadataTooLarge();
    }
    chunks.push(result.value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return Response.json(
      { code: 'INVALID_ENCODING', message: 'Source-intake metadata must be UTF-8 JSON.' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }
}

function metadataTooLarge(): Response {
  return Response.json(
    { code: 'PAYLOAD_TOO_LARGE', message: 'Source-intake metadata exceeds 16 KiB.' },
    { status: 413, headers: { 'cache-control': 'no-store' } },
  );
}
