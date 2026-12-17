// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_FEEDSTOCK_PRODUCT_IDS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_POWDER_SAMPLE_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { ForgeOpsError } from '../common/http/forgeops-error';
import { FeedstockController } from './feedstock.controller';
import type { FeedstockService } from './feedstock.service';

vi.mock('../common/http/request-validation', () => ({
  parseRequest: (_schema: unknown, body: unknown) => body,
}));

const passportId = '0190f000-0000-7000-8000-0000000007a1';
const artifactId = '0190f000-0000-7000-8000-0000000007a2';
const productId = SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330;
const lotId = SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE;
const containerId = SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE;
const sampleId = SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4330_COMPLETE;

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007a3',
  displayName: 'Synthetic quality engineer',
  email: 'quality@example.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function serviceDouble(): FeedstockService {
  return {
    readWorkbench: vi.fn().mockResolvedValue({}),
    createProduct: vi.fn().mockResolvedValue({ id: productId }),
    receiveLot: vi.fn().mockResolvedValue({ id: lotId }),
    splitLot: vi.fn().mockResolvedValue([]),
    blendLots: vi.fn().mockResolvedValue([]),
    conditionLot: vi.fn().mockResolvedValue([]),
    createContainer: vi.fn().mockResolvedValue({ id: containerId }),
    readContainerDetail: vi.fn().mockResolvedValue({ container: { id: containerId } }),
    recordCustody: vi.fn().mockResolvedValue({ id: containerId }),
    recordExposure: vi.fn().mockResolvedValue({ id: artifactId }),
    evaluateG1: vi.fn().mockResolvedValue({ container: { id: containerId } }),
    createSample: vi.fn().mockResolvedValue({ id: sampleId }),
    importCharacterization: vi.fn().mockResolvedValue({ id: artifactId }),
    compareCharacterization: vi.fn().mockResolvedValue({ comparable: false }),
    issuePassport: vi.fn().mockResolvedValue({ passport: { id: passportId } }),
    readPassport: vi.fn().mockResolvedValue({ passport: { id: passportId } }),
    readArtifact: vi.fn().mockResolvedValue({
      id: artifactId,
      content: new Uint8Array(Buffer.from('{"synthetic":true}\n', 'utf8')),
    }),
    createWaiver: vi.fn().mockResolvedValue({ id: artifactId }),
  } as unknown as FeedstockService;
}

describe('FeedstockController', () => {
  it('forwards every read and command while preserving idempotency keys', async () => {
    const service = serviceDouble();
    const controller = new FeedstockController(service);
    const body = { synthetic: true };

    await controller.readWorkbench(
      principal,
      SYNTHETIC_PROJECT_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    await controller.readContainer(principal, containerId);
    await controller.readPassport(principal, passportId);
    await controller.compare(principal, body);

    const commands = [
      (key?: string) => controller.createProduct(principal, key, body),
      (key?: string) => controller.receiveLot(principal, key, body),
      (key?: string) => controller.splitLot(principal, lotId, key, body),
      (key?: string) => controller.blendLots(principal, key, body),
      (key?: string) => controller.conditionLot(principal, lotId, key, body),
      (key?: string) => controller.createContainer(principal, key, body),
      (key?: string) => controller.recordCustody(principal, containerId, key, body),
      (key?: string) => controller.recordExposure(principal, containerId, key, body),
      (key?: string) => controller.evaluateG1(principal, containerId, key, body),
      (key?: string) => controller.createSample(principal, key, body),
      (key?: string) => controller.importCharacterization(principal, key, body),
      (key?: string) => controller.issuePassport(principal, key, body),
      (key?: string) => controller.createWaiver(principal, key, body),
    ];

    for (const command of commands) {
      await command();
      await command('stable-key');
    }

    expect(vi.mocked(service.createProduct).mock.calls.map((call) => call[2])).toEqual([
      '',
      'stable-key',
    ]);
    expect(vi.mocked(service.createWaiver).mock.calls.map((call) => call[2])).toEqual([
      '',
      'stable-key',
    ]);
    expect(service.readWorkbench).toHaveBeenCalledWith(
      principal,
      SYNTHETIC_PROJECT_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    expect(service.readContainerDetail).toHaveBeenCalledWith(principal, containerId);
    expect(service.readPassport).toHaveBeenCalledWith(principal, passportId);
    expect(service.compareCharacterization).toHaveBeenCalledWith(principal, body);
  });

  it('binds the route container over object and non-object G1 bodies', async () => {
    const service = serviceDouble();
    const controller = new FeedstockController(service);

    await controller.evaluateG1(principal, containerId, undefined, {
      containerId: '0190f000-0000-7000-8000-0000000007ff',
      expectedRevision: 2,
    });
    await controller.evaluateG1(principal, containerId, 'stable-key', null);

    expect(vi.mocked(service.evaluateG1).mock.calls.map((call) => call[1])).toEqual([
      { containerId, expectedRevision: 2 },
      { containerId },
    ]);
  });

  it('fails closed when no immutable passport artifact exists', async () => {
    const service = serviceDouble();
    vi.mocked(service.readPassport).mockResolvedValue({ artifact: null } as never);
    const controller = new FeedstockController(service);

    await expect(controller.exportPassport(principal, passportId)).rejects.toEqual(
      expect.objectContaining<Partial<ForgeOpsError>>({ code: 'NOT_FOUND' }),
    );
    expect(service.readArtifact).not.toHaveBeenCalled();
  });

  it('streams the exact immutable passport bytes', async () => {
    const service = serviceDouble();
    vi.mocked(service.readPassport).mockResolvedValue({
      artifact: { id: artifactId },
    } as never);
    const controller = new FeedstockController(service);

    const streamed = await controller.exportPassport(principal, passportId);

    expect(streamed.getStream()).toBeDefined();
    expect(service.readArtifact).toHaveBeenCalledWith(principal, artifactId);
  });
});
