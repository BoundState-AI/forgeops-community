// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { EndpointRevisionRef, RelationshipListItem } from '@forgeops/shared';

function revisionLabel(revision: EndpointRevisionRef | null): string {
  if (revision === null) return 'unavailable';
  switch (revision.kind) {
    case 'DOCUMENT_REVISION':
    case 'DECISION_REVISION':
    case 'RISK_REVISION':
      return `${revision.kind}:${revision.revisionId}`;
    case 'WORK_ITEM_VERSION':
      return `${revision.kind}:${revision.version}`;
    case 'EVIDENCE_BUNDLE_REV':
      return `${revision.kind}:${revision.bundleRevisionId}`;
    case 'CONFIGURATION_BASELINE':
      return `${revision.kind}:${revision.baselineId}`;
  }
}

export function RelationshipPinWarning({ relationship }: { relationship: RelationshipListItem }) {
  const deltas = (['source', 'target'] as const).flatMap((side) => {
    const delta = relationship.pinDelta?.[side];
    return delta ? [{ side, ...delta }] : [];
  });

  if (deltas.length === 0) return null;

  return (
    <div className="mt-2 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
      <p className="font-semibold">Stale pin warning</p>
      <ul className="mt-1 space-y-1">
        {deltas.map(({ side, expected, current }) => (
          <li key={side}>
            {side}: pinned {revisionLabel(expected)}; current {revisionLabel(current)}
          </li>
        ))}
      </ul>
    </div>
  );
}
