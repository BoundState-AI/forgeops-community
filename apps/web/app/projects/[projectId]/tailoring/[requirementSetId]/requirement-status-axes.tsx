// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { RequirementStatusProjection } from '@forgeops/shared';

interface RequirementStatusAxesProps {
  status: RequirementStatusProjection;
  inheritedFromLabel?: string | null;
}

export function RequirementStatusAxes({ status, inheritedFromLabel }: RequirementStatusAxesProps) {
  const applicability = status.applicability;
  const implementation = status.implementation;
  const verification = status.verification;
  const evidence = status.evidence;
  const inheritedFrom = inheritedFromLabel ?? applicability.inheritedFromRequirementId;

  return (
    <dl
      aria-label="Requirement status axes"
      className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4"
    >
      <div>
        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Applicability
        </dt>
        <dd className="m-0 mt-0.5 text-foreground">
          {applicability.value} <span className="text-muted">({applicability.source})</span>
          {applicability.source === 'INHERITED' && inheritedFrom ? (
            <span className="text-muted"> from {inheritedFrom}</span>
          ) : null}
          {applicability.approverPersonId ? (
            <span className="text-muted"> · Approved by {applicability.approverPersonId}</span>
          ) : null}
        </dd>
      </div>
      <div>
        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Implementation
        </dt>
        <dd className="m-0 mt-0.5 text-foreground">
          {implementation.status} <span className="text-muted">({implementation.source})</span>
        </dd>
      </div>
      <div>
        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Verification
        </dt>
        <dd className="m-0 mt-0.5 text-foreground">
          {verification.status} <span className="text-muted">({verification.source})</span>
        </dd>
      </div>
      <div>
        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">Evidence</dt>
        <dd className="m-0 mt-0.5 text-foreground">
          {evidence.status} <span className="text-muted">({evidence.source})</span>
        </dd>
      </div>
    </dl>
  );
}

interface RequirementLineageProps {
  parentId: string | null;
  parentTag?: string | null;
}

export function RequirementLineage({ parentId, parentTag }: RequirementLineageProps) {
  if (parentId === null) {
    return null;
  }

  return <p className="m-0 mt-1 text-[11px] text-muted">Child of {parentTag ?? parentId}</p>;
}
