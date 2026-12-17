// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { canonicalizeSourceText } from '../tailoring/canonical-source';
import {
  SOURCE_CANONICALIZATION_MAX_BYTES,
  SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES,
  SOURCE_CANONICALIZATION_MAX_PARTS,
  SOURCE_CANONICALIZATION_MAX_UNITS,
  SourceCanonicalizationError,
  type CanonicalizeAcceptedSourceRequest,
  type CanonicalizedSource,
  type CanonicalSourceMapSpan,
  type ParsedSourcePart,
  type ParsedSourceUnit,
  type SourceParser,
  type SourceParserOutput,
} from './source-canonicalization.contract';

const SHA256 = /^[a-f0-9]{64}$/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeText(value: string): string {
  const normalized = value.normalize('NFC').replace(/\r\n/gu, '\n').replace(/\r/gu, '\n');
  if (normalized.includes('\0')) {
    throw new SourceCanonicalizationError('CORRUPT_SOURCE', 'Parsed source text contains NUL.');
  }
  return normalized;
}

function assertParserOutput(output: SourceParserOutput, expectedPageCount: number | null): void {
  if (output.parserId.trim().length === 0 || output.parserVersion.trim().length === 0) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'Parser identity and version are required.',
    );
  }
  if (output.units.length === 0) {
    throw new SourceCanonicalizationError('EMPTY_SOURCE', 'The parser returned no source units.');
  }
  if (output.units.length > SOURCE_CANONICALIZATION_MAX_UNITS) {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'Source-unit limit exceeded.');
  }
  if (
    expectedPageCount !== null &&
    (output.accountingKind !== 'PAGE' || output.units.length !== expectedPageCount)
  ) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'Parsed PDF page accounting does not match the admitted source.',
    );
  }
  if (output.ocrDisposition === 'OCR_APPLIED' && output.ocrProvenance === null) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'OCR output requires versioned provenance.',
    );
  }
  if (output.ocrDisposition !== 'OCR_APPLIED' && output.ocrProvenance !== null) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'OCR provenance cannot be attached when OCR was not applied.',
    );
  }

  let partCount = 0;
  for (const [index, unit] of output.units.entries()) {
    if (unit.ordinal !== index || unit.kind !== output.accountingKind || unit.label.length === 0) {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        'Source units must be gap-free, ordered, labeled, and of one accounting kind.',
      );
    }
    partCount += unit.parts.length;
    const hasText = unit.parts.some((part) => normalizeText(part.text).length > 0);
    if ((unit.state === 'TEXT' && !hasText) || (unit.state === 'EMPTY_CONFIRMED' && hasText)) {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        `Source unit ${unit.label} has inconsistent empty/text accounting.`,
      );
    }
    if (
      (unit.state === 'TEXT' && unit.confirmation !== undefined) ||
      (output.accountingKind === 'PAGE' &&
        unit.state === 'EMPTY_CONFIRMED' &&
        (unit.confirmation === undefined || unit.confirmation.length === 0)) ||
      (unit.confirmation !== undefined &&
        (unit.confirmation.length > 512 ||
          !/^[A-Za-z0-9][A-Za-z0-9._:@;=,-]*$/u.test(unit.confirmation)))
    ) {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        `Source unit ${unit.label} has invalid confirmation provenance.`,
      );
    }
  }
  if (partCount > SOURCE_CANONICALIZATION_MAX_PARTS) {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'Source-map part limit exceeded.');
  }
}

function appendText(
  chunks: string[],
  value: string,
  byteOffset: { value: number },
): { start: number; end: number } {
  const start = byteOffset.value;
  chunks.push(value);
  byteOffset.value += encoder.encode(value).byteLength;
  if (byteOffset.value > SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES) {
    throw new SourceCanonicalizationError('LIMIT_EXCEEDED', 'Canonical output limit exceeded.');
  }
  return { start, end: byteOffset.value };
}

function composeUnit(
  unit: ParsedSourceUnit,
  chunks: string[],
  byteOffset: { value: number },
  sourceMap: CanonicalSourceMapSpan[],
): void {
  for (const [partIndex, part] of unit.parts.entries()) {
    if (partIndex > 0) appendText(chunks, unit.partSeparator, byteOffset);
    const normalized = normalizeText(part.text);
    const span = appendText(chunks, normalized, byteOffset);
    if (span.end > span.start) {
      sourceMap.push({
        ordinal: sourceMap.length,
        unitOrdinal: unit.ordinal,
        canonicalByteStart: span.start,
        canonicalByteEnd: span.end,
        locator: part.locator,
      });
    }
  }
}

