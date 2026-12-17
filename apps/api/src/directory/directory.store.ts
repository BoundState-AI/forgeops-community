// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { DirectorySnapshot, RoleAssignment, RoleAssignmentRequest } from '@forgeops/shared';

export const DIRECTORY_STORE = Symbol('DIRECTORY_STORE');

export interface AssignRoleInput extends RoleAssignmentRequest {
  organizationId: string;
  assignedByPersonId: string;
  actorSessionId: string | null;
}

export interface DirectoryStore {
  snapshot(organizationId: string): Promise<DirectorySnapshot>;
  peopleByIds(
    organizationId: string,
    personIds: readonly string[],
  ): Promise<Array<{ id: string; displayName: string }>>;
  assignRole(input: AssignRoleInput): Promise<RoleAssignment | null>;
  /**
   * The subset of the given person ids that exist within this organization.
   * Used to reject cross-tenant person references before they are persisted
   * (invariant 5); never returns ids from another organization.
   */
  personIdsInOrganization(
    organizationId: string,
    personIds: readonly string[],
  ): Promise<ReadonlySet<string>>;
}
