// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export type ProjectSetupMutationKind = 'program' | 'project' | 'membership';

export const PROJECT_SETUP_PENDING_LABEL = 'Saving…';

export function setupFormPayloadIdentity(formData: FormData): string {
  return JSON.stringify(
    [...formData.entries()]
      .filter(([name]) => name !== 'idempotencyKey')
      .map(([name, value]) => [name, typeof value === 'string' ? value : value.name] as const)
      .sort(([leftName, leftValue], [rightName, rightValue]) =>
        `${leftName}:${leftValue}`.localeCompare(`${rightName}:${rightValue}`),
      ),
  );
}

export function shouldRotateSetupIdempotencyKey(
  lastSubmittedPayload: string | null,
  currentFormData: FormData,
): boolean {
  return (
    lastSubmittedPayload !== null &&
    lastSubmittedPayload !== setupFormPayloadIdentity(currentFormData)
  );
}

export function rotatedSetupIdempotencyKey(
  kind: ProjectSetupMutationKind,
  randomId: string,
): string {
  return `build01-${kind}-${randomId}`;
}
