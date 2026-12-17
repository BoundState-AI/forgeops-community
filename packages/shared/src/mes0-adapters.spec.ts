// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  FORBIDDEN_ERP_OPERATIONS,
  FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  applyMes0Event,
  createEmptyMes0World,
  isForbiddenErpOperation,
  isForbiddenProcessControllerOperation,
  refuseErpMutation,
  refuseProcessControllerMutation,
} from './mes0';
import {
  FakeErpWorkOrderAdapter,
  FakeProcessControllerAdapter,
  PROCESS_CONTROLLER_REQUEST_FIELDS,
  PROCESS_CONTROLLER_RESPONSE_FIELDS,
  ProcessControllerImportRequestSchema,
  ProcessControllerImportResponseSchema,
  assertAdapterFieldCatalog,
  erpWorkOrderRequestFieldNames,
  erpWorkOrderResponseFieldNames,
  listForbiddenAdapterOperations,
  processControllerRequestFieldNames,
  processControllerResponseFieldNames,
  toAdapterObservation,
} from './mes0-adapters';
import {
  MES0_COMMIT_TIME,
  MES0_DISPLAY,
  MES0_FOREIGN_ORGANIZATION_ID,
  MES0_PUMP_COVER_IDS,
  MES0_SKEWED_SAMPLE_TIME,
  createEpicorShapedWorkOrderSnapshot,
  createErpWorkOrderObserveRequest,
  createProcessControllerImportRequest,
  createSprayManagerShapedSnapshot,
} from './mes0-fixtures';
import { SYNTHETIC_ORGANIZATION_ID } from './organization';
import { SYNTHETIC_PROJECT_ID } from './programs';

describe('MES0: stale and malformed adapter responses fail closed', () => {
  it('classifies unavailable, malformed, stale, and unbound controller snapshots', () => {
    const snapshot = createSprayManagerShapedSnapshot();
    const request = createProcessControllerImportRequest();
    const unavailable = new FakeProcessControllerAdapter({
      scripts: { [MES0_DISPLAY.run]: { type: 'UNAVAILABLE' } },
    });
    expect(unavailable.importRunSnapshot(request).status).toBe('UNAVAILABLE');

    const malformed = new FakeProcessControllerAdapter({
      snapshots: { [MES0_DISPLAY.run]: snapshot },
      scripts: { [MES0_DISPLAY.run]: { type: 'MALFORMED' } },
    });
    expect(malformed.importRunSnapshot(request).status).toBe('MALFORMED');

    const stale = new FakeProcessControllerAdapter({
      snapshots: {
        [MES0_DISPLAY.run]: { ...snapshot, sampleTime: MES0_SKEWED_SAMPLE_TIME },
      },
    });
    expect(stale.importRunSnapshot(request).status).toBe('STALE');

    const unbound = new FakeProcessControllerAdapter({
      snapshots: {
        [MES0_DISPLAY.run]: { ...snapshot, organizationId: MES0_FOREIGN_ORGANIZATION_ID },
      },
    });
    expect(unbound.importRunSnapshot(request).status).toBe('UNBOUND');

    const ok = new FakeProcessControllerAdapter({
      snapshots: { [MES0_DISPLAY.run]: snapshot },
    });
    const first = ok.importRunSnapshot(request);
    const second = ok.importRunSnapshot(request);
    expect(first.status).toBe('OK');
    expect(second.snapshotDigestSha256).toBe(first.snapshotDigestSha256);
    expect(ok.mode).toBe('READ_ONLY');
    expect(ok.adapterKind).toBe('PROCESS_CONTROLLER');
  });

  it('does not let a failed controller observation satisfy a MES0 gate', () => {
    const world = createEmptyMes0World(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID);
    const applied = applyMes0Event(world, {
      kind: 'RECORD_ADAPTER_OBSERVATION',
      observation: {
        kind: 'MES0_ADAPTER_OBSERVATION',
        adapterKind: 'PROCESS_CONTROLLER',
        contractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
        sourceShape: 'SPRAYMANAGER_SHAPED',
        mode: 'READ_ONLY',
        correlationId: MES0_PUMP_COVER_IDS.correlation,
        idempotencyKey: 'idem-syn-hn-run-0001',
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        status: 'STALE',
        snapshotDigestSha256: 'a'.repeat(64),
        observationTime: {
          value: MES0_COMMIT_TIME,
          source: 'FORGEOPS_COMMIT',
          role: 'COMMIT',
        },
        visibility: {
          dataClassification: 'SYNTHETIC',
          accessMode: 'READ_ONLY',
          labels: ['SYNTHETIC', 'READ_ONLY'],
          marking: {
            taxonomyVersion: 'synthetic-m4.3.1',
            level: 'SYNTHETIC_INTERNAL',
            compartments: [],
          },
          productionReleaseState: 'NOT_AUTHORIZED',
        },
      },
    });
    expect(applied.ok).toBe(false);
    if (applied.ok) {
      return;
    }
    expect(applied.code).toBe('ADAPTER_STALE');
  });
});

