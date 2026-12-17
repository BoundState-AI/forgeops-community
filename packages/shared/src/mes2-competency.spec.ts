// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  MES2_CONTRACT_VERSION,
  MES2_SYNTHETIC_VISIBILITY,
  Mes2AuthorizeRequestSchema,
  applyMes2LifecycleStatus,
  deriveMes2CompetencyMatrix,
  evaluateMes2Authorization,
  evaluateMes2DeputyAt,
  evaluateMes2QualificationAt,
  type Mes2AuthorizationContext,
  type Mes2OperationCompetencyRequirement,
  type Mes2PersonQualification,
  type Mes2QualificationEvidence,
  type Mes2QualificationScopeRevision,
} from './mes2-competency';

const ORG = '0190f0e5-0000-7000-a000-00000000c201';
const PROJECT = '0190f0e5-0000-7000-a000-00000000c202';
const PERSON = '0190f0e5-0000-7000-a000-00000000c203';
const OTHER = '0190f0e5-0000-7000-a000-00000000c204';
const SCOPE_REV = '0190f0e5-0000-7000-a000-00000000c205';
const QUAL = '0190f0e5-0000-7000-a000-00000000c206';
const REQ = '0190f0e5-0000-7000-a000-00000000c207';
const DELEGATION = '0190f0e5-0000-7000-a000-00000000c208';
const EVIDENCE = '0190f0e5-0000-7000-a000-00000000c209';
const EV_RECORD = '0190f0e5-0000-7000-a000-00000000c20a';
const OTHER_SCOPE_REV = '0190f0e5-0000-7000-a000-00000000c20b';
const DIGEST = 'a'.repeat(64);

