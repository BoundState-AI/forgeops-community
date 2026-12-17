// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { evaluatePolicy } from '@forgeops/policy';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PolicyService } from '../policy/policy.service';
import { PrismaAiCitationResolver } from './ai-citation.resolver';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const RECORD_ID = '0190f000-0000-7000-8000-000000000004';
const REVISION_ID = '0190f000-0000-7000-8000-000000000005';

function principal(roleKeys: AuthenticatedPrincipal['roleKeys']): AuthenticatedPrincipal {
  return {
    organizationId: ORGANIZATION_ID,
    personId: PERSON_ID,
    sessionId: SESSION_ID,
    displayName: 'Synthetic Principal',
    email: 'principal@synthetic.invalid',
    roleKeys,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

describe('PrismaAiCitationResolver', () => {
  it('denies a narrative citation before database access for a viewer', async () => {
    const prisma = {
      narrativeDocumentArtifact: { findFirst: vi.fn() },
      narrativeDocumentDraft: { findFirst: vi.fn() },
    } as unknown as PrismaService;
    const resolver = new PrismaAiCitationResolver(prisma, new PolicyService(evaluatePolicy));

    await expect(
      resolver.resolveAndCheck(principal([]), {
        recordKind: 'NARRATIVE_DOCUMENT',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('DENIED');
    expect(prisma.narrativeDocumentArtifact.findFirst).not.toHaveBeenCalled();
  });

  it('authorizes an exact current narrative artifact for an engineer', async () => {
    const prisma = {
      narrativeDocumentArtifact: { findFirst: vi.fn().mockResolvedValue({ version: 2 }) },
      narrativeDocumentDraft: { findFirst: vi.fn().mockResolvedValue({ version: 2 }) },
    } as unknown as PrismaService;
    const resolver = new PrismaAiCitationResolver(prisma, new PolicyService(evaluatePolicy));

    await expect(
      resolver.resolveAndCheck(principal(['ENGINEER']), {
        recordKind: 'NARRATIVE_DOCUMENT',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('AUTHORIZED');
  });

  it('marks a superseded work snapshot stale', async () => {
    const prisma = {
      workItemVersionSnapshot: { findFirst: vi.fn().mockResolvedValue({ version: 3 }) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ version: 4 }) },
    } as unknown as PrismaService;
    const resolver = new PrismaAiCitationResolver(prisma, new PolicyService(evaluatePolicy));

    await expect(
      resolver.resolveAndCheck(principal([]), {
        recordKind: 'WORK_ITEM',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('STALE');
  });

  it('authorizes an exact source requirement revision', async () => {
    const prisma = {
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: RECORD_ID }) },
    } as unknown as PrismaService;
    const resolver = new PrismaAiCitationResolver(prisma, new PolicyService(evaluatePolicy));

    await expect(
      resolver.resolveAndCheck(principal([]), {
        recordKind: 'SOURCE_REQUIREMENT',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('AUTHORIZED');
  });

  it('returns unavailable when revision storage cannot be checked', async () => {
    const prisma = {
      sourceRequirement: { findFirst: vi.fn().mockRejectedValue(new Error('unavailable')) },
    } as unknown as PrismaService;
    const resolver = new PrismaAiCitationResolver(prisma, new PolicyService(evaluatePolicy));

    await expect(
      resolver.resolveAndCheck(principal([]), {
        recordKind: 'SOURCE_REQUIREMENT',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('UNAVAILABLE');
  });

  it('distinguishes policy-service uncertainty from an ordinary denial', async () => {
    const prisma = {} as PrismaService;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'DENY', reason: 'policy-service-unavailable' }),
    } as unknown as PolicyService;
    const resolver = new PrismaAiCitationResolver(prisma, policy);

    await expect(
      resolver.resolveAndCheck(principal([]), {
        recordKind: 'WORK_ITEM',
        recordId: RECORD_ID,
        revisionId: REVISION_ID,
      }),
    ).resolves.toBe('UNAVAILABLE');
  });
});
