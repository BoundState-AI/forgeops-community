// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES0_INSPECTOR_PERSON_ID,
  MES0_PUMP_COVER_IDS,
  MES0_OPERATOR_PERSON_ID,
} from './mes0-synthetic-profile';
import { SYNTHETIC_ORGANIZATION_ID } from './organization';
import { SYNTHETIC_PROJECT_ID } from './programs';

export const MES2_FIXTURE_AS_OF = '2026-08-29T12:00:00.000Z';
export const MES2_FIXTURE_EFFECTIVE_AT = '2026-01-01T00:00:00.000Z';
export const MES2_FIXTURE_EXPIRES_AT = '2027-12-31T00:00:00.000Z';
export const MES2_FIXTURE_EXPIRED_AT = '2026-01-02T00:00:00.000Z';

export const MES2_PUMP_COVER_IDS = Object.freeze({
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  operatorPersonId: MES0_OPERATOR_PERSON_ID,
  inspectorPersonId: MES0_INSPECTOR_PERSON_ID,
  spraySkill: '0190f0e5-0000-7000-a000-00000000d001',
  inspectSkill: '0190f0e5-0000-7000-a000-00000000d002',
  operatorCert: '0190f0e5-0000-7000-a000-00000000d011',
  inspectorCert: '0190f0e5-0000-7000-a000-00000000d012',
  sprayScope: '0190f0e5-0000-7000-a000-00000000d021',
  inspectScope: '0190f0e5-0000-7000-a000-00000000d022',
  sprayScopeRevision: '0190f0e5-0000-7000-a000-00000000d031',
  inspectScopeRevision: '0190f0e5-0000-7000-a000-00000000d032',
  operatorQualification: '0190f0e5-0000-7000-a000-00000000d041',
  inspectorQualification: '0190f0e5-0000-7000-a000-00000000d042',
  inspectorSprayQualification: '0190f0e5-0000-7000-a000-00000000d043',
  operatorEvidence: '0190f0e5-0000-7000-a000-00000000d051',
  inspectorEvidence: '0190f0e5-0000-7000-a000-00000000d052',
  sprayStartRequirement: '0190f0e5-0000-7000-a000-00000000d061',
  sprayOperatorBuyoffRequirement: '0190f0e5-0000-7000-a000-00000000d062',
  sprayInspectorBuyoffRequirement: '0190f0e5-0000-7000-a000-00000000d063',
  inspectStartRequirement: '0190f0e5-0000-7000-a000-00000000d064',
  sprayOpDef: MES0_PUMP_COVER_IDS.sprayOpDef,
  inspectionOpDef: MES0_PUMP_COVER_IDS.inspectionOpDef,
});

export const MES2_DISPLAY = Object.freeze({
  spraySkill: 'SKILL-SYN-HN-SPRAY',
  inspectSkill: 'SKILL-SYN-HN-INSPECT',
  operatorCert: 'CERT-SYN-HN-OPERATOR',
  inspectorCert: 'CERT-SYN-HN-INSPECTOR',
  sprayScope: 'SCOPE-SYN-HN-SPRAY',
  inspectScope: 'SCOPE-SYN-HN-INSPECT',
  processFamily: 'synthetic-industrial-pump-cover',
  issuingBody: 'BoundState Synthetic Board',
});
