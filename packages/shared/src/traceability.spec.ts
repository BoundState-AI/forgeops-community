// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  TRACE_LIMITS,
  TraceabilityGapSummarySchema,
  TraceabilityReportSnapshotV1Schema,
  escapeSpreadsheetFormula,
  traceabilitySnapshotCanonicalJson,
} from './traceability';

function validReportSnapshot() {
  const requirementId = '0190f000-0000-7000-8000-000000000005';
  return {
    schemaVersion: '1' as const,
    capturedAt: '2026-08-15T12:00:00.000Z',
    capturedByPersonId: '0190f000-0000-7000-8000-000000000001',
    organizationId: '0190f000-0000-7000-8000-000000000002',
    projectId: '0190f000-0000-7000-8000-000000000003',
    requirementSetId: '0190f000-0000-7000-8000-000000000004',
    rows: [
      {
        requirement: {
          sourceOrdinal: 0,
          sourceRequirementId: requirementId,
          sourceTag: 'SYN-1',
          sourceLocator: '§1',
          verbatimText: 'The synthetic system shall retain evidence.',
          documentRevisionId: '0190f000-0000-7000-8000-000000000006',
        },
        interpretation: {
          assessmentId: null,
          rationale: null,
          tailoringCodeId: null,
          tailoringCodeLabel: null,
          tailoringCodeDefinition: null,
        },
        applicability: {
          value: 'APPLICABLE' as const,
          assessmentId: null,
          approverPersonId: null,
        },
        owners: [],
        actions: [],
        methods: [],
        results: [],
        evidence: [],
        decisions: [],
        risks: [],
        gaps: ['MISSING_OWNER', 'MISSING_METHOD', 'MISSING_RESULT', 'MISSING_EVIDENCE'],
      },
    ],
    gapSummary: {
      totalRequirements: 1,
      byCode: {
        MISSING_OWNER: { count: 1, requirementIds: [requirementId] },
        MISSING_METHOD: { count: 1, requirementIds: [requirementId] },
        MISSING_RESULT: { count: 1, requirementIds: [requirementId] },
        MISSING_EVIDENCE: { count: 1, requirementIds: [requirementId] },
      },
    },
  };
}

