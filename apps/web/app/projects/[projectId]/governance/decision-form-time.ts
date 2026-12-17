// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { FormEvent } from 'react';

import { localCivilTimeToIsoInstant } from '../tailoring/[requirementSetId]/local-civil-time';

function input(form: HTMLFormElement, name: string): HTMLInputElement | null {
  const field = form.elements.namedItem(name);
  return field instanceof HTMLInputElement ? field : null;
}

export function prepareDecisionTimeSubmission(event: FormEvent<HTMLFormElement>): string | null {
  const form = event.currentTarget;
  const decisionDateLocal = input(form, 'decisionDateLocal');
  const decisionDate = input(form, 'decisionDate');
  const reviewDateLocal = input(form, 'reviewDateLocal');
  const reviewDate = input(form, 'reviewDate');

  if (
    decisionDateLocal === null ||
    decisionDate === null ||
    reviewDateLocal === null ||
    reviewDate === null
  ) {
    event.preventDefault();
    return 'The date fields could not be prepared. Reload and try again.';
  }

  const decisionInstant = localCivilTimeToIsoInstant(decisionDateLocal.value);
  if (decisionInstant === null) {
    event.preventDefault();
    return 'Enter a real, unambiguous local decision time.';
  }

  const reviewInstant = localCivilTimeToIsoInstant(reviewDateLocal.value);
  if (reviewDateLocal.value.trim() !== '' && reviewInstant === null) {
    event.preventDefault();
    return 'Enter a real, unambiguous local review time.';
  }

  decisionDate.value = decisionInstant;
  reviewDate.value = reviewInstant ?? '';
  return null;
}
