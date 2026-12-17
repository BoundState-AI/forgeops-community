// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  RelationshipCreateRequestSchema,
  RelationshipRetireRequestSchema,
  EvidenceRecordCreateRequestSchema,
  EvidenceBundleRevisionCreateRequestSchema,
  EvidenceVerificationCreateRequestSchema,
  BaselineCaptureRequestSchema,
  BaselineImpactEvaluationRequestSchema,
  type Relationship,
  type RelationshipStateEvent,
  type EvidenceRecord,
  type EvidenceBundleRevision,
  type EvidenceBundleMember,
  type EvidenceVerificationEvent,
  type ConfigurationBaseline,
  type BaselineReproduceResult,
  type BaselineImpactBatch,
  type EndpointRevisionRef,
} from '@forgeops/shared';

import {
  createRelationship,
  retireRelationship,
  createEvidenceRecord,
  createEvidenceBundleWithRevision,
  createEvidenceBundleRevision,
  verifyEvidenceRecord,
  verifyEvidenceBundleRevision,
  captureBaseline,
  reproduceBaseline,
  evaluateBaselineImpact,
  ForgeOpsApiError,
} from '../../lib/forgeops-api';
import { requireSessionToken } from '../../lib/session';

export interface RelationshipActionState {
  error?: string;
  created?: Relationship;
  retired?: RelationshipStateEvent;
}

export interface EvidenceRecordActionState {
  error?: string;
  created?: EvidenceRecord;
}

export interface EvidenceBundleActionState {
  error?: string;
  bundleId?: string;
  revision?: { revision: EvidenceBundleRevision; members: EvidenceBundleMember[] };
}

export interface EvidenceVerifyActionState {
  error?: string;
  verified?: EvidenceVerificationEvent;
}

export interface BaselineActionState {
  error?: string;
  captured?: ConfigurationBaseline;
  reproduced?: BaselineReproduceResult;
  evaluated?: { batch: BaselineImpactBatch; itemCount: number };
}

function buildRevision(
  kind: string,
  revisionId: string,
  version: string,
): EndpointRevisionRef | null {
  if (kind === 'DOCUMENT_REVISION' && revisionId) {
    return { kind: 'DOCUMENT_REVISION', revisionId };
  }
  if (kind === 'WORK_ITEM_VERSION' && version) {
    const parsedVersion = Number(version);
    if (Number.isInteger(parsedVersion) && parsedVersion > 0) {
      return { kind: 'WORK_ITEM_VERSION', version: parsedVersion };
    }
  }
  if (kind === 'EVIDENCE_BUNDLE_REV' && revisionId) {
    return { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId: revisionId };
  }
  if (kind === 'DECISION_REVISION' && revisionId) {
    return { kind: 'DECISION_REVISION', revisionId };
  }
  if (kind === 'RISK_REVISION' && revisionId) {
    return { kind: 'RISK_REVISION', revisionId };
  }
  return null;
}

function revalidateReturnPath(formData: FormData): void {
  const workItemId = `${formData.get('workItemId') ?? ''}`.trim();
  revalidatePath(workItemId ? `/work/${encodeURIComponent(workItemId)}` : '/work');
}

