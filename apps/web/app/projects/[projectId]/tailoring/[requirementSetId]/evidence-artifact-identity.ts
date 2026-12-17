// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TailoringEvidenceArtifact, TailoringEvidenceSummary } from '@forgeops/shared';

export type ResolvedEvidenceArtifactIdentity =
  | { kind: 'legacy' }
  | { kind: 'missing'; artifactDocumentRevisionId: string }
  | { kind: 'resolved'; artifact: TailoringEvidenceArtifact };

/**
 * Evidence remains readable even where a pre-T3 link lacks an artifact anchor
 * or an artifact has aged out of the selectable catalog. A current artifact is
 * resolved by its immutable revision ID, never by a mutable label.
 */
export function resolveEvidenceArtifactIdentity(
  evidence: TailoringEvidenceSummary,
  artifactsById: ReadonlyMap<string, TailoringEvidenceArtifact>,
): ResolvedEvidenceArtifactIdentity {
  if (evidence.artifactDocumentRevisionId === null) {
    return { kind: 'legacy' };
  }

  const artifact = artifactsById.get(evidence.artifactDocumentRevisionId);

  return artifact
    ? { kind: 'resolved', artifact }
    : { kind: 'missing', artifactDocumentRevisionId: evidence.artifactDocumentRevisionId };
}
