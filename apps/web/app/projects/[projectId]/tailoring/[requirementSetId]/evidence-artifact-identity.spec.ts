// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { TailoringEvidenceArtifact, TailoringEvidenceSummary } from '@forgeops/shared';

import { resolveEvidenceArtifactIdentity } from './evidence-artifact-identity';

const artifactId = '0190f000-0000-7000-8000-0000000000a0';
const evidenceId = '0190f000-0000-7000-8000-0000000000a1';
const projectId = '0190f000-0000-7000-8000-0000000000a2';
const requirementId = '0190f000-0000-7000-8000-0000000000a3';

const artifact: TailoringEvidenceArtifact = {
  id: artifactId,
  documentNumber: 'DOC-42',
  documentTitle: 'Released configuration baseline',
  revisionLabel: 'Rev C',
  contentHashAlgorithm: 'SHA-256',
  contentHashDigest: 'a'.repeat(64),
};

function evidence(artifactDocumentRevisionId: string | null): TailoringEvidenceSummary {
  return {
    id: evidenceId,
    projectId,
    sourceRequirementId: requirementId,
    tailoringAssessmentId: '0190f000-0000-7000-8000-0000000000a4',
    artifactDocumentRevisionId,
    summary: 'The released artifact supports the assessment.',
    sourceLabel: 'Configuration baseline',
  };
}

describe('assessment evidence artifact identity', () => {
  it('resolves document, revision, hash, and immutable revision ID from the supplied catalog', () => {
    expect(
      resolveEvidenceArtifactIdentity(evidence(artifactId), new Map([[artifactId, artifact]])),
    ).toEqual({
      kind: 'resolved',
      artifact,
    });
  });

  it('keeps legacy and missing catalog identity distinct instead of inventing a label', () => {
    expect(resolveEvidenceArtifactIdentity(evidence(null), new Map())).toEqual({ kind: 'legacy' });
    expect(resolveEvidenceArtifactIdentity(evidence(artifactId), new Map())).toEqual({
      kind: 'missing',
      artifactDocumentRevisionId: artifactId,
    });
  });
});
