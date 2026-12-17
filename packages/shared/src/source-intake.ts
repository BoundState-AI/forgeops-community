// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const SOURCE_INTAKE_MAX_BYTES = 50 * 1024 * 1024;
export const SOURCE_INTAKE_MAX_PDF_PAGES = 1_500;

export const SourceIntakeExtensionSchema = z.enum(['pdf', 'docx', 'txt', 'md', 'csv', 'json']);
export type SourceIntakeExtension = z.infer<typeof SourceIntakeExtensionSchema>;

export const SourceIntakeMediaTypeSchema = z.enum([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);
export type SourceIntakeMediaType = z.infer<typeof SourceIntakeMediaTypeSchema>;

export const SOURCE_INTAKE_MEDIA_TYPES_BY_EXTENSION = Object.freeze({
  pdf: ['application/pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  txt: ['text/plain'],
  md: ['text/markdown', 'text/plain'],
  csv: ['text/csv', 'text/plain'],
  json: ['application/json'],
} satisfies Readonly<Record<SourceIntakeExtension, readonly SourceIntakeMediaType[]>>);

const UploadFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !hasUnsafeFileNameCharacter(value), {
    message: 'The upload file name contains an unsafe character.',
  });

export const SourceIntakeRetentionSchema = z.discriminatedUnion('policy', [
  z.strictObject({ policy: z.literal('PROJECT_LIFETIME') }),
  z.strictObject({
    policy: z.literal('DAYS_AFTER_UPLOAD'),
    days: z.number().int().min(1).max(3_650),
  }),
]);
export type SourceIntakeRetention = z.infer<typeof SourceIntakeRetentionSchema>;

export const SourceIntakeUploadMetadataSchema = z
  .strictObject({
    fileName: UploadFileNameSchema,
    mediaType: SourceIntakeMediaTypeSchema,
    byteLength: z.number().int().positive().max(SOURCE_INTAKE_MAX_BYTES),
    clientSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .nullable(),
    retention: SourceIntakeRetentionSchema,
  })
  .superRefine((value, context) => {
    const suffix = value.fileName.match(/\.([^.]+)$/u)?.[1]?.toLowerCase();
    const extension = SourceIntakeExtensionSchema.safeParse(suffix);
    if (!extension.success) {
      context.addIssue({
        code: 'custom',
        path: ['fileName'],
        message: 'Only PDF, DOCX, TXT, Markdown, CSV, and JSON uploads are accepted.',
      });
      return;
    }
    if (
      !(
        SOURCE_INTAKE_MEDIA_TYPES_BY_EXTENSION[extension.data] as readonly SourceIntakeMediaType[]
      ).includes(value.mediaType)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['mediaType'],
        message: 'The declared media type does not match the file extension.',
      });
    }
  });
export type SourceIntakeUploadMetadata = z.infer<typeof SourceIntakeUploadMetadataSchema>;

export const SourceIntakeIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);

export const SourceIntakeStatusSchema = z.enum([
  'PENDING_UPLOAD',
  'QUARANTINED',
  'ACCEPTED',
  'REJECTED',
  'FAILED',
]);
export type SourceIntakeStatus = z.infer<typeof SourceIntakeStatusSchema>;

export const SourceIntakeScanStateSchema = z.enum([
  'PENDING',
  'CLEAN',
  'INFECTED',
  'UNAVAILABLE',
  'FAILED',
]);
export type SourceIntakeScanState = z.infer<typeof SourceIntakeScanStateSchema>;

export const SourceIntakeUploadStateSchema = z.enum([
  'PENDING',
  'UPLOADING',
  'OBJECT_COMPLETE',
  'SCANNING',
  'COMPLETED',
  'ABORTED',
]);

export const SourceIntakeRecordSchema = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  fileName: UploadFileNameSchema,
  extension: SourceIntakeExtensionSchema,
  declaredMediaType: SourceIntakeMediaTypeSchema,
  mediaType: SourceIntakeMediaTypeSchema.nullable(),
  declaredByteLength: z.number().int().positive().max(SOURCE_INTAKE_MAX_BYTES),
  byteLength: z.number().int().positive().max(SOURCE_INTAKE_MAX_BYTES).nullable(),
  pageCount: z.number().int().positive().max(SOURCE_INTAKE_MAX_PDF_PAGES).nullable(),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .nullable(),
  status: SourceIntakeStatusSchema,
  uploadState: SourceIntakeUploadStateSchema,
  scanState: SourceIntakeScanStateSchema,
  quarantineReason: z.string().min(1).max(500).nullable(),
  duplicateOfId: z.uuid().nullable(),
  retention: SourceIntakeRetentionSchema,
  retainedUntil: z.iso.datetime({ offset: true }).nullable(),
  failure: z.strictObject({ code: z.string().min(1).max(80), retryable: z.boolean() }).nullable(),
  receivedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  createdByPersonId: z.uuid(),
});
export type SourceIntakeRecord = z.infer<typeof SourceIntakeRecordSchema>;

export const SourceIntakeUploadResponseSchema = z.strictObject({
  outcome: z.enum(['STORED', 'REPLAYED', 'DUPLICATE', 'QUARANTINED', 'FAILED']),
  source: SourceIntakeRecordSchema,
});
export type SourceIntakeUploadResponse = z.infer<typeof SourceIntakeUploadResponseSchema>;

function hasUnsafeFileNameCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return character === '\\' || character === '/' || codePoint <= 31 || codePoint === 127;
  });
}
