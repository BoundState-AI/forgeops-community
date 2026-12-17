// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { PolicyService } from '../policy/policy.service';
import { MesCompetencyService } from './mes-competency.service';
import type { MesCompetencyStore } from './mes-competency.store';

const organizationId = '0190f0e5-0000-7000-a000-00000000e001';
const projectId = '0190f0e5-0000-7000-a000-00000000e002';
const personId = '0190f0e5-0000-7000-a000-00000000e003';
const sessionId = '0190f0e5-0000-7000-a000-00000000e006';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic MES2 Engineer',
  email: 'mes2-engineer@synthetic.invalid',
  roleKeys: ['MANUFACTURING_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function createService(store: Partial<MesCompetencyStore>, effect: 'ALLOW' | 'DENY' = 'ALLOW') {
  const policy = {
    decide: vi.fn().mockReturnValue({ effect, reason: effect === 'DENY' ? 'denied' : undefined }),
  } as unknown as PolicyService;
  return new MesCompetencyService(store as MesCompetencyStore, policy);
}

describe('MES2 competency service refusal paths', () => {
  it('refuses mutations without an Idempotency-Key before store delegation', async () => {
    const createSkill = vi.fn();
    await expect(
      createService({ createSkill }).createSkill(
        principal,
        {
          displayId: 'SKL-SYN-MES2-001',
          name: 'Synthetic cold spray operate',
          description: 'Synthetic skill for MES2 unit coverage.',
        },
        'short',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
    expect(createSkill).not.toHaveBeenCalled();
  });

  it('refuses forbidden principals before store delegation', async () => {
    const authorize = vi.fn();
    await expect(
      createService({ authorize }, 'DENY').authorize(
        principal,
        {
          projectId,
          personId,
          purpose: 'EXECUTION_START',
          operationKind: 'COLD_SPRAY',
        },
        'mes2-authorize-forbidden',
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(authorize).not.toHaveBeenCalled();
  });

  it('refuses sessionless mutations before store delegation', async () => {
    const createSkill = vi.fn();
    const sessionless = { ...principal, sessionId: '' } as AuthenticatedPrincipal;
    await expect(
      createService({ createSkill }).createSkill(
        sessionless,
        {
          displayId: 'SKL-SYN-MES2-002',
          name: 'Synthetic dimensional inspect',
          description: 'Synthetic skill for MES2 session refusal coverage.',
        },
        'mes2-skill-sessionless',
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(createSkill).not.toHaveBeenCalled();
  });

  it('propagates expired authorization refusals from authorizeForExecution', async () => {
    const authorizeExecutionBoundary = vi.fn().mockRejectedValue(
      new ForgeOpsError('CONFLICT', 'The qualification expired before authorization.', {
        code: 'QUALIFICATION_EXPIRED',
      }),
    );
    await expect(
      createService({ authorizeExecutionBoundary }).authorizeForExecution({
        organizationId,
        projectId,
        personId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        purpose: 'EXECUTION_START',
        operationKind: 'COLD_SPRAY',
        travelerRevisionOperationId: '0190f0e5-0000-7000-a000-00000000e0aa',
        idempotencyKey: 'mes2-exec-expired-auth',
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'QUALIFICATION_EXPIRED' },
    });
    expect(authorizeExecutionBoundary).toHaveBeenCalledOnce();
  });
});
