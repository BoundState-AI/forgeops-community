// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Risk, RiskRevision } from '@forgeops/shared';

export const RISKS_STORE = Symbol('RISKS_STORE');

export interface RisksStore {
  createRootAndFirstRevision(params: {
    organizationId: string;
    projectId: string;
    createdByPersonId: string;
    actorSessionId: string | null;
    title: string;
    description: string;
    cause: string;
    event: string;
    consequence: string;
    likelihood: number;
    severity: number;
    detectability: number | null;
    mitigationOwnerPersonId: string;
    mitigationPlan: string;
    residualLikelihood: number | null;
    residualSeverity: number | null;
    reviewDate: Date;
    state: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED';
    rationale: string;
    recordedByPersonId: string;
  }): Promise<{
    risk: Risk;
    revision: RiskRevision;
  }>;

  appendRevision(params: {
    organizationId: string;
    riskId: string;
    expectedRevisionNumber: number;
    predecessorRevisionId: string;
    recordedByPersonId: string;
    actorSessionId: string | null;
    title: string;
    description: string;
    cause: string;
    event: string;
    consequence: string;
    likelihood: number;
    severity: number;
    detectability: number | null;
    mitigationOwnerPersonId: string;
    mitigationPlan: string;
    residualLikelihood: number | null;
    residualSeverity: number | null;
    reviewDate: Date;
    state: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED';
    rationale: string;
  }): Promise<RiskRevision>;

  listByProject(
    organizationId: string,
    projectId: string,
    state?: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED',
  ): Promise<Risk[]>;

  load(
    organizationId: string,
    riskId: string,
  ): Promise<{
    risk: Risk;
    revisions: RiskRevision[];
  } | null>;
}
