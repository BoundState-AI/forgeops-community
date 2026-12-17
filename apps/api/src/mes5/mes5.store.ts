// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES5 store contract
 * Purpose: Defines the atomic persistence boundary for MEX-12..16 and
 * MEX-12A. Implementations must commit the governed row and ActivityEvent in
 * one transaction.
 */

import type {
  Mes5AcceptanceRequest,
  Mes5AcceptanceResult,
  Mes5AsBuiltExportRequest,
  Mes5AsBuiltManifest,
  Mes5GenealogyCommand,
  Mes5GenealogyEvent,
  Mes5Identity,
  Mes5IdentityCreateRequest,
} from '@forgeops/shared';

export const MES5_STORE = Symbol('MES5_STORE');

export type Mes5MutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export type Mes5Artifact = {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  cutoff: string;
  manifest: Mes5AsBuiltManifest;
  content: Uint8Array;
  contentSha256: string;
  inputSnapshot: Record<string, unknown>;
  inputSnapshotSha256: string;
  marking: unknown;
  generatorVersion: string;
  issuedByPersonId: string;
  issuedBySessionId: string;
  createdAt: string;
};

export type Mes5GenealogyDetail = {
  identities: Mes5Identity[];
  edges: Mes5GenealogyEvent[];
};

export type Mes5GenealogyWriteResult = {
  operationId: string;
  edge: Mes5GenealogyEvent;
  edges: Mes5GenealogyEvent[];
  identities: Mes5Identity[];
};

export interface Mes5Store {
  listInstanceGenealogy(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<Mes5GenealogyDetail | null>;

  registerIdentity(
    params: Mes5MutationContext & {
      projectId: string;
      identityId: string;
      request: Mes5IdentityCreateRequest;
    },
  ): Promise<Mes5Identity | null>;

  appendGenealogy(
    params: Mes5MutationContext & {
      projectId: string;
      operationId: string;
      edgeId: string;
      request: Mes5GenealogyCommand;
    },
  ): Promise<Mes5GenealogyWriteResult | null>;

  evaluateAcceptance(
    params: Mes5MutationContext & {
      travelerInstanceId: string;
      request: Mes5AcceptanceRequest;
      evaluationId: string;
    },
  ): Promise<Mes5AcceptanceResult | null>;

  issueAsBuilt(
    params: Mes5MutationContext & {
      travelerInstanceId: string;
      request: Mes5AsBuiltExportRequest;
      artifactId: string;
    },
  ): Promise<Mes5Artifact | null>;

  loadArtifact(organizationId: string, artifactId: string): Promise<Mes5Artifact | null>;

  loadLatestArtifact(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<Mes5Artifact | null>;
}
