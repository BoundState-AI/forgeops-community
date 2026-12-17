// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  DecisionCreateRequestSchema,
  DecisionIdParamSchema,
  DecisionRevisionIdParamSchema,
  DecisionListQuerySchema,
  formatDecisionDisplayId,
} from './decisions';

const request = {
  projectId: '0190f000-0000-7000-8000-000000000001',
  question: 'Choose the synthetic qualification route?',
  context: 'A bounded pilot needs one route.',
  constraints: 'Use synthetic evidence only.',
  selectedOption: 'Route A',
  rationale: 'Route A preserves the revision pins.',
  evidenceSummary: 'The synthetic review supports Route A.',
  dissentOrUncertainty: null,
  decisionOwnerPersonId: '0190f000-0000-7000-8000-000000000002',
  decisionAuthorityPersonId: '0190f000-0000-7000-8000-000000000003',
  decisionDate: '2026-08-15T10:00:00.000Z',
  reconsiderationTrigger: null,
  reviewDate: null,
  alternatives: [
    { label: 'Route A', description: 'Pinned route', selected: true },
    { label: 'Route B', description: 'Rejected route', selected: false },
  ],
  consultedPersonIds: ['0190f000-0000-7000-8000-000000000004'],
};

describe('M2.5 decision contracts', () => {
  it('accepts UUID decision and revision route parameters', () => {
    expect(DecisionIdParamSchema.safeParse(request.projectId).success).toBe(true);
    expect(DecisionRevisionIdParamSchema.safeParse(request.projectId).success).toBe(true);
    expect(DecisionIdParamSchema.safeParse('not-a-uuid').success).toBe(false);
  });

  it('formats stable decision display ids', () => {
    expect(formatDecisionDisplayId(42)).toBe('DEC-000042');
  });

  it('accepts exactly one alternative matching the selected option', () => {
    expect(DecisionCreateRequestSchema.parse(request).selectedOption).toBe('Route A');
  });

  it('rejects zero or multiple selected alternatives', () => {
    expect(
      DecisionCreateRequestSchema.safeParse({
        ...request,
        alternatives: request.alternatives.map((alternative) => ({
          ...alternative,
          selected: false,
        })),
      }).success,
    ).toBe(false);
    expect(
      DecisionCreateRequestSchema.safeParse({
        ...request,
        alternatives: request.alternatives.map((alternative) => ({
          ...alternative,
          selected: true,
        })),
      }).success,
    ).toBe(false);
  });

  it('rejects a selected option that does not match its alternative', () => {
    expect(
      DecisionCreateRequestSchema.safeParse({ ...request, selectedOption: 'Route B' }).success,
    ).toBe(false);
  });

  it('rejects duplicate consulted participants and unknown fields', () => {
    expect(
      DecisionCreateRequestSchema.safeParse({
        ...request,
        consultedPersonIds: [request.consultedPersonIds[0], request.consultedPersonIds[0]],
      }).success,
    ).toBe(false);
    expect(
      DecisionCreateRequestSchema.safeParse({ ...request, organizationId: request.projectId })
        .success,
    ).toBe(false);
  });

  it('requires a tenant-scoped project list filter', () => {
    expect(DecisionListQuerySchema.safeParse({ projectId: request.projectId }).success).toBe(true);
    expect(DecisionListQuerySchema.safeParse({}).success).toBe(false);
  });
});
