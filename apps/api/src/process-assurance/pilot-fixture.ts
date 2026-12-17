// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import type { AuthenticatedPrincipal, FixturePin, PinKind } from '@forgeops/shared';
import {
  SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
  SYNTHETIC_FIXTURE_MANIFEST_ID,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  createAppendixARules,
} from '@forgeops/shared';

import { seedCs2Feedstock } from './cs2-seed';
import { seedCs3ProcessEvidence } from './cs3-seed';
import type { ProcessAssuranceService } from './process-assurance.service';
import type { ProcessAssuranceStore, StoredMaterialIdentity } from './process-assurance.store';

const assumption = (
  key: string,
  value: string,
  rationale: string,
  intendedUse: string,
  replacementTrigger: string,
): FixturePin => ({
  key,
  value,
  kind: 'FIXTURE_ASSUMPTION',
  replaceable: true,
  citedPublicSource: null,
  assumption: {
    key,
    value,
    rationale,
    owner: 'product-technical-lead',
    verificationState: 'UNVERIFIED',
    intendedUse,
    replacementTrigger,
  },
});

export function createCs0Pins(): FixturePin[] {
  return [
    {
      key: 'material.4340.designation',
      value: 'SAE 4340 · UNS G43400',
      kind: 'PUBLIC_MATERIAL',
      replaceable: false,
      citedPublicSource: 'SAE / UNS public designation for AISI 4340',
      assumption: null,
    },
    {
      key: 'material.4330.designation',
      value: 'SAE 4330',
      kind: 'PUBLIC_MATERIAL',
      replaceable: false,
      citedPublicSource: 'SAE / AISI public designation for unmodified 4330',
      assumption: null,
    },
    {
      key: 'material.4330M.designation',
      value: 'SAE 4330M',
      kind: 'PUBLIC_MATERIAL',
      replaceable: false,
      citedPublicSource: 'SAE public designation for modified 4330M',
      assumption: null,
    },
    {
      key: 'material.4330V.designation',
      value: 'SAE 4330V',
      kind: 'PUBLIC_MATERIAL',
      replaceable: false,
      citedPublicSource: 'SAE public designation for vanadium-named 4330V',
      assumption: null,
    },
    {
      key: 'characterization.structure',
      value: 'ISO 14232-1 domain headings',
      kind: 'PUBLIC_SPEC',
      replaceable: false,
      citedPublicSource: 'ISO 14232-1 thermal spray powder characterization structure',
      assumption: null,
    },
    assumption(
      'assumption.product-form',
      'gas-atomized powder',
      'Needed to exercise a powder G1 path; AMS wrought specs do not establish powder form.',
      'Test snapshots and later CS2 product records labeled as assumptions.',
      'Replace when an approved CoA or product data sheet states the atomization route.',
    ),
    assumption(
      'assumption.4340-condition',
      'annealed powder',
      'Creates a distinct analogue particle state versus the candidate.',
      'Comparability tests; must not be cited as measured condition.',
      'Replace when a characterization result or approved datasheet states condition.',
    ),
    assumption(
      'assumption.4330-condition',
      'as-atomized powder',
      'Creates a distinct candidate state; not inferred from the SAE number.',
      'Comparability tests; must not be cited as measured condition.',
      'Replace when a characterization result or approved datasheet states condition.',
    ),
  ];
}

function classifications(entries: Record<string, PinKind>): Record<string, PinKind> {
  return entries;
}

