// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Unzip, UnzipInflate, type UnzipFile } from 'fflate';

import {
  SourceCanonicalizationError,
  type ParsedSourcePart,
  type ParsedSourceUnit,
  type SourceParser,
  type SourceParserInput,
  type SourceParserOutput,
} from './source-canonicalization.contract';

const MAX_ARCHIVE_ENTRIES = 2_048;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const MAX_DOCUMENT_XML_BYTES = 64 * 1024 * 1024;
const MAX_BLOCKS = 1_000_000;
const ZIP_INPUT_CHUNK_BYTES = 4 * 1024;
const EXTRACTED_PARTS = new Set([
  '[Content_Types].xml',
  '_rels/.rels',
  'word/document.xml',
  'word/styles.xml',
  'word/numbering.xml',
]);

function corrupt(message: string): never {
  throw new SourceCanonicalizationError('CORRUPT_SOURCE', message);
}

function decodeXml(bytes: Uint8Array, partName: string): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/iu.test(text)) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        `${partName} contains a prohibited XML declaration.`,
      );
    }
    assertWellFormedXml(text, partName);
    return text;
  } catch (error) {
    if (error instanceof SourceCanonicalizationError) throw error;
    throw new SourceCanonicalizationError('INVALID_UTF8', `${partName} is not strict UTF-8.`);
  }
}

function scanTagEnd(xml: string, start: number): number {
  let quote: '"' | "'" | null = null;
  for (let index = start + 1; index < xml.length; index += 1) {
    const character = xml[index];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") quote = character;
    else if (character === '>') return index;
  }
  return -1;
}

function assertWellFormedXml(xml: string, partName: string): void {
  const stack: string[] = [];
  let cursor = 0;
  while (cursor < xml.length) {
    const open = xml.indexOf('<', cursor);
    if (open < 0) break;
    if (xml.startsWith('<!--', open)) {
      const end = xml.indexOf('-->', open + 4);
      if (end < 0) corrupt(`${partName} has an unterminated comment.`);
      cursor = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', open)) {
      const end = xml.indexOf(']]>', open + 9);
      if (end < 0) corrupt(`${partName} has unterminated CDATA.`);
      cursor = end + 3;
      continue;
    }
    if (xml.startsWith('<?', open)) {
      const end = xml.indexOf('?>', open + 2);
      if (end < 0) corrupt(`${partName} has an unterminated processing instruction.`);
      cursor = end + 2;
      continue;
    }
    const end = scanTagEnd(xml, open);
    if (end < 0) corrupt(`${partName} has an unterminated XML tag.`);
    const token = xml.slice(open + 1, end).trim();
    if (token.startsWith('!')) corrupt(`${partName} contains unsupported XML markup.`);
    const closing = token.startsWith('/');
    const selfClosing = token.endsWith('/');
    const name = /^\/?([^\s/>]+)/u.exec(token)?.[1];
    if (!name) corrupt(`${partName} contains an invalid XML tag.`);
    if (closing) {
      if (stack.pop() !== name) corrupt(`${partName} has mismatched XML tags.`);
    } else if (!selfClosing) {
      stack.push(name);
      if (stack.length > 512) {
        throw new SourceCanonicalizationError(
          'LIMIT_EXCEEDED',
          `${partName} exceeds the XML nesting limit.`,
        );
      }
    }
    cursor = end + 1;
  }
  if (stack.length > 0) corrupt(`${partName} has unclosed XML tags.`);
}

