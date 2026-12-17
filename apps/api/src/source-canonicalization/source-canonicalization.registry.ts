// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { DocxSourceParser } from './docx-source-parser';
import {
  SOURCE_CANONICALIZATION_PROFILE_DIGEST,
  SOURCE_CANONICALIZATION_PROFILE_ID,
  SOURCE_CANONICALIZATION_PROFILE_VERSION,
} from '@forgeops/shared';
import {
  type CanonicalizeAcceptedSourceRequest,
  type CanonicalizedSource,
  SourceCanonicalizationError,
  type SourceParser,
  type SourceParserInput,
  type SourceParserOutput,
} from './source-canonicalization.contract';
import { SourceParserRegistry } from './source-canonicalization';
import {
  CsvSourceParser,
  JsonSourceParser,
  MarkdownSourceParser,
  PlainTextSourceParser,
} from './text-structured-source-parsers';

export const SOURCE_CANONICALIZATION_PARSER_REGISTRY = Symbol(
  'SOURCE_CANONICALIZATION_PARSER_REGISTRY',
);

/**
 * PDF remains a registered, typed path even when no native/OCR adapter is
 * configured. This prevents an unconfigured deployment from silently treating
 * PDF bytes as text or falling through to an untyped provider exception.
 */
export class QuarantinedPdfSourceParser implements SourceParser {
  readonly parserId = 'forgeops.tail02.pdf-unavailable';
  readonly parserVersion = '1.0.0';
  readonly extensions = ['pdf'] as const;
  readonly mediaTypes = ['application/pdf'] as const;

  parse(_input: SourceParserInput): SourceParserOutput {
    throw new SourceCanonicalizationError(
      'UNSUPPORTED_MEDIA',
      'PDF canonicalization is unavailable until a pinned native PDF adapter is configured.',
    );
  }
}

export interface SourceCanonicalizationRegistryOptions {
  /** A pinned PdfSourceParser or equivalent adapter. Null is fail-closed. */
  pdfParser?: SourceParser | null;
}

export interface SourceCanonicalizationProfile {
  id: string;
  version: string;
  digest: string;
}

export const SOURCE_CANONICALIZATION_PROFILE = Object.freeze({
  id: SOURCE_CANONICALIZATION_PROFILE_ID,
  version: SOURCE_CANONICALIZATION_PROFILE_VERSION,
  digest: SOURCE_CANONICALIZATION_PROFILE_DIGEST,
}) satisfies SourceCanonicalizationProfile;

export interface SelectedSourceParser {
  id: string;
  version: string;
}

export class SourceCanonicalizationParserRegistry {
  readonly profile: SourceCanonicalizationProfile;
  private readonly core: SourceParserRegistry;

  constructor(private readonly parsers: readonly SourceParser[]) {
    this.core = new SourceParserRegistry(parsers);
    this.profile = SOURCE_CANONICALIZATION_PROFILE;
  }

  parserFor(
    request: Pick<CanonicalizeAcceptedSourceRequest, 'extension' | 'mediaType'>,
  ): SelectedSourceParser | null {
    const selected = this.parsers.filter(
      (parser) =>
        parser.extensions.includes(request.extension) &&
        parser.mediaTypes.includes(request.mediaType),
    );
    return selected.length === 1 && selected[0]
      ? { id: selected[0].parserId, version: selected[0].parserVersion }
      : null;
  }

  canonicalize(request: CanonicalizeAcceptedSourceRequest): Promise<CanonicalizedSource> {
    return this.core.canonicalize(request);
  }
}

export function createSourceCanonicalizationParserRegistry(
  options: SourceCanonicalizationRegistryOptions = {},
): SourceCanonicalizationParserRegistry {
  const pdfParser = options.pdfParser ?? new QuarantinedPdfSourceParser();
  if (
    pdfParser.extensions.length !== 1 ||
    pdfParser.extensions[0] !== 'pdf' ||
    pdfParser.mediaTypes.length !== 1 ||
    pdfParser.mediaTypes[0] !== 'application/pdf'
  ) {
    throw new SourceCanonicalizationError(
      'AMBIGUOUS_SOURCE',
      'The configured PDF parser must claim exactly PDF and application/pdf.',
    );
  }

  return new SourceCanonicalizationParserRegistry([
    new PlainTextSourceParser(),
    new MarkdownSourceParser(),
    new CsvSourceParser(),
    new JsonSourceParser(),
    new DocxSourceParser(),
    pdfParser,
  ]);
}