export function createCs0Identities(organizationId: string): StoredMaterialIdentity[] {
  return [
    {
      id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
      organizationId,
      revision: 1,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
      designationSystem: 'SAE',
      designation: '4340',
      gradeVariant: null,
      governingSpecFamily: 'AMS 6414 / AMS 6415 (wrought family; not a powder spec)',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      productForm: 'gas-atomized powder',
      condition: 'annealed powder',
      manufacturingRoute: null,
      fieldClassifications: classifications({
        designation: 'PUBLIC_MATERIAL',
        governingSpecFamily: 'FIXTURE_ASSUMPTION',
        productForm: 'FIXTURE_ASSUMPTION',
        condition: 'FIXTURE_ASSUMPTION',
      }),
    },
    {
      id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      organizationId,
      revision: 1,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      designationSystem: 'SAE',
      designation: '4330',
      gradeVariant: 'unmodified',
      governingSpecFamily: 'SAE/AISI 4330 chemistry family',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      productForm: 'gas-atomized powder',
      condition: 'as-atomized powder',
      manufacturingRoute: null,
      fieldClassifications: classifications({
        designation: 'PUBLIC_MATERIAL',
        governingSpecFamily: 'PUBLIC_SPEC',
        productForm: 'FIXTURE_ASSUMPTION',
        condition: 'FIXTURE_ASSUMPTION',
      }),
    },
    {
      id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330M,
      organizationId,
      revision: 1,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
      designationSystem: 'SAE',
      designation: '4330M',
      gradeVariant: 'modified',
      governingSpecFamily: 'AMS 6411 / AMS 6427 (wrought family; not a powder spec)',
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      productForm: 'gas-atomized powder',
      condition: null,
      manufacturingRoute: null,
      fieldClassifications: classifications({
        designation: 'PUBLIC_MATERIAL',
        governingSpecFamily: 'FIXTURE_ASSUMPTION',
        productForm: 'FIXTURE_ASSUMPTION',
      }),
    },
    {
      id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330V,
      organizationId,
      revision: 1,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
      designationSystem: 'SAE',
      designation: '4330V',
      gradeVariant: 'vanadium-named',
      governingSpecFamily: null,
      governingSpecRevision: 'ISSUE_UNVERIFIED',
      productForm: 'gas-atomized powder',
      condition: null,
      manufacturingRoute: null,
      fieldClassifications: classifications({
        designation: 'PUBLIC_MATERIAL',
        productForm: 'FIXTURE_ASSUMPTION',
      }),
    },
  ];
}

export class ProcessAssurancePilotFixtureService {
  constructor(
    private readonly store: ProcessAssuranceStore,
    private readonly service: ProcessAssuranceService,
  ) {}

  async seed(): Promise<void> {
    const pins = createCs0Pins();
    const contentSha256 = createHash('sha256').update(JSON.stringify(pins)).digest('hex');

    await this.store.seedContract({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: 'SYN-PILOT-CS-4340-4330-01',
      manifestId: SYNTHETIC_FIXTURE_MANIFEST_ID,
      manifestVersion: 1,
      manifestFormat: 'forgeops.process-assurance-fixture/v1',
      contentSha256,
      pins,
      identities: createCs0Identities(SYNTHETIC_ORGANIZATION_ID),
      matrixId: SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
      matrixVersion: 2,
      matrixOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      rules: createAppendixARules(),
    });

    const publisher: AuthenticatedPrincipal = {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      sessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
      displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
      email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
      roleKeys: ['QUALITY_ENGINEER'],
      expiresAt: '2030-01-01T00:00:00.000Z',
    };
    const engineerReviewer: AuthenticatedPrincipal = {
      ...publisher,
      personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      sessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.ENGINEER_REVIEWER,
      displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
      email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
      roleKeys: ['ENGINEER'],
    };
    const manufacturingReviewer: AuthenticatedPrincipal = {
      ...publisher,
      personId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      sessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.MANUFACTURING_REVIEWER,
      displayName: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.displayName,
      email: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.email,
      roleKeys: ['MANUFACTURING_ENGINEER'],
    };

    const matrix = await this.store.findMatrix(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
    );

    if (matrix?.state !== 'RELEASED') {
      await this.service.reviewMatrix(engineerReviewer, SYNTHETIC_APPLICABILITY_MATRIX_V2_ID);
      await this.service.reviewMatrix(manufacturingReviewer, SYNTHETIC_APPLICABILITY_MATRIX_V2_ID);
      await this.service.publishMatrix(publisher, SYNTHETIC_APPLICABILITY_MATRIX_V2_ID);
    }

    const seatAssignments = [
      {
        seat: 'TECHNICAL' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      },
      {
        seat: 'MATERIALS' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
      {
        seat: 'PROCESS' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      },
      {
        seat: 'QUALITY' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      },
      {
        seat: 'SAFETY' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
      {
        seat: 'APPLICATION' as const,
        holderPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        deputyPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      },
    ];

    for (const assignment of seatAssignments) {
      await this.service.assignSeat(publisher, SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID, assignment);
    }

    await seedCs2Feedstock(this.store);
    await seedCs3ProcessEvidence(this.store);
  }
}