function revision(
  overrides: Partial<Mes2QualificationScopeRevision> = {},
): Mes2QualificationScopeRevision {
  return {
    kind: 'MES2_QUALIFICATION_SCOPE_REVISION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: SCOPE_REV,
    organizationId: ORG,
    projectId: PROJECT,
    scopeId: '0190f0e5-0000-7000-a000-00000000c210',
    revisionNumber: 1,
    operationKinds: ['COLD_SPRAY'],
    processFamily: 'synthetic-industrial-pump-cover',
    buyoffRoles: ['OPERATOR'],
    skillIds: [],
    certificationIds: [],
    requiresEvidence: true,
    contentDigestSha256: DIGEST,
    effectiveAt: '2026-01-01T00:00:00.000Z',
    supersedesRevisionId: null,
    visibility: MES2_SYNTHETIC_VISIBILITY,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function qualification(overrides: Partial<Mes2PersonQualification> = {}): Mes2PersonQualification {
  return {
    kind: 'MES2_PERSON_QUALIFICATION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: QUAL,
    organizationId: ORG,
    projectId: PROJECT,
    personId: PERSON,
    scopeRevisionId: SCOPE_REV,
    skillId: null,
    certificationId: null,
    status: 'ACTIVE',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    evidenceRequired: true,
    evidenceSatisfied: true,
    visibility: MES2_SYNTHETIC_VISIBILITY,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function requirement(
  overrides: Partial<Mes2OperationCompetencyRequirement> = {},
): Mes2OperationCompetencyRequirement {
  return {
    kind: 'MES2_OPERATION_COMPETENCY_REQUIREMENT',
    contractVersion: MES2_CONTRACT_VERSION,
    id: REQ,
    organizationId: ORG,
    projectId: PROJECT,
    travelerRevisionOperationId: '0190f0e5-0000-7000-a000-00000000c211',
    operationKind: 'COLD_SPRAY',
    purpose: 'EXECUTION_START',
    buyoffRole: null,
    requiredScopeRevisionIds: [SCOPE_REV],
    allowDeputy: false,
    independenceRequired: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function evidence(): Mes2QualificationEvidence {
  return {
    kind: 'MES2_QUALIFICATION_EVIDENCE',
    contractVersion: MES2_CONTRACT_VERSION,
    id: EVIDENCE,
    organizationId: ORG,
    projectId: PROJECT,
    qualificationId: QUAL,
    evidenceRecordId: EV_RECORD,
    contentDigestSha256: DIGEST,
    boundAt: '2026-01-01T00:00:00.000Z',
    actorPersonId: PERSON,
    actorSessionId: '0190f0e5-0000-7000-a000-00000000c212',
  };
}

function baseContext(overrides: Partial<Mes2AuthorizationContext> = {}): Mes2AuthorizationContext {
  return {
    organizationId: ORG,
    projectId: PROJECT,
    personId: PERSON,
    purpose: 'EXECUTION_START',
    operationKind: 'COLD_SPRAY',
    buyoffRole: null,
    asOf: '2026-06-01T00:00:00.000Z',
    requirements: [requirement()],
    qualifications: [qualification()],
    scopeRevisions: [revision()],
    evidenceByQualificationId: new Map([[QUAL, [evidence()]]]),
    delegations: [],
    priorBuyoffPersonIds: [],
    ...overrides,
  };
}

describe('MES2: TRN-02 deterministic expiry and lifecycle', () => {
  it('rejects expired qualifications at asOf', () => {
    const result = evaluateMes2QualificationAt(
      qualification({ expiresAt: '2026-05-01T00:00:00.000Z' }),
      '2026-06-01T00:00:00.000Z',
      [evidence()],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('QUALIFICATION_EXPIRED');
  });

  it('rejects suspended qualifications', () => {
    const result = evaluateMes2QualificationAt(
      qualification({ status: 'SUSPENDED' }),
      '2026-06-01T00:00:00.000Z',
      [evidence()],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('QUALIFICATION_SUSPENDED');
  });

  it.each([
    ['not-an-instant', qualification(), 'INDETERMINATE_INPUT'],
    [
      '2026-06-01T00:00:00.000Z',
      qualification({ effectiveAt: '2026-07-01T00:00:00.000Z' }),
      'QUALIFICATION_NOT_YET_EFFECTIVE',
    ],
    ['2026-06-01T00:00:00.000Z', qualification({ status: 'REVOKED' }), 'QUALIFICATION_REVOKED'],
    [
      '2026-06-01T00:00:00.000Z',
      qualification({ expiresAt: 'not-an-instant' }),
      'INDETERMINATE_INPUT',
    ],
  ] as const)('fails closed for stale or indeterminate qualification state', (asOf, row, code) => {
    const result = evaluateMes2QualificationAt(row, asOf, [evidence()]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(code);
  });

  it('applies suspend/reinstate/revoke transitions fail-closed', () => {
    expect(applyMes2LifecycleStatus('ACTIVE', 'SUSPEND')).toEqual({
      ok: true,
      value: 'SUSPENDED',
    });
    expect(applyMes2LifecycleStatus('SUSPENDED', 'REINSTATE')).toEqual({
      ok: true,
      value: 'ACTIVE',
    });
    const revoked = applyMes2LifecycleStatus('ACTIVE', 'REVOKE');
    expect(revoked.ok).toBe(true);
    if (revoked.ok) expect(revoked.value).toBe('REVOKED');
    expect(applyMes2LifecycleStatus('REVOKED', 'REINSTATE').ok).toBe(false);
  });
});

describe('MES2: TRN-03 authorization function', () => {
  it('rejects authorize payloads whose buyoff role conflicts with their purpose', () => {
    const base = {
      projectId: PROJECT,
      personId: PERSON,
      operationKind: 'COLD_SPRAY' as const,
      priorBuyoffPersonIds: [],
    };

    expect(Mes2AuthorizeRequestSchema.safeParse({ ...base, purpose: 'BUYOFF' }).success).toBe(
      false,
    );
    expect(
      Mes2AuthorizeRequestSchema.safeParse({
        ...base,
        purpose: 'EXECUTION_START',
        buyoffRole: 'OPERATOR',
      }).success,
    ).toBe(false);
    expect(
      Mes2AuthorizeRequestSchema.safeParse({
        ...base,
        purpose: 'BUYOFF',
        buyoffRole: 'OPERATOR',
      }).success,
    ).toBe(true);
  });

  it('authorizes a current qualification with evidence', () => {
    const result = evaluateMes2Authorization(baseContext());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.qualificationIds).toEqual([QUAL]);
      expect(result.value.requirementIds).toEqual([REQ]);
    }
  });

  it('fails closed on scope mismatch', () => {
    const result = evaluateMes2Authorization(
      baseContext({
        operationKind: 'INSPECTION',
        requirements: [requirement({ operationKind: 'INSPECTION' })],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('SCOPE_MISMATCH');
  });

  it('fails closed when evidence is required but missing', () => {
    const result = evaluateMes2Authorization(
      baseContext({
        qualifications: [qualification({ evidenceSatisfied: false })],
        evidenceByQualificationId: new Map(),
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('EVIDENCE_REQUIRED');
  });

  it('fails closed for malformed evidence and unknown or cross-tenant requirements', () => {
    const malformedEvidence = evaluateMes2Authorization(
      baseContext({
        evidenceByQualificationId: new Map([
          [QUAL, [{ ...evidence(), contentDigestSha256: 'not-a-digest' }]],
        ]),
      }),
    );
    expect(malformedEvidence.ok).toBe(false);
    if (!malformedEvidence.ok) expect(malformedEvidence.code).toBe('EVIDENCE_MISMATCH');

    const unknown = evaluateMes2Authorization(baseContext({ requirements: [] }));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe('UNKNOWN_REQUIREMENT');

    const crossTenant = evaluateMes2Authorization(
      baseContext({ requirements: [requirement({ organizationId: OTHER })] }),
    );
    expect(crossTenant.ok).toBe(false);
    if (!crossTenant.ok) expect(crossTenant.code).toBe('UNKNOWN_REQUIREMENT');
  });

  it('authorizes a valid deputy and rejects an invalid one', () => {
    const allowed = evaluateMes2Authorization(
      baseContext({
        personId: OTHER,
        actingAsDeputyForPersonId: PERSON,
        requirements: [requirement({ allowDeputy: true })],
        delegations: [
          {
            kind: 'MES2_DEPUTY_DELEGATION',
            contractVersion: MES2_CONTRACT_VERSION,
            id: DELEGATION,
            organizationId: ORG,
            projectId: PROJECT,
            principalPersonId: PERSON,
            deputyPersonId: OTHER,
            scopeRevisionId: SCOPE_REV,
            effectiveAt: '2026-01-01T00:00:00.000Z',
            expiresAt: '2027-01-01T00:00:00.000Z',
            revokedAt: null,
            rationale: 'Synthetic deputy coverage for spray cell.',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    );
    expect(allowed.ok).toBe(true);

    const denied = evaluateMes2Authorization(
      baseContext({
        personId: OTHER,
        actingAsDeputyForPersonId: PERSON,
        requirements: [requirement({ allowDeputy: true })],
        delegations: [],
      }),
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.code).toBe('DEPUTY_INVALID');
  });

  it('refuses deputy authorization across multiple qualification scopes', () => {
    const result = evaluateMes2Authorization(
      baseContext({
        personId: OTHER,
        actingAsDeputyForPersonId: PERSON,
        requirements: [
          requirement({
            allowDeputy: true,
            requiredScopeRevisionIds: [SCOPE_REV, OTHER_SCOPE_REV],
          }),
        ],
        scopeRevisions: [
          revision(),
          revision({
            id: OTHER_SCOPE_REV,
            scopeId: '0190f0e5-0000-7000-a000-00000000c20c',
          }),
        ],
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('DEPUTY_INVALID');
  });

  it('rejects revoked, expired, and scope-mismatched deputy windows', () => {
    const baseDelegation = {
      kind: 'MES2_DEPUTY_DELEGATION' as const,
      contractVersion: MES2_CONTRACT_VERSION,
      id: DELEGATION,
      organizationId: ORG,
      projectId: PROJECT,
      principalPersonId: PERSON,
      deputyPersonId: OTHER,
      scopeRevisionId: SCOPE_REV,
      effectiveAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2027-01-01T00:00:00.000Z',
      revokedAt: null,
      rationale: 'Synthetic deputy fail-closed coverage.',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const input = {
      organizationId: ORG,
      projectId: PROJECT,
      deputyPersonId: OTHER,
      principalPersonId: PERSON,
      scopeRevisionId: SCOPE_REV,
      asOf: '2026-06-01T00:00:00.000Z',
    };

    const revoked = evaluateMes2DeputyAt(
      { ...baseDelegation, revokedAt: '2026-05-01T00:00:00.000Z' },
      input,
    );
    expect(revoked.ok).toBe(false);
    if (!revoked.ok) expect(revoked.code).toBe('DEPUTY_REVOKED');

    const expired = evaluateMes2DeputyAt(
      { ...baseDelegation, expiresAt: '2026-05-01T00:00:00.000Z' },
      input,
    );
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe('DEPUTY_EXPIRED');

    const wrongScope = evaluateMes2DeputyAt(baseDelegation, { ...input, scopeRevisionId: OTHER });
    expect(wrongScope.ok).toBe(false);
    if (!wrongScope.ok) expect(wrongScope.code).toBe('DEPUTY_SCOPE_MISMATCH');
  });

  it('rejects independence violations on buyoff', () => {
    const result = evaluateMes2Authorization(
      baseContext({
        purpose: 'BUYOFF',
        buyoffRole: 'INSPECTOR',
        requirements: [
          requirement({
            purpose: 'BUYOFF',
            buyoffRole: 'INSPECTOR',
            independenceRequired: true,
          }),
        ],
        scopeRevisions: [revision({ buyoffRoles: ['INSPECTOR'], operationKinds: ['COLD_SPRAY'] })],
        priorBuyoffPersonIds: [PERSON],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INDEPENDENCE_VIOLATION');
  });
});

describe('MES2: TRN-05 matrix derivation', () => {
  it('marks blocked rows for expired attainments', () => {
    const matrix = deriveMes2CompetencyMatrix({
      asOf: '2026-06-01T00:00:00.000Z',
      qualifications: [qualification({ expiresAt: '2026-05-01T00:00:00.000Z' })],
      evidenceByQualificationId: new Map([[QUAL, [evidence()]]]),
    });
    expect(matrix).toHaveLength(1);
    expect(matrix[0]?.blocked).toBe(true);
    expect(matrix[0]?.blockReason).toBe('QUALIFICATION_EXPIRED');
  });
});
