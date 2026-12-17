// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { evaluateRoleAssignmentAuthorization } from '@forgeops/policy';
import {
  TRACE_LIMITS,
  type AuthenticatedPrincipal,
  type DirectorySnapshot,
  type RoleAssignment,
  type RoleAssignmentRequest,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { DIRECTORY_STORE, type DirectoryStore } from './directory.store';

@Injectable()
export class DirectoryService {
  constructor(
    @Inject(DIRECTORY_STORE)
    private readonly store: DirectoryStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async snapshot(principal: AuthenticatedPrincipal): Promise<DirectorySnapshot> {
    this.policy.authorize({
      principal,
      action: 'directory.snapshot.read',
      resource: {
        organizationId: principal.organizationId,
      },
    });

    return this.store.snapshot(principal.organizationId);
  }

  async peopleByIds(
    principal: AuthenticatedPrincipal,
    personIds: readonly string[],
  ): Promise<Array<{ id: string; displayName: string }>> {
    this.policy.authorize({
      principal,
      action: 'directory.snapshot.read',
      resource: { organizationId: principal.organizationId },
    });
    const distinctPersonIds = [...new Set(personIds)];
    if (distinctPersonIds.length > TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `Directory bulk reads accept at most ${TRACE_LIMITS.MAX_BULK_ENDPOINTS} person IDs.`,
      );
    }
    if (distinctPersonIds.length === 0) return [];
    return this.store.peopleByIds(principal.organizationId, distinctPersonIds);
  }

  async assignRole(
    principal: AuthenticatedPrincipal,
    request: RoleAssignmentRequest,
  ): Promise<RoleAssignment> {
    this.policy.authorize({
      principal,
      action: 'directory.role_assignment.assign',
      resource: {
        organizationId: principal.organizationId,
      },
    });

    // The coarse check above says this principal may use the endpoint. It cannot
    // see who receives the role, which is the part that matters: a directory
    // role is durable authority over every object in the organization, so an
    // administrator able to grant one to itself can mint any authority the
    // platform has — and the separation of duties enforced on work items would
    // be reading roles that were self-issued.
    const assignmentDecision = evaluateRoleAssignmentAuthorization({
      actorPersonId: principal.personId,
      targetPersonId: request.personId,
      actorRoleKeys: principal.roleKeys,
    });

    if (assignmentDecision.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'ASSIGNMENT_NOT_AUTHORIZED',
        'You may not grant a directory role to yourself; another administrator must grant it.',
        { reason: assignmentDecision.reason },
      );
    }

    const assignment = await this.store.assignRole({
      organizationId: principal.organizationId,
      assignedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      ...request,
    });

    if (!assignment) {
      throw new NotFoundException('The person or role is unavailable.');
    }

    return assignment;
  }

  /**
   * Referential integrity check for callers in other modules (e.g. the work
   * service validating party assignments). Rejects if any id does not belong
   * to the organization, so a cross-tenant person reference can never be
   * persisted (invariant 5). Tenant-safe: a foreign id reports as unavailable
   * rather than confirming it exists elsewhere. No policy check — this admits
   * no data, it only validates references the caller already has.
   */
  async assertPeopleInOrganization(
    organizationId: string,
    personIds: readonly string[],
  ): Promise<void> {
    const distinct = [...new Set(personIds)];

    if (distinct.length === 0) {
      return;
    }

    const present = await this.store.personIdsInOrganization(organizationId, distinct);
    const missing = distinct.filter((id) => !present.has(id));

    if (missing.length > 0) {
      throw new ForgeOpsError('NOT_FOUND', 'One or more referenced people are unavailable.', {
        missing,
      });
    }
  }
}
