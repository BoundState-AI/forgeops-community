// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  SOURCE_INTAKE_MAX_BYTES,
  SourceIntakeUploadMetadataSchema,
  SourceIntakeUploadResponseSchema,
} from './source-intake';

describe('source-intake contract', () => {
  it.each([
    ['source.pdf', 'application/pdf'],
    ['source.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['source.txt', 'text/plain'],
    ['source.md', 'text/markdown'],
    ['source.csv', 'text/csv'],
    ['source.json', 'application/json'],
  ] as const)('accepts the controlled %s type', (fileName, mediaType) => {
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({
        fileName,
        mediaType,
        byteLength: 64,
        clientSha256: null,
        retention: { policy: 'PROJECT_LIFETIME' },
      }).success,
    ).toBe(true);
  });

  it('rejects unknown fields, path-bearing names, type mismatches, and oversized sources', () => {
    const base = {
      fileName: 'source.pdf',
      mediaType: 'application/pdf',
      byteLength: 64,
      clientSha256: null,
      retention: { policy: 'PROJECT_LIFETIME' },
    };

    expect(
      SourceIntakeUploadMetadataSchema.safeParse({ ...base, organizationId: 'browser' }).success,
    ).toBe(false);
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({ ...base, fileName: '../source.pdf' }).success,
    ).toBe(false);
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({ ...base, mediaType: 'text/plain' }).success,
    ).toBe(false);
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({
        ...base,
        byteLength: SOURCE_INTAKE_MAX_BYTES + 1,
      }).success,
    ).toBe(false);
  });

  it('requires an explicit null or lowercase client SHA-256 without trusting it as authority', () => {
    const base = {
      fileName: 'source.txt',
      mediaType: 'text/plain',
      byteLength: 9,
      retention: { policy: 'PROJECT_LIFETIME' },
    };
    expect(SourceIntakeUploadMetadataSchema.safeParse(base).success).toBe(false);
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({ ...base, clientSha256: 'a'.repeat(64) }).success,
    ).toBe(true);
    expect(
      SourceIntakeUploadMetadataSchema.safeParse({ ...base, clientSha256: 'A'.repeat(64) }).success,
    ).toBe(false);
  });

  it('does not expose organization or actor authority in the response', () => {
    const parsed = SourceIntakeUploadResponseSchema.safeParse({
      outcome: 'STORED',
      source: {
        id: '018f4d9a-7b2c-7e31-8f43-100000000001',
        projectId: '018f4d9a-7b2c-7e31-8f43-100000000002',
        fileName: 'synthetic.txt',
        extension: 'txt',
        declaredMediaType: 'text/plain',
        mediaType: 'text/plain',
        declaredByteLength: 9,
        byteLength: 9,
        pageCount: null,
        sha256: 'a'.repeat(64),
        status: 'ACCEPTED',
        uploadState: 'COMPLETED',
        scanState: 'CLEAN',
        quarantineReason: null,
        duplicateOfId: null,
        retention: { policy: 'PROJECT_LIFETIME' },
        retainedUntil: null,
        failure: null,
        receivedAt: '2026-08-30T12:00:00.000Z',
        createdAt: '2026-08-30T12:00:00.000Z',
        createdByPersonId: '018f4d9a-7b2c-7e31-8f43-100000000003',
      },
      organizationId: 'must-not-cross-the-contract',
    });

    expect(parsed.success).toBe(false);
  });
});
