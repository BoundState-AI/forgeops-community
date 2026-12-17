// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash, type Hash } from 'node:crypto';

import { Inflate, Unzlib } from 'fflate';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { SourceExtension, SourceMediaType, SourceUploadMetadata } from './source-intake.ports';

export const SOURCE_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const SOURCE_UPLOAD_MAX_PDF_PAGES = 1_500;
const SIGNATURE_BYTES = 8_192;
const SHA256 = /^[a-f0-9]{64}$/u;
const DOCX_MAX_ENTRIES = 2_048;
const DOCX_MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const DOCX_MAX_TOTAL_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const DOCX_MAX_PACKAGE_XML_BYTES = 2 * 1024 * 1024;
const DOCX_DOCUMENT_PREFIX_BYTES = 256 * 1024;
const INFLATE_INPUT_CHUNK_BYTES = 4 * 1024;
const PDF_MAX_OBJECTS = 100_000;
const PDF_MAX_XREF_SECTIONS = 64;
const PDF_MAX_XREF_STREAM_BYTES = 16 * 1024 * 1024;
const PDF_MAX_OBJECT_STREAM_BYTES = 64 * 1024 * 1024;

const MEDIA_BY_EXTENSION: Readonly<Record<SourceExtension, readonly SourceMediaType[]>> = {
  pdf: ['application/pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  txt: ['text/plain'],
  md: ['text/markdown', 'text/plain'],
  csv: ['text/csv', 'text/plain'],
  json: ['application/json'],
};

export interface InspectedSource {
  extension: SourceExtension;
  mediaType: SourceMediaType;
  byteLength: number;
  pageCount: number | null;
  sha256: string;
}

export function validateUploadMetadata(input: unknown): SourceUploadMetadata {
  if (
    !isRecord(input) ||
    Object.keys(input).some(
      (key) => !['fileName', 'mediaType', 'byteLength', 'clientSha256', 'retention'].includes(key),
    )
  ) {
    validation('Upload metadata is invalid.');
  }
  const fileName = input['fileName'];
  const mediaType = input['mediaType'];
  const byteLength = input['byteLength'];
  const clientSha256 = input['clientSha256'];
  const retention = input['retention'];
  if (
    typeof fileName !== 'string' ||
    fileName.trim().length === 0 ||
    fileName.length > 255 ||
    hasUnsafeFileNameCharacter(fileName) ||
    typeof mediaType !== 'string' ||
    typeof byteLength !== 'number' ||
    !Number.isInteger(byteLength) ||
    byteLength <= 0 ||
    byteLength > SOURCE_UPLOAD_MAX_BYTES
  ) {
    validation('Upload metadata is invalid.');
  }
  if (clientSha256 !== null && (typeof clientSha256 !== 'string' || !SHA256.test(clientSha256))) {
    validation('The optional client SHA-256 must be a lowercase hexadecimal digest or null.');
  }
  const extension = extensionFromFileName(fileName);
  if (!(MEDIA_BY_EXTENSION[extension] as readonly string[]).includes(mediaType)) {
    validation('The declared media type does not match the file extension.');
  }
  if (!isRetention(retention)) validation('The retention policy is invalid.');
  return {
    fileName: fileName.trim(),
    mediaType: mediaType as SourceMediaType,
    byteLength,
    clientSha256,
    retention,
  };
}

export function extensionFromFileName(fileName: string): SourceExtension {
  const suffix = fileName.match(/\.([^.]+)$/u)?.[1]?.toLowerCase();
  if (
    suffix === 'pdf' ||
    suffix === 'docx' ||
    suffix === 'txt' ||
    suffix === 'md' ||
    suffix === 'csv' ||
    suffix === 'json'
  ) {
    return suffix;
  }
  validation('Only PDF, DOCX, TXT, Markdown, CSV, and JSON uploads are accepted.');
}

export class SourceUploadInspector {
  private readonly hash: Hash = createHash('sha256');
  private readonly extension: SourceExtension;
  private readonly textDecoder: TextDecoder | null;
  private readonly jsonValidator: StreamingJsonValidator | null;
  private readonly signatureChunks: Uint8Array[] = [];
  private readonly binaryChunks: Uint8Array[] = [];
  private signatureLength = 0;
  private byteLength = 0;

  constructor(private readonly metadata: SourceUploadMetadata) {
    this.extension = extensionFromFileName(metadata.fileName);
    this.textDecoder =
      this.extension === 'pdf' || this.extension === 'docx'
        ? null
        : new TextDecoder('utf-8', { fatal: true });
    this.jsonValidator = this.extension === 'json' ? new StreamingJsonValidator() : null;
  }

  async *inspect(body: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    for await (const value of body) {
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      if (chunk.byteLength === 0) continue;
      this.byteLength += chunk.byteLength;
      if (this.byteLength > SOURCE_UPLOAD_MAX_BYTES || this.byteLength > this.metadata.byteLength) {
        validation('The uploaded source exceeds its declared or permitted size.');
      }
      this.hash.update(chunk);
      this.validateTextChunk(chunk);
      this.captureSignature(chunk);
      if (this.extension === 'pdf' || this.extension === 'docx') {
        this.binaryChunks.push(chunk);
      }
      yield chunk;
    }
  }

  finish(): InspectedSource {
    if (this.byteLength !== this.metadata.byteLength) {
      validation('The uploaded source size does not match the declared byte length.');
    }
    if (this.textDecoder) {
      try {
        const tail = this.textDecoder.decode();
        if (tail) this.jsonValidator?.feed(tail);
      } catch {
        validation('Text uploads must contain valid UTF-8 throughout the source.');
      }
    }
    this.jsonValidator?.finish();
    const signature = Buffer.concat(this.signatureChunks.map((chunk) => Buffer.from(chunk)));
    this.validateMagic(this.extension, signature);
    const binary = Buffer.concat(this.binaryChunks.map((chunk) => Buffer.from(chunk)));
    if (this.extension === 'docx') validateDocxPackage(binary);
    const pageCount = this.extension === 'pdf' ? countPdfPages(binary) : null;
    if (pageCount !== null && (pageCount < 1 || pageCount > SOURCE_UPLOAD_MAX_PDF_PAGES)) {
      validation(`PDF uploads must contain between 1 and ${SOURCE_UPLOAD_MAX_PDF_PAGES} pages.`);
    }
    return {
      extension: this.extension,
      mediaType: canonicalMediaType(this.extension),
      byteLength: this.byteLength,
      pageCount,
      sha256: this.hash.digest('hex'),
    };
  }

  private captureSignature(chunk: Uint8Array): void {
    const remaining = SIGNATURE_BYTES - this.signatureLength;
    if (remaining <= 0) return;
    const captured = chunk.subarray(0, Math.min(remaining, chunk.byteLength));
    this.signatureChunks.push(captured);
    this.signatureLength += captured.byteLength;
  }

  private validateTextChunk(chunk: Uint8Array): void {
    if (!this.textDecoder) return;
    if (chunk.includes(0)) validation('Text uploads may not contain NUL bytes.');
    try {
      const text = this.textDecoder.decode(chunk, { stream: true });
      this.jsonValidator?.feed(text);
    } catch {
      validation('Text uploads must contain valid UTF-8 throughout the source.');
    }
  }

  private validateMagic(extension: SourceExtension, signature: Uint8Array): void {
    if (extension === 'pdf') {
      if (!Buffer.from(signature.subarray(0, 5)).equals(Buffer.from('%PDF-', 'ascii'))) {
        validation('The PDF signature does not match the declared type.');
      }
      return;
    }
    if (extension === 'docx') {
      const magic = Buffer.from(signature.subarray(0, 4));
      if (!magic.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        validation('The DOCX ZIP signature does not match the declared type.');
      }
      return;
    }
    if (signature.includes(0)) validation('Text uploads may not contain NUL bytes.');
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(signature);
    } catch {
      validation('Text uploads must begin with valid UTF-8.');
    }
    if (extension === 'json') {
      const first = Buffer.from(signature).toString('utf8').trimStart()[0];
      if (first !== '{' && first !== '[') {
        validation('JSON uploads must contain a JSON object or array.');
      }
    }
  }
}

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  dataStart: number;
  dataEnd: number;
}

