// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  EvidenceRecord,
  EvidenceBundle,
  EvidenceBundleRevision,
  EvidenceBundleMember,
  EvidenceVerificationEvent,
  EvidenceBundleMemberInput,
} from '@forgeops/shared';

import type { Prisma } from '../infrastructure/database/prisma.service';

export const EVIDENCE_STORE = Symbol('EVIDENCE_STORE');

export type PrismaTx = Prisma.TransactionClient;

export interface EvidenceStore {
  createRecord(data: {
    organizationId: string;
    kind: string;
    contentHash: string;
    originatingSystem: string;
    dataReference: string;
    validityConditions?: string | null;
    capturedByPersonId: string;
    actorSessionId: string | null;
    linkedRequirementId?: string | null;
    linkedWorkItemId?: string | null;
  }): Promise<EvidenceRecord>;

  createBundle(data: {
    organizationId: string;
    capturedByPersonId: string;
    actorSessionId: string | null;
    linkedRequirementId?: string | null;
    linkedWorkItemId?: string | null;
  }): Promise<EvidenceBundle>;

  createBundleWithRevision(params: {
    organizationId: string;
    capturedByPersonId: string;
    actorSessionId: string | null;
    linkedRequirementId?: string | null;
    linkedWorkItemId?: string | null;
    completeness: 'COMPLETE' | 'PARTIAL' | 'UNKNOWN';
    validityConditions?: string | null;
    originatingSystem: string;
    members: Array<{
      memberObjectType: EvidenceBundleMemberInput['memberObjectType'];
      memberObjectId: string;
      pinnedRevision: EvidenceBundleMemberInput['pinnedRevision'];
      memberContentHash: string | null;
    }>;
    manifestSha256: string;
  }): Promise<{
    bundle: EvidenceBundle;
    revision: EvidenceBundleRevision;
    members: EvidenceBundleMember[];
  }>;

  createBundleRevision(params: {
    organizationId: string;
    bundleId: string;
    completeness: 'COMPLETE' | 'PARTIAL' | 'UNKNOWN';
    validityConditions?: string | null;
    originatingSystem: string;
    capturedByPersonId: string;
    actorSessionId: string | null;
    members: Array<{
      memberObjectType: EvidenceBundleMemberInput['memberObjectType'];
      memberObjectId: string;
      pinnedRevision: EvidenceBundleMemberInput['pinnedRevision'];
      memberContentHash: string | null;
    }>;
    manifestSha256: string;
  }): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }>;

  appendVerification(params: {
    organizationId: string;
    evidenceObjectType: 'EvidenceRecord' | 'EvidenceBundleRevision';
    evidenceObjectId: string;
    outcome: 'VERIFIED' | 'FAILED' | 'RETRACTED';
    verifiedByPersonId: string;
    actorSessionId: string | null;
    rationale: string;
  }): Promise<EvidenceVerificationEvent>;

  getRecord(organizationId: string, id: string): Promise<EvidenceRecord | null>;
  getBundle(organizationId: string, id: string): Promise<EvidenceBundle | null>;
  getBundleRevision(organizationId: string, id: string): Promise<EvidenceBundleRevision | null>;
  listBundleRevisions(organizationId: string, bundleId: string): Promise<EvidenceBundleRevision[]>;
  listMembers(organizationId: string, bundleRevisionId: string): Promise<EvidenceBundleMember[]>;
  listVerifications(
    organizationId: string,
    evidenceObjectType: string,
    evidenceObjectId: string,
  ): Promise<EvidenceVerificationEvent[]>;
  findLatestVerification(
    organizationId: string,
    evidenceObjectType: string,
    evidenceObjectId: string,
  ): Promise<EvidenceVerificationEvent | null>;
  listRecords(organizationId: string): Promise<EvidenceRecord[]>;
  listBundles(organizationId: string): Promise<EvidenceBundle[]>;
  listTraceObjects(
    organizationId: string,
    subjectIds: readonly string[],
    evidenceObjectIds: readonly string[],
  ): Promise<{ records: EvidenceRecord[]; bundles: EvidenceBundle[] }>;
  /** Narrow helper for EvidenceGatePort: bundles that declare this workItem as subject. */
  listBundlesForWorkItem(organizationId: string, workItemId: string): Promise<EvidenceBundle[]>;
  /** Narrow helper: find latest bundle revision id for a bundle (for gate snapshot). */
  findLatestBundleRevision(
    organizationId: string,
    bundleId: string,
  ): Promise<EvidenceBundleRevision | null>;
}