function compose(output: SourceParserOutput, originalSha256: string): CanonicalizedSource {
  const chunks: string[] = [];
  const sourceMap: CanonicalSourceMapSpan[] = [];
  const byteOffset = { value: 0 };
  for (const [index, unit] of output.units.entries()) {
    if (index > 0) appendText(chunks, '\n', byteOffset);
    composeUnit(unit, chunks, byteOffset, sourceMap);
  }
  const canonicalText = chunks.join('');
  if (canonicalText.trim().length === 0) {
    throw new SourceCanonicalizationError(
      'EMPTY_SOURCE',
      'The source contains no trustworthy canonical text.',
    );
  }
  const canonical = canonicalizeSourceText(canonicalText);
  if (canonical.content.byteLength !== byteOffset.value) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'Canonical normalization changed parser-composed byte accounting.',
    );
  }
  for (const [index, span] of sourceMap.entries()) {
    if (
      span.ordinal !== index ||
      !Number.isSafeInteger(span.canonicalByteStart) ||
      !Number.isSafeInteger(span.canonicalByteEnd) ||
      span.canonicalByteStart < 0 ||
      span.canonicalByteEnd <= span.canonicalByteStart ||
      span.canonicalByteEnd > canonical.content.byteLength ||
      (index > 0 && span.canonicalByteStart < (sourceMap[index - 1]?.canonicalByteEnd ?? 0))
    ) {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        'Source-map spans must be ordered, exact, and non-overlapping.',
      );
    }
    try {
      decoder.decode(canonical.content.subarray(span.canonicalByteStart, span.canonicalByteEnd));
    } catch {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        'A source-map span does not address valid canonical UTF-8.',
      );
    }
  }

  return {
    originalSourceFileSha256: originalSha256,
    canonicalContentSha256: canonical.contentSha256,
    canonicalText,
    canonicalBytes: canonical.content,
    parserId: output.parserId,
    parserVersion: output.parserVersion,
    ocrDisposition: output.ocrDisposition,
    ocrProvenance: output.ocrProvenance,
    accountingKind: output.accountingKind,
    accounting: output.units.map((unit) => ({
      ordinal: unit.ordinal,
      label: unit.label,
      state: unit.state,
      partCount: unit.parts.length,
      ...(unit.confirmation === undefined ? {} : { confirmation: unit.confirmation }),
    })),
    sourceMap,
  };
}

export class SourceParserRegistry {
  constructor(private readonly parsers: readonly SourceParser[]) {
    const keys = new Set<string>();
    for (const parser of parsers) {
      for (const extension of parser.extensions) {
        for (const mediaType of parser.mediaTypes) {
          const key = `${extension}:${mediaType}`;
          if (keys.has(key)) {
            throw new SourceCanonicalizationError(
              'AMBIGUOUS_SOURCE',
              `Multiple source parsers claim ${key}.`,
            );
          }
          keys.add(key);
        }
      }
    }
  }

  async canonicalize(request: CanonicalizeAcceptedSourceRequest): Promise<CanonicalizedSource> {
    if (
      !Number.isSafeInteger(request.expectedByteLength) ||
      request.expectedByteLength <= 0 ||
      request.expectedByteLength > SOURCE_CANONICALIZATION_MAX_BYTES ||
      request.bytes.byteLength !== request.expectedByteLength
    ) {
      throw new SourceCanonicalizationError(
        'SOURCE_SIZE_MISMATCH',
        'Object bytes do not match the admitted source length.',
      );
    }
    if (!SHA256.test(request.expectedSha256) || sha256(request.bytes) !== request.expectedSha256) {
      throw new SourceCanonicalizationError(
        'SOURCE_DIGEST_MISMATCH',
        'Object bytes do not match the admitted source digest.',
      );
    }
    const candidates = this.parsers.filter(
      (parser) =>
        parser.extensions.includes(request.extension) &&
        parser.mediaTypes.includes(request.mediaType),
    );
    if (candidates.length !== 1) {
      throw new SourceCanonicalizationError(
        candidates.length === 0 ? 'UNSUPPORTED_MEDIA' : 'AMBIGUOUS_SOURCE',
        candidates.length === 0
          ? 'No pinned parser accepts the admitted media type.'
          : 'More than one pinned parser accepts the admitted media type.',
      );
    }
    const parser = candidates[0];
    if (!parser) {
      throw new SourceCanonicalizationError('UNSUPPORTED_MEDIA', 'Source parser is unavailable.');
    }
    const output = await parser.parse({
      bytes: request.bytes,
      extension: request.extension,
      mediaType: request.mediaType,
      expectedPageCount: request.expectedPageCount,
    });
    if (output.parserId !== parser.parserId || output.parserVersion !== parser.parserVersion) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        'Parser output identity does not match its registered identity.',
      );
    }
    assertParserOutput(output, request.expectedPageCount);
    return compose(output, request.expectedSha256);
  }
}

export function canonicalSpanText(
  source: CanonicalizedSource,
  span: CanonicalSourceMapSpan,
): string {
  return decoder.decode(
    source.canonicalBytes.subarray(span.canonicalByteStart, span.canonicalByteEnd),
  );
}

export function parserPartText(part: ParsedSourcePart): string {
  return normalizeText(part.text);
}
