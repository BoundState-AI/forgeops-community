// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SourceCanonicalizationError,
  type ParsedSourcePart,
  type ParsedSourceUnit,
  type SourceBoundingBox,
  type SourceParser,
  type SourceParserInput,
  type SourceParserOutput,
} from './source-canonicalization.contract';

export interface NativePdfTextFragment {
  text: string;
  readingOrder: number;
  boundingBox: SourceBoundingBox | null;
}

export interface NativePdfPage {
  pageNumber: number;
  fragments: readonly NativePdfTextFragment[];
  requiresOcr: boolean;
  blankConfirmation: {
    detectorId: string;
    detectorVersion: string;
    textObjectCount: number;
    rasterObjectCount: number;
    visibleVectorObjectCount: number;
  } | null;
  readingOrderTrustworthy: boolean;
}

export interface NativePdfExtraction {
  encrypted: boolean;
  pageCount: number;
  pages: readonly NativePdfPage[];
}

export interface NativePdfTextExtractor {
  readonly extractorId: string;
  readonly extractorVersion: string;
  extract(bytes: Uint8Array): NativePdfExtraction | Promise<NativePdfExtraction>;
}

export interface OcrPageResult {
  pageNumber: number;
  confidence: number;
  fragments: readonly {
    text: string;
    readingOrder: number;
    boundingBox: SourceBoundingBox | null;
  }[];
}

export interface PdfOcrExtractor {
  readonly extractorId: string;
  readonly extractorVersion: string;
  readonly minimumAcceptedConfidence: number;
  recognizePage(input: {
    pdfBytes: Uint8Array;
    pageNumber: number;
  }): OcrPageResult | Promise<OcrPageResult>;
}

const ADAPTER_PIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const NATIVE_PROVIDER_CODES = new Set([
  'ENGINE_FAILURE',
  'CANONICALIZATION_UNAVAILABLE',
  'ENCRYPTED_SOURCE',
  'CORRUPT_SOURCE',
  'AMBIGUOUS_SOURCE',
  'LIMIT_EXCEEDED',
  'INCOMPLETE_ACCOUNTING',
] as const);
const OCR_PROVIDER_CODES = new Set([
  'OCR_UNAVAILABLE',
  'OCR_UNCERTAIN',
  'AMBIGUOUS_SOURCE',
  'LIMIT_EXCEEDED',
  'INCOMPLETE_ACCOUNTING',
] as const);

function validAdapterPin(value: string): boolean {
  return ADAPTER_PIN.test(value);
}

function sanitizedProviderFailure(
  error: unknown,
  allowedCodes: ReadonlySet<string>,
  fallbackCode: 'CORRUPT_SOURCE' | 'OCR_UNAVAILABLE',
  message: string,
): SourceCanonicalizationError {
  const code =
    error instanceof SourceCanonicalizationError && allowedCodes.has(error.code)
      ? error.code
      : fallbackCode;
  return new SourceCanonicalizationError(code, message);
}

function validBox(box: SourceBoundingBox | null): box is SourceBoundingBox {
  if (box === null) return false;
  const values = [box.x, box.y, box.width, box.height];
  if (
    !values.every(
      (value) => Number.isFinite(value) && value === Math.round(value * 1_000_000) / 1_000_000,
    )
  )
    return false;
  return (
    box.x >= 0 &&
    box.y >= 0 &&
    box.width > 0 &&
    box.height > 0 &&
    Math.round(box.x * 1_000_000) + Math.round(box.width * 1_000_000) <= 1_000_000 &&
    Math.round(box.y * 1_000_000) + Math.round(box.height * 1_000_000) <= 1_000_000
  );
}

