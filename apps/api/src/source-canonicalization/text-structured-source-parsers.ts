// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SourceCanonicalizationError,
  type ParsedSourcePart,
  type ParsedSourceUnit,
  type SourceLocator,
  type SourceParser,
  type SourceParserInput,
  type SourceParserOutput,
} from './source-canonicalization.contract';

const MAX_CSV_ROWS = 100_000;
const MAX_CSV_COLUMNS = 10_000;
const MAX_CSV_CELLS = 1_000_000;
const MAX_JSON_DEPTH = 100;
const MAX_JSON_NODES = 1_000_000;

function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.includes(0)) {
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'Text source contains NUL bytes.');
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SourceCanonicalizationError('INVALID_UTF8', 'Text source is not strict UTF-8.');
  }
  if (text.startsWith('\ufeff')) text = text.slice(1);
  if (text.includes('\ufeff')) {
    throw new SourceCanonicalizationError(
      'AMBIGUOUS_SOURCE',
      'A byte-order mark is permitted only at the start of a text source.',
    );
  }
  return text.replace(/\r\n/gu, '\n').replace(/\r/gu, '\n');
}

function unit(
  ordinal: number,
  label: string,
  kind: ParsedSourceUnit['kind'],
  parts: readonly ParsedSourcePart[],
  partSeparator: ParsedSourceUnit['partSeparator'] = '',
): ParsedSourceUnit {
  return {
    ordinal,
    label,
    kind,
    state: parts.some((part) => part.text.length > 0) ? 'TEXT' : 'EMPTY_CONFIRMED',
    parts,
    partSeparator,
  };
}

function output(
  parser: SourceParser,
  accountingKind: ParsedSourceUnit['kind'],
  units: readonly ParsedSourceUnit[],
): SourceParserOutput {
  return {
    parserId: parser.parserId,
    parserVersion: parser.parserVersion,
    accountingKind,
    units,
    ocrDisposition: 'NOT_APPLICABLE',
    ocrProvenance: null,
  };
}

export class PlainTextSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.text';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['txt'] as const;
  readonly mediaTypes = ['text/plain'] as const;

  parse(input: SourceParserInput): SourceParserOutput {
    const lines = decodeUtf8(input.bytes).split('\n');
    return output(
      this,
      'LINE',
      lines.map((text, index) =>
        unit(index, `line:${index + 1}`, 'LINE', [
          { text, locator: { kind: 'TEXT', line: index + 1 } },
        ]),
      ),
    );
  }
}

export class MarkdownSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.markdown';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['md'] as const;
  readonly mediaTypes = ['text/markdown', 'text/plain'] as const;

  parse(input: SourceParserInput): SourceParserOutput {
    const headingPath: string[] = [];
    const lines = decodeUtf8(input.bytes).split('\n');
    const units = lines.map((text, index) => {
      const heading = /^(#{1,6})[ \t]+(.+?)\s*$/u.exec(text);
      let block: Extract<SourceLocator, { kind: 'MARKDOWN' }>['block'];
      if (text.length === 0) block = 'BLANK';
      else if (heading) {
        block = 'HEADING';
        const level = heading[1]?.length ?? 1;
        headingPath.splice(level - 1);
        headingPath[level - 1] = heading[2] ?? '';
      } else if (/^[ \t]*(?:[-+*]|[0-9]+[.)])[ \t]+/u.test(text)) block = 'LIST_ITEM';
      else if (/^[ \t]*\|.*\|[ \t]*$/u.test(text)) block = 'TABLE';
      else block = 'PARAGRAPH';
      return unit(index, `line:${index + 1}`, 'LINE', [
        {
          text,
          locator: {
            kind: 'MARKDOWN',
            line: index + 1,
            block,
            headingPath: headingPath.filter((value) => value.length > 0),
          },
        },
      ]);
    });
    return output(this, 'LINE', units);
  }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let state: 'START' | 'UNQUOTED' | 'QUOTED' | 'AFTER_QUOTE' = 'START';
  const pushField = (): void => {
    row.push(field);
    field = '';
    state = 'START';
    if (row.length > MAX_CSV_COLUMNS) {
      throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'CSV column limit exceeded.');
    }
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
    if (rows.length > MAX_CSV_ROWS) {
      throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'CSV row limit exceeded.');
    }
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (state === 'QUOTED') {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          state = 'AFTER_QUOTE';
        }
      } else {
        field += character;
      }
      continue;
    }
    if (state === 'AFTER_QUOTE') {
      if (character === ',') pushField();
      else if (character === '\n') pushRow();
      else {
        throw new SourceCanonicalizationError(
          'CORRUPT_SOURCE',
          'CSV has data after a closing quote.',
        );
      }
      continue;
    }
    if (character === '"') {
      if (state !== 'START') {
        throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'CSV has a bare quote.');
      }
      state = 'QUOTED';
    } else if (character === ',') {
      pushField();
    } else if (character === '\n') {
      pushRow();
    } else {
      field += character;
      state = 'UNQUOTED';
    }
  }
  if (state === 'QUOTED') {
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'CSV has an unterminated quote.');
  }
  if (text.endsWith('\n')) {
    if (row.length > 0 || field.length > 0 || state !== 'START') pushRow();
  } else {
    pushRow();
  }
  if (rows.length === 0 || (rows.length === 1 && rows[0]?.every((value) => value === ''))) {
    throw new SourceCanonicalizationError('EMPTY_SOURCE', 'CSV contains no records.');
  }
  const width = rows[0]?.length ?? 0;
  if (width === 0 || rows.some((value) => value.length !== width)) {
    throw new SourceCanonicalizationError(
      'AMBIGUOUS_SOURCE',
      'CSV rows do not have a consistent field count.',
    );
  }
  if (rows.length * width > MAX_CSV_CELLS) {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'CSV cell limit exceeded.');
  }
  return rows;
}

