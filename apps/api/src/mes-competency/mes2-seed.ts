// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES2_DISPLAY,
  MES2_FIXTURE_EFFECTIVE_AT,
  MES2_FIXTURE_EXPIRES_AT,
  MES2_PUMP_COVER_IDS,
  MES2_SYNTHETIC_VISIBILITY,
  hashCanonicalJson,
} from '@forgeops/shared';

import type { MesCompetencyStore } from './mes-competency.store';

export async function seedMes2PumpCoverCompetency(input: {
  store: MesCompetencyStore;
  actorPersonId: string;
  actorSessionId: string;
  sprayTravelerRevisionOperationId: string;
  inspectionTravelerRevisionOperationId: string;
}): Promise<void> {
  const { store, actorPersonId, actorSessionId } = input;
  const organizationId = MES2_PUMP_COVER_IDS.organizationId;
  const ctx = {
    organizationId,
    actorPersonId,
    actorSessionId,
  };

  await store.createSkill({
    ...ctx,
    skillId: MES2_PUMP_COVER_IDS.spraySkill,
    request: {
      displayId: MES2_DISPLAY.spraySkill,
      name: 'Synthetic industrial spray operate',
      description: 'Synthetic skill for operating the pump-cover cold-spray cell.',
    },
    idempotencyKey: 'mes2-seed-spray-skill',
    requestFingerprint: hashCanonicalJson({ skill: MES2_PUMP_COVER_IDS.spraySkill }),
  });

  await store.createSkill({
    ...ctx,
    skillId: MES2_PUMP_COVER_IDS.inspectSkill,
    request: {
      displayId: MES2_DISPLAY.inspectSkill,
      name: 'Synthetic dimensional inspect',
      description: 'Synthetic skill for pump-cover inspection buyoff.',
    },
    idempotencyKey: 'mes2-seed-inspect-skill',
    requestFingerprint: hashCanonicalJson({ skill: MES2_PUMP_COVER_IDS.inspectSkill }),
  });

  await store.createCertification({
    ...ctx,
    certificationId: MES2_PUMP_COVER_IDS.operatorCert,
    request: {
      displayId: MES2_DISPLAY.operatorCert,
      name: 'Synthetic pump-cover operator certification',
      issuingBody: MES2_DISPLAY.issuingBody,
      description: 'Synthetic operator certification for the pump-cover fixture.',
    },
    idempotencyKey: 'mes2-seed-operator-cert',
    requestFingerprint: hashCanonicalJson({ cert: MES2_PUMP_COVER_IDS.operatorCert }),
  });

  await store.createCertification({
    ...ctx,
    certificationId: MES2_PUMP_COVER_IDS.inspectorCert,
    request: {
      displayId: MES2_DISPLAY.inspectorCert,
      name: 'Synthetic pump-cover inspector certification',
      issuingBody: MES2_DISPLAY.issuingBody,
      description: 'Synthetic inspector certification for the pump-cover fixture.',
    },
    idempotencyKey: 'mes2-seed-inspector-cert',
    requestFingerprint: hashCanonicalJson({ cert: MES2_PUMP_COVER_IDS.inspectorCert }),
  });

  await store.createScope({
    ...ctx,
    scopeId: MES2_PUMP_COVER_IDS.sprayScope,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      displayId: MES2_DISPLAY.sprayScope,
      name: 'Synthetic spray qualification scope',
    },
    idempotencyKey: 'mes2-seed-spray-scope',
    requestFingerprint: hashCanonicalJson({ scope: MES2_PUMP_COVER_IDS.sprayScope }),
  });

  await store.createScope({
    ...ctx,
    scopeId: MES2_PUMP_COVER_IDS.inspectScope,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      displayId: MES2_DISPLAY.inspectScope,
      name: 'Synthetic inspection qualification scope',
    },
    idempotencyKey: 'mes2-seed-inspect-scope',
    requestFingerprint: hashCanonicalJson({ scope: MES2_PUMP_COVER_IDS.inspectScope }),
  });

  await store.createScopeRevision({
    ...ctx,
    scopeId: MES2_PUMP_COVER_IDS.sprayScope,
    revisionId: MES2_PUMP_COVER_IDS.sprayScopeRevision,
    request: {
      operationKinds: ['COLD_SPRAY'],
      processFamily: MES2_DISPLAY.processFamily,
      buyoffRoles: ['OPERATOR', 'INSPECTOR'],
      skillIds: [MES2_PUMP_COVER_IDS.spraySkill],
      certificationIds: [MES2_PUMP_COVER_IDS.operatorCert, MES2_PUMP_COVER_IDS.inspectorCert],
      requiresEvidence: false,
      effectiveAt: MES2_FIXTURE_EFFECTIVE_AT,
    },
    idempotencyKey: 'mes2-seed-spray-scope-rev',
    requestFingerprint: hashCanonicalJson({
      revision: MES2_PUMP_COVER_IDS.sprayScopeRevision,
    }),
  });

  await store.createScopeRevision({
    ...ctx,
    scopeId: MES2_PUMP_COVER_IDS.inspectScope,
    revisionId: MES2_PUMP_COVER_IDS.inspectScopeRevision,
    request: {
      operationKinds: ['INSPECTION'],
      processFamily: MES2_DISPLAY.processFamily,
      buyoffRoles: ['INSPECTOR'],
      skillIds: [MES2_PUMP_COVER_IDS.inspectSkill],
      certificationIds: [MES2_PUMP_COVER_IDS.inspectorCert],
      requiresEvidence: false,
      effectiveAt: MES2_FIXTURE_EFFECTIVE_AT,
    },
    idempotencyKey: 'mes2-seed-inspect-scope-rev',
    requestFingerprint: hashCanonicalJson({
      revision: MES2_PUMP_COVER_IDS.inspectScopeRevision,
    }),
  });

  await store.attainQualification({
    ...ctx,
    qualificationId: MES2_PUMP_COVER_IDS.operatorQualification,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      personId: MES2_PUMP_COVER_IDS.operatorPersonId,
      scopeRevisionId: MES2_PUMP_COVER_IDS.sprayScopeRevision,
      skillId: MES2_PUMP_COVER_IDS.spraySkill,
      certificationId: MES2_PUMP_COVER_IDS.operatorCert,
      effectiveAt: MES2_FIXTURE_EFFECTIVE_AT,
      expiresAt: MES2_FIXTURE_EXPIRES_AT,
      evidenceRequired: false,
    },
    idempotencyKey: 'mes2-seed-operator-qual',
    requestFingerprint: hashCanonicalJson({
      qualification: MES2_PUMP_COVER_IDS.operatorQualification,
    }),
  });

  await store.attainQualification({
    ...ctx,
    qualificationId: MES2_PUMP_COVER_IDS.inspectorQualification,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      personId: MES2_PUMP_COVER_IDS.inspectorPersonId,
      scopeRevisionId: MES2_PUMP_COVER_IDS.inspectScopeRevision,
      skillId: MES2_PUMP_COVER_IDS.inspectSkill,
      certificationId: MES2_PUMP_COVER_IDS.inspectorCert,
      effectiveAt: MES2_FIXTURE_EFFECTIVE_AT,
      expiresAt: MES2_FIXTURE_EXPIRES_AT,
      evidenceRequired: false,
    },
    idempotencyKey: 'mes2-seed-inspector-qual',
    requestFingerprint: hashCanonicalJson({
      qualification: MES2_PUMP_COVER_IDS.inspectorQualification,
    }),
  });

  await store.attainQualification({
    ...ctx,
    qualificationId: MES2_PUMP_COVER_IDS.inspectorSprayQualification,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      personId: MES2_PUMP_COVER_IDS.inspectorPersonId,
      scopeRevisionId: MES2_PUMP_COVER_IDS.sprayScopeRevision,
      skillId: MES2_PUMP_COVER_IDS.spraySkill,
      certificationId: MES2_PUMP_COVER_IDS.inspectorCert,
      effectiveAt: MES2_FIXTURE_EFFECTIVE_AT,
      expiresAt: MES2_FIXTURE_EXPIRES_AT,
      evidenceRequired: false,
    },
    idempotencyKey: 'mes2-seed-inspector-spray-qual',
    requestFingerprint: hashCanonicalJson({
      qualification: MES2_PUMP_COVER_IDS.inspectorSprayQualification,
    }),
  });

  await store.pinOperationRequirement({
    ...ctx,
    requirementId: MES2_PUMP_COVER_IDS.sprayStartRequirement,
    travelerRevisionOperationId: input.sprayTravelerRevisionOperationId,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      operationKind: 'COLD_SPRAY',
      purpose: 'EXECUTION_START',
      requiredScopeRevisionIds: [MES2_PUMP_COVER_IDS.sprayScopeRevision],
      allowDeputy: false,
      independenceRequired: true,
    },
    idempotencyKey: 'mes2-seed-spray-start-req',
    requestFingerprint: hashCanonicalJson({
      requirement: MES2_PUMP_COVER_IDS.sprayStartRequirement,
    }),
  });

  await store.pinOperationRequirement({
    ...ctx,
    requirementId: MES2_PUMP_COVER_IDS.sprayOperatorBuyoffRequirement,
    travelerRevisionOperationId: input.sprayTravelerRevisionOperationId,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      operationKind: 'COLD_SPRAY',
      purpose: 'BUYOFF',
      buyoffRole: 'OPERATOR',
      requiredScopeRevisionIds: [MES2_PUMP_COVER_IDS.sprayScopeRevision],
      allowDeputy: false,
      independenceRequired: true,
    },
    idempotencyKey: 'mes2-seed-spray-op-buyoff-req',
    requestFingerprint: hashCanonicalJson({
      requirement: MES2_PUMP_COVER_IDS.sprayOperatorBuyoffRequirement,
    }),
  });

  await store.pinOperationRequirement({
    ...ctx,
    requirementId: MES2_PUMP_COVER_IDS.sprayInspectorBuyoffRequirement,
    travelerRevisionOperationId: input.sprayTravelerRevisionOperationId,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      operationKind: 'COLD_SPRAY',
      purpose: 'BUYOFF',
      buyoffRole: 'INSPECTOR',
      requiredScopeRevisionIds: [MES2_PUMP_COVER_IDS.sprayScopeRevision],
      allowDeputy: false,
      independenceRequired: true,
    },
    idempotencyKey: 'mes2-seed-spray-insp-buyoff-req',
    requestFingerprint: hashCanonicalJson({
      requirement: MES2_PUMP_COVER_IDS.sprayInspectorBuyoffRequirement,
    }),
  });

  await store.pinOperationRequirement({
    ...ctx,
    requirementId: MES2_PUMP_COVER_IDS.inspectStartRequirement,
    travelerRevisionOperationId: input.inspectionTravelerRevisionOperationId,
    request: {
      projectId: MES2_PUMP_COVER_IDS.projectId,
      operationKind: 'INSPECTION',
      purpose: 'EXECUTION_START',
      requiredScopeRevisionIds: [MES2_PUMP_COVER_IDS.inspectScopeRevision],
      allowDeputy: false,
      independenceRequired: true,
    },
    idempotencyKey: 'mes2-seed-inspect-start-req',
    requestFingerprint: hashCanonicalJson({
      requirement: MES2_PUMP_COVER_IDS.inspectStartRequirement,
    }),
  });

  void MES2_SYNTHETIC_VISIBILITY;
}
