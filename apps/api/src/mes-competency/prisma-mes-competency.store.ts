// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  MES2_CONTRACT_VERSION,
  MES2_SYNTHETIC_VISIBILITY,
  Mes2AssignmentEligibilitySnapshotSchema,
  Mes2AuthorizationDecisionSchema,
  Mes2CertificationSchema,
  Mes2DeputyDelegationSchema,
  Mes2LifecycleEventSchema,
  Mes2OperationCompetencyRequirementSchema,
  Mes2PersonQualificationSchema,
  Mes2QualificationEvidenceSchema,
  Mes2QualificationScopeRevisionSchema,
  Mes2QualificationScopeSchema,
  Mes2SkillSchema,
  applyMes2LifecycleStatus,
  deriveMes2CompetencyMatrix,
  evaluateMes2Authorization,
  hashCanonicalJson,
  type Mes0BuyoffRole,
  type Mes0OperationKind,
  type Mes2AssignmentEligibilitySnapshot,
  type Mes2AuthorizationDecision,
  type Mes2AuthorizationPurpose,
  type Mes2Certification,
  type Mes2CompetencyMatrixResponse,
  type Mes2DeputyDelegation,
  type Mes2LifecycleEvent,
  type Mes2OperationCompetencyRequirement,
  type Mes2PersonQualification,
  type Mes2QualificationEvidence,
  type Mes2QualificationScope,
  type Mes2QualificationScopeRevision,
  type Mes2Skill,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  Mes2AuthorizeCommand,
  Mes2ExecutionBoundaryResult,
  Mes2PersonCompetencyDetail,
  MesCompetencyMutationContext,
  MesCompetencyStore,
} from './mes-competency.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

type JsonRow = {
  id: string;
  organizationId: string;
  createdAt: Date;
  [key: string]: unknown;
};

type Mes2Delegates = {
  mes2Skill: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    count(args: unknown): Promise<number>;
  };
  mes2Certification: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    count(args: unknown): Promise<number>;
  };
  mes2QualificationScope: {
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    update(args: unknown): Promise<JsonRow>;
  };
  mes2QualificationScopeRevision: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    count(args: unknown): Promise<number>;
  };
  mes2PersonQualification: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    update(args: unknown): Promise<JsonRow>;
  };
  mes2QualificationLifecycleEvent: {
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
  };
  mes2DeputyDelegation: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
    update(args: unknown): Promise<JsonRow>;
  };
  mes2QualificationEvidence: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
  };
  mes2OperationCompetencyRequirement: {
    findMany(args: unknown): Promise<JsonRow[]>;
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
  };
  mes2AssignmentEligibilitySnapshot: {
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
  };
  mes2AuthorizationDecision: {
    findFirst(args: unknown): Promise<JsonRow | null>;
    create(args: unknown): Promise<JsonRow>;
  };
  evidenceRecord: {
    findFirst(
      args: unknown,
    ): Promise<{ id: string; organizationId: string; contentHash: string } | null>;
  };
  person: {
    findFirst(args: unknown): Promise<{ id: string; organizationId: string } | null>;
  };
  project: {
    findFirst(args: unknown): Promise<{ id: string; organizationId: string } | null>;
  };
  travelerRevisionOperation: {
    findFirst(args: unknown): Promise<{
      id: string;
      organizationId: string;
      projectId: string;
      operationKind: string;
    } | null>;
  };
  idempotencyRecord: PrismaService['idempotencyRecord'];
  $executeRaw: PrismaService['$executeRaw'];
};

function mes2(client: PrismaService | TransactionClient): Mes2Delegates {
  return client as unknown as Mes2Delegates;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_key, candidate: unknown) =>
      typeof candidate === 'bigint' ? String(candidate) : candidate,
    ),
  ) as Prisma.InputJsonValue;
}