export class CsvSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.csv';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['csv'] as const;
  readonly mediaTypes = ['text/csv', 'text/plain'] as const;

  parse(input: SourceParserInput): SourceParserOutput {
    const rows = parseCsv(decodeUtf8(input.bytes));
    return output(
      this,
      'ROW',
      rows.map((fields, rowIndex) =>
        unit(
          rowIndex,
          `row:${rowIndex + 1}`,
          'ROW',
          fields.map((text, columnIndex) => ({
            text,
            locator: { kind: 'CSV', row: rowIndex + 1, column: columnIndex + 1 },
          })),
          '\t',
        ),
      ),
    );
  }
}

function assertNoLoneSurrogates(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(index + 1);
      if (!(low >= 0xdc00 && low <= 0xdfff)) {
        throw new SourceCanonicalizationError(
          'CORRUPT_SOURCE',
          'JSON string contains a lone surrogate.',
        );
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      throw new SourceCanonicalizationError(
        'CORRUPT_SOURCE',
        'JSON string contains a lone surrogate.',
      );
    }
  }
}

class JsonDuplicateKeyReader {
  private index = 0;
  private nodes = 0;

  constructor(private readonly text: string) {}

  assertValid(): void {
    this.skipWhitespace();
    this.readValue(0);
    this.skipWhitespace();
    if (this.index !== this.text.length) this.corrupt('JSON has trailing data.');
  }

  private readValue(depth: number): void {
    this.nodes += 1;
    if (this.nodes > MAX_JSON_NODES) this.limit('JSON node limit exceeded.');
    if (depth > MAX_JSON_DEPTH) this.limit('JSON nesting limit exceeded.');
    this.skipWhitespace();
    const character = this.text[this.index];
    if (character === '{') this.readObject(depth + 1);
    else if (character === '[') this.readArray(depth + 1);
    else if (character === '"') this.readString();
    else if (character === 't') this.readLiteral('true');
    else if (character === 'f') this.readLiteral('false');
    else if (character === 'n') this.readLiteral('null');
    else this.readNumber();
  }

  private readObject(depth: number): void {
    this.index += 1;
    const keys = new Set<string>();
    this.skipWhitespace();
    if (this.text[this.index] === '}') {
      this.index += 1;
      return;
    }
    while (true) {
      this.skipWhitespace();
      if (this.text[this.index] !== '"') this.corrupt('JSON object key must be a string.');
      const key = this.readString();
      if (keys.has(key)) {
        throw new SourceCanonicalizationError(
          'AMBIGUOUS_SOURCE',
          'JSON object contains a duplicate key.',
        );
      }
      keys.add(key);
      this.skipWhitespace();
      if (this.text[this.index] !== ':') this.corrupt('JSON object key is missing a colon.');
      this.index += 1;
      this.readValue(depth);
      this.skipWhitespace();
      if (this.text[this.index] === '}') {
        this.index += 1;
        return;
      }
      if (this.text[this.index] !== ',') this.corrupt('JSON object is missing a comma.');
      this.index += 1;
    }
  }

