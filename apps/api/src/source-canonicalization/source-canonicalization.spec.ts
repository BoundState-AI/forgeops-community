// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { deflateSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { DocxSourceParser } from './docx-source-parser';
import {
  PdfSourceParser,
  type NativePdfTextExtractor,
  type PdfOcrExtractor,
} from './pdf-source-parser';
import {
  SourceCanonicalizationError,
  type CanonicalizeAcceptedSourceRequest,
  type SourceParser,
} from './source-canonicalization.contract';
import { canonicalSpanText, SourceParserRegistry } from './source-canonicalization';
import {
  CsvSourceParser,
  JsonSourceParser,
  MarkdownSourceParser,
  PlainTextSourceParser,
} from './text-structured-source-parsers';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function request(
  text: string,
  extension: CanonicalizeAcceptedSourceRequest['extension'],
  mediaType: CanonicalizeAcceptedSourceRequest['mediaType'],
): CanonicalizeAcceptedSourceRequest {
  const bytes = Buffer.from(text, 'utf8');
  return {
    bytes,
    extension,
    mediaType,
    expectedByteLength: bytes.byteLength,
    expectedSha256: sha256(bytes),
    expectedPageCount: null,
  };
}

const structuredRegistry = new SourceParserRegistry([
  new PlainTextSourceParser(),
  new MarkdownSourceParser(),
  new CsvSourceParser(),
  new JsonSourceParser(),
]);

