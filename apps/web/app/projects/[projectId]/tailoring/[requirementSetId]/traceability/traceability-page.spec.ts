// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatrixRowSchema } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchTailoringMatrix: vi.fn(),
  fetchTraceabilityGaps: vi.fn(),
  fetchTraceabilityReports: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../../lib/forgeops-api', () => ({
  fetchTailoringMatrix: mocks.fetchTailoringMatrix,
  fetchTraceabilityGaps: mocks.fetchTraceabilityGaps,
  fetchTraceabilityReports: mocks.fetchTraceabilityReports,
}));
vi.mock('../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('./capture-trace-report-form', () => ({ CaptureTraceReportForm: () => null }));

import TraceabilityListPage from './page';

const organizationId = '0190f000-0000-7000-8000-000000000100';
const projectId = '0190f000-0000-7000-8000-000000000101';
const requirementSetId = '0190f000-0000-7000-8000-000000000102';
const firstRequirementId = '0190f000-0000-7000-8000-000000000103';
const secondRequirementId = '0190f000-0000-7000-8000-000000000104';
const documentRevisionId = '0190f000-0000-7000-8000-000000000105';
const reportId = '0190f000-0000-7000-8000-000000000106';

function row(id: string, sourceTag: string, ordinal: number) {
  return MatrixRowSchema.parse({
    requirement: {
      id,
      organizationId,
      documentRevisionId,
      sourceTag,
      verbatimText: `${sourceTag} exact source wording.`,
      sourceModality: 'shall',
      locator: { page: ordinal, section: String(ordinal), additional: {} },
      parentId: null,
      ordinal,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-15T10:00:00.000Z',
    },
    assessment: null,
    depth: 0,
  });
}

describe('traceability list page', () => {
  beforeEach(() => {
    mocks.fetchTailoringMatrix.mockReset();
    mocks.fetchTraceabilityGaps.mockReset();
    mocks.fetchTraceabilityReports.mockReset();
    mocks.notFound.mockReset();
    mocks.notFound.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchTailoringMatrix.mockResolvedValue([
      row(firstRequirementId, 'SYN-M25-001', 1),
      row(secondRequirementId, 'SYN-M25-002', 2),
    ]);
    mocks.fetchTraceabilityGaps.mockResolvedValue({
      totalRequirements: 2,
      byCode: {
        MISSING_OWNER: { count: 1, requirementIds: [secondRequirementId] },
        MISSING_METHOD: { count: 0, requirementIds: [] },
        MISSING_RESULT: { count: 0, requirementIds: [] },
        MISSING_EVIDENCE: { count: 0, requirementIds: [] },
      },
    });
    mocks.fetchTraceabilityReports.mockResolvedValue([
      { id: reportId, capturedAt: '2026-08-15T12:00:00.000Z', rowCount: 2 },
    ]);
  });

  it('renders gap filters, report downloads, and one trace link per visible matrix row', async () => {
    const page = await TraceabilityListPage({
      params: Promise.resolve({ projectId, requirementSetId }),
      searchParams: Promise.resolve({}),
    });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchTraceabilityGaps).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      requirementSetId,
    });
    expect(html).toContain('Missing owner (1)');
    expect(html).toContain('Missing evidence (0)');
    expect(html).toContain(`/traceability/${firstRequirementId}`);
    expect(html).toContain(`/traceability/${secondRequirementId}`);
    expect(html).toContain(`/api/traceability/reports/${reportId}/artifacts/CSV`);
    expect(html).toContain(`/api/traceability/reports/${reportId}/artifacts/XLSX`);
  });

  it('applies one deterministic gap filter without hiding its count controls', async () => {
    const page = await TraceabilityListPage({
      params: Promise.resolve({ projectId, requirementSetId }),
      searchParams: Promise.resolve({ filter: 'MISSING_OWNER' }),
    });
    const html = renderToStaticMarkup(page);

    expect(html).not.toContain('SYN-M25-001 exact source wording.');
    expect(html).toContain('SYN-M25-002 exact source wording.');
    expect(html).toContain('Missing owner (1)');
  });
});