describe('M2.5 traceability contracts', () => {
  it('keeps the documented hard caps', () => {
    expect(TRACE_LIMITS).toMatchObject({
      MAX_ROWS_PER_REPORT: 500,
      MAX_IMPL_PER_REQ: 50,
      MAX_VERIF_PER_REQ: 50,
      MAX_EVIDENCE_PER_REQ: 50,
      MAX_BULK_ENDPOINTS: 500,
    });
  });

  it('groups affected requirements by each gap code', () => {
    const requirementId = '0190f000-0000-7000-8000-000000000001';
    expect(
      TraceabilityGapSummarySchema.parse({
        totalRequirements: 1,
        byCode: {
          MISSING_OWNER: { count: 1, requirementIds: [requirementId] },
          MISSING_METHOD: { count: 0, requirementIds: [] },
          MISSING_RESULT: { count: 0, requirementIds: [] },
          MISSING_EVIDENCE: { count: 0, requirementIds: [] },
        },
      }).byCode.MISSING_OWNER.requirementIds,
    ).toEqual([requirementId]);
  });

  it('rejects a gap count that disagrees with its requirement ids', () => {
    expect(
      TraceabilityGapSummarySchema.safeParse({
        totalRequirements: 1,
        byCode: {
          MISSING_OWNER: { count: 1, requirementIds: [] },
          MISSING_METHOD: { count: 0, requirementIds: [] },
          MISSING_RESULT: { count: 0, requirementIds: [] },
          MISSING_EVIDENCE: { count: 0, requirementIds: [] },
        },
      }).success,
    ).toBe(false);
  });

  it('escapes spreadsheet formulas without changing ordinary text', () => {
    expect(escapeSpreadsheetFormula('=1+1')).toBe("'=1+1");
    expect(escapeSpreadsheetFormula('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeSpreadsheetFormula('Synthetic requirement')).toBe('Synthetic requirement');
  });

  it('canonicalizes snapshot object keys deterministically', () => {
    const emptyGap = { count: 0, requirementIds: [] };
    const snapshot = {
      schemaVersion: '1' as const,
      capturedAt: '2026-08-15T12:00:00.000Z',
      capturedByPersonId: '0190f000-0000-7000-8000-000000000001',
      organizationId: '0190f000-0000-7000-8000-000000000002',
      projectId: '0190f000-0000-7000-8000-000000000003',
      requirementSetId: '0190f000-0000-7000-8000-000000000004',
      rows: [
        {
          requirement: {
            sourceOrdinal: 0,
            sourceRequirementId: '0190f000-0000-7000-8000-000000000005',
            sourceTag: 'SYN-1',
            sourceLocator: '§1',
            verbatimText: 'The synthetic system shall retain evidence.',
            documentRevisionId: '0190f000-0000-7000-8000-000000000006',
          },
          interpretation: {
            assessmentId: null,
            rationale: null,
            tailoringCodeId: null,
            tailoringCodeLabel: null,
            tailoringCodeDefinition: null,
          },
          applicability: {
            value: 'UNDETERMINED' as const,
            assessmentId: null,
            approverPersonId: null,
          },
          owners: [],
          actions: [],
          methods: [],
          results: [],
          evidence: [],
          decisions: [],
          risks: [],
          gaps: [],
        },
      ],
      gapSummary: {
        totalRequirements: 1,
        byCode: {
          MISSING_OWNER: emptyGap,
          MISSING_METHOD: emptyGap,
          MISSING_RESULT: emptyGap,
          MISSING_EVIDENCE: emptyGap,
        },
      },
    };
    const reordered = { ...snapshot, organizationId: snapshot.organizationId };
    expect(traceabilitySnapshotCanonicalJson(snapshot)).toBe(
      traceabilitySnapshotCanonicalJson(reordered),
    );
  });

  it('rejects duplicate requirements and non-canonical row or gap ordering', () => {
    const snapshot = validReportSnapshot();
    const duplicate = structuredClone(snapshot);
    const firstRow = duplicate.rows[0];
    if (!firstRow) throw new Error('The traceability fixture must contain one row.');
    duplicate.rows.push(structuredClone(firstRow));
    duplicate.gapSummary.totalRequirements = 2;
    for (const group of Object.values(duplicate.gapSummary.byCode)) {
      group.count = 2;
      group.requirementIds.push(group.requirementIds[0] ?? '');
    }
    expect(TraceabilityReportSnapshotV1Schema.safeParse(duplicate).success).toBe(false);

    const gapsOutOfOrder = structuredClone(snapshot);
    const gapRow = gapsOutOfOrder.rows[0];
    if (!gapRow) throw new Error('The traceability fixture must contain one row.');
    gapRow.gaps = ['MISSING_EVIDENCE', 'MISSING_OWNER'];
    expect(TraceabilityReportSnapshotV1Schema.safeParse(gapsOutOfOrder).success).toBe(false);
  });

  it('rejects derived gaps for non-applicable requirements', () => {
    const valid = validReportSnapshot();
    const snapshot = {
      ...valid,
      rows: valid.rows.map((row) => ({
        ...row,
        applicability: { ...row.applicability, value: 'NOT_APPLICABLE' as const },
      })),
    };

    expect(TraceabilityReportSnapshotV1Schema.safeParse(snapshot).success).toBe(false);
  });

  it('requires the gap summary to exactly match report rows', () => {
    const snapshot = validReportSnapshot();
    snapshot.gapSummary.byCode.MISSING_EVIDENCE = { count: 0, requirementIds: [] };

    expect(TraceabilityReportSnapshotV1Schema.safeParse(snapshot).success).toBe(false);
  });
});