function copyBox(box: SourceBoundingBox | null): SourceBoundingBox | null {
  if (box === null) return null;
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

function orderedParts(
  fragments: readonly NativePdfTextFragment[],
  pageNumber: number,
  method: 'NATIVE' | 'OCR',
): ParsedSourcePart[] {
  if (fragments.some((fragment) => typeof fragment !== 'object' || fragment === null)) {
    throw new SourceCanonicalizationError(
      'AMBIGUOUS_SOURCE',
      `PDF page ${pageNumber} contains an invalid text fragment.`,
    );
  }
  const orders = new Set<number>();
  const sorted = [...fragments].sort((left, right) => left.readingOrder - right.readingOrder);
  for (const [index, fragment] of sorted.entries()) {
    if (
      typeof fragment.text !== 'string' ||
      fragment.text.trim().length === 0 ||
      !Number.isSafeInteger(fragment.readingOrder) ||
      fragment.readingOrder !== index ||
      orders.has(fragment.readingOrder) ||
      !validBox(fragment.boundingBox)
    ) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        `PDF page ${pageNumber} has ambiguous reading order or geometry.`,
      );
    }
    orders.add(fragment.readingOrder);
  }
  return sorted.map((fragment) => ({
    text: fragment.text,
    locator: {
      kind: 'PDF',
      page: pageNumber,
      method,
      boundingBox: copyBox(fragment.boundingBox),
    },
  }));
}

function validateExtraction(
  extraction: NativePdfExtraction,
  expectedPageCount: number | null,
): void {
  if (
    typeof extraction !== 'object' ||
    extraction === null ||
    typeof extraction.encrypted !== 'boolean' ||
    !Array.isArray(extraction.pages)
  ) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'Native PDF extraction returned an invalid accounting envelope.',
    );
  }
  if (extraction.encrypted) {
    throw new SourceCanonicalizationError(
      'ENCRYPTED_SOURCE',
      'Encrypted PDFs cannot enter canonicalization.',
    );
  }
  if (
    !Number.isSafeInteger(extraction.pageCount) ||
    extraction.pageCount < 1 ||
    extraction.pages.length !== extraction.pageCount ||
    (expectedPageCount !== null && extraction.pageCount !== expectedPageCount)
  ) {
    throw new SourceCanonicalizationError(
      'INCOMPLETE_ACCOUNTING',
      'Native PDF extraction does not account for every admitted page.',
    );
  }
  for (const [index, page] of extraction.pages.entries()) {
    if (
      typeof page !== 'object' ||
      page === null ||
      page.pageNumber !== index + 1 ||
      !Array.isArray(page.fragments) ||
      typeof page.requiresOcr !== 'boolean' ||
      (page.blankConfirmation !== null && typeof page.blankConfirmation !== 'object') ||
      typeof page.readingOrderTrustworthy !== 'boolean'
    ) {
      throw new SourceCanonicalizationError(
        'INCOMPLETE_ACCOUNTING',
        'Native PDF pages must be contiguous, ordered, and explicitly accounted.',
      );
    }
    const hasText = page.fragments.some(
      (fragment: NativePdfTextFragment) =>
        typeof fragment === 'object' &&
        fragment !== null &&
        typeof fragment.text === 'string' &&
        fragment.text.trim().length > 0,
    );
    const confirmation = page.blankConfirmation;
    const confirmationValid =
      confirmation !== null &&
      validAdapterPin(confirmation.detectorId) &&
      validAdapterPin(confirmation.detectorVersion) &&
      confirmation.textObjectCount === 0 &&
      confirmation.rasterObjectCount === 0 &&
      confirmation.visibleVectorObjectCount === 0;
    if (
      (confirmation !== null &&
        (!confirmationValid ||
          page.requiresOcr ||
          page.fragments.length > 0 ||
          !page.readingOrderTrustworthy)) ||
      (confirmation === null && !page.requiresOcr && !hasText)
    ) {
      throw new SourceCanonicalizationError(
        confirmation !== null ? 'AMBIGUOUS_SOURCE' : 'OCR_REQUIRED',
        `PDF page ${page.pageNumber} is not explicitly and consistently accounted.`,
      );
    }
    if (!page.readingOrderTrustworthy && !page.requiresOcr) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        `PDF page ${page.pageNumber} has no trustworthy reading order.`,
      );
    }
  }
}

export class PdfSourceParser implements SourceParser {
  readonly parserId: string;
  readonly parserVersion: string;
  readonly extensions = ['pdf'] as const;
  readonly mediaTypes = ['application/pdf'] as const;

