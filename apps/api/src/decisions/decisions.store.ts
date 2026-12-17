// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Decision,
  DecisionAlternative,
  DecisionConsultedParticipant,
  DecisionRevision,
} from '@forgeops/shared';

export const DECISIONS_STORE = Symbol('DECISIONS_STORE');

export interface DecisionSuggestionAnchor {
  id: string;
  displayId: string;
  projectId: string;
  revisionId: string;
  revisionNumber: number;
  question: string;
}

export interface DecisionsStore {
  createRootAndFirstRevision(params: {
    organizationId: string;
    projectId: string;
    createdByPersonId: string;
    actorSessionId: string | null;
    question: string;
    context: string | null;
    constraints: string | null;
    selectedOption: string;
    rationale: string;
    evidenceSummary: string | null;
    dissentOrUncertainty: string | null;
    decisionOwnerPersonId: string;
    decisionAuthorityPersonId: string;
    decisionDate: Date;
    reconsiderationTrigger: string | null;
    reviewDate: Date | null;
    recordedByPersonId: string;
    alternatives: Array<{ label: string; description: string | null; selected: boolean }>;
    consultedPersonIds: string[];
    originatingAiExecutionRecordId?: string | null;
    originatingAiProposalId?: string | null;
  }): Promise<{
    decision: Decision;
    revision: DecisionRevision;
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  }>;

  appendRevision(params: {
    organizationId: string;
    decisionId: string;
    expectedRevisionNumber: number;
    predecessorRevisionId: string;
    recordedByPersonId: string;
    actorSessionId: string | null;
    question: string;
    context: string | null;
    constraints: string | null;
    selectedOption: string;
    rationale: string;
    evidenceSummary: string | null;
    dissentOrUncertainty: string | null;
    decisionOwnerPersonId: string;
    decisionAuthorityPersonId: string;
    decisionDate: Date;
    reconsiderationTrigger: string | null;
    reviewDate: Date | null;
    alternatives: Array<{ label: string; description: string | null; selected: boolean }>;
    consultedPersonIds: string[];
  }): Promise<{
    revision: DecisionRevision;
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  }>;

  listByProject(organizationId: string, projectId: string): Promise<Decision[]>;

  listSuggestionAnchors(
    organizationId: string,
    projectId: string,
  ): Promise<readonly DecisionSuggestionAnchor[]>;

  load(
    organizationId: string,
    decisionId: string,
  ): Promise<{
    decision: Decision;
    revisions: DecisionRevision[];
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  } | null>;
}
