// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { FormEvent } from 'react';

import { localCivilTimeToIsoInstant } from '../tailoring/[requirementSetId]/local-civil-time';

function input(form: HTMLFormElement, name: string): HTMLInputElement | null {
  const field = form.elements.namedItem(name);
  return field instanceof HTMLInputElement ? field : null;
}

export function prepareRiskTimeSubmission(event: FormEvent<HTMLFormElement>): string | null {
  const form = event.currentTarget;
  const reviewDateLocal = input(form, 'reviewDateLocal');
  const reviewDate = input(form, 'reviewDate');

  if (reviewDateLocal === null || reviewDate === null) {
    event.preventDefault();
    return 'The review date field could not be prepared. Reload and try again.';
  }

  const reviewInstant = localCivilTimeToIsoInstant(reviewDateLocal.value);
  if (reviewDateLocal.value.trim() !== '' && reviewInstant === null) {
    event.preventDefault();
    return 'Enter a real, unambiguous local review time.';
  }

  reviewDate.value = reviewInstant ?? '';
  return null;
}
