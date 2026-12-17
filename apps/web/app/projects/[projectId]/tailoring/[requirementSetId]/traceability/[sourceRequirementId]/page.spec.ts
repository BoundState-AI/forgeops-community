// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequirementTrace } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchRequirementTrace: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../../../lib/forgeops-api', () => ({
  fetchRequirementTrace: mocks.fetchRequirementTrace,
}));
vi.mock('../../../../../../../lib/session', () => ({ withSession: mocks.withSession }));

import TraceabilityDetailPage from './page';

const projectId = '0190f000-0000-7000-8000-000000000101';
const requirementSetId = '0190f000-0000-7000-8000-000000000102';
const sourceRequirementId = '0190f000-0000-7000-8000-000000000103';

function makeTrace(overrides: Partial<RequirementTrace> = {}): RequirementTrace {
  return {
    requirement: {
      sourceOrdinal: 1,
      sourceRequirementId,
      sourceTag: 'REQ-TRACE-001',
      sourceLocator: '§4.2 p.17',
      verbatimText: 'The system shall retain source wording verbatim.',
      documentRevisionId: '0190f000-0000-7000-8000-000000000104',
    },
    interpretation: {
      assessmentId: '0190f000-0000-7000-8000-000000000105',
      rationale: 'Interpretation recorded by tailoring assessment.',
      tailoringCodeId: 'APPLY',
      tailoringCodeLabel: 'Applicable with tailoring',
      tailoringCodeDefinition: 'Requirement applies after documented tailoring.',
    },
    applicability: {
      value: 'APPLICABLE',
      assessmentId: '0190f000-0000-7000-8000-000000000105',
      approverPersonId: '0190f000-0000-7000-8000-000000000106',
    },
    owners: [
      {
        workItemId: '0190f000-0000-7000-8000-000000000107',
        displayId: 'WI-000007',
        accountableOwnerPersonId: '0190f000-0000-7000-8000-000000000108',
        accountableOwnerName: 'Alex Rivera',
      },
    ],
    actions: [
      {
        relationshipId: '0190f000-0000-7000-8000-000000000109',
        workItemId: '0190f000-0000-7000-8000-000000000107',
        displayId: 'WI-000007',
        pinnedVersion: 1,
        currentVersion: 1,
        title: 'Implement retention logic',
        state: 'IN_PROGRESS',
        pinCurrent: true,
      },
    ],
    methods: [
      {
        relationshipId: '0190f000-0000-7000-8000-000000000110',
        workItemId: '0190f000-0000-7000-8000-000000000111',
        displayId: 'WI-000011',
        pinnedVersion: 2,
        currentVersion: 2,
        type: 'TEST_ACTIVITY',
        description: 'Execute scripted retention test suite.',
        acceptanceCriteria: 'All cases pass with recorded artifacts.',
        pinCurrent: true,
      },
    ],
    results: [
      {
        workItemId: '0190f000-0000-7000-8000-000000000111',
        displayId: 'WI-000011',
        state: 'VERIFIED',
        verifiedAt: '2026-08-15T10:00:00.000Z',
      },
    ],
    evidence: [
      {
        relationshipId: '0190f000-0000-7000-8000-000000000112',
        evidenceObjectType: 'EvidenceRecord',
        evidenceObjectId: '0190f000-0000-7000-8000-000000000113',
        bundleRevisionId: null,
        kind: 'test-log',
        contentSha256: 'a'.repeat(64),
        latestVerificationOutcome: 'VERIFIED',
        supported: true,
      },
    ],
    decisions: [
      {
        relationshipId: '0190f000-0000-7000-8000-000000000114',
        decisionId: '0190f000-0000-7000-8000-000000000115',
        revisionId: '0190f000-0000-7000-8000-000000000116',
        displayId: 'DEC-000001',
        selectedOption: 'Retain verbatim wording',
      },
    ],
    risks: [],
    gaps: [],
    ...overrides,
  };
}

