// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_TRANSFER_ASSESSMENT_ID,
} from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceTransfer: vi.fn(),
}));

vi.mock('../../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceTransfer: mocks.fetchProcessAssuranceTransfer,
}));

vi.mock('../../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

vi.mock('./transfer-workbench', () => ({
  TransferWorkbench: ({ detail }: { detail: { generatedNarrative: string } }) =>
    detail.generatedNarrative,
}));

import TransferAssessmentPage from './page';

describe('CS3: transfer workbench page', () => {
  it('renders the transfer conclusion and production-release label', async () => {
    mocks.fetchProcessAssuranceTransfer.mockResolvedValue({
      id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      organizationId: SYNTHETIC_PROJECT_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: 'SYN-XFR-4340-4330-01',
      referenceMaterialIdentityId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      referenceMaterialIdentityKey: 'sae-4340-uns-g43400',
      referenceIdentityRevision: 1,
      candidateMaterialIdentityId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      candidateMaterialIdentityKey: 'sae-4330-unmodified',
      candidateIdentityRevision: 1,
      domainComparisons: [
        {
          domain: 'CHEMISTRY',
          comparability: 'GAP',
          referenceEvidenceType: null,
          candidateEvidenceType: null,
          methodFamily: null,
          reasonCode: 'TRANSFER_DOMAIN_GAP',
          message: 'Required CHEMISTRY evidence is missing on one or both identities.',
        },
      ],
      assumptions: [],
      evidence: [],
      conclusion: 'DEVELOPMENT_REQUIRED',
      generatedNarrative:
        'Transfer assessment from 4340 to 4330 concludes DEVELOPMENT_REQUIRED. Analogue evidence does not authorize candidate process settings.',
      quotedEvidenceTitles: [],
      snapshotSha256: 'a'.repeat(64),
      revision: 1,
      validity: 'VALID',
      invalidationReason: null,
      invalidatedAt: null,
      approvalEventId: null,
      evaluationResult: null,
      evaluatedByPersonId: null,
      evaluatedAt: null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdByPersonId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
      evaluation: null,
      gaps: [],
      gapWorkItems: [],
      artifact: null,
      authorityStrip: {
        authority: 'TRANSFER_SCREENING',
        gateStatus: null,
        snapshotHash: 'a'.repeat(64),
        validity: 'VALID',
        aiRole: 'NONE',
        namedApproverPersonId: null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
      },
    });
    const html = renderToStaticMarkup(
      await TransferAssessmentPage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          assessmentId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        }),
      }),
    );
    expect(html).toContain('DEVELOPMENT_REQUIRED');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
    expect(html).toContain('does not authorize candidate process settings');
  });
});
