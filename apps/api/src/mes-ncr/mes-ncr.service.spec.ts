// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR service spec
 * Purpose: Verifies competency authorization is bound to controlled
 * disposition-operation starts before persistence.
 */

import {
  MES0_OPERATOR_PERSON_ID,
  type AuthenticatedPrincipal,
  type Mes4bDispositionOperationRequest,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { MesCompetencyService } from '../mes-competency/mes-competency.service';
import type { MesExecutionStore } from '../mes-execution/mes-execution.store';
import type { PolicyService } from '../policy/policy.service';
import { MesNcrService } from './mes-ncr.service';
import type { MesNcrStore } from './mes-ncr.store';

const organizationId = '0190f0e5-0000-7000-a000-00000000f001';
const projectId = '0190f0e5-0000-7000-a000-00000000f002';
const personId = MES0_OPERATOR_PERSON_ID;
const sessionId = '0190f0e5-0000-7000-a000-00000000f003';
const ncrId = '0190f0e5-0000-7000-a000-00000000f004';
const sourceOperationId = '0190f0e5-0000-7000-a000-00000000f005';
const dispositionOperationId = '0190f0e5-0000-7000-a000-00000000f006';
const revisionId = '0190f0e5-0000-7000-a000-00000000f007';
const revisionOperationId = '0190f0e5-0000-7000-a000-00000000f008';
const decisionId = '0190f0e5-0000-7000-a000-00000000f009';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic MES4B operator',
  email: 'mes4b-operator@synthetic.invalid',
  roleKeys: ['TECHNICIAN_OPERATOR'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const request: Mes4bDispositionOperationRequest = {
  operationInstanceId: dispositionOperationId,
  kind: 'REWORK',
  terminalId: 'TERM-SYN-MES4B-01',
  expectedRevisionId: revisionId,
  equipment: {},
  fixture: {},
  metrology: {},
};

const ncr = {
  id: ncrId,
  sourceOperationInstanceId: sourceOperationId,
};

const authorizationContext = {
  projectId,
  travelerRevisionOperationId: revisionOperationId,
  operationKind: 'COLD_SPRAY' as const,
};

function createService(boundary: unknown) {
  const store = {
    loadNcr: vi.fn().mockResolvedValue(ncr),
    loadDispositionOperationAuthorizationContext: vi.fn().mockResolvedValue(authorizationContext),
    appendDispositionOperation: vi.fn().mockResolvedValue(dispositionOperationId),
  };
  const execution = {
    loadOperation: vi.fn().mockResolvedValue({ operation: { id: dispositionOperationId } }),
  };
  const competency = {
    authorizeForExecution: vi.fn().mockResolvedValue(boundary),
  };
  const policy = {
    decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
  };
  return {
    service: new MesNcrService(
      store as unknown as MesNcrStore,
      execution as unknown as MesExecutionStore,
      competency as unknown as MesCompetencyService,
      policy as unknown as PolicyService,
    ),
    store,
    execution,
    competency,
  };
}

describe('MES4B NCR service competency boundary', () => {
  it('binds an authorized MES2 decision to the disposition start check', async () => {
    const context = createService({
      mode: 'MES2',
      decision: { id: decisionId, authorized: true },
    });

    await context.service.appendDispositionOperation(
      principal,
      ncrId,
      request,
      'mes4b-disposition-start',
    );

    expect(context.competency.authorizeForExecution).toHaveBeenCalledWith({
      organizationId,
      projectId,
      personId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      purpose: 'EXECUTION_START',
      operationKind: 'COLD_SPRAY',
      travelerRevisionOperationId: revisionOperationId,
      idempotencyKey: 'mes4b-disposition-start:mes2-start',
    });
    expect(context.store.appendDispositionOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        ncrId,
        operationInstanceId: dispositionOperationId,
        competencyAuthorizationDecisionId: decisionId,
      }),
    );
  });

  it('preserves the explicit MES0 fallback with a null decision link', async () => {
    const context = createService({ mode: 'MES0_FALLBACK' });

    await context.service.appendDispositionOperation(
      principal,
      ncrId,
      request,
      'mes4b-disposition-fallback',
    );

    expect(context.store.appendDispositionOperation).toHaveBeenCalledWith(
      expect.objectContaining({ competencyAuthorizationDecisionId: null }),
    );
  });

  it('fails closed when MES0 fallback is requested for a non-allowlisted person', async () => {
    const context = createService({ mode: 'MES0_FALLBACK' });

    await expect(
      context.service.appendDispositionOperation(
        {
          ...principal,
          personId: '0190f0e5-0000-7000-a000-00000000f010',
        },
        ncrId,
        request,
        'mes4b-disposition-not-allowlisted',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'START_CHECK_FAILED' },
    });
    expect(context.store.appendDispositionOperation).not.toHaveBeenCalled();
  });

  it('fails closed before the NCR store when competency refuses the actor', async () => {
    const context = createService({
      mode: 'MES2',
      decision: {
        id: decisionId,
        authorized: false,
        refusalCode: 'QUALIFICATION_EXPIRED',
        refusalMessage: 'The qualification expired before authorization.',
      },
    });

    await expect(
      context.service.appendDispositionOperation(
        principal,
        ncrId,
        request,
        'mes4b-disposition-refused',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'QUALIFICATION_EXPIRED' },
    });
    expect(context.store.appendDispositionOperation).not.toHaveBeenCalled();
  });
});