function instant(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function requireInstant(value: Date | string): string {
  const parsed = instant(value);
  if (!parsed) throw new ForgeOpsError('INTERNAL', 'MES2 expected a persisted instant.');
  return parsed;
}

function throwRefusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function mapSkill(row: JsonRow): Mes2Skill {
  return Mes2SkillSchema.parse({
    kind: 'MES2_SKILL',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    displayId: row.displayId,
    name: row.name,
    description: row.description,
    visibility: row.visibilityJson ?? MES2_SYNTHETIC_VISIBILITY,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapCertification(row: JsonRow): Mes2Certification {
  return Mes2CertificationSchema.parse({
    kind: 'MES2_CERTIFICATION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    displayId: row.displayId,
    name: row.name,
    issuingBody: row.issuingBody,
    description: row.description,
    visibility: row.visibilityJson ?? MES2_SYNTHETIC_VISIBILITY,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapScope(row: JsonRow): Mes2QualificationScope {
  return Mes2QualificationScopeSchema.parse({
    kind: 'MES2_QUALIFICATION_SCOPE',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    name: row.name,
    currentRevisionId: row.currentRevisionId ?? null,
    visibility: row.visibilityJson ?? MES2_SYNTHETIC_VISIBILITY,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapScopeRevision(row: JsonRow): Mes2QualificationScopeRevision {
  return Mes2QualificationScopeRevisionSchema.parse({
    kind: 'MES2_QUALIFICATION_SCOPE_REVISION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    scopeId: row.scopeId,
    revisionNumber: row.revisionNumber,
    operationKinds: row.operationKinds,
    processFamily: row.processFamily,
    buyoffRoles: row.buyoffRoles,
    skillIds: row.skillIds ?? [],
    certificationIds: row.certificationIds ?? [],
    requiresEvidence: row.requiresEvidence,
    contentDigestSha256: row.contentDigestSha256,
    effectiveAt: requireInstant(row.effectiveAt as Date | string),
    supersedesRevisionId: row.supersedesRevisionId ?? null,
    visibility: row.visibilityJson ?? MES2_SYNTHETIC_VISIBILITY,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapQualification(row: JsonRow): Mes2PersonQualification {
  return Mes2PersonQualificationSchema.parse({
    kind: 'MES2_PERSON_QUALIFICATION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    personId: row.personId,
    scopeRevisionId: row.scopeRevisionId,
    skillId: row.skillId ?? null,
    certificationId: row.certificationId ?? null,
    status: row.status,
    effectiveAt: requireInstant(row.effectiveAt as Date | string),
    expiresAt: instant(row.expiresAt as Date | string | null),
    evidenceRequired: row.evidenceRequired,
    evidenceSatisfied: row.evidenceSatisfied,
    visibility: row.visibilityJson ?? MES2_SYNTHETIC_VISIBILITY,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapLifecycle(row: JsonRow): Mes2LifecycleEvent {
  return Mes2LifecycleEventSchema.parse({
    kind: 'MES2_QUALIFICATION_LIFECYCLE_EVENT',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    qualificationId: row.qualificationId,
    action: row.action,
    effectiveAt: requireInstant(row.effectiveAt as Date | string),
    rationale: row.rationale,
    authorityPersonId: row.authorityPersonId,
    authoritySessionId: row.authoritySessionId,
    correctedExpiresAt: instant(row.correctedExpiresAt as Date | string | null),
    createdAt: requireInstant(row.createdAt),
  });
}

function mapDelegation(row: JsonRow): Mes2DeputyDelegation {
  return Mes2DeputyDelegationSchema.parse({
    kind: 'MES2_DEPUTY_DELEGATION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    principalPersonId: row.principalPersonId,
    deputyPersonId: row.deputyPersonId,
    scopeRevisionId: row.scopeRevisionId,
    effectiveAt: requireInstant(row.effectiveAt as Date | string),
    expiresAt: instant(row.expiresAt as Date | string | null),
    revokedAt: instant(row.revokedAt as Date | string | null),
    rationale: row.rationale,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapEvidence(row: JsonRow): Mes2QualificationEvidence {
  return Mes2QualificationEvidenceSchema.parse({
    kind: 'MES2_QUALIFICATION_EVIDENCE',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    qualificationId: row.qualificationId,
    evidenceRecordId: row.evidenceRecordId,
    contentDigestSha256: row.contentDigestSha256,
    boundAt: requireInstant(row.boundAt as Date | string),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
  });
}

function mapRequirement(row: JsonRow): Mes2OperationCompetencyRequirement {
  return Mes2OperationCompetencyRequirementSchema.parse({
    kind: 'MES2_OPERATION_COMPETENCY_REQUIREMENT',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    travelerRevisionOperationId: row.travelerRevisionOperationId,
    operationKind: row.operationKind,
    purpose: row.purpose,
    buyoffRole: row.buyoffRole ?? null,
    requiredScopeRevisionIds: row.requiredScopeRevisionIds,
    allowDeputy: row.allowDeputy,
    independenceRequired: row.independenceRequired,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapEligibility(row: JsonRow): Mes2AssignmentEligibilitySnapshot {
  return Mes2AssignmentEligibilitySnapshotSchema.parse({
    kind: 'MES2_ASSIGNMENT_ELIGIBILITY_SNAPSHOT',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    personId: row.personId,
    travelerRevisionOperationId: row.travelerRevisionOperationId,
    requirementId: row.requirementId,
    asOf: requireInstant(row.asOf as Date | string),
    authorized: row.authorized,
    refusalCode: row.refusalCode ?? null,
    refusalMessage: row.refusalMessage ?? null,
    qualificationIds: row.qualificationIds ?? [],
    deputyDelegationId: row.deputyDelegationId ?? null,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: requireInstant(row.createdAt),
  });
}

function mapDecision(row: JsonRow): Mes2AuthorizationDecision {
  return Mes2AuthorizationDecisionSchema.parse({
    kind: 'MES2_AUTHORIZATION_DECISION',
    contractVersion: MES2_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    personId: row.personId,
    purpose: row.purpose,
    operationKind: row.operationKind,
    travelerRevisionOperationId: row.travelerRevisionOperationId ?? null,
    operationInstanceId: row.operationInstanceId ?? null,
    buyoffRole: row.buyoffRole ?? null,
    asOf: requireInstant(row.asOf as Date | string),
    authorized: row.authorized,
    refusalCode: row.refusalCode ?? null,
    refusalMessage: row.refusalMessage ?? null,
    qualificationIds: row.qualificationIds ?? [],
    deputyDelegationId: row.deputyDelegationId ?? null,
    requirementIds: row.requirementIds ?? [],
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: requireInstant(row.createdAt),
  });
}

function evidenceMap(
  evidence: readonly Mes2QualificationEvidence[],
): Map<string, Mes2QualificationEvidence[]> {
  const byQualification = new Map<string, Mes2QualificationEvidence[]>();
  for (const row of evidence) {
    const current = byQualification.get(row.qualificationId) ?? [];
    current.push(row);
    byQualification.set(row.qualificationId, current);
  }
  return byQualification;
}

@Injectable()
export class PrismaMesCompetencyStore implements MesCompetencyStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listSkills(organizationId: string): Promise<Mes2Skill[]> {
    const rows = await mes2(this.prisma).mes2Skill.findMany({
      where: { organizationId },
      orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapSkill);
  }

  async listCertifications(organizationId: string): Promise<Mes2Certification[]> {
    const rows = await mes2(this.prisma).mes2Certification.findMany({
      where: { organizationId },
      orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapCertification);
  }

  async loadMatrix(
    organizationId: string,
    projectId: string,
    asOf: string,
  ): Promise<Mes2CompetencyMatrixResponse> {
    const qualifications = (
      await mes2(this.prisma).mes2PersonQualification.findMany({
        where: { organizationId, projectId },
        orderBy: [{ personId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(mapQualification);
    const evidence = (
      await mes2(this.prisma).mes2QualificationEvidence.findMany({
        where: {
          organizationId,
          projectId,
          qualificationId: { in: qualifications.map((row) => row.id) },
        },
      })
    ).map(mapEvidence);
    return {
      asOf,
      rows: deriveMes2CompetencyMatrix({
        asOf,
        qualifications,
        evidenceByQualificationId: evidenceMap(evidence),
      }),
    };
  }

  async loadPersonDetail(
    organizationId: string,
    personId: string,
  ): Promise<Mes2PersonCompetencyDetail | null> {
    const person = await mes2(this.prisma).person.findFirst({
      where: { organizationId, id: personId },
    });
    if (!person) return null;
    const qualifications = (
      await mes2(this.prisma).mes2PersonQualification.findMany({
        where: { organizationId, personId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(mapQualification);
    const evidence = (
      await mes2(this.prisma).mes2QualificationEvidence.findMany({
        where: {
          organizationId,
          qualificationId: { in: qualifications.map((row) => row.id) },
        },
        orderBy: [{ boundAt: 'asc' }, { id: 'asc' }],
      })
    ).map(mapEvidence);
    const delegations = (
      await mes2(this.prisma).mes2DeputyDelegation.findMany({
        where: {
          organizationId,
          OR: [{ principalPersonId: personId }, { deputyPersonId: personId }],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(mapDelegation);
    return { personId, qualifications, evidence, delegations };
  }

  async listOperationRequirements(
    organizationId: string,
    travelerRevisionOperationId: string,
    purpose?: Mes2AuthorizationPurpose,
    buyoffRole?: Mes0BuyoffRole | null,
  ): Promise<Mes2OperationCompetencyRequirement[]> {
    const rows = await mes2(this.prisma).mes2OperationCompetencyRequirement.findMany({
      where: {
        organizationId,
        travelerRevisionOperationId,
        ...(purpose ? { purpose } : {}),
        ...(purpose === 'BUYOFF' && buyoffRole !== undefined ? { buyoffRole } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapRequirement);
  }

  async createSkill(
    params: MesCompetencyMutationContext & {
      skillId: string;
      request: {
        displayId: string;
        name: string;
        description: string;
      };
    },
  ): Promise<Mes2Skill> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.manage.skill',
      async (tx) => {
        const created = await mes2(tx).mes2Skill.create({
          data: {
            id: params.skillId,
            organizationId: params.organizationId,
            displayId: params.request.displayId,
            name: params.request.name,
            description: params.request.description,
            visibilityJson: asJson(MES2_SYNTHETIC_VISIBILITY),
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.manage',
          objectType: 'Mes2Skill',
          objectId: created.id,
          summary: `Created MES2 skill ${params.request.displayId}.`,
          details: { displayId: params.request.displayId },
        });
        return created.id;
      },
    );
    const row = await mes2(this.prisma).mes2Skill.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('INTERNAL', 'MES2 skill was not persisted.');
    return mapSkill(row);
  }

  async createCertification(
    params: MesCompetencyMutationContext & {
      certificationId: string;
      request: {
        displayId: string;
        name: string;
        issuingBody: string;
        description: string;
      };
    },
  ): Promise<Mes2Certification> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.manage.certification',
      async (tx) => {
        const created = await mes2(tx).mes2Certification.create({
          data: {
            id: params.certificationId,
            organizationId: params.organizationId,
            displayId: params.request.displayId,
            name: params.request.name,
            issuingBody: params.request.issuingBody,
            description: params.request.description,
            visibilityJson: asJson(MES2_SYNTHETIC_VISIBILITY),
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.manage',
          objectType: 'Mes2Certification',
          objectId: created.id,
          summary: `Created MES2 certification ${params.request.displayId}.`,
          details: { displayId: params.request.displayId },
        });
        return created.id;
      },
    );
    const row = await mes2(this.prisma).mes2Certification.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('INTERNAL', 'MES2 certification was not persisted.');
    return mapCertification(row);
  }

  async createScope(
    params: MesCompetencyMutationContext & {
      scopeId: string;
      request: { projectId: string; displayId: string; name: string };
    },
  ): Promise<Mes2QualificationScope> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.manage.scope',
      async (tx) => {
        const project = await mes2(tx).project.findFirst({
          where: { organizationId: params.organizationId, id: params.request.projectId },
        });
        if (!project) return null;
        const created = await mes2(tx).mes2QualificationScope.create({
          data: {
            id: params.scopeId,
            organizationId: params.organizationId,
            projectId: params.request.projectId,
            displayId: params.request.displayId,
            name: params.request.name,
            currentRevisionId: null,
            visibilityJson: asJson(MES2_SYNTHETIC_VISIBILITY),
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.manage',
          objectType: 'Mes2QualificationScope',
          objectId: created.id,
          summary: `Created MES2 qualification scope ${params.request.displayId}.`,
          details: { projectId: params.request.projectId, displayId: params.request.displayId },
        });
        return created.id;
      },
    );
    const row = await mes2(this.prisma).mes2QualificationScope.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('NOT_FOUND', 'The MES2 project or scope was not found.');
    return mapScope(row);
  }

  async createScopeRevision(
    params: MesCompetencyMutationContext & {
      scopeId: string;
      revisionId: string;
      request: {
        operationKinds: Mes0OperationKind[];
        processFamily: string;
        buyoffRoles: Mes0BuyoffRole[];
        skillIds: string[];
        certificationIds: string[];
        requiresEvidence: boolean;
        effectiveAt: string;
        supersedesRevisionId?: string;
      };
    },
  ): Promise<Mes2QualificationScopeRevision> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.manage.scope-revision',
      async (tx) => {
        await this.advisoryLock(tx, `mes2:scope:${params.organizationId}:${params.scopeId}`);
        const scope = await mes2(tx).mes2QualificationScope.findFirst({
          where: { organizationId: params.organizationId, id: params.scopeId },
        });
        if (!scope) return null;
        const [skills, certifications, supersededRevision] = await Promise.all([
          mes2(tx).mes2Skill.count({
            where: {
              organizationId: params.organizationId,
              id: { in: params.request.skillIds },
            },
          }),
          mes2(tx).mes2Certification.count({
            where: {
              organizationId: params.organizationId,
              id: { in: params.request.certificationIds },
            },
          }),
          params.request.supersedesRevisionId
            ? mes2(tx).mes2QualificationScopeRevision.findFirst({
                where: {
                  organizationId: params.organizationId,
                  projectId: scope.projectId,
                  scopeId: params.scopeId,
                  id: params.request.supersedesRevisionId,
                },
              })
            : Promise.resolve(null),
        ]);
        if (
          skills !== new Set(params.request.skillIds).size ||
          certifications !== new Set(params.request.certificationIds).size ||
          (params.request.supersedesRevisionId && !supersededRevision)
        ) {
          throw new ForgeOpsError(
            'NOT_FOUND',
            'A competency catalog reference or superseded scope revision is outside this tenant and scope.',
          );
        }
        const revisionCount = await mes2(tx).mes2QualificationScopeRevision.count({
          where: { organizationId: params.organizationId, scopeId: params.scopeId },
        });
        const contentDigestSha256 = hashCanonicalJson({
          operationKinds: params.request.operationKinds,
          processFamily: params.request.processFamily,
          buyoffRoles: params.request.buyoffRoles,
          skillIds: params.request.skillIds,
          certificationIds: params.request.certificationIds,
          requiresEvidence: params.request.requiresEvidence,
          effectiveAt: params.request.effectiveAt,
          supersedesRevisionId: params.request.supersedesRevisionId ?? null,
        });
        const created = await mes2(tx).mes2QualificationScopeRevision.create({
          data: {
            id: params.revisionId,
            organizationId: params.organizationId,
            projectId: scope.projectId,
            scopeId: params.scopeId,
            revisionNumber: revisionCount + 1,
            operationKinds: params.request.operationKinds,
            processFamily: params.request.processFamily,
            buyoffRoles: params.request.buyoffRoles,
            skillIds: params.request.skillIds,
            certificationIds: params.request.certificationIds,
            requiresEvidence: params.request.requiresEvidence,
            contentDigestSha256,
            effectiveAt: new Date(params.request.effectiveAt),
            supersedesRevisionId: params.request.supersedesRevisionId ?? null,
            visibilityJson: asJson(MES2_SYNTHETIC_VISIBILITY),
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.enableProjection(tx);
        await mes2(tx).mes2QualificationScope.update({
          where: { id: params.scopeId },
          data: { currentRevisionId: created.id, updatedAt: new Date() },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.manage',
          objectType: 'Mes2QualificationScopeRevision',
          objectId: created.id,
          summary: `Released MES2 qualification scope revision ${revisionCount + 1}.`,
          details: {
            scopeId: params.scopeId,
            revisionNumber: revisionCount + 1,
            contentDigestSha256,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.manage',
          objectType: 'Mes2QualificationScope',
          objectId: params.scopeId,
          summary: 'Advanced MES2 qualification scope current revision projection.',
          details: { currentRevisionId: created.id },
        });
        return created.id;
      },
    );
    const row = await mes2(this.prisma).mes2QualificationScopeRevision.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('NOT_FOUND', 'The MES2 qualification scope was not found.');
    return mapScopeRevision(row);
  }

  async attainQualification(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      request: {
        projectId: string;
        personId: string;
        scopeRevisionId: string;
        skillId?: string;
        certificationId?: string;
        effectiveAt: string;
        expiresAt?: string | null;
        evidenceRequired: boolean;
      };
    },
  ): Promise<Mes2PersonQualification> {
    const resultId = await this.withIdempotency(params, 'mes.competency.attain', async (tx) => {
      const [person, revision] = await Promise.all([
        mes2(tx).person.findFirst({
          where: { organizationId: params.organizationId, id: params.request.personId },
        }),
        mes2(tx).mes2QualificationScopeRevision.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.request.projectId,
            id: params.request.scopeRevisionId,
          },
        }),
      ]);
      if (!person || !revision) return null;
      const mappedRevision = mapScopeRevision(revision);
      if (
        (mappedRevision.skillIds.length > 0 &&
          (!params.request.skillId || !mappedRevision.skillIds.includes(params.request.skillId))) ||
        (mappedRevision.certificationIds.length > 0 &&
          (!params.request.certificationId ||
            !mappedRevision.certificationIds.includes(params.request.certificationId)))
      ) {
        throwRefusal(
          'REQUIREMENT_UNSATISFIED',
          'The attainment skill and certification must match the pinned scope revision.',
        );
      }
      const created = await mes2(tx).mes2PersonQualification.create({
        data: {
          id: params.qualificationId,
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          personId: params.request.personId,
          scopeRevisionId: params.request.scopeRevisionId,
          skillId: params.request.skillId ?? null,
          certificationId: params.request.certificationId ?? null,
          status: 'ACTIVE',
          effectiveAt: new Date(params.request.effectiveAt),
          expiresAt:
            params.request.expiresAt === undefined || params.request.expiresAt === null
              ? null
              : new Date(params.request.expiresAt),
          evidenceRequired: mappedRevision.requiresEvidence || params.request.evidenceRequired,
          evidenceSatisfied: false,
          visibilityJson: asJson(MES2_SYNTHETIC_VISIBILITY),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.attain',
        objectType: 'Mes2PersonQualification',
        objectId: created.id,
        summary: 'Recorded a MES2 person qualification attainment.',
        details: {
          personId: params.request.personId,
          scopeRevisionId: params.request.scopeRevisionId,
        },
      });
      return created.id;
    });
    const row = await mes2(this.prisma).mes2PersonQualification.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row)
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The MES2 person or qualification scope revision was not found.',
      );
    return mapQualification(row);
  }

  async applyLifecycle(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      eventId: string;
      request: {
        action: Mes2LifecycleEvent['action'];
        effectiveAt: string;
        rationale: string;
        correctedExpiresAt?: string;
      };
    },
  ): Promise<{ qualification: Mes2PersonQualification; event: Mes2LifecycleEvent }> {
    const resultId = await this.withIdempotency(params, 'mes.competency.lifecycle', async (tx) => {
      await this.advisoryLock(
        tx,
        `mes2:qualification:${params.organizationId}:${params.qualificationId}`,
      );
      const qualification = await mes2(tx).mes2PersonQualification.findFirst({
        where: { organizationId: params.organizationId, id: params.qualificationId },
      });
      if (!qualification) return null;
      const mapped = mapQualification(qualification);
      const nextStatus = applyMes2LifecycleStatus(mapped.status, params.request.action);
      if (!nextStatus.ok) throwRefusal(nextStatus.code, nextStatus.message);
      const correctedExpiryDate = params.request.correctedExpiresAt
        ? new Date(params.request.correctedExpiresAt)
        : null;
      if (params.request.action === 'CORRECT_EXPIRY' && !correctedExpiryDate) {
        throwRefusal(
          'INDETERMINATE_INPUT',
          'Expiry correction requires a corrected expiration instant.',
        );
      }
      const event = await mes2(tx).mes2QualificationLifecycleEvent.create({
        data: {
          id: params.eventId,
          organizationId: params.organizationId,
          projectId: mapped.projectId,
          qualificationId: mapped.id,
          action: params.request.action,
          effectiveAt: new Date(params.request.effectiveAt),
          rationale: params.request.rationale,
          authorityPersonId: params.actorPersonId,
          authoritySessionId: params.actorSessionId,
          correctedExpiresAt: correctedExpiryDate,
        },
      });
      await this.enableProjection(tx);
      await mes2(tx).mes2PersonQualification.update({
        where: { id: mapped.id },
        data: {
          status: nextStatus.value,
          updatedAt: new Date(),
          ...(params.request.action === 'CORRECT_EXPIRY' ? { expiresAt: correctedExpiryDate } : {}),
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.lifecycle',
        objectType: 'Mes2QualificationLifecycleEvent',
        objectId: event.id,
        summary: `Recorded MES2 qualification lifecycle action ${params.request.action}.`,
        details: {
          qualificationId: mapped.id,
          fromStatus: mapped.status,
          toStatus: nextStatus.value,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.lifecycle',
        objectType: 'Mes2PersonQualification',
        objectId: mapped.id,
        summary: 'Updated MES2 person qualification projection after lifecycle event.',
        details: { eventId: event.id, status: nextStatus.value },
      });
      return event.id;
    });
    const eventRow = await mes2(this.prisma).mes2QualificationLifecycleEvent.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!eventRow) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES2 person qualification was not found.');
    }
    const qualification = await mes2(this.prisma).mes2PersonQualification.findFirst({
      where: { organizationId: params.organizationId, id: eventRow.qualificationId },
    });
    if (!qualification) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES2 person qualification was not found.');
    }
    return {
      qualification: mapQualification(qualification),
      event: mapLifecycle(eventRow),
    };
  }

  async bindEvidence(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      evidenceId: string;
      request: { evidenceRecordId: string; contentDigestSha256: string };
    },
  ): Promise<Mes2QualificationEvidence> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.attain.evidence',
      async (tx) => {
        const [qualification, evidenceRecord] = await Promise.all([
          mes2(tx).mes2PersonQualification.findFirst({
            where: { organizationId: params.organizationId, id: params.qualificationId },
          }),
          mes2(tx).evidenceRecord.findFirst({
            where: { organizationId: params.organizationId, id: params.request.evidenceRecordId },
          }),
        ]);
        if (!qualification || !evidenceRecord) return null;
        if (evidenceRecord.contentHash !== params.request.contentDigestSha256) {
          throwRefusal(
            'EVIDENCE_MISMATCH',
            'The supplied evidence digest does not match the immutable EvidenceRecord.',
          );
        }
        const created = await mes2(tx).mes2QualificationEvidence.create({
          data: {
            id: params.evidenceId,
            organizationId: params.organizationId,
            projectId: qualification.projectId,
            qualificationId: params.qualificationId,
            evidenceRecordId: params.request.evidenceRecordId,
            contentDigestSha256: params.request.contentDigestSha256,
            boundAt: new Date(),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
          },
        });
        await this.enableProjection(tx);
        await mes2(tx).mes2PersonQualification.update({
          where: { id: params.qualificationId },
          data: { evidenceSatisfied: true, updatedAt: new Date() },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.attain',
          objectType: 'Mes2QualificationEvidence',
          objectId: created.id,
          summary: 'Bound MES2 qualification evidence to an EvidenceRecord.',
          details: {
            qualificationId: params.qualificationId,
            evidenceRecordId: params.request.evidenceRecordId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.attain',
          objectType: 'Mes2PersonQualification',
          objectId: params.qualificationId,
          summary: 'Marked MES2 qualification evidenceSatisfied after evidence bind.',
          details: { evidenceId: created.id },
        });
        return created.id;
      },
    );
    const evidence = await mes2(this.prisma).mes2QualificationEvidence.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!evidence)
      throw new ForgeOpsError('NOT_FOUND', 'The MES2 qualification or evidence was not found.');
    return mapEvidence(evidence);
  }

  async createDelegation(
    params: MesCompetencyMutationContext & {
      delegationId: string;
      request: {
        projectId: string;
        principalPersonId: string;
        deputyPersonId: string;
        scopeRevisionId: string;
        effectiveAt: string;
        expiresAt?: string | null;
        rationale: string;
      };
    },
  ): Promise<Mes2DeputyDelegation> {
    const resultId = await this.withIdempotency(params, 'mes.competency.delegate', async (tx) => {
      const revision = await mes2(tx).mes2QualificationScopeRevision.findFirst({
        where: {
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          id: params.request.scopeRevisionId,
        },
      });
      if (!revision) return null;
      const created = await mes2(tx).mes2DeputyDelegation.create({
        data: {
          id: params.delegationId,
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          principalPersonId: params.request.principalPersonId,
          deputyPersonId: params.request.deputyPersonId,
          scopeRevisionId: params.request.scopeRevisionId,
          effectiveAt: new Date(params.request.effectiveAt),
          expiresAt:
            params.request.expiresAt === undefined || params.request.expiresAt === null
              ? null
              : new Date(params.request.expiresAt),
          revokedAt: null,
          rationale: params.request.rationale,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.delegate',
        objectType: 'Mes2DeputyDelegation',
        objectId: created.id,
        summary: 'Created a MES2 deputy delegation.',
        details: {
          principalPersonId: params.request.principalPersonId,
          deputyPersonId: params.request.deputyPersonId,
          scopeRevisionId: params.request.scopeRevisionId,
        },
      });
      return created.id;
    });
    const row = await mes2(this.prisma).mes2DeputyDelegation.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('NOT_FOUND', 'The MES2 scope revision was not found.');
    return mapDelegation(row);
  }

  async revokeDelegation(
    params: MesCompetencyMutationContext & {
      delegationId: string;
      request: { revokedAt: string; rationale: string };
    },
  ): Promise<Mes2DeputyDelegation> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.delegate.revoke',
      async (tx) => {
        await this.advisoryLock(
          tx,
          `mes2:delegation:${params.organizationId}:${params.delegationId}`,
        );
        const existing = await mes2(tx).mes2DeputyDelegation.findFirst({
          where: { organizationId: params.organizationId, id: params.delegationId },
        });
        if (!existing) return null;
        if (existing.revokedAt) {
          throwRefusal('DEPUTY_REVOKED', 'The deputy delegation is already revoked.');
        }
        await this.enableProjection(tx);
        await mes2(tx).mes2DeputyDelegation.update({
          where: { id: params.delegationId },
          data: {
            revokedAt: new Date(params.request.revokedAt),
            updatedAt: new Date(),
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.delegate',
          objectType: 'Mes2DeputyDelegation',
          objectId: params.delegationId,
          summary: 'Revoked a MES2 deputy delegation.',
          details: {
            revokedAt: params.request.revokedAt,
            rationale: params.request.rationale,
          },
        });
        return params.delegationId;
      },
    );
    const row = await mes2(this.prisma).mes2DeputyDelegation.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('NOT_FOUND', 'The MES2 deputy delegation was not found.');
    return mapDelegation(row);
  }

  async pinOperationRequirement(
    params: MesCompetencyMutationContext & {
      requirementId: string;
      travelerRevisionOperationId: string;
      request: {
        projectId: string;
        operationKind: Mes0OperationKind;
        purpose: Mes2AuthorizationPurpose;
        buyoffRole?: Mes0BuyoffRole | null;
        requiredScopeRevisionIds: string[];
        allowDeputy: boolean;
        independenceRequired: boolean;
      };
    },
  ): Promise<Mes2OperationCompetencyRequirement> {
    const resultId = await this.withIdempotency(params, 'mes.competency.assign', async (tx) => {
      const operation = await mes2(tx).travelerRevisionOperation.findFirst({
        where: {
          organizationId: params.organizationId,
          id: params.travelerRevisionOperationId,
        },
      });
      if (!operation) return null;
      const scopeRevisions = await mes2(tx).mes2QualificationScopeRevision.findMany({
        where: {
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          id: { in: params.request.requiredScopeRevisionIds },
        },
      });
      const mappedScopeRevisions = scopeRevisions.map(mapScopeRevision);
      if (
        operation.projectId !== params.request.projectId ||
        operation.operationKind !== params.request.operationKind ||
        mappedScopeRevisions.length !== new Set(params.request.requiredScopeRevisionIds).size ||
        mappedScopeRevisions.some(
          (revision) =>
            !revision.operationKinds.includes(params.request.operationKind) ||
            (params.request.purpose === 'BUYOFF' &&
              (!params.request.buyoffRole ||
                !revision.buyoffRoles.includes(params.request.buyoffRole))),
        )
      ) {
        throwRefusal(
          'SCOPE_MISMATCH',
          'The operation and required scope revisions must match tenant, project, kind, and buyoff role.',
        );
      }
      const created = await mes2(tx).mes2OperationCompetencyRequirement.create({
        data: {
          id: params.requirementId,
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          travelerRevisionOperationId: params.travelerRevisionOperationId,
          operationKind: params.request.operationKind,
          purpose: params.request.purpose,
          buyoffRole: params.request.buyoffRole ?? null,
          requiredScopeRevisionIds: params.request.requiredScopeRevisionIds,
          allowDeputy: params.request.allowDeputy,
          independenceRequired: params.request.independenceRequired,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.assign',
        objectType: 'Mes2OperationCompetencyRequirement',
        objectId: created.id,
        summary: 'Pinned a MES2 operation competency requirement.',
        details: {
          travelerRevisionOperationId: params.travelerRevisionOperationId,
          purpose: params.request.purpose,
          buyoffRole: params.request.buyoffRole ?? null,
        },
      });
      return created.id;
    });
    const row = await mes2(this.prisma).mes2OperationCompetencyRequirement.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row)
      throw new ForgeOpsError('NOT_FOUND', 'The traveler revision operation was not found.');
    return mapRequirement(row);
  }

  async recordEligibility(
    params: MesCompetencyMutationContext & {
      snapshotId: string;
      request: {
        projectId: string;
        personId: string;
        travelerRevisionOperationId: string;
        requirementId: string;
        actingAsDeputyForPersonId?: string;
      };
    },
  ): Promise<Mes2AssignmentEligibilitySnapshot> {
    const resultId = await this.withIdempotency(
      params,
      'mes.competency.assign.eligibility',
      async (tx) => {
        const requirement = await mes2(tx).mes2OperationCompetencyRequirement.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.request.projectId,
            id: params.request.requirementId,
            travelerRevisionOperationId: params.request.travelerRevisionOperationId,
          },
        });
        if (!requirement) return null;
        const asOf = new Date().toISOString();
        const mappedRequirement = mapRequirement(requirement);
        const decision = await this.evaluateAuthorization(tx, {
          organizationId: params.organizationId,
          projectId: params.request.projectId,
          personId: params.request.personId,
          purpose: mappedRequirement.purpose,
          operationKind: mappedRequirement.operationKind,
          travelerRevisionOperationId: params.request.travelerRevisionOperationId,
          buyoffRole: mappedRequirement.buyoffRole,
          priorBuyoffPersonIds: [],
          asOf,
          requirements: [mappedRequirement],
          ...(params.request.actingAsDeputyForPersonId !== undefined
            ? { actingAsDeputyForPersonId: params.request.actingAsDeputyForPersonId }
            : {}),
        });
        const created = await mes2(tx).mes2AssignmentEligibilitySnapshot.create({
          data: {
            id: params.snapshotId,
            organizationId: params.organizationId,
            projectId: params.request.projectId,
            personId: params.request.personId,
            travelerRevisionOperationId: params.request.travelerRevisionOperationId,
            requirementId: params.request.requirementId,
            asOf: new Date(asOf),
            authorized: decision.authorized,
            refusalCode: decision.refusalCode,
            refusalMessage: decision.refusalMessage,
            qualificationIds: decision.qualificationIds,
            deputyDelegationId: decision.deputyDelegationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.competency.assign',
          objectType: 'Mes2AssignmentEligibilitySnapshot',
          objectId: created.id,
          summary: 'Recorded a MES2 assignment eligibility snapshot.',
          details: {
            authorized: decision.authorized,
            refusalCode: decision.refusalCode,
            requirementId: params.request.requirementId,
          },
        });
        return created.id;
      },
    );
    const row = await mes2(this.prisma).mes2AssignmentEligibilitySnapshot.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row)
      throw new ForgeOpsError('NOT_FOUND', 'The MES2 competency requirement was not found.');
    return mapEligibility(row);
  }

  async authorize(
    params: MesCompetencyMutationContext & Mes2AuthorizeCommand,
  ): Promise<Mes2AuthorizationDecision> {
    const resultId = await this.withIdempotency(params, 'mes.competency.authorize', async (tx) => {
      await this.advisoryLock(
        tx,
        `mes2:authorize:${params.organizationId}:${params.projectId}:${params.personId}:${params.purpose}`,
      );
      const asOf = params.asOf ?? new Date().toISOString();
      const requirements = await this.loadAuthorizationRequirements(tx, params);
      const evaluation = await this.evaluateAuthorization(tx, {
        organizationId: params.organizationId,
        projectId: params.projectId,
        personId: params.personId,
        purpose: params.purpose,
        operationKind: params.operationKind,
        buyoffRole: params.buyoffRole ?? null,
        priorBuyoffPersonIds: params.priorBuyoffPersonIds ?? [],
        asOf,
        requirements,
        ...(params.travelerRevisionOperationId !== undefined
          ? { travelerRevisionOperationId: params.travelerRevisionOperationId }
          : {}),
        ...(params.actingAsDeputyForPersonId !== undefined
          ? { actingAsDeputyForPersonId: params.actingAsDeputyForPersonId }
          : {}),
      });
      const created = await mes2(tx).mes2AuthorizationDecision.create({
        data: {
          id: params.decisionId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          personId: params.personId,
          purpose: params.purpose,
          operationKind: params.operationKind,
          travelerRevisionOperationId: params.travelerRevisionOperationId ?? null,
          operationInstanceId: params.operationInstanceId ?? null,
          buyoffRole: params.buyoffRole ?? null,
          asOf: new Date(asOf),
          authorized: evaluation.authorized,
          refusalCode: evaluation.refusalCode,
          refusalMessage: evaluation.refusalMessage,
          qualificationIds: evaluation.qualificationIds,
          deputyDelegationId: evaluation.deputyDelegationId,
          requirementIds: evaluation.requirementIds,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          idempotencyKey: params.idempotencyKey,
          requestFingerprint: params.requestFingerprint,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.competency.authorize',
        objectType: 'Mes2AuthorizationDecision',
        objectId: created.id,
        summary: evaluation.authorized
          ? 'Authorized a MES2 competency boundary.'
          : 'Refused a MES2 competency boundary.',
        details: {
          purpose: params.purpose,
          authorized: evaluation.authorized,
          refusalCode: evaluation.refusalCode,
          travelerRevisionOperationId: params.travelerRevisionOperationId ?? null,
          operationInstanceId: params.operationInstanceId ?? null,
        },
      });
      return created.id;
    });
    const row = await mes2(this.prisma).mes2AuthorizationDecision.findFirst({
      where: { organizationId: params.organizationId, id: resultId },
    });
    if (!row) throw new ForgeOpsError('INTERNAL', 'MES2 authorization decision was not persisted.');
    return mapDecision(row);
  }

  async authorizeExecutionBoundary(
    params: MesCompetencyMutationContext & {
      projectId: string;
      personId: string;
      purpose: Extract<Mes2AuthorizationPurpose, 'EXECUTION_START' | 'BUYOFF'>;
      operationKind: Mes0OperationKind;
      travelerRevisionOperationId: string;
      operationInstanceId?: string;
      buyoffRole?: Mes0BuyoffRole | null;
      priorBuyoffPersonIds?: string[];
      asOf?: string;
      actingAsDeputyForPersonId?: string;
      decisionId: string;
    },
  ): Promise<Mes2ExecutionBoundaryResult> {
    const requirements = await this.listOperationRequirements(
      params.organizationId,
      params.travelerRevisionOperationId,
      params.purpose,
      params.purpose === 'BUYOFF' ? (params.buyoffRole ?? null) : undefined,
    );
    if (requirements.length === 0) return { mode: 'MES0_FALLBACK' };
    const decision = await this.authorize({
      organizationId: params.organizationId,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
      idempotencyKey: params.idempotencyKey,
      requestFingerprint: params.requestFingerprint,
      projectId: params.projectId,
      personId: params.personId,
      purpose: params.purpose,
      operationKind: params.operationKind,
      travelerRevisionOperationId: params.travelerRevisionOperationId,
      decisionId: params.decisionId,
      ...(params.operationInstanceId !== undefined
        ? { operationInstanceId: params.operationInstanceId }
        : {}),
      ...(params.buyoffRole !== undefined ? { buyoffRole: params.buyoffRole } : {}),
      ...(params.priorBuyoffPersonIds !== undefined
        ? { priorBuyoffPersonIds: params.priorBuyoffPersonIds }
        : {}),
      ...(params.asOf !== undefined ? { asOf: params.asOf } : {}),
      ...(params.actingAsDeputyForPersonId !== undefined
        ? { actingAsDeputyForPersonId: params.actingAsDeputyForPersonId }
        : {}),
    });
    if (!decision.authorized) {
      throwRefusal(
        decision.refusalCode ?? 'NOT_AUTHORIZED',
        decision.refusalMessage ?? 'MES2 authorization refused.',
      );
    }
    return { mode: 'MES2', decision };
  }

  private async loadAuthorizationRequirements(
    tx: TransactionClient,
    params: {
      organizationId: string;
      projectId: string;
      purpose: Mes2AuthorizationPurpose;
      operationKind: Mes0OperationKind;
      travelerRevisionOperationId?: string;
      buyoffRole?: Mes0BuyoffRole | null;
      requiredScopeRevisionIds?: string[];
      allowDeputy?: boolean;
      independenceRequired?: boolean;
    },
  ): Promise<Mes2OperationCompetencyRequirement[]> {
    if (params.travelerRevisionOperationId) {
      const rows = await mes2(tx).mes2OperationCompetencyRequirement.findMany({
        where: {
          organizationId: params.organizationId,
          projectId: params.projectId,
          travelerRevisionOperationId: params.travelerRevisionOperationId,
          purpose: params.purpose,
          operationKind: params.operationKind,
          ...(params.purpose === 'BUYOFF' ? { buyoffRole: params.buyoffRole ?? null } : {}),
        },
      });
      return rows.map(mapRequirement);
    }
    if (!params.requiredScopeRevisionIds || params.requiredScopeRevisionIds.length === 0) {
      return [];
    }
    // Explicit evaluate path may synthesize a transient requirement from the request.
    return [
      Mes2OperationCompetencyRequirementSchema.parse({
        kind: 'MES2_OPERATION_COMPETENCY_REQUIREMENT',
        contractVersion: MES2_CONTRACT_VERSION,
        id: uuidv7(),
        organizationId: params.organizationId,
        projectId: params.projectId,
        travelerRevisionOperationId: '00000000-0000-7000-a000-000000000000',
        operationKind: params.operationKind,
        purpose: params.purpose,
        buyoffRole: params.buyoffRole ?? null,
        requiredScopeRevisionIds: params.requiredScopeRevisionIds,
        allowDeputy: params.allowDeputy ?? false,
        independenceRequired: params.independenceRequired ?? true,
        createdAt: new Date().toISOString(),
      }),
    ];
  }

  private async evaluateAuthorization(
    tx: TransactionClient,
    input: {
      organizationId: string;
      projectId: string;
      personId: string;
      purpose: Mes2AuthorizationPurpose;
      operationKind: Mes0OperationKind;
      travelerRevisionOperationId?: string;
      buyoffRole: Mes0BuyoffRole | null;
      priorBuyoffPersonIds: string[];
      asOf: string;
      actingAsDeputyForPersonId?: string;
      requirements: Mes2OperationCompetencyRequirement[];
    },
  ): Promise<{
    authorized: boolean;
    refusalCode: string | null;
    refusalMessage: string | null;
    qualificationIds: string[];
    deputyDelegationId: string | null;
    requirementIds: string[];
  }> {
    const scopeRevisionIds = [
      ...new Set(input.requirements.flatMap((requirement) => requirement.requiredScopeRevisionIds)),
    ];
    const [qualifications, scopeRevisions, evidence, delegations] = await Promise.all([
      mes2(tx)
        .mes2PersonQualification.findMany({
          where: { organizationId: input.organizationId, projectId: input.projectId },
        })
        .then((rows) => rows.map(mapQualification)),
      mes2(tx)
        .mes2QualificationScopeRevision.findMany({
          where: {
            organizationId: input.organizationId,
            projectId: input.projectId,
            id: { in: scopeRevisionIds },
          },
        })
        .then((rows) => rows.map(mapScopeRevision)),
      mes2(tx)
        .mes2QualificationEvidence.findMany({
          where: { organizationId: input.organizationId, projectId: input.projectId },
        })
        .then((rows) => rows.map(mapEvidence)),
      mes2(tx)
        .mes2DeputyDelegation.findMany({
          where: { organizationId: input.organizationId, projectId: input.projectId },
        })
        .then((rows) => rows.map(mapDelegation)),
    ]);
    const evaluated = evaluateMes2Authorization({
      organizationId: input.organizationId,
      projectId: input.projectId,
      personId: input.personId,
      purpose: input.purpose,
      operationKind: input.operationKind,
      buyoffRole: input.buyoffRole,
      asOf: input.asOf,
      requirements: input.requirements,
      qualifications,
      scopeRevisions,
      evidenceByQualificationId: evidenceMap(evidence),
      delegations,
      priorBuyoffPersonIds: input.priorBuyoffPersonIds,
      ...(input.actingAsDeputyForPersonId !== undefined
        ? { actingAsDeputyForPersonId: input.actingAsDeputyForPersonId }
        : {}),
    });
    if (!evaluated.ok) {
      return {
        authorized: false,
        refusalCode: evaluated.code,
        refusalMessage: evaluated.message,
        qualificationIds: [],
        deputyDelegationId: null,
        requirementIds: input.requirements.map((requirement) => requirement.id),
      };
    }
    return {
      authorized: true,
      refusalCode: null,
      refusalMessage: null,
      qualificationIds: evaluated.value.qualificationIds,
      deputyDelegationId: evaluated.value.deputyDelegationId,
      requirementIds: evaluated.value.requirementIds,
    };
  }

  private async enableProjection(tx: TransactionClient): Promise<void> {
    await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes2_projection', 'on', true)`);
  }

  private async advisoryLock(tx: TransactionClient, lockKey: string): Promise<void> {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
  }

  private async withIdempotency(
    params: { organizationId: string; idempotencyKey: string; requestFingerprint: string },
    scope: string,
    execute: (tx: TransactionClient) => Promise<string | null>,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${scope}:${params.idempotencyKey}`}, 0))`,
      );
      const existing = await tx.idempotencyRecord.findFirst({
        where: {
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
        },
      });
      if (existing) {
        if (existing.requestFingerprint !== params.requestFingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was reused for a different MES2 command.',
          );
        }
        if (existing.status === 'COMPLETED' && existing.resultRef) return existing.resultRef;
        throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent MES2 command is incomplete.');
      }
      await tx.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
          requestFingerprint: params.requestFingerprint,
          status: 'IN_FLIGHT',
        },
      });
      const resultRef = await execute(tx);
      if (!resultRef)
        throw new ForgeOpsError('NOT_FOUND', 'The MES2 competency resource was not found.');
      await tx.idempotencyRecord.update({
        where: {
          organizationId_scope_key: {
            organizationId: params.organizationId,
            scope,
            key: params.idempotencyKey,
          },
        },
        data: { status: 'COMPLETED', resultRef, completedAt: new Date() },
      });
      return resultRef;
    });
  }
}
