// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { OcrDisposition } from '@forgeops/shared';

import type { SourceExtension, SourceMediaType } from '../source-intake/source-intake.ports';

export const SOURCE_CANONICALIZATION_MAX_BYTES = 50 * 1024 * 1024;
export const SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
export const SOURCE_CANONICALIZATION_MAX_UNITS = 1_000_000;
export const SOURCE_CANONICALIZATION_MAX_PARTS = 2_000_000;

export type SourceCanonicalizationFailureCode =
  | 'ENGINE_FAILURE'
  | 'CANONICALIZATION_UNAVAILABLE'
  | 'SOURCE_DIGEST_MISMATCH'
  | 'SOURCE_SIZE_MISMATCH'
  | 'UNSUPPORTED_MEDIA'
  | 'INVALID_UTF8'
  | 'CORRUPT_SOURCE'
  | 'ENCRYPTED_SOURCE'
  | 'AMBIGUOUS_SOURCE'
  | 'LIMIT_EXCEEDED'
  | 'OCR_REQUIRED'
  | 'OCR_UNAVAILABLE'
  | 'OCR_UNCERTAIN'
  | 'INCOMPLETE_ACCOUNTING'
  | 'EMPTY_SOURCE';

export class SourceCanonicalizationError extends Error {
  override readonly name = 'SourceCanonicalizationError';

  constructor(
    readonly code: SourceCanonicalizationFailureCode,
    message: string,
  ) {
    super(message);
  }
}

export interface SourceBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SourceLocator =
  | { kind: 'TEXT'; line: number }
  | {
      kind: 'MARKDOWN';
      line: number;
      block: 'BLANK' | 'HEADING' | 'LIST_ITEM' | 'PARAGRAPH' | 'TABLE';
      headingPath: readonly string[];
    }
  | { kind: 'CSV'; row: number; column: number }
  | { kind: 'JSON'; pointer: string }
  | {
      kind: 'DOCX';
      block: number;
      blockKind: 'HEADING' | 'LIST_ITEM' | 'PARAGRAPH' | 'TABLE_CELL';
      section: string | null;
      table: number | null;
      row: number | null;
      column: number | null;
      columnSpan: number | null;
      verticalMerge: 'NONE' | 'RESTART' | 'CONTINUE';
    }
  | {
      kind: 'PDF';
      page: number;
      method: 'NATIVE' | 'OCR';
      boundingBox: SourceBoundingBox | null;
    };

export interface ParsedSourcePart {
  /** Raw parser text. The composer applies the pinned NFC/LF rules. */
  text: string;
  locator: SourceLocator;
}

export interface ParsedSourceUnit {
  /** Zero-based, gap-free source order. */
  ordinal: number;
  label: string;
  kind: 'LINE' | 'ROW' | 'VALUE' | 'BLOCK' | 'PAGE';
  state: 'TEXT' | 'EMPTY_CONFIRMED';
  parts: readonly ParsedSourcePart[];
  partSeparator: '' | '\t' | '\n' | ' ';
  /** Pinned proof for an otherwise content-free unit, such as a confirmed blank PDF page. */
  confirmation?: string;
}

export interface SourceParserOutput {
  parserId: string;
  parserVersion: string;
  accountingKind: ParsedSourceUnit['kind'];
  units: readonly ParsedSourceUnit[];
  ocrDisposition: OcrDisposition;
  ocrProvenance: string | null;
}

export interface SourceParserInput {
  bytes: Uint8Array;
  extension: SourceExtension;
  mediaType: SourceMediaType;
  expectedPageCount: number | null;
}

export interface SourceParser {
  readonly parserId: string;
  readonly parserVersion: string;
  readonly extensions: readonly SourceExtension[];
  readonly mediaTypes: readonly SourceMediaType[];
  parse(input: SourceParserInput): SourceParserOutput | Promise<SourceParserOutput>;
}

export interface CanonicalSourceMapSpan {
  ordinal: number;
  unitOrdinal: number;
  canonicalByteStart: number;
  canonicalByteEnd: number;
  locator: SourceLocator;
}

export interface CanonicalizedSource {
  originalSourceFileSha256: string;
  canonicalContentSha256: string;
  canonicalText: string;
  canonicalBytes: Uint8Array;
  parserId: string;
  parserVersion: string;
  ocrDisposition: OcrDisposition;
  ocrProvenance: string | null;
  accountingKind: ParsedSourceUnit['kind'];
  accounting: readonly {
    ordinal: number;
    label: string;
    state: ParsedSourceUnit['state'];
    partCount: number;
    confirmation?: string;
  }[];
  sourceMap: readonly CanonicalSourceMapSpan[];
}

export interface CanonicalizeAcceptedSourceRequest {
  bytes: Uint8Array;
  extension: SourceExtension;
  mediaType: SourceMediaType;
  expectedByteLength: number;
  expectedSha256: string;
  expectedPageCount: number | null;
}
