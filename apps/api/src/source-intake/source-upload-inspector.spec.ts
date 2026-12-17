// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { SourceUploadInspector, validateUploadMetadata } from './source-upload-inspector';

async function inspect(fileName: string, mediaType: string, chunks: Uint8Array[]) {
  const byteLength = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const metadata = validateUploadMetadata({
    fileName,
    mediaType,
    byteLength,
    clientSha256: null,
    retention: { policy: 'PROJECT_LIFETIME' },
  });
  const inspector = new SourceUploadInspector(metadata);
  const consumed: Uint8Array[] = [];
  for await (const chunk of inspector.inspect(
    (async function* () {
      yield* chunks;
    })(),
  )) {
    consumed.push(chunk);
  }
  return { result: inspector.finish(), consumed };
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const PACKAGE_RELATIONSHIPS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`;

function syntheticDocx(extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync(
    {
      '[Content_Types].xml': Buffer.from(CONTENT_TYPES_XML),
      '_rels/.rels': Buffer.from(PACKAGE_RELATIONSHIPS_XML),
      'word/document.xml': Buffer.from(DOCUMENT_XML),
      ...extra,
    },
    { level: 6 },
  );
}

function classicPdf(pageCount = 1, extraObjects: string[] = []): Buffer {
  const pageObjectNumbers = Array.from({ length: pageCount }, (_, index) => index + 3);
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pageCount} /Kids [${pageObjectNumbers.map((number) => `${number} 0 R`).join(' ')}] >>`,
    ...pageObjectNumbers.map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'),
    ...extraObjects,
  ];
  const chunks: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets: number[] = [0];
  let length = chunks[0]?.byteLength ?? 0;
  for (const [index, body] of bodies.entries()) {
    offsets.push(length);
    const object = Buffer.from(`${index + 1} 0 obj\n${body}\nendobj\n`, 'latin1');
    chunks.push(object);
    length += object.byteLength;
  }
  const xrefOffset = length;
  const xref = [
    `xref\n0 ${bodies.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((offset) => `${offset.toString().padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\n`,
    `startxref\n${xrefOffset}\n%%EOF`,
  ].join('');
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

function xrefStreamPdf(): Buffer {
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
  ];
  const chunks: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = [0];
  let length = chunks[0]?.byteLength ?? 0;
  for (const [index, body] of bodies.entries()) {
    offsets.push(length);
    const object = Buffer.from(`${index + 1} 0 obj\n${body}\nendobj\n`, 'latin1');
    chunks.push(object);
    length += object.byteLength;
  }
  const xrefOffset = length;
  offsets.push(xrefOffset);
  const entries = Buffer.alloc(5 * 7);
  const writeEntry = (index: number, type: number, fieldTwo: number, fieldThree: number): void => {
    const offset = index * 7;
    entries.writeUInt8(type, offset);
    entries.writeUInt32BE(fieldTwo, offset + 1);
    entries.writeUInt16BE(fieldThree, offset + 5);
  };
  writeEntry(0, 0, 0, 65_535);
  for (let index = 1; index <= 4; index += 1) writeEntry(index, 1, offsets[index] ?? 0, 0);
  const prefix = Buffer.from(
    `4 0 obj\n<< /Type /XRef /Size 5 /Root 1 0 R /W [1 4 2] /Index [0 5] /Length ${entries.byteLength} >>\nstream\n`,
    'latin1',
  );
  const suffix = Buffer.from(`\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF`, 'latin1');
  return Buffer.concat([...chunks, prefix, entries, suffix]);
}

function falsifyZipUncompressedSize(archive: Uint8Array, name: string, size: number): Uint8Array {
  const bytes = Buffer.from(archive);
  const nameBytes = Buffer.from(name);
  const localNameOffset = bytes.indexOf(nameBytes);
  const centralNameOffset = bytes.indexOf(nameBytes, localNameOffset + nameBytes.byteLength);
  if (
    localNameOffset < 30 ||
    centralNameOffset < 46 ||
    bytes.readUInt32LE(localNameOffset - 30) !== 0x04034b50 ||
    bytes.readUInt32LE(centralNameOffset - 46) !== 0x02014b50
  ) {
    throw new Error('Synthetic ZIP fixture is malformed.');
  }
  bytes.writeUInt32LE(size, localNameOffset - 30 + 22);
  bytes.writeUInt32LE(size, centralNameOffset - 46 + 24);
  return bytes;
}

describe('SourceUploadInspector', () => {
  it('streams text unchanged and computes the final SHA-256', async () => {
    const chunks = [Buffer.from('synthetic '), Buffer.from('controlled source')];
    const { result, consumed } = await inspect('source.txt', 'text/plain', chunks);

    expect(Buffer.concat(consumed).toString('utf8')).toBe('synthetic controlled source');
    expect(result).toEqual({
      extension: 'txt',
      mediaType: 'text/plain',
      byteLength: 27,
      pageCount: null,
      sha256: createHash('sha256').update('synthetic controlled source').digest('hex'),
    });
  });

  it('traverses a valid PDF page tree when an object is split across chunks', async () => {
    const pdf = classicPdf();
    const split = pdf.indexOf('/Type /Page') + 5;
    const { result } = await inspect('source.pdf', 'application/pdf', [
      pdf.subarray(0, split),
      pdf.subarray(split),
    ]);
    expect(result.pageCount).toBe(1);
  });

  it('does not count spoofed page markers inside PDF strings, comments, or streams', async () => {
    const streamPayload = '/Type /Page in synthetic stream bytes';
    const pdf = classicPdf(1, [
      '<< /Label (/Type /Page) >> % /Type /Page',
      `<< /Length ${Buffer.byteLength(streamPayload)} >>\nstream\n${streamPayload}\nendstream`,
    ]);
    const { result } = await inspect('source.pdf', 'application/pdf', [pdf]);
    expect(result.pageCount).toBe(1);
  });

  it('counts a valid PDF whose cross-reference data is a stream', async () => {
    await expect(
      inspect('source.pdf', 'application/pdf', [xrefStreamPdf()]),
    ).resolves.toMatchObject({
      result: { pageCount: 1 },
    });
  });

  it('accepts a bounded DOCX package with the required OPC declarations', async () => {
    await expect(
      inspect(
        'source.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        [syntheticDocx()],
      ),
    ).resolves.toMatchObject({ result: { extension: 'docx', pageCount: null } });
  });

  it('rejects a generic ZIP renamed to DOCX and a package with a false content type', async () => {
    const genericZip = zipSync({ 'payload.txt': Buffer.from('synthetic') });
    const wrongContentTypes = CONTENT_TYPES_XML.replace(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
      'application/octet-stream',
    );
    const wrongPackage = zipSync({
      '[Content_Types].xml': Buffer.from(wrongContentTypes),
      '_rels/.rels': Buffer.from(PACKAGE_RELATIONSHIPS_XML),
      'word/document.xml': Buffer.from(DOCUMENT_XML),
    });
    for (const bytes of [genericZip, wrongPackage]) {
      await expect(
        inspect(
          'source.docx',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          [bytes],
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    }
  });

  it('rejects DOCX path traversal and actual expansion beyond a forged ZIP size', async () => {
    const traversal = syntheticDocx({ '../escape.txt': Buffer.from('synthetic') });
    const bomb = falsifyZipUncompressedSize(
      syntheticDocx({ 'word/media/synthetic.bin': Buffer.alloc(1024 * 1024, 0x41) }),
      'word/media/synthetic.bin',
      1,
    );
    for (const bytes of [traversal, bomb]) {
      await expect(
        inspect(
          'source.docx',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          [bytes],
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    }
  });

  it('rejects malformed and trailing-polyglot PDFs instead of inferring pages from markers', async () => {
    const malformed = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF');
    const polyglot = Buffer.concat([classicPdf(), Buffer.from('\nPK\x03\x04', 'latin1')]);
    const wrongCount = Buffer.from(
      classicPdf().toString('latin1').replace('/Count 1', '/Count 2'),
      'latin1',
    );
    for (const bytes of [malformed, polyglot, wrongCount]) {
      await expect(inspect('source.pdf', 'application/pdf', [bytes])).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
  });

  it.each([
    ['source.pdf', 'application/pdf', Buffer.from('not-pdf')],
    [
      'source.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      Buffer.from('not-zip'),
    ],
    ['source.txt', 'text/plain', Buffer.from([0x41, 0x00, 0x42])],
    ['source.json', 'application/json', Buffer.from('not-json')],
  ])('rejects mismatched or unsafe bytes for %s', async (fileName, mediaType, bytes) => {
    await expect(inspect(fileName, mediaType, [bytes])).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('rejects a body shorter than the declared length', async () => {
    const inspector = new SourceUploadInspector(
      validateUploadMetadata({
        fileName: 'source.txt',
        mediaType: 'text/plain',
        byteLength: 20,
        clientSha256: null,
        retention: { policy: 'PROJECT_LIFETIME' },
      }),
    );
    for await (const chunk of inspector.inspect(
      (async function* () {
        yield Buffer.from('short');
      })(),
    )) {
      expect(chunk.byteLength).toBeGreaterThan(0);
    }
    expect(() => inspector.finish()).toThrow(/declared byte length/u);
  });

  it('validates UTF-8 and NUL exclusion beyond the initial signature window', async () => {
    const prefix = Buffer.alloc(9_000, 0x61);
    await expect(
      inspect('source.txt', 'text/plain', [prefix, Buffer.from([0x62, 0x00, 0x63])]),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      inspect('source.txt', 'text/plain', [prefix, Buffer.from([0xc3, 0x28])]),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('validates complete JSON grammar incrementally across chunk boundaries', async () => {
    const valid = [Buffer.from('{"synthetic":['), Buffer.from('1,true,null,"value"]}')];
    await expect(inspect('source.json', 'application/json', valid)).resolves.toMatchObject({
      result: { mediaType: 'application/json' },
    });
    await expect(
      inspect('source.json', 'application/json', [
        Buffer.from('{"padding":"'),
        Buffer.alloc(9_000, 0x61),
        Buffer.from('","broken":[1,]}'),
      ]),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});
