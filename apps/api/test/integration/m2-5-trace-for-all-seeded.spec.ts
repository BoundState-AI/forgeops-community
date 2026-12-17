// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type RequirementTrace,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import { TailoringService } from '../../src/tailoring/tailoring.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import type { EvidenceGatePort } from '../../src/work/evidence-gate.port';
import { WorkService } from '../../src/work/work.service';
import { PrismaRelationshipsStore } from '../../src/relationships/prisma-relationships.store';
import { RelationshipsService } from '../../src/relationships/relationships.service';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { EvidenceService } from '../../src/evidence/evidence.service';
import { PrismaDecisionsStore } from '../../src/decisions/prisma-decisions.store';
import { DecisionsService } from '../../src/decisions/decisions.service';
import { PrismaRisksStore } from '../../src/risks/prisma-risks.store';
import { RisksService } from '../../src/risks/risks.service';
import { PrismaTraceabilityStore } from '../../src/traceability/prisma-traceability.store';
import { TraceabilityService } from '../../src/traceability/traceability.service';
import { SYSTEM_TRACEABILITY_RENDERERS } from '../../src/traceability/traceability-renderers';

let prisma: PrismaService;
let tailoring: TailoringService;
let service: TraceabilityService;

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const evidenceGate: EvidenceGatePort = {
  snapshot: async () => ({
    requiredEvidenceAndPassingVerification: false,
    verificationRetractable: false,
  }),
};

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const directory = new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy);
  const programs = new ProgramsService(new PrismaProgramsStore(prisma), policy);
  tailoring = new TailoringService(new PrismaTailoringStore(prisma, audit), policy, programs);
  const work = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    directory,
    programs,
    evidenceGate,
  );
  const relationships = new RelationshipsService(
    new PrismaRelationshipsStore(prisma, audit),
    policy,
  );
  const evidence = new EvidenceService(
    new PrismaEvidenceStore(prisma, audit),
    policy,
    relationships,
  );
  const decisions = new DecisionsService(
    new PrismaDecisionsStore(prisma, audit),
    policy,
    relationships,
    programs,
    directory,
  );
  const risks = new RisksService(
    new PrismaRisksStore(prisma, audit),
    policy,
    relationships,
    programs,
    directory,
  );
  const store = new PrismaTraceabilityStore(prisma, audit);
  service = new TraceabilityService(
    policy,
    programs,
    tailoring,
    work,
    relationships,
    evidence,
    directory,
    decisions,
    risks,
    store,
    SYSTEM_TRACEABILITY_RENDERERS,
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('M2.5: two-minute trace test passes for any seeded requirement', () => {
  it('resolves a deterministic trace for every one of the 24 seeded requirements via the service', async () => {
    const reqSet = await prisma.requirementSet.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        sourceFileName: 'synthetic-m25-pilot-requirements.json',
      },
      select: { id: true },
    });

    const matrix = await tailoring.matrix(principal, {
      projectId: SYNTHETIC_PROJECT_ID,
      requirementSetId: reqSet.id,
    });

    expect(matrix.length).toBe(24);

    const traces: RequirementTrace[] = [];
    for (const row of matrix) {
      const trace = await service.getRequirementTrace(principal, {
        projectId: SYNTHETIC_PROJECT_ID,
        requirementSetId: reqSet.id,
        sourceRequirementId: row.requirement.id,
      });
      expect(trace.requirement.sourceTag).toBe(row.requirement.sourceTag);
      expect(trace.requirement.sourceRequirementId).toBe(row.requirement.id);
      traces.push(trace);
    }

    expect(traces).toHaveLength(24);
    const tags = new Set(traces.map((t) => t.requirement.sourceTag));
    expect(tags.size).toBe(24);
    expect(tags.has('SYN-M25-001')).toBe(true);
    expect(tags.has('SYN-M25-024')).toBe(true);

    const byTag = new Map(traces.map((t) => [t.requirement.sourceTag, t]));
    expect(byTag.get('SYN-M25-002')?.gaps ?? []).toContain('MISSING_OWNER');
    expect(byTag.get('SYN-M25-003')?.gaps ?? []).toContain('MISSING_METHOD');
    expect(byTag.get('SYN-M25-004')?.gaps ?? []).toContain('MISSING_RESULT');
    expect(byTag.get('SYN-M25-005')?.gaps ?? []).toContain('MISSING_EVIDENCE');
    expect(byTag.get('SYN-M25-006')?.applicability.value).toBe('NOT_APPLICABLE');
    expect(byTag.get('SYN-M25-006')?.gaps ?? []).toEqual([]);

    const ordinals = matrix.map((r) => r.requirement.ordinal);
    expect(ordinals).toEqual(Array.from({ length: 24 }, (_, i) => i));
    const sortedTags = [...tags].sort();
    expect(sortedTags[0]).toBe('SYN-M25-001');
    expect(sortedTags[sortedTags.length - 1]).toBe('SYN-M25-024');
  });
});
