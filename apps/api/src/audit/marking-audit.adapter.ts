// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { ActivityEvent } from '@forgeops/shared';
import {
  MarkingAuditDetailsSchema,
  SYNTHETIC_MARKING_TAXONOMY_VERSION,
  type MarkingAuditDetails,
  type MarkingAuditOperation,
  type MarkingDerivativeKind,
  type SyntheticMarking,
} from '@forgeops/shared/markings';
import { joinMarkings, parseMarking, type MarkingEvaluation } from '@forgeops/policy';

import { AuditService } from './audit.service';
import type { AuditTransaction } from './audit.service';

export interface MarkingAuditRecordInput {
  organizationId: string;
  actorPersonId: string | null;
  actorSessionId: string | null;
  objectType: string;
  objectId: string;
  operation: MarkingAuditOperation;
  evaluation: Pick<MarkingEvaluation, 'outcome' | 'reason'> & {
    marking: SyntheticMarking | null;
  };
  requestedMarking?: SyntheticMarking | null;
  derivativeKind?: MarkingDerivativeKind | null;
  sourceMarkings: readonly unknown[];
}

@Injectable()
export class MarkingAuditAdapter {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  async record(
    transaction: AuditTransaction,
    input: MarkingAuditRecordInput,
  ): Promise<ActivityEvent> {
    const details = toAuditDetails(input);

    return this.audit.record(transaction, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: `marking.${input.operation}`,
      objectType: input.objectType,
      objectId: input.objectId,
      summary: summarize(details),
      details,
    });
  }
}

function toAuditDetails(input: MarkingAuditRecordInput): MarkingAuditDetails {
  const retainedMarking = mostRestrictiveAuditMarking(input);

  return MarkingAuditDetailsSchema.parse({
    taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
    operation: input.operation,
    outcome: input.evaluation.outcome,
    reason: input.evaluation.reason,
    retainedMarking,
    requestedMarking: input.requestedMarking ?? null,
    derivativeKind: input.derivativeKind ?? null,
    sourceCount: input.sourceMarkings.length,
  });
}

/**
 * Audit events are derivatives too. Include the evaluation result in the
 * source join, but never prefer it over a more restrictive source. This is
 * especially important for successful downgrades: the audit event retains
 * the pre-downgrade marking even though the resource may move to the target.
 */
function mostRestrictiveAuditMarking(input: MarkingAuditRecordInput): SyntheticMarking | null {
  const candidates = [
    ...input.sourceMarkings,
    ...(input.evaluation.marking === null ? [] : [input.evaluation.marking]),
  ];
  let retained: SyntheticMarking | null = null;

  for (const candidate of candidates) {
    const parsed = parseMarking(candidate);
    if (parsed.outcome !== 'OK') {
      return null;
    }

    if (retained === null) {
      retained = parsed.marking;
      continue;
    }

    const joined = joinMarkings(retained, parsed.marking);
    if (joined.outcome !== 'OK') {
      return null;
    }
    retained = joined.marking;
  }

  return retained;
}

function summarize(details: MarkingAuditDetails): string {
  const retained = details.retainedMarking?.level ?? 'NONE';
  return `Synthetic marking ${details.operation} ${details.outcome} (${retained}).`;
}
