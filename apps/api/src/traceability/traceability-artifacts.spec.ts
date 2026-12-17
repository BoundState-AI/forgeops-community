// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import type { TraceabilityReportSnapshotV1 } from '@forgeops/shared';
import { TraceabilityReportSnapshotV1Schema } from '@forgeops/shared';

import {
  renderTraceabilityReportCsv,
  renderTraceabilityReportXlsx,
  sha256Hex,
  TRACEABILITY_ARTIFACT_RENDERER_VERSION,
} from './traceability-artifacts';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROJECT = '0190f000-0000-7000-8000-000000000002';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000003';
const PERSON = '0190f000-0000-7000-8000-000000000004';
const REQ1 = '0190f000-0000-7000-8000-000000000010';
const DOCREV = '0190f000-0000-7000-8000-000000000011';
const WORK1 = '0190f000-0000-7000-8000-000000000020';

function minimalSnapshot(
  overrides?: Partial<TraceabilityReportSnapshotV1>,
): TraceabilityReportSnapshotV1 {
  const base: TraceabilityReportSnapshotV1 = {
    schemaVersion: '1',
    capturedAt: '2026-08-15T12:00:00.000Z',
    capturedByPersonId: PERSON,
    organizationId: ORG,
    projectId: PROJECT,
    requirementSetId: REQUIREMENT_SET,
    rows: [
      {
        requirement: {
          sourceOrdinal: 0,
          sourceRequirementId: REQ1,
          sourceTag: 'SYN-001',
          sourceLocator: '§1',
          verbatimText: 'The system shall retain evidence.',
          documentRevisionId: DOCREV,
        },
        interpretation: {
          assessmentId: null,
          rationale: null,
          tailoringCodeId: null,
          tailoringCodeLabel: null,
          tailoringCodeDefinition: null,
        },
        applicability: { value: 'APPLICABLE', assessmentId: null, approverPersonId: null },
        owners: [],
        actions: [],
        methods: [],
        results: [],
        evidence: [],
        decisions: [],
        risks: [],
        gaps: ['MISSING_OWNER', 'MISSING_METHOD'],
      },
    ],
    gapSummary: {
      totalRequirements: 1,
      byCode: {
        MISSING_OWNER: { count: 1, requirementIds: [REQ1] },
        MISSING_METHOD: { count: 1, requirementIds: [REQ1] },
        MISSING_RESULT: { count: 0, requirementIds: [] },
        MISSING_EVIDENCE: { count: 0, requirementIds: [] },
      },
    },
  };
  const candidate = { ...base, ...overrides };
  candidate.gapSummary = {
    totalRequirements: candidate.rows.length,
    byCode: {
      MISSING_OWNER: gapGroup(candidate.rows, 'MISSING_OWNER'),
      MISSING_METHOD: gapGroup(candidate.rows, 'MISSING_METHOD'),
      MISSING_RESULT: gapGroup(candidate.rows, 'MISSING_RESULT'),
      MISSING_EVIDENCE: gapGroup(candidate.rows, 'MISSING_EVIDENCE'),
    },
  };
  return TraceabilityReportSnapshotV1Schema.parse(candidate);
}

function gapGroup(
  rows: TraceabilityReportSnapshotV1['rows'],
  code: TraceabilityReportSnapshotV1['rows'][number]['gaps'][number],
) {
  const requirementIds = rows
    .filter((row) => row.gaps.includes(code))
    .map((row) => row.requirement.sourceRequirementId);
  return { count: requirementIds.length, requirementIds };
}

function archiveText(bytes: Uint8Array, path: string): string {
  const entry = unzipSync(bytes)[path];
  expect(entry).toBeDefined();
  return strFromU8(entry ?? new Uint8Array());
}

