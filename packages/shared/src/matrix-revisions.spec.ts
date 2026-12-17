// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  MATRIX_REVISION_SNAPSHOT_FORMAT,
  MatrixRevisionFreezeRequestSchema,
  MatrixRevisionSchema,
  MatrixRevisionSnapshotSchema,
} from './matrix-revisions';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROGRAM = '0190f000-0000-7000-8000-000000000002';
const PROJECT = '0190f000-0000-7000-8000-000000000003';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000004';
const SOURCE_DOCUMENT = '0190f000-0000-7000-8000-000000000005';
const DOCUMENT = '0190f000-0000-7000-8000-000000000006';
const REQUIREMENT = '0190f000-0000-7000-8000-000000000007';
const REVISION = '0190f000-0000-7000-8000-000000000008';
const PERSON = '0190f000-0000-7000-8000-000000000009';
const DIGEST = 'a'.repeat(64);

function snapshot() {
  return {
    format: MATRIX_REVISION_SNAPSHOT_FORMAT,
    context: {
      organizationId: ORG,
      program: { id: PROGRAM, name: 'Synthetic program' },
      project: { id: PROJECT, name: 'Synthetic project' },
      requirementSet: {
        id: REQUIREMENT_SET,
        sourceFileSha256: DIGEST,
        sourceFileName: 'synthetic.csv',
        requirementCount: 1,
        importedAt: '2026-08-04T12:00:00.000Z',
      },
      sourceDocumentRevision: {
        id: SOURCE_DOCUMENT,
        document: { id: DOCUMENT, documentNumber: 'SPEC-001', title: 'Source specification' },
        revisionLabel: 'A',
        state: 'RELEASED',
        releasedAt: '2026-08-04T12:00:00.000Z',
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: DIGEST,
      },
    },
    requirements: [
      {
        id: REQUIREMENT,
        sourceTag: '1.1',
        verbatimText: 'The system shall retain the source wording.',
        sourceModality: 'shall',
        locator: { page: 1, section: '1.1', additional: {} },
        parentId: null,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
        createdAt: '2026-08-04T12:00:00.000Z',
        // An undecided row is an intentional frozen status, not an invalid or
        // silently completed assessment.
        assessment: null,
      },
    ],
  };
}

describe('matrix revision contracts', () => {
  it('accepts a truthful snapshot containing an undecided requirement', () => {
    expect(MatrixRevisionSnapshotSchema.parse(snapshot()).requirements[0]?.assessment).toBeNull();
  });

  it('does not allow a caller to smuggle an unsupported completion claim into the report', () => {
    expect(MatrixRevisionSnapshotSchema.safeParse({ ...snapshot(), complete: true }).success).toBe(
      false,
    );
  });

  it('binds a revision to the exact typed snapshot and lowercase SHA-256 digest', () => {
    expect(
      MatrixRevisionSchema.safeParse({
        id: REVISION,
        organizationId: ORG,
        projectId: PROJECT,
        requirementSetId: REQUIREMENT_SET,
        sourceDocumentRevisionId: SOURCE_DOCUMENT,
        snapshotFormatVersion: MATRIX_REVISION_SNAPSHOT_FORMAT,
        snapshot: snapshot(),
        snapshotSha256: DIGEST,
        capturedByPersonId: PERSON,
        capturedAt: '2026-08-04T12:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      MatrixRevisionSchema.safeParse({
        id: REVISION,
        organizationId: ORG,
        projectId: PROJECT,
        requirementSetId: REQUIREMENT_SET,
        sourceDocumentRevisionId: SOURCE_DOCUMENT,
        snapshotFormatVersion: MATRIX_REVISION_SNAPSHOT_FORMAT,
        snapshot: snapshot(),
        snapshotSha256: DIGEST.toUpperCase(),
        capturedByPersonId: PERSON,
        capturedAt: '2026-08-04T12:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('requires both explicit matrix selectors before a freeze can begin', () => {
    expect(
      MatrixRevisionFreezeRequestSchema.safeParse({
        projectId: PROJECT,
        requirementSetId: REQUIREMENT_SET,
      }).success,
    ).toBe(true);
    expect(MatrixRevisionFreezeRequestSchema.safeParse({ projectId: PROJECT }).success).toBe(false);
  });
});
