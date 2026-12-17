// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TailoringAssessment, TailoringScheme } from '@forgeops/shared';

export type AssessmentCodeChoiceKind = 'NONE' | 'ACTIVE' | 'HISTORICAL' | 'RESTORED';

/** A select option keeps the code and the scheme it belongs to as one value. */
export interface AssessmentCodeChoice {
  value: string;
  kind: AssessmentCodeChoiceKind;
  code: string;
  tailoringSchemeId: string | null;
  label: string;
}

export interface AssessmentCodeSelectionModel {
  choices: AssessmentCodeChoice[];
  initialChoice: AssessmentCodeChoice;
  historicalChoice: AssessmentCodeChoice | null;
}

interface AssessmentCodeSelectionInput {
  currentAssessment: TailoringAssessment | null;
  activeTailoringScheme: TailoringScheme | null;
  restoredCode: string;
  restoredTailoringSchemeId: string | null;
}

function choice(
  choices: AssessmentCodeChoice[],
  kind: AssessmentCodeChoiceKind,
  code: string,
  tailoringSchemeId: string | null,
  label: string,
): AssessmentCodeChoice {
  const next: AssessmentCodeChoice = {
    value: `${kind}-${choices.length}`,
    kind,
    code,
    tailoringSchemeId,
    label,
  };
  choices.push(next);
  return next;
}

/**
 * Code identifiers are scheme-local. Model the select as a choice of the code
 * and its governing scheme, rather than trying to infer a scheme from a code
 * string after a person has changed the field.
 */
export function assessmentCodeSelectionModel({
  currentAssessment,
  activeTailoringScheme,
  restoredCode,
  restoredTailoringSchemeId,
}: AssessmentCodeSelectionInput): AssessmentCodeSelectionModel {
  const choices: AssessmentCodeChoice[] = [];
  const activeCodeDefinitions = activeTailoringScheme?.codes ?? [];
  const noCodeChoice = choice(
    choices,
    'NONE',
    '',
    // Clearing a code is a new manual decision. It may carry the active
    // vocabulary for context, but must never resubmit a historical scheme id
    // merely because the current assessment was recorded under it.
    activeTailoringScheme?.id ?? null,
    'No tailoring code',
  );

  for (const definition of activeCodeDefinitions) {
    choice(
      choices,
      'ACTIVE',
      definition.id,
      activeTailoringScheme?.id ?? null,
      `${definition.id} — ${definition.label}`,
    );
  }

  const historicalCode = currentAssessment?.code ?? null;
  const historicalSchemeId = currentAssessment?.tailoringSchemeId ?? null;
  const activeDefinesHistoricalPair =
    historicalSchemeId === activeTailoringScheme?.id &&
    historicalCode !== null &&
    activeCodeDefinitions.some((definition) => definition.id === historicalCode);
  const historicalChoice =
    historicalCode !== null && !activeDefinesHistoricalPair
      ? choice(
          choices,
          'HISTORICAL',
          historicalCode,
          historicalSchemeId,
          `${historicalCode} — recorded historical code`,
        )
      : null;

  // A blank code is never restored with a historical scheme id. It is a new
  // manual no-code decision, so select the active vocabulary (or no scheme)
  // directly and do not leave an inactive fallback option in the select.
  let initialChoice = noCodeChoice;

  if (restoredCode !== '') {
    const restoredChoice = choices.find(
      (candidate) =>
        candidate.code === restoredCode &&
        candidate.tailoringSchemeId === restoredTailoringSchemeId,
    );

    if (restoredChoice) {
      initialChoice = restoredChoice;
    } else {
      // Preserve a valid-but-now-unavailable code so the person sees exactly
      // what the server rejected and can deliberately replace it.
      initialChoice = choice(
        choices,
        'RESTORED',
        restoredCode,
        restoredTailoringSchemeId,
        `${restoredCode} — retained from rejected save`,
      );
    }
  }

  return { choices, initialChoice, historicalChoice };
}
