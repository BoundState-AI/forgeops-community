// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import {
  type AuthenticatedPrincipal,
  type CharacterizationSourcePath,
  type EvidenceDomain,
  type EvidenceType,
  type EvidenceValidity,
  type PinKind,
  type PsdBasis,
  SYNTHETIC_ORGANIZATION_ID,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { ProcessEvidenceService } from '../../src/process-assurance/process-evidence.service';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export async function createIsolatedCompleteFeedstockContainer(input: {
  prisma: PrismaService;
  store: PrismaProcessAssuranceStore;
  actor: AuthenticatedPrincipal;
  sourceContainerId: string;
  displayPrefix: string;
}) {
  const actorSessionId = input.actor.sessionId;
  if (!actorSessionId) {
    throw new Error('The isolated feedstock fixture requires an authenticated session.');
  }
  const source = await input.prisma.feedstockContainer.findFirst({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      id: input.sourceContainerId,
    },
    include: {
      samples: {
        include: { results: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  const sourceSample = source?.samples[0];
  if (!source || !sourceSample || sourceSample.results.length === 0) {
    throw new Error('The complete synthetic feedstock source fixture is unavailable.');
  }

  const containerId = uuidv7();
  const container = await input.store.createContainer({
    id: containerId,
    organizationId: source.organizationId,
    projectId: source.projectId,
    pilotId: source.pilotId,
    lotId: source.lotId,
    displayKey: `${input.displayPrefix}-${containerId}`,
    status: 'SEALED',
    actorPersonId: input.actor.personId,
    actorSessionId,
    idempotencyKey: `${input.displayPrefix}-container-${containerId}`,
    requestFingerprint: sha256(`${input.displayPrefix}:container:${containerId}`),
  });
  await input.store.recordCustody({
    eventId: uuidv7(),
    organizationId: source.organizationId,
    containerId,
    expectedRevision: container.version,
    custodyHolderPersonId: input.actor.personId,
    custodyLocation: `${input.displayPrefix}-LOCKER`,
    actorPersonId: input.actor.personId,
    actorSessionId,
    idempotencyKey: `${input.displayPrefix}-custody-${containerId}`,
    requestFingerprint: sha256(`${input.displayPrefix}:custody:${containerId}`),
  });
  await input.store.recordExposure({
    id: uuidv7(),
    organizationId: source.organizationId,
    projectId: source.projectId,
    pilotId: source.pilotId,
    containerId,
    kind: 'OPENED',
    occurredAt: new Date('2026-08-02T00:00:00.000Z'),
    details: 'Isolated synthetic integration-test incoming inspection.',
    actorPersonId: input.actor.personId,
    actorSessionId,
    idempotencyKey: `${input.displayPrefix}-exposure-${containerId}`,
    requestFingerprint: sha256(`${input.displayPrefix}:exposure:${containerId}`),
  });

  const sampleId = uuidv7();
  await input.store.createSample({
    id: sampleId,
    organizationId: source.organizationId,
    projectId: source.projectId,
    pilotId: source.pilotId,
    containerId,
    displayKey: `${input.displayPrefix}-SAMPLE-${sampleId}`,
    representative: true,
    samplingEventAt: new Date('2026-08-02T01:00:00.000Z'),
    methodId: sourceSample.methodId,
    actorPersonId: input.actor.personId,
    actorSessionId,
    idempotencyKey: `${input.displayPrefix}-sample-${sampleId}`,
    requestFingerprint: sha256(`${input.displayPrefix}:sample:${sampleId}`),
  });

  for (const sourceResult of sourceSample.results) {
    const resultId = uuidv7();
    await input.store.createCharacterizationResult({
      id: resultId,
      organizationId: source.organizationId,
      projectId: source.projectId,
      pilotId: source.pilotId,
      methodId: sourceResult.methodId,
      sampleId,
      domain: sourceResult.domain as EvidenceDomain,
      evidenceType: sourceResult.evidenceType as EvidenceType,
      pinKind: sourceResult.pinKind as PinKind,
      validity: sourceResult.validity as EvidenceValidity,
      sourcePath: sourceResult.sourcePath as CharacterizationSourcePath,
      rawAssetSha256: sha256(`${input.displayPrefix}:${sourceResult.rawAssetSha256}`),
      instrumentId: sourceResult.instrumentId,
      laboratoryId: sourceResult.laboratoryId,
      payload: JSON.parse(JSON.stringify(sourceResult.payload)) as Record<string, unknown>,
      basis: sourceResult.basis as PsdBasis | null,
      units: sourceResult.units,
      confidence: sourceResult.confidence === null ? null : Number(sourceResult.confidence),
      reviewerPersonId: input.actor.personId,
      actorPersonId: input.actor.personId,
      actorSessionId,
      idempotencyKey: `${input.displayPrefix}-result-${resultId}`,
      requestFingerprint: sha256(`${input.displayPrefix}:result:${resultId}`),
    });
  }

  return input.store.findContainer(source.organizationId, containerId);
}

export async function createIsolatedCompleteProcessFixture(input: {
  prisma: PrismaService;
  store: PrismaProcessAssuranceStore;
  processEvidence: ProcessEvidenceService;
  feedstockActor: AuthenticatedPrincipal;
  testResultReviewer: AuthenticatedPrincipal;
  sourceContainerId: string;
  displayPrefix: string;
  projectId: string;
  pilotId: string;
  equipmentConfigurationId: string;
  processConfigurationId: string;
  materialIdentityId: string;
}) {
  const container = await createIsolatedCompleteFeedstockContainer({
    prisma: input.prisma,
    store: input.store,
    actor: input.feedstockActor,
    sourceContainerId: input.sourceContainerId,
    displayPrefix: input.displayPrefix,
  });
  if (!container) {
    throw new Error('The isolated feedstock container was not persisted.');
  }

  const fixtureId = uuidv7();
  const run = await input.processEvidence.createRun(
    input.feedstockActor,
    {
      projectId: input.projectId,
      pilotId: input.pilotId,
      equipmentConfigurationId: input.equipmentConfigurationId,
      processConfigurationId: input.processConfigurationId,
      materialIdentityId: input.materialIdentityId,
      containerId: container.id,
      displayKey: `${input.displayPrefix}-RUN-${fixtureId}`,
      startedAt: '2026-08-18T18:00:00.000Z',
      notes: 'Isolated synthetic integration run; numeric settings are not inferred.',
    },
    `${input.displayPrefix}-run-${fixtureId}`,
  );

  const couponIds: string[] = [];
  const testResultIds: string[] = [];
  for (const label of ['A', 'B']) {
    const coupon = await input.processEvidence.createCoupon(
      input.feedstockActor,
      {
        runId: run.id,
        displayKey: `${input.displayPrefix}-COUPON-${label}-${fixtureId}`,
        substrateNote: 'Isolated synthetic integration coupon.',
      },
      `${input.displayPrefix}-coupon-${label}-${fixtureId}`,
    );
    const result = await input.processEvidence.createTestResult(
      input.feedstockActor,
      {
        couponId: coupon.id,
        displayKey: `${input.displayPrefix}-TEST-${label}-${fixtureId}`,
        methodKey: 'SYN-ISOLATED-METHOD',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: 'Synthetic coupon response; numeric values remain TBD.',
        measuredValue: null,
        unit: null,
        source: 'Synthetic integration fixture',
      },
      `${input.displayPrefix}-test-${label}-${fixtureId}`,
    );
    const reviewed = await input.processEvidence.reviewTestResult(
      input.testResultReviewer,
      result.id,
      { decision: 'APPROVE' },
      `${input.displayPrefix}-test-review-${label}-${fixtureId}`,
    );
    couponIds.push(coupon.id);
    testResultIds.push(reviewed.id);
  }

  return { container, runId: run.id, couponIds, testResultIds };
}
