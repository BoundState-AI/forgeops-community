// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { CanonicalizeAcceptedSourceRequest } from './source-canonicalization.contract';
import { canonicalSpanText, SourceParserRegistry } from './source-canonicalization';
import { CsvSourceParser, PlainTextSourceParser } from './text-structured-source-parsers';

function request(
  bytes: Uint8Array,
  extension: 'txt' | 'csv',
  mediaType: 'text/plain' | 'text/csv',
): CanonicalizeAcceptedSourceRequest {
  return {
    bytes,
    extension,
    mediaType,
    expectedByteLength: bytes.byteLength,
    expectedSha256: createHash('sha256').update(bytes).digest('hex'),
    expectedPageCount: null,
  };
}

const safeCharacter = fc.constantFrom(
  ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_./:;()[]',
);
const safeText = fc
  .array(safeCharacter, { minLength: 1, maxLength: 80 })
  .map((characters) => characters.join(''));

describe('TAIL-02 canonicalization properties', () => {
  it('replays arbitrary line-ending variants with byte-identical output and exact spans', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(safeText, { minLength: 1, maxLength: 30 }),
        fc.constantFrom('\n', '\r\n', '\r'),
        async (lines, lineEnding) => {
          const bytes = Buffer.from(lines.join(lineEnding), 'utf8');
          const registry = new SourceParserRegistry([new PlainTextSourceParser()]);
          const input = request(bytes, 'txt', 'text/plain');
          if (lines.every((line) => line.trim().length === 0)) {
            await expect(registry.canonicalize(input)).rejects.toMatchObject({
              code: 'EMPTY_SOURCE',
            });
            await expect(registry.canonicalize(input)).rejects.toMatchObject({
              code: 'EMPTY_SOURCE',
            });
            return;
          }
          const first = await registry.canonicalize(input);
          const replay = await registry.canonicalize(input);

          expect(first.canonicalBytes).toEqual(replay.canonicalBytes);
          expect(first.canonicalContentSha256).toBe(replay.canonicalContentSha256);
          expect(first.canonicalText).toBe(lines.join('\n'));
          expect(first.sourceMap.map((span) => canonicalSpanText(first, span))).toEqual(lines);
        },
      ),
      { numRuns: 100, examples: [[[' '], '\n']] },
    );
  });

  it('preserves generated CSV cells without overrun, overlap, or replay drift', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(safeText, safeText, safeText), { minLength: 1, maxLength: 40 }),
        async (rows) => {
          const encodeCell = (value: string): string =>
            /[",\n\r]/u.test(value) ? `"${value.replace(/"/gu, '""')}"` : value;
          const csv = rows.map((row) => row.map(encodeCell).join(',')).join('\r\n');
          const bytes = Buffer.from(csv, 'utf8');
          const registry = new SourceParserRegistry([new CsvSourceParser()]);
          const input = request(bytes, 'csv', 'text/csv');
          if (rows.every((row) => row.every((cell) => cell.trim().length === 0))) {
            await expect(registry.canonicalize(input)).rejects.toMatchObject({
              code: 'EMPTY_SOURCE',
            });
            await expect(registry.canonicalize(input)).rejects.toMatchObject({
              code: 'EMPTY_SOURCE',
            });
            return;
          }
          const first = await registry.canonicalize(input);
          const replay = await registry.canonicalize(input);

          expect(first.canonicalText).toBe(rows.map((row) => row.join('\t')).join('\n'));
          expect(first.canonicalContentSha256).toBe(replay.canonicalContentSha256);
          expect(first.sourceMap.map((span) => canonicalSpanText(first, span))).toEqual(
            rows.flat(),
          );
          for (const [index, span] of first.sourceMap.entries()) {
            expect(span.ordinal).toBe(index);
            expect(span.canonicalByteStart).toBeLessThan(span.canonicalByteEnd);
            if (index > 0) {
              expect(span.canonicalByteStart).toBeGreaterThanOrEqual(
                first.sourceMap[index - 1]?.canonicalByteEnd ?? 0,
              );
            }
          }
        },
      ),
      { numRuns: 100, examples: [[[[' ', ' ', ' ']]]] },
    );
  });
});