describe('TAIL-02 text and structured canonicalization', () => {
  it('normalizes UTF-8 deterministically and re-derives every mapped span', async () => {
    const source = request('Cafe\u0301\r\ncontrolled', 'txt', 'text/plain');
    const first = await structuredRegistry.canonicalize(source);
    const replay = await structuredRegistry.canonicalize(source);

    expect(first.canonicalText).toBe('Café\ncontrolled');
    expect(first.canonicalContentSha256).toBe(replay.canonicalContentSha256);
    expect(first.canonicalBytes).toEqual(replay.canonicalBytes);
    expect(first.accounting).toEqual([
      { ordinal: 0, label: 'line:1', state: 'TEXT', partCount: 1 },
      { ordinal: 1, label: 'line:2', state: 'TEXT', partCount: 1 },
    ]);
    expect(first.sourceMap.map((span) => canonicalSpanText(first, span))).toEqual([
      'Café',
      'controlled',
    ]);
  });

  it('preserves Markdown block and heading-path provenance with deterministic replay', async () => {
    const source = request(
      '# Scope\n- Fixture\n\n## Evidence\nTable | value',
      'md',
      'text/markdown',
    );
    const result = await structuredRegistry.canonicalize(source);
    const replay = await structuredRegistry.canonicalize(source);
    expect(result.canonicalText).toContain('# Scope\n- Fixture');
    expect(result.canonicalBytes).toEqual(replay.canonicalBytes);
    expect(result.canonicalContentSha256).toBe(replay.canonicalContentSha256);
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      '# Scope',
      '- Fixture',
      '## Evidence',
      'Table | value',
    ]);
    expect(result.sourceMap.map((span) => span.locator)).toEqual([
      { kind: 'MARKDOWN', line: 1, block: 'HEADING', headingPath: ['Scope'] },
      { kind: 'MARKDOWN', line: 2, block: 'LIST_ITEM', headingPath: ['Scope'] },
      {
        kind: 'MARKDOWN',
        line: 4,
        block: 'HEADING',
        headingPath: ['Scope', 'Evidence'],
      },
      {
        kind: 'MARKDOWN',
        line: 5,
        block: 'PARAGRAPH',
        headingPath: ['Scope', 'Evidence'],
      },
    ]);

    const startsAtLevelTwo = await structuredRegistry.canonicalize(
      request('## Evidence\nVerified record', 'md', 'text/markdown'),
    );
    expect(startsAtLevelTwo.sourceMap[0]?.locator).toMatchObject({
      headingPath: ['Evidence'],
    });
  });

  it('canonicalizes quoted CSV with row/column locators and rejects ambiguous rows', async () => {
    const source = request('name,value\nfixture,"one, two"', 'csv', 'text/csv');
    const result = await structuredRegistry.canonicalize(source);
    const replay = await structuredRegistry.canonicalize(source);
    expect(result.canonicalText).toBe('name\tvalue\nfixture\tone, two');
    expect(result.canonicalContentSha256).toBe(replay.canonicalContentSha256);
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      'name',
      'value',
      'fixture',
      'one, two',
    ]);
    expect(result.sourceMap.at(-1)?.locator).toEqual({ kind: 'CSV', row: 2, column: 2 });

    await expect(
      structuredRegistry.canonicalize(request('a,b\n1', 'csv', 'text/csv')),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
    await expect(
      structuredRegistry.canonicalize(request('a,b\n1,bare"quote', 'csv', 'text/csv')),
    ).rejects.toMatchObject({ code: 'CORRUPT_SOURCE' });
  });

  it('sorts JSON object keys, retains array order, and rejects duplicate keys and lone surrogates', async () => {
    const source = request('{"z":2,"a":{"items":[true,"x"]}}', 'json', 'application/json');
    const result = await structuredRegistry.canonicalize(source);
    const replay = await structuredRegistry.canonicalize(source);
    expect(result.canonicalText).toBe('/a/items/0\ttrue\n/a/items/1\t"x"\n/z\t2');
    expect(result.canonicalBytes).toEqual(replay.canonicalBytes);
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      '/a/items/0',
      'true',
      '/a/items/1',
      '"x"',
      '/z',
      '2',
    ]);
    expect(result.sourceMap.some((span) => span.locator.kind === 'JSON')).toBe(true);

    await expect(
      structuredRegistry.canonicalize(request('{"scope":1,"scope":2}', 'json', 'application/json')),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
    await expect(
      structuredRegistry.canonicalize(request('{"marker":"\\uD800"}', 'json', 'application/json')),
    ).rejects.toMatchObject({ code: 'CORRUPT_SOURCE' });
    await expect(
      structuredRegistry.canonicalize(request('{"marker":"\\uDC00"}', 'json', 'application/json')),
    ).rejects.toMatchObject({ code: 'CORRUPT_SOURCE' });
  });

  it('fails closed on size, digest, UTF-8, media, and parser-claim mismatches', async () => {
    const valid = request('controlled', 'txt', 'text/plain');
    await expect(
      structuredRegistry.canonicalize({
        ...valid,
        expectedByteLength: valid.expectedByteLength + 1,
      }),
    ).rejects.toMatchObject({ code: 'SOURCE_SIZE_MISMATCH' });
    await expect(
      structuredRegistry.canonicalize({ ...valid, expectedSha256: '0'.repeat(64) }),
    ).rejects.toMatchObject({ code: 'SOURCE_DIGEST_MISMATCH' });
    await expect(
      structuredRegistry.canonicalize({
        ...valid,
        bytes: Buffer.from([0xc3, 0x28]),
        expectedByteLength: 2,
        expectedSha256: sha256(Buffer.from([0xc3, 0x28])),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_UTF8' });
    await expect(
      structuredRegistry.canonicalize({ ...valid, extension: 'pdf', mediaType: 'application/pdf' }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA' });

    const falseIdentity: SourceParser = {
      parserId: 'registered',
      parserVersion: '1',
      extensions: ['txt'],
      mediaTypes: ['text/plain'],
      parse: () => ({
        parserId: 'substituted',
        parserVersion: '1',
        accountingKind: 'LINE',
        units: [
          {
            ordinal: 0,
            label: 'line:1',
            kind: 'LINE',
            state: 'TEXT',
            parts: [{ text: 'controlled', locator: { kind: 'TEXT', line: 1 } }],
            partSeparator: '',
          },
        ],
        ocrDisposition: 'NOT_APPLICABLE',
        ocrProvenance: null,
      }),
    };
    await expect(
      new SourceParserRegistry([falseIdentity]).canonicalize(valid),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
  });
});

function pdfRequest(bytes: Uint8Array, pageCount: number): CanonicalizeAcceptedSourceRequest {
  return {
    bytes,
    extension: 'pdf',
    mediaType: 'application/pdf',
    expectedByteLength: bytes.byteLength,
    expectedSha256: sha256(bytes),
    expectedPageCount: pageCount,
  };
}

const syntheticPdf = Buffer.from('%PDF-1.7 synthetic TAIL-02 fixture', 'utf8');

describe('TAIL-02 PDF and OCR composition', () => {
  it('accounts for native pages, exact bounding boxes, blank pages, and replay', async () => {
    const mutableBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.1 };
    const native: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => ({
        encrypted: false,
        pageCount: 3,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: null,
            readingOrderTrustworthy: true,
            fragments: [
              {
                text: 'first',
                readingOrder: 0,
                boundingBox: mutableBox,
              },
              {
                text: 'second',
                readingOrder: 1,
                boundingBox: { x: 0.45, y: 0.2, width: 0.35, height: 0.1 },
              },
            ],
          },
          {
            pageNumber: 2,
            requiresOcr: false,
            blankConfirmation: {
              detectorId: 'synthetic-blank-detector',
              detectorVersion: '2',
              textObjectCount: 0,
              rasterObjectCount: 0,
              visibleVectorObjectCount: 0,
            },
            readingOrderTrustworthy: true,
            fragments: [],
          },
          {
            pageNumber: 3,
            requiresOcr: false,
            blankConfirmation: null,
            readingOrderTrustworthy: true,
            fragments: [
              {
                text: 'third',
                readingOrder: 0,
                boundingBox: { x: 0.1, y: 0.4, width: 0.3, height: 0.1 },
              },
            ],
          },
        ],
      }),
    };
    const input = pdfRequest(syntheticPdf, 3);
    const registry = new SourceParserRegistry([new PdfSourceParser(native, null)]);
    const result = await registry.canonicalize(input);
    const replay = await registry.canonicalize(input);
    mutableBox.x = 99;
    expect(result.canonicalText).toBe('first\nsecond\n\nthird');
    expect(result.canonicalBytes).toEqual(replay.canonicalBytes);
    expect(result.accounting).toEqual([
      { ordinal: 0, label: 'page:1', state: 'TEXT', partCount: 2 },
      {
        ordinal: 1,
        label: 'page:2',
        state: 'EMPTY_CONFIRMED',
        partCount: 0,
        confirmation: 'pdf-blank:synthetic-blank-detector@2;text=0,raster=0,vector=0',
      },
      { ordinal: 2, label: 'page:3', state: 'TEXT', partCount: 1 },
    ]);
    expect(result.ocrDisposition).toBe('NONE');
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      'first',
      'second',
      'third',
    ]);
    expect(result.sourceMap[0]?.locator).toEqual({
      kind: 'PDF',
      page: 1,
      method: 'NATIVE',
      boundingBox: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 },
    });
  });

  it('uses page-scoped versioned OCR with deterministic replay and refuses malformed OCR', async () => {
    const native: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => ({
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: true,
            blankConfirmation: null,
            readingOrderTrustworthy: false,
            fragments: [],
          },
        ],
      }),
    };
    const ocrBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    const ocr: PdfOcrExtractor = {
      extractorId: 'synthetic-ocr',
      extractorVersion: '3',
      minimumAcceptedConfidence: 0.8,
      recognizePage: ({ pageNumber }) => ({
        pageNumber,
        confidence: 0.95,
        fragments: [{ text: 'scanned evidence', readingOrder: 0, boundingBox: ocrBox }],
      }),
    };
    const input = pdfRequest(syntheticPdf, 1);
    const registry = new SourceParserRegistry([new PdfSourceParser(native, ocr)]);
    const result = await registry.canonicalize(input);
    const replay = await registry.canonicalize(input);
    ocrBox.width = 0;
    expect(result.canonicalText).toBe('scanned evidence');
    expect(result.canonicalContentSha256).toBe(replay.canonicalContentSha256);
    expect(result.ocrDisposition).toBe('OCR_APPLIED');
    expect(result.ocrProvenance).toBe('synthetic-ocr@3;pages=1');
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      'scanned evidence',
    ]);
    expect(result.sourceMap[0]?.locator).toEqual({
      kind: 'PDF',
      page: 1,
      method: 'OCR',
      boundingBox: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
    });

    await expect(
      new SourceParserRegistry([new PdfSourceParser(native, null)]).canonicalize(
        pdfRequest(syntheticPdf, 1),
      ),
    ).rejects.toMatchObject({ code: 'OCR_UNAVAILABLE' });
    await expect(
      new SourceParserRegistry([
        new PdfSourceParser(native, {
          ...ocr,
          recognizePage: () => ({ pageNumber: 1, confidence: 0.2, fragments: [] }),
        }),
      ]).canonicalize(pdfRequest(syntheticPdf, 1)),
    ).rejects.toMatchObject({ code: 'OCR_UNCERTAIN' });
    await expect(
      new SourceParserRegistry([
        new PdfSourceParser(native, {
          ...ocr,
          recognizePage: () => ({
            pageNumber: 9,
            confidence: 0.99,
            fragments: [{ text: 'wrong page', readingOrder: 0, boundingBox: null }],
          }),
        }),
      ]).canonicalize(pdfRequest(syntheticPdf, 1)),
    ).rejects.toMatchObject({ code: 'OCR_UNCERTAIN' });
    await expect(
      new SourceParserRegistry([
        new PdfSourceParser(native, {
          ...ocr,
          recognizePage: () => ({
            pageNumber: 1,
            confidence: 0.99,
            fragments: [
              { text: 'a', readingOrder: 0, boundingBox: null },
              { text: 'b', readingOrder: 0, boundingBox: null },
            ],
          }),
        }),
      ]).canonicalize(pdfRequest(syntheticPdf, 1)),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
    await expect(
      new SourceParserRegistry([
        new PdfSourceParser(native, {
          ...ocr,
          recognizePage: () => ({
            pageNumber: 1,
            confidence: 0.99,
            fragments: [
              {
                text: 'bad-geometry',
                readingOrder: 0,
                boundingBox: { x: 0, y: 0, width: Number.NaN, height: 1 },
              },
            ],
          }),
        }),
      ]).canonicalize(pdfRequest(syntheticPdf, 1)),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_SOURCE' });
  });

  it.each([
    {
      label: 'encrypted',
      extraction: { encrypted: true, pageCount: 1, pages: [] },
      code: 'ENCRYPTED_SOURCE',
    },
    {
      label: 'missing page',
      extraction: { encrypted: false, pageCount: 2, pages: [] },
      code: 'INCOMPLETE_ACCOUNTING',
    },
    {
      label: 'untrustworthy native order',
      extraction: {
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: null,
            readingOrderTrustworthy: false,
            fragments: [
              {
                text: 'drift',
                readingOrder: 0,
                boundingBox: { x: 1, y: 1, width: 1, height: 1 },
              },
            ],
          },
        ],
      },
      code: 'AMBIGUOUS_SOURCE',
    },
    {
      label: 'unconfirmed blank page',
      extraction: {
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: null,
            readingOrderTrustworthy: true,
            fragments: [],
          },
        ],
      },
      code: 'OCR_REQUIRED',
    },
    {
      label: 'missing native geometry',
      extraction: {
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: null,
            readingOrderTrustworthy: true,
            fragments: [{ text: 'unlocated', readingOrder: 0, boundingBox: null }],
          },
        ],
      },
      code: 'AMBIGUOUS_SOURCE',
    },
    {
      label: 'inconsistent blank confirmation',
      extraction: {
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: {
              detectorId: 'synthetic-blank-detector',
              detectorVersion: '2',
              textObjectCount: 0,
              rasterObjectCount: 0,
              visibleVectorObjectCount: 0,
            },
            readingOrderTrustworthy: true,
            fragments: [
              {
                text: 'unexpected',
                readingOrder: 0,
                boundingBox: { x: 1, y: 1, width: 1, height: 1 },
              },
            ],
          },
        ],
      },
      code: 'AMBIGUOUS_SOURCE',
    },
    {
      label: 'blank confirmation with raster content',
      extraction: {
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: false,
            blankConfirmation: {
              detectorId: 'synthetic-blank-detector',
              detectorVersion: '2',
              textObjectCount: 0,
              rasterObjectCount: 1,
              visibleVectorObjectCount: 0,
            },
            readingOrderTrustworthy: true,
            fragments: [],
          },
        ],
      },
      code: 'AMBIGUOUS_SOURCE',
    },
  ])('rejects $label PDF extraction', async ({ extraction, code }) => {
    const native: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => extraction,
    };
    await expect(
      new SourceParserRegistry([new PdfSourceParser(native, null)]).canonicalize(
        pdfRequest(syntheticPdf, extraction.pageCount),
      ),
    ).rejects.toMatchObject({ code });
  });

  it('fails closed on injected extractor faults without leaking private paths', async () => {
    const privatePath = 'C:\\synthetic-controlled\\fixture\\secret.pdf';
    const nativeFault: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => {
        throw new Error(`ENOENT open '${privatePath}'`);
      },
    };
    await expect(
      new SourceParserRegistry([new PdfSourceParser(nativeFault, null)]).canonicalize(
        pdfRequest(syntheticPdf, 1),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({
        name: 'SourceCanonicalizationError',
        code: 'CORRUPT_SOURCE',
      });
      expect(String((error as Error).message)).not.toContain(privatePath);
      expect(String((error as Error).message)).not.toMatch(/synthetic-controlled|fixture|secret/i);
      return true;
    });

    const typedNativeFault: NativePdfTextExtractor = {
      ...nativeFault,
      extract: () => {
        throw new SourceCanonicalizationError('ENCRYPTED_SOURCE', privatePath);
      },
    };
    await expect(
      new SourceParserRegistry([new PdfSourceParser(typedNativeFault, null)]).canonicalize(
        pdfRequest(syntheticPdf, 1),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({ code: 'ENCRYPTED_SOURCE' });
      expect(String((error as Error).message)).not.toContain(privatePath);
      return true;
    });

    const native: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => ({
        encrypted: false,
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            requiresOcr: true,
            blankConfirmation: null,
            readingOrderTrustworthy: false,
            fragments: [],
          },
        ],
      }),
    };
    const ocrFault: PdfOcrExtractor = {
      extractorId: 'synthetic-ocr',
      extractorVersion: '3',
      minimumAcceptedConfidence: 0.8,
      recognizePage: () => {
        throw new Error(`OCR adapter failed for ${privatePath}`);
      },
    };
    await expect(
      new SourceParserRegistry([new PdfSourceParser(native, ocrFault)]).canonicalize(
        pdfRequest(syntheticPdf, 1),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({
        name: 'SourceCanonicalizationError',
        code: 'OCR_UNAVAILABLE',
      });
      expect(String((error as Error).message)).not.toContain(privatePath);
      expect(String((error as Error).message)).not.toMatch(/synthetic-controlled|fixture|secret/i);
      return true;
    });

    const typedOcrFault: PdfOcrExtractor = {
      ...ocrFault,
      recognizePage: () => {
        throw new SourceCanonicalizationError('OCR_UNCERTAIN', privatePath);
      },
    };
    await expect(
      new SourceParserRegistry([new PdfSourceParser(native, typedOcrFault)]).canonicalize(
        pdfRequest(syntheticPdf, 1),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({ code: 'OCR_UNCERTAIN' });
      expect(String((error as Error).message)).not.toContain(privatePath);
      return true;
    });
  });

  it('rejects unpinned adapter identities and invalid OCR confidence policies', () => {
    const native: NativePdfTextExtractor = {
      extractorId: 'synthetic-native',
      extractorVersion: '7',
      extract: () => ({ encrypted: false, pageCount: 0, pages: [] }),
    };
    expect(
      () =>
        new PdfSourceParser(
          { ...native, extractorId: 'C:\\synthetic-controlled\\native-parser' },
          null,
        ),
    ).toThrowError(SourceCanonicalizationError);
    expect(
      () =>
        new PdfSourceParser(native, {
          extractorId: 'synthetic-ocr',
          extractorVersion: '3',
          minimumAcceptedConfidence: 1.1,
          recognizePage: () => ({ pageNumber: 1, confidence: 1, fragments: [] }),
        }),
    ).toThrowError(SourceCanonicalizationError);
  });
});

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const RELATIONSHIPS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipEntries(
  entries: readonly {
    name: string;
    data: Uint8Array;
    originalSize?: number;
    compressedData?: Uint8Array;
    compressionMethod?: 0 | 8;
  }[],
): Uint8Array {
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const checksum = crc32(entry.data);
    const originalSize = entry.originalSize ?? entry.data.byteLength;
    const payload = entry.compressedData ?? entry.data;
    const compressionMethod = entry.compressionMethod ?? 0;
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(compressionMethod, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(payload.byteLength, 18);
    local.writeUInt32LE(originalSize, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);
    localChunks.push(local, payload);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(compressionMethod, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(payload.byteLength, 20);
    central.writeUInt32LE(originalSize, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centralChunks.push(central);
    offset += local.byteLength + payload.byteLength;
  }
  const centralDirectory = Buffer.concat(centralChunks.map((chunk) => Buffer.from(chunk)));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.byteLength, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localChunks.map((chunk) => Buffer.from(chunk)), centralDirectory, end]);
}

