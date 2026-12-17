// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  DirectorySnapshotSchema,
  INITIAL_ROLE_DEFINITIONS,
  PersonSchema,
  RoleAssignmentRequestSchema,
  RoleKeySchema,
  SiteSchema,
  SYNTHETIC_ADMIN_PERSON_ID,
  SYNTHETIC_SITE_ID,
} from './directory';
import { SYNTHETIC_ORGANIZATION_ID } from './organization';

const timestamp = '2026-07-24T00:00:00.000Z';

describe('directory contracts', () => {
  it('accepts a synthetic site and normalizes its name', () => {
    const result = SiteSchema.parse({
      id: SYNTHETIC_SITE_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      name: '  Synthetic North Works  ',
      address: { fixture: true },
      timezone: 'UTC',
      operatingCalendar: { fixture: true },
      securityClassification: 'SYNTHETIC',
      status: 'ACTIVE',
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    expect(result.name).toBe('Synthetic North Works');
  });

  it('rejects malformed role keys and role assignments', () => {
    expect(RoleKeySchema.safeParse('document admin').success).toBe(false);
    expect(
      RoleAssignmentRequestSchema.safeParse({
        personId: SYNTHETIC_ADMIN_PERSON_ID,
        roleId: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });

  it('accepts an active synthetic person without export eligibility', () => {
    const person = PersonSchema.parse({
      id: SYNTHETIC_ADMIN_PERSON_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      title: 'Synthetic administrator',
      department: 'Synthetic operations',
      managerPersonId: null,
      siteId: SYNTHETIC_SITE_ID,
      status: 'ACTIVE',
      skillsAndQualifications: { fixture: true },
      availabilityRules: { fixture: true },
      exportControlEligibility: null,
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    expect(person.exportControlEligibility).toBeNull();
  });

  it('defines all eight initial specification roles with unique keys', () => {
    const keys = INITIAL_ROLE_DEFINITIONS.map(({ key }) => key);

    expect(keys).toHaveLength(8);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('rejects a directory snapshot containing an invalid record', () => {
    expect(
      DirectorySnapshotSchema.safeParse({
        sites: [],
        people: [],
        roles: [{ key: 'ENGINEER' }],
      }).success,
    ).toBe(false);
  });
});
