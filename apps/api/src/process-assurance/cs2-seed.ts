// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import {
  SYNTHETIC_CHARACTERIZATION_METHOD_IDS,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_FEEDSTOCK_PRODUCT_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_POWDER_SAMPLE_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type CharacterizationMethod,
  type ChemistryDistribution,
  type EvidenceDomain,
  type PsdDistribution,
} from '@forgeops/shared';

import type { ProcessAssuranceStore } from './process-assurance.store';

export function completePsd(): PsdDistribution {
  return {
    bins: [
      { binLow: 1, binHigh: 10, fraction: 0.05 },
      { binLow: 10, binHigh: 25, fraction: 0.25 },
      { binLow: 25, binHigh: 45, fraction: 0.4 },
      { binLow: 45, binHigh: 75, fraction: 0.22 },
      { binLow: 75, binHigh: 120, fraction: 0.08 },
    ],
    basis: 'VOLUME',
    methodKey: 'ISO-13320',
    d10: 12.4,
    d50: 33.1,
    d90: 68.2,
    lowerTailFraction: 0.02,
    upperTailFraction: 0.03,
    repeats: [
      { repeatIndex: 1, d10: 12.1, d50: 32.8, d90: 67.9 },
      { repeatIndex: 2, d10: 12.7, d50: 33.4, d90: 68.5 },
    ],
    units: 'um',
  };
}

export function d50OnlyPayload(): Record<string, unknown> {
  return { d50: 33.1, units: 'um' };
}

export function completeChemistry(): ChemistryDistribution {
  return {
    methodKey: 'ICP-OES',
    unitsBasis: 'wt-percent',
    analytes: [
      { analyte: 'C', value: 0.3, unit: 'wt-percent' },
      { analyte: 'Ni', value: 1.8, unit: 'wt-percent' },
      { analyte: 'Cr', value: 0.8, unit: 'wt-percent' },
    ],
  };
}

export function characterizationMethods(): CharacterizationMethod[] {
  const createdAt = '2026-08-18T00:00:00.000Z';
  return [
    method(
      'PSD_ISO_13320',
      'ISO-13320',
      'PSD_LASER_DIFFRACTION',
      'PSD_RAW',
      'ISO 13320 laser diffraction',
      'um',
      createdAt,
    ),
    method(
      'PSD_ASTM_B214',
      'ASTM-B214',
      'PSD_SIEVE',
      'PSD_RAW',
      'ASTM B214 sieve analysis',
      'um',
      createdAt,
    ),
    method(
      'CHEMISTRY_ICP',
      'ICP-OES',
      'CHEMISTRY_ICP',
      'CHEMISTRY',
      'ICP-OES qualification chemistry',
      'wt-percent',
      createdAt,
    ),
    method(
      'MORPHOLOGY_SEM',
      'SEM-MORPH',
      'MORPHOLOGY_SEM',
      'MORPHOLOGY',
      'SEM morphology',
      'none',
      createdAt,
    ),
    method(
      'DENSITY_FLOW_HALL',
      'HALL-FLOW',
      'DENSITY_FLOW_HALL',
      'DENSITY_FLOW',
      'Hall flow and apparent density',
      's/50g',
      createdAt,
    ),
    method(
      'INTERSTITIAL_LECO',
      'LECO-ONH',
      'INTERSTITIAL_LECO',
      'INTERSTITIAL_SURFACE_MOISTURE',
      'Interstitial / moisture',
      'ppm',
      createdAt,
    ),
    method(
      'PACKAGING_RECORD',
      'PKG-REC',
      'PACKAGING_RECORD',
      'PACKAGING',
      'Packaging record',
      'none',
      createdAt,
    ),
    method(
      'SAMPLING_RECORD',
      'SAMP-REC',
      'SAMPLING_RECORD',
      'SAMPLING',
      'Representative sampling record',
      'none',
      createdAt,
    ),
    method(
      'MANUFACTURING_ROUTE_RECORD',
      'ROUTE-REC',
      'MANUFACTURING_ROUTE_RECORD',
      'MANUFACTURING_ROUTE',
      'Manufacturing route record',
      'none',
      createdAt,
    ),
    method(
      'INTERNAL_STATE_XRD',
      'XRD-STATE',
      'INTERNAL_STATE_XRD',
      'INTERNAL_STATE',
      'Internal particle state',
      'none',
      createdAt,
    ),
    method(
      'PHASES_XRD',
      'XRD-PHASE',
      'PHASES_XRD',
      'PHASES',
      'Phase identification',
      'none',
      createdAt,
    ),
    method(
      'EXPOSURE_RECORD',
      'EXP-REC',
      'PACKAGING_RECORD',
      'EXPOSURE_CUSTODY',
      'Container exposure record',
      'none',
      createdAt,
    ),
  ];
}

