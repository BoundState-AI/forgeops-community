// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

import {
  MES0_DISPLAY,
  type Mes3ErpWorkOrderObservation,
  type Mes3TravelerInstance,
} from '@forgeops/shared';

type FixtureRequest = (
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
  idempotencyKey?: string,
) => Promise<Response>;

export type IsolatedMesTravelerFixture = {
  instance: Mes3TravelerInstance;
  revisionId: string;
  serializedUnitIdentityId: string;
  serializedUnitDisplayId: string;
};

async function requireCreated<T>(response: Response, step: string): Promise<T> {
  if (response.status !== 201) {
    throw new Error(
      `Isolated MES traveler fixture ${step} returned ${response.status}: ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

export async function createIsolatedMesTravelerFixture(input: {
  request: FixtureRequest;
  revisionId: string;
  suite: 'MES1' | 'MES2' | 'MES4A' | 'MES4B' | 'MES5';
  marker: string;
}): Promise<IsolatedMesTravelerFixture> {
  const fixtureKey = `${input.suite.toLowerCase()}-traveler-${input.marker.toLowerCase()}`;
  const externalWorkOrderId = `${MES0_DISPLAY.workOrder}-${input.suite}-${input.marker}`;
  const serializedUnitIdentityId = randomUUID();
  const serializedUnitDisplayId = `UNIT-SYN-${input.suite}-${input.marker}`;

  const instance = await requireCreated<Mes3TravelerInstance>(
    await input.request(
      `/mes/travelers/revisions/${input.revisionId}/instances`,
      'POST',
      {
        displayId: `TRV-SYN-${input.suite}-${input.marker}`,
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId,
        serializedUnitDisplayId,
      },
      `${fixtureKey}-instance`,
    ),
    'instantiation',
  );

  const observation = await requireCreated<Mes3ErpWorkOrderObservation>(
    await input.request(
      `/mes/instances/${instance.id}/erp-observations`,
      'POST',
      {
        sourceShape: 'EPICOR_SHAPED',
        expectedExternalWorkOrderId: externalWorkOrderId,
        expectedObservedRevision: '1',
      },
      `${fixtureKey}-observation`,
    ),
    'ERP observation',
  );

  await requireCreated(
    await input.request(
      `/mes/instances/${instance.id}/erp-associations`,
      'POST',
      {
        observationId: observation.id,
        expectedExternalWorkOrderId: externalWorkOrderId,
        expectedObservedRevision: '1',
      },
      `${fixtureKey}-association`,
    ),
    'ERP association',
  );

  return {
    instance,
    revisionId: input.revisionId,
    serializedUnitIdentityId,
    serializedUnitDisplayId,
  };
}
