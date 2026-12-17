// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { MatrixRowSchema, type MatrixRow } from '@forgeops/shared';

import { isUndecided, walkthroughPosition } from './walkthrough-selection';

const ORG = '0190f000-0000-7000-8000-0000000000a0';
const PROJECT = '0190f000-0000-7000-8000-0000000000a1';
const DOCUMENT_REVISION = '0190f000-0000-7000-8000-0000000000a2';
const PERSON = '0190f000-0000-7000-8000-0000000000a3';

type RowState = 'unassessed' | 'undetermined' | 'codeless' | 'interim' | 'decided';

function requirementId(ordinal: number): string {
  return `0190f000-0000-7000-8000-0000000000${String(ordinal + 16).padStart(2, '0')}`;
}

function row(ordinal: number, state: RowState): MatrixRow {
  const id = requirementId(ordinal);
  const assessment =
    state === 'unassessed'
      ? null
      : {
          id: `0190f000-0000-7000-8000-0000000000${String(ordinal + 64).padStart(2, '0')}`,
          organizationId: ORG,
          projectId: PROJECT,
          sourceRequirementId: id,
          applicability: state === 'undetermined' ? 'UNDETERMINED' : 'APPLICABLE',
          tailoringSchemeId: null,
          code: state === 'codeless' ? null : 'CODE',
          rationale: 'A recorded human judgement.',
          adjudicatedByPersonId: PERSON,
          adjudicatedAt: '2026-08-07T10:00:00.000Z',
          supersedesAssessmentId: null,
          supersededAt: null,
        };
  const assessmentCode =
    state === 'interim' || state === 'decided' || state === 'undetermined'
      ? {
          id: 'CODE',
          label: 'Code',
          definition: 'A fixture code definition.',
          requiresRationale: false,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: state !== 'interim',
        }
      : null;

  return MatrixRowSchema.parse({
    requirement: {
      id,
      organizationId: ORG,
      documentRevisionId: DOCUMENT_REVISION,
      sourceTag: `REQ-${String(ordinal + 1)}`,
      verbatimText: 'The fixture system shall be assessed.',
      sourceModality: 'shall',
      locator: { page: null, section: null, additional: {} },
      parentId: null,
      ordinal,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-07T09:00:00.000Z',
    },
    assessment,
    assessmentCode,
    depth: 0,
  });
}

describe('tailoring walkthrough selection', () => {
  it('treats missing, undetermined, codeless, and non-terminal assessments as undecided', () => {
    expect(isUndecided(row(0, 'unassessed'))).toBe(true);
    expect(isUndecided(row(0, 'undetermined'))).toBe(true);
    expect(isUndecided(row(0, 'codeless'))).toBe(true);
    expect(isUndecided(row(0, 'interim'))).toBe(true);
    expect(isUndecided(row(0, 'decided'))).toBe(false);
  });

  it('resumes at the first undecided requirement when nothing is requested', () => {
    const rows = [row(0, 'decided'), row(1, 'unassessed'), row(2, 'unassessed')];
    const position = walkthroughPosition(rows, null);

    expect(position.current?.requirement.id).toBe(requirementId(1));
    expect(position.index).toBe(1);
    expect(position.total).toBe(3);
    expect(position.decidedCount).toBe(1);
    expect(position.previousId).toBe(requirementId(0));
    expect(position.nextId).toBe(requirementId(2));
    expect(position.nextUndecidedId).toBe(requirementId(2));
  });

  it('honours an explicitly requested requirement over the resume point', () => {
    const rows = [row(0, 'decided'), row(1, 'unassessed'), row(2, 'unassessed')];
    const position = walkthroughPosition(rows, requirementId(2));

    expect(position.current?.requirement.id).toBe(requirementId(2));
    expect(position.nextId).toBeNull();
    // The walk wraps: the next undecided after the last row is the earlier one.
    expect(position.nextUndecidedId).toBe(requirementId(1));
  });

  it('falls back to the resume point for an unknown requested id', () => {
    const rows = [row(0, 'unassessed'), row(1, 'decided')];
    const position = walkthroughPosition(rows, '0190f000-0000-7000-8000-0000000000ff');

    expect(position.current?.requirement.id).toBe(requirementId(0));
  });

  it('starts a fully decided set at the first requirement with no undecided target', () => {
    const rows = [row(0, 'decided'), row(1, 'decided')];
    const position = walkthroughPosition(rows, null);

    expect(position.current?.requirement.id).toBe(requirementId(0));
    expect(position.decidedCount).toBe(2);
    expect(position.nextUndecidedId).toBeNull();
  });

  it('handles an empty requirement set without a current position', () => {
    const position = walkthroughPosition([], null);

    expect(position.current).toBeNull();
    expect(position.total).toBe(0);
    expect(position.previousId).toBeNull();
    expect(position.nextId).toBeNull();
    expect(position.nextUndecidedId).toBeNull();
  });

  it('never offers the current requirement as its own next undecided step', () => {
    const rows = [row(0, 'unassessed')];
    const position = walkthroughPosition(rows, null);

    expect(position.current?.requirement.id).toBe(requirementId(0));
    expect(position.nextUndecidedId).toBeNull();
  });
});