function docx(documentXml: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync(
    {
      '[Content_Types].xml': Buffer.from(CONTENT_TYPES_XML),
      '_rels/.rels': Buffer.from(RELATIONSHIPS_XML),
      'word/document.xml': Buffer.from(documentXml),
      ...extra,
    },
    { level: 6 },
  );
}

function docxRequest(bytes: Uint8Array): CanonicalizeAcceptedSourceRequest {
  return {
    bytes,
    extension: 'docx',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    expectedByteLength: bytes.byteLength,
    expectedSha256: sha256(bytes),
    expectedPageCount: null,
  };
}

describe('TAIL-02 DOCX canonicalization', () => {
  it('preserves headings, lists, table cells, merged-cell metadata, and deterministic replay', async () => {
    const documentXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Scope</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Install fixture</w:t></w:r></w:p>
    <w:tbl><w:tr>
      <w:tc><w:tcPr><w:gridSpan w:val = "2"/><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>
      <w:tc><w:p><w:r><w:t>B &amp; C</w:t></w:r></w:p></w:tc>
    </w:tr></w:tbl>
  </w:body>
</w:document>`;
    const bytes = docx(documentXml, { 'word/': Buffer.alloc(0) });
    const input = docxRequest(bytes);
    const registry = new SourceParserRegistry([new DocxSourceParser()]);
    const result = await registry.canonicalize(input);
    const replay = await registry.canonicalize(input);
    expect(result.canonicalText).toBe('Scope\nInstall fixture\nA\tB & C');
    expect(result.canonicalBytes).toEqual(replay.canonicalBytes);
    expect(result.canonicalContentSha256).toBe(replay.canonicalContentSha256);
    expect(result.accounting).toHaveLength(3);
    expect(result.sourceMap.map((span) => canonicalSpanText(result, span))).toEqual([
      'Scope',
      'Install fixture',
      'A',
      'B & C',
    ]);
    expect(result.sourceMap.map((span) => span.locator)).toEqual([
      {
        kind: 'DOCX',
        block: 1,
        blockKind: 'HEADING',
        section: 'Scope',
        table: null,
        row: null,
        column: null,
        columnSpan: null,
        verticalMerge: 'NONE',
      },
      {
        kind: 'DOCX',
        block: 2,
        blockKind: 'LIST_ITEM',
        section: 'Scope',
        table: null,
        row: null,
        column: null,
        columnSpan: null,
        verticalMerge: 'NONE',
      },
      {
        kind: 'DOCX',
        block: 3,
        blockKind: 'TABLE_CELL',
        section: 'Scope',
        table: 1,
        row: 1,
        column: 1,
        columnSpan: 2,
        verticalMerge: 'RESTART',
      },
      {
        kind: 'DOCX',
        block: 3,
        blockKind: 'TABLE_CELL',
        section: 'Scope',
        table: 1,
        row: 1,
        column: 2,
        columnSpan: 1,
        verticalMerge: 'NONE',
      },
    ]);
  });

  it('rejects encrypted, malformed, unaccounted, and entity-ambiguous packages', async () => {
    const emptyDocument = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>safe</w:t></w:r></w:p></w:body></w:document>`;
    const encrypted = docx(emptyDocument, { EncryptedPackage: Buffer.from('synthetic') });
    const malformed = docx(emptyDocument.replace('</w:p>', '</w:tbl>'));
    const unknownEntity = docx(emptyDocument.replace('safe', '&private;'));
    const bareAmpersand = docx(emptyDocument.replace('safe', 'unsafe & value'));
    const unaccounted = docx(
      emptyDocument
        .replace('<w:p>', '<w:sdt><w:sdtContent><w:p>')
        .replace('</w:p>', '</w:p></w:sdtContent></w:sdt>'),
    );
    const graphical = docx(emptyDocument.replace('<w:r>', '<w:r><w:drawing/>'));
    const registry = new SourceParserRegistry([new DocxSourceParser()]);

    await expect(registry.canonicalize(docxRequest(encrypted))).rejects.toMatchObject({
      code: 'ENCRYPTED_SOURCE',
    });
    await expect(registry.canonicalize(docxRequest(malformed))).rejects.toMatchObject({
      code: 'CORRUPT_SOURCE',
    });
    await expect(registry.canonicalize(docxRequest(unknownEntity))).rejects.toMatchObject({
      code: 'CORRUPT_SOURCE',
    });
    await expect(registry.canonicalize(docxRequest(bareAmpersand))).rejects.toMatchObject({
      code: 'CORRUPT_SOURCE',
    });
    await expect(registry.canonicalize(docxRequest(unaccounted))).rejects.toMatchObject({
      code: 'AMBIGUOUS_SOURCE',
    });
    await expect(registry.canonicalize(docxRequest(graphical))).rejects.toMatchObject({
      code: 'AMBIGUOUS_SOURCE',
    });
  });

  it('rejects path traversal, duplicate entries, and archive-limit breaches without path leakage', async () => {
    const emptyDocument = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>safe</w:t></w:r></w:p></w:body></w:document>`;
    const registry = new SourceParserRegistry([new DocxSourceParser()]);
    const privatePath = 'C:\\synthetic-controlled\\fixture\\secret.docx';

    const traversal = docx(emptyDocument, {
      '../word/media/private.bin': Buffer.from('synthetic-private'),
    });
    await expect(registry.canonicalize(docxRequest(traversal))).rejects.toSatisfy(
      (error: unknown) => {
        expect(error).toMatchObject({ code: 'CORRUPT_SOURCE' });
        expect(String((error as Error).message)).not.toContain(privatePath);
        expect(String((error as Error).message)).not.toMatch(
          /synthetic-controlled|fixture|secret/i,
        );
        return true;
      },
    );

    const absolute = docx(emptyDocument, {
      '/tmp/private.bin': Buffer.from('synthetic-private'),
    });
    await expect(registry.canonicalize(docxRequest(absolute))).rejects.toMatchObject({
      code: 'CORRUPT_SOURCE',
    });

    const driveAbsolute = docx(emptyDocument, {
      'C:/private.bin': Buffer.from('synthetic-private'),
    });
    await expect(registry.canonicalize(docxRequest(driveAbsolute))).rejects.toMatchObject({
      code: 'CORRUPT_SOURCE',
    });

    const duplicate = zipEntries([
      { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES_XML) },
      { name: '_rels/.rels', data: Buffer.from(RELATIONSHIPS_XML) },
      { name: 'word/document.xml', data: Buffer.from(emptyDocument) },
      { name: 'word/document.xml', data: Buffer.from(emptyDocument.replace('safe', 'other')) },
    ]);
    await expect(registry.canonicalize(docxRequest(duplicate))).rejects.toMatchObject({
      code: 'AMBIGUOUS_SOURCE',
    });

    const overflow: Record<string, Uint8Array> = {};
    for (let index = 0; index < 2_046; index += 1) {
      overflow[`pad/${index}.txt`] = Buffer.from('x');
    }
    const overLimit = docx(emptyDocument, overflow);
    await expect(registry.canonicalize(docxRequest(overLimit))).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });

    const forgedExpansion = zipEntries([
      { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES_XML) },
      { name: '_rels/.rels', data: Buffer.from(RELATIONSHIPS_XML) },
      {
        name: 'word/document.xml',
        data: Buffer.from(emptyDocument),
        originalSize: 64 * 1024 * 1024 + 1,
      },
    ]);
    await expect(registry.canonicalize(docxRequest(forgedExpansion))).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });

    await expect(
      registry.canonicalize(docxRequest(Buffer.from(`not-a-zip:${privatePath}`))),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({ code: 'CORRUPT_SOURCE' });
      expect(String((error as Error).message)).not.toContain(privatePath);
      expect(String((error as Error).message)).not.toMatch(/synthetic-controlled|fixture|secret/i);
      return true;
    });
  });

  it('rejects actual expansion beyond the declared DOCX size', async () => {
    const expandedDocument = Buffer.alloc(64 * 1024 * 1024 + 1, 0x20);
    const understatedExpansion = zipEntries([
      { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES_XML) },
      { name: '_rels/.rels', data: Buffer.from(RELATIONSHIPS_XML) },
      {
        name: 'word/document.xml',
        data: expandedDocument,
        compressedData: deflateSync(expandedDocument, { level: 9 }),
        compressionMethod: 8,
        originalSize: 1,
      },
    ]);
    const registry = new SourceParserRegistry([new DocxSourceParser()]);

    await expect(registry.canonicalize(docxRequest(understatedExpansion))).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
  }, 30_000);
});

describe('SourceCanonicalizationError', () => {
  it('retains a stable typed failure code', () => {
    const error = new SourceCanonicalizationError('OCR_REQUIRED', 'Synthetic requirement.');
    expect(error).toMatchObject({ name: 'SourceCanonicalizationError', code: 'OCR_REQUIRED' });
  });
});
