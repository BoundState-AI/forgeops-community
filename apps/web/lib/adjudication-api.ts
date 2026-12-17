// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

import {
  ActionRecordConfirmWorkItemRequestSchema,
  AdjudicationAdvisorAnswerRequestSchema,
  AdjudicationAdvisorProposalRetryRequestSchema,
  AdjudicationAdvisorQuestionRequestSchema,
  AdjudicationJudgmentAcceptRequestSchema,
  AdjudicationSessionCreateRequestSchema,
  AdjudicationSessionCandidateSchema,
  AdjudicationSessionDetailSchema,
  AdjudicationSessionListItemSchema,
  AdjudicationSessionSchema,
  ApiErrorSchema,
  SessionClaimCreateRequestSchema,
  SessionClaimSchema,
  type ActionRecordConfirmWorkItemRequest,
  type AdjudicationAdvisorAnswerRequest,
  type AdjudicationAdvisorProposalRetryRequest,
  type AdjudicationAdvisorQuestionRequest,
  type AdjudicationJudgmentAcceptRequest,
  type AdjudicationSession,
  type AdjudicationSessionCandidate,
  type AdjudicationSessionCreateRequest,
  type AdjudicationSessionDetail,
  type AdjudicationSessionListItem,
  type SessionClaim,
  type SessionClaimCreateRequest,
} from '@forgeops/shared';

import { ForgeOpsApiError } from './forgeops-api';

const apiOrigin =
  process.env['FORGEOPS_API_ORIGIN'] ??
  process.env['NEXT_PUBLIC_API_ORIGIN'] ??
  'http://localhost:4000';

async function apiRequest<T>(path: string, sessionToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiOrigin}/api/v1${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      ...init?.headers,
      cookie: `forgeops_session=${sessionToken}`,
    },
  });

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));

    throw parsed.success
      ? new ForgeOpsApiError(
          response.status,
          parsed.data.message,
          parsed.data.code,
          parsed.data.details,
        )
      : new ForgeOpsApiError(response.status, `ForgeOps API returned ${response.status}.`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

/** A project-scoped list is parsed against the shared public transport contract. */
export async function fetchAdjudicationSessions(
  sessionToken: string,
  projectId: string,
): Promise<AdjudicationSessionListItem[]> {
  return AdjudicationSessionListItemSchema.array().parse(
    await apiRequest<unknown>(
      `/adjudication-sessions?projectId=${encodeURIComponent(projectId)}`,
      sessionToken,
    ),
  );
}

/** Pack-derived candidates keep the Phase 1 source scope server-owned. */
export async function fetchAdjudicationSessionCandidates(
  sessionToken: string,
  projectId: string,
): Promise<AdjudicationSessionCandidate[]> {
  return AdjudicationSessionCandidateSchema.array().parse(
    await apiRequest<unknown>(
      `/adjudication-sessions/candidates?projectId=${encodeURIComponent(projectId)}`,
      sessionToken,
    ),
  );
}

/** A detail read is schema-validated before it reaches a Server or Client Component. */
export async function fetchAdjudicationSession(
  sessionToken: string,
  projectId: string,
  sessionId: string,
): Promise<AdjudicationSessionDetail> {
  return AdjudicationSessionDetailSchema.parse(
    await apiRequest<unknown>(
      `/adjudication-sessions/${encodeURIComponent(sessionId)}?projectId=${encodeURIComponent(projectId)}`,
      sessionToken,
    ),
  );
}

export async function createAdjudicationSession(
  sessionToken: string,
  request: AdjudicationSessionCreateRequest,
): Promise<AdjudicationSession> {
  const command = AdjudicationSessionCreateRequestSchema.parse(request);

  return AdjudicationSessionSchema.parse(
    await apiRequest<unknown>('/adjudication-sessions', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

/** Human claims are tenant/session-scoped server-side before an advisor sees them. */
export async function recordAdjudicationSessionClaim(
  sessionToken: string,
  request: SessionClaimCreateRequest,
): Promise<SessionClaim> {
  const command = SessionClaimCreateRequestSchema.parse(request);

  return SessionClaimSchema.parse(
    await apiRequest<unknown>(
      `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/claims`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
      },
    ),
  );
}

export async function askAdjudicationAdvisor(
  sessionToken: string,
  request: AdjudicationAdvisorQuestionRequest,
): Promise<void> {
  const command = AdjudicationAdvisorQuestionRequestSchema.parse(request);

  await apiRequest<unknown>(
    `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/advisor/questions`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
}

export async function answerAdjudicationAdvisor(
  sessionToken: string,
  request: AdjudicationAdvisorAnswerRequest,
): Promise<void> {
  const command = AdjudicationAdvisorAnswerRequestSchema.parse(request);

  await apiRequest<unknown>(
    `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/advisor-answers`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
}

/**
 * A proposal retry is deliberately separate from answering: the API reuses
 * the prior immutable answer/input snapshot and appends a linked new run.
 */
export async function retryAdjudicationAdvisorProposal(
  sessionToken: string,
  request: AdjudicationAdvisorProposalRetryRequest,
): Promise<void> {
  const command = AdjudicationAdvisorProposalRetryRequestSchema.parse(request);

  await apiRequest<unknown>(
    `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/advisor/proposals/retry`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
}

export async function recordAdjudicationJudgments(
  sessionToken: string,
  request: AdjudicationJudgmentAcceptRequest,
): Promise<void> {
  const command = AdjudicationJudgmentAcceptRequestSchema.parse(request);

  await apiRequest<unknown>(
    `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/judgments`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
}

export async function confirmAdjudicationActionWorkItem(
  sessionToken: string,
  request: ActionRecordConfirmWorkItemRequest,
): Promise<void> {
  const command = ActionRecordConfirmWorkItemRequestSchema.parse(request);

  await apiRequest<unknown>(
    `/adjudication-sessions/${encodeURIComponent(command.adjudicationSessionId)}/actions/${encodeURIComponent(command.actionRecordId)}/confirm`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
}
