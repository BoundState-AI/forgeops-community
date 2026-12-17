// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { OrganizationSchema, SYNTHETIC_ORGANIZATION_ID } from './organization';

describe('organization schema', () => {
  it('accepts the obviously fictional seed organization', () => {
    const organization = OrganizationSchema.parse({
      id: SYNTHETIC_ORGANIZATION_ID,
      legalName: '  Synthetic Forgeworks Organization  ',
      displayName: '  Synthetic Forgeworks  ',
      status: 'ACTIVE',
      timezone: '  UTC  ',
      dataRetentionPolicy: { fixture: true },
      securityConfiguration: { fixture: true },
      createdAt: new Date('2026-07-23T00:00:00.000Z'),
      updatedAt: new Date('2026-07-23T00:00:00.000Z'),
    });

    expect(organization.id.at(14)).toBe('7');
    expect(organization.legalName).toBe('Synthetic Forgeworks Organization');
    expect(organization.displayName).toBe('Synthetic Forgeworks');
    expect(organization.timezone).toBe('UTC');
  });

  it('rejects a blank display name', () => {
    const result = OrganizationSchema.safeParse({
      id: SYNTHETIC_ORGANIZATION_ID,
      legalName: 'Synthetic Forgeworks Organization',
      displayName: '',
      status: 'ACTIVE',
      timezone: 'UTC',
      dataRetentionPolicy: {},
      securityConfiguration: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown status', () => {
    expect(
      OrganizationSchema.safeParse({
        id: SYNTHETIC_ORGANIZATION_ID,
        legalName: 'Synthetic Forgeworks Organization',
        displayName: 'Synthetic Forgeworks',
        status: '',
        timezone: 'UTC',
        dataRetentionPolicy: {},
        securityConfiguration: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      }).success,
    ).toBe(false);
  });

  it('rejects non-JSON configuration values', () => {
    expect(
      OrganizationSchema.safeParse({
        id: SYNTHETIC_ORGANIZATION_ID,
        legalName: 'Synthetic Forgeworks Organization',
        displayName: 'Synthetic Forgeworks',
        status: 'ACTIVE',
        timezone: 'UTC',
        dataRetentionPolicy: { invalid: undefined },
        securityConfiguration: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      }).success,
    ).toBe(false);
  });
});
