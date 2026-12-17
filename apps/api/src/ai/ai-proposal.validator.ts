// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, ValidatedDecisionDraftProposal } from '@forgeops/shared';

export const AI_PROPOSAL_VALIDATOR = Symbol('AI_PROPOSAL_VALIDATOR');

export interface AiProposalValidator {
  validateDecisionProposalForAcceptance(
    principal: AuthenticatedPrincipal,
    proposalId: string,
  ): Promise<ValidatedDecisionDraftProposal | null>;
}
