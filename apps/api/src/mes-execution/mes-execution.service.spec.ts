// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Service Spec
 * Purpose: Verifies authorization ordering and server-side validation before
 * atomic MES4A store delegation.
 */

import {
  MES0_OPERATOR_PERSON_ID,
  MES0_SYNTHETIC_VISIBILITY,
  MES3_SYNTHETIC_VISIBILITY,
  type AuthenticatedPrincipal,
  type Mes3TravelerRevision,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { MesEquipmentService } from '../mes-equipment/mes-equipment.service';
import type { PolicyService } from '../policy/policy.service';
import type {
  MesTravelerInstanceDetail,
  MesTravelerStore,
} from '../mes-traveler/mes-traveler.store';
import { MesExecutionService } from './mes-execution.service';
import type { MesExecutionStore } from './mes-execution.store';

const organizationId = '0190f0e5-0000-7000-a000-00000000e001';
const projectId = '0190f0e5-0000-7000-a000-00000000e002';
const instanceId = '0190f0e5-0000-7000-a000-00000000e003';
const revisionId = '0190f0e5-0000-7000-a000-00000000e004';
const operationId = '0190f0e5-0000-7000-a000-00000000e005';
const sessionId = '0190f0e5-0000-7000-a000-00000000e006';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: MES0_OPERATOR_PERSON_ID,
  sessionId,
  displayName: 'Synthetic MES4A Operator',
  email: 'mes4a-operator@synthetic.invalid',
  roleKeys: ['TECHNICIAN_OPERATOR'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const revision: Mes3TravelerRevision = {
  id: revisionId,
  organizationId,
  projectId,
  definitionId: '0190f0e5-0000-7000-a000-00000000e007',
  revisionNumber: 1,
  state: 'RELEASED',
  processFamily: 'synthetic MES4A',
  processBaselineId: '0190f0e5-0000-7000-a000-00000000e008',
  derivationRelationshipId: '0190f0e5-0000-7000-a000-00000000e009',
  contentDigestSha256: 'a'.repeat(64),
  operations: [
    {
      id: operationId,
      organizationId,
      revisionId,
      sequence: 1,
      operationKind: 'COLD_SPRAY',
      displayId: 'OP-SYN-MES4A-001',
      instructionDocumentId: '0190f0e5-0000-7000-a000-00000000000a',
      instructionRevisionId: '0190f0e5-0000-7000-a000-00000000000b',
      mandatory: true,
      predecessorSequences: [],
      processBaseline: {
        mode: 'CS3_COMPOSITION',
        processEnvelopeId: '0190f0e5-0000-7000-a000-00000000000c',
        processConfigurationId: '0190f0e5-0000-7000-a000-00000000000d',
        runRecordId: '0190f0e5-0000-7000-a000-00000000000e',
        rewriteCs3: false,
      },
    },
  ],
  releasedAt: '2026-08-27T12:00:00.000Z',
  releasedByPersonId: MES0_OPERATOR_PERSON_ID,
  releasedBySessionId: sessionId,
  supersededAt: null,
  supersededByRevisionId: null,
  supersededByPersonId: null,
  supersededBySessionId: null,
  visibility: MES3_SYNTHETIC_VISIBILITY,
  createdAt: '2026-08-27T11:00:00.000Z',
  updatedAt: '2026-08-27T12:00:00.000Z',
};

function travelerDetail(): MesTravelerInstanceDetail {
  return {
    instance: {
      id: instanceId,
      organizationId,
      projectId,
      definitionId: revision.definitionId,
      currentRevisionBindingId: '0190f0e5-0000-7000-a000-00000000000f',
      displayId: 'TRV-SYN-MES4A-001',
      cardinality: 'SERIALIZED_UNIT',
      serializedUnitIdentityId: '0190f0e5-0000-7000-a000-000000000010',
      serializedUnitDisplayId: 'UNIT-SYN-MES4A-0001',
      state: 'OPEN',
      erpWorkOrderAssociationId: '0190f0e5-0000-7000-a000-000000000011',
      visibility: MES3_SYNTHETIC_VISIBILITY,
      createdAt: '2026-08-27T10:00:00.000Z',
      updatedAt: '2026-08-27T10:00:00.000Z',
    },
    currentBinding: {
      id: '0190f0e5-0000-7000-a000-00000000000f',
      organizationId,
      projectId,
      travelerInstanceId: instanceId,
      travelerRevisionId: revisionId,
      bindingKind: 'INITIAL',
      supersedesBindingId: null,
      supersessionDispositionId: null,
      revisionContentDigestSha256: revision.contentDigestSha256,
      actorPersonId: MES0_OPERATOR_PERSON_ID,
      actorSessionId: sessionId,
      boundAt: '2026-08-27T10:00:00.000Z',
      transactionBinding: 'txid:1',
      visibility: MES3_SYNTHETIC_VISIBILITY,
      createdAt: '2026-08-27T10:00:00.000Z',
    },
    boundRevision: revision,
    erpAssociation: {} as NonNullable<MesTravelerInstanceDetail['erpAssociation']>,
    associatedObservation: null,
    revisionBindings: [],
    erpObservations: [],
    dispositions: [],
  };
}

function createService(
  executionStore: Partial<MesExecutionStore>,
  travelerStore: Partial<MesTravelerStore>,
  effect: 'ALLOW' | 'DENY' = 'ALLOW',
  equipment: Partial<MesEquipmentService> = {},
) {
  const policy = {
    decide: vi.fn().mockReturnValue({ effect, reason: effect === 'DENY' ? 'denied' : undefined }),
  } as unknown as PolicyService;
  const competency = {
    authorizeForExecution: vi.fn().mockResolvedValue({ mode: 'MES0_FALLBACK' }),
  };
  const equipmentService = {
    hasMasters: vi.fn().mockResolvedValue(false),
    evaluateStartReadiness: vi.fn().mockResolvedValue({ status: 'PASS', refusals: [] }),
    ...equipment,
  } as unknown as MesEquipmentService;
  return new MesExecutionService(
    executionStore as MesExecutionStore,
    travelerStore as MesTravelerStore,
    competency as never,
    equipmentService,
    policy,
  );
}

const startRequest = {
  expectedRevisionId: revisionId,
  terminalId: 'TERM-SYN-MES4A-01',
  equipment: {
    kind: 'MES0_EQUIPMENT_SNAPSHOT' as const,
    equipmentId: 'EQ-SYN-HN-CELL-1',
    configurationRevision: '1',
    allowlisted: true as const,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
  fixture: {
    kind: 'MES0_FIXTURE_SNAPSHOT' as const,
    fixtureId: 'FIX-SYN-HN-MANDREL-1',
    revision: '1',
    allowlisted: true as const,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
  metrology: {
    kind: 'MES0_METROLOGY_SNAPSHOT' as const,
    instrumentId: 'MET-SYN-HN-CMM-1',
    method: 'synthetic method',
    validity: 'VALID' as const,
    allowlisted: true as const,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
};

describe('MES4A execution service', () => {
  it('authorizes before disclosing an operation', async () => {
    const loadOperation = vi.fn();
    await expect(
      createService({ loadOperation }, {}, 'DENY').getOperation(principal, operationId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(loadOperation).not.toHaveBeenCalled();
  });

  it('rejects an unknown start-check instrument before persistence', async () => {
    const startOperation = vi.fn();
    const badRequest = {
      ...startRequest,
      metrology: { ...startRequest.metrology, instrumentId: 'MET-SYN-UNKNOWN-1' },
    };
    await expect(
      createService(
        { startOperation },
        { loadInstance: vi.fn().mockResolvedValue(travelerDetail()) },
      ).startOperation(principal, instanceId, '1', badRequest, 'mes4a-start-check'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(startOperation).not.toHaveBeenCalled();
  });

  it('delegates a passing start check with the authenticated person and revision pin', async () => {
    const operation = {
      id: operationId,
      organizationId,
      projectId,
      displayId: 'OP-SYN-MES4A-001',
      travelerInstanceId: instanceId,
      definitionId: revision.definitionId,
      sequence: 1,
      operationKind: 'COLD_SPRAY' as const,
      state: 'IN_PROGRESS' as const,
      executionCycle: 1,
      reworkOfOperationInstanceId: null,
      repairOfOperationInstanceId: null,
      ncrId: null,
      equipment: startRequest.equipment,
      fixture: startRequest.fixture,
      metrology: startRequest.metrology,
      processBaseline: revision.operations[0]?.processBaseline ?? null,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
    const loadOperation = vi
      .fn()
      .mockResolvedValue({ operation, startChecks: [], transitions: [], actuals: [], buyoffs: [] });
    const startOperation = vi.fn().mockResolvedValue(operation);
    const service = createService(
      { loadOperation, startOperation },
      { loadInstance: vi.fn().mockResolvedValue(travelerDetail()) },
    );
    await service.startOperation(principal, instanceId, '1', startRequest, 'mes4a-start-pass');
    expect(startOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        travelerInstanceId: instanceId,
        definitionId: revision.definitionId,
        expectedRevisionId: revisionId,
        actorPersonId: MES0_OPERATOR_PERSON_ID,
      }),
    );
  });
});
