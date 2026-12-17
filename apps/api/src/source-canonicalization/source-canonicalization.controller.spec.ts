// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { RequestMethod, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../infrastructure/database/prisma.service', () => ({
  Prisma: { join: vi.fn(), sql: vi.fn() },
  PrismaService: Symbol('PrismaService'),
}));

import { SourceCanonicalizationController } from './source-canonicalization.controller';
import type { SourceCanonicalizationService } from './source-canonicalization.service';
import { REQUIRED_ACTION_METADATA } from '../policy/require-action.decorator';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const documentRevisionId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const principal = {
  organizationId: '018f4d9a-7b2c-7e31-8f43-100000000001',
  personId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  sessionId: '018f4d9a-7b2c-7e31-8f43-100000000004',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
} as AuthenticatedPrincipal;

describe('SourceCanonicalizationController', () => {
  it('exposes nested canonicalization and explicit governed release routes with existing policy actions', () => {
    const create = SourceCanonicalizationController.prototype.create;
    const list = SourceCanonicalizationController.prototype.list;
    const release = SourceCanonicalizationController.prototype.release;
    expect(Reflect.getMetadata(PATH_METADATA, release)).toBe(':sourceIntakeId/release');
    expect(Reflect.getMetadata(METHOD_METADATA, release)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(REQUIRED_ACTION_METADATA, release)).toBe(
      'tailoring.canonical_source.freeze',
    );

    expect(
      Reflect.getMetadata(PATH_METADATA, SourceCanonicalizationController as Type<unknown>),
    ).toBe('projects/:projectId/source-intakes/canonicalizations');
    expect(Reflect.getMetadata(METHOD_METADATA, create)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(REQUIRED_ACTION_METADATA, create)).toBe(
      'tailoring.canonical_source.freeze',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, list)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(REQUIRED_ACTION_METADATA, list)).toBe(
      'tailoring.source_intake.read',
    );
  });

  it('passes only the route, body, and Idempotency-Key header to the service', async () => {
    const body = { sourceIntakeId, documentRevisionId };
    const canonicalizations = {
      create: vi.fn().mockResolvedValue({ outcome: 'SUCCEEDED', attempt: { state: 'SUCCEEDED' } }),
      list: vi.fn().mockResolvedValue({ items: [], complete: true }),
    };
    const controller = new SourceCanonicalizationController(
      canonicalizations as unknown as SourceCanonicalizationService,
    );

    await controller.create(principal, projectId, 'canonicalization-key-0001', body);
    await controller.list(principal, projectId);

    expect(canonicalizations.create).toHaveBeenCalledWith(
      principal,
      projectId,
      body,
      'canonicalization-key-0001',
    );
    expect(canonicalizations.list).toHaveBeenCalledWith(principal, projectId, {});
  });
});
