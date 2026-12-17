// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { resolveLoginDestination } from './login-destination';

describe('login destination', () => {
  it('preserves an internal cockpit route and its query', () => {
    expect(resolveLoginDestination('/command?tile=blocked')).toBe('/command?tile=blocked');
  });

  it('uses only the first search-parameter value', () => {
    expect(resolveLoginDestination(['/travelers', '/directory'])).toBe('/travelers');
  });

  it('opens the React Command cockpit after a direct login', () => {
    expect(resolveLoginDestination(undefined)).toBe('/command');
  });

  it('preserves an explicit identity-directory workflow', () => {
    expect(resolveLoginDestination('/directory')).toBe('/directory');
  });

  it.each([
    'https://example.com',
    '//example.com/path',
    '/\\example.com/path',
    '/login',
    '/command\nSet-Cookie: bad=true',
  ])('fails closed to Command for %s', (candidate) => {
    expect(resolveLoginDestination(candidate)).toBe('/command');
  });
});
