// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  type ApplicationCaseDetail,
} from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceCase: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceCase: mocks.fetchProcessAssuranceCase,
}));
vi.mock('../../../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('./case-workbench', () => ({ CaseWorkbench: () => null }));

import ApplicationCasePage from './page';

const caseId = '0190f000-0000-7000-8000-0000000000d0';

function detail(overrides: Partial<ApplicationCaseDetail> = {}): ApplicationCaseDetail {
  return {
    id: caseId,
    organizationId: '0190f000-0000-7000-8000-000000000001',
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: 'SYN-APP-STEEL-REPAIR-DEV-01',
    function: 'coupon-scale steel repair development',
    criticality: 'DEVELOPMENT',
    substrate: 'synthetic coupon',
    substrateCondition: '4340 Q&T named as context',
    geometryAccess: 'open coupon face',
    environment: 'development cell',
    requiredProperties: 'no performance commitment',
    finishingInspection: 'visual only',
    assumptions: [],
    analogues: [],
    requirementsBaselineRevisionId: '0190f000-0000-7000-8000-0000000000aa',
    state: 'FROZEN',
    revision: 2,
    frozenSnapshot: null,
    frozenSnapshotSha256: 'a'.repeat(64),
    frozenAt: '2026-08-18T00:00:00.000Z',
    frozenByPersonId: '0190f000-0000-7000-8000-000000000021',
    productionReleaseState: 'NOT_AUTHORIZED',
    createdAt: '2026-08-18T00:00:00.000Z',
    updatedAt: '2026-08-18T00:00:00.000Z',
    latestEvaluation: null,
    latestEvaluationId: null,
    latestEvaluationSnapshotSha256: null,
    dispositions: [],
    gaps: [],
    gapWorkItems: [],
    artifacts: [],
    failedPredicates: [],
    authorityStrip: {
      gate: 'G0',
      gateStatus: null,
      snapshotHash: 'a'.repeat(64),
      validity: 'VALID',
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      namedApproverPersonId: null,
      technicalSeatOccupied: true,
      productionReleaseState: 'NOT_AUTHORIZED',
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
    },
    ...overrides,
  };
}

describe('CS1: application case page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('renders empty predicates, AI role NONE, and the pilot label', async () => {
    mocks.fetchProcessAssuranceCase.mockResolvedValue(detail());
    const html = renderToStaticMarkup(
      await ApplicationCasePage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          caseId,
        }),
      }),
    );

    expect(html).toContain('No failed G0 predicates');
    expect(html).toContain(`AI role ${PROCESS_ASSURANCE_AI_ROLE}`);
    expect(html).toContain(PILOT_NOT_PRODUCTION_RELEASE_LABEL);
    expect(html).toContain('NOT_AUTHORIZED');
    expect(html).not.toContain('score');
  });

  it('lists failed predicates with owner seats and invalidated copy', async () => {
    mocks.fetchProcessAssuranceCase.mockResolvedValue(
      detail({
        state: 'INVALIDATED',
        failedPredicates: [
          {
            code: 'INTAKE_INCOMPLETE',
            message: 'Application intake is incomplete.',
            ownerSeat: 'APPLICATION',
            ownerPersonId: null,
            workItemDisplayId: 'WORK-000321',
          },
        ],
        authorityStrip: {
          gate: 'G0',
          gateStatus: 'FAIL',
          snapshotHash: 'a'.repeat(64),
          validity: 'INVALIDATED',
          aiRole: PROCESS_ASSURANCE_AI_ROLE,
          namedApproverPersonId: null,
          technicalSeatOccupied: false,
          productionReleaseState: 'NOT_AUTHORIZED',
          productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
        },
      }),
    );
    const html = renderToStaticMarkup(
      await ApplicationCasePage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          caseId,
        }),
      }),
    );

    expect(html).toContain('INTAKE_INCOMPLETE');
    expect(html).toContain('Owner seat APPLICATION');
    expect(html).toContain('WORK-000321');
    expect(html).toContain('This frozen case has been invalidated');
    expect(html).toContain('TECHNICAL seat VACANT');
  });
});
