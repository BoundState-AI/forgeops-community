// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import type { TraceabilityReportSnapshotV1 } from '@forgeops/shared';
import { TraceabilityReportSnapshotV1Schema, escapeSpreadsheetFormula } from '@forgeops/shared';
import { strToU8, zipSync } from 'fflate';

/**
 * Bump this only when the deliberately versioned artifact layout for
 * traceability reports changes. Persisted artifacts remain byte-exact for
 * prior versions; later changes never rewrite captured reports.
 */
export const TRACEABILITY_ARTIFACT_RENDERER_VERSION = 'forgeops.traceability-report/v1' as const;

/** Returns the SHA-256 digest of the exact bytes. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const ZIP_MTIME = new Date(1980, 0, 1, 0, 0, 0, 0);
const ZIP_OPTIONS = Object.freeze({
  attrs: 0,
  level: 0,
  mtime: ZIP_MTIME,
  os: 3,
} as const);

const TRACEABILITY_CSV_HEADERS: readonly string[] = [
  'Source ordinal',
  'Source requirement ID',
  'Source tag',
  'Source locator',
  'Verbatim text',
  'Document revision ID',
  'Interpretation rationale',
  'Tailoring code ID',
  'Tailoring code label',
  'Tailoring code definition',
  'Applicability',
  'Owners',
  'Actions',
  'Methods',
  'Results',
  'Evidence',
  'Decisions',
  'Risks',
  'Gaps',
] as const;

/**
 * Renders a deterministic CSV for the snapshot. One row per requirement trace.
 * Multi-value arrays are emitted as stable JSON arrays (already ordered in snapshot).
 * Cells that would start a spreadsheet formula are apostrophe-prefixed using the
 * shared escapeSpreadsheetFormula helper.
 */
export function renderTraceabilityReportCsv(snapshot: TraceabilityReportSnapshotV1): Uint8Array {
  const validated = TraceabilityReportSnapshotV1Schema.parse(snapshot);
  const rows: string[][] = [
    [...TRACEABILITY_CSV_HEADERS],
    ...validated.rows.map((row) => traceabilityRowToCsvValues(row)),
  ];
  const csv = `${rows.map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`;
  return strToU8(csv);
}

/**
 * Renders a deterministic two-sheet XLSX:
 * - Sheet "Summary" with capture context and gap counts.
 * - Sheet "Trace" with the full chain table, frozen header row and autofilter.
 *
 * Every cell is a plain inline string. No formulas are emitted.
 */
export function renderTraceabilityReportXlsx(snapshot: TraceabilityReportSnapshotV1): Uint8Array {
  const validated = TraceabilityReportSnapshotV1Schema.parse(snapshot);
  const summaryRows = buildSummaryRows(validated);
  const traceRows = [
    [...TRACEABILITY_CSV_HEADERS],
    ...validated.rows.map((row) => traceabilityRowToCsvValues(row)),
  ];

  return createZip([
    ['[Content_Types].xml', xlsxContentTypesXml()],
    ['_rels/.rels', packageRelationshipsXml('xl/workbook.xml')],
    ['docProps/app.xml', xlsxAppPropertiesXml()],
    ['docProps/core.xml', corePropertiesXml(validated, 'ForgeOps traceability report')],
    ['xl/_rels/workbook.xml.rels', xlsxWorkbookRelationshipsXml()],
    ['xl/styles.xml', xlsxStylesXml()],
    ['xl/workbook.xml', xlsxWorkbookXml()],
    [
      'xl/worksheets/sheet1.xml',
      xlsxWorksheetXml(summaryRows, [36, 80], { autoFilter: false, freezeHeader: false }),
    ],
    [
      'xl/worksheets/sheet2.xml',
      xlsxWorksheetXml(
        traceRows,
        [14, 38, 14, 24, 80, 38, 44, 20, 22, 36, 14, 48, 48, 48, 48, 48, 48, 48, 20],
        {
          autoFilter: true,
          freezeHeader: true,
        },
      ),
    ],
  ]);
}

function traceabilityRowToCsvValues(row: TraceabilityReportSnapshotV1['rows'][number]): string[] {
  const interp = row.interpretation;
  const appl = row.applicability;
  return [
    String(row.requirement.sourceOrdinal),
    row.requirement.sourceRequirementId,
    row.requirement.sourceTag,
    row.requirement.sourceLocator,
    row.requirement.verbatimText,
    row.requirement.documentRevisionId,
    interp.rationale ?? '',
    interp.tailoringCodeId ?? '',
    interp.tailoringCodeLabel ?? '',
    interp.tailoringCodeDefinition ?? '',
    appl.value,
    JSON.stringify(row.owners),
    JSON.stringify(row.actions),
    JSON.stringify(row.methods),
    JSON.stringify(row.results),
    JSON.stringify(row.evidence),
    JSON.stringify(row.decisions),
    JSON.stringify(row.risks),
    JSON.stringify(row.gaps),
  ];
}

function buildSummaryRows(snapshot: TraceabilityReportSnapshotV1): string[][] {
  const g = snapshot.gapSummary;
  return [
    ['Field', 'Value'],
    ['Schema version', snapshot.schemaVersion],
    ['Captured at', snapshot.capturedAt],
    ['Captured by person ID', snapshot.capturedByPersonId],
    ['Organization ID', snapshot.organizationId],
    ['Project ID', snapshot.projectId],
    ['Requirement set ID', snapshot.requirementSetId],
    ['Total requirements in report', String(snapshot.rows.length)],
    ['Gap summary total requirements', String(g.totalRequirements)],
    ['MISSING_OWNER count', String(g.byCode.MISSING_OWNER.count)],
    ['MISSING_METHOD count', String(g.byCode.MISSING_METHOD.count)],
    ['MISSING_RESULT count', String(g.byCode.MISSING_RESULT.count)],
    ['MISSING_EVIDENCE count', String(g.byCode.MISSING_EVIDENCE.count)],
    ['Renderer version', TRACEABILITY_ARTIFACT_RENDERER_VERSION],
  ];
}

