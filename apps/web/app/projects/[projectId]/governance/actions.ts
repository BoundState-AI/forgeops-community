// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  DecisionCreateRequestSchema,
  DecisionIdParamSchema,
  DecisionListQuerySchema,
  DecisionRevisionCreateRequestSchema,
  DecisionRevisionIdParamSchema,
  RelationshipCreateRequestSchema,
  RiskCreateRequestSchema,
  RiskIdParamSchema,
  RiskListQuerySchema,
  RiskRevisionCreateRequestSchema,
  RiskRevisionIdParamSchema,
  type DecisionDetail,
  type EndpointRevisionRef,
  type Relationship,
  type RelationshipCreateRequest,
  type RiskDetail,
} from '@forgeops/shared';

import {
  createDecision,
  createDecisionRevision,
  createRelationship,
  createRisk,
  createRiskRevision,
  ForgeOpsApiError,
} from '../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../lib/session';

export interface DecisionActionState {
  error?: string;
  created?: DecisionDetail;
  revised?: DecisionDetail;
}

export interface DecisionRelationshipActionState {
  error?: string;
  created?: Relationship;
}

export interface RiskActionState {
  error?: string;
  created?: RiskDetail;
  revised?: RiskDetail;
}

export interface RiskRelationshipActionState {
  error?: string;
  created?: Relationship;
}

type ValidationFailure = {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
};
type AffectsTargetType = 'WorkItem' | 'Document' | 'SourceRequirement' | 'Project';
type EvidenceSourceType = 'EvidenceRecord' | 'EvidenceBundle';

const affectsTargetTypes: readonly AffectsTargetType[] = [
  'WorkItem',
  'Document',
  'SourceRequirement',
  'Project',
];
const evidenceSourceTypes: readonly EvidenceSourceType[] = ['EvidenceRecord', 'EvidenceBundle'];

