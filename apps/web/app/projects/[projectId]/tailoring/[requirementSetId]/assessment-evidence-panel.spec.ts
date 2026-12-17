// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TailoringEvidenceArtifact, TailoringEvidenceSummary } from '@forgeops/shared';

vi.mock('./actions', () => ({ recordTailoringEvidenceAction: vi.fn() }));

import { FrozenArtifactIdentity } from './assessment-evidence-panel';

const artifactId = '0190f000-0000-7000-8000-0000000000a0';
const artifact: TailoringEvidenceArtifact = {
  id: artifactId,
  documentNumber: 'DOC-42',
  documentTitle: 'Released configuration baseline',
  revisionLabel: 'Rev C',
  contentHashAlgorithm: 'SHA-256',
  contentHashDigest: 'a'.repeat(64),
};

const evidence: TailoringEvidenceSummary = {
  id: '0190f000-0000-7000-8000-0000000000a1',
  projectId: '0190f000-0000-7000-8000-0000000000a2',
  sourceRequirementId: '0190f000-0000-7000-8000-0000000000a3',
  tailoringAssessmentId: '0190f000-0000-7000-8000-0000000000a4',
  artifactDocumentRevisionId: artifactId,
  summary: 'The released artifact supports the assessment.',
  sourceLabel: 'Configuration baseline',
};

describe('assessment evidence identity presentation', () => {
  it('renders the resolved frozen document, revision, hash, and immutable revision ID', () => {
    const html = renderToStaticMarkup(
      createElement(FrozenArtifactIdentity, {
        evidence,
        artifactsById: new Map([[artifactId, artifact]]),
      }),
    );

    expect(html).toContain('DOC-42');
    expect(html).toContain('Rev C');
    expect(html).toContain('SHA-256');
    expect(html).toContain(artifact.contentHashDigest);
    expect(html).toContain(artifactId);
  });

  it('labels legacy and missing catalog records without fabricating frozen identity', () => {
    const legacyHtml = renderToStaticMarkup(
      createElement(FrozenArtifactIdentity, {
        evidence: { ...evidence, artifactDocumentRevisionId: null },
        artifactsById: new Map(),
      }),
    );
    const missingHtml = renderToStaticMarkup(
      createElement(FrozenArtifactIdentity, {
        evidence,
        artifactsById: new Map(),
      }),
    );

    expect(legacyHtml).toContain('Legacy evidence');
    expect(missingHtml).toContain('unavailable from the current catalog');
    expect(missingHtml).toContain(artifactId);
  });
});
