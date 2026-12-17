// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';
import {
  TRACE_GAP_CODES,
  TRACE_LIMITS,
  TraceabilityReportSnapshotV1Schema,
  type AuthenticatedPrincipal,
  type RequirementTrace,
  type TraceGapCode,
  type TraceabilityReportSnapshotV1,
} from '../../packages/shared/src';
import { planRequirementImport } from '../../apps/api/src/tailoring/requirement-import';
import {
  renderTraceabilityReportCsv,
  renderTraceabilityReportXlsx,
  sha256Hex,
} from '../../apps/api/src/traceability/traceability-artifacts';
import type { PolicyService } from '../../apps/api/src/policy/policy.service';
import { RelationshipsService } from '../../apps/api/src/relationships/relationships.service';
import type { RelationshipsStore } from '../../apps/api/src/relationships/relationships.store';

function uuid(value: number): string {
  return `0190f000-0000-7000-8000-${value.toString(16).padStart(12, '0')}`;
}

const organizationId = uuid(1);
const projectId = uuid(2);
const requirementSetId = uuid(3);
const personId = uuid(4);
const timestamp = '2026-08-15T12:00:00.000Z';

function emptyTrace(ordinal: number, gap: TraceGapCode): RequirementTrace {
  return {
    requirement: {
      sourceOrdinal: ordinal,
      sourceRequirementId: uuid(100 + ordinal),
      sourceTag: `SYN-M25-00${ordinal + 1}`,
      sourceLocator: `section 1.${ordinal + 1}`,
      verbatimText: `Synthetic gap requirement ${ordinal + 1}.`,
      documentRevisionId: uuid(20),
    },
    interpretation: {
      assessmentId: uuid(200 + ordinal),
      rationale: 'Synthetic human interpretation.',
      tailoringCodeId: null,
      tailoringCodeLabel: null,
      tailoringCodeDefinition: null,
    },
    applicability: {
      value: 'APPLICABLE',
      assessmentId: uuid(200 + ordinal),
      approverPersonId: null,
    },
    owners: [],
    actions: [],
    methods: [],
    results: [],
    evidence: [],
    decisions: [],
    risks: [],
    gaps: [gap],
  };
}

function completeTrace(): RequirementTrace {
  return {
    requirement: {
      sourceOrdinal: 0,
      sourceRequirementId: uuid(100),
      sourceTag: 'SYN-M25-001',
      sourceLocator: 'section 1.1, page 1',
      verbatimText:
        'The synthetic pilot assembly shall record a complete verification chain for traceability demonstration.',
      documentRevisionId: uuid(20),
    },
    interpretation: {
      assessmentId: uuid(200),
      rationale: 'The requirement is applicable to the synthetic pilot.',
      tailoringCodeId: null,
      tailoringCodeLabel: null,
      tailoringCodeDefinition: null,
    },
    applicability: { value: 'APPLICABLE', assessmentId: uuid(200), approverPersonId: null },
    owners: [
      {
        workItemId: uuid(300),
        displayId: 'WORK-000001',
        accountableOwnerPersonId: personId,
        accountableOwnerName: 'Synthetic Quality Engineer',
      },
    ],
    actions: [
      {
        relationshipId: uuid(400),
        workItemId: uuid(300),
        displayId: 'WORK-000001',
        pinnedVersion: 7,
        currentVersion: 7,
        title: 'Implement complete trace control',
        state: 'VERIFIED',
        pinCurrent: true,
      },
    ],
    methods: [
      {
        relationshipId: uuid(401),
        workItemId: uuid(301),
        displayId: 'WORK-000002',
        pinnedVersion: 6,
        currentVersion: 6,
        type: 'TEST_ACTIVITY',
        description: 'Execute the synthetic verification method.',
        acceptanceCriteria: 'The complete trace is reconstructable.',
        pinCurrent: true,
      },
    ],
    results: [
      {
        workItemId: uuid(301),
        displayId: 'WORK-000002',
        state: 'VERIFIED',
        verifiedAt: timestamp,
      },
    ],
    evidence: [
      {
        relationshipId: uuid(402),
        evidenceObjectType: 'EvidenceRecord',
        evidenceObjectId: uuid(500),
        bundleRevisionId: null,
        kind: 'M25_SYNTHETIC_REPORT',
        contentSha256: 'a'.repeat(64),
        latestVerificationOutcome: 'VERIFIED',
        supported: true,
      },
    ],
    decisions: [
      {
        relationshipId: uuid(403),
        decisionId: uuid(600),
        revisionId: uuid(601),
        displayId: 'DEC-000001',
        selectedOption: 'Retain the pinned complete-chain route',
      },
    ],
    risks: [
      {
        relationshipId: uuid(404),
        riskId: uuid(700),
        revisionId: uuid(701),
        displayId: 'RISK-000001',
        state: 'MITIGATING',
        score: 4,
      },
    ],
    gaps: [],
  };
}

function snapshot(): TraceabilityReportSnapshotV1 {
  const rows = [
    completeTrace(),
    ...TRACE_GAP_CODES.map((gap, index) => emptyTrace(index + 1, gap)),
  ];
  const byCode = Object.fromEntries(
    TRACE_GAP_CODES.map((code) => {
      const requirementIds = rows
        .filter((row) => row.gaps.includes(code))
        .map((row) => row.requirement.sourceRequirementId);
      return [code, { count: requirementIds.length, requirementIds }];
    }),
  ) as TraceabilityReportSnapshotV1['gapSummary']['byCode'];

  return TraceabilityReportSnapshotV1Schema.parse({
    schemaVersion: '1',
    capturedAt: timestamp,
    capturedByPersonId: personId,
    organizationId,
    projectId,
    requirementSetId,
    rows,
    gapSummary: { totalRequirements: rows.length, byCode },
  });
}