function wordPrefix(xml: string): string {
  const namespace =
    /xmlns(?::([A-Za-z_][\w.-]*))?=["']http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main["']/u.exec(
      xml,
    );
  if (!namespace) corrupt('word/document.xml does not declare the WordprocessingML namespace.');
  return namespace[1] ? `${namespace[1]}:` : '';
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function attribute(tag: string, prefix: string, name: string): string | null {
  const expression = new RegExp(
    `(?:${escapeRegex(prefix)}${name}|${name})\\s*=\\s*["']([^"']*)["']`,
    'u',
  );
  return expression.exec(tag)?.[1] ?? null;
}

function decodeEntities(value: string): string {
  const decoded: string[] = [];
  let cursor = 0;
  while (cursor < value.length) {
    const ampersand = value.indexOf('&', cursor);
    if (ampersand < 0) {
      decoded.push(value.slice(cursor));
      break;
    }
    decoded.push(value.slice(cursor, ampersand));
    const semicolon = value.indexOf(';', ampersand + 1);
    if (semicolon < 0) corrupt('word/document.xml contains an unescaped ampersand.');
    const entity = value.slice(ampersand + 1, semicolon);
    if (entity === 'amp') decoded.push('&');
    else if (entity === 'lt') decoded.push('<');
    else if (entity === 'gt') decoded.push('>');
    else if (entity === 'quot') decoded.push('"');
    else if (entity === 'apos') decoded.push("'");
    else if (/^#x[0-9a-fA-F]+$/u.test(entity) || /^#[0-9]+$/u.test(entity)) {
      const numeric = entity.startsWith('#x')
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (
        !Number.isSafeInteger(numeric) ||
        numeric < 0 ||
        numeric > 0x10ffff ||
        (numeric >= 0xd800 && numeric <= 0xdfff)
      ) {
        corrupt('word/document.xml contains an invalid character entity.');
      }
      decoded.push(String.fromCodePoint(numeric));
    } else {
      corrupt('word/document.xml contains an unknown entity.');
    }
    cursor = semicolon + 1;
  }
  return decoded.join('');
}

function assertSupportedParagraph(xml: string, prefix: string): void {
  const escaped = escapeRegex(prefix);
  if (
    new RegExp(`<${escaped}(?:drawing|object|pict|altChunk|instrText)(?:\\s|/|>)`, 'u').test(xml)
  ) {
    throw new SourceCanonicalizationError(
      'AMBIGUOUS_SOURCE',
      'DOCX paragraph contains unsupported semantic or graphical content.',
    );
  }
}

function paragraphText(xml: string, prefix: string): string {
  const escaped = escapeRegex(prefix);
  const token = new RegExp(
    `<${escaped}t(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}t\\s*>|<${escaped}(tab|br)(?:\\s[^>]*)?/\\s*>`,
    'gu',
  );
  const parts: string[] = [];
  for (const match of xml.matchAll(token)) {
    if (match[2] === 'tab') parts.push('\t');
    else if (match[2] === 'br') parts.push('\n');
    else parts.push(decodeEntities(match[1] ?? ''));
  }
  return parts.join('');
}

function paragraphKind(
  xml: string,
  prefix: string,
): { kind: 'HEADING' | 'LIST_ITEM' | 'PARAGRAPH'; headingLevel: number | null } {
  const escaped = escapeRegex(prefix);
  const styleTag = new RegExp(`<${escaped}pStyle(?:\\s[^>]*)?/\\s*>`, 'u').exec(xml)?.[0];
  const style = styleTag ? attribute(styleTag, prefix, 'val') : null;
  const heading = style ? /^Heading([1-9])$/iu.exec(style) : null;
  if (heading) return { kind: 'HEADING', headingLevel: Number(heading[1]) };
  if (new RegExp(`<${escaped}numPr(?:\\s|/|>)`, 'u').test(xml)) {
    return { kind: 'LIST_ITEM', headingLevel: null };
  }
  return { kind: 'PARAGRAPH', headingLevel: null };
}

function tableCellMetadata(
  xml: string,
  prefix: string,
): { columnSpan: number; verticalMerge: 'NONE' | 'RESTART' | 'CONTINUE' } {
  const escaped = escapeRegex(prefix);
  const spanTag = new RegExp(`<${escaped}gridSpan(?:\\s[^>]*)?/\\s*>`, 'u').exec(xml)?.[0];
  const rawSpan = spanTag ? attribute(spanTag, prefix, 'val') : null;
  const columnSpan = rawSpan === null ? 1 : Number(rawSpan);
  if (!Number.isSafeInteger(columnSpan) || columnSpan < 1 || columnSpan > 10_000) {
    corrupt('word/document.xml contains an invalid table grid span.');
  }
  const mergeTag = new RegExp(`<${escaped}vMerge(?:\\s[^>]*)?/\\s*>`, 'u').exec(xml)?.[0];
  if (!mergeTag) return { columnSpan, verticalMerge: 'NONE' };
  const merge = attribute(mergeTag, prefix, 'val');
  if (merge === null || merge.toLowerCase() === 'continue') {
    return { columnSpan, verticalMerge: 'CONTINUE' };
  }
  if (merge.toLowerCase() === 'restart') return { columnSpan, verticalMerge: 'RESTART' };
  corrupt('word/document.xml contains an invalid vertical merge value.');
}

function assertSafeArchivePath(name: string): void {
  const path = name.endsWith('/') ? name.slice(0, -1) : name;
  if (
    path.length === 0 ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.startsWith('/') ||
    /^[A-Za-z]:/u.test(path) ||
    path.split('/').some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    throw new SourceCanonicalizationError(
      'CORRUPT_SOURCE',
      'DOCX package contains an unsafe archive entry path.',
    );
  }
}

function packageParts(bytes: Uint8Array): Record<string, Uint8Array> {
  let entryCount = 0;
  let claimedTotalSize = 0;
  let actualTotalSize = 0;
  const seenNames = new Set<string>();
  const extracted: Record<string, Uint8Array> = {};
  try {
    const archive = new Unzip((file: UnzipFile) => {
      entryCount += 1;
      assertSafeArchivePath(file.name);
      if (seenNames.has(file.name)) {
        throw new SourceCanonicalizationError(
          'AMBIGUOUS_SOURCE',
          'DOCX package contains a duplicate archive entry.',
        );
      }
      seenNames.add(file.name);

      if (file.originalSize !== undefined) {
        if (!Number.isSafeInteger(file.originalSize) || file.originalSize < 0) {
          throw new SourceCanonicalizationError(
            'CORRUPT_SOURCE',
            'DOCX package contains an invalid archive entry size.',
          );
        }
        claimedTotalSize += file.originalSize;
      }
      if (entryCount > MAX_ARCHIVE_ENTRIES || claimedTotalSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new SourceCanonicalizationError(
          'LIMIT_EXCEEDED',
          'DOCX package exceeds bounded archive limits.',
        );
      }

      const folded = file.name.toLowerCase();
      if (folded === 'encryptioninfo' || folded === 'encryptedpackage') {
        throw new SourceCanonicalizationError(
          'ENCRYPTED_SOURCE',
          'Encrypted DOCX packages cannot enter canonicalization.',
        );
      }
      if (
        file.name === 'word/document.xml' &&
        file.originalSize !== undefined &&
        file.originalSize > MAX_DOCUMENT_XML_BYTES
      ) {
        throw new SourceCanonicalizationError(
          'LIMIT_EXCEEDED',
          'word/document.xml exceeds the bounded XML limit.',
        );
      }
      if (!EXTRACTED_PARTS.has(file.name)) return;

      const chunks: Uint8Array[] = [];
      let partSize = 0;
      file.ondata = (error, data, final) => {
        if (error instanceof SourceCanonicalizationError) throw error;
        if (error) corrupt('DOCX package cannot be decoded.');
        partSize += data.byteLength;
        actualTotalSize += data.byteLength;
        if (
          actualTotalSize > MAX_TOTAL_UNCOMPRESSED_BYTES ||
          (file.name === 'word/document.xml' && partSize > MAX_DOCUMENT_XML_BYTES)
        ) {
          file.terminate();
          throw new SourceCanonicalizationError(
            'LIMIT_EXCEEDED',
            'DOCX package exceeds the actual expansion limit.',
          );
        }
        chunks.push(data);
        if (final) {
          const part = new Uint8Array(partSize);
          let offset = 0;
          for (const chunk of chunks) {
            part.set(chunk, offset);
            offset += chunk.byteLength;
          }
          extracted[file.name] = part;
        }
      };
      file.start();
    });
    archive.register(UnzipInflate);
    for (let offset = 0; offset < bytes.byteLength; offset += ZIP_INPUT_CHUNK_BYTES) {
      const end = Math.min(offset + ZIP_INPUT_CHUNK_BYTES, bytes.byteLength);
      archive.push(bytes.subarray(offset, end), end === bytes.byteLength);
    }
    return extracted;
  } catch (error) {
    if (error instanceof SourceCanonicalizationError) throw error;
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'DOCX package cannot be decoded.');
  }
}

