// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { isoInstantToLocalCivilTime, localCivilTimeToIsoInstant } from './local-civil-time';

describe('local civil time conversion', () => {
  it('converts a browser-local datetime value to an explicit UTC instant', () => {
    const local = '2026-08-03T12:30';
    const converted = localCivilTimeToIsoInstant(local);

    expect(converted).toBe(new Date(local).toISOString());
    expect(converted).toMatch(/Z$/);
    expect(converted).not.toBe(local);
  });

  it('does not normalize an invalid local civil time into a different instant', () => {
    expect(localCivilTimeToIsoInstant('2026-02-30T12:30')).toBeNull();
    expect(localCivilTimeToIsoInstant('not-a-datetime')).toBeNull();
    expect(localCivilTimeToIsoInstant('')).toBeNull();
  });

  it('refuses a DST fall-back time that has two possible UTC instants', () => {
    const originalTimezone = process.env['TZ'];

    process.env['TZ'] = 'America/New_York';

    try {
      expect(localCivilTimeToIsoInstant('2026-11-01T01:30')).toBeNull();
      expect(localCivilTimeToIsoInstant('2026-11-01T02:30')).toBe('2026-11-01T07:30:00.000Z');

      // Lord Howe's fall-back is 30 minutes rather than the common one hour.
      process.env['TZ'] = 'Australia/Lord_Howe';
      expect(localCivilTimeToIsoInstant('2026-04-05T01:45')).toBeNull();
      expect(localCivilTimeToIsoInstant('2026-04-05T02:15')).toBe('2026-04-04T15:45:00.000Z');
    } finally {
      if (originalTimezone === undefined) {
        delete process.env['TZ'];
      } else {
        process.env['TZ'] = originalTimezone;
      }
    }
  });

  it('renders a saved ISO instant back into a browser-local datetime value', () => {
    const instant = '2026-08-03T17:30:00.000Z';
    const local = isoInstantToLocalCivilTime(instant);

    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(localCivilTimeToIsoInstant(local)).toBe(instant);
  });
});
