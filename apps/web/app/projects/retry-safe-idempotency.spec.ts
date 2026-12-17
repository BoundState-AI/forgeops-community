// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  PROJECT_SETUP_PENDING_LABEL,
  rotatedSetupIdempotencyKey,
  setupFormPayloadIdentity,
  shouldRotateSetupIdempotencyKey,
} from './retry-safe-idempotency';

function programForm(name: string, idempotencyKey: string): FormData {
  const formData = new FormData();
  formData.set('name', name);
  formData.set('description', 'Fictional setup.');
  formData.set('idempotencyKey', idempotencyKey);
  return formData;
}

describe('BUILD-01 retry-safe idempotency', () => {
  it('preserves the command identity for an exact retry even if the hidden key field is replaced', () => {
    const submitted = setupFormPayloadIdentity(programForm('Synthetic program', 'first-key'));

    expect(
      shouldRotateSetupIdempotencyKey(submitted, programForm('Synthetic program', 'second-key')),
    ).toBe(false);
  });

  it('rotates after an intentional payload change and keeps the generated key contract-safe', () => {
    const submitted = setupFormPayloadIdentity(programForm('Synthetic program', 'first-key'));

    expect(
      shouldRotateSetupIdempotencyKey(submitted, programForm('Edited program', 'first-key')),
    ).toBe(true);
    expect(rotatedSetupIdempotencyKey('program', '0190f000-0000-7000-8000-000000000099')).toBe(
      'build01-program-0190f000-0000-7000-8000-000000000099',
    );
  });

  it('uses the intended Unicode pending label without mojibake', () => {
    expect(PROJECT_SETUP_PENDING_LABEL).toBe(`Saving${String.fromCodePoint(0x2026)}`);
  });
});
