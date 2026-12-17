// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  RiskCreateRequestSchema,
  RiskIdParamSchema,
  RiskListQuerySchema,
  RiskRevisionIdParamSchema,
  RiskRevisionSchema,
  computeRiskScore,
  formatRiskDisplayId,
  riskTransitionAllowed,
} from './risks';

const request = {
  projectId: '0190f000-0000-7000-8000-000000000001',
  title: 'Synthetic contamination',
  description: 'A synthetic seal could permit contamination.',
  cause: 'Synthetic seal wear',
  event: 'Contamination enters the process',
  consequence: 'The synthetic build fails qualification',
  likelihood: 3,
  severity: 4,
  detectability: 2,
  mitigationOwnerPersonId: '0190f000-0000-7000-8000-000000000003',
  mitigationPlan: 'Inspect and replace the synthetic seal.',
  residualLikelihood: 2,
  residualSeverity: 3,
  reviewDate: '2026-09-15T10:00:00.000Z',
  state: 'OPEN' as const,
  rationale: 'Initial synthetic risk assessment.',
};

describe('M2.5 risk contracts', () => {
  it('formats stable risk display ids and computes bounded scores', () => {
    expect(formatRiskDisplayId(7)).toBe('RISK-000007');
    expect(computeRiskScore(3, 4)).toBe(12);
    expect(() => computeRiskScore(0, 4)).toThrow();
  });

  it('requires risks to start OPEN and residual ratings to be paired', () => {
    expect(RiskCreateRequestSchema.safeParse(request).success).toBe(true);
    expect(RiskCreateRequestSchema.safeParse({ ...request, state: 'MITIGATING' }).success).toBe(
      false,
    );
    expect(RiskCreateRequestSchema.safeParse({ ...request, residualSeverity: null }).success).toBe(
      false,
    );
  });

  it('validates stored current and residual score equations', () => {
    const { projectId: _projectId, ...revisionFields } = request;
    void _projectId;
    const revision = {
      ...revisionFields,
      id: '0190f000-0000-7000-8000-000000000010',
      organizationId: '0190f000-0000-7000-8000-000000000011',
      riskId: '0190f000-0000-7000-8000-000000000012',
      revisionNumber: 1,
      riskScore: 12,
      residualScore: 6,
      recordedByPersonId: '0190f000-0000-7000-8000-000000000013',
      predecessorRevisionId: null,
      createdAt: '2026-08-15T10:00:00.000Z',
    };
    expect(RiskRevisionSchema.safeParse(revision).success).toBe(true);
    expect(RiskRevisionSchema.safeParse({ ...revision, riskScore: 11 }).success).toBe(false);
  });

  it('enforces the server-owned risk transition contract', () => {
    expect(riskTransitionAllowed('OPEN', 'MITIGATING')).toBe(true);
    expect(riskTransitionAllowed('CLOSED', 'MITIGATING')).toBe(false);
    expect(riskTransitionAllowed('ACCEPTED', 'OPEN')).toBe(true);
  });

  it('rejects unknown risk list states', () => {
    expect(
      RiskListQuerySchema.safeParse({ projectId: request.projectId, state: 'MITIGATING' }).success,
    ).toBe(true);
    expect(
      RiskListQuerySchema.safeParse({ projectId: request.projectId, state: 'UNKNOWN' }).success,
    ).toBe(false);
  });

  it('RiskIdParamSchema and RiskRevisionIdParamSchema accept UUIDs and reject non-UUIDs', () => {
    const valid = '0190f000-0000-7000-8000-000000000500';
    expect(RiskIdParamSchema.safeParse(valid).success).toBe(true);
    expect(RiskRevisionIdParamSchema.safeParse(valid).success).toBe(true);
    expect(RiskIdParamSchema.safeParse('not-a-uuid').success).toBe(false);
    expect(RiskRevisionIdParamSchema.safeParse('').success).toBe(false);
    expect(RiskIdParamSchema.safeParse('123').success).toBe(false);
  });
});
