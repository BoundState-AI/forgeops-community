// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export const SOURCE_INTAKE_STORE = Symbol('SOURCE_INTAKE_STORE');
export const SOURCE_OBJECT_STORE = Symbol('SOURCE_OBJECT_STORE');
export const SOURCE_MALWARE_SCANNER = Symbol('SOURCE_MALWARE_SCANNER');

export type SourceExtension = 'pdf' | 'docx' | 'txt' | 'md' | 'csv' | 'json';
export type SourceMediaType =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'text/plain'
  | 'text/markdown'
  | 'text/csv'
  | 'application/json';
export type SourceIntakeStatus =
  'PENDING_UPLOAD' | 'QUARANTINED' | 'ACCEPTED' | 'REJECTED' | 'FAILED';
export type SourceScanState = 'PENDING' | 'CLEAN' | 'INFECTED' | 'UNAVAILABLE' | 'FAILED';
export type SourceUploadState =
  'PENDING' | 'UPLOADING' | 'OBJECT_COMPLETE' | 'SCANNING' | 'COMPLETED' | 'ABORTED';
export type SourceRetention =
  { policy: 'PROJECT_LIFETIME' } | { policy: 'DAYS_AFTER_UPLOAD'; days: number };

export interface SourceUploadMetadata {
  fileName: string;
  mediaType: SourceMediaType;
  byteLength: number;
  clientSha256: string | null;
  retention: SourceRetention;
}

/** Browser-safe projection: no organization/session/bucket/key/version/multipart authority. */
export interface SourceIntakeRecord {
  id: string;
  projectId: string;
  fileName: string;
  extension: SourceExtension;
  declaredMediaType: SourceMediaType;
  mediaType: SourceMediaType | null;
  declaredByteLength: number;
  byteLength: number | null;
  pageCount: number | null;
  sha256: string | null;
  status: SourceIntakeStatus;
  uploadState: SourceUploadState;
  scanState: SourceScanState;
  quarantineReason: string | null;
  duplicateOfId: string | null;
  retention: SourceRetention;
  retainedUntil: string | null;
  failure: { code: string; retryable: boolean } | null;
  receivedAt: string | null;
  createdAt: string;
  createdByPersonId: string;
}

export interface SourceUploadResponse {
  outcome: 'STORED' | 'REPLAYED' | 'DUPLICATE' | 'QUARANTINED' | 'FAILED';
  source: SourceIntakeRecord;
}

export interface SourceUploadCapabilityResponse {
  uploadUrl: string;
  capability: string;
  expiresAt: string;
}

export interface InternalSourceIntake extends SourceIntakeRecord {
  organizationId: string;
  actorSessionId: string;
  governanceClassification: string;
  clientSha256: string | null;
  bucket: string;
  objectKey: string;
  objectVersion: string | null;
  storageEtag: string | null;
  uploadAttemptId: string | null;
  multipartUploadId: string | null;
  scanAttemptId: string | null;
}

export interface MultipartPart {
  partNumber: number;
  etag: string;
}

export interface SourceObjectStore {
  begin(input: {
    bucket: string;
    objectKey: string;
    mediaType: SourceMediaType;
    retentionUntil: Date | null;
  }): Promise<{ multipartUploadId: string }>;
  writePart(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    bytes: Uint8Array;
  }): Promise<MultipartPart>;
  complete(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    parts: readonly MultipartPart[];
  }): Promise<{ objectVersion: string; etag: string }>;
  abort(input: { bucket: string; objectKey: string; multipartUploadId: string }): Promise<void>;
  head(input: {
    bucket: string;
    objectKey: string;
    objectVersion: string | null;
    signal?: AbortSignal;
  }): Promise<{
    exists: boolean;
    byteLength: number | null;
    etag: string | null;
    objectVersion: string | null;
  }>;
  openRead(input: {
    bucket: string;
    objectKey: string;
    objectVersion: string | null;
    signal?: AbortSignal;
  }): Promise<AsyncIterable<Uint8Array>>;
  delete(input: { bucket: string; objectKey: string; objectVersion: string | null }): Promise<void>;
  reapStaleMultipart(input: { before: Date }): Promise<number>;
}

export type MalwareScanResult =
  | { state: 'CLEAN'; engine: string; signatureVersion: string | null }
  | { state: 'INFECTED'; engine: string; signatureVersion: string | null; reason: string }
  | { state: 'UNAVAILABLE'; engine: string; signatureVersion: string | null; reason: string }
  | { state: 'FAILED'; engine: string; signatureVersion: string | null; reason: string };

export interface SourceMalwareScanner {
  scan(input: {
    bucket: string;
    objectKey: string;
    objectVersion: string | null;
    sha256: string;
    byteLength: number;
    mediaType: SourceMediaType;
  }): Promise<MalwareScanResult>;
}

