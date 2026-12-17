// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  EndpointRevisionRef,
  Relationship,
  RelationshipEndpoint,
  RelationshipStateEvent,
  RelationshipListItem,
  RelationshipTypeKey,
} from '@forgeops/shared';

import type { Prisma } from '../infrastructure/database/prisma.service';

export const RELATIONSHIPS_STORE = Symbol('RELATIONSHIPS_STORE');

export type PrismaTx = Prisma.TransactionClient;

export interface RelationshipsStore {
  create(data: {
    organizationId: string;
    type: RelationshipTypeKey;
    source: RelationshipEndpoint;
    target: RelationshipEndpoint;
    createdByPersonId: string;
    actorSessionId: string | null;
    validFrom: Date;
    validTo?: Date | null;
    confidence?: number | null;
    sourceRationale?: string | null;
    originatingAiExecutionRecordId?: string | null;
    originatingAiProposalId?: string | null;
  }): Promise<Relationship>;

  list(
    organizationId: string,
    filters?: {
      endpointIds?: readonly string[];
      types?: readonly RelationshipTypeKey[];
      limit?: number;
    },
  ): Promise<RelationshipListItem[]>;

  retire(params: {
    organizationId: string;
    relationshipId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    rationale: string;
    effectiveAt: Date;
  }): Promise<RelationshipStateEvent | null>;

  findById(organizationId: string, id: string): Promise<Relationship | null>;

  /**
   * Compute pin delta for a stored endpoint against the live revision head.
   * Returns null when no revision pin is present or object type does not require it.
   */
  computePinDelta(params: {
    organizationId: string;
    objectType: RelationshipEndpoint['objectType'];
    objectId: string;
    storedRevision: EndpointRevisionRef | null;
  }): Promise<{ expected: EndpointRevisionRef; current: EndpointRevisionRef | null } | null>;
}