describe('traceability detail page', () => {
  beforeEach(() => {
    mocks.fetchRequirementTrace.mockReset();
    mocks.notFound.mockReset();
    mocks.notFound.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('renders the complete ordered trace chain using fetchRequirementTrace and shared contracts', async () => {
    const trace = makeTrace();
    mocks.fetchRequirementTrace.mockResolvedValue(trace);

    const page = await TraceabilityDetailPage({
      params: Promise.resolve({ projectId, requirementSetId, sourceRequirementId }),
    });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchRequirementTrace).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      requirementSetId,
      sourceRequirementId,
    });

    // Source / locator / verbatim
    expect(html).toContain('Trace · REQ-TRACE-001');
    expect(html).toContain('§4.2 p.17');
    expect(html).toContain('The system shall retain source wording verbatim.');

    // Interpretation + applicability
    expect(html).toContain('Interpretation recorded by tailoring assessment.');
    expect(html).toContain('APPLICABLE');

    // Actions + owners
    expect(html).toContain('WI-000007');
    expect(html).toContain('Implement retention logic');
    expect(html).toContain('Alex Rivera');

    // Methods + results
    expect(html).toContain('Execute scripted retention test suite.');
    expect(html).toContain('VERIFIED');

    // Supported evidence only closes gaps; we render the supported flag
    expect(html).toContain('SUPPORTED');

    // Decision context
    expect(html).toContain('DEC-000001');
    expect(html).toContain('Retain verbatim wording');

    // No gaps in this complete trace
    expect(html).not.toContain('Missing owner');
  });

  it('renders explicit derived gaps and does not treat unverified evidence as supported', async () => {
    const trace = makeTrace({
      gaps: ['MISSING_OWNER', 'MISSING_EVIDENCE'],
      evidence: [
        {
          relationshipId: '0190f000-0000-7000-8000-000000000120',
          evidenceObjectType: 'EvidenceRecord',
          evidenceObjectId: '0190f000-0000-7000-8000-000000000121',
          bundleRevisionId: null,
          kind: null,
          contentSha256: 'b'.repeat(64),
          latestVerificationOutcome: 'FAILED',
          supported: false,
        },
      ],
    });
    mocks.fetchRequirementTrace.mockResolvedValue(trace);

    const page = await TraceabilityDetailPage({
      params: Promise.resolve({ projectId, requirementSetId, sourceRequirementId }),
    });
    const html = renderToStaticMarkup(page);

    expect(html).toContain('Missing owner');
    expect(html).toContain('Missing evidence');
    // The failed evidence must not render as SUPPORTED
    expect(html).not.toContain('>SUPPORTED</span>');
    expect(html).toContain('NOT SUPPORTED');
  });

  it('calls notFound for invalid route ids without invoking the API', async () => {
    await expect(
      TraceabilityDetailPage({
        params: Promise.resolve({
          projectId: 'not-a-uuid',
          requirementSetId,
          sourceRequirementId,
        }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    expect(mocks.notFound).toHaveBeenCalled();
    expect(mocks.fetchRequirementTrace).not.toHaveBeenCalled();
  });

  it('calls notFound when the API returns 404 or 403 for the trace', async () => {
    const apiError404 = Object.assign(new Error('not found'), { status: 404 });
    mocks.fetchRequirementTrace.mockRejectedValue(apiError404);

    await expect(
      TraceabilityDetailPage({
        params: Promise.resolve({ projectId, requirementSetId, sourceRequirementId }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    expect(mocks.notFound).toHaveBeenCalled();

    mocks.notFound.mockClear();
    const apiError403 = Object.assign(new Error('forbidden'), { status: 403 });
    mocks.fetchRequirementTrace.mockRejectedValue(apiError403);

    await expect(
      TraceabilityDetailPage({
        params: Promise.resolve({ projectId, requirementSetId, sourceRequirementId }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    expect(mocks.notFound).toHaveBeenCalled();
  });
});
