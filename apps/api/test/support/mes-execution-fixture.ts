// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Test-only MES execution fixture isolation.
 *
 * Each database-backed execution spec receives a distinct traveler, serialized
 * unit, ERP observation, and association so append-only operations from one
 * spec cannot change the initial state observed by another spec.
 */

import {
  FakeErpWorkOrderAdapter,
  MES0_COMMIT_TIME,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES3_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  hashCanonicalJson,
  type Mes3TravelerInstance,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { createEpicorShapedWorkOrderSnapshot } from '../../../../packages/shared/src/mes0-fixtures';
import type { MesTravelerStore } from '../../src/mes-traveler/mes-traveler.store';

export async function createIsolatedExecutionTraveler(input: {
  store: MesTravelerStore;
  revisionId: string;
  actorPersonId: string;
  actorSessionId: string;
  marker: string;
}): Promise<Mes3TravelerInstance> {
  const instanceId = uuidv7();
  const bindingId = uuidv7();
  const serializedUnitIdentityId = uuidv7();
  const idempotencyRoot = `mes-execution-fixture-${input.marker}`;
  const instance = await input.store.instantiate({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    revisionId: input.revisionId,
    instanceId,
    bindingId,
    displayId: `TRV-SYN-${input.marker}`,
    cardinality: 'SERIALIZED_UNIT',
    serializedUnitIdentityId,
    serializedUnitDisplayId: `UNIT-SYN-${input.marker}`,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    actorPersonId: input.actorPersonId,
    actorSessionId: input.actorSessionId,
    idempotencyKey: `${idempotencyRoot}-instance`,
    requestFingerprint: hashCanonicalJson({
      revisionId: input.revisionId,
      instanceId,
      serializedUnitIdentityId,
    }),
  });
  if (!instance) throw new Error('Failed to create an isolated MES execution traveler.');

  const externalWorkOrderId = `WO-SYN-${input.marker}`;
  const adapter = new FakeErpWorkOrderAdapter({
    snapshots: {
      [externalWorkOrderId]: {
        ...createEpicorShapedWorkOrderSnapshot(),
        externalWorkOrderId,
        partDisplayId: instance.serializedUnitDisplayId,
      },
    },
  });
  const adapterObservation = adapter.observeWorkOrder({
    contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    adapterKind: 'ERP_WORK_ORDER',
    sourceShape: 'EPICOR_SHAPED',
    mode: 'READ_ONLY',
    correlationId: uuidv7(),
    idempotencyKey: `${idempotencyRoot}-adapter`,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    expectedExternalWorkOrderId: externalWorkOrderId,
    forgeopsCommitTime: MES0_COMMIT_TIME,
  });
  const forgeopsCommitTime = MES0_COMMIT_TIME;
  const observationId = uuidv7();
  const observation = await input.store.observeErp({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    instanceId,
    observationId,
    adapterContractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    sourceShape: adapterObservation.sourceShape,
    sourceSystem: 'SYNTHETIC_FAKE_ERP',
    externalWorkOrderId: adapterObservation.externalWorkOrderId,
    expectedObservedRevision: adapterObservation.observedRevision,
    observedRevision: adapterObservation.observedRevision,
    observedStatus: adapterObservation.observedStatus,
    observedPartDisplayId: adapterObservation.partDisplayId,
    observedQuantity: adapterObservation.quantity,
    observedQuantityUnit: adapterObservation.quantityUnit,
    observationTime: adapterObservation.observationTime.value,
    observationTimeSource: adapterObservation.observationTime.source,
    forgeopsCommittedAt: forgeopsCommitTime,
    synchronizationStatus: 'CURRENT',
    adapterStatus: adapterObservation.status,
    snapshotDigestSha256: adapterObservation.snapshotDigestSha256,
    correlationId: adapterObservation.correlationId,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    actorPersonId: input.actorPersonId,
    actorSessionId: input.actorSessionId,
    idempotencyKey: `${idempotencyRoot}-observation`,
    requestFingerprint: hashCanonicalJson({ instanceId, adapterObservation }),
  });
  if (!observation) throw new Error('Failed to persist the isolated ERP observation.');

  const association = await input.store.associateErpObservation({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    instanceId,
    observationId,
    associationId: uuidv7(),
    expectedExternalWorkOrderId: observation.externalWorkOrderId,
    expectedObservedRevision: observation.observedRevision,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    actorPersonId: input.actorPersonId,
    actorSessionId: input.actorSessionId,
    idempotencyKey: `${idempotencyRoot}-association`,
    requestFingerprint: hashCanonicalJson({ instanceId, observationId }),
  });
  if (!association) throw new Error('Failed to associate the isolated ERP observation.');

  return instance;
}
