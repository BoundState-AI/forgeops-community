// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PdfJsNativeSourceParser } from './pdfjs-source-parser';
import { SourceParserRegistry } from './source-canonicalization';

function pdf(streams: readonly string[]): Uint8Array {
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${streams.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count ${streams.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  streams.forEach((content, i) =>
    bodies.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    ),
  );
  let text = '%PDF-1.7\n';
  const offsets: number[] = [];
  bodies.forEach((body, i) => {
    offsets.push(Buffer.byteLength(text));
    text += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(text));
}

async function canonicalize(bytes: Uint8Array, expectedPageCount: number) {
  return new SourceParserRegistry([new PdfJsNativeSourceParser()]).canonicalize({
    bytes,
    extension: 'pdf',
    mediaType: 'application/pdf',
    expectedByteLength: bytes.byteLength,
    expectedSha256: createHash('sha256').update(bytes).digest('hex'),
    expectedPageCount,
  });
}

describe('TAIL-02: native PDF uses the actual isolated pinned engine', () => {
  it('replays deterministic exact text and accounts for a proven blank page', async () => {
    const bytes = pdf([
      'BT /F1 12 Tf 72 720 Td (Synthetic requirement shall be traced.) Tj ET',
      '',
    ]);
    const first = await canonicalize(bytes, 2);
    const second = await canonicalize(bytes, 2);
    expect(first).toEqual(second);
    expect(first.canonicalText).toContain('Synthetic requirement shall be traced.');
    expect(first.accounting).toHaveLength(2);
    expect(first.accounting[1]).toMatchObject({
      state: 'EMPTY_CONFIRMED',
      confirmation: expect.stringContaining('pdfjs-operators'),
    });
    const span = first.sourceMap[0];
    if (!span) throw new Error('The native synthetic text requires a source-map span.');
    expect(
      new TextDecoder().decode(
        first.canonicalBytes.slice(span.canonicalByteStart, span.canonicalByteEnd),
      ),
    ).toBe('Synthetic requirement shall be traced.');
  }, 30_000);

  it('quarantines visible vectors requiring OCR and rejects missing page accounting', async () => {
    await expect(canonicalize(pdf(['10 10 40 40 re f']), 1)).rejects.toMatchObject({
      code: 'OCR_UNAVAILABLE',
    });
    await expect(
      canonicalize(pdf(['BT /F1 12 Tf 72 720 Td (Synthetic.) Tj ET']), 2),
    ).rejects.toMatchObject({ code: 'INCOMPLETE_ACCOUNTING' });
  }, 30_000);

  it('rejects ambiguous multiple columns, hidden text, and malformed PDF bytes', async () => {
    await expect(
      canonicalize(
        pdf(['BT /F1 12 Tf 72 720 Td (Column one.) Tj 270 0 Td (Column two.) Tj ET']),
        1,
      ),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
    await expect(
      canonicalize(pdf(['BT /F1 12 Tf 3 Tr 72 720 Td (Hidden.) Tj ET']), 1),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
    await expect(
      canonicalize(new Uint8Array(Buffer.from('%PDF-corrupt')), 1),
    ).rejects.toMatchObject({ code: 'CORRUPT_SOURCE' });
  }, 30_000);
});
