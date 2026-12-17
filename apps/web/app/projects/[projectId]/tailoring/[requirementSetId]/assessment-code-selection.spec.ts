// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { TailoringAssessment, TailoringScheme } from '@forgeops/shared';

import { assessmentCodeSelectionModel } from './assessment-code-selection';

const PROJECT = '0190f000-0000-7000-8000-000000000090';
const ACTIVE_SCHEME = '0190f000-0000-7000-8000-000000000091';
const HISTORICAL_SCHEME = '0190f000-0000-7000-8000-000000000092';

function activeScheme(): TailoringScheme {
  return {
    id: ACTIVE_SCHEME,
    projectId: PROJECT,
    name: 'Current vocabulary',
    description: null,
    codes: [
      {
        id: 'SHARED-CODE',
        label: 'Current definition',
        definition: 'The active scheme uses this code identifier.',
        requiresRationale: true,
        requiresEvidence: false,
        countsAsGap: false,
        requiresExternalAcceptance: false,
        isTerminal: false,
      },
      {
        id: 'ACTIVE-ONLY',
        label: 'Active only',
        definition: 'A code that has no historical ambiguity.',
        requiresRationale: false,
        requiresEvidence: true,
        countsAsGap: false,
        requiresExternalAcceptance: false,
        isTerminal: true,
      },
    ],
  };
}

function historicalAssessment(overrides: Partial<TailoringAssessment> = {}): TailoringAssessment {
  return {
    id: '0190f000-0000-7000-8000-000000000093',
    organizationId: PROJECT,
    projectId: PROJECT,
    sourceRequirementId: '0190f000-0000-7000-8000-000000000094',
    applicability: 'APPLICABLE',
    tailoringSchemeId: HISTORICAL_SCHEME,
    code: 'SHARED-CODE',
    rationale: 'The historical code remains part of the decision record.',
    adjudicatedByPersonId: '0190f000-0000-7000-8000-000000000095',
    adjudicatedAt: '2026-08-03T00:00:00.000Z',
    supersedesAssessmentId: null,
    applicabilityRequestId: null,
    supersededAt: null,
    assistantRunId: null,
    assistantProposalId: null,
    ...overrides,
  };
}

describe('assessment code selection', () => {
  it('keeps an inactive historical code distinct from the same active code identifier', () => {
    const model = assessmentCodeSelectionModel({
      currentAssessment: historicalAssessment(),
      activeTailoringScheme: activeScheme(),
      restoredCode: 'SHARED-CODE',
      restoredTailoringSchemeId: HISTORICAL_SCHEME,
    });

    const historical = model.choices.find((choice) => choice.kind === 'HISTORICAL');
    const active = model.choices.find(
      (choice) => choice.kind === 'ACTIVE' && choice.code === 'SHARED-CODE',
    );

    expect(model.initialChoice).toBe(historical);
    expect(historical).toMatchObject({
      code: 'SHARED-CODE',
      tailoringSchemeId: HISTORICAL_SCHEME,
    });
    expect(active).toMatchObject({ code: 'SHARED-CODE', tailoringSchemeId: ACTIVE_SCHEME });
  });

  it('restores both the code and scheme from a rejected active-scheme save', () => {
    const model = assessmentCodeSelectionModel({
      currentAssessment: historicalAssessment({ code: 'HISTORICAL-ONLY' }),
      activeTailoringScheme: activeScheme(),
      restoredCode: 'ACTIVE-ONLY',
      restoredTailoringSchemeId: ACTIVE_SCHEME,
    });

    expect(model.initialChoice).toMatchObject({
      kind: 'ACTIVE',
      code: 'ACTIVE-ONLY',
      tailoringSchemeId: ACTIVE_SCHEME,
    });
  });

  it('moves a cleared code to the active vocabulary', () => {
    const model = assessmentCodeSelectionModel({
      currentAssessment: historicalAssessment(),
      activeTailoringScheme: activeScheme(),
      restoredCode: '',
      restoredTailoringSchemeId: ACTIVE_SCHEME,
    });

    expect(model.initialChoice).toMatchObject({
      kind: 'NONE',
      code: '',
      tailoringSchemeId: ACTIVE_SCHEME,
    });
  });

  it('never restores a blank code with an inactive historical scheme id', () => {
    const model = assessmentCodeSelectionModel({
      currentAssessment: historicalAssessment({ code: null }),
      activeTailoringScheme: activeScheme(),
      restoredCode: '',
      restoredTailoringSchemeId: HISTORICAL_SCHEME,
    });

    expect(model.initialChoice).toMatchObject({
      kind: 'NONE',
      code: '',
      tailoringSchemeId: ACTIVE_SCHEME,
    });
    expect(
      model.choices.some(
        (choice) => choice.code === '' && choice.tailoringSchemeId === HISTORICAL_SCHEME,
      ),
    ).toBe(false);
  });

  it('uses no scheme for a blank code when no active vocabulary exists', () => {
    const model = assessmentCodeSelectionModel({
      currentAssessment: historicalAssessment({ code: null }),
      activeTailoringScheme: null,
      restoredCode: '',
      restoredTailoringSchemeId: HISTORICAL_SCHEME,
    });

    expect(model.initialChoice).toMatchObject({
      kind: 'NONE',
      code: '',
      tailoringSchemeId: null,
    });
    expect(
      model.choices.some(
        (choice) => choice.code === '' && choice.tailoringSchemeId === HISTORICAL_SCHEME,
      ),
    ).toBe(false);
  });
});