export interface MutationIdentity {
  organizationId: string;
  projectId: string;
  actorPersonId: string;
  actorSessionId: string;
}

export interface SourceIntakeStore {
  consumeUploadCapability(input: {
    organizationId: string;
    personId: string;
    sessionId: string;
    sourceId: string;
    jti: string;
    requestFingerprint: string;
  }): Promise<boolean>;
  projectAccess(
    organizationId: string,
    projectId: string,
    personId: string,
  ): Promise<{ roleKeys: string[]; governanceClassification: string } | null>;
  createIntent(
    input: MutationIdentity & {
      id: string;
      governanceClassification: string;
      idempotencyKey: string;
      requestFingerprint: string;
      metadata: SourceUploadMetadata;
      extension: SourceExtension;
      sanitizedFileName: string;
      bucket: string;
      objectKey: string;
      retainedUntil: Date | null;
    },
  ): Promise<{ kind: 'CREATED' | 'REPLAYED'; source: SourceIntakeRecord }>;
  beginContent(
    input: MutationIdentity & {
      sourceId: string;
      uploadAttemptId: string;
      idempotencyKey: string;
      provisionalFingerprint: string;
    },
  ): Promise<
    | { kind: 'STARTED'; source: InternalSourceIntake }
    | { kind: 'VERIFY_REPLAY'; source: InternalSourceIntake; completedFingerprint: string }
  >;
  attachMultipart(
    input: MutationIdentity & {
      sourceId: string;
      uploadAttemptId: string;
      multipartUploadId: string;
    },
  ): Promise<void>;
  prepareContent(
    input: MutationIdentity & {
      sourceId: string;
      uploadAttemptId: string;
      idempotencyKey: string;
      finalFingerprint: string;
      mediaType: SourceMediaType;
      byteLength: number;
      pageCount: number | null;
      sha256: string;
    },
  ): Promise<
    | { kind: 'WRITE_OBJECT'; source: InternalSourceIntake }
    | { kind: 'REPLAYED'; source: SourceIntakeRecord }
    | { kind: 'DUPLICATE_PENDING'; canonicalId: string }
  >;
  recordDuplicate(
    input: MutationIdentity & {
      sourceId: string;
      canonicalId: string;
      uploadAttemptId: string;
      idempotencyKey: string;
      mediaType: SourceMediaType;
      byteLength: number;
      pageCount: number | null;
      sha256: string;
    },
  ): Promise<SourceIntakeRecord>;
  recordObjectComplete(
    input: MutationIdentity & {
      sourceId: string;
      uploadAttemptId: string;
      objectVersion: string;
      storageEtag: string;
    },
  ): Promise<InternalSourceIntake>;
  markScanning(
    input: MutationIdentity & { sourceId: string },
  ): Promise<InternalSourceIntake & { scanAttemptId: string }>;
  recordScan(
    input: MutationIdentity & {
      sourceId: string;
      idempotencyKey: string;
      scanAttemptId: string;
      scan: MalwareScanResult;
    },
  ): Promise<SourceIntakeRecord>;
  failContent(
    input: MutationIdentity & {
      sourceId: string;
      uploadAttemptId: string;
      idempotencyKey: string;
      failureCode: string;
      retryable: boolean;
    },
  ): Promise<SourceIntakeRecord | null>;
  list(organizationId: string, projectId: string): Promise<SourceIntakeRecord[]>;
  find(
    organizationId: string,
    projectId: string,
    sourceId: string,
  ): Promise<InternalSourceIntake | null>;
  claimScanRetry(
    input: MutationIdentity & {
      sourceId: string;
      idempotencyKey: string;
      requestFingerprint: string;
    },
  ): Promise<
    | { kind: 'STARTED'; source: InternalSourceIntake & { scanAttemptId: string } }
    | { kind: 'REPLAYED'; source: SourceIntakeRecord }
    | null
  >;
  completeScanRetry(
    input: MutationIdentity & {
      sourceId: string;
      idempotencyKey: string;
      scanAttemptId: string;
      scan: MalwareScanResult;
    },
  ): Promise<SourceIntakeRecord | null>;
  recordReconciledScan(input: {
    organizationId: string;
    projectId: string;
    sourceId: string;
    scanAttemptId: string;
    scan: MalwareScanResult;
  }): Promise<boolean>;
  claimScanRecovery(input: {
    organizationId: string;
    projectId: string;
    sourceId: string;
    expectedScanAttemptId: string | null;
    before: Date;
  }): Promise<(InternalSourceIntake & { scanAttemptId: string }) | null>;
  listRecoverable(before: Date): Promise<InternalSourceIntake[]>;
  markReconciledFailure(input: {
    organizationId: string;
    projectId: string;
    sourceId: string;
    failureCode: string;
  }): Promise<void>;
}
