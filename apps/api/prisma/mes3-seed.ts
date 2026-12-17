// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  FakeErpWorkOrderAdapter,
  MES0_COMMIT_TIME,
  MES0_DISPLAY,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PUMP_COVER_IDS,
  MES3_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  computeMes3RevisionContentDigest,
  hashCanonicalJson,
  resolveMes4aOperationContract,
  type Mes3TravelerOperationDraft,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import {
  createEpicorShapedWorkOrderSnapshot,
  createPumpCoverTravelerDefinition,
} from '../../../packages/shared/src/mes0-fixtures';
import type { MesTravelerStore } from '../src/mes-traveler/mes-traveler.store';

export const MES3_SEED_ACTOR = Object.freeze({
  personId: '0190f0e5-0000-7000-a000-0000000000a1',
  sessionId: '0190f0e5-0000-7000-a000-0000000000a2',
});

export function buildPumpCoverMes3Operations(
  instructionDocumentId: string,
  instructionRevisionId: string,
): Mes3TravelerOperationDraft[] {
  const definition = createPumpCoverTravelerDefinition();
  return definition.operations.map((operation) => ({
    sequence: operation.sequence,
    operationKind: operation.operationKind,
    displayId: operation.displayId,
    instructionDocumentId,
    instructionRevisionId,
    mandatory: operation.mandatory,
    predecessorSequences: [...operation.predecessorSequences],
    processBaseline: operation.processBaseline,
    executionContract: resolveMes4aOperationContract({ operationKind: operation.operationKind }),
  }));
}

export async function seedMes3PumpCoverTravelerDraft(input: {
  store: MesTravelerStore;
  processBaselineId: string;
  instructionDocumentId: string;
  instructionRevisionId: string;
  actorPersonId?: string;
  actorSessionId?: string;
}): Promise<{ definitionId: string; revisionId: string; contentDigestSha256: string }> {
  const existing = await input.store.loadDefinition(
    SYNTHETIC_ORGANIZATION_ID,
    MES0_PUMP_COVER_IDS.travelerDefinition,
  );
  if (existing) {
    const revision = existing.revisions[0];
    if (!revision) {
      throw new Error('MES3 seed found traveler definition without revisions.');
    }
    return {
      definitionId: existing.definition.id,
      revisionId: revision.id,
      contentDigestSha256: revision.contentDigestSha256,
    };
  }

  const operations = buildPumpCoverMes3Operations(
    input.instructionDocumentId,
    input.instructionRevisionId,
  ).map((operation) => ({
    ...operation,
    id: uuidv7(),
  }));
  const digest = computeMes3RevisionContentDigest({
    processBaselineId: input.processBaselineId,
    operations,
  });
  if (!digest.ok) {
    throw new Error(`MES3 seed digest failed: ${digest.message}`);
  }

  const created = await input.store.createDraft({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    definitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
    revisionId: uuidv7(),
    displayId: MES0_DISPLAY.travelerDefinition,
    processFamily: 'synthetic industrial pump-cover',
    processBaselineId: input.processBaselineId,
    contentDigestSha256: digest.value,
    operations,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    actorPersonId: input.actorPersonId ?? MES3_SEED_ACTOR.personId,
    actorSessionId: input.actorSessionId ?? MES3_SEED_ACTOR.sessionId,
    idempotencyKey: 'mes3-seed-pump-cover-draft',
    requestFingerprint: hashCanonicalJson({
      displayId: MES0_DISPLAY.travelerDefinition,
      digest: digest.value,
    }),
  });

  return {
    definitionId: created.definition.id,
    revisionId: created.revision.id,
    contentDigestSha256: created.revision.contentDigestSha256,
  };
}

export function createMes3SeedErpAdapter(): FakeErpWorkOrderAdapter {
  return new FakeErpWorkOrderAdapter({
    snapshots: {
      [MES0_DISPLAY.workOrder]: createEpicorShapedWorkOrderSnapshot(),
    },
  });
}

export function observeMes3SeedWorkOrder(idempotencyKey: string) {
  const adapter = createMes3SeedErpAdapter();
  return adapter.observeWorkOrder({
    contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    adapterKind: 'ERP_WORK_ORDER',
    sourceShape: 'EPICOR_SHAPED',
    mode: 'READ_ONLY',
    correlationId: MES0_PUMP_COVER_IDS.erpCorrelation,
    idempotencyKey,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
    forgeopsCommitTime: MES0_COMMIT_TIME,
  });
}