/** M2.4 narrow: create a relationship (caller supplies legal endpoints per registry). */
export async function createRelationshipAction(
  _previous: RelationshipActionState,
  formData: FormData,
): Promise<RelationshipActionState> {
  const sessionToken = await requireSessionToken();

  const type = `${formData.get('type') ?? ''}`.trim();
  const sourceObjectType = `${formData.get('sourceObjectType') ?? ''}`.trim();
  const sourceObjectId = `${formData.get('sourceObjectId') ?? ''}`.trim();
  const sourceRevisionKind = `${formData.get('sourceRevisionKind') ?? ''}`.trim();
  const sourceRevisionId = `${formData.get('sourceRevisionId') ?? ''}`.trim();
  const sourceVersion = `${formData.get('sourceVersion') ?? ''}`.trim();
  const targetObjectType = `${formData.get('targetObjectType') ?? ''}`.trim();
  const targetObjectId = `${formData.get('targetObjectId') ?? ''}`.trim();
  const targetRevisionKind = `${formData.get('targetRevisionKind') ?? ''}`.trim();
  const targetRevisionId = `${formData.get('targetRevisionId') ?? ''}`.trim();
  const targetVersion = `${formData.get('targetVersion') ?? ''}`.trim();
  const sourceRationale = `${formData.get('sourceRationale') ?? ''}`.trim();

  const sourceRevision = buildRevision(sourceRevisionKind, sourceRevisionId, sourceVersion);
  const targetRevision = buildRevision(targetRevisionKind, targetRevisionId, targetVersion);

  const parsed = RelationshipCreateRequestSchema.safeParse({
    type,
    source: {
      objectType: sourceObjectType || undefined,
      objectId: sourceObjectId,
      revision: sourceRevision,
    },
    target: {
      objectType: targetObjectType || undefined,
      objectId: targetObjectId,
      revision: targetRevision,
    },
    ...(sourceRationale ? { sourceRationale } : {}),
  });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid relationship request.',
    };
  }

  try {
    const created = await createRelationship(sessionToken, parsed.data);
    revalidateReturnPath(formData);
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

/** M2.4 narrow: retire with rationale. */
export async function retireRelationshipAction(
  _previous: RelationshipActionState,
  formData: FormData,
): Promise<RelationshipActionState> {
  const sessionToken = await requireSessionToken();
  const relationshipId = `${formData.get('relationshipId') ?? ''}`.trim();
  const rationale = `${formData.get('rationale') ?? ''}`.trim();

  const parsed = RelationshipRetireRequestSchema.safeParse({ rationale });

  if (!parsed.success || !relationshipId) {
    return { error: 'Relationship id and rationale are required.' };
  }

  try {
    const retired = await retireRelationship(sessionToken, relationshipId, parsed.data);
    revalidateReturnPath(formData);
    return { retired };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function createEvidenceRecordAction(
  _previous: EvidenceRecordActionState,
  formData: FormData,
): Promise<EvidenceRecordActionState> {
  const sessionToken = await requireSessionToken();
  const kind = `${formData.get('kind') ?? ''}`.trim();
  const contentHash = `${formData.get('contentHash') ?? ''}`.trim();
  const originatingSystem = `${formData.get('originatingSystem') ?? ''}`.trim();
  const dataReference = `${formData.get('dataReference') ?? ''}`.trim();
  const validityConditions = `${formData.get('validityConditions') ?? ''}`.trim();
  const linkedWorkItemId = `${formData.get('linkedWorkItemId') ?? ''}`.trim();

  const parsed = EvidenceRecordCreateRequestSchema.safeParse({
    kind,
    contentHash,
    originatingSystem,
    dataReference,
    ...(validityConditions ? { validityConditions } : {}),
    ...(linkedWorkItemId ? { linkedWorkItemId } : {}),
  });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid evidence record.',
    };
  }

  try {
    const created = await createEvidenceRecord(sessionToken, parsed.data);
    revalidateReturnPath(formData);
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function createEvidenceBundleRevisionAction(
  _previous: EvidenceBundleActionState,
  formData: FormData,
): Promise<EvidenceBundleActionState> {
  const sessionToken = await requireSessionToken();
  const linkedWorkItemId = `${formData.get('linkedWorkItemId') ?? ''}`.trim() || undefined;
  const completeness = `${formData.get('completeness') ?? 'PARTIAL'}` as
    'COMPLETE' | 'PARTIAL' | 'UNKNOWN';
  const originatingSystem = `${formData.get('originatingSystem') ?? 'forgeops-web'}`.trim();
  const validityConditions = `${formData.get('validityConditions') ?? ''}`.trim();

  // Member fields (minimal one member for the revision)
  const memberObjectType = `${formData.get('memberObjectType') ?? ''}`.trim();
  const memberObjectId = `${formData.get('memberObjectId') ?? ''}`.trim();
  const memberContentHash = `${formData.get('memberContentHash') ?? ''}`.trim();
  const memberRevisionKind = `${formData.get('memberRevisionKind') ?? ''}`.trim();
  const memberRevisionId = `${formData.get('memberRevisionId') ?? ''}`.trim();
  const memberVersion = `${formData.get('memberVersion') ?? ''}`.trim();
  const existingBundleId = `${formData.get('bundleId') ?? ''}`.trim();

  const memberInput = {
    memberObjectType: memberObjectType || 'WorkItem',
    memberObjectId: memberObjectId || (linkedWorkItemId ?? ''),
    pinnedRevision: buildRevision(memberRevisionKind, memberRevisionId, memberVersion),
    memberContentHash: memberContentHash || null,
  };

  const req = EvidenceBundleRevisionCreateRequestSchema.safeParse({
    completeness,
    ...(validityConditions ? { validityConditions } : {}),
    originatingSystem,
    members: [memberInput],
  });

  if (!req.success) {
    const [issue] = req.error.issues;
    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid bundle revision.',
    };
  }

  try {
    if (!existingBundleId) {
      const created = await createEvidenceBundleWithRevision(sessionToken, {
        ...(linkedWorkItemId ? { linkedWorkItemId } : {}),
        revision: req.data,
      });
      revalidateReturnPath(formData);
      return {
        bundleId: created.bundle.id,
        revision: { revision: created.revision, members: created.members },
      };
    }
    const revision = await createEvidenceBundleRevision(sessionToken, existingBundleId, req.data);
    revalidateReturnPath(formData);
    return { bundleId: existingBundleId, revision };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

/** M2.4: append verification to record or bundle revision. */
export async function verifyEvidenceAction(
  _previous: EvidenceVerifyActionState,
  formData: FormData,
): Promise<EvidenceVerifyActionState> {
  const sessionToken = await requireSessionToken();
  const target = `${formData.get('target') ?? ''}`.trim(); // 'record' | 'bundleRev'
  const targetId = `${formData.get('targetId') ?? ''}`.trim();
  const outcome = `${formData.get('outcome') ?? ''}`.trim() as 'VERIFIED' | 'FAILED' | 'RETRACTED';
  const rationale = `${formData.get('rationale') ?? ''}`.trim();

  const parsed = EvidenceVerificationCreateRequestSchema.safeParse({ outcome, rationale });

  if (!parsed.success || !targetId) {
    return { error: 'Target id, outcome, and rationale are required.' };
  }

  try {
    let verified: EvidenceVerificationEvent;
    if (target === 'bundleRev') {
      verified = await verifyEvidenceBundleRevision(sessionToken, targetId, parsed.data);
    } else {
      verified = await verifyEvidenceRecord(sessionToken, targetId, parsed.data);
    }
    revalidateReturnPath(formData);
    return { verified };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

/** M2.4: capture baseline for project + requirement set. */
export async function captureBaselineAction(
  _previous: BaselineActionState,
  formData: FormData,
): Promise<BaselineActionState> {
  const sessionToken = await requireSessionToken();
  const purpose = `${formData.get('purpose') ?? 'VERIFICATION'}`;
  const projectId = `${formData.get('projectId') ?? ''}`.trim();
  const requirementSetId = `${formData.get('requirementSetId') ?? ''}`.trim();

  const parsed = BaselineCaptureRequestSchema.safeParse({ purpose, projectId, requirementSetId });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid baseline capture.',
    };
  }

  try {
    const captured = await captureBaseline(sessionToken, parsed.data);
    revalidateReturnPath(formData);
    return { captured };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

/** M2.4: reproduce + optional bounded impact evaluation. */
export async function reproduceAndEvaluateBaselineAction(
  _previous: BaselineActionState,
  formData: FormData,
): Promise<BaselineActionState> {
  const sessionToken = await requireSessionToken();
  const baselineId = `${formData.get('baselineId') ?? ''}`.trim();
  const doEvaluate = `${formData.get('doEvaluate') ?? ''}` === 'true';
  const maxDepth = Number(`${formData.get('maxDepth') ?? '3'}`);

  if (!baselineId) {
    return { error: 'baselineId is required.' };
  }

  try {
    const reproduced = await reproduceBaseline(sessionToken, baselineId);

    if (!doEvaluate) {
      return { reproduced };
    }

    const evaluation = BaselineImpactEvaluationRequestSchema.safeParse({
      maxDepth: Number.isInteger(maxDepth) ? maxDepth : 3,
    });
    if (!evaluation.success) {
      return { reproduced, error: evaluation.error.issues[0]?.message ?? 'Invalid impact bound.' };
    }
    const evaluated = await evaluateBaselineImpact(sessionToken, baselineId, evaluation.data);
    revalidateReturnPath(formData);
    return { reproduced, evaluated: { batch: evaluated.batch, itemCount: evaluated.items.length } };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}
