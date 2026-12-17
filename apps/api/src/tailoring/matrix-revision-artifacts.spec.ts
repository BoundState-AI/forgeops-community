// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MATRIX_REVISION_SNAPSHOT_FORMAT,
  MatrixRevisionSchema,
  type ClosureRoadmapContent,
  type ImplementationGuideContent,
  type MatrixRevision,
} from '@forgeops/shared';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  renderClosureReportDocx,
  renderClosureRoadmapDocx,
  renderImplementationGuideDocx,
  renderMatrixRevisionCsv,
  renderMatrixRevisionXlsx,
  sha256Hex,
} from './matrix-revision-artifacts';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROGRAM = '0190f000-0000-7000-8000-000000000002';
const PROJECT = '0190f000-0000-7000-8000-000000000003';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000004';
const SOURCE_DOCUMENT_REVISION = '0190f000-0000-7000-8000-000000000005';
const SOURCE_DOCUMENT = '0190f000-0000-7000-8000-000000000006';
const UNDECIDED_REQUIREMENT = '0190f000-0000-7000-8000-000000000007';
const GAP_REQUIREMENT = '0190f000-0000-7000-8000-000000000008';
const ASSESSMENT = '0190f000-0000-7000-8000-000000000009';
const EVIDENCE = '0190f000-0000-7000-8000-00000000000a';
const EVIDENCE_REVISION = '0190f000-0000-7000-8000-00000000000b';
const EVIDENCE_DOCUMENT = '0190f000-0000-7000-8000-00000000000c';
const GAP = '0190f000-0000-7000-8000-00000000000d';
const GAP_WORK_ITEM = '0190f000-0000-7000-8000-00000000000e';
const WORK_ITEM = '0190f000-0000-7000-8000-00000000000f';
const REVISION = '0190f000-0000-7000-8000-000000000010';
const PERSON = '0190f000-0000-7000-8000-000000000011';
const DIGEST = 'a'.repeat(64);
const EVIDENCE_DIGEST = 'b'.repeat(64);

type FrozenRequirement = MatrixRevision['snapshot']['requirements'][number];
type FrozenAssessment = Exclude<FrozenRequirement['assessment'], null>;
type FrozenGap = Exclude<FrozenAssessment['gap'], null>;

