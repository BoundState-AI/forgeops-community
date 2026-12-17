// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES2_CONTRACT_VERSION,
  MES2_SYNTHETIC_VISIBILITY,
  MES4B_CONTRACT_VERSION,
  Mes4aExecutionDetailSchema,
  Mes4bNcrDetailSchema,
  defaultMes4aOperationContract,
  hashCanonicalJson,
  type Mes2LifecycleRequest,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createPumpCoverOperationInstances } from '../../../packages/shared/src/mes0-fixtures';

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('./forgeops-api', () => ({ apiRequest }));

import { appendMesDispositionOperation, applyMes2QualificationLifecycle } from './mes-api';

const organizationId = '0190f0e5-0000-7000-a000-00000000f101';
const projectId = '0190f0e5-0000-7000-a000-00000000f102';
const personId = '0190f0e5-0000-7000-a000-00000000f103';
const sessionId = '0190f0e5-0000-7000-a000-00000000f104';
const qualificationId = '0190f0e5-0000-7000-a000-00000000f105';
const scopeRevisionId = '0190f0e5-0000-7000-a000-00000000f106';
const eventId = '0190f0e5-0000-7000-a000-00000000f107';

const qualification = {
  kind: 'MES2_PERSON_QUALIFICATION',
  contractVersion: MES2_CONTRACT_VERSION,
  id: qualificationId,
  organizationId,
  projectId,
  personId,
  scopeRevisionId,
  skillId: null,
  certificationId: null,
  status: 'SUSPENDED',
  effectiveAt: '2026-01-01T00:00:00.000Z',
  expiresAt: null,
  evidenceRequired: false,
  evidenceSatisfied: false,
  visibility: MES2_SYNTHETIC_VISIBILITY,
  createdAt: '2026-01-01T00:00:00.000Z',
} as const;

const event = {
  kind: 'MES2_QUALIFICATION_LIFECYCLE_EVENT',
  contractVersion: MES2_CONTRACT_VERSION,
  id: eventId,
  organizationId,
  projectId,
  qualificationId,
  action: 'SUSPEND',
  effectiveAt: '2026-08-30T12:00:00.000Z',
  rationale: 'Synthetic lifecycle adapter proof.',
  authorityPersonId: personId,
  authoritySessionId: sessionId,
  correctedExpiresAt: null,
  createdAt: '2026-08-30T12:00:00.000Z',
} as const;

const request: Mes2LifecycleRequest = {
  action: 'SUSPEND',
  effectiveAt: '2026-08-30T12:00:00.000Z',
  rationale: 'Synthetic lifecycle adapter proof.',
};

beforeEach(() => {
  apiRequest.mockReset();
});

describe('MES4B appended disposition operation response', () => {
  const original = createPumpCoverOperationInstances()[0]!;
  const operation = Mes4aExecutionDetailSchema.parse({
    executionContract: defaultMes4aOperationContract(original.operationKind),
    operation: {
      ...original,
      definitionId: scopeRevisionId,
      executionCycle: 2,
      reworkOfOperationInstanceId: original.id,
      repairOfOperationInstanceId: null,
      ncrId: eventId,
    },
    startChecks: [],
    transitions: [],
    actuals: [],
    buyoffs: [],
  });
  const snapshot = {
    unit: {},
    operation: {},
    travelerRevision: {},
    actuals: [],
    person: {},
    session: {},
    equipment: null,
    workholdingTooling: null,
    instrument: null,
    marking: {},
    sourceDigests: [],
    capturedAt: '2026-09-05T00:00:00.000Z',
  };
  // This is a complete transport-shape fixture, not a fabricated board approval.
  const ncr = Mes4bNcrDetailSchema.parse({
    contractVersion: MES4B_CONTRACT_VERSION,
    id: eventId,
    organizationId,
    projectId,
    displayId: 'NCR-SYN-TRANSPORT',
    state: 'DISPOSITIONED',
    sourceOperationInstanceId: original.id,
    sourceTravelerInstanceId: original.travelerInstanceId,
    sourceIdentityId: qualificationId,
    triggerKind: 'OUT_OF_WINDOW',
    exceptionCode: 'SYNTHETIC_TRANSPORT',
    boardType: 'MRB',
    snapshot,
    snapshotSha256: hashCanonicalJson(snapshot),
    recordHoldState: 'OPEN',
    physicalQuarantineState: 'OPEN',
    disposition: 'REWORK',
    acceptanceBlocked: true,
    genealogyRevision: 1,
    acceptedAffectedItems: [],
    closureWorkItemId: null,
    packageId: null,
    escaped: false,
    transitions: [],
  });
  const append = () =>
    appendMesDispositionOperation(
      'synthetic-session-token',
      eventId,
      {
        kind: 'REWORK',
        terminalId: 'SYNTHETIC-TRANSPORT',
        expectedRevisionId: scopeRevisionId,
        equipment: original.equipment,
        fixture: original.fixture,
        metrology: original.metrology,
      },
      'synthetic-append-retained-key',
    );

  it('validates the actual wrapped reply and returns the updated NCR', async () => {
    apiRequest.mockResolvedValue({ ncr, operation });
    await expect(append()).resolves.toEqual(ncr);
  });

  it.each([null, { ...operation, operation: null }])(
    'refuses an absent or invalid appended operation: %s',
    async (invalid) => {
      apiRequest.mockResolvedValue({ ncr, operation: invalid });
      await expect(append()).rejects.toThrow();
    },
  );

  it('refuses a bare NCR instead of inventing the missing operation acknowledgment', async () => {
    apiRequest.mockResolvedValue(ncr);
    await expect(append()).rejects.toThrow();
  });
});

describe('MES2 lifecycle API adapter', () => {
  it('strictly parses the wrapped response and returns its qualification', async () => {
    apiRequest.mockResolvedValue({ qualification, event });

    await expect(
      applyMes2QualificationLifecycle(
        'synthetic-session-token',
        qualificationId,
        request,
        'mes2-lifecycle-adapter',
      ),
    ).resolves.toEqual(qualification);
    expect(apiRequest).toHaveBeenCalledWith(
      `/mes/competency/qualifications/${qualificationId}/lifecycle`,
      'synthetic-session-token',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'idempotency-key': 'mes2-lifecycle-adapter' }),
      }),
    );
  });

  it('rejects an event that violates the strict wrapped response contract', async () => {
    apiRequest.mockResolvedValue({
      qualification,
      event: { ...event, unexpected: true },
    });

    await expect(
      applyMes2QualificationLifecycle(
        'synthetic-session-token',
        qualificationId,
        request,
        'mes2-lifecycle-adapter-strict',
      ),
    ).rejects.toThrow();
  });
});
