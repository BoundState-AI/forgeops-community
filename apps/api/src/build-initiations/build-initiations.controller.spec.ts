// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { REQUIRED_ACTION_METADATA } from '../policy/require-action.decorator';
import { BuildInitiationsController } from './build-initiations.controller';
import type { BuildInitiationsService } from './build-initiations.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-30T23:59:59.000Z',
};

describe('BUILD-02 build initiations controller', () => {
  it('forwards list, get, create, step update, validation, and release context intact', async () => {
    const service = {
      list: vi.fn().mockResolvedValue({ drafts: [] }),
      get: vi.fn().mockResolvedValue({}),
      getReleaseReceipt: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
      updateStep: vi.fn().mockResolvedValue({}),
      validate: vi.fn().mockResolvedValue({}),
      release: vi.fn().mockResolvedValue({}),
    } as unknown as BuildInitiationsService;
    const controller = new BuildInitiationsController(service);
    const initiationId = '0190f000-0000-7000-8000-000000000180';
    const createBody = { scope: {}, explicitUnknowns: [] };
    const updateBody = { step: 'TEAM', expectedVersion: 3 };
    const validateBody = { expectedVersion: 4 };
    const releaseBody = {
      contractVersion: 1,
      expectedVersion: 4,
      draftDigestSha256: 'a'.repeat(64),
      validationDigestSha256: 'b'.repeat(64),
      acknowledgedUnknownPaths: [],
    };

    await controller.list(principal);
    await controller.get(principal, initiationId);
    await controller.getReleaseReceipt(principal, initiationId);
    await controller.create(principal, createBody, 'build02:create:0001');
    await controller.updateStep(principal, initiationId, 'TEAM', updateBody, 'build02:update:0001');
    await controller.validate(principal, initiationId, validateBody);
    await controller.release(principal, initiationId, releaseBody, 'build02:release:0001');

    expect(service.list).toHaveBeenCalledWith(principal);
    expect(service.get).toHaveBeenCalledWith(principal, initiationId);
    expect(service.getReleaseReceipt).toHaveBeenCalledWith(principal, initiationId);
    expect(service.create).toHaveBeenCalledWith(principal, createBody, 'build02:create:0001');
    expect(service.updateStep).toHaveBeenCalledWith(
      principal,
      initiationId,
      'TEAM',
      updateBody,
      'build02:update:0001',
    );
    expect(service.validate).toHaveBeenCalledWith(principal, initiationId, validateBody);
    expect(service.release).toHaveBeenCalledWith(
      principal,
      initiationId,
      releaseBody,
      'build02:release:0001',
    );
  });

  it('passes missing idempotency headers as empty values for typed service rejection', async () => {
    const service = {
      create: vi.fn().mockResolvedValue({}),
      updateStep: vi.fn().mockResolvedValue({}),
      release: vi.fn().mockResolvedValue({}),
    } as unknown as BuildInitiationsService;
    const controller = new BuildInitiationsController(service);
    const initiationId = '0190f000-0000-7000-8000-000000000180';

    await controller.create(principal, {}, undefined);
    await controller.updateStep(principal, initiationId, 'SCOPE', {}, undefined);
    await controller.release(principal, initiationId, {}, undefined);

    expect(service.create).toHaveBeenCalledWith(principal, {}, '');
    expect(service.updateStep).toHaveBeenCalledWith(principal, initiationId, 'SCOPE', {}, '');
    expect(service.release).toHaveBeenCalledWith(principal, initiationId, {}, '');
  });

  it('declares the exact BUILD-02 policy action on every endpoint', () => {
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, BuildInitiationsController.prototype.list),
    ).toBe('build.initiation.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, BuildInitiationsController.prototype.get),
    ).toBe('build.initiation.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, BuildInitiationsController.prototype.create),
    ).toBe('build.initiation.create');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        BuildInitiationsController.prototype.updateStep,
      ),
    ).toBe('build.initiation.update');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, BuildInitiationsController.prototype.validate),
    ).toBe('build.initiation.validate');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, BuildInitiationsController.prototype.release),
    ).toBe('build.initiation.release');
  });

  it('declares validation as an explicit HTTP 200 response', () => {
    expect(
      Reflect.getMetadata(
        HTTP_CODE_METADATA,
        BuildInitiationsController.prototype.validate,
      ) as unknown,
    ).toBe(HttpStatus.OK);
    expect(
      Reflect.getMetadata(
        HTTP_CODE_METADATA,
        BuildInitiationsController.prototype.release,
      ) as unknown,
    ).toBe(HttpStatus.OK);
  });
});
