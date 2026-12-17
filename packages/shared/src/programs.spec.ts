// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { INITIAL_ROLE_DEFINITIONS, SYNTHETIC_ROLE_PEOPLE } from './directory';
import {
  ProgramCreateRequestSchema,
  ProgramMutationIdempotencyKeySchema,
  ProgramPortfolioSchema,
  ProgramSetupPortfolioSchema,
  ProjectCreateRequestSchema,
  ProjectMembershipCreateRequestSchema,
  ProjectMembershipSchema,
  ProjectSchema,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_PROJECT_ID,
} from './programs';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const timestamps = {
  createdAt: '2026-07-24T12:00:00.000Z',
  updatedAt: '2026-07-24T12:00:00.000Z',
};

const validProject = {
  id: SYNTHETIC_PROJECT_ID,
  organizationId,
  programId: SYNTHETIC_PROGRAM_ID,
  name: 'Synthetic Pilot Project',
  description: 'A pilot-shaped synthetic project.',
  status: 'ACTIVE',
  leadPersonId: null,
  ...timestamps,
};

describe('shared program contracts', () => {
  it('accepts a portfolio of programs with nested projects', () => {
    const portfolio = ProgramPortfolioSchema.parse({
      programs: [
        {
          id: SYNTHETIC_PROGRAM_ID,
          organizationId,
          name: 'Synthetic Forgeworks Program',
          description: 'A synthetic program envelope.',
          status: 'ACTIVE',
          projects: [validProject],
          ...timestamps,
        },
      ],
    });

    expect(portfolio.programs[0]?.projects[0]?.id).toBe(SYNTHETIC_PROJECT_ID);
  });

  it('rejects blank names and unknown statuses', () => {
    expect(ProjectSchema.safeParse({ ...validProject, name: ' ' }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...validProject, status: 'PAUSED' }).success).toBe(false);
  });

  it('accepts strict creation contracts with explicit unknown project context', () => {
    expect(
      ProgramCreateRequestSchema.parse({
        name: 'Synthetic program',
        description: 'An obviously fictional program.',
      }),
    ).toEqual({
      name: 'Synthetic program',
      description: 'An obviously fictional program.',
    });

    expect(
      ProjectCreateRequestSchema.parse({
        name: 'Synthetic project',
        description: 'An obviously fictional project.',
        leadPersonId: null,
        customerReference: null,
        contractReference: null,
        governanceClassification: 'UNKNOWN',
      }),
    ).toMatchObject({
      customerReference: null,
      contractReference: null,
      governanceClassification: 'UNKNOWN',
    });

    expect(
      ProjectCreateRequestSchema.safeParse({
        name: 'Synthetic project',
        description: 'An obviously fictional project.',
        leadPersonId: null,
        customerReference: null,
        contractReference: null,
        governanceClassification: 'SECRET',
      }).success,
    ).toBe(false);
    expect(
      ProgramCreateRequestSchema.safeParse({
        name: 'Synthetic program',
        description: 'An obviously fictional program.',
        organizationId,
      }).success,
    ).toBe(false);
  });

  it('uses existing person and role identifiers for project membership', () => {
    const membership = ProjectMembershipSchema.parse({
      id: '0190f000-0000-7000-8000-000000000091',
      organizationId,
      projectId: SYNTHETIC_PROJECT_ID,
      personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      roleId: '0190f000-0000-7000-8000-000000000030',
      assignedByPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
      assignedAt: timestamps.createdAt,
    });

    expect(
      ProjectMembershipCreateRequestSchema.parse({
        personId: membership.personId,
        roleId: membership.roleId,
      }),
    ).toEqual({ personId: membership.personId, roleId: membership.roleId });
    expect(
      ProjectMembershipCreateRequestSchema.safeParse({
        personId: membership.personId,
        roleId: membership.roleId,
        roleKey: 'EXECUTIVE',
      }).success,
    ).toBe(false);
  });

  it('projects governed setup and membership as a strict shared read model', () => {
    const result = ProgramSetupPortfolioSchema.parse({
      programs: [
        {
          id: SYNTHETIC_PROGRAM_ID,
          organizationId,
          name: 'Synthetic Forgeworks Program',
          description: 'A synthetic program envelope.',
          status: 'ACTIVE',
          projects: [
            {
              ...validProject,
              customerReference: 'SYNTHETIC-CUSTOMER',
              contractReference: null,
              governanceClassification: 'SYNTHETIC',
              memberships: [],
            },
          ],
          ...timestamps,
        },
      ],
    });

    expect(result.programs[0]?.projects[0]).toMatchObject({
      customerReference: 'SYNTHETIC-CUSTOMER',
      contractReference: null,
      governanceClassification: 'SYNTHETIC',
      memberships: [],
    });
  });

  it('constrains mutation idempotency keys', () => {
    expect(ProgramMutationIdempotencyKeySchema.safeParse('build01:program:1234').success).toBe(
      true,
    );
    expect(ProgramMutationIdempotencyKeySchema.safeParse('short').success).toBe(false);
    expect(ProgramMutationIdempotencyKeySchema.safeParse('bad key with spaces').success).toBe(
      false,
    );
  });

  it('covers every initial role with a distinct synthetic person', () => {
    const roleKeys = INITIAL_ROLE_DEFINITIONS.map(({ key }) => key);
    const people = roleKeys.map((key) => SYNTHETIC_ROLE_PEOPLE[key]);
    const uniquePersonIds = new Set(people.map(({ personId }) => personId));
    const uniqueEmails = new Set(people.map(({ email }) => email));

    expect(people).toHaveLength(8);
    expect(uniquePersonIds.size).toBe(8);
    expect(uniqueEmails.size).toBe(8);

    for (const person of people) {
      expect(person.email.endsWith('@synthetic.invalid')).toBe(true);
      expect(person.title.startsWith('Synthetic')).toBe(true);
    }
  });
});
