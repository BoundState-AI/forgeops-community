// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROCESS_CONFIGURATION_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceEnvelope: vi.fn(),
}));

vi.mock('../../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceEnvelope: mocks.fetchProcessAssuranceEnvelope,
}));

vi.mock('../../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

vi.mock('./envelope-workbench', () => ({
  EnvelopeWorkbench: ({
    detail,
  }: {
    detail: { failedPredicates: Array<{ code: string }>; scope: string };
  }) => `${detail.failedPredicates[0]?.code ?? ''} Numeric limits remain TBD ${detail.scope}`,
}));

import ProcessEnvelopePage from './page';

describe('CS3: envelope workbench page', () => {
  it('renders OBSERVED_POINT, failed predicates, and the production-release label', async () => {
    mocks.fetchProcessAssuranceEnvelope.mockResolvedValue({
      id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
      organizationId: SYNTHETIC_PROJECT_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: 'SYN-ENV-OBS-01',
      materialIdentityId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
      materialIdentityKey: 'sae-4330-unmodified',
      equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
      runId: null,
      state: 'OBSERVED_POINT',
      couponIds: [SYNTHETIC_ENVELOPE_OBSERVED_ID],
      testResultIds: [],
      scope: 'Coupon-scale observation',
      empiricalBounds: [],
      responses: [],
      allowedUse: 'Observed point only',
      snapshotSha256: 'a'.repeat(64),
      revision: 1,
      validity: 'VALID',
      invalidationReason: null,
      invalidatedAt: null,
      gateEvaluationId: null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: '2026-08-18T00:00:00.000Z',
      updatedAt: '2026-08-18T00:00:00.000Z',
      equipment: {
        id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
        organizationId: SYNTHETIC_PROJECT_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: 'SYN-CELL-01',
        cellId: 'SYN-CELL-01',
        machineId: 'SYN-CS-01',
        gunId: 'SYN-GUN-01',
        nozzleId: 'SYN-NZL-01',
        nozzleRevision: 'N1',
        feederId: 'SYN-FDR-01',
        contentSha256: 'a'.repeat(64),
        revision: 1,
        validity: 'VALID',
        productionReleaseState: 'NOT_AUTHORIZED',
        createdAt: '2026-08-18T00:00:00.000Z',
        updatedAt: '2026-08-18T00:00:00.000Z',
      },
      processConfiguration: {
        id: SYNTHETIC_PROCESS_CONFIGURATION_ID,
        organizationId: SYNTHETIC_PROJECT_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
        materialIdentityId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        materialIdentityKey: 'sae-4330-unmodified',
        displayKey: 'SYN-PROC-4330-DEV',
        parameters: [
          { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
        ],
        authority: 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL',
        contentSha256: 'a'.repeat(64),
        revision: 1,
        validity: 'VALID',
        productionReleaseState: 'NOT_AUTHORIZED',
        createdAt: '2026-08-18T00:00:00.000Z',
        updatedAt: '2026-08-18T00:00:00.000Z',
      },
      run: null,
      coupons: [],
      testResults: [],
      evaluation: null,
      evaluationId: null,
      evaluationValidity: null,
      evaluationClaimedEnvelopeState: null,
      evaluationSnapshotSha256: null,
      gaps: [],
      gapWorkItems: [],
      artifact: null,
      failedPredicates: [
        {
          code: 'G2_G1_MISSING',
          message: 'G2 requires current G1 PASS or PASS_WITH_CONSTRAINT for the bound container.',
          ownerSeat: 'MATERIALS',
          ownerPersonId: null,
          workItemDisplayId: null,
        },
      ],
      authorityStrip: {
        gate: 'G2',
        gateStatus: 'FAIL',
        snapshotHash: 'a'.repeat(64),
        validity: 'VALID',
        aiRole: 'NONE',
        namedApproverPersonId: null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
      },
    });
    const html = renderToStaticMarkup(
      await ProcessEnvelopePage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        }),
      }),
    );
    expect(html).toContain('OBSERVED_POINT');
    expect(html).toContain('G2_G1_MISSING');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
    expect(html).toContain('Numeric limits remain TBD');
  });
});
