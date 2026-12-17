// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { REQUIRED_ACTION_METADATA } from '../policy/require-action.decorator';
import { ConversationalAiController } from './conversational-ai.controller';
import type { ConversationalAiService } from './conversational-ai.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000002',
  sessionId: '0190f000-0000-7000-8000-000000000003',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function harness() {
  const service = {
    answer: vi.fn().mockResolvedValue({}),
    draftDecision: vi.fn().mockResolvedValue({}),
    rejectDecisionProposal: vi.fn().mockResolvedValue({}),
  };
  return {
    controller: new ConversationalAiController(
      service as unknown as Pick<
        ConversationalAiService,
        'answer' | 'draftDecision' | 'rejectDecisionProposal'
      >,
    ),
    service,
  };
}

describe('ConversationalAiController', () => {
  it('requires the role-restricted assistant permission for provider-backed conversation', () => {
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, ConversationalAiController.prototype.answer),
    ).toBe('tailoring.assistant.request');
  });

  it('validates a conversational request before delegation', async () => {
    const { controller, service } = harness();

    await controller.answer(principal, { q: 'What is waiting on me?' });
    expect(service.answer).toHaveBeenCalledWith(principal, {
      q: 'What is waiting on me?',
      scope: { kind: 'ORGANIZATION' },
    });

    expect(() => controller.answer(principal, { q: '' })).toThrow();
    expect(service.answer).toHaveBeenCalledTimes(1);
  });

  it('validates human rejection commands before delegation', async () => {
    const { controller, service } = harness();
    const request = {
      proposalId: '0190f000-0000-7000-8000-000000000004',
      reason: 'Synthetic proposal requires human rework.',
    };

    await controller.rejectDecisionProposal(principal, request);
    expect(service.rejectDecisionProposal).toHaveBeenCalledWith(principal, request);
    expect(() =>
      controller.rejectDecisionProposal(principal, { ...request, reason: '' }),
    ).toThrow();
  });
});
