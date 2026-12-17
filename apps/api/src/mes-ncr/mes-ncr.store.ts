// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR store contract
 * Purpose: Defines the atomic persistence boundary for NCR-01..10.
 */

import type {
  Mes4bBoardProposalRequest,
  Mes4bBoardVoteRequest,
  Mes4bClosureRequest,
  Mes4bContainmentRequest,
  Mes4bDispositionOperationRequest,
  Mes4bEscapeRequest,
  Mes4bNcrDetail,
  Mes4bNcrState,
  Mes4bReopenVoidRequest,
  Mes4bRaiseRequest,
  Mes4bScopeRequest,
  Mes0OperationKind,
} from '@forgeops/shared';

export const MES_NCR_STORE = Symbol('MES_NCR_STORE');

export type MesNcrMutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export interface MesNcrStore {
  loadNcr(organizationId: string, ncrId: string): Promise<Mes4bNcrDetail | null>;
  loadDispositionOperationAuthorizationContext(
    organizationId: string,
    ncrId: string,
  ): Promise<{
    projectId: string;
    operationKind: Mes0OperationKind;
    travelerRevisionOperationId: string;
  } | null>;
  listNcrs(organizationId: string, projectId?: string): Promise<Mes4bNcrDetail[]>;
  loadPackage(
    organizationId: string,
    ncrId: string,
  ): Promise<{
    id: string;
    ncrId: string;
    generatorVersion: string;
    content: Uint8Array;
    contentSha256: string;
    inputSnapshot: Record<string, unknown>;
    inputSnapshotSha256: string;
    approvalState: string;
  } | null>;
  evaluateAcceptance(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<{ accepted: true } | { accepted: false; code: string; message: string }>;

  raise(
    params: MesNcrMutationContext & {
      ncrId: string;
      displayId: string;
      request: Mes4bRaiseRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  recordContainment(
    params: MesNcrMutationContext & {
      ncrId: string;
      request: Mes4bContainmentRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  recordScope(
    params: MesNcrMutationContext & {
      ncrId: string;
      request: Mes4bScopeRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  recordDecision(
    params: MesNcrMutationContext & {
      ncrId: string;
      decisionId: string;
      request: Mes4bBoardProposalRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  recordVote(
    params: MesNcrMutationContext & {
      ncrId: string;
      proposalId: string;
      request: Mes4bBoardVoteRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  appendDispositionOperation(
    params: MesNcrMutationContext & {
      ncrId: string;
      linkId: string;
      operationInstanceId: string;
      competencyAuthorizationDecisionId: string | null;
      startCheckId: string;
      firstTransitionId: string;
      secondTransitionId: string;
      request: Mes4bDispositionOperationRequest;
    },
  ): Promise<string | null>;

  transition(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      fromState: Mes4bNcrState;
      toState: Mes4bNcrState;
      authority: string | null;
      rationale: string | null;
    },
  ): Promise<Mes4bNcrDetail | null>;

  close(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      effectivenessEventId: string;
      packageId: string;
      request: Mes4bClosureRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  reopen(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      request: Mes4bReopenVoidRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  void(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      request: Mes4bReopenVoidRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  recordEscape(
    params: MesNcrMutationContext & {
      ncrId: string;
      escapeId: string;
      request: Mes4bEscapeRequest;
    },
  ): Promise<Mes4bNcrDetail | null>;

  issuePackage(
    params: MesNcrMutationContext & {
      ncrId: string;
      packageId: string;
    },
  ): Promise<Mes4bNcrDetail | null>;
}
