// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DirectoryController } from './directory.controller';
import type { DirectoryService } from './directory.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000020',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Alex Admin',
  email: 'alex.admin@synthetic.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};

describe('directory controller', () => {
  it('scopes reads and assignments to the authenticated principal', async () => {
    const service = {
      snapshot: vi.fn().mockResolvedValue({
        sites: [],
        people: [],
        roles: [],
      }),
      assignRole: vi.fn().mockResolvedValue({
        id: '0190f000-0000-7000-8000-000000000050',
      }),
    } as unknown as DirectoryService;
    const controller = new DirectoryController(service);
    const request = {
      personId: '0190f000-0000-7000-8000-000000000021',
      roleId: '0190f000-0000-7000-8000-000000000030',
    };

    await controller.snapshot(principal);
    await controller.assignRole(principal, request);

    expect(service.snapshot).toHaveBeenCalledWith(principal);
    expect(service.assignRole).toHaveBeenCalledWith(principal, request);
  });

  it('rejects malformed assignment bodies', () => {
    const controller = new DirectoryController({
      snapshot: vi.fn(),
      assignRole: vi.fn(),
    } as unknown as DirectoryService);

    expect(() => controller.assignRole(principal, {})).toThrow(ForgeOpsError);
  });
});