describe('MES0: ERP adapter has no write path', () => {
  it('observes Epicor-shaped work orders read-only and refuses mutations', () => {
    const adapter = new FakeErpWorkOrderAdapter({
      snapshots: { [MES0_DISPLAY.workOrder]: createEpicorShapedWorkOrderSnapshot() },
    });
    const request = createErpWorkOrderObserveRequest();
    const observed = adapter.observeWorkOrder(request);
    expect(observed.status).toBe('OK');
    expect(adapter.mode).toBe('READ_ONLY');
    expect(adapter.contractVersion).toBe(MES0_ERP_ADAPTER_CONTRACT_VERSION);
    expect(adapter.writeWorkOrder('writeWorkOrder').code).toBe('ERP_WRITE_FORBIDDEN');
    expect(adapter.decrementInventory().code).toBe('ERP_WRITE_FORBIDDEN');
    expect(refuseErpMutation('createWorkOrder').code).toBe('ERP_WRITE_FORBIDDEN');
    expect(isForbiddenErpOperation('decrementInventory')).toBe(true);
    expect(isForbiddenErpOperation('observeWorkOrder')).toBe(false);
    expect(listForbiddenAdapterOperations().erp).toEqual([...FORBIDDEN_ERP_OPERATIONS]);

    const stale = new FakeErpWorkOrderAdapter({
      snapshots: {
        [MES0_DISPLAY.workOrder]: {
          ...createEpicorShapedWorkOrderSnapshot(),
          sampleTime: MES0_SKEWED_SAMPLE_TIME,
        },
      },
    });
    expect(stale.observeWorkOrder(request).status).toBe('STALE');

    const missing = new FakeErpWorkOrderAdapter({});
    expect(missing.observeWorkOrder(request).status).toBe('UNAVAILABLE');
  });
});

describe('MES0: process-controller mutations are forbidden', () => {
  it('keeps the SprayManager-shaped fake from commanding equipment', () => {
    const adapter = new FakeProcessControllerAdapter({
      snapshots: { [MES0_DISPLAY.run]: createSprayManagerShapedSnapshot() },
    });
    expect(adapter.mutateControllerState('commandGun').code).toBe('CONTROLLER_MUTATION_FORBIDDEN');
    expect(refuseProcessControllerMutation('writeSetpoint').code).toBe(
      'CONTROLLER_MUTATION_FORBIDDEN',
    );
    expect(isForbiddenProcessControllerOperation('commandGun')).toBe(true);
    expect(isForbiddenProcessControllerOperation('importRunSnapshot')).toBe(false);
    expect(listForbiddenAdapterOperations().processController).toEqual([
      ...FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS,
    ]);
  });
});

describe('MES0: adapter field catalogs stay bound to the Zod contracts', () => {
  it('lists every request and response field required by the SprayManager handoff', () => {
    expect(
      assertAdapterFieldCatalog(
        PROCESS_CONTROLLER_REQUEST_FIELDS,
        Object.keys(ProcessControllerImportRequestSchema.shape),
      ).ok,
    ).toBe(true);
    expect(
      assertAdapterFieldCatalog(
        PROCESS_CONTROLLER_RESPONSE_FIELDS,
        Object.keys(ProcessControllerImportResponseSchema.shape),
      ).ok,
    ).toBe(true);
    expect(processControllerRequestFieldNames()).toContain('idempotencyKey');
    expect(processControllerResponseFieldNames()).toContain('snapshotDigestSha256');
    expect(processControllerResponseFieldNames()).toContain('sourceClock');
    expect(erpWorkOrderRequestFieldNames()).toContain('expectedExternalWorkOrderId');
    expect(erpWorkOrderResponseFieldNames()).toContain('observedRevision');
    expect(createErpWorkOrderObserveRequest().mode).toBe('READ_ONLY');
  });
});

describe('MES0: adapter observations are idempotent', () => {
  it('replays the same idempotency key without duplicating world observations', () => {
    const observation = toAdapterObservation(
      'PROCESS_CONTROLLER',
      'SPRAYMANAGER_SHAPED',
      MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      {
        correlationId: MES0_PUMP_COVER_IDS.correlation,
        idempotencyKey: 'idem-syn-hn-run-0001',
        status: 'OK',
        snapshotDigestSha256: 'b'.repeat(64),
        observationTime: {
          value: MES0_COMMIT_TIME,
          source: 'FORGEOPS_COMMIT',
          role: 'COMMIT',
        },
        visibility: {
          dataClassification: 'SYNTHETIC',
          accessMode: 'READ_ONLY',
          labels: ['SYNTHETIC', 'READ_ONLY'],
          marking: {
            taxonomyVersion: 'synthetic-m4.3.1',
            level: 'SYNTHETIC_INTERNAL',
            compartments: [],
          },
          productionReleaseState: 'NOT_AUTHORIZED',
        },
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
      },
    );
    expect(observation.ok).toBe(true);
    if (!observation.ok) {
      return;
    }
    const world = createEmptyMes0World(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID);
    const first = applyMes0Event(world, {
      kind: 'RECORD_ADAPTER_OBSERVATION',
      observation: observation.value,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const second = applyMes0Event(first.value, {
      kind: 'RECORD_ADAPTER_OBSERVATION',
      observation: observation.value,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    expect(second.value.adapterObservations).toHaveLength(1);

    const reusedWithDifferentDigest = applyMes0Event(first.value, {
      kind: 'RECORD_ADAPTER_OBSERVATION',
      observation: {
        ...observation.value,
        snapshotDigestSha256: 'c'.repeat(64),
      },
    });
    expect(reusedWithDifferentDigest.ok).toBe(false);
    if (!reusedWithDifferentDigest.ok) {
      expect(reusedWithDifferentDigest.code).toBe('ADAPTER_CONTRACT_INCOMPATIBLE');
    }
  });
});