function matrixRevision(): MatrixRevision {
  return MatrixRevisionSchema.parse({
    id: REVISION,
    organizationId: ORG,
    projectId: PROJECT,
    requirementSetId: REQUIREMENT_SET,
    sourceDocumentRevisionId: SOURCE_DOCUMENT_REVISION,
    snapshotFormatVersion: MATRIX_REVISION_SNAPSHOT_FORMAT,
    snapshotSha256: DIGEST,
    capturedByPersonId: PERSON,
    capturedAt: '2026-08-04T12:00:00.000Z',
    snapshot: {
      format: MATRIX_REVISION_SNAPSHOT_FORMAT,
      context: {
        organizationId: ORG,
        program: { id: PROGRAM, name: 'Synthetic Program' },
        project: { id: PROJECT, name: 'Synthetic Project' },
        requirementSet: {
          id: REQUIREMENT_SET,
          sourceFileSha256: DIGEST,
          sourceFileName: 'synthetic.csv',
          requirementCount: 2,
          importedAt: '2026-08-04T11:00:00.000Z',
        },
        sourceDocumentRevision: {
          id: SOURCE_DOCUMENT_REVISION,
          document: {
            id: SOURCE_DOCUMENT,
            documentNumber: 'SPEC-001',
            title: 'Synthetic source specification',
          },
          revisionLabel: 'A',
          state: 'RELEASED',
          releasedAt: '2026-08-04T10:00:00.000Z',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: DIGEST,
        },
      },
      requirements: [
        {
          id: UNDECIDED_REQUIREMENT,
          sourceTag: '1.1',
          verbatimText: '=SUM(1,1)',
          sourceModality: 'shall',
          locator: { page: 1, section: '1.1', additional: { figure: 'A' } },
          parentId: null,
          ordinal: 0,
          provenance: 'STRUCTURED_IMPORT',
          createdAt: '2026-08-04T11:00:00.000Z',
          assessment: null,
        },
        {
          id: GAP_REQUIREMENT,
          sourceTag: '1.2',
          verbatimText: 'The system shall provide an auditable completion record.',
          sourceModality: 'shall',
          locator: { page: 1, section: '1.2', additional: {} },
          parentId: null,
          ordinal: 1,
          provenance: 'STRUCTURED_IMPORT',
          createdAt: '2026-08-04T11:00:00.000Z',
          assessment: {
            id: ASSESSMENT,
            applicability: 'APPLICABLE',
            tailoringScheme: {
              id: '0190f000-0000-7000-8000-000000000012',
              name: 'Synthetic tailoring scheme',
              description: 'A fixture vocabulary.',
            },
            code: 'GAP',
            codeDefinition: {
              id: 'GAP',
              label: 'Gap',
              definition: 'The requirement has an unresolved deficiency.',
              requiresRationale: true,
              requiresEvidence: true,
              countsAsGap: true,
              requiresExternalAcceptance: false,
              isTerminal: false,
            },
            rationale: 'The completion record is not yet available.',
            adjudicatedByPersonId: PERSON,
            adjudicatedAt: '2026-08-04T11:30:00.000Z',
            assistantRunId: null,
            assistantProposalId: null,
            evidence: [
              {
                id: EVIDENCE,
                summary: 'The review log identifies the unresolved delivery.',
                sourceLabel: 'Review log',
                createdAt: '2026-08-04T11:35:00.000Z',
                artifact: {
                  id: EVIDENCE_REVISION,
                  document: {
                    id: EVIDENCE_DOCUMENT,
                    documentNumber: 'LOG-001',
                    title: 'Synthetic review log',
                  },
                  revisionLabel: 'B',
                  state: 'RELEASED',
                  releasedAt: '2026-08-04T11:20:00.000Z',
                  contentHashAlgorithm: 'SHA-256',
                  contentHashDigest: EVIDENCE_DIGEST,
                },
              },
            ],
            gap: {
              id: GAP,
              condition: 'Auditable completion record is not yet available.',
              requiresExternalAcceptance: false,
              state: 'OPEN',
              supersedesGapId: null,
              supersededAt: null,
              closedAt: null,
              closedByPersonId: null,
              closureRationale: null,
              externalAcceptanceReference: null,
              externalAcceptedAt: null,
              createdAt: '2026-08-04T11:30:00.000Z',
              closureActions: [
                {
                  id: GAP_WORK_ITEM,
                  linkType: 'CLOSURE_ACTION',
                  createdAt: '2026-08-04T11:40:00.000Z',
                  workItem: {
                    id: WORK_ITEM,
                    displayId: 'WORK-000001',
                    title: 'Create auditable completion record',
                    type: 'ENGINEERING_CHANGE',
                    state: 'IN_PROGRESS',
                    priority: 'P1',
                    targetDate: '2026-08-31T00:00:00.000Z',
                    actualFinish: null,
                  },
                },
              ],
            },
          },
        },
      ],
    },
  });
}

function archiveText(bytes: Uint8Array, path: string): string {
  const entry = unzipSync(bytes)[path];
  expect(entry).toBeDefined();
  return strFromU8(entry ?? new Uint8Array());
}

/** One line per Word paragraph, with a paragraph's runs joined in order. */
function closureReportText(bytes: Uint8Array): string {
  const xml = archiveText(bytes, 'word/document.xml');
  return xml
    .split('</w:p>')
    .map((paragraph) =>
      Array.from(paragraph.matchAll(/<w:t[^>]*>(.*?)<\/w:t>/gu), (match) => match[1]).join(''),
    )
    .filter((line) => line !== '')
    .join('\n');
}

