// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  hashCanonicalJson,
  type ErpWorkOrderObserveRequest,
} from '@forgeops/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createMesErpWorkOrderAdapterFromEnvironment } from './mes-erp-adapter.port';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const otherId = '0190f000-0000-7000-8000-000000000003';
const instant = '2026-09-04T12:00:00.000Z';
const snapshot = {
  externalWorkOrderId: 'WO-SYN-CLOSEOUT-1',
  organizationId,
  projectId,
  observedRevision: 'SYNTHETIC-1',
  observedStatus: 'RELEASED',
  partDisplayId: 'UNIT-SYN-CLOSEOUT-1',
  quantity: 1,
  quantityUnit: 'EA',
  sourceClock: 'ERP_SOURCE',
  sampleTime: instant,
};
const request: ErpWorkOrderObserveRequest = {
  contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
  adapterKind: 'ERP_WORK_ORDER',
  sourceShape: 'GENERIC',
  mode: 'READ_ONLY',
  correlationId: '0190f000-0000-7000-8000-000000000004',
  idempotencyKey: 'synthetic-closeout-replay-1',
  organizationId,
  projectId,
  expectedExternalWorkOrderId: snapshot.externalWorkOrderId,
  forgeopsCommitTime: instant,
};

let directory: string;
let path: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'forgeops-closeout-erp-'));
  path = join(directory, 'synthetic-orders.json');
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function writeSnapshots(snapshots: unknown[] = [snapshot]): void {
  writeFileSync(
    path,
    JSON.stringify({
      profile: 'SYNTHETIC_ONLY',
      contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      snapshots,
    }),
  );
}

function binding() {
  return createMesErpWorkOrderAdapterFromEnvironment({
    NODE_ENV: 'development',
    FORGEOPS_MES_ERP_MODE: 'synthetic-json',
    FORGEOPS_MES_ERP_SNAPSHOT_PATH: path,
  });
}

describe('Closeout: configured synthetic ERP observation', () => {
  it('defaults to unbound and refuses production, unknown mode, and relative paths', () => {
    const unbound = createMesErpWorkOrderAdapterFromEnvironment({ NODE_ENV: 'production' });
    expect(unbound.sourceSystem).toBe('UNBOUND_ERP_ADAPTER');
    expect(unbound.adapter.observeWorkOrder(request).status).toBe('UNAVAILABLE');
    expect(
      unbound.adapter.observeWorkOrder({
        ...request,
        organizationId: otherId,
        expectedExternalWorkOrderId: 'WO-SYN-OTHER',
      }).externalWorkOrderId,
    ).toBe('WO-SYN-OTHER');
    for (const runtime of ['production', ' PRODUCTION ', undefined]) {
      expect(() =>
        createMesErpWorkOrderAdapterFromEnvironment({
          NODE_ENV: runtime,
          FORGEOPS_MES_ERP_MODE: 'synthetic-json',
          FORGEOPS_MES_ERP_SNAPSHOT_PATH: path,
        }),
      ).toThrow('explicit development or test');
    }
    expect(() =>
      createMesErpWorkOrderAdapterFromEnvironment({
        NODE_ENV: 'development',
        FORGEOPS_MES_ERP_MODE: 'live',
      }),
    ).toThrow('Unsupported');
    expect(() =>
      createMesErpWorkOrderAdapterFromEnvironment({
        NODE_ENV: 'test',
        FORGEOPS_MES_ERP_MODE: 'synthetic-json',
        FORGEOPS_MES_ERP_SNAPSHOT_PATH: 'relative.json',
      }),
    ).toThrow('absolute');
  });

  it('returns exactly the configured snapshot and reads later explicit revisions', () => {
    writeSnapshots();
    const configured = binding();
    const first = configured.adapter.observeWorkOrder(request);
    expect(configured.sourceSystem).toBe('SYNTHETIC_JSON_ERP');
    expect(first).toMatchObject({
      status: 'OK',
      observedRevision: 'SYNTHETIC-1',
      sampleTime: instant,
      snapshotDigestSha256: hashCanonicalJson(snapshot),
      partDisplayId: snapshot.partDisplayId,
    });
    const revised = { ...snapshot, observedRevision: 'SYNTHETIC-2' };
    writeSnapshots([revised]);
    const second = configured.adapter.observeWorkOrder({
      ...request,
      idempotencyKey: 'synthetic-closeout-revision-2',
    });
    expect(second.observedRevision).toBe('SYNTHETIC-2');
    expect(second.snapshotDigestSha256).toBe(hashCanonicalJson(revised));
  });

  it('conceals foreign scope before lookup metadata and prevents key-only cache reuse', () => {
    writeSnapshots();
    const adapter = binding().adapter;
    expect(adapter.observeWorkOrder(request).status).toBe('OK');
    for (const foreign of [
      { ...request, organizationId: otherId },
      { ...request, projectId: otherId },
      { ...request, expectedExternalWorkOrderId: 'WO-SYN-UNKNOWN' },
    ]) {
      const result = adapter.observeWorkOrder(foreign);
      expect(result).toMatchObject({
        status: 'UNAVAILABLE',
        observedRevision: null,
        observedStatus: null,
        partDisplayId: null,
        quantity: null,
        quantityUnit: null,
      });
      expect(result.snapshotDigestSha256).not.toBe(hashCanonicalJson(snapshot));
      expect(result.externalWorkOrderId).toBe(foreign.expectedExternalWorkOrderId);
    }
  });

  it('preserves the source clock and refuses stale snapshots without refreshing them', () => {
    writeSnapshots();
    const result = binding().adapter.observeWorkOrder({
      ...request,
      forgeopsCommitTime: '2026-09-04T12:05:00.001Z',
    });
    expect(result.status).toBe('STALE');
    expect(result.observedRevision).toBeNull();
    expect(result.partDisplayId).toBeNull();
  });

  it('fails closed for missing, malformed, non-synthetic, duplicate, and excessive inputs', () => {
    const adapter = binding().adapter;
    expect(adapter.observeWorkOrder(request).status).toBe('UNAVAILABLE');
    for (const invalid of [
      '{invalid',
      JSON.stringify({
        profile: 'REAL_DATA',
        contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
        snapshots: [snapshot],
      }),
      ' '.repeat(64 * 1024 + 1),
    ]) {
      writeFileSync(path, invalid);
      expect(adapter.observeWorkOrder(request).status).toBe('MALFORMED');
    }
    for (const invalidSnapshots of [
      [snapshot, snapshot],
      [{ ...snapshot, partDisplayId: 'CUSTOMER-PART' }],
      [{ ...snapshot, quantity: 2 }],
      [{ ...snapshot, sourceClock: 'UNKNOWN' }],
      [{ ...snapshot, hiddenField: 'not allowed' }],
      Array.from({ length: 33 }, (_, index) => ({
        ...snapshot,
        externalWorkOrderId: `WO-SYN-${index}`,
      })),
    ]) {
      writeSnapshots(invalidSnapshots);
      expect(adapter.observeWorkOrder(request).status).toBe('MALFORMED');
    }
  });
});
