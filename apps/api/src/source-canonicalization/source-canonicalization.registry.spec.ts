// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import {
  SOURCE_CANONICALIZATION_PROFILE_DIGEST,
  SOURCE_CANONICALIZATION_PROFILE_ID,
  SOURCE_CANONICALIZATION_PROFILE_MATERIAL,
  SOURCE_CANONICALIZATION_PROFILE_VERSION,
} from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import { SourceCanonicalizationError, type SourceParser } from './source-canonicalization.contract';
import {
  createSourceCanonicalizationParserRegistry,
  QuarantinedPdfSourceParser,
} from './source-canonicalization.registry';

function request(
  bytes: Uint8Array,
  extension: 'txt' | 'pdf',
  mediaType: 'text/plain' | 'application/pdf',
) {
  return {
    bytes,
    extension,
    mediaType,
    expectedByteLength: bytes.byteLength,
    expectedSha256: createHash('sha256').update(bytes).digest('hex'),
    expectedPageCount: extension === 'pdf' ? 1 : null,
  };
}

describe('SourceCanonicalizationParserRegistry', () => {
  it('pins the complete supported source set into one deterministic profile', async () => {
    const registry = createSourceCanonicalizationParserRegistry();
    const supported = [
      ['txt', 'text/plain'],
      ['md', 'text/markdown'],
      ['csv', 'text/csv'],
      ['json', 'application/json'],
      ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['pdf', 'application/pdf'],
    ] as const;

    for (const [extension, mediaType] of supported) {
      expect(registry.parserFor({ extension, mediaType })).not.toBeNull();
    }
    expect(registry.profile).toEqual({
      id: SOURCE_CANONICALIZATION_PROFILE_ID,
      version: SOURCE_CANONICALIZATION_PROFILE_VERSION,
      digest: SOURCE_CANONICALIZATION_PROFILE_DIGEST,
    });
    expect(
      createHash('sha256').update(SOURCE_CANONICALIZATION_PROFILE_MATERIAL).digest('hex'),
    ).toBe(registry.profile.digest);

    const bytes = new TextEncoder().encode('synthetic requirement');
    await expect(registry.canonicalize(request(bytes, 'txt', 'text/plain'))).resolves.toMatchObject(
      {
        parserId: 'forgeops.tail02.text',
        originalSourceFileSha256: request(bytes, 'txt', 'text/plain').expectedSha256,
      },
    );
  });

  it('quarantines PDF with a typed code when no pinned PDF adapter is configured', async () => {
    const registry = createSourceCanonicalizationParserRegistry();
    const bytes = new TextEncoder().encode('%PDF-1.7\n%%EOF');

    await expect(registry.canonicalize(request(bytes, 'pdf', 'application/pdf'))).rejects.toEqual(
      expect.objectContaining<Partial<SourceCanonicalizationError>>({
        name: 'SourceCanonicalizationError',
        code: 'UNSUPPORTED_MEDIA',
      }),
    );
    expect(registry.parserFor({ extension: 'pdf', mediaType: 'application/pdf' })).toEqual({
      id: new QuarantinedPdfSourceParser().parserId,
      version: new QuarantinedPdfSourceParser().parserVersion,
    });
  });

  it('rejects a configured PDF adapter that claims broader authority', () => {
    const invalid = {
      parserId: 'synthetic.invalid-pdf',
      parserVersion: '1',
      extensions: ['pdf', 'txt'],
      mediaTypes: ['application/pdf'],
      parse: () => {
        throw new Error('not called');
      },
    } as SourceParser;

    expect(() => createSourceCanonicalizationParserRegistry({ pdfParser: invalid })).toThrow(
      SourceCanonicalizationError,
    );
  });
});