function governancePath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/governance`;
}

function decisionPath(projectId: string, decisionId: string): string {
  return `${governancePath(projectId)}/${encodeURIComponent(decisionId)}`;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function nullWhenBlank(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function validationError(error: ValidationFailure, fallback: string): string {
  const [issue] = error.issues;
  return issue ? `${issue.path.map((part) => String(part)).join('.')}: ${issue.message}` : fallback;
}

function parseAlternatives(formData: FormData): unknown {
  const raw = formText(formData, 'alternativesJson').trim();
  try {
    return JSON.parse(raw || '[]') as unknown;
  } catch {
    return undefined;
  }
}

function parseConsultedPersonIds(formData: FormData): string[] {
  const raw = formText(formData, 'consultedPersonIds').trim();
  return raw === ''
    ? []
    : raw
        .split(',')
        .map((personId) => personId.trim())
        .filter(Boolean);
}

function decisionRevisionInput(formData: FormData) {
  return {
    question: formText(formData, 'question'),
    context: nullWhenBlank(formText(formData, 'context')),
    constraints: nullWhenBlank(formText(formData, 'constraints')),
    selectedOption: formText(formData, 'selectedOption'),
    rationale: formText(formData, 'rationale'),
    evidenceSummary: nullWhenBlank(formText(formData, 'evidenceSummary')),
    dissentOrUncertainty: nullWhenBlank(formText(formData, 'dissentOrUncertainty')),
    decisionOwnerPersonId: formText(formData, 'decisionOwnerPersonId').trim(),
    decisionAuthorityPersonId: formText(formData, 'decisionAuthorityPersonId').trim(),
    decisionDate: formText(formData, 'decisionDate').trim(),
    reconsiderationTrigger: nullWhenBlank(formText(formData, 'reconsiderationTrigger')),
    reviewDate: nullWhenBlank(formText(formData, 'reviewDate')),
    alternatives: parseAlternatives(formData),
    consultedPersonIds: parseConsultedPersonIds(formData),
  };
}

function isAffectsTargetType(value: string): value is AffectsTargetType {
  return affectsTargetTypes.some((targetType) => targetType === value);
}

function isEvidenceSourceType(value: string): value is EvidenceSourceType {
  return evidenceSourceTypes.some((sourceType) => sourceType === value);
}

export async function createDecisionAction(
  _previous: DecisionActionState,
  formData: FormData,
): Promise<DecisionActionState> {
  const parsed = DecisionCreateRequestSchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
    ...decisionRevisionInput(formData),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error, 'Invalid decision request.') };
  }

  try {
    const sessionToken = await requireSessionToken();
    const created = await createDecision(sessionToken, parsed.data);
    revalidatePath(governancePath(parsed.data.projectId));
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function createDecisionRevisionAction(
  _previous: DecisionActionState,
  formData: FormData,
): Promise<DecisionActionState> {
  const project = DecisionListQuerySchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
  });
  const decisionId = DecisionIdParamSchema.safeParse(formText(formData, 'decisionId').trim());

  if (!project.success) {
    return { error: validationError(project.error, 'Invalid project id.') };
  }
  if (!decisionId.success) {
    return { error: validationError(decisionId.error, 'Invalid decision id.') };
  }

  const parsed = DecisionRevisionCreateRequestSchema.safeParse({
    expectedRevisionNumber: Number(formText(formData, 'expectedRevisionNumber')),
    predecessorRevisionId: formText(formData, 'predecessorRevisionId').trim(),
    ...decisionRevisionInput(formData),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error, 'Invalid revision request.') };
  }

  try {
    const sessionToken = await requireSessionToken();
    const revised = await createDecisionRevision(sessionToken, decisionId.data, parsed.data);
    revalidatePath(decisionPath(project.data.projectId, decisionId.data));
    return { revised };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

function affectsTargetRevision(
  targetType: AffectsTargetType,
  formData: FormData,
): EndpointRevisionRef | null | undefined {
  if (targetType === 'WorkItem') {
    const version = Number(formText(formData, 'targetVersion'));
    return Number.isInteger(version) && version > 0
      ? { kind: 'WORK_ITEM_VERSION', version }
      : undefined;
  }

  if (targetType === 'Document') {
    const revisionId = formText(formData, 'targetRevisionId').trim();
    return revisionId === '' ? undefined : { kind: 'DOCUMENT_REVISION', revisionId };
  }

  return null;
}

function parsedRelationshipRequest(
  candidate: unknown,
): RelationshipCreateRequest | { error: string } {
  const parsed = RelationshipCreateRequestSchema.safeParse(candidate);
  return parsed.success
    ? parsed.data
    : { error: validationError(parsed.error, 'Invalid relationship request.') };
}

function buildDecisionRelationshipRequest(
  decisionId: string,
  decisionRevisionId: string,
  formData: FormData,
): RelationshipCreateRequest | { error: string } {
  const type = formText(formData, 'type').trim();
  const direction = formText(formData, 'direction').trim();
  const sourceRationale = nullWhenBlank(formText(formData, 'sourceRationale'));

  if (type === 'AFFECTS' && direction === 'affects') {
    const targetType = formText(formData, 'targetObjectType').trim();
    if (!isAffectsTargetType(targetType)) {
      return { error: 'Select a supported affected object.' };
    }

    const targetRevision = affectsTargetRevision(targetType, formData);
    if (targetRevision === undefined) {
      return { error: `A pinned ${targetType} revision is required.` };
    }

    return parsedRelationshipRequest({
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
      },
      target: {
        objectType: targetType,
        objectId: formText(formData, 'targetObjectId').trim(),
        revision: targetRevision,
      },
      sourceRationale,
    });
  }

  if (type === 'EVIDENCE_FOR' && direction === 'evidence') {
    const sourceType = formText(formData, 'sourceObjectType').trim();
    if (!isEvidenceSourceType(sourceType)) {
      return { error: 'Select a supported evidence source.' };
    }

    let sourceRevision: EndpointRevisionRef | null = null;
    if (sourceType === 'EvidenceBundle') {
      const bundleRevisionId = formText(formData, 'sourceRevisionId').trim();
      if (bundleRevisionId === '') {
        return { error: 'A pinned EvidenceBundle revision is required.' };
      }
      sourceRevision = { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId };
    }

    return parsedRelationshipRequest({
      type: 'EVIDENCE_FOR',
      source: {
        objectType: sourceType,
        objectId: formText(formData, 'sourceObjectId').trim(),
        revision: sourceRevision,
      },
      target: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
      },
      sourceRationale,
    });
  }

  return { error: 'Only Decision AFFECTS and EVIDENCE_FOR link directions are supported.' };
}

export async function createDecisionRelationshipAction(
  _previous: DecisionRelationshipActionState,
  formData: FormData,
): Promise<DecisionRelationshipActionState> {
  const project = DecisionListQuerySchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
  });
  const decisionId = DecisionIdParamSchema.safeParse(formText(formData, 'decisionId').trim());
  const decisionRevisionId = DecisionRevisionIdParamSchema.safeParse(
    formText(formData, 'decisionRevisionId').trim(),
  );

  if (!project.success) {
    return { error: validationError(project.error, 'Invalid project id.') };
  }
  if (!decisionId.success) {
    return { error: validationError(decisionId.error, 'Invalid decision id.') };
  }
  if (!decisionRevisionId.success) {
    return { error: validationError(decisionRevisionId.error, 'Invalid revision id.') };
  }

  const request = buildDecisionRelationshipRequest(
    decisionId.data,
    decisionRevisionId.data,
    formData,
  );

  if ('error' in request) {
    return request;
  }

  try {
    const sessionToken = await requireSessionToken();
    const created = await createRelationship(sessionToken, request);
    revalidatePath(decisionPath(project.data.projectId, decisionId.data));
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

type RiskAffectsTargetType = 'WorkItem' | 'SourceRequirement' | 'Project';
type RiskEvidenceSourceType = 'EvidenceRecord' | 'EvidenceBundle';

const riskAffectsTargetTypes: readonly RiskAffectsTargetType[] = [
  'WorkItem',
  'SourceRequirement',
  'Project',
];
const riskEvidenceSourceTypes: readonly RiskEvidenceSourceType[] = [
  'EvidenceRecord',
  'EvidenceBundle',
];

function riskPath(projectId: string, riskId: string): string {
  return `${governancePath(projectId)}/risks/${encodeURIComponent(riskId)}`;
}

function isRiskAffectsTargetType(value: string): value is RiskAffectsTargetType {
  return riskAffectsTargetTypes.some((t) => t === value);
}

function isRiskEvidenceSourceType(value: string): value is RiskEvidenceSourceType {
  return riskEvidenceSourceTypes.some((t) => t === value);
}

function riskRevisionInput(formData: FormData) {
  return {
    title: formText(formData, 'title'),
    description: formText(formData, 'description'),
    cause: formText(formData, 'cause'),
    event: formText(formData, 'event'),
    consequence: formText(formData, 'consequence'),
    likelihood: Number(formText(formData, 'likelihood')),
    severity: Number(formText(formData, 'severity')),
    detectability: nullWhenBlank(formText(formData, 'detectability'))
      ? Number(formText(formData, 'detectability'))
      : null,
    mitigationOwnerPersonId: formText(formData, 'mitigationOwnerPersonId').trim(),
    mitigationPlan: formText(formData, 'mitigationPlan'),
    residualLikelihood: nullWhenBlank(formText(formData, 'residualLikelihood'))
      ? Number(formText(formData, 'residualLikelihood'))
      : null,
    residualSeverity: nullWhenBlank(formText(formData, 'residualSeverity'))
      ? Number(formText(formData, 'residualSeverity'))
      : null,
    reviewDate: formText(formData, 'reviewDate').trim(),
    state: formText(formData, 'state').trim(),
    rationale: formText(formData, 'rationale'),
  };
}

export async function createRiskAction(
  _previous: RiskActionState,
  formData: FormData,
): Promise<RiskActionState> {
  const project = RiskListQuerySchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
  });
  if (!project.success) {
    return { error: validationError(project.error, 'Invalid project id.') };
  }

  const parsed = RiskCreateRequestSchema.safeParse({
    projectId: project.data.projectId,
    ...riskRevisionInput(formData),
    state: 'OPEN',
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error, 'Invalid risk request.') };
  }

  try {
    const sessionToken = await requireSessionToken();
    const created = await createRisk(sessionToken, parsed.data);
    revalidatePath(governancePath(project.data.projectId));
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function createRiskRevisionAction(
  _previous: RiskActionState,
  formData: FormData,
): Promise<RiskActionState> {
  const project = RiskListQuerySchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
  });
  const riskId = RiskIdParamSchema.safeParse(formText(formData, 'riskId').trim());

  if (!project.success) {
    return { error: validationError(project.error, 'Invalid project id.') };
  }
  if (!riskId.success) {
    return { error: validationError(riskId.error, 'Invalid risk id.') };
  }

  const expectedRevisionNumber = Number(formText(formData, 'expectedRevisionNumber'));
  const predecessorRevisionId = formText(formData, 'predecessorRevisionId').trim();
  const raw = riskRevisionInput(formData);
  const parsed = RiskRevisionCreateRequestSchema.safeParse({
    expectedRevisionNumber,
    predecessorRevisionId,
    ...raw,
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error, 'Invalid revision request.') };
  }

  try {
    const sessionToken = await requireSessionToken();
    const revised = await createRiskRevision(sessionToken, riskId.data, parsed.data);
    revalidatePath(riskPath(project.data.projectId, riskId.data));
    return { revised };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

function buildRiskRelationshipRequest(
  riskId: string,
  riskRevisionId: string,
  formData: FormData,
): RelationshipCreateRequest | { error: string } {
  const type = formText(formData, 'type').trim();
  const direction = formText(formData, 'direction').trim();
  const sourceRationale = nullWhenBlank(formText(formData, 'sourceRationale'));

  if (type === 'AFFECTS' && direction === 'affects') {
    const targetType = formText(formData, 'targetObjectType').trim();
    if (!isRiskAffectsTargetType(targetType)) {
      return { error: 'Risk AFFECTS supports only WorkItem, SourceRequirement, or Project.' };
    }

    let targetRevision: EndpointRevisionRef | null | undefined;
    if (targetType === 'WorkItem') {
      const version = Number(formText(formData, 'targetVersion'));
      targetRevision =
        Number.isInteger(version) && version > 0
          ? { kind: 'WORK_ITEM_VERSION', version }
          : undefined;
    } else {
      targetRevision = null;
    }

    if (targetRevision === undefined) {
      return { error: 'A pinned WorkItem version is required for WorkItem target.' };
    }

    return parsedRelationshipRequest({
      type: 'AFFECTS',
      source: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      target: {
        objectType: targetType,
        objectId: formText(formData, 'targetObjectId').trim(),
        revision: targetRevision,
      },
      sourceRationale,
    });
  }

  if (type === 'MITIGATES' && direction === 'mitigates') {
    const version = Number(formText(formData, 'sourceVersion'));
    if (!Number.isInteger(version) || version <= 0) {
      return { error: 'A positive WorkItem version pin is required for MITIGATES.' };
    }

    return parsedRelationshipRequest({
      type: 'MITIGATES',
      source: {
        objectType: 'WorkItem',
        objectId: formText(formData, 'sourceObjectId').trim(),
        revision: { kind: 'WORK_ITEM_VERSION', version },
      },
      target: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      sourceRationale,
    });
  }

  if (type === 'EVIDENCE_FOR' && direction === 'evidence') {
    const sourceType = formText(formData, 'sourceObjectType').trim();
    if (!isRiskEvidenceSourceType(sourceType)) {
      return { error: 'Select a supported evidence source.' };
    }

    let sourceRevision: EndpointRevisionRef | null = null;
    if (sourceType === 'EvidenceBundle') {
      const bundleRevisionId = formText(formData, 'sourceRevisionId').trim();
      if (bundleRevisionId === '') {
        return { error: 'A pinned EVIDENCE_BUNDLE_REV is required for EvidenceBundle.' };
      }
      sourceRevision = { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId };
    }

    return parsedRelationshipRequest({
      type: 'EVIDENCE_FOR',
      source: {
        objectType: sourceType,
        objectId: formText(formData, 'sourceObjectId').trim(),
        revision: sourceRevision,
      },
      target: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      sourceRationale,
    });
  }

  return {
    error: 'Only Risk AFFECTS, WorkItem MITIGATES Risk, and EVIDENCE_FOR Risk are supported.',
  };
}

export async function createRiskRelationshipAction(
  _previous: RiskRelationshipActionState,
  formData: FormData,
): Promise<RiskRelationshipActionState> {
  const project = RiskListQuerySchema.safeParse({
    projectId: formText(formData, 'projectId').trim(),
  });
  const riskId = RiskIdParamSchema.safeParse(formText(formData, 'riskId').trim());
  const riskRevisionId = RiskRevisionIdParamSchema.safeParse(
    formText(formData, 'riskRevisionId').trim(),
  );

  if (!project.success) {
    return { error: validationError(project.error, 'Invalid project id.') };
  }
  if (!riskId.success) {
    return { error: validationError(riskId.error, 'Invalid risk id.') };
  }
  if (!riskRevisionId.success) {
    return { error: validationError(riskRevisionId.error, 'Invalid revision id.') };
  }

  const request = buildRiskRelationshipRequest(riskId.data, riskRevisionId.data, formData);

  if ('error' in request) {
    return request;
  }

  try {
    const sessionToken = await requireSessionToken();
    const created = await createRelationship(sessionToken, request);
    revalidatePath(riskPath(project.data.projectId, riskId.data));
    return { created };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}