const DOCX_REQUIRED_ENTRIES = new Set(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);

/** Validates the complete OPC container before a ZIP can be admitted as a DOCX. */
function validateDocxPackage(bytes: Uint8Array): void {
  const entries = parseZipEntries(bytes);
  const requiredParts = new Map<string, Uint8Array>();
  for (const entry of entries) {
    const captureLimit =
      entry.name === 'word/document.xml'
        ? DOCX_DOCUMENT_PREFIX_BYTES
        : DOCX_REQUIRED_ENTRIES.has(entry.name)
          ? DOCX_MAX_PACKAGE_XML_BYTES
          : 0;
    if (
      DOCX_REQUIRED_ENTRIES.has(entry.name) &&
      entry.name !== 'word/document.xml' &&
      entry.uncompressedSize > DOCX_MAX_PACKAGE_XML_BYTES
    ) {
      validation('The DOCX package metadata parts exceed the bounded XML limit.');
    }
    const captured = inflateZipEntry(bytes, entry, captureLimit);
    if (DOCX_REQUIRED_ENTRIES.has(entry.name)) requiredParts.set(entry.name, captured);
  }
  for (const name of DOCX_REQUIRED_ENTRIES) {
    if (!requiredParts.has(name)) validation(`The DOCX package is missing ${name}.`);
  }
  validateDocxContentTypes(requiredParts.get('[Content_Types].xml') ?? new Uint8Array());
  validateDocxRelationships(requiredParts.get('_rels/.rels') ?? new Uint8Array());
  validateDocxDocument(requiredParts.get('word/document.xml') ?? new Uint8Array());
}

function parseZipEntries(bytes: Uint8Array): ZipEntry[] {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findZipEocd(data);
  const diskNumber = data.readUInt16LE(eocdOffset + 4);
  const centralDisk = data.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = data.readUInt16LE(eocdOffset + 8);
  const entryCount = data.readUInt16LE(eocdOffset + 10);
  const centralSize = data.readUInt32LE(eocdOffset + 12);
  const centralOffset = data.readUInt32LE(eocdOffset + 16);
  if (
    diskNumber !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount < 1 ||
    entryCount > DOCX_MAX_ENTRIES ||
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff ||
    centralOffset + centralSize !== eocdOffset
  ) {
    validation('The DOCX ZIP directory is invalid or exceeds bounded limits.');
  }

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let totalUncompressed = 0;
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > eocdOffset || data.readUInt32LE(cursor) !== 0x02014b50) {
      validation('The DOCX ZIP central directory is malformed.');
    }
    const flags = data.readUInt16LE(cursor + 8);
    const method = data.readUInt16LE(cursor + 10);
    const crc32 = data.readUInt32LE(cursor + 16);
    const compressedSize = data.readUInt32LE(cursor + 20);
    const uncompressedSize = data.readUInt32LE(cursor + 24);
    const nameLength = data.readUInt16LE(cursor + 28);
    const extraLength = data.readUInt16LE(cursor + 30);
    const commentLength = data.readUInt16LE(cursor + 32);
    const diskStart = data.readUInt16LE(cursor + 34);
    const externalAttributes = data.readUInt32LE(cursor + 38);
    const localOffset = data.readUInt32LE(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (
      next > eocdOffset ||
      diskStart !== 0 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff ||
      (flags & ~(0x0006 | 0x0008 | 0x0800)) !== 0 ||
      (flags & (0x0001 | 0x0040 | 0x2000)) !== 0 ||
      (method !== 0 && method !== 8) ||
      ((externalAttributes >>> 16) & 0xf000) === 0xa000
    ) {
      validation('The DOCX ZIP uses an unsafe or unsupported entry format.');
    }
    rejectZip64Extra(
      data.subarray(cursor + 46 + nameLength, cursor + 46 + nameLength + extraLength),
    );
    const nameBytes = data.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = decodeZipName(nameBytes, (flags & 0x0800) !== 0);
    validateZipPath(name);
    const foldedName = name.toLocaleLowerCase('en-US');
    if (names.has(foldedName)) validation('The DOCX ZIP contains duplicate part names.');
    names.add(foldedName);
    if (uncompressedSize > DOCX_MAX_ENTRY_BYTES) {
      validation('A DOCX ZIP entry exceeds the bounded uncompressed limit.');
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > DOCX_MAX_TOTAL_UNCOMPRESSED_BYTES) {
      validation('The DOCX ZIP expands beyond the bounded package limit.');
    }
    entries.push({
      name,
      flags,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      localOffset,
      dataStart: 0,
      dataEnd: 0,
    });
    cursor = next;
  }
  if (cursor !== eocdOffset) validation('The DOCX ZIP central directory has trailing data.');

  let expectedOffset = 0;
  for (const entry of [...entries].sort((left, right) => left.localOffset - right.localOffset)) {
    if (
      entry.localOffset !== expectedOffset ||
      entry.localOffset + 30 > centralOffset ||
      data.readUInt32LE(entry.localOffset) !== 0x04034b50
    ) {
      validation('The DOCX ZIP local entries are overlapping, hidden, or malformed.');
    }
    const flags = data.readUInt16LE(entry.localOffset + 6);
    const method = data.readUInt16LE(entry.localOffset + 8);
    const localCrc = data.readUInt32LE(entry.localOffset + 14);
    const localCompressed = data.readUInt32LE(entry.localOffset + 18);
    const localUncompressed = data.readUInt32LE(entry.localOffset + 22);
    const nameLength = data.readUInt16LE(entry.localOffset + 26);
    const extraLength = data.readUInt16LE(entry.localOffset + 28);
    const headerEnd = entry.localOffset + 30 + nameLength + extraLength;
    if (headerEnd > centralOffset || flags !== entry.flags || method !== entry.method) {
      validation('The DOCX ZIP local header disagrees with its directory entry.');
    }
    rejectZip64Extra(
      data.subarray(
        entry.localOffset + 30 + nameLength,
        entry.localOffset + 30 + nameLength + extraLength,
      ),
    );
    const localName = decodeZipName(
      data.subarray(entry.localOffset + 30, entry.localOffset + 30 + nameLength),
      (flags & 0x0800) !== 0,
    );
    if (localName !== entry.name) validation('The DOCX ZIP part name is inconsistent.');
    const usesDescriptor = (flags & 0x0008) !== 0;
    if (
      (!usesDescriptor &&
        (localCrc !== entry.crc32 ||
          localCompressed !== entry.compressedSize ||
          localUncompressed !== entry.uncompressedSize)) ||
      (usesDescriptor &&
        ((localCrc !== 0 && localCrc !== entry.crc32) ||
          (localCompressed !== 0 && localCompressed !== entry.compressedSize) ||
          (localUncompressed !== 0 && localUncompressed !== entry.uncompressedSize)))
    ) {
      validation('The DOCX ZIP sizes or checksum metadata are inconsistent.');
    }
    entry.dataStart = headerEnd;
    entry.dataEnd = headerEnd + entry.compressedSize;
    if (entry.dataEnd > centralOffset) validation('The DOCX ZIP entry is truncated.');
    let entryEnd = entry.dataEnd;
    if (usesDescriptor) {
      if (entryEnd + 12 > centralOffset) validation('The DOCX ZIP data descriptor is truncated.');
      if (data.readUInt32LE(entryEnd) === 0x08074b50) entryEnd += 4;
      if (
        entryEnd + 12 > centralOffset ||
        data.readUInt32LE(entryEnd) !== entry.crc32 ||
        data.readUInt32LE(entryEnd + 4) !== entry.compressedSize ||
        data.readUInt32LE(entryEnd + 8) !== entry.uncompressedSize
      ) {
        validation('The DOCX ZIP data descriptor is invalid.');
      }
      entryEnd += 12;
    }
    expectedOffset = entryEnd;
  }
  if (expectedOffset !== centralOffset) {
    validation('The DOCX ZIP contains unaccounted data outside package parts.');
  }
  return entries;
}

