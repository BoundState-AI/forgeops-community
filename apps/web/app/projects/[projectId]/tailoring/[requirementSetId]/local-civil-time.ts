// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * `datetime-local` deliberately contains no offset. This conversion therefore
 * belongs in the browser, where the person selected the local civil time, not
 * in a server action whose timezone may be unrelated to that person.
 *
 * `null` means either an empty optional field or a value that is not a real
 * local date/time. Callers distinguish those cases from the original input.
 */
const localDateTimePattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const hourMilliseconds = 60 * 60 * 1_000;

interface LocalCivilTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

function pad(value: number, length = 2): string {
  return value.toString().padStart(length, '0');
}

function matchesLocalCivilTime(instant: Date, parts: LocalCivilTimeParts): boolean {
  return (
    instant.getFullYear() === parts.year &&
    instant.getMonth() === parts.month - 1 &&
    instant.getDate() === parts.day &&
    instant.getHours() === parts.hour &&
    instant.getMinutes() === parts.minute &&
    instant.getSeconds() === parts.second &&
    instant.getMilliseconds() === parts.millisecond
  );
}

function localCivilTimeAsUtcEpoch(parts: LocalCivilTimeParts): number {
  const reference = new Date(0);

  reference.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  reference.setUTCHours(parts.hour, parts.minute, parts.second, parts.millisecond);

  return reference.getTime();
}

/**
 * A fall-back transition has two real instants with the same browser-local
 * fields. Search the offsets around this date and reject when more than one
 * offset yields the submitted civil time. The 36-hour span covers ordinary,
 * fractional-hour, and whole-day offset transitions without relying on a
 * particular region's DST rule.
 */
function isAmbiguousLocalCivilTime(instant: Date, parts: LocalCivilTimeParts): boolean {
  const nearbyOffsets = new Set<number>();

  for (let hours = -36; hours <= 36; hours += 1) {
    nearbyOffsets.add(new Date(instant.getTime() + hours * hourMilliseconds).getTimezoneOffset());
  }

  const localEpoch = localCivilTimeAsUtcEpoch(parts);
  const matchingInstants = new Set<number>();

  for (const offset of nearbyOffsets) {
    const candidate = new Date(localEpoch + offset * 60 * 1_000);

    if (matchesLocalCivilTime(candidate, parts)) {
      matchingInstants.add(candidate.getTime());
    }
  }

  return matchingInstants.size > 1;
}

/** Converts a browser-local civil time into an explicit UTC ISO instant. */
export function localCivilTimeToIsoInstant(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed === '') {
    return null;
  }

  const matched = localDateTimePattern.exec(trimmed);

  if (!matched) {
    return null;
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '0', fraction = ''] =
    matched;
  const parts: LocalCivilTimeParts = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: Number(hourText),
    minute: Number(minuteText),
    second: Number(secondText),
    millisecond: Number(`${fraction}000`.slice(0, 3)),
  };
  const instant = new Date(0);

  // `new Date(year, ...)` silently treats years below 100 as 19xx. Setting
  // fields avoids that legacy behavior and lets the browser use its local zone.
  instant.setFullYear(parts.year, parts.month - 1, parts.day);
  instant.setHours(parts.hour, parts.minute, parts.second, parts.millisecond);

  // Reject invalid calendar values and spring-forward times that the browser
  // normalizes into another civil time instead of silently changing evidence.
  if (!matchesLocalCivilTime(instant, parts) || isAmbiguousLocalCivilTime(instant, parts)) {
    return null;
  }

  return instant.toISOString();
}

/** Formats an already-unambiguous instant for a `datetime-local` field. */
export function isoInstantToLocalCivilTime(value: string): string {
  if (!value.endsWith('Z')) {
    return '';
  }

  const instant = new Date(value);

  if (Number.isNaN(instant.getTime())) {
    return '';
  }

  return `${pad(instant.getFullYear(), 4)}-${pad(instant.getMonth() + 1)}-${pad(
    instant.getDate(),
  )}T${pad(instant.getHours())}:${pad(instant.getMinutes())}:${pad(instant.getSeconds())}.${pad(
    instant.getMilliseconds(),
    3,
  )}`;
}
