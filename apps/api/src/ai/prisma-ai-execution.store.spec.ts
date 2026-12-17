// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AiExecutionRecordInput } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaAiExecutionStore } from './prisma-ai-execution.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const ASSISTANT_RUN_ID = '0190f000-0000-7000-8000-000000000004';

function input(): AiExecutionRecordInput {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: SESSION_ID,
    correlationId: 'synthetic-correlation',
    task: 'TAILORING_PROPOSAL',
    providerKind: 'fake',
    model: 'fake-deterministic',
    engine: 'in-process',
    promptTemplateVersion: 'tailoring-assist/v2',
    inputReference: { assistantRunId: ASSISTANT_RUN_ID, inputSha256: 'a'.repeat(64) },
    retrievalScope: { kind: 'NONE' },
    policyContext: {
      action: 'tailoring.assistant.request',
      roles: ['ENGINEER'],
      permissionVersion: null,
    },
    outputHash: 'b'.repeat(64),
    citations: [],
    tokenUsage: null,
    cost: null,
    latencyMs: 1,
    limitations: 'Synthetic store fixture.',
    outcome: 'SUCCEEDED',
    failureCode: null,
    assistantRunId: ASSISTANT_RUN_ID,
    extractionRunId: null,
    aiInteractionRunId: null,
  };
}

function storeWith(prisma: object): PrismaAiExecutionStore {
  return new PrismaAiExecutionStore(prisma as PrismaService);
}

describe('M3.1: Prisma AI execution store', () => {
  it('fails closed for missing, malformed, or unknown tenant AI policy', async () => {
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ securityConfiguration: { ai: { allowedProviders: [] } } })
      .mockResolvedValueOnce({
        securityConfiguration: { ai: { allowedProviders: [{ kind: 'unknown' }] } },
      })
      .mockResolvedValueOnce({
        securityConfiguration: {
          ai: { allowedProviders: [{ kind: 'fake', unexpected: true }] },
        },
      });
    const store = storeWith({ organization: { findUnique } });

    for (let index = 0; index < 4; index += 1) {
      await expect(
        store.getAllowedProviderKinds(ORGANIZATION_ID, 'TAILORING_PROPOSAL'),
      ).resolves.toEqual([]);
    }
  });

  it('returns only explicit provider entries applicable to the requested task', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      securityConfiguration: {
        fixture: true,
        ai: {
          allowedProviders: [
            { kind: 'fake', tasks: ['TAILORING_PROPOSAL'] },
            { kind: 'oracle', tasks: ['ORACLE_EXTRACTION_SUBMIT'] },
            { kind: 'fake', tasks: ['TAILORING_PROPOSAL'] },
          ],
        },
      },
    });
    const store = storeWith({ organization: { findUnique } });

    await expect(
      store.getAllowedProviderKinds(ORGANIZATION_ID, 'TAILORING_PROPOSAL'),
    ).resolves.toEqual(['fake']);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: ORGANIZATION_ID },
      select: { securityConfiguration: true },
    });
  });

  it('validates the complete record before the sole create path', async () => {
    const create = vi.fn().mockResolvedValue({
      ...input(),
      id: '0190f000-0000-7000-8000-000000000005',
      occurredAt: new Date('2026-08-16T00:00:00.000Z'),
      inputReference: { assistantRunId: ASSISTANT_RUN_ID, inputSha256: 'a'.repeat(64) },
      retrievalScope: { kind: 'NONE' },
      policyContext: {
        action: 'tailoring.assistant.request',
        roles: ['ENGINEER'],
        permissionVersion: null,
      },
      citations: [],
    });
    const store = storeWith({ aiExecutionRecord: { create } });

    await expect(store.append(input())).resolves.toMatchObject({
      organizationId: ORGANIZATION_ID,
      engine: 'in-process',
      outcome: 'SUCCEEDED',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: ORGANIZATION_ID,
          engine: 'in-process',
        }),
      }),
    );
  });

  it('rejects invalid hashes without touching Prisma', async () => {
    const create = vi.fn();
    const store = storeWith({ aiExecutionRecord: { create } });

    await expect(
      store.append({
        ...input(),
        inputReference: { assistantRunId: ASSISTANT_RUN_ID, inputSha256: 'not-a-hash' },
      }),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