  private readArray(depth: number): void {
    this.index += 1;
    this.skipWhitespace();
    if (this.text[this.index] === ']') {
      this.index += 1;
      return;
    }
    while (true) {
      this.readValue(depth);
      this.skipWhitespace();
      if (this.text[this.index] === ']') {
        this.index += 1;
        return;
      }
      if (this.text[this.index] !== ',') this.corrupt('JSON array is missing a comma.');
      this.index += 1;
    }
  }

  private readString(): string {
    const start = this.index;
    this.index += 1;
    while (this.index < this.text.length) {
      const character = this.text[this.index] ?? '';
      if (character === '"') {
        this.index += 1;
        const token = this.text.slice(start, this.index);
        try {
          const parsed = JSON.parse(token) as string;
          assertNoLoneSurrogates(parsed);
          return parsed;
        } catch (error) {
          if (error instanceof SourceCanonicalizationError) throw error;
          this.corrupt('JSON string is invalid.');
        }
      }
      if (character === '\\') {
        this.index += 1;
        const escaped = this.text[this.index] ?? '';
        if (escaped === 'u') {
          const digits = this.text.slice(this.index + 1, this.index + 5);
          if (!/^[0-9a-fA-F]{4}$/u.test(digits)) this.corrupt('JSON Unicode escape is invalid.');
          this.index += 4;
        } else if (!'"\\/bfnrt'.includes(escaped)) {
          this.corrupt('JSON escape is invalid.');
        }
      } else if ((character.codePointAt(0) ?? 0) < 0x20) {
        this.corrupt('JSON string contains a control character.');
      }
      this.index += 1;
    }
    this.corrupt('JSON string is unterminated.');
  }

  private readLiteral(literal: string): void {
    if (this.text.slice(this.index, this.index + literal.length) !== literal) {
      this.corrupt('JSON literal is invalid.');
    }
    this.index += literal.length;
  }

  private readNumber(): void {
    const match = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u.exec(
      this.text.slice(this.index),
    );
    if (!match) this.corrupt('JSON value is invalid.');
    this.index += match[0].length;
  }

  private skipWhitespace(): void {
    while (/\s/u.test(this.text[this.index] ?? '') && this.index < this.text.length) {
      this.index += 1;
    }
  }

  private corrupt(message: string): never {
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', message);
  }

  private limit(message: string): never {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', message);
  }
}

function pointerSegment(value: string): string {
  return value.replace(/~/gu, '~0').replace(/\//gu, '~1');
}

function flattenJson(
  value: unknown,
  pointer: string,
  parts: { pointer: string; text: string }[],
  depth: number,
): void {
  if (depth > MAX_JSON_DEPTH || parts.length > MAX_JSON_NODES) {
    throw new SourceCanonicalizationError(
      'LIMIT_EXCEEDED',
      'JSON canonical output limit exceeded.',
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0) parts.push({ pointer, text: '[]' });
    else
      value.forEach((entry, index) => flattenJson(entry, `${pointer}/${index}`, parts, depth + 1));
    return;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    if (entries.length === 0) parts.push({ pointer, text: '{}' });
    else {
      for (const [key, entry] of entries) {
        flattenJson(entry, `${pointer}/${pointerSegment(key)}`, parts, depth + 1);
      }
    }
    return;
  }
  const scalar = JSON.stringify(value);
  if (scalar === undefined) {
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'JSON scalar is not representable.');
  }
  parts.push({ pointer, text: scalar });
}

export class JsonSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.json';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['json'] as const;
  readonly mediaTypes = ['application/json'] as const;

  parse(input: SourceParserInput): SourceParserOutput {
    const text = decodeUtf8(input.bytes);
    const reader = new JsonDuplicateKeyReader(text);
    reader.assertValid();
    let value: unknown;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'JSON source is invalid.');
    }
    if (value === null || typeof value !== 'object') {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        'Structured JSON intake requires an object or array root.',
      );
    }
    const leaves: { pointer: string; text: string }[] = [];
    flattenJson(value, '', leaves, 0);
    return output(
      this,
      'VALUE',
      leaves.map((leaf, index) =>
        unit(
          index,
          `json:${leaf.pointer || '/'}`,
          'VALUE',
          [
            { text: leaf.pointer || '/', locator: { kind: 'JSON', pointer: leaf.pointer } },
            { text: leaf.text, locator: { kind: 'JSON', pointer: leaf.pointer } },
          ],
          '\t',
        ),
      ),
    );
  }
}
