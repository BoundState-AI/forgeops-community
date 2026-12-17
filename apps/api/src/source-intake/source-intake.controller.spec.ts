// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { SourceIntakeController } from './source-intake.controller';
import type { SourceIntakeService } from './source-intake.service';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const principal = {
  organizationId: '018f4d9a-7b2c-7e31-8f43-100000000001',
  personId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  sessionId: '018f4d9a-7b2c-7e31-8f43-100000000004',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
} as AuthenticatedPrincipal;

describe('SourceIntakeController', () => {
  it('creates metadata intent without accepting source bytes in the JSON request', async () => {
    const service = { createIntent: vi.fn().mockResolvedValue({ id: sourceId }) };
    const controller = new SourceIntakeController(service as unknown as SourceIntakeService);
    const metadata = {
      fileName: 'synthetic.txt',
      mediaType: 'text/plain',
      byteLength: 16,
      clientSha256: null,
      retention: { policy: 'PROJECT_LIFETIME' },
    };

    await controller.createIntent(principal, projectId, 'intent-key-0001', metadata);

    expect(service.createIntent).toHaveBeenCalledWith(
      principal,
      projectId,
      metadata,
      'intent-key-0001',
    );
  });
});