export class DocxSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.docx';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['docx'] as const;
  readonly mediaTypes = [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ] as const;

  parse(input: SourceParserInput): SourceParserOutput {
    const parts = packageParts(input.bytes);
    if (!parts['[Content_Types].xml'] || !parts['_rels/.rels'] || !parts['word/document.xml']) {
      corrupt('DOCX package is missing a required OPC part.');
    }
    decodeXml(parts['[Content_Types].xml'], '[Content_Types].xml');
    decodeXml(parts['_rels/.rels'], '_rels/.rels');
    const document = decodeXml(parts['word/document.xml'], 'word/document.xml');
    const prefix = wordPrefix(document);
    const escaped = escapeRegex(prefix);
    const body = new RegExp(
      `<${escaped}body(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}body\\s*>`,
      'u',
    ).exec(document)?.[1];
    if (body === undefined) corrupt('word/document.xml has no document body.');

    const blockExpression = new RegExp(
      `<${escaped}(p|tbl)(?:\\s[^>]*)?>[\\s\\S]*?</${escaped}\\1\\s*>`,
      'gu',
    );
    const units: ParsedSourceUnit[] = [];
    const headings: string[] = [];
    let blockNumber = 0;
    let tableNumber = 0;
    let bodyCursor = 0;
    for (const blockMatch of body.matchAll(blockExpression)) {
      const matchIndex = blockMatch.index;
      if (matchIndex === undefined) corrupt('DOCX block has no source position.');
      if (body.slice(bodyCursor, matchIndex).trim().length > 0) {
        throw new SourceCanonicalizationError(
          'AMBIGUOUS_SOURCE',
          'DOCX body contains unsupported content outside paragraphs and tables.',
        );
      }
      bodyCursor = matchIndex + blockMatch[0].length;
      blockNumber += 1;
      if (blockNumber > MAX_BLOCKS) {
        throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'DOCX block limit exceeded.');
      }
      const block = blockMatch[0];
      if (blockMatch[1] === 'p') {
        assertSupportedParagraph(block, prefix);
        const text = paragraphText(block, prefix);
        const classification = paragraphKind(block, prefix);
        if (classification.kind === 'HEADING' && classification.headingLevel !== null) {
          headings.splice(classification.headingLevel - 1);
          headings[classification.headingLevel - 1] = text;
        }
        const section = headings.filter((value) => value.length > 0).join(' / ') || null;
        units.push({
          ordinal: units.length,
          label: `block:${blockNumber}`,
          kind: 'BLOCK',
          state: text.length > 0 ? 'TEXT' : 'EMPTY_CONFIRMED',
          parts: [
            {
              text,
              locator: {
                kind: 'DOCX',
                block: blockNumber,
                blockKind: classification.kind,
                section,
                table: null,
                row: null,
                column: null,
                columnSpan: null,
                verticalMerge: 'NONE',
              },
            },
          ],
          partSeparator: '',
        });
        continue;
      }

      tableNumber += 1;
      const rowExpression = new RegExp(
        `<${escaped}tr(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}tr\\s*>`,
        'gu',
      );
      let rowNumber = 0;
      for (const rowMatch of block.matchAll(rowExpression)) {
        rowNumber += 1;
        const cellExpression = new RegExp(
          `<${escaped}tc(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}tc\\s*>`,
          'gu',
        );
        const rowParts: ParsedSourcePart[] = [];
        let columnNumber = 0;
        for (const cellMatch of (rowMatch[1] ?? '').matchAll(cellExpression)) {
          columnNumber += 1;
          const cell = cellMatch[0];
          if (new RegExp(`<${escaped}tbl(?:\\s|>)`, 'u').test(cell)) {
            throw new SourceCanonicalizationError(
              'AMBIGUOUS_SOURCE',
              'Nested DOCX tables require an explicit parser profile.',
            );
          }
          const paragraphs = [
            ...cell.matchAll(
              new RegExp(`<${escaped}p(?:\\s[^>]*)?>[\\s\\S]*?</${escaped}p\\s*>`, 'gu'),
            ),
          ].map((match) => {
            assertSupportedParagraph(match[0], prefix);
            return paragraphText(match[0], prefix);
          });
          const metadata = tableCellMetadata(cell, prefix);
          rowParts.push({
            text: paragraphs.join('\n'),
            locator: {
              kind: 'DOCX',
              block: blockNumber,
              blockKind: 'TABLE_CELL',
              section: headings.filter((value) => value.length > 0).join(' / ') || null,
              table: tableNumber,
              row: rowNumber,
              column: columnNumber,
              columnSpan: metadata.columnSpan,
              verticalMerge: metadata.verticalMerge,
            },
          });
        }
        if (rowParts.length === 0) corrupt('DOCX table row contains no cells.');
        units.push({
          ordinal: units.length,
          label: `table:${tableNumber}:row:${rowNumber}`,
          kind: 'BLOCK',
          state: rowParts.some((part) => part.text.length > 0) ? 'TEXT' : 'EMPTY_CONFIRMED',
          parts: rowParts,
          partSeparator: '\t',
        });
      }
      if (rowNumber === 0) corrupt('DOCX table contains no rows.');
    }
    if (blockNumber === 0) corrupt('DOCX document body contains no supported blocks.');
    const trailingBody = body
      .slice(bodyCursor)
      .replace(
        new RegExp(
          `<${escaped}sectPr(?:\\s[^>]*)?(?:/\\s*>|>[\\s\\S]*?</${escaped}sectPr\\s*>)`,
          'gu',
        ),
        '',
      );
    if (trailingBody.trim().length > 0) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        'DOCX body contains unaccounted trailing content.',
      );
    }
    return {
      parserId: this.parserId,
      parserVersion: this.parserVersion,
      accountingKind: 'BLOCK',
      units,
      ocrDisposition: 'NOT_APPLICABLE',
      ocrProvenance: null,
    };
  }
}