function method(
  key: keyof typeof SYNTHETIC_CHARACTERIZATION_METHOD_IDS,
  methodKey: string,
  family: CharacterizationMethod['family'],
  domain: EvidenceDomain,
  displayName: string,
  defaultUnits: string,
  createdAt: string,
): CharacterizationMethod {
  return {
    id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS[key],
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    methodKey,
    family,
    domain,
    displayName,
    defaultUnits,
    createdAt,
  };
}

export async function seedCs2Feedstock(store: ProcessAssuranceStore): Promise<void> {
  const actor = {
    actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    actorSessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
  };
  await store.seedCharacterizationMethods(SYNTHETIC_ORGANIZATION_ID, characterizationMethods());

  const existing = await store.findProduct(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
  );
  if (existing) {
    return;
  }

  await seedProduct(store, actor, {
    id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4340,
    identityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
    identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    designation: '4340',
    displayKey: 'SYN-PROD-4340',
    isCandidate: false,
    isNewProduct: false,
  });
  await seedProduct(store, actor, {
    id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
    identityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    designation: '4330',
    displayKey: 'SYN-PROD-4330',
    isCandidate: true,
    isNewProduct: true,
  });
  await seedProduct(store, actor, {
    id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330M,
    identityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330M,
    identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
    designation: '4330M',
    displayKey: 'SYN-PROD-4330M',
    isCandidate: true,
    isNewProduct: false,
  });
  await seedProduct(store, actor, {
    id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330V,
    identityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330V,
    identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
    designation: '4330V',
    displayKey: 'SYN-PROD-4330V',
    isCandidate: true,
    isNewProduct: false,
  });

  await seedLotPath(store, actor, {
    productId: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4340,
    lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
    containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
    sampleId: SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4340,
    displayKey: 'SYN-LOT-4340',
    complete: true,
    candidate: false,
    newProduct: false,
  });
  await seedLotPath(store, actor, {
    productId: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
    lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
    containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    sampleId: SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4330_COMPLETE,
    displayKey: 'SYN-LOT-4330-COMPLETE',
    complete: true,
    candidate: true,
    newProduct: true,
  });
  await seedLotPath(store, actor, {
    productId: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
    lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_INCOMPLETE,
    containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
    sampleId: SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4330_INCOMPLETE,
    displayKey: 'SYN-LOT-4330-INCOMPLETE',
    complete: false,
    candidate: true,
    newProduct: true,
  });
}

async function seedProduct(
  store: ProcessAssuranceStore,
  actor: { actorPersonId: string; actorSessionId: string },
  input: {
    id: string;
    identityId: string;
    identityKey: string;
    designation: string;
    displayKey: string;
    isCandidate: boolean;
    isNewProduct: boolean;
  },
): Promise<void> {
  await store.createProduct({
    id: input.id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    materialIdentityId: input.identityId,
    materialIdentityKey: input.identityKey,
    designation: input.designation,
    displayKey: input.displayKey,
    supplierName: 'SYN-POWDER-SUPPLIER',
    supplierSite: 'SYN-SITE-NORTH',
    packaging: 'sealed synthetic drum',
    dataRights: 'synthetic-fixture-only',
    isCandidate: input.isCandidate,
    isNewProduct: input.isNewProduct,
    supplierChanged: false,
    manufacturingRouteChanged: false,
    fieldClassifications: {
      productForm: 'FIXTURE_ASSUMPTION',
      supplierName: 'SYNTHETIC_IDENTITY',
    },
    ...actor,
    idempotencyKey: `seed-product-${input.id}`,
    requestFingerprint: sha(`seed-product-${input.id}`),
  });
}

