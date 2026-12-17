// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ProcessEvidenceController } from './process-evidence.controller';
import type { ProcessEvidenceService } from './process-evidence.service';

vi.mock('../common/http/request-validation', () => ({
  parseRequest: (_schema: unknown, body: unknown) => body,
}));

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007c1',
  displayName: 'Synthetic quality engineer',
  email: 'quality@example.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const artifactId = '0190f000-0000-7000-8000-0000000007c2';

describe('ProcessEvidenceController', () => {
  function serviceDouble() {
    return {
      readWorkbench: vi.fn().mockResolvedValue({ transfers: [], envelopes: [] }),
      createEquipment: vi.fn().mockResolvedValue({ id: 'equipment' }),
      createProcessConfiguration: vi.fn().mockResolvedValue({ id: 'process-config' }),
      createRun: vi.fn().mockResolvedValue({ id: 'run' }),
      createCoupon: vi.fn().mockResolvedValue({ id: 'coupon' }),
      createTestResult: vi.fn().mockResolvedValue({ id: 'test-result' }),
      reviewTestResult: vi.fn().mockResolvedValue({ id: 'test-result' }),
      createDoePlan: vi.fn().mockResolvedValue({ id: 'doe' }),
      createTransfer: vi.fn().mockResolvedValue({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID }),
      readTransfer: vi.fn().mockResolvedValue({ artifact: { id: artifactId } }),
      evaluateTransfer: vi.fn().mockResolvedValue({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID }),
      reviewTransfer: vi.fn().mockResolvedValue({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID }),
      issueTransferExport: vi.fn().mockResolvedValue({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID }),
      createEnvelope: vi.fn().mockResolvedValue({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID }),
      readEnvelope: vi.fn().mockResolvedValue({ artifact: { id: artifactId } }),
      evaluateG2: vi.fn().mockResolvedValue({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID }),
      promoteEnvelope: vi.fn().mockResolvedValue({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID }),
      issueDecisionPacket: vi.fn().mockResolvedValue({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID }),
      readArtifact: vi.fn().mockResolvedValue({
        id: artifactId,
        content: new Uint8Array(Buffer.from('{"pilot":true}\n', 'utf8')),
      }),
    };
  }

  it('forwards workbench, G2, and immutable export commands', async () => {
    const service = serviceDouble() as unknown as ProcessEvidenceService;
    const controller = new ProcessEvidenceController(service);

    await expect(
      controller.readWorkbench(
        principal,
        SYNTHETIC_PROJECT_ID,
        SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      ),
    ).resolves.toEqual({ transfers: [], envelopes: [] });
    await controller.evaluateG2(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID, 'cs3-g2', {
      expectedRevision: 1,
      persistGaps: true,
    });
    await controller.reviewTestResult(principal, 'test-result', 'cs3-test-review', {
      decision: 'APPROVE',
    });
    await controller.reviewTransfer(
      principal,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      'cs3-transfer-review',
      { expectedRevision: 2, decision: 'APPROVE' },
    );
    const streamed = await controller.downloadTransferExport(
      principal,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    );
    expect(streamed.getStream()).toBeDefined();
    expect(service.evaluateG2).toHaveBeenCalled();
    expect(service.reviewTestResult).toHaveBeenCalled();
    expect(service.reviewTransfer).toHaveBeenCalled();
  });

  it('forwards every mutating command with a missing or present idempotency header', async () => {
    const service = serviceDouble();
    const controller = new ProcessEvidenceController(service as unknown as ProcessEvidenceService);
    const body = { expectedRevision: 1 };

    await controller.createEquipment(principal, undefined, body);
    await controller.createProcessConfiguration(principal, undefined, body);
    await controller.createRun(principal, undefined, body);
    await controller.createCoupon(principal, undefined, body);
    await controller.createTestResult(principal, undefined, body);
    await controller.reviewTestResult(principal, 'test-result', undefined, {
      decision: 'REJECT',
    });
    await controller.createDoePlan(principal, undefined, body);
    await controller.createTransfer(principal, undefined, body);
    await controller.evaluateTransfer(principal, SYNTHETIC_TRANSFER_ASSESSMENT_ID, undefined, body);
    await controller.reviewTransfer(principal, SYNTHETIC_TRANSFER_ASSESSMENT_ID, undefined, body);
    await controller.issueTransferExport(
      principal,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      undefined,
      body,
    );
    await controller.createEnvelope(principal, undefined, body);
    await controller.promoteEnvelope(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID, undefined, body);
    await controller.issueDecisionPacket(
      principal,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
      undefined,
      body,
    );
    await controller.evaluateG2(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID, undefined, null);
    await controller.evaluateG2(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID, 'cs3-g2-string', 'body');

    expect(service.createEquipment).toHaveBeenCalledWith(principal, body, '');
    expect(service.createProcessConfiguration).toHaveBeenCalledWith(principal, body, '');
    expect(service.createRun).toHaveBeenCalledWith(principal, body, '');
    expect(service.createCoupon).toHaveBeenCalledWith(principal, body, '');
    expect(service.createTestResult).toHaveBeenCalledWith(principal, body, '');
    expect(service.createDoePlan).toHaveBeenCalledWith(principal, body, '');
    expect(service.createTransfer).toHaveBeenCalledWith(principal, body, '');
    expect(service.evaluateTransfer).toHaveBeenCalledWith(
      principal,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      body,
      '',
    );
    expect(service.issueTransferExport).toHaveBeenCalledWith(
      principal,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      body,
      '',
    );
    expect(service.createEnvelope).toHaveBeenCalledWith(principal, body, '');
    expect(service.promoteEnvelope).toHaveBeenCalledWith(
      principal,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
      body,
      '',
    );
    expect(service.issueDecisionPacket).toHaveBeenCalledWith(
      principal,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
      body,
      '',
    );
    expect(service.evaluateG2).toHaveBeenNthCalledWith(
      1,
      principal,
      { envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID },
      '',
    );
    expect(service.evaluateG2).toHaveBeenNthCalledWith(
      2,
      principal,
      { envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID },
      'cs3-g2-string',
    );
    await expect(
      controller.readTransfer(principal, SYNTHETIC_TRANSFER_ASSESSMENT_ID),
    ).resolves.toEqual({ artifact: { id: artifactId } });
    await expect(
      controller.readEnvelope(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID),
    ).resolves.toEqual({ artifact: { id: artifactId } });
  });

  it('refuses transfer and envelope downloads when no issued artifact exists', async () => {
    const service = serviceDouble();
    service.readTransfer.mockResolvedValue({ artifact: null });
    service.readEnvelope.mockResolvedValue({ artifact: null });
    const controller = new ProcessEvidenceController(service as unknown as ProcessEvidenceService);

    await expect(
      controller.downloadTransferExport(principal, SYNTHETIC_TRANSFER_ASSESSMENT_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      controller.downloadDecisionPacket(principal, SYNTHETIC_ENVELOPE_OBSERVED_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('streams a process decision packet when the envelope artifact is present', async () => {
    const service = serviceDouble();
    const controller = new ProcessEvidenceController(service as unknown as ProcessEvidenceService);
    const streamed = await controller.downloadDecisionPacket(
      principal,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
    );
    expect(streamed.getStream()).toBeDefined();
    expect(service.readArtifact).toHaveBeenCalledWith(principal, artifactId);
  });
});
