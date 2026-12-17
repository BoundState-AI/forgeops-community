// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ProcessAssuranceController } from './process-assurance.controller';
import type { ProcessAssuranceService } from './process-assurance.service';

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000c1',
  displayName: 'Synthetic quality engineer',
  email: 'quality@example.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const pilotId = SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID;
const projectId = '0190f000-0000-7000-8000-000000000090';
const caseId = '0190f000-0000-7000-8000-0000000000d0';
const baselineId = '0190f000-0000-7000-8000-0000000000aa';
const evaluationId = '0190f000-0000-7000-8000-0000000000f0';
const dispositionId = '0190f000-0000-7000-8000-0000000000f1';

function caseRequest() {
  return {
    projectId,
    pilotId,
    displayKey: 'SYN-APP-1',
    function: 'coupon repair development',
    criticality: 'DEVELOPMENT',
    substrate: 'synthetic coupon',
    substrateCondition: 'synthetic condition',
    geometryAccess: 'open coupon',
    environment: 'development cell',
    requiredProperties: 'development observations only',
    finishingInspection: 'synthetic inspection plan',
    assumptions: [],
    analogues: [
      {
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        role: 'REFERENCE',
        rationale: 'Reference analogue only.',
      },
    ],
    requirementsBaselineRevisionId: baselineId,
  };
}

describe('ProcessAssuranceController', () => {
  it('validates and forwards both missing and supplied idempotency keys', async () => {
    const service = {
      createCase: vi.fn(),
      updateCase: vi.fn(),
      freezeCase: vi.fn(),
      evaluateCaseG0: vi.fn(),
      createDisposition: vi.fn(),
      createHumanGap: vi.fn(),
      exportFeasibility: vi.fn(),
    } as unknown as ProcessAssuranceService;
    const controller = new ProcessAssuranceController(service);
    const commands = [
      () => controller.createCase(principal, undefined, caseRequest()),
      () => controller.createCase(principal, 'stable-key', caseRequest()),
      () => controller.updateCase(principal, caseId, undefined, { expectedRevision: 1 }),
      () => controller.updateCase(principal, caseId, 'stable-key', { expectedRevision: 1 }),
      () => controller.freezeCase(principal, caseId, undefined, { expectedRevision: 1 }),
      () => controller.freezeCase(principal, caseId, 'stable-key', { expectedRevision: 1 }),
      () =>
        controller.evaluateCaseG0(principal, caseId, undefined, {
          expectedRevision: 2,
          requestedDisposition: 'DEVELOPMENT_REQUIRED',
        }),
      () =>
        controller.evaluateCaseG0(principal, caseId, 'stable-key', {
          expectedRevision: 2,
          requestedDisposition: 'DEVELOPMENT_REQUIRED',
        }),
      () =>
        controller.createDisposition(principal, caseId, undefined, {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: evaluationId,
        }),
      () =>
        controller.createDisposition(principal, caseId, 'stable-key', {
          expectedRevision: 2,
          outcome: 'DEVELOPMENT_REQUIRED',
          claims: [],
          limits: [],
          gateEvaluationId: evaluationId,
        }),
      () =>
        controller.createHumanGap(principal, caseId, undefined, {
          expectedRevision: 2,
          code: 'SYNTHETIC_GAP',
          message: 'Synthetic closure action required.',
          ownerSeat: 'APPLICATION',
          domain: null,
        }),
      () =>
        controller.createHumanGap(principal, caseId, 'stable-key', {
          expectedRevision: 2,
          code: 'SYNTHETIC_GAP',
          message: 'Synthetic closure action required.',
          ownerSeat: 'APPLICATION',
          domain: null,
        }),
      () =>
        controller.exportFeasibility(principal, caseId, undefined, {
          expectedRevision: 2,
          dispositionId,
        }),
      () =>
        controller.exportFeasibility(principal, caseId, 'stable-key', {
          expectedRevision: 2,
          dispositionId,
        }),
    ];

    for (const command of commands) await command();

    expect(vi.mocked(service.createCase).mock.calls.map((call) => call[2])).toEqual([
      '',
      'stable-key',
    ]);
    expect(vi.mocked(service.exportFeasibility).mock.calls.map((call) => call[3])).toEqual([
      '',
      'stable-key',
    ]);
  });

  it('forwards reads, governed matrix commands, gates, seats, and exact artifact bytes', async () => {
    const artifact = {
      id: dispositionId,
      content: new Uint8Array(Buffer.from('{"exact":true}\n', 'utf8')),
    };
    const service = {
      readPilot: vi.fn().mockResolvedValue({ pilot: { id: pilotId, projectId }, identities: [] }),
      listPilots: vi.fn(),
      listCases: vi.fn().mockResolvedValue([]),
      readCase: vi.fn(),
      readArtifact: vi.fn().mockResolvedValue(artifact),
      reviewMatrix: vi.fn(),
      publishMatrix: vi.fn(),
      assignSeat: vi.fn(),
      evaluateSnapshot: vi.fn(),
      assertArtifactEligible: vi.fn().mockResolvedValue(undefined),
    } as unknown as ProcessAssuranceService;
    const controller = new ProcessAssuranceController(service);

    await controller.readPilot(principal, pilotId);
    await controller.listPilots(principal, projectId);
    await controller.listCases(principal, pilotId);
    await controller.readCase(principal, caseId);
    await controller.reviewMatrix(principal, baselineId);
    await controller.publishMatrix(principal, baselineId);
    await controller.assignSeat(principal, pilotId, {
      seat: 'TECHNICAL',
      holderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    });
    await controller.evaluate(principal, pilotId, {
      gate: 'G1',
      targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      criticality: 'DEVELOPMENT',
      isCandidate: true,
      isNewProduct: false,
      designation: '4330',
      dataClassification: 'SYNTHETIC',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      requestedDisposition: 'NONE',
      requirementsBaselinePresent: true,
      technicalApproverPresent: true,
      evidence: [],
    });
    await expect(
      controller.eligibility(principal, pilotId, {
        artifactKind: 'RECIPE',
        evaluationId,
      }),
    ).resolves.toEqual({ eligible: true });
    const streamed = await controller.readArtifact(principal, dispositionId);

    expect(streamed.getStream()).toBeDefined();
    expect(service.listCases).toHaveBeenCalledWith(principal, projectId, pilotId);
  });
});