function fixtureGapRequirement(revision: MatrixRevision): FrozenRequirement {
  const requirement = revision.snapshot.requirements[1];
  if (
    requirement === undefined ||
    requirement.assessment === null ||
    requirement.assessment.gap === null
  ) {
    throw new Error('The renderer fixture must include an assessed requirement with a gap.');
  }
  return structuredClone(requirement);
}

function assessmentOf(requirement: FrozenRequirement): FrozenAssessment {
  if (requirement.assessment === null) {
    throw new Error('The renderer fixture must include an assessment.');
  }
  return requirement.assessment;
}

function gapOf(requirement: FrozenRequirement): FrozenGap {
  const gap = assessmentOf(requirement).gap;
  if (gap === null) {
    throw new Error('The renderer fixture must include a gap.');
  }
  return gap;
}

describe('matrix revision artifact renderer', () => {
  it('renders byte-identical frozen matrix CSV and XLSX artifacts for the same revision', () => {
    const revision = matrixRevision();
    const csv = renderMatrixRevisionCsv(revision);
    const xlsx = renderMatrixRevisionXlsx(revision);

    expect(csv).toEqual(renderMatrixRevisionCsv(revision));
    expect(xlsx).toEqual(renderMatrixRevisionXlsx(revision));
    // These v1 digests deliberately turn an output-layout change into a
    // conscious renderer-version decision rather than a silent report drift.
    expect(sha256Hex(csv)).toBe('d2375a05aadb24f6d23427e27cab2e576a93cf0936b613d638178af5fda2e70b');
    expect(sha256Hex(xlsx)).toBe(
      '3dda2b5209091f95d3cda9c1c451adeb63fdbee7df533882976c3b2d184d369c',
    );
  });

  it('preserves raw snapshot text rather than normalizing it before export', () => {
    const raw = structuredClone(matrixRevision());
    const rawRequirement = raw.snapshot.requirements[0];
    if (rawRequirement === undefined) {
      throw new Error('The renderer fixture must include a requirement to preserve.');
    }
    rawRequirement.sourceTag = '  1.1  ';
    rawRequirement.sourceModality = '  shall  ';
    rawRequirement.locator.section = '  1.1  ';
    const revision = MatrixRevisionSchema.parse(raw);
    const csv = strFromU8(renderMatrixRevisionCsv(revision));
    const frozenRequirement = revision.snapshot.requirements[0];
    if (frozenRequirement === undefined) {
      throw new Error('The parsed renderer fixture must include a requirement to preserve.');
    }

    expect(frozenRequirement.sourceTag).toBe('  1.1  ');
    expect(frozenRequirement.sourceModality).toBe('  shall  ');
    expect(frozenRequirement.locator.section).toBe('  1.1  ');
    expect(csv).toContain('"  1.1  "');
    expect(csv).toContain('"  shall  "');
    expect(csv).toContain('"page 1; section   1.1  ; figure=A"');
  });

  it('writes a native XLSX package and formula-escapes every spreadsheet cell', () => {
    const revision = matrixRevision();
    const csv = strFromU8(renderMatrixRevisionCsv(revision));
    const xlsx = renderMatrixRevisionXlsx(revision);
    const archive = unzipSync(xlsx);
    const matrixSheet = archiveText(xlsx, 'xl/worksheets/sheet2.xml');

    expect(csv).toContain("'=SUM(1,1)");
    expect(Object.keys(archive)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'xl/workbook.xml',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
      ]),
    );
    expect(matrixSheet).toContain('<worksheet');
    expect(matrixSheet).toContain('<c r="A1"');
    expect(matrixSheet).toContain('<t xml:space="preserve">\'=SUM(1,1)</t>');
    expect(archiveText(xlsx, 'xl/workbook.xml')).toContain('<sheet name="Matrix"');
  });

  it('keeps the CSV complete while making oversized and invalid frozen text safe for XLSX', () => {
    const raw = structuredClone(matrixRevision());
    const requirement = raw.snapshot.requirements[0];
    if (requirement === undefined) {
      throw new Error('The renderer fixture must include an undecided requirement.');
    }

    requirement.sourceTag = 'source\u0000 & < > "';
    requirement.verbatimText = `+${'x'.repeat(32_767)} END-OF-FROZEN-TEXT`;
    const revision = MatrixRevisionSchema.parse(raw);
    const csv = strFromU8(renderMatrixRevisionCsv(revision));
    const matrixSheet = archiveText(renderMatrixRevisionXlsx(revision), 'xl/worksheets/sheet2.xml');

    expect(csv).toContain('END-OF-FROZEN-TEXT');
    expect(matrixSheet).toContain('[truncated for Excel cell limit]');
    expect(matrixSheet).not.toContain('END-OF-FROZEN-TEXT');
    expect(matrixSheet).toContain("'+");
    expect(matrixSheet).toContain('source\uFFFD &amp; &lt; &gt; &quot;');
    expect(matrixSheet).not.toContain('\u0000');
  });

  it('preserves valid private-use and astral XML characters in stored workbook text', () => {
    const raw = structuredClone(matrixRevision());
    const requirement = raw.snapshot.requirements[0];
    if (requirement === undefined) {
      throw new Error('The renderer fixture must include a requirement for XML text coverage.');
    }
    const validXmlText = 'private-use \uE000 and astral \u{1F642}';
    requirement.sourceTag = validXmlText;
    requirement.verbatimText = validXmlText;
    const revision = MatrixRevisionSchema.parse(raw);
    const matrixSheet = archiveText(renderMatrixRevisionXlsx(revision), 'xl/worksheets/sheet2.xml');

    expect(matrixSheet).toContain(validXmlText);
  });

  it('reports every captured status category and orders frozen detail deterministically', () => {
    const raw = structuredClone(matrixRevision());
    const undecided = raw.snapshot.requirements[0];
    if (undecided === undefined) {
      throw new Error('The renderer fixture must include an undecided requirement.');
    }
    undecided.sourceModality = null;
    undecided.locator = {
      page: null,
      section: null,
      additional: { zeta: 'last', alpha: 'first' },
    };

    const openWithAction = fixtureGapRequirement(raw);
    openWithAction.sourceTag = 'open-tag';
    openWithAction.ordinal = 1;
    const openWithActionGap = gapOf(openWithAction);
    openWithActionGap.condition = 'Z open condition';
    const newestAction = openWithActionGap.closureActions[0];
    if (newestAction === undefined) {
      throw new Error(
        'The renderer fixture must include a closure action for deterministic ordering.',
      );
    }
    newestAction.id = '0190f000-0000-7000-8000-000000000029';
    newestAction.createdAt = '2026-08-04T11:41:00.000Z';
    newestAction.workItem.id = '0190f000-0000-7000-8000-00000000002a';
    newestAction.workItem.displayId = 'WORK-000011';
    const tiedLaterIdAction = structuredClone(newestAction);
    tiedLaterIdAction.id = '0190f000-0000-7000-8000-000000000028';
    tiedLaterIdAction.createdAt = '2026-08-04T11:40:00.000Z';
    tiedLaterIdAction.workItem.id = '0190f000-0000-7000-8000-00000000002b';
    tiedLaterIdAction.workItem.displayId = 'WORK-000010';
    tiedLaterIdAction.workItem.state = 'CLOSED';
    const tiedEarlierIdAction = structuredClone(tiedLaterIdAction);
    tiedEarlierIdAction.id = '0190f000-0000-7000-8000-000000000027';
    tiedEarlierIdAction.workItem.id = '0190f000-0000-7000-8000-00000000002c';
    tiedEarlierIdAction.workItem.displayId = 'WORK-000009';
    tiedEarlierIdAction.workItem.state = 'CANCELLED';
    openWithActionGap.closureActions = [newestAction, tiedLaterIdAction, tiedEarlierIdAction];

    const openWithoutAction = fixtureGapRequirement(raw);
    openWithoutAction.id = '0190f000-0000-7000-8000-000000000012';
    openWithoutAction.sourceTag = 'open-tag';
    openWithoutAction.ordinal = 2;
    assessmentOf(openWithoutAction).id = '0190f000-0000-7000-8000-000000000013';
    const openWithoutActionGap = gapOf(openWithoutAction);
    openWithoutActionGap.id = '0190f000-0000-7000-8000-000000000014';
    openWithoutActionGap.condition = 'A open condition';
    openWithoutActionGap.closureActions = [];

    const closed = fixtureGapRequirement(raw);
    closed.id = '0190f000-0000-7000-8000-000000000025';
    closed.sourceTag = 'same-ordinal-tag';
    closed.ordinal = 4;
    closed.verbatimText = 'Closed gap lexical second';
    const closedAssessment = assessmentOf(closed);
    closedAssessment.id = '0190f000-0000-7000-8000-000000000016';
    closedAssessment.applicability = 'NOT_APPLICABLE';
    closedAssessment.evidence = [];
    const closedGap = gapOf(closed);
    closedGap.id = '0190f000-0000-7000-8000-000000000017';
    closedGap.state = 'CLOSED';
    const closedAction = closedGap.closureActions[0];
    if (closedAction === undefined) {
      throw new Error('The renderer fixture must include a closure action.');
    }
    closedAction.id = '0190f000-0000-7000-8000-000000000018';
    closedAction.workItem.id = '0190f000-0000-7000-8000-000000000019';
    closedAction.workItem.displayId = 'WORK-000002';
    closedAction.workItem.state = 'CLOSED';

    const superseded = fixtureGapRequirement(raw);
    superseded.id = '0190f000-0000-7000-8000-00000000001a';
    superseded.sourceTag = 'superseded-tag';
    superseded.ordinal = 3;
    const supersededAssessment = assessmentOf(superseded);
    supersededAssessment.id = '0190f000-0000-7000-8000-00000000001b';
    supersededAssessment.applicability = 'UNDETERMINED';
    const supersededGap = gapOf(superseded);
    supersededGap.id = '0190f000-0000-7000-8000-00000000001c';
    supersededGap.state = 'SUPERSEDED';
    const cancelledAction = supersededGap.closureActions[0];
    if (cancelledAction === undefined) {
      throw new Error('The renderer fixture must include a closure action.');
    }
    cancelledAction.id = '0190f000-0000-7000-8000-00000000001d';
    cancelledAction.workItem.id = '0190f000-0000-7000-8000-00000000001e';
    cancelledAction.workItem.displayId = 'WORK-000003';
    cancelledAction.workItem.state = 'CANCELLED';

    const withoutGap = fixtureGapRequirement(raw);
    withoutGap.id = '0190f000-0000-7000-8000-000000000024';
    withoutGap.sourceTag = 'same-ordinal-tag';
    withoutGap.ordinal = 4;
    withoutGap.verbatimText = 'No gap lexical first';
    const withoutGapAssessment = assessmentOf(withoutGap);
    withoutGapAssessment.id = '0190f000-0000-7000-8000-000000000020';
    withoutGapAssessment.gap = null;
    withoutGapAssessment.tailoringScheme = null;
    withoutGapAssessment.code = null;
    withoutGapAssessment.codeDefinition = null;
    withoutGapAssessment.rationale = null;
    const fallbackEvidence = structuredClone(assessmentOf(openWithAction).evidence[0]);
    const labelledEvidence = structuredClone(assessmentOf(openWithAction).evidence[0]);
    if (fallbackEvidence === undefined || labelledEvidence === undefined) {
      throw new Error('The renderer fixture must include evidence.');
    }
    fallbackEvidence.id = '0190f000-0000-7000-8000-000000000022';
    fallbackEvidence.summary = 'Document-number fallback evidence';
    fallbackEvidence.sourceLabel = null;
    fallbackEvidence.createdAt = '2026-08-04T11:45:00.000Z';
    labelledEvidence.id = '0190f000-0000-7000-8000-000000000021';
    labelledEvidence.summary = 'Labelled evidence';
    labelledEvidence.sourceLabel = 'Explicit evidence label';
    labelledEvidence.createdAt = '2026-08-04T11:45:00.000Z';
    withoutGapAssessment.evidence = [fallbackEvidence, labelledEvidence];

    raw.snapshot.requirements = [
      undecided,
      openWithAction,
      openWithoutAction,
      closed,
      superseded,
      withoutGap,
    ];
    raw.snapshot.context.requirementSet.requirementCount = raw.snapshot.requirements.length;
    const revision = MatrixRevisionSchema.parse(raw);
    const csv = strFromU8(renderMatrixRevisionCsv(revision));
    const report = closureReportText(renderClosureReportDocx(revision));
    const csvRows = csv.trimEnd().split('\r\n');
    const noGapRowIndex = csvRows.findIndex((row) => row.includes('No gap lexical first'));
    const closedGapRowIndex = csvRows.findIndex((row) => row.includes('Closed gap lexical second'));
    const withoutGapRow = csvRows[noGapRowIndex];
    const openGapRow = csvRows.find((row) => row.includes('Z open condition'));

    expect(csv).toContain('"alpha=first; zeta=last"');
    expect(noGapRowIndex).toBeGreaterThan(0);
    expect(closedGapRowIndex).toBeGreaterThan(noGapRowIndex);
    if (withoutGapRow === undefined) {
      throw new Error('The ordered CSV must contain the assessment without a gap.');
    }
    if (openGapRow === undefined) {
      throw new Error('The ordered CSV must contain the open gap with closure actions.');
    }
    expect(withoutGapRow.indexOf('Labelled evidence')).toBeLessThan(
      withoutGapRow.indexOf('Document-number fallback evidence'),
    );
    expect(openGapRow.indexOf('WORK-000009')).toBeLessThan(openGapRow.indexOf('WORK-000010'));
    expect(openGapRow.indexOf('WORK-000010')).toBeLessThan(openGapRow.indexOf('WORK-000011'));
    expect(report).toContain('Total requirements: 6');
    expect(report).toContain('Assessed requirements: 5');
    expect(report).toContain('Undecided requirements: 1');
    expect(report).toContain('Applicable requirements: 3');
    expect(report).toContain('Not-applicable requirements: 1');
    expect(report).toContain('Undetermined assessments: 1');
    expect(report).toContain('Open gaps: 2');
    expect(report).toContain('Closed gaps: 1');
    expect(report).toContain('Superseded gaps: 1');
    expect(report).toContain('Active closure actions: 1');
    expect(report).toContain('Closed closure actions: 2');
    expect(report).toContain('Cancelled closure actions: 2');
    // Gap sections follow frozen requirement order, and every captured gap
    // state appears — the closure plan never limits itself to open gaps.
    expect(report.indexOf('Z open condition')).toBeLessThan(report.indexOf('A open condition'));
    expect(report).toContain('same-ordinal-tag (gap CLOSED)');
    expect(report).toContain('superseded-tag (gap SUPERSEDED)');
    expect(report).toContain('Closure rationale: No closure rationale recorded.');
    expect(report).toContain('No linked closure action captured.');
    expect(report.indexOf('WORK-000009')).toBeLessThan(report.indexOf('WORK-000010'));
  });

  it('keeps every gap condition complete and reports gap-free and undecided states truthfully', () => {
    const raw = structuredClone(matrixRevision());
    const source = fixtureGapRequirement(raw);
    const longCondition = `${'x'.repeat(300)} END-OF-GAP-CONDITION`;
    raw.snapshot.requirements = Array.from({ length: 7 }, (_, index) => {
      const requirement = structuredClone(source);
      requirement.id = `0190f000-0000-7000-8000-${String(index + 30).padStart(12, '0')}`;
      requirement.sourceTag = `gap-${String(7 - index).padStart(2, '0')}`;
      requirement.ordinal = index;
      const assessment = assessmentOf(requirement);
      assessment.id = `0190f000-0000-7000-8000-${String(index + 40).padStart(12, '0')}`;
      const gap = gapOf(requirement);
      gap.id = `0190f000-0000-7000-8000-${String(index + 50).padStart(12, '0')}`;
      gap.condition = longCondition;
      return requirement;
    });
    raw.snapshot.context.requirementSet.requirementCount = raw.snapshot.requirements.length;
    const revision = MatrixRevisionSchema.parse(raw);
    const report = closureReportText(renderClosureReportDocx(revision));

    // Unlike a presentation preview, the closure plan carries full conditions
    // for every captured gap — nothing is truncated or capped.
    expect(report.match(/END-OF-GAP-CONDITION/gu)).toHaveLength(7);
    expect(report).not.toContain('Undecided requirements\n');

    const noGapRaw = structuredClone(matrixRevision());
    for (const requirement of noGapRaw.snapshot.requirements) {
      if (requirement.assessment !== null) {
        requirement.assessment.gap = null;
      }
    }
    const noGapReport = closureReportText(
      renderClosureReportDocx(MatrixRevisionSchema.parse(noGapRaw)),
    );

    expect(noGapReport).toContain('No gaps were captured in this frozen matrix revision.');
    expect(noGapReport).toContain('Undecided requirements');
    expect(noGapReport).toContain(
      '1 requirement in this frozen revision has no recorded assessment and therefore no adjudicated compliance posture:',
    );
  });

  it('renders a deterministic native Word closure plan carrying the frozen gap facts', () => {
    const revision = matrixRevision();
    const docx = renderClosureReportDocx(revision);
    const archive = unzipSync(docx);
    const documentXml = archiveText(docx, 'word/document.xml');
    const report = closureReportText(docx);

    expect(docx).toEqual(renderClosureReportDocx(revision));
    expect(sha256Hex(docx)).toBe(
      '38cbda3c8cf1f1fe9d3f5e54e8e2e496a8641641f16d39675d7ca07edad8c326',
    );
    expect(Object.keys(archive)).toEqual(
      expect.arrayContaining(['[Content_Types].xml', 'word/document.xml', 'word/styles.xml']),
    );
    expect(archiveText(docx, '[Content_Types].xml')).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    );
    expect(documentXml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(report).toContain('Non-compliance closure plan');
    expect(report).toContain('Frozen status report — not a completion assertion.');
    expect(report).toContain(`Matrix revision ID: ${REVISION}`);
    expect(report).toContain('1.2 (gap OPEN)');
    expect(report).toContain(
      'Requirement: The system shall provide an auditable completion record.',
    );
    expect(report).toContain('Assessment rationale: The completion record is not yet available.');
    expect(report).toContain('Gap condition: Auditable completion record is not yet available.');
    expect(report).toContain(
      `Evidence: Review log — The review log identifies the unresolved delivery. [LOG-001 Rev B; SHA-256 ${EVIDENCE_DIGEST}]`,
    );
    expect(report).toContain(
      'Closure actions: CLOSURE_ACTION: WORK-000001 (IN_PROGRESS) — Create auditable completion record',
    );
    expect(report).toContain('Undecided requirements');
    expect(report).toContain('1.1');
  });

  it('renders a deterministic implementation guide weaving authored narrative into frozen facts', () => {
    const revision = matrixRevision();
    const content: ImplementationGuideContent = {
      kind: 'IMPLEMENTATION_GUIDE',
      title: 'Synthetic implementation guide',
      purpose: 'How to satisfy the flowed-down standard with the current process.',
      translationRules: 'Read machine terms as their synthetic-process equivalents.',
      requirementNarratives: [
        {
          sourceRequirementId: GAP_REQUIREMENT,
          whyItExists: 'Completion records make the build auditable after delivery.',
          currentPosition: 'A record format exists; the retention control does not.',
          requiredAction: 'Adopt the retention control and route records to the archive.',
          closureTest: 'An auditor retrieves a completion record for a finished unit.',
        },
        {
          sourceRequirementId: '0190f000-0000-7000-8000-0000000000fe',
          whyItExists: 'This entry names a requirement outside the frozen revision.',
          currentPosition: null,
          requiredAction: null,
          closureTest: null,
        },
      ],
    };
    const docx = renderImplementationGuideDocx(revision, content);
    const report = closureReportText(docx);

    expect(docx).toEqual(renderImplementationGuideDocx(revision, content));
    expect(sha256Hex(docx)).toBe(
      'd520434559a49f6838e24f62347217bf593cdf2844110b26ab6fa2570f9baf29',
    );
    // Every frozen requirement appears, including the undecided one.
    expect(report).toContain('Synthetic implementation guide');
    expect(report).toContain('What it requires: =SUM(1,1)');
    expect(report).toContain('Frozen adjudication: Undecided at capture time.');
    expect(report).toContain(
      'Why the requirement exists: Completion records make the build auditable after delivery.',
    );
    expect(report).toContain('Frozen adjudication: APPLICABLE · GAP — Gap');
    expect(report).toContain(
      'Objective evidence and closure test: An auditor retrieves a completion record for a finished unit.',
    );
    expect(report).toContain(
      'Gap condition: Auditable completion record is not yet available. (OPEN)',
    );
    // The out-of-revision narrative entry is not rendered.
    expect(report).not.toContain('outside the frozen revision');
  });

  it('renders a deterministic closure roadmap and surfaces open gaps no work package claims', () => {
    const revision = matrixRevision();
    const claimed: ClosureRoadmapContent = {
      kind: 'CLOSURE_ROADMAP',
      title: 'Synthetic closure roadmap',
      managementObjective: 'Close the captured gap before the next customer gate.',
      releaseGates: null,
      criticalPath: null,
      firstTenDays: 'Stand up the completion-record work package.',
      programControls: null,
      gates: [
        {
          name: 'Gate 0 - Records',
          workPackages: [
            {
              code: 'REC-01',
              title: 'Auditable completion records',
              narrative: 'Deliver the record format and retention control together.',
              gapIds: [GAP],
            },
          ],
        },
      ],
    };
    const claimedReport = closureReportText(renderClosureRoadmapDocx(revision, claimed));

    expect(sha256Hex(renderClosureRoadmapDocx(revision, claimed))).toBe(
      'a9811a98986a734d2f1dbd7fb3d7fff7e8aaf1920be46c6ed05cd3659f0eef76',
    );
    expect(claimedReport).toContain('Baseline and management objective');
    expect(claimedReport).toContain('REC-01 — Auditable completion records');
    expect(claimedReport).toContain(
      'Gap 1.2: Auditable completion record is not yet available. (OPEN)',
    );
    expect(claimedReport).not.toContain('Open gaps not yet assigned to a work package');

    const unclaimed: ClosureRoadmapContent = { ...claimed, gates: [] };
    const unclaimedReport = closureReportText(renderClosureRoadmapDocx(revision, unclaimed));

    expect(unclaimedReport).toContain('No gates have been authored for this roadmap yet.');
    expect(unclaimedReport).toContain('Open gaps not yet assigned to a work package');
    expect(unclaimedReport).toContain(
      'Gap 1.2: Auditable completion record is not yet available. (OPEN)',
    );
  });

  it('hashes the exact byte sequence rather than a decoded representation', () => {
    expect(sha256Hex(strToU8('ForgeOps'))).toBe(sha256Hex(strToU8('ForgeOps')));
    expect(sha256Hex(strToU8('ForgeOps'))).not.toBe(sha256Hex(strToU8('forgeops')));
  });
});