function findZipEocd(data: Buffer): number {
  const minimum = Math.max(0, data.byteLength - 65_557);
  for (let offset = data.byteLength - 22; offset >= minimum; offset -= 1) {
    if (
      data.readUInt32LE(offset) === 0x06054b50 &&
      offset + 22 + data.readUInt16LE(offset + 20) === data.byteLength
    ) {
      return offset;
    }
  }
  validation('The DOCX ZIP end-of-directory record is missing.');
}

function rejectZip64Extra(extra: Uint8Array): void {
  const data = Buffer.from(extra.buffer, extra.byteOffset, extra.byteLength);
  let offset = 0;
  while (offset < data.byteLength) {
    if (offset + 4 > data.byteLength) validation('The DOCX ZIP extra fields are malformed.');
    const identifier = data.readUInt16LE(offset);
    const length = data.readUInt16LE(offset + 2);
    offset += 4;
    if (identifier === 0x0001)
      validation('ZIP64 DOCX packages are outside the bounded intake profile.');
    offset += length;
    if (offset > data.byteLength) validation('The DOCX ZIP extra fields are malformed.');
  }
}

function decodeZipName(bytes: Uint8Array, utf8: boolean): string {
  if (!utf8 && Array.from(bytes).some((byte) => byte > 0x7f)) {
    validation('DOCX ZIP part names must use UTF-8 or portable ASCII.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    validation('The DOCX ZIP contains an invalid part name.');
  }
}

function validateZipPath(name: string): void {
  const segments = name.split('/');
  const isDirectory = name.endsWith('/');
  if (
    name.length < 1 ||
    name.length > 512 ||
    name.startsWith('/') ||
    name.includes('\\') ||
    /^[A-Za-z]:/u.test(name) ||
    Array.from(name).some((character) => (character.codePointAt(0) ?? 0) < 32) ||
    segments.some(
      (segment, index) =>
        segment === '.' ||
        segment === '..' ||
        (segment.length === 0 && !(isDirectory && index === segments.length - 1)),
    )
  ) {
    validation('The DOCX ZIP contains an unsafe package path.');
  }
}

function inflateZipEntry(bytes: Uint8Array, entry: ZipEntry, captureLimit: number): Uint8Array {
  const compressed = bytes.subarray(entry.dataStart, entry.dataEnd);
  const captured: Uint8Array[] = [];
  let capturedLength = 0;
  let outputLength = 0;
  let crc = 0xffffffff;
  const consume = (chunk: Uint8Array): void => {
    outputLength += chunk.byteLength;
    if (outputLength > entry.uncompressedSize || outputLength > DOCX_MAX_ENTRY_BYTES) {
      validation('A DOCX ZIP entry expands beyond its declared or bounded size.');
    }
    crc = updateCrc32(crc, chunk);
    if (capturedLength < captureLimit) {
      const part = chunk.subarray(0, Math.min(chunk.byteLength, captureLimit - capturedLength));
      captured.push(part);
      capturedLength += part.byteLength;
    }
  };
  try {
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        validation('A stored DOCX ZIP entry has inconsistent sizes.');
      }
      consume(compressed);
    } else {
      const inflater = new Inflate((chunk) => consume(chunk));
      if (compressed.byteLength === 0) {
        inflater.push(new Uint8Array(), true);
      } else {
        for (let offset = 0; offset < compressed.byteLength; offset += INFLATE_INPUT_CHUNK_BYTES) {
          const end = Math.min(offset + INFLATE_INPUT_CHUNK_BYTES, compressed.byteLength);
          inflater.push(compressed.subarray(offset, end), end === compressed.byteLength);
        }
      }
    }
  } catch (error) {
    if (error instanceof ForgeOpsError) throw error;
    validation('A DOCX ZIP entry could not be safely decompressed.');
  }
  if (outputLength !== entry.uncompressedSize || ~crc >>> 0 !== entry.crc32) {
    validation('A DOCX ZIP entry failed its size or CRC integrity check.');
  }
  return Buffer.concat(
    captured.map((chunk) => Buffer.from(chunk)),
    capturedLength,
  );
}

const CRC32_TABLE = createCrc32Table();

function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
}

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let value = crc;
  for (const byte of bytes) value = (CRC32_TABLE[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
  return value >>> 0;
}

function validateDocxContentTypes(bytes: Uint8Array): void {
  const xml = decodeBoundedXml(bytes, '[Content_Types].xml');
  const root = readXmlRoot(xml, 'Types');
  if (
    xmlNamespace(root.name, root.attributes) !==
    'http://schemas.openxmlformats.org/package/2006/content-types'
  ) {
    validation('The DOCX content-types namespace is invalid.');
  }
  const overrides = readXmlElements(xml, 'Override');
  const documentOverrides = overrides.filter(
    (attributes) => attributes.get('PartName') === '/word/document.xml',
  );
  if (
    documentOverrides.length !== 1 ||
    documentOverrides[0]?.get('ContentType') !==
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
  ) {
    validation('The DOCX package does not declare the Word document content type.');
  }
  const defaults = readXmlElements(xml, 'Default');
  const requiredDefaults = new Map([
    ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
    ['xml', 'application/xml'],
  ]);
  for (const [extension, contentType] of requiredDefaults) {
    if (
      defaults.filter(
        (attributes) =>
          attributes.get('Extension')?.toLowerCase() === extension &&
          attributes.get('ContentType') === contentType,
      ).length !== 1
    ) {
      validation(`The DOCX package does not declare the required ${extension} content type.`);
    }
  }
}

function validateDocxRelationships(bytes: Uint8Array): void {
  const xml = decodeBoundedXml(bytes, '_rels/.rels');
  const root = readXmlRoot(xml, 'Relationships');
  if (
    xmlNamespace(root.name, root.attributes) !==
    'http://schemas.openxmlformats.org/package/2006/relationships'
  ) {
    validation('The DOCX package relationships namespace is invalid.');
  }
  const officeDocumentTypes = new Set([
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
    'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument',
  ]);
  const relationships = readXmlElements(xml, 'Relationship').filter((attributes) =>
    officeDocumentTypes.has(attributes.get('Type') ?? ''),
  );
  const relationship = relationships[0];
  const target = relationship?.get('Target');
  const targetMode = relationship?.get('TargetMode');
  if (
    relationships.length !== 1 ||
    !target ||
    !/^\/?word\/document\.xml$/u.test(target) ||
    (targetMode !== undefined && targetMode !== 'Internal')
  ) {
    validation('The DOCX package does not safely relate to word/document.xml.');
  }
}

function validateDocxDocument(bytes: Uint8Array): void {
  const xml = decodeBoundedXml(bytes, 'word/document.xml');
  const root = readXmlRoot(xml, 'document');
  const namespace = xmlNamespace(root.name, root.attributes);
  if (
    namespace !== 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' &&
    namespace !== 'http://purl.oclc.org/ooxml/wordprocessingml/main'
  ) {
    validation('The DOCX main document namespace is invalid.');
  }
}

function decodeBoundedXml(bytes: Uint8Array, partName: string): string {
  try {
    let decoded: string;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      decoded = new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(2));
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      const swapped = new Uint8Array(bytes.byteLength - 2);
      for (let index = 2; index + 1 < bytes.byteLength; index += 2) {
        swapped[index - 2] = bytes[index + 1] ?? 0;
        swapped[index - 1] = bytes[index] ?? 0;
      }
      decoded = new TextDecoder('utf-16le', { fatal: true }).decode(swapped);
    } else {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    }
    if (/<!DOCTYPE|<!ENTITY/iu.test(decoded)) {
      validation(`The DOCX XML part ${partName} contains a prohibited declaration.`);
    }
    return decoded;
  } catch (error) {
    if (error instanceof ForgeOpsError) throw error;
    validation(`The DOCX XML part ${partName} has an unsupported encoding.`);
  }
}

