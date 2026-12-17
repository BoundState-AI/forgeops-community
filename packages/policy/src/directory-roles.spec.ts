// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { evaluateRoleAssignmentAuthorization } from './directory-roles';

const admin = '0190f000-0000-7000-8000-000000000036';
const other = '0190f000-0000-7000-8000-000000000021';

function assign(actorPersonId: string, targetPersonId: string, actorRoleKeys: string[] = []) {
  return evaluateRoleAssignmentAuthorization({ actorPersonId, targetPersonId, actorRoleKeys });
}

describe('audit remediation: a directory role may not be granted to oneself', () => {
  it('denies an administrator granting a role to themselves', () => {
    // A directory role is durable authority over every object in the
    // organization. An administrator who can grant one to themselves can mint
    // approval, verification or closure authority at will, which would make the
    // separation of duties enforced on work items read self-issued roles.
    expect(assign(admin, admin, ['DOCUMENT_CONTROLLER_ADMIN'])).toEqual({
      effect: 'DENY',
      reason: 'role-self-assignment',
    });
  });

  it('denies it regardless of what the actor already holds', () => {
    // Same reasoning as D-0028: an equivalence that holds now does not survive
    // the revocation of the role that made it true.
    for (const roleKeys of [
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER'],
      ['DOCUMENT_CONTROLLER_ADMIN', 'PROGRAM_PROJECT_MANAGER', 'FUNCTIONAL_MANAGER'],
    ]) {
      expect(assign(admin, admin, roleKeys), roleKeys.join('+')).toEqual({
        effect: 'DENY',
        reason: 'role-self-assignment',
      });
    }
  });

  it('allows granting a role to somebody else, which is the normal act', () => {
    expect(assign(admin, other, ['DOCUMENT_CONTROLLER_ADMIN'])).toEqual({ effect: 'ALLOW' });
  });

  it('denies malformed input and never throws', () => {
    expect(evaluateRoleAssignmentAuthorization(undefined)).toEqual({
      effect: 'DENY',
      reason: 'role-assignment-input-invalid',
    });
    expect(assign('not-a-uuid', other)).toEqual({
      effect: 'DENY',
      reason: 'role-assignment-input-invalid',
    });
  });

  it('denies with a fault reason when reading the input itself throws', () => {
    const trapped = {
      get actorPersonId(): never {
        throw new Error('adversarial getter');
      },
      targetPersonId: other,
      actorRoleKeys: [],
    };

    expect(evaluateRoleAssignmentAuthorization(trapped)).toEqual({
      effect: 'DENY',
      reason: 'role-assignment-fault',
    });
  });
});