describe('M2.5: decisions, risks, and traceability (fixture shape and import validation)', () => {
  it('validates synthetic-m25 fixture shape and import plan for 24 requirements', async () => {
    const fixture = JSON.parse(
      await readFile('apps/api/prisma/fixtures/synthetic-m25-pilot-requirements.json', 'utf8'),
    ) as { rows: unknown[] };
    const importPlan = planRequirementImport(fixture.rows);

    expect(importPlan.accepted).toBe(true);
    expect(importPlan.problems).toEqual([]);
    expect(importPlan.requirements).toHaveLength(24);
    expect(importPlan.requirements.map((requirement) => requirement.ordinal)).toEqual(
      Array.from({ length: 24 }, (_, index) => index),
    );
    expect(new Set(importPlan.requirements.map(({ row }) => row.sourceTag)).size).toBe(24);
    expect(importPlan.requirements[0]?.row.sourceTag).toBe('SYN-M25-001');
    expect(importPlan.requirements.length).toBeLessThanOrEqual(TRACE_LIMITS.MAX_ROWS_PER_REPORT);
  });

  it('resolves pinned WorkItem trace content from append-only version snapshots', async () => {
    const [migration, service, integration] = await Promise.all([
      readFile(
        'apps/api/prisma/migrations/20260816083700_m2_5_work_item_version_snapshots/migration.sql',
        'utf8',
      ),
      readFile('apps/api/src/traceability/traceability.service.ts', 'utf8'),
      readFile('apps/api/test/integration/m2-5-work-item-version-snapshots.spec.ts', 'utf8'),
    ]);

    expect(migration).toContain('work_items_capture_version_snapshot');
    expect(migration).toContain('AFTER INSERT OR UPDATE');
    expect(migration).toContain('cannot be reused with different traceability content');
    expect(migration).toContain('work_item_version_snapshots_no_update_delete');
    expect(service).toContain('workItemVersionSnapshots');
    expect(service).toContain('WORK_ITEM_SNAPSHOT_INTEGRITY');
    expect(integration).toContain('captures every committed version');
  }, 30_000);

  it('report renders full chains with gaps flagged', () => {
    const captured = snapshot();
    const csv = renderTraceabilityReportCsv(captured);
    const csvText = new TextDecoder().decode(csv);
    const xlsx = renderTraceabilityReportXlsx(captured);

    expect(csvText).toContain('SYN-M25-001');
    expect(csvText).toContain('WORK-000001');
    expect(csvText).toContain('M25_SYNTHETIC_REPORT');
    expect(csvText).toContain('DEC-000001');
    expect(csvText).toContain('RISK-000001');
    for (const code of TRACE_GAP_CODES) expect(csvText).toContain(code);
    expect([...xlsx.subarray(0, 2)]).toEqual([0x50, 0x4b]);
    expect(renderTraceabilityReportCsv(captured)).toEqual(csv);
    expect(sha256Hex(csv)).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(xlsx)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a decision links to the work and documents it affected', async () => {
    const principal: AuthenticatedPrincipal = {
      organizationId,
      personId,
      sessionId: uuid(5),
      displayName: 'Synthetic Quality Engineer',
      email: 'quality@synthetic.invalid',
      roleKeys: ['QUALITY_ENGINEER'],
      expiresAt: '2026-08-16T00:00:00.000Z',
    };
    const create = vi
      .fn()
      .mockImplementation(async (data: Parameters<RelationshipsStore['create']>[0]) => ({
        id: uuid(900),
        organizationId: data.organizationId,
        type: data.type,
        source: data.source,
        target: data.target,
        createdByPersonId: data.createdByPersonId,
        createdAt: timestamp,
        validFrom: timestamp,
        validTo: null,
        confidence: null,
        sourceRationale: data.sourceRationale,
      }));
    const store = { create } as unknown as RelationshipsStore;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new RelationshipsService(store, policy);
    const decisionId = uuid(600);
    const decisionRevisionId = uuid(601);

    await service.create(principal, {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
      },
      target: {
        objectType: 'WorkItem',
        objectId: uuid(300),
        revision: { kind: 'WORK_ITEM_VERSION', version: 7 },
      },
    });
    await service.create(principal, {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
      },
      target: {
        objectType: 'Document',
        objectId: uuid(800),
        revision: { kind: 'DOCUMENT_REVISION', revisionId: uuid(801) },
      },
    });

    expect(store.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        source: expect.objectContaining({
          revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
        }),
        target: expect.objectContaining({
          objectType: 'WorkItem',
          revision: { kind: 'WORK_ITEM_VERSION', version: 7 },
        }),
      }),
    );
    expect(store.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        target: expect.objectContaining({
          objectType: 'Document',
          revision: { kind: 'DOCUMENT_REVISION', revisionId: uuid(801) },
        }),
      }),
    );
    await expect(
      service.create(principal, {
        type: 'AFFECTS',
        source: {
          objectType: 'Decision',
          objectId: decisionId,
          revision: { kind: 'DECISION_REVISION', revisionId: decisionRevisionId },
        },
        target: { objectType: 'Document', objectId: uuid(800), revision: null },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(store.create).toHaveBeenCalledTimes(2);
  });
});
