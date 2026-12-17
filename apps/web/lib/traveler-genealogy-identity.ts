// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Mes5Identity } from '@forgeops/shared';

type IdentityBinding = Pick<
  Mes5Identity,
  | 'id'
  | 'organizationId'
  | 'projectId'
  | 'identityKind'
  | 'travelerInstanceId'
  | 'serializedUnitIdentityId'
>;

/** Inputs come from authenticated server reads; this does not authorize the mutation. */
export function resolveTravelerGenealogyIdentity(input: {
  readonly organizationId: string;
  readonly projectId: string;
  readonly travelerInstanceId: string;
  readonly serializedUnitIdentityId: string;
  readonly identities: readonly IdentityBinding[];
}): string {
  const matches = input.identities.filter(
    (identity) =>
      identity.identityKind === 'SERIALIZED_UNIT' &&
      identity.organizationId === input.organizationId &&
      identity.projectId === input.projectId &&
      identity.travelerInstanceId === input.travelerInstanceId &&
      identity.serializedUnitIdentityId === input.serializedUnitIdentityId,
  );
  if (matches.length !== 1) {
    throw new Error(
      'The traveler must have exactly one scoped MES5 serialized-unit identity before genealogy can be recorded.',
    );
  }
  return matches[0]!.id;
}
