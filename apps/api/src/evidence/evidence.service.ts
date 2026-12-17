// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import { PolicyService } from '../policy/policy.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import {
  EvidenceRecordCreateRequestSchema,
  TRACE_LIMITS,
  EvidenceBundleCreateWithRevisionRequestSchema,
  EvidenceBundleRevisionCreateRequestSchema,
  EvidenceVerificationCreateRequestSchema,
  buildEvidenceBundleManifestCanonicalString,
  type AuthenticatedPrincipal,
  type EvidenceRecord,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceBundleMember,
  type EvidenceVerificationEvent,
  type EvidenceRecordCreateRequest,
  type EvidenceBundleRevisionCreateRequest,
  type EvidenceBundleCreateWithRevisionRequest,
  type EvidenceVerificationCreateRequest,
} from '@forgeops/shared';
import { EVIDENCE_STORE, type EvidenceStore } from './evidence.store';
import { createHash } from 'node:crypto';
import { RelationshipsService } from '../relationships/relationships.service';

function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

@Injectable()
export class EvidenceService {
  constructor(
    @Inject(EVIDENCE_STORE) private readonly store: EvidenceStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
  ) {}

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const res = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (res.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', res.reason ?? 'forbidden');
    }
  }

  async createRecord(
    principal: AuthenticatedPrincipal,
    req: EvidenceRecordCreateRequest,
  ): Promise<EvidenceRecord> {
    this.authorize(principal, 'evidence.record.create');
    const parsed = EvidenceRecordCreateRequestSchema.parse(req);
    // Direct links require at least one subject per plan
    if (!parsed.linkedRequirementId && !parsed.linkedWorkItemId) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'evidence record requires at least one subject link (requirement or work item)',
      );
    }
    return this.store.createRecord({
      organizationId: principal.organizationId,
      kind: parsed.kind,
      contentHash: parsed.contentHash,
      originatingSystem: parsed.originatingSystem,
      dataReference: parsed.dataReference,
      validityConditions: parsed.validityConditions ?? null,
      capturedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      linkedRequirementId: parsed.linkedRequirementId ?? null,
      linkedWorkItemId: parsed.linkedWorkItemId ?? null,
    });
  }

  async createBundle(
    principal: AuthenticatedPrincipal,
    linkedRequirementId?: string | null,
    linkedWorkItemId?: string | null,
  ): Promise<EvidenceBundle> {
    // Creating a logical bundle is a narrow internal step; expose via revision create for UI. Keep service entry for completeness.
    this.authorize(principal, 'evidence.bundle.revision.create');
    if (!linkedRequirementId && !linkedWorkItemId) {
      throw new ForgeOpsError('BAD_REQUEST', 'bundle requires at least one subject link');
    }
    return this.store.createBundle({
      organizationId: principal.organizationId,
      capturedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      linkedRequirementId: linkedRequirementId ?? null,
      linkedWorkItemId: linkedWorkItemId ?? null,
    });
  }

  async createBundleRevision(
    principal: AuthenticatedPrincipal,
    bundleId: string,
    req: EvidenceBundleRevisionCreateRequest,
  ): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }> {
    this.authorize(principal, 'evidence.bundle.revision.create');
    const parsed = EvidenceBundleRevisionCreateRequestSchema.parse(req);

    // Verify bundle exists in tenant
    const bundle = await this.store.getBundle(principal.organizationId, bundleId);
    if (!bundle) throw new ForgeOpsError('NOT_FOUND', 'evidence bundle not found');

    const manifestSha256 = this.manifestSha256(parsed);

    return this.store.createBundleRevision({
      organizationId: principal.organizationId,
      bundleId,
      completeness: parsed.completeness,
      validityConditions: parsed.validityConditions ?? null,
      originatingSystem: parsed.originatingSystem,
      capturedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      members: parsed.members,
      manifestSha256,
    });
  }

  async createBundleWithRevision(
    principal: AuthenticatedPrincipal,
    request: EvidenceBundleCreateWithRevisionRequest,
  ): Promise<{
    bundle: EvidenceBundle;
    revision: EvidenceBundleRevision;
    members: EvidenceBundleMember[];
  }> {
    this.authorize(principal, 'evidence.bundle.revision.create');
    const parsed = EvidenceBundleCreateWithRevisionRequestSchema.parse(request);
    return this.store.createBundleWithRevision({
      organizationId: principal.organizationId,
      capturedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      ...(parsed.linkedRequirementId !== undefined
        ? { linkedRequirementId: parsed.linkedRequirementId }
        : {}),
      ...(parsed.linkedWorkItemId !== undefined
        ? { linkedWorkItemId: parsed.linkedWorkItemId }
        : {}),
      completeness: parsed.revision.completeness,
      validityConditions: parsed.revision.validityConditions ?? null,
      originatingSystem: parsed.revision.originatingSystem,
      members: parsed.revision.members,
      manifestSha256: this.manifestSha256(parsed.revision),
    });
  }

  private manifestSha256(request: EvidenceBundleRevisionCreateRequest): string {
    return sha256Hex(
      buildEvidenceBundleManifestCanonicalString({
        completeness: request.completeness,
        validityConditions: request.validityConditions ?? null,
        originatingSystem: request.originatingSystem,
        members: request.members.map((member) => ({
          memberObjectType: member.memberObjectType,
          memberObjectId: member.memberObjectId,
          pinnedRevision: member.pinnedRevision,
          memberContentHash: member.memberContentHash,
        })),
      }),
    );
  }

  async verify(
    principal: AuthenticatedPrincipal,
    evidenceObjectType: 'EvidenceRecord' | 'EvidenceBundleRevision',
    evidenceObjectId: string,
    req: EvidenceVerificationCreateRequest,
  ): Promise<EvidenceVerificationEvent> {
    this.authorize(principal, 'evidence.verify');
    const parsed = EvidenceVerificationCreateRequestSchema.parse(req);

    // Append-only verification event; policy-gated above.
    return this.store.appendVerification({
      organizationId: principal.organizationId,
      evidenceObjectType,
      evidenceObjectId,
      outcome: parsed.outcome,
      verifiedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      rationale: parsed.rationale,
    });
  }

  async getRecord(principal: AuthenticatedPrincipal, id: string): Promise<EvidenceRecord | null> {
    this.authorize(principal, 'evidence.read');
    return this.store.getRecord(principal.organizationId, id);
  }

  async getBundle(principal: AuthenticatedPrincipal, id: string): Promise<EvidenceBundle | null> {
    this.authorize(principal, 'evidence.read');
    return this.store.getBundle(principal.organizationId, id);
  }

  async listRecords(principal: AuthenticatedPrincipal): Promise<EvidenceRecord[]> {
    this.authorize(principal, 'evidence.read');
    return this.store.listRecords(principal.organizationId);
  }

  async listBundles(principal: AuthenticatedPrincipal): Promise<EvidenceBundle[]> {
    this.authorize(principal, 'evidence.read');
    return this.store.listBundles(principal.organizationId);
  }

  async listTraceObjects(
    principal: AuthenticatedPrincipal,
    subjectIds: readonly string[],
    evidenceObjectIds: readonly string[],
  ): Promise<{ records: EvidenceRecord[]; bundles: EvidenceBundle[] }> {
    this.authorize(principal, 'evidence.read');
    const distinctSubjectIds = [...new Set(subjectIds)];
    const distinctEvidenceObjectIds = [...new Set(evidenceObjectIds)];
    if (
      new Set([...distinctSubjectIds, ...distinctEvidenceObjectIds]).size >
      TRACE_LIMITS.MAX_BULK_ENDPOINTS
    ) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `Evidence bulk reads accept at most ${TRACE_LIMITS.MAX_BULK_ENDPOINTS} IDs per call.`,
      );
    }
    if (distinctSubjectIds.length === 0 && distinctEvidenceObjectIds.length === 0) {
      return { records: [], bundles: [] };
    }
    return this.store.listTraceObjects(
      principal.organizationId,
      distinctSubjectIds,
      distinctEvidenceObjectIds,
    );
  }

  async listBundleRevisions(
    principal: AuthenticatedPrincipal,
    bundleId: string,
  ): Promise<EvidenceBundleRevision[]> {
    this.authorize(principal, 'evidence.read');
    return this.store.listBundleRevisions(principal.organizationId, bundleId);
  }

  async listMembers(
    principal: AuthenticatedPrincipal,
    bundleRevisionId: string,
  ): Promise<EvidenceBundleMember[]> {
    this.authorize(principal, 'evidence.read');
    return this.store.listMembers(principal.organizationId, bundleRevisionId);
  }

  async listVerifications(
    principal: AuthenticatedPrincipal,
    evidenceObjectType: string,
    evidenceObjectId: string,
  ): Promise<EvidenceVerificationEvent[]> {
    this.authorize(principal, 'evidence.read');
    return this.store.listVerifications(
      principal.organizationId,
      evidenceObjectType,
      evidenceObjectId,
    );
  }

  async snapshot(organizationId: string, workItemId: string, referenceWorkItemVersion?: number) {
    const [requiredEvidenceAndPassingVerification, verificationRetractable] = await Promise.all([
      this.hasRequiredEvidenceAndPassingVerification(
        workItemId,
        organizationId,
        referenceWorkItemVersion,
      ),
      this.verificationRetractable(workItemId, organizationId, referenceWorkItemVersion),
    ]);

    return { requiredEvidenceAndPassingVerification, verificationRetractable };
  }

  // EvidenceGatePort implementation for D-0060 guards (real provider)
  async hasRequiredEvidenceAndPassingVerification(
    workItemId: string,
    organizationId: string,
    referenceWorkItemVersion?: number,
  ): Promise<boolean> {
    // Evidence linked directly or via bundle member to this workItem.
    // For M2.4 the DB trigger is the authoritative gate; this is the service projection.
    const records = await this.store.listRecords(organizationId);
    const linkedRecords = records.filter((r) => r.linkedWorkItemId === workItemId);

    for (const rec of linkedRecords) {
      const v = await this.store.findLatestVerification(organizationId, 'EvidenceRecord', rec.id);
      if (v && v.outcome === 'VERIFIED') {
        return true;
      }
    }
    // Bundle path: if a bundle revision that is COMPLETE+VERIFIED links the work item via membership, accept.
    const bundles = await this.store.listBundlesForWorkItem(organizationId, workItemId);
    for (const b of bundles) {
      const current = await this.store.findLatestBundleRevision(organizationId, b.id);
      if (current && current.completeness === 'COMPLETE') {
        const v = await this.store.findLatestVerification(
          organizationId,
          'EvidenceBundleRevision',
          current.id,
        );
        const members = await this.store.listMembers(organizationId, current.id);
        const pinsCurrent = (
          await Promise.all(
            members.map((member) =>
              this.isBundleMemberPinCurrent(
                organizationId,
                member,
                workItemId,
                referenceWorkItemVersion,
              ),
            ),
          )
        ).every(Boolean);
        if (v?.outcome === 'VERIFIED' && pinsCurrent) {
          return true;
        }
      }
    }
    return false;
  }

  async verificationRetractable(
    workItemId: string,
    organizationId: string,
    referenceWorkItemVersion?: number,
  ): Promise<boolean> {
    return !(await this.hasRequiredEvidenceAndPassingVerification(
      workItemId,
      organizationId,
      referenceWorkItemVersion,
    ));
  }

  private async isBundleMemberPinCurrent(
    organizationId: string,
    member: EvidenceBundleMember,
    transitioningWorkItemId: string,
    referenceWorkItemVersion?: number,
  ): Promise<boolean> {
    if (!member.pinnedRevision) {
      return true;
    }
    if (
      member.memberObjectType === 'WorkItem' &&
      member.memberObjectId === transitioningWorkItemId &&
      member.pinnedRevision.kind === 'WORK_ITEM_VERSION' &&
      typeof referenceWorkItemVersion === 'number'
    ) {
      if (member.pinnedRevision.version === referenceWorkItemVersion) {
        return true;
      }
    }
    return this.relationships.endpointPinIsCurrent(organizationId, {
      objectType: member.memberObjectType,
      objectId: member.memberObjectId,
      revision: member.pinnedRevision,
    });
  }
}
