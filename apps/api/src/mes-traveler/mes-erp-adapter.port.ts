// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import {
  FakeErpWorkOrderAdapter,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  Mes0DisplayIdSchema,
  type ErpWorkOrderAdapter,
  type ErpWorkOrderObserveRequest,
  type ErpWorkOrderObserveResponse,
} from '@forgeops/shared';
import { z } from 'zod';

export const MES_ERP_WORK_ORDER_ADAPTER = Symbol('MES_ERP_WORK_ORDER_ADAPTER');

export interface MesErpWorkOrderAdapterBinding {
  readonly sourceSystem: string;
  readonly adapter: ErpWorkOrderAdapter;
}

/**
 * The default deployment binding is deliberately unbound. A deployment may
 * replace this provider with a typed Epicor adapter or an explicitly simulated
 * adapter; the API never manufactures a work-order snapshot itself.
 */
export function createUnboundErpWorkOrderAdapter(): MesErpWorkOrderAdapterBinding {
  return Object.freeze({
    sourceSystem: 'UNBOUND_ERP_ADAPTER',
    adapter: Object.freeze({
      contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'ERP_WORK_ORDER' as const,
      mode: 'READ_ONLY' as const,
      observeWorkOrder: (request: ErpWorkOrderObserveRequest) =>
        refusedObservation(request, 'UNAVAILABLE'),
    }),
  });
}

const MAX_SNAPSHOT_BYTES = 64 * 1024;
const SyntheticErpSnapshotSchema = z.strictObject({
  externalWorkOrderId: Mes0DisplayIdSchema,
  organizationId: z.uuid(),
  projectId: z.uuid(),
  observedRevision: z.string().trim().min(1).max(40),
  observedStatus: z.literal('RELEASED'),
  partDisplayId: Mes0DisplayIdSchema,
  quantity: z.literal(1),
  quantityUnit: z.literal('EA'),
  sourceClock: z.enum(['ERP_SOURCE', 'OPERATOR_ENTERED']),
  sampleTime: z.iso.datetime({ offset: true }),
});
const SyntheticErpFileSchema = z.strictObject({
  profile: z.literal('SYNTHETIC_ONLY'),
  contractVersion: z.literal(MES0_ERP_ADAPTER_CONTRACT_VERSION),
  snapshots: z.array(SyntheticErpSnapshotSchema).max(32),
});

/** Explicit local simulation only. An absent binding never synthesizes work orders. */
export function createMesErpWorkOrderAdapterFromEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): MesErpWorkOrderAdapterBinding {
  const mode = environment['FORGEOPS_MES_ERP_MODE']?.trim().toLowerCase();
  if (!mode || mode === 'unbound') return createUnboundErpWorkOrderAdapter();
  if (mode !== 'synthetic-json') throw new Error('Unsupported FORGEOPS_MES_ERP_MODE.');
  const runtime = environment['NODE_ENV']?.trim().toLowerCase();
  if (runtime !== 'development' && runtime !== 'test') {
    throw new Error('Synthetic JSON ERP requires an explicit development or test runtime.');
  }
  const path = environment['FORGEOPS_MES_ERP_SNAPSHOT_PATH']?.trim();
  if (!path || !isAbsolute(path)) {
    throw new Error('Synthetic JSON ERP requires an absolute FORGEOPS_MES_ERP_SNAPSHOT_PATH.');
  }
  return Object.freeze({
    sourceSystem: 'SYNTHETIC_JSON_ERP',
    adapter: new SyntheticJsonErpWorkOrderAdapter(path),
  });
}

class SyntheticJsonErpWorkOrderAdapter implements ErpWorkOrderAdapter {
  readonly contractVersion = MES0_ERP_ADAPTER_CONTRACT_VERSION;
  readonly adapterKind = 'ERP_WORK_ORDER' as const;
  readonly mode = 'READ_ONLY' as const;

  constructor(private readonly path: string) {}

  observeWorkOrder(request: ErpWorkOrderObserveRequest): ErpWorkOrderObserveResponse {
    try {
      const file = SyntheticErpFileSchema.parse(JSON.parse(readBoundedSnapshot(this.path)));
      const identities = new Set<string>();
      for (const snapshot of file.snapshots) {
        const identity = JSON.stringify([
          snapshot.organizationId,
          snapshot.projectId,
          snapshot.externalWorkOrderId,
        ]);
        if (identities.has(identity)) return refusedObservation(request, 'MALFORMED');
        identities.add(identity);
      }
      const snapshot = file.snapshots.find(
        (candidate) =>
          candidate.organizationId === request.organizationId &&
          candidate.projectId === request.projectId &&
          candidate.externalWorkOrderId === request.expectedExternalWorkOrderId,
      );
      if (!snapshot) return refusedObservation(request, 'UNAVAILABLE');
      // A fresh adapter avoids the fake's process-wide, key-only replay cache.
      // The service/store retains authoritative tenant-scoped idempotency.
      const observed = new FakeErpWorkOrderAdapter({
        snapshots: { [snapshot.externalWorkOrderId]: snapshot },
      }).observeWorkOrder(request);
      return observed.status === 'OK' ? observed : refusedObservation(request, observed.status);
    } catch (error) {
      const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT';
      return refusedObservation(request, missing ? 'UNAVAILABLE' : 'MALFORMED');
    }
  }
}

function refusedObservation(
  request: ErpWorkOrderObserveRequest,
  status: ErpWorkOrderObserveResponse['status'],
): ErpWorkOrderObserveResponse {
  return new FakeErpWorkOrderAdapter({
    scripts: { [request.expectedExternalWorkOrderId]: { type: 'FORCE_STATUS', status } },
  }).observeWorkOrder(request);
}

function readBoundedSnapshot(path: string): string {
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const metadata = fstatSync(file);
    if (!metadata.isFile() || metadata.size > MAX_SNAPSHOT_BYTES) {
      throw new Error('Synthetic ERP snapshot must be a regular file within the byte limit.');
    }
    const bytes = Buffer.alloc(MAX_SNAPSHOT_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(file, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > MAX_SNAPSHOT_BYTES)
      throw new Error('Synthetic ERP snapshot exceeds its byte limit.');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  } finally {
    closeSync(file);
  }
}
