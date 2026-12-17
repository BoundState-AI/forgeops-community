// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Raising the per-organization work-item sequence above a floor.
 *
 * Extracted from the seed so a regression test can drive it directly. The
 * original seed used `update: {}`, which left an existing counter untouched:
 * on a database that already held work items, the seed inserted sequence
 * numbers 1..n while the counter still read less, and the next application
 * create collided on (organization_id, sequence_number). A test that merely
 * inspects the database after a normal seed cannot catch that regression,
 * because ordinary creates have already pushed the counter up.
 *
 * GREATEST rather than assignment: the counter must be able to move forward
 * and never backwards, or re-running the seed on a busy database would hand
 * out identifiers that already exist.
 */
export interface SequenceClient {
  $executeRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}

export async function raiseWorkItemSequence(
  prisma: SequenceClient,
  organizationId: string,
  atLeast: number,
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE work_item_sequences
       SET next_value = GREATEST(next_value, ${atLeast})
     WHERE organization_id = ${organizationId}::uuid
  `;
}