function readXmlRoot(
  xml: string,
  localName: string,
): { name: string; attributes: Map<string, string> } {
  const withoutPrelude = xml
    .replace(/^\uFEFF?\s*/u, '')
    .replace(/^<\?xml[^?]*\?>\s*/u, '')
    .replace(/^(?:<!--[\s\S]*?-->\s*)*/u, '');
  const match = withoutPrelude.match(
    new RegExp(`^<((?:[A-Za-z_][\\w.-]*:)?${localName})\\b([^>]*)>`, 'u'),
  );
  if (!match?.[1]) validation(`The DOCX XML root must be ${localName}.`);
  return { name: match[1], attributes: parseXmlAttributes(match[2] ?? '') };
}

function readXmlElements(xml: string, localName: string): Map<string, string>[] {
  const elements: Map<string, string>[] = [];
  const pattern = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b([^>]*)\\/?\\s*>`, 'gu');
  for (const match of xml.matchAll(pattern)) elements.push(parseXmlAttributes(match[1] ?? ''));
  return elements;
}

function parseXmlAttributes(source: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const pattern = /(?:^|\s)([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;
  for (const match of source.matchAll(pattern)) {
    const name = match[1];
    if (!name || attributes.has(name)) validation('The DOCX XML contains ambiguous attributes.');
    attributes.set(name, decodeXmlAttribute(match[2] ?? match[3] ?? ''));
  }
  return attributes;
}

function decodeXmlAttribute(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|apos);/gu, (entity) => {
    switch (entity) {
      case '&amp;':
        return '&';
      case '&lt;':
        return '<';
      case '&gt;':
        return '>';
      case '&quot;':
        return '"';
      default:
        return "'";
    }
  });
}

function xmlNamespace(name: string, attributes: Map<string, string>): string | undefined {
  const separator = name.indexOf(':');
  return separator < 0
    ? attributes.get('xmlns')
    : attributes.get(`xmlns:${name.slice(0, separator)}`);
}

type PdfValue =
  | { kind: 'number'; value: number }
  | { kind: 'name'; value: string }
  | { kind: 'array'; value: PdfValue[] }
  | { kind: 'dict'; value: Map<string, PdfValue> }
  | { kind: 'ref'; objectNumber: number; generation: number }
  | { kind: 'string' }
  | { kind: 'keyword'; value: 'true' | 'false' | 'null' };

type PdfTokenKind =
  'number' | 'name' | 'word' | 'string' | 'arrayStart' | 'arrayEnd' | 'dictStart' | 'dictEnd';

interface PdfToken {
  kind: PdfTokenKind;
  value: string;
  start: number;
  end: number;
}

interface PdfObjectRecord {
  objectNumber: number;
  generation: number;
  value: PdfValue;
  streamDataStart: number | null;
}

type PdfXrefEntry =
  | { type: 0; objectNumber: number }
  | { type: 1; objectNumber: number; generation: number; offset: number }
  | { type: 2; objectNumber: number; objectStream: number; index: number };

class PdfTokenReader {
  private tokenCount = 0;

  constructor(
    private readonly bytes: Uint8Array,
    public position: number,
    private readonly end = bytes.byteLength,
  ) {}

  read(): PdfToken | null {
    this.skipWhitespaceAndComments();
    if (this.position >= this.end) return null;
    this.tokenCount += 1;
    if (this.tokenCount > 200_000) validation('A PDF object exceeds the bounded token limit.');
    const start = this.position;
    const byte = this.bytes[this.position] ?? 0;
    if (byte === 0x5b || byte === 0x5d) {
      this.position += 1;
      return {
        kind: byte === 0x5b ? 'arrayStart' : 'arrayEnd',
        value: String.fromCharCode(byte),
        start,
        end: this.position,
      };
    }
    if (byte === 0x3c && this.bytes[this.position + 1] === 0x3c) {
      this.position += 2;
      return { kind: 'dictStart', value: '<<', start, end: this.position };
    }
    if (byte === 0x3e && this.bytes[this.position + 1] === 0x3e) {
      this.position += 2;
      return { kind: 'dictEnd', value: '>>', start, end: this.position };
    }
    if (byte === 0x28) return this.readLiteralString(start);
    if (byte === 0x3c) return this.readHexString(start);
    if (byte === 0x2f) return this.readName(start);
    if (isPdfDelimiter(byte)) validation('The PDF contains an unexpected delimiter.');
    while (
      this.position < this.end &&
      !isPdfWhitespace(this.bytes[this.position] ?? 0) &&
      !isPdfDelimiter(this.bytes[this.position] ?? 0)
    ) {
      this.position += 1;
      if (this.position - start > 1_024) validation('A PDF token exceeds the bounded limit.');
    }
    const value = Buffer.from(this.bytes.subarray(start, this.position)).toString('ascii');
    return {
      kind: /^[+-]?(?:\d+\.?\d*|\.\d+)$/u.test(value) ? 'number' : 'word',
      value,
      start,
      end: this.position,
    };
  }

  readValue(depth = 0): PdfValue {
    if (depth > 64) validation('PDF object nesting exceeds the bounded limit.');
    const token = this.read();
    if (!token) validation('The PDF object structure is incomplete.');
    if (token.kind === 'number') {
      const value = Number(token.value);
      if (!Number.isFinite(value)) validation('The PDF contains an invalid number.');
      const checkpoint = this.position;
      const generation = this.read();
      const marker = generation?.kind === 'number' ? this.read() : null;
      if (
        generation?.kind === 'number' &&
        marker?.kind === 'word' &&
        marker.value === 'R' &&
        Number.isInteger(value) &&
        Number.isInteger(Number(generation.value)) &&
        value >= 0 &&
        Number(generation.value) >= 0
      ) {
        return { kind: 'ref', objectNumber: value, generation: Number(generation.value) };
      }
      this.position = checkpoint;
      return { kind: 'number', value };
    }
    if (token.kind === 'name') return { kind: 'name', value: token.value };
    if (token.kind === 'string') return { kind: 'string' };
    if (token.kind === 'arrayStart') {
      const values: PdfValue[] = [];
      while (true) {
        const checkpoint = this.position;
        const next = this.read();
        if (!next) validation('The PDF array is incomplete.');
        if (next.kind === 'arrayEnd') return { kind: 'array', value: values };
        this.position = checkpoint;
        values.push(this.readValue(depth + 1));
        if (values.length > PDF_MAX_OBJECTS) validation('A PDF array exceeds the bounded limit.');
      }
    }
    if (token.kind === 'dictStart') {
      const values = new Map<string, PdfValue>();
      while (true) {
        const key = this.read();
        if (!key) validation('The PDF dictionary is incomplete.');
        if (key.kind === 'dictEnd') return { kind: 'dict', value: values };
        if (key.kind !== 'name' || values.has(key.value)) {
          validation('The PDF dictionary contains an invalid or duplicate key.');
        }
        values.set(key.value, this.readValue(depth + 1));
        if (values.size > 10_000) validation('A PDF dictionary exceeds the bounded limit.');
      }
    }
    if (
      token.kind === 'word' &&
      (token.value === 'true' || token.value === 'false' || token.value === 'null')
    ) {
      return { kind: 'keyword', value: token.value };
    }
    validation('The PDF contains an invalid object value.');
  }

  private skipWhitespaceAndComments(): void {
    while (this.position < this.end) {
      const byte = this.bytes[this.position] ?? 0;
      if (isPdfWhitespace(byte)) {
        this.position += 1;
        continue;
      }
      if (byte !== 0x25) return;
      while (
        this.position < this.end &&
        this.bytes[this.position] !== 0x0a &&
        this.bytes[this.position] !== 0x0d
      ) {
        this.position += 1;
      }
    }
  }

  private readLiteralString(start: number): PdfToken {
    this.position += 1;
    let depth = 1;
    let escaped = false;
    while (this.position < this.end) {
      const byte = this.bytes[this.position] ?? 0;
      this.position += 1;
      if (escaped) {
        escaped = false;
      } else if (byte === 0x5c) {
        escaped = true;
      } else if (byte === 0x28) {
        depth += 1;
      } else if (byte === 0x29) {
        depth -= 1;
        if (depth === 0) return { kind: 'string', value: '', start, end: this.position };
      }
    }
    validation('The PDF contains an unterminated literal string.');
  }

  private readHexString(start: number): PdfToken {
    this.position += 1;
    while (this.position < this.end) {
      const byte = this.bytes[this.position] ?? 0;
      this.position += 1;
      if (byte === 0x3e) return { kind: 'string', value: '', start, end: this.position };
      if (!isPdfWhitespace(byte) && !isAsciiHex(byte)) {
        validation('The PDF contains an invalid hexadecimal string.');
      }
    }
    validation('The PDF contains an unterminated hexadecimal string.');
  }

  private readName(start: number): PdfToken {
    this.position += 1;
    const decoded: number[] = [];
    while (
      this.position < this.end &&
      !isPdfWhitespace(this.bytes[this.position] ?? 0) &&
      !isPdfDelimiter(this.bytes[this.position] ?? 0)
    ) {
      const byte = this.bytes[this.position] ?? 0;
      if (byte === 0x23) {
        const high = this.bytes[this.position + 1];
        const low = this.bytes[this.position + 2];
        if (high === undefined || low === undefined || !isAsciiHex(high) || !isAsciiHex(low)) {
          validation('The PDF contains an invalid escaped name.');
        }
        decoded.push(Number.parseInt(String.fromCharCode(high, low), 16));
        this.position += 3;
      } else {
        decoded.push(byte);
        this.position += 1;
      }
      if (decoded.length > 1_024) validation('A PDF name exceeds the bounded limit.');
    }
    return {
      kind: 'name',
      value: Buffer.from(decoded).toString('latin1'),
      start,
      end: this.position,
    };
  }
}

function countPdfPages(bytes: Uint8Array): number {
  validatePdfHeader(bytes);
  const startXref = readPdfStartXref(bytes);
  const { entries, trailers } = readPdfCrossReferences(bytes, startXref);
  const objects = readPdfObjects(bytes, entries);
  readCompressedPdfObjects(bytes, entries, objects);
  for (const record of objects.values()) {
    if (record.streamDataStart !== null) readPdfStream(bytes, record, objects);
  }
  const trailer = trailers.find((value) => pdfDict(value).has('Root'));
  if (!trailer || trailers.some((value) => pdfDict(value).has('Encrypt'))) {
    validation('The PDF trailer is missing a readable root or uses unsupported encryption.');
  }
  const rootReference = pdfReference(pdfDict(trailer).get('Root'));
  const catalog = pdfDict(resolvePdfReference(rootReference, objects).value);
  if (pdfName(catalog.get('Type')) !== 'Catalog') validation('The PDF root is not a catalog.');
  const pagesReference = pdfReference(catalog.get('Pages'));
  return countPdfPageTree(pagesReference, objects, new Set(), null);
}

function validatePdfHeader(bytes: Uint8Array): void {
  const prefix = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/u.test(prefix)) {
    validation('The PDF header or version is invalid.');
  }
}

function readPdfStartXref(bytes: Uint8Array): number {
  let end = bytes.byteLength;
  while (end > 0 && isPdfWhitespace(bytes[end - 1] ?? 0)) end -= 1;
  const tailStart = Math.max(0, end - 4_096);
  const tail = Buffer.from(bytes.subarray(tailStart, end)).toString('latin1');
  const normalizedTail = Array.from(tail, (character) =>
    isPdfWhitespace(character.charCodeAt(0)) ? ' ' : character,
  ).join('');
  const match = normalizedTail.match(/startxref +([0-9]+) +%%EOF$/u);
  if (!match?.[1]) validation('The PDF must end with a valid startxref and %%EOF sequence.');
  const offset = Number(match[1]);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= tailStart + (match.index ?? 0)) {
    validation('The PDF startxref offset is invalid.');
  }
  return offset;
}

function readPdfCrossReferences(
  bytes: Uint8Array,
  startXref: number,
): { entries: Map<number, PdfXrefEntry>; trailers: PdfValue[] } {
  const entries = new Map<number, PdfXrefEntry>();
  const trailers: PdfValue[] = [];
  const visited = new Set<number>();
  const visit = (offset: number, replaceFreeWithCompressed = false): void => {
    if (visited.has(offset)) validation('The PDF cross-reference chain contains a cycle.');
    if (visited.size >= PDF_MAX_XREF_SECTIONS || offset < 0 || offset >= bytes.byteLength) {
      validation('The PDF cross-reference chain exceeds bounded limits.');
    }
    visited.add(offset);
    const reader = new PdfTokenReader(bytes, offset);
    const first = reader.read();
    if (!first) validation('The PDF cross-reference section is missing.');
    let trailer: PdfValue;
    const sectionEntries: PdfXrefEntry[] = [];
    if (first.kind === 'word' && first.value === 'xref') {
      while (true) {
        const token = reader.read();
        if (!token) validation('The PDF xref table is incomplete.');
        if (token.kind === 'word' && token.value === 'trailer') break;
        const firstObject = pdfTokenInteger(token);
        const count = pdfTokenInteger(reader.read());
        if (count < 0 || firstObject < 0 || firstObject + count > PDF_MAX_OBJECTS) {
          validation('The PDF xref subsection exceeds bounded limits.');
        }
        for (let index = 0; index < count; index += 1) {
          const objectOffset = pdfTokenInteger(reader.read());
          const generation = pdfTokenInteger(reader.read());
          const status = reader.read();
          const objectNumber = firstObject + index;
          if (status?.kind !== 'word' || (status.value !== 'n' && status.value !== 'f')) {
            validation('The PDF xref entry is malformed.');
          }
          if (
            generation < 0 ||
            generation > 65_535 ||
            (status.value === 'n' && (objectOffset < 0 || objectOffset >= bytes.byteLength))
          ) {
            validation('The PDF xref entry is outside bounded file offsets.');
          }
          sectionEntries.push(
            status.value === 'n'
              ? { type: 1, objectNumber, generation, offset: objectOffset }
              : { type: 0, objectNumber },
          );
        }
      }
      trailer = reader.readValue();
      pdfDict(trailer);
    } else {
      const record = parsePdfObjectAt(bytes, offset);
      const dictionary = pdfDict(record.value);
      if (pdfName(dictionary.get('Type')) !== 'XRef' || record.streamDataStart === null) {
        validation('The PDF startxref does not identify a cross-reference section.');
      }
      const stream = readPdfStream(bytes, record, new Map(), true);
      const decoded = decodePdfStream(stream, dictionary, PDF_MAX_XREF_STREAM_BYTES);
      sectionEntries.push(...parsePdfXrefStream(decoded, dictionary));
      trailer = record.value;
    }
    trailers.push(trailer);
    for (const entry of sectionEntries) {
      const existing = entries.get(entry.objectNumber);
      if (!existing || (replaceFreeWithCompressed && existing.type === 0 && entry.type === 2)) {
        entries.set(entry.objectNumber, entry);
      }
    }
    if (entries.size > PDF_MAX_OBJECTS)
      validation('The PDF has too many cross-referenced objects.');
    const dictionary = pdfDict(trailer);
    const hybrid = optionalPdfInteger(dictionary.get('XRefStm'));
    const previous = optionalPdfInteger(dictionary.get('Prev'));
    if (hybrid !== null) visit(hybrid, true);
    if (previous !== null) visit(previous);
  };
  visit(startXref);
  return { entries, trailers };
}

function parsePdfXrefStream(bytes: Uint8Array, dictionary: Map<string, PdfValue>): PdfXrefEntry[] {
  const widths = pdfIntegerArray(dictionary.get('W'));
  if (
    widths.length !== 3 ||
    widths.some((width) => width < 0 || width > 6) ||
    widths.every((width) => width === 0)
  ) {
    validation('The PDF xref stream field widths are unsupported.');
  }
  const size = pdfInteger(dictionary.get('Size'));
  const ranges = dictionary.has('Index') ? pdfIntegerArray(dictionary.get('Index')) : [0, size];
  if (ranges.length % 2 !== 0) validation('The PDF xref stream index is malformed.');
  const recordSize = widths.reduce((total, width) => total + width, 0);
  const entries: PdfXrefEntry[] = [];
  let cursor = 0;
  for (let range = 0; range < ranges.length; range += 2) {
    const first = ranges[range] ?? -1;
    const count = ranges[range + 1] ?? -1;
    if (first < 0 || count < 0 || first + count > PDF_MAX_OBJECTS) {
      validation('The PDF xref stream range exceeds bounded limits.');
    }
    for (let index = 0; index < count; index += 1) {
      if (cursor + recordSize > bytes.byteLength) validation('The PDF xref stream is truncated.');
      const type = widths[0] === 0 ? 1 : readBigEndian(bytes, cursor, widths[0] ?? 0);
      cursor += widths[0] ?? 0;
      const fieldTwo = readBigEndian(bytes, cursor, widths[1] ?? 0);
      cursor += widths[1] ?? 0;
      const fieldThree = readBigEndian(bytes, cursor, widths[2] ?? 0);
      cursor += widths[2] ?? 0;
      const objectNumber = first + index;
      if (type === 0) entries.push({ type: 0, objectNumber });
      else if (type === 1)
        entries.push({ type: 1, objectNumber, offset: fieldTwo, generation: fieldThree });
      else if (type === 2)
        entries.push({ type: 2, objectNumber, objectStream: fieldTwo, index: fieldThree });
      else validation('The PDF xref stream contains an unknown entry type.');
    }
  }
  if (cursor !== bytes.byteLength) validation('The PDF xref stream has trailing entry data.');
  return entries;
}

function readPdfObjects(
  bytes: Uint8Array,
  entries: Map<number, PdfXrefEntry>,
): Map<string, PdfObjectRecord> {
  const objects = new Map<string, PdfObjectRecord>();
  const offsets = new Set<number>();
  for (const entry of entries.values()) {
    if (entry.type !== 1) continue;
    if (offsets.has(entry.offset)) validation('The PDF xref table aliases object offsets.');
    offsets.add(entry.offset);
    const record = parsePdfObjectAt(bytes, entry.offset, entry.objectNumber, entry.generation);
    objects.set(pdfObjectKey(record.objectNumber, record.generation), record);
  }
  return objects;
}

function parsePdfObjectAt(
  bytes: Uint8Array,
  offset: number,
  expectedObject?: number,
  expectedGeneration?: number,
): PdfObjectRecord {
  const reader = new PdfTokenReader(bytes, offset);
  const objectNumber = pdfTokenInteger(reader.read());
  const generation = pdfTokenInteger(reader.read());
  const marker = reader.read();
  if (
    marker?.kind !== 'word' ||
    marker.value !== 'obj' ||
    (expectedObject !== undefined && objectNumber !== expectedObject) ||
    (expectedGeneration !== undefined && generation !== expectedGeneration)
  ) {
    validation('A PDF xref entry does not identify its declared object.');
  }
  const value = reader.readValue();
  const closing = reader.read();
  if (closing?.kind === 'word' && closing.value === 'endobj') {
    return { objectNumber, generation, value, streamDataStart: null };
  }
  if (closing?.kind !== 'word' || closing.value !== 'stream' || value.kind !== 'dict') {
    validation('The PDF indirect object is not properly terminated.');
  }
  const streamDataStart = readPdfStreamStart(bytes, closing.end);
  return { objectNumber, generation, value, streamDataStart };
}

function readPdfStreamStart(bytes: Uint8Array, offset: number): number {
  if (bytes[offset] === 0x0d && bytes[offset + 1] === 0x0a) return offset + 2;
  if (bytes[offset] === 0x0a || bytes[offset] === 0x0d) return offset + 1;
  validation('A PDF stream keyword must be followed by an end-of-line marker.');
}

function readPdfStream(
  bytes: Uint8Array,
  record: PdfObjectRecord,
  objects: Map<string, PdfObjectRecord>,
  requireDirectLength = false,
): Uint8Array {
  if (record.streamDataStart === null) validation('The PDF object does not contain a stream.');
  const dictionary = pdfDict(record.value);
  const lengthValue = dictionary.get('Length');
  const length =
    lengthValue?.kind === 'number'
      ? pdfInteger(lengthValue)
      : requireDirectLength
        ? validation('The PDF cross-reference stream requires a direct bounded length.')
        : pdfInteger(resolvePdfReference(pdfReference(lengthValue), objects).value);
  const end = record.streamDataStart + length;
  if (length < 0 || end > bytes.byteLength) validation('The PDF stream length is invalid.');
  let markerOffset = end;
  if (bytes[markerOffset] === 0x0d && bytes[markerOffset + 1] === 0x0a) markerOffset += 2;
  else if (bytes[markerOffset] === 0x0a || bytes[markerOffset] === 0x0d) markerOffset += 1;
  if (!asciiKeywordAt(bytes, markerOffset, 'endstream')) {
    validation('The PDF stream length does not align with endstream.');
  }
  const reader = new PdfTokenReader(bytes, markerOffset + 'endstream'.length);
  const endObject = reader.read();
  if (endObject?.kind !== 'word' || endObject.value !== 'endobj') {
    validation('The PDF stream object is not properly terminated.');
  }
  return bytes.subarray(record.streamDataStart, end);
}

function decodePdfStream(
  bytes: Uint8Array,
  dictionary: Map<string, PdfValue>,
  maximumBytes: number,
): Uint8Array {
  const filter = dictionary.get('Filter');
  if (!filter) {
    if (bytes.byteLength > maximumBytes)
      validation('A PDF decoded stream exceeds its bounded limit.');
    return bytes;
  }
  const filters =
    filter.kind === 'array' ? filter.value.map((value) => pdfName(value)) : [pdfName(filter)];
  if (filters.length !== 1 || (filters[0] !== 'FlateDecode' && filters[0] !== 'Fl')) {
    validation('The PDF structural stream uses an unsupported filter.');
  }
  const decodeParameters = dictionary.get('DecodeParms');
  if (
    decodeParameters &&
    !(decodeParameters.kind === 'keyword' && decodeParameters.value === 'null')
  ) {
    validation('The PDF structural stream uses unsupported decode parameters.');
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    const inflater = new Unzlib((chunk) => {
      length += chunk.byteLength;
      if (length > maximumBytes) validation('A PDF decoded stream exceeds its bounded limit.');
      chunks.push(chunk);
    });
    if (bytes.byteLength === 0) inflater.push(new Uint8Array(), true);
    for (let offset = 0; offset < bytes.byteLength; offset += INFLATE_INPUT_CHUNK_BYTES) {
      const end = Math.min(offset + INFLATE_INPUT_CHUNK_BYTES, bytes.byteLength);
      inflater.push(bytes.subarray(offset, end), end === bytes.byteLength);
    }
  } catch (error) {
    if (error instanceof ForgeOpsError) throw error;
    validation('The PDF structural stream cannot be safely decompressed.');
  }
  return Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
    length,
  );
}

function readCompressedPdfObjects(
  bytes: Uint8Array,
  entries: Map<number, PdfXrefEntry>,
  objects: Map<string, PdfObjectRecord>,
): void {
  const groups = new Map<number, { objectNumber: number; index: number }[]>();
  for (const entry of entries.values()) {
    if (entry.type !== 2) continue;
    const group = groups.get(entry.objectStream) ?? [];
    group.push({ objectNumber: entry.objectNumber, index: entry.index });
    groups.set(entry.objectStream, group);
  }
  let totalDecoded = 0;
  for (const [objectStreamNumber, members] of groups) {
    const xref = entries.get(objectStreamNumber);
    if (xref?.type !== 1) validation('A PDF object stream is not directly cross-referenced.');
    const record = objects.get(pdfObjectKey(objectStreamNumber, xref.generation));
    if (!record) validation('A PDF object stream is missing.');
    const dictionary = pdfDict(record.value);
    if (pdfName(dictionary.get('Type')) !== 'ObjStm')
      validation('A compressed PDF object has an invalid container.');
    const count = pdfInteger(dictionary.get('N'));
    const first = pdfInteger(dictionary.get('First'));
    if (count < 1 || count > PDF_MAX_OBJECTS || first < 0) {
      validation('The PDF object stream header exceeds bounded limits.');
    }
    const encoded = readPdfStream(bytes, record, objects, true);
    const decoded = decodePdfStream(encoded, dictionary, PDF_MAX_OBJECT_STREAM_BYTES);
    totalDecoded += decoded.byteLength;
    if (totalDecoded > PDF_MAX_OBJECT_STREAM_BYTES) {
      validation('The PDF object streams exceed the combined bounded limit.');
    }
    if (first > decoded.byteLength) validation('The PDF object stream header is truncated.');
    const headerReader = new PdfTokenReader(decoded, 0, first);
    const objectNumbers: number[] = [];
    const offsets: number[] = [];
    for (let index = 0; index < count; index += 1) {
      objectNumbers.push(pdfTokenInteger(headerReader.read()));
      offsets.push(pdfTokenInteger(headerReader.read()));
    }
    if (headerReader.read() !== null)
      validation('The PDF object stream header has trailing tokens.');
    for (const member of members) {
      if (
        member.index < 0 ||
        member.index >= count ||
        objectNumbers[member.index] !== member.objectNumber
      ) {
        validation('The PDF object stream index disagrees with its xref entry.');
      }
      const start = first + (offsets[member.index] ?? -1);
      const nextOffset = offsets[member.index + 1];
      const end = nextOffset === undefined ? decoded.byteLength : first + nextOffset;
      if (start < first || end < start || end > decoded.byteLength) {
        validation('The PDF object stream offsets are invalid.');
      }
      const valueReader = new PdfTokenReader(decoded, start, end);
      const value = valueReader.readValue();
      if (valueReader.read() !== null) validation('A compressed PDF object has trailing tokens.');
      objects.set(pdfObjectKey(member.objectNumber, 0), {
        objectNumber: member.objectNumber,
        generation: 0,
        value,
        streamDataStart: null,
      });
    }
  }
}

function countPdfPageTree(
  reference: Extract<PdfValue, { kind: 'ref' }>,
  objects: Map<string, PdfObjectRecord>,
  visited: Set<string>,
  expectedParent: Extract<PdfValue, { kind: 'ref' }> | null,
): number {
  const key = pdfObjectKey(reference.objectNumber, reference.generation);
  if (visited.has(key)) validation('The PDF page tree contains a cycle or duplicate node.');
  visited.add(key);
  const dictionary = pdfDict(resolvePdfReference(reference, objects).value);
  if (expectedParent) {
    const parent = pdfReference(dictionary.get('Parent'));
    if (
      parent.objectNumber !== expectedParent.objectNumber ||
      parent.generation !== expectedParent.generation
    ) {
      validation('A PDF page-tree node has an inconsistent parent.');
    }
  }
  const type = pdfName(dictionary.get('Type'));
  if (type === 'Page') return 1;
  if (type !== 'Pages') validation('The PDF page tree references a non-page object.');
  const kids = pdfArray(dictionary.get('Kids'));
  let count = 0;
  for (const child of kids) {
    count += countPdfPageTree(pdfReference(child), objects, visited, reference);
    if (count > SOURCE_UPLOAD_MAX_PDF_PAGES) {
      validation(`PDF uploads may not exceed ${SOURCE_UPLOAD_MAX_PDF_PAGES} pages.`);
    }
  }
  if (pdfInteger(dictionary.get('Count')) !== count) {
    validation('The PDF page-tree count is inconsistent with its children.');
  }
  return count;
}

function resolvePdfReference(
  reference: Extract<PdfValue, { kind: 'ref' }>,
  objects: Map<string, PdfObjectRecord>,
): PdfObjectRecord {
  const object = objects.get(pdfObjectKey(reference.objectNumber, reference.generation));
  if (!object) validation('The PDF contains an unresolved indirect reference.');
  return object;
}

function pdfObjectKey(objectNumber: number, generation: number): string {
  return `${objectNumber}:${generation}`;
}

function pdfDict(value: PdfValue | undefined): Map<string, PdfValue> {
  if (value?.kind !== 'dict') validation('The PDF requires a dictionary in this position.');
  return value.value;
}

function pdfArray(value: PdfValue | undefined): PdfValue[] {
  if (value?.kind !== 'array') validation('The PDF requires an array in this position.');
  return value.value;
}

function pdfIntegerArray(value: PdfValue | undefined): number[] {
  return pdfArray(value).map((entry) => pdfInteger(entry));
}

function pdfName(value: PdfValue | undefined): string {
  if (value?.kind !== 'name') validation('The PDF requires a name in this position.');
  return value.value;
}

function pdfReference(value: PdfValue | undefined): Extract<PdfValue, { kind: 'ref' }> {
  if (value?.kind !== 'ref') validation('The PDF requires an indirect reference in this position.');
  return value;
}

function pdfInteger(value: PdfValue | undefined): number {
  if (value?.kind !== 'number' || !Number.isSafeInteger(value.value)) {
    validation('The PDF requires a bounded integer in this position.');
  }
  return value.value;
}

function optionalPdfInteger(value: PdfValue | undefined): number | null {
  return value === undefined ? null : pdfInteger(value);
}

function pdfTokenInteger(token: PdfToken | null): number {
  if (token?.kind !== 'number') validation('The PDF requires an integer token in this position.');
  const value = Number(token.value);
  if (!Number.isSafeInteger(value)) validation('The PDF contains an out-of-range integer token.');
  return value;
}

function readBigEndian(bytes: Uint8Array, offset: number, width: number): number {
  let value = 0;
  for (let index = 0; index < width; index += 1) value = value * 256 + (bytes[offset + index] ?? 0);
  if (!Number.isSafeInteger(value)) validation('A PDF xref stream integer exceeds safe bounds.');
  return value;
}

function asciiKeywordAt(bytes: Uint8Array, offset: number, keyword: string): boolean {
  if (offset < 0 || offset + keyword.length > bytes.byteLength) return false;
  for (let index = 0; index < keyword.length; index += 1) {
    if (bytes[offset + index] !== keyword.charCodeAt(index)) return false;
  }
  const following = bytes[offset + keyword.length];
  return following === undefined || isPdfWhitespace(following) || isPdfDelimiter(following);
}

function isPdfWhitespace(byte: number): boolean {
  return byte === 0 || byte === 9 || byte === 10 || byte === 12 || byte === 13 || byte === 32;
}

function isPdfDelimiter(byte: number): boolean {
  return (
    byte === 0x28 ||
    byte === 0x29 ||
    byte === 0x3c ||
    byte === 0x3e ||
    byte === 0x5b ||
    byte === 0x5d ||
    byte === 0x7b ||
    byte === 0x7d ||
    byte === 0x2f ||
    byte === 0x25
  );
}

function isAsciiHex(byte: number): boolean {
  return (
    (byte >= 0x30 && byte <= 0x39) ||
    (byte >= 0x41 && byte <= 0x46) ||
    (byte >= 0x61 && byte <= 0x66)
  );
}

type JsonContext =
  | { kind: 'OBJECT'; phase: 'KEY_OR_END' | 'KEY' | 'COLON' | 'VALUE' | 'COMMA_OR_END' }
  | { kind: 'ARRAY'; phase: 'VALUE_OR_END' | 'VALUE' | 'COMMA_OR_END' };
type JsonLexicalState = 'DEFAULT' | 'STRING' | 'ESCAPE' | 'UNICODE' | 'NUMBER' | 'LITERAL';

/** Complete incremental JSON grammar validator with bounded nesting and token memory. */
class StreamingJsonValidator {
  private readonly stack: JsonContext[] = [];
  private state: JsonLexicalState = 'DEFAULT';
  private root: 'VALUE' | 'END' = 'VALUE';
  private token = '';
  private literal = '';
  private unicodeRemaining = 0;
  private stringIsKey = false;

  feed(text: string): void {
    let index = 0;
    while (index < text.length) {
      const consumed = this.feedCharacter(text[index] ?? '');
      if (consumed) index += 1;
    }
  }

  finish(): void {
    if (this.state === 'NUMBER') this.finishNumber();
    if (this.state !== 'DEFAULT' || this.stack.length !== 0 || this.root !== 'END') {
      validation('JSON uploads must contain one complete object or array.');
    }
  }

  private feedCharacter(character: string): boolean {
    if (this.state === 'STRING') {
      const codePoint = character.codePointAt(0) ?? 0;
      if (codePoint <= 31) validation('JSON strings may not contain control characters.');
      if (character === '"') {
        this.state = 'DEFAULT';
        this.finishString();
      } else if (character === '\\') {
        this.state = 'ESCAPE';
      }
      return true;
    }
    if (this.state === 'ESCAPE') {
      if ('"\\/bfnrt'.includes(character)) {
        this.state = 'STRING';
      } else if (character === 'u') {
        this.state = 'UNICODE';
        this.unicodeRemaining = 4;
      } else {
        validation('JSON contains an invalid string escape.');
      }
      return true;
    }
    if (this.state === 'UNICODE') {
      if (!/[A-Fa-f0-9]/u.test(character)) validation('JSON contains an invalid Unicode escape.');
      this.unicodeRemaining -= 1;
      if (this.unicodeRemaining === 0) this.state = 'STRING';
      return true;
    }
    if (this.state === 'NUMBER') {
      if (/[0-9eE+.-]/u.test(character)) {
        this.token += character;
        if (this.token.length > 400) validation('JSON numeric token exceeds the bounded limit.');
        return true;
      }
      this.finishNumber();
      return false;
    }
    if (this.state === 'LITERAL') {
      this.token += character;
      if (!this.literal.startsWith(this.token)) validation('JSON contains an invalid literal.');
      if (this.token === this.literal) {
        this.state = 'DEFAULT';
        this.consumeValue();
      }
      return true;
    }
    if (/\s/u.test(character)) return true;
    if (character === '{' || character === '[') {
      this.beginContainer(character === '{' ? 'OBJECT' : 'ARRAY');
      return true;
    }
    if (character === '}' || character === ']') {
      this.endContainer(character);
      return true;
    }
    if (character === ':') {
      const context = this.stack.at(-1);
      if (context?.kind !== 'OBJECT' || context.phase !== 'COLON') {
        validation('JSON contains a misplaced colon.');
      }
      context.phase = 'VALUE';
      return true;
    }
    if (character === ',') {
      const context = this.stack.at(-1);
      if (!context || context.phase !== 'COMMA_OR_END') {
        validation('JSON contains a misplaced comma.');
      }
      context.phase = context.kind === 'OBJECT' ? 'KEY' : 'VALUE';
      return true;
    }
    if (character === '"') {
      if (this.stack.length === 0) validation('JSON root must be an object or array.');
      const context = this.stack.at(-1);
      this.stringIsKey =
        context?.kind === 'OBJECT' && (context.phase === 'KEY_OR_END' || context.phase === 'KEY');
      if (!this.stringIsKey) this.requireValuePosition();
      this.state = 'STRING';
      return true;
    }
    if (character === '-' || /[0-9]/u.test(character)) {
      if (this.stack.length === 0) validation('JSON root must be an object or array.');
      this.requireValuePosition();
      this.state = 'NUMBER';
      this.token = character;
      return true;
    }
    if (character === 't' || character === 'f' || character === 'n') {
      if (this.stack.length === 0) validation('JSON root must be an object or array.');
      this.requireValuePosition();
      this.state = 'LITERAL';
      this.literal = character === 't' ? 'true' : character === 'f' ? 'false' : 'null';
      this.token = character;
      return true;
    }
    validation('JSON contains an invalid token.');
  }

  private beginContainer(kind: JsonContext['kind']): void {
    if (this.stack.length === 0 && this.root !== 'VALUE') {
      validation('JSON may contain only one root value.');
    }
    this.requireValuePosition();
    this.consumeValue();
    if (this.stack.length >= 256) validation('JSON nesting exceeds the bounded limit.');
    this.stack.push(
      kind === 'OBJECT' ? { kind, phase: 'KEY_OR_END' } : { kind, phase: 'VALUE_OR_END' },
    );
  }

  private endContainer(character: string): void {
    const context = this.stack.at(-1);
    const valid =
      context?.kind === 'OBJECT'
        ? character === '}' && (context.phase === 'KEY_OR_END' || context.phase === 'COMMA_OR_END')
        : character === ']' &&
          (context?.phase === 'VALUE_OR_END' || context?.phase === 'COMMA_OR_END');
    if (!valid) validation('JSON container structure is invalid.');
    this.stack.pop();
  }

  private finishString(): void {
    const context = this.stack.at(-1);
    if (this.stringIsKey) {
      if (context?.kind !== 'OBJECT') validation('JSON object key is out of scope.');
      context.phase = 'COLON';
    } else {
      this.consumeValue();
    }
    this.stringIsKey = false;
  }

  private finishNumber(): void {
    if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/u.test(this.token)) {
      validation('JSON contains an invalid number.');
    }
    this.state = 'DEFAULT';
    this.token = '';
    this.consumeValue();
  }

  private requireValuePosition(): void {
    const context = this.stack.at(-1);
    if (!context) {
      if (this.root !== 'VALUE') validation('JSON may contain only one root value.');
      return;
    }
    const valid =
      context.kind === 'OBJECT'
        ? context.phase === 'VALUE'
        : context.phase === 'VALUE' || context.phase === 'VALUE_OR_END';
    if (!valid) validation('JSON value is not valid in this position.');
  }

  private consumeValue(): void {
    const context = this.stack.at(-1);
    if (!context) {
      this.root = 'END';
      return;
    }
    context.phase = 'COMMA_OR_END';
  }
}

function canonicalMediaType(extension: SourceExtension): SourceMediaType {
  switch (extension) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'txt':
      return 'text/plain';
    case 'md':
      return 'text/markdown';
    case 'csv':
      return 'text/csv';
    case 'json':
      return 'application/json';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasUnsafeFileNameCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return character === '\\' || character === '/' || codePoint <= 31 || codePoint === 127;
  });
}

function isRetention(value: unknown): value is SourceUploadMetadata['retention'] {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value).sort();
  if (value['policy'] === 'PROJECT_LIFETIME') {
    return keys.length === 1 && keys[0] === 'policy';
  }
  return (
    value['policy'] === 'DAYS_AFTER_UPLOAD' &&
    keys.length === 2 &&
    keys[0] === 'days' &&
    keys[1] === 'policy' &&
    typeof value['days'] === 'number' &&
    Number.isInteger(value['days']) &&
    value['days'] >= 1 &&
    value['days'] <= 3_650
  );
}

function validation(message: string): never {
  throw new ForgeOpsError('VALIDATION', message);
}