  constructor(
    private readonly nativeExtractor: NativePdfTextExtractor,
    private readonly ocrExtractor: PdfOcrExtractor | null,
  ) {
    if (
      !validAdapterPin(nativeExtractor.extractorId) ||
      !validAdapterPin(nativeExtractor.extractorVersion) ||
      (ocrExtractor !== null &&
        (!validAdapterPin(ocrExtractor.extractorId) ||
          !validAdapterPin(ocrExtractor.extractorVersion) ||
          !Number.isFinite(ocrExtractor.minimumAcceptedConfidence) ||
          ocrExtractor.minimumAcceptedConfidence <= 0 ||
          ocrExtractor.minimumAcceptedConfidence > 1))
    ) {
      throw new SourceCanonicalizationError(
        'AMBIGUOUS_SOURCE',
        'PDF adapter identity, version, or confidence policy is invalid.',
      );
    }
    this.parserId = `forgeops.tail02.pdf:${nativeExtractor.extractorId}`;
    this.parserVersion = `1.0.0+${nativeExtractor.extractorVersion}`;
  }

  async parse(input: SourceParserInput): Promise<SourceParserOutput> {
    let extraction: NativePdfExtraction;
    try {
      extraction = await this.nativeExtractor.extract(input.bytes);
    } catch (error) {
      throw sanitizedProviderFailure(
        error,
        NATIVE_PROVIDER_CODES,
        'CORRUPT_SOURCE',
        'Native PDF extraction failed.',
      );
    }
    validateExtraction(extraction, input.expectedPageCount);

    const ocrPages: number[] = [];
    const units: ParsedSourceUnit[] = [];
    for (const page of extraction.pages) {
      let parts: ParsedSourcePart[];
      if (page.requiresOcr) {
        if (!this.ocrExtractor) {
          throw new SourceCanonicalizationError(
            'OCR_UNAVAILABLE',
            `PDF page ${page.pageNumber} requires OCR, but no OCR adapter is configured.`,
          );
        }
        let result: OcrPageResult;
        try {
          result = await this.ocrExtractor.recognizePage({
            pdfBytes: input.bytes,
            pageNumber: page.pageNumber,
          });
        } catch (error) {
          throw sanitizedProviderFailure(
            error,
            OCR_PROVIDER_CODES,
            'OCR_UNAVAILABLE',
            `OCR failed for PDF page ${page.pageNumber}.`,
          );
        }
        if (
          typeof result !== 'object' ||
          result === null ||
          result.pageNumber !== page.pageNumber ||
          !Number.isFinite(result.confidence) ||
          result.confidence < 0 ||
          result.confidence > 1 ||
          result.confidence < this.ocrExtractor.minimumAcceptedConfidence ||
          !Array.isArray(result.fragments) ||
          !result.fragments.some(
            (fragment) =>
              typeof fragment === 'object' &&
              fragment !== null &&
              typeof fragment.text === 'string' &&
              fragment.text.trim().length > 0,
          )
        ) {
          throw new SourceCanonicalizationError(
            'OCR_UNCERTAIN',
            `OCR output for PDF page ${page.pageNumber} is empty, mismatched, or below threshold.`,
          );
        }
        parts = orderedParts(result.fragments, page.pageNumber, 'OCR');
        ocrPages.push(page.pageNumber);
      } else if (page.blankConfirmation !== null) {
        parts = [];
      } else {
        if (!page.readingOrderTrustworthy) {
          throw new SourceCanonicalizationError(
            'AMBIGUOUS_SOURCE',
            `PDF page ${page.pageNumber} has ambiguous native text order.`,
          );
        }
        parts = orderedParts(page.fragments, page.pageNumber, 'NATIVE');
      }
      units.push({
        ordinal: page.pageNumber - 1,
        label: `page:${page.pageNumber}`,
        kind: 'PAGE',
        state: parts.some((part) => part.text.length > 0) ? 'TEXT' : 'EMPTY_CONFIRMED',
        parts,
        partSeparator: '\n',
        ...(page.blankConfirmation === null
          ? {}
          : {
              confirmation: `pdf-blank:${page.blankConfirmation.detectorId}@${page.blankConfirmation.detectorVersion};text=0,raster=0,vector=0`,
            }),
      });
    }

    const ocrApplied = ocrPages.length > 0;
    return {
      parserId: this.parserId,
      parserVersion: this.parserVersion,
      accountingKind: 'PAGE',
      units,
      ocrDisposition: ocrApplied ? 'OCR_APPLIED' : 'NONE',
      ocrProvenance: ocrApplied
        ? `${this.ocrExtractor?.extractorId}@${this.ocrExtractor?.extractorVersion};pages=${ocrPages.join(',')}`
        : null,
    };
  }
}