async function seedLotPath(
  store: ProcessAssuranceStore,
  actor: { actorPersonId: string; actorSessionId: string },
  input: {
    productId: string;
    lotId: string;
    containerId: string;
    sampleId: string;
    displayKey: string;
    complete: boolean;
    candidate: boolean;
    newProduct: boolean;
  },
): Promise<void> {
  await store.receiveLot({
    id: input.lotId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    productId: input.productId,
    displayKey: input.displayKey,
    supplierLotCode: `${input.displayKey}-SUP`,
    receivedAt: new Date('2026-08-01T00:00:00.000Z'),
    ...actor,
    idempotencyKey: `seed-lot-${input.lotId}`,
    requestFingerprint: sha(`seed-lot-${input.lotId}`),
  });
  await store.createContainer({
    id: input.containerId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    lotId: input.lotId,
    displayKey: `${input.displayKey}-C1`,
    status: 'SEALED',
    ...actor,
    idempotencyKey: `seed-container-${input.containerId}`,
    requestFingerprint: sha(`seed-container-${input.containerId}`),
  });

  if (!input.complete) {
    await store.createSample({
      id: input.sampleId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      containerId: input.containerId,
      displayKey: `${input.displayKey}-S1`,
      representative: false,
      samplingEventAt: new Date('2026-08-02T00:00:00.000Z'),
      methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
      ...actor,
      idempotencyKey: `seed-sample-${input.sampleId}`,
      requestFingerprint: sha(`seed-sample-${input.sampleId}`),
    });
    await store.createCharacterizationResult({
      id: createId('d5', input.sampleId),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
      sampleId: input.sampleId,
      domain: 'PSD_RAW',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'INVALID',
      sourcePath: 'MANUAL',
      rawAssetSha256: sha('d50-only'),
      instrumentId: 'SYN-INST-PSD-01',
      laboratoryId: 'SYN-LAB-01',
      payload: d50OnlyPayload(),
      basis: null,
      units: 'um',
      confidence: 0.99,
      reviewerPersonId: actor.actorPersonId,
      ...actor,
      idempotencyKey: `seed-d50-${input.sampleId}`,
      requestFingerprint: sha(`seed-d50-${input.sampleId}`),
    });
    await store.createCharacterizationResult({
      id: createId('ch', input.sampleId),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.CHEMISTRY_ICP,
      sampleId: input.sampleId,
      domain: 'CHEMISTRY',
      evidenceType: 'SUPPLIER_DECLARED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      sourcePath: 'MANUAL',
      rawAssetSha256: sha('supplier-coa'),
      instrumentId: 'SYN-INST-CHEM-01',
      laboratoryId: 'SYN-LAB-01',
      payload: completeChemistry(),
      basis: null,
      units: 'wt-percent',
      confidence: 0.4,
      reviewerPersonId: actor.actorPersonId,
      ...actor,
      idempotencyKey: `seed-coa-${input.sampleId}`,
      requestFingerprint: sha(`seed-coa-${input.sampleId}`),
    });
    return;
  }

  await store.recordCustody({
    eventId: createId('cu', input.containerId),
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    containerId: input.containerId,
    expectedRevision: 1,
    custodyHolderPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    custodyLocation: 'SYN-LOCKER-01',
    ...actor,
    idempotencyKey: `seed-custody-${input.containerId}`,
    requestFingerprint: sha(`seed-custody-${input.containerId}`),
  });
  await store.recordExposure({
    id: createId('ex', input.containerId),
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    containerId: input.containerId,
    kind: 'OPENED',
    occurredAt: new Date('2026-08-02T00:00:00.000Z'),
    details: 'Synthetic incoming inspection opening.',
    ...actor,
    idempotencyKey: `seed-exposure-${input.containerId}`,
    requestFingerprint: sha(`seed-exposure-${input.containerId}`),
  });
  await store.createSample({
    id: input.sampleId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    containerId: input.containerId,
    displayKey: `${input.displayKey}-S1`,
    representative: true,
    samplingEventAt: new Date('2026-08-02T01:00:00.000Z'),
    methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
    ...actor,
    idempotencyKey: `seed-sample-${input.sampleId}`,
    requestFingerprint: sha(`seed-sample-${input.sampleId}`),
  });

  const domains: EvidenceDomain[] = input.newProduct
    ? [
        'SAMPLING',
        'CHEMISTRY',
        'PSD_RAW',
        'EXPOSURE_CUSTODY',
        'MORPHOLOGY',
        'DENSITY_FLOW',
        'INTERSTITIAL_SURFACE_MOISTURE',
        'PACKAGING',
        'MANUFACTURING_ROUTE',
        'INTERNAL_STATE',
        'PHASES',
      ]
    : input.candidate
      ? [
          'SAMPLING',
          'CHEMISTRY',
          'PSD_RAW',
          'EXPOSURE_CUSTODY',
          'MORPHOLOGY',
          'DENSITY_FLOW',
          'INTERSTITIAL_SURFACE_MOISTURE',
          'PACKAGING',
        ]
      : ['SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY'];

  const methodByDomain: Record<string, string> = {
    SAMPLING: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
    CHEMISTRY: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.CHEMISTRY_ICP,
    PSD_RAW: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
    EXPOSURE_CUSTODY: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.EXPOSURE_RECORD,
    MORPHOLOGY: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.MORPHOLOGY_SEM,
    DENSITY_FLOW: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.DENSITY_FLOW_HALL,
    INTERSTITIAL_SURFACE_MOISTURE: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.INTERSTITIAL_LECO,
    PACKAGING: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PACKAGING_RECORD,
    MANUFACTURING_ROUTE: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.MANUFACTURING_ROUTE_RECORD,
    INTERNAL_STATE: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.INTERNAL_STATE_XRD,
    PHASES: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PHASES_XRD,
  };

  for (const domain of domains) {
    const payload =
      domain === 'PSD_RAW'
        ? completePsd()
        : domain === 'CHEMISTRY'
          ? completeChemistry()
          : {
              methodKey:
                characterizationMethods().find((method) => method.id === methodByDomain[domain])
                  ?.methodKey ?? 'TBD',
              facts: [
                {
                  factKey: `${domain.toLowerCase()}-recorded`,
                  value: true,
                  unit: 'none',
                  qualifier: 'synthetic measured fixture',
                },
              ],
            };
    await store.createCharacterizationResult({
      id: createId(domain.slice(0, 2).toLowerCase(), `${input.sampleId}${domain}`),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      methodId: methodByDomain[domain] ?? SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
      sampleId: input.sampleId,
      domain,
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      sourcePath: 'MANUAL',
      rawAssetSha256: sha(`${input.sampleId}:${domain}`),
      instrumentId: `SYN-INST-${domain}`,
      laboratoryId: 'SYN-LAB-01',
      payload,
      basis: domain === 'PSD_RAW' ? 'VOLUME' : null,
      units: domain === 'PSD_RAW' ? 'um' : domain === 'CHEMISTRY' ? 'wt-percent' : 'none',
      confidence: 0.5,
      reviewerPersonId: actor.actorPersonId,
      ...actor,
      idempotencyKey: `seed-result-${input.sampleId}-${domain}`,
      requestFingerprint: sha(`seed-result-${input.sampleId}-${domain}`),
    });
  }
}

function sha(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function createId(prefix: string, seed: string): string {
  const hex = createHash('sha256').update(`${prefix}:${seed}`).digest('hex').slice(0, 12);
  return `0190f000-0000-7000-8000-000000${hex.slice(0, 6)}`;
}
