// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * M2.4 EvidenceGatePort — narrow read-only projection for work transition guards.
 * Implemented by the evidence module; consumed inside the work transition transaction.
 * The DB trigger on WorkItemTransition is the final same-transaction authority.
 */
export interface EvidenceGateSnapshot {
  requiredEvidenceAndPassingVerification: boolean;
  verificationRetractable: boolean;
}

export interface EvidenceGatePort {
  snapshot(
    organizationId: string,
    workItemId: string,
    referenceWorkItemVersion?: number,
  ): Promise<EvidenceGateSnapshot>;
}

export const EVIDENCE_GATE = Symbol('EVIDENCE_GATE');