describe('M2.5 traceability artifacts', () => {
  it('renders deterministic CSV bytes and escapes formula injection', () => {
    const snap = minimalSnapshot({
      rows: [
        {
          requirement: {
            sourceOrdinal: 0,
            sourceRequirementId: REQ1,
            sourceTag: 'SYN-001',
            sourceLocator: '§1',
            verbatimText: '=1+1',
            documentRevisionId: DOCREV,
          },
          interpretation: {
            assessmentId: null,
            rationale: null,
            tailoringCodeId: null,
            tailoringCodeLabel: null,
            tailoringCodeDefinition: null,
          },
          applicability: { value: 'APPLICABLE', assessmentId: null, approverPersonId: null },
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
    });
    const csv = renderTraceabilityReportCsv(snap);
    const text = new TextDecoder().decode(csv);
    expect(text.startsWith('"Source ordinal","Source requirement ID",')).toBe(true);
    expect(text).toContain('\'=1+1"');
    expect(renderTraceabilityReportCsv(snap)).toEqual(csv);
  });

  it('produces XLSX with frozen header on Trace sheet and plain string cells', () => {
    const snap = minimalSnapshot();
    const xlsx = renderTraceabilityReportXlsx(snap);
    const wb = archiveText(xlsx, 'xl/workbook.xml');
    expect(wb).toContain('name="Summary"');
    expect(wb).toContain('name="Trace"');
    const ws2 = archiveText(xlsx, 'xl/worksheets/sheet2.xml');
    expect(ws2).toContain('<pane ySplit="1"');
    expect(ws2).toContain('t="inlineStr"');
    expect(ws2).not.toContain('<f>');
  });

  it('records four gap flags and counts in summary sheet', () => {
    const snap = minimalSnapshot({
      gapSummary: {
        totalRequirements: 1,
        byCode: {
          MISSING_OWNER: { count: 1, requirementIds: [REQ1] },
          MISSING_METHOD: { count: 0, requirementIds: [] },
          MISSING_RESULT: { count: 1, requirementIds: [REQ1] },
          MISSING_EVIDENCE: { count: 1, requirementIds: [REQ1] },
        },
      },
    });
    const xlsx = renderTraceabilityReportXlsx(snap);
    const summary = archiveText(xlsx, 'xl/worksheets/sheet1.xml');
    expect(summary).toContain('MISSING_OWNER count');
    expect(summary).toContain('MISSING_METHOD count');
    expect(summary).toContain('MISSING_RESULT count');
    expect(summary).toContain('MISSING_EVIDENCE count');
  });

  it('computes stable SHA-256 for exact bytes', () => {
    const snap = minimalSnapshot();
    const csv = renderTraceabilityReportCsv(snap);
    const x = renderTraceabilityReportXlsx(snap);
    const h1 = sha256Hex(csv);
    const h2 = sha256Hex(csv);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(x)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses deterministic sheet/column order and renderer version constant', () => {
    expect(TRACEABILITY_ARTIFACT_RENDERER_VERSION).toBe('forgeops.traceability-report/v1');
    const snap = minimalSnapshot();
    const xlsx = renderTraceabilityReportXlsx(snap);
    const wb = archiveText(xlsx, 'xl/workbook.xml');
    const s1 = wb.indexOf('name="Summary"');
    const s2 = wb.indexOf('name="Trace"');
    expect(s1).toBeGreaterThan(-1);
    expect(s2).toBeGreaterThan(s1);
  });

  it('renders the full source→interpretation→applicability→owner→action→method→result→evidence→decision/risk→gap chain in deterministic order', () => {
    const snap = minimalSnapshot({
      rows: [
        {
          requirement: {
            sourceOrdinal: 0,
            sourceRequirementId: REQ1,
            sourceTag: 'SYN-001',
            sourceLocator: '§1.2',
            verbatimText: 'Requirement text here.',
            documentRevisionId: DOCREV,
          },
          interpretation: {
            assessmentId: '0190f000-0000-7000-8000-0000000000aa',
            rationale: 'Tailored because...',
            tailoringCodeId: 'GAP',
            tailoringCodeLabel: 'Gap',
            tailoringCodeDefinition: 'Has deficiency.',
          },
          applicability: {
            value: 'APPLICABLE',
            assessmentId: '0190f000-0000-7000-8000-0000000000aa',
            approverPersonId: null,
          },
          owners: [
            {
              workItemId: WORK1,
              displayId: 'WORK-000001',
              accountableOwnerPersonId: PERSON,
              accountableOwnerName: 'Alex Owner',
            },
          ],
          actions: [
            {
              relationshipId: '0190f000-0000-7000-8000-0000000000b1',
              workItemId: WORK1,
              displayId: 'WORK-000001',
              pinnedVersion: 3,
              currentVersion: 3,
              title: 'Implement',
              state: 'IN_PROGRESS',
              pinCurrent: true,
            },
          ],
          methods: [
            {
              relationshipId: '0190f000-0000-7000-8000-0000000000b2',
              workItemId: '0190f000-0000-7000-8000-000000000022',
              displayId: 'WORK-000002',
              pinnedVersion: 1,
              currentVersion: 1,
              type: 'TEST_ACTIVITY',
              description: 'Verify by test.',
              acceptanceCriteria: 'Passes suite.',
              pinCurrent: true,
            },
          ],
          results: [
            {
              workItemId: '0190f000-0000-7000-8000-000000000022',
              displayId: 'WORK-000002',
              state: 'VERIFIED',
              verifiedAt: '2026-08-15T11:00:00.000Z',
            },
          ],
          evidence: [
            {
              relationshipId: '0190f000-0000-7000-8000-0000000000b3',
              evidenceObjectType: 'EvidenceRecord',
              evidenceObjectId: '0190f000-0000-7000-8000-000000000030',
              bundleRevisionId: null,
              kind: 'test-log',
              contentSha256: 'e'.repeat(64),
              latestVerificationOutcome: 'VERIFIED',
              supported: true,
            },
          ],
          decisions: [
            {
              relationshipId: '0190f000-0000-7000-8000-0000000000b4',
              decisionId: '0190f000-0000-7000-8000-000000000040',
              revisionId: '0190f000-0000-7000-8000-000000000041',
              displayId: 'DEC-000001',
              selectedOption: 'Route A',
            },
          ],
          risks: [
            {
              relationshipId: '0190f000-0000-7000-8000-0000000000b5',
              riskId: '0190f000-0000-7000-8000-000000000050',
              revisionId: '0190f000-0000-7000-8000-000000000051',
              displayId: 'RISK-000001',
              state: 'OPEN',
              score: 12,
            },
          ],
          gaps: ['MISSING_EVIDENCE'],
        },
      ],
    });
    const csv = renderTraceabilityReportCsv(snap);
    const text = new TextDecoder().decode(csv);
    expect(text).toContain('Source requirement ID');
    expect(text).toContain('Interpretation rationale');
    expect(text).toContain('Applicability');
    expect(text).toContain('"Owners"');
    expect(text).toContain('"Actions"');
    expect(text).toContain('"Methods"');
    expect(text).toContain('"Results"');
    expect(text).toContain('"Evidence"');
    expect(text).toContain('"Decisions"');
    expect(text).toContain('"Risks"');
    expect(text).toContain('"Gaps"');
    expect(text).toContain('WORK-000001');
    expect(text).toContain('Route A');
    expect(text).toContain('MISSING_EVIDENCE');
  });

  it('preserves canonical row and nested ordering deterministically', () => {
    const snap1 = minimalSnapshot();
    const snap2 = JSON.parse(JSON.stringify(snap1)) as TraceabilityReportSnapshotV1;
    const c1 = renderTraceabilityReportCsv(snap1);
    const c2 = renderTraceabilityReportCsv(snap2);
    expect(c1).toEqual(c2);
    const x1 = renderTraceabilityReportXlsx(snap1);
    const x2 = renderTraceabilityReportXlsx(snap2);
    expect(x1).toEqual(x2);
  });

  it('persisted exact bytes match the renderer output bytes and hashes match', () => {
    const snap = minimalSnapshot();
    const csvBytes = renderTraceabilityReportCsv(snap);
    const xlsxBytes = renderTraceabilityReportXlsx(snap);
    const csvHash = sha256Hex(csvBytes);
    const xlsxHash = sha256Hex(xlsxBytes);

    expect(csvHash).toMatch(/^[0-9a-f]{64}$/);
    expect(xlsxHash).toMatch(/^[0-9a-f]{64}$/);

    expect(renderTraceabilityReportCsv(snap)).toEqual(csvBytes);
    expect(renderTraceabilityReportXlsx(snap)).toEqual(xlsxBytes);
    expect(sha256Hex(renderTraceabilityReportCsv(snap))).toBe(csvHash);
  });

  it('CSV and XLSX escape cells beginning with = + - @ to block formula injection', () => {
    const dangerous = ['=1+1', '+cmd', '-1', '@SUM(A1)'];
    const snap = minimalSnapshot({
      rows: dangerous.map((v, i) => ({
        requirement: {
          sourceOrdinal: i,
          sourceRequirementId: `0190f000-0000-7000-8000-0000000000${20 + i}`,
          sourceTag: `T${i}`,
          sourceLocator: 'L',
          verbatimText: v,
          documentRevisionId: DOCREV,
        },
        interpretation: {
          assessmentId: null,
          rationale: null,
          tailoringCodeId: null,
          tailoringCodeLabel: null,
          tailoringCodeDefinition: null,
        },
        applicability: { value: 'APPLICABLE', assessmentId: null, approverPersonId: null },
        owners: [],
        actions: [],
        methods: [],
        results: [],
        evidence: [],
        decisions: [],
        risks: [],
        gaps: [],
      })),
    });
    const csv = new TextDecoder().decode(renderTraceabilityReportCsv(snap));
    for (const d of dangerous) {
      expect(csv).toContain(`'${d}`);
    }
    const xlsx = archiveText(renderTraceabilityReportXlsx(snap), 'xl/worksheets/sheet2.xml');
    for (const d of dangerous) {
      expect(xlsx).toContain(`'${d}`);
    }
  });

  it('keeps CSV complete and makes oversized invalid XML text explicit in XLSX', () => {
    const endMarker = 'END-OF-TRACE-TEXT';
    const base = minimalSnapshot();
    const baseRow = base.rows[0];
    if (!baseRow) throw new Error('The traceability fixture must contain one row.');
    const snap = minimalSnapshot({
      rows: [
        {
          ...baseRow,
          requirement: {
            ...baseRow.requirement,
            sourceTag: 'source\u0000 & < > "',
            verbatimText: `+${'x'.repeat(32_767)} ${endMarker}`,
          },
        },
      ],
    });

    const csv = new TextDecoder().decode(renderTraceabilityReportCsv(snap));
    const traceSheet = archiveText(renderTraceabilityReportXlsx(snap), 'xl/worksheets/sheet2.xml');

    expect(csv).toContain(endMarker);
    expect(traceSheet).toContain('[truncated for Excel cell limit]');
    expect(traceSheet).not.toContain(endMarker);
    expect(traceSheet).toContain('source� &amp; &lt; &gt; &quot;');
    expect(traceSheet).not.toContain('\u0000');
  });
});
