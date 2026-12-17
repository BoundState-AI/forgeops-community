// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ProgramsController } from './programs.controller';
import type { ProgramsService } from './programs.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};

describe('programs controller', () => {
  it('passes the whole authenticated principal to the service', async () => {
    const service = {
      portfolio: vi.fn().mockResolvedValue({
        programs: [],
      }),
    } as unknown as ProgramsService;
    const controller = new ProgramsController(service);

    await expect(controller.portfolio(principal)).resolves.toEqual({ programs: [] });
    expect(service.portfolio).toHaveBeenCalledWith(principal);
  });

  it('forwards setup reads and mutations with path and idempotency context intact', async () => {
    const programId = '0190f000-0000-7000-8000-000000000080';
    const projectId = '0190f000-0000-7000-8000-000000000090';
    const body = { name: 'Synthetic', description: 'Fictional.' };
    const service = {
      setupPortfolio: vi.fn().mockResolvedValue({ programs: [] }),
      createProgram: vi.fn().mockResolvedValue({}),
      createProject: vi.fn().mockResolvedValue({}),
      createProjectMembership: vi.fn().mockResolvedValue({}),
    } as unknown as ProgramsService;
    const controller = new ProgramsController(service);

    await controller.setupPortfolio(principal);
    await controller.createProgram(principal, body, 'build01:program:0001');
    await controller.createProject(principal, programId, body, 'build01:project:0001');
    await controller.createProjectMembership(principal, projectId, body, 'build01:membership:0001');

    expect(service.setupPortfolio).toHaveBeenCalledWith(principal);
    expect(service.createProgram).toHaveBeenCalledWith(principal, body, 'build01:program:0001');
    expect(service.createProject).toHaveBeenCalledWith(
      principal,
      programId,
      body,
      'build01:project:0001',
    );
    expect(service.createProjectMembership).toHaveBeenCalledWith(
      principal,
      projectId,
      body,
      'build01:membership:0001',
    );
  });

  it('passes a missing idempotency header as an empty value for typed rejection', async () => {
    const service = {
      createProgram: vi.fn().mockResolvedValue({}),
    } as unknown as ProgramsService;
    const controller = new ProgramsController(service);

    await controller.createProgram(principal, {}, undefined);
    expect(service.createProgram).toHaveBeenCalledWith(principal, {}, '');
  });
});