function csvField(value: string): string {
  const escaped = escapeSpreadsheetFormula(value);
  return `"${escaped.replace(/"/g, '""')}"`;
}

function xlsxWorksheetXml(
  rows: readonly (readonly string[])[],
  widths: readonly number[],
  options: { autoFilter: boolean; freezeHeader: boolean },
): string {
  const columnCount = widths.length;
  const rowCount = Math.max(rows.length, 1);
  const lastCell = spreadsheetCellReference(columnCount, rowCount);
  const cols = widths
    .map((width, index) => {
      const column = index + 1;
      return `<col min="${column}" max="${column}" width="${width}" customWidth="1"/>`;
    })
    .join('');
  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, columnIndex) => {
          const style = rowIndex === 0 ? 1 : 2;
          const text = xmlText(xlsxCellText(escapeForXlsx(value)));
          return `<c r="${spreadsheetCellReference(columnIndex + 1, rowIndex + 1)}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="30" customHeight="1"' : ''}>${cells}</row>`;
    })
    .join('');
  const pane = options.freezeHeader
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
    : '<selection activeCell="A1" sqref="A1"/>';
  const autoFilter = options.autoFilter ? `<autoFilter ref="A1:${lastCell}"/>` : '';

  return xmlDocument(`
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>${cols}</cols>
  <sheetData>${sheetRows}</sheetData>
  ${autoFilter}
</worksheet>`);
}

function escapeForXlsx(value: string): string {
  return escapeSpreadsheetFormula(value);
}

function xlsxCellText(value: string): string {
  const codePoints = Array.from(value);
  const EXCEL_CELL_LIMIT = 32767;
  if (codePoints.length <= EXCEL_CELL_LIMIT) {
    return value;
  }
  const suffix = '… [truncated for Excel cell limit]';
  const truncated = codePoints.slice(0, EXCEL_CELL_LIMIT - Array.from(suffix).length).join('');
  return `${truncated}${suffix}`;
}

function spreadsheetCellReference(column: number, row: number): string {
  let value = column;
  let letters = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return `${letters}${row}`;
}

function xmlText(value: string): string {
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || !isValidXmlCodePoint(codePoint)) {
      return '\uFFFD';
    }
    return character;
  })
    .join('')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');
}

function isValidXmlCodePoint(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function xmlDocument(inner: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${inner.trim()}\n`;
}

function createZip(entries: Array<[string, string]>): Uint8Array {
  const map: Record<string, [Uint8Array, typeof ZIP_OPTIONS]> = {};
  for (const [path, content] of entries) {
    map[path] = [strToU8(content), ZIP_OPTIONS];
  }
  return zipSync(map, ZIP_OPTIONS);
}

function xlsxContentTypesXml(): string {
  return xmlDocument(`
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`);
}

function xlsxWorkbookRelationshipsXml(): string {
  return xmlDocument(`
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
}

function xlsxWorkbookXml(): string {
  return xmlDocument(`
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView activeTab="0"/></bookViews>
  <sheets>
    <sheet name="Summary" sheetId="1" r:id="rId1"/>
    <sheet name="Trace" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`);
}

function xlsxStylesXml(): string {
  return xmlDocument(`
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="0"/>
  <fonts count="2">
    <font><sz val="11"/><color theme="1"/><name val="Aptos"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/><family val="2"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFD9E2F3"/></left><right style="thin"><color rgb="FFD9E2F3"/></right><top style="thin"><color rgb="FFD9E2F3"/></top><bottom style="thin"><color rgb="FFD9E2F3"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);
}

function xlsxAppPropertiesXml(): string {
  return xmlDocument(`
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>ForgeOps</Application>
  <DocSecurity>0</DocSecurity>
  <ScaleCrop>false</ScaleCrop>
  <HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>2</vt:i4></vt:variant></vt:vector></HeadingPairs>
  <TitlesOfParts><vt:vector size="2" baseType="lpstr"><vt:lpstr>Summary</vt:lpstr><vt:lpstr>Trace</vt:lpstr></vt:vector></TitlesOfParts>
  <Company>ForgeOps</Company>
  <LinksUpToDate>false</LinksUpToDate>
  <SharedDoc>false</SharedDoc>
  <HyperlinksChanged>false</HyperlinksChanged>
  <AppVersion>1.0</AppVersion>
</Properties>`);
}

function packageRelationshipsXml(officeDocumentTarget: string): string {
  return xmlDocument(`
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${officeDocumentTarget}"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`);
}

function corePropertiesXml(snapshot: TraceabilityReportSnapshotV1, title: string): string {
  const date = snapshot.capturedAt;
  return xmlDocument(`
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlText(title)}</dc:title>
  <dc:subject>ForgeOps traceability report</dc:subject>
  <dc:creator>ForgeOps</dc:creator>
  <cp:keywords>traceability; requirements; gaps</cp:keywords>
  <dc:description>Deterministic artifact generated from a TraceabilityReportSnapshotV1.</dc:description>
  <cp:lastModifiedBy>ForgeOps</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${xmlText(date)}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${xmlText(date)}</dcterms:modified>
</cp:coreProperties>`);
}
