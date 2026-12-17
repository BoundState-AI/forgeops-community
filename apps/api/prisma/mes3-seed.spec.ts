// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES0_DISPLAY,
  MES0_PUMP_COVER_IDS,
  MES3_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  type Mes3TravelerDefinition,
  type Mes3TravelerRevision,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type {
  MesTravelerDefinitionDetail,
  MesTravelerStore,
} from '../src/mes-traveler/mes-traveler.store';
import {
  MES3_SEED_ACTOR,
  buildPumpCoverMes3Operations,
  createMes3SeedErpAdapter,
  observeMes3SeedWorkOrder,
  seedMes3PumpCoverTravelerDraft,
} from './mes3-seed';

const processBaselineId = '0190f0e5-0000-7000-a000-00000000f001';
const instructionDocumentId = '0190f0e5-0000-7000-a000-00000000f002';
const instructionRevisionId = '0190f0e5-0000-7000-a000-00000000f003';
const fixedTime = '2026-08-27T12:00:00.000Z';
const seedRevisionId = '0190f0e5-0000-7000-a000-00000000f010';

function seededDetail(contentDigestSha256 = 'a'.repeat(64)): MesTravelerDefinitionDetail {
  const operations = buildPumpCoverMes3Operations(instructionDocumentId, instructionRevisionId).map(
    (operation, index) => ({
      ...operation,
      id: `0190f0e5-0000-7000-a000-00000000f1${String(index).padStart(2, '0')}`,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      revisionId: seedRevisionId,
    }),
  );
  const definition: Mes3TravelerDefinition = {
    id: MES0_PUMP_COVER_IDS.travelerDefinition,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.travelerDefinition,
    processFamily: 'synthetic industrial pump-cover',
    currentReleasedRevisionId: null,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    createdAt: fixedTime,
    updatedAt: fixedTime,
  };
  const revision: Mes3TravelerRevision = {
    id: seedRevisionId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    definitionId: definition.id,
    revisionNumber: 1,
    state: 'DRAFT',
    processFamily: definition.processFamily,
    processBaselineId,
    derivationRelationshipId: null,
    contentDigestSha256,
    operations,
    releasedAt: null,
    releasedByPersonId: null,
    releasedBySessionId: null,
    supersededAt: null,
    supersededByRevisionId: null,
    supersededByPersonId: null,
    supersededBySessionId: null,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    createdAt: fixedTime,
    updatedAt: fixedTime,
  };
  return { definition, revisions: [revision] };
}

describe('MES3 synthetic seed helpers', () => {
  it('builds all pump-cover operations with the exact instruction document revision pin', () => {
    const operations = buildPumpCoverMes3Operations(instructionDocumentId, instructionRevisionId);
    expect(operations).toHaveLength(5);
    expect(operations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sequence: 1,
          instructionDocumentId,
          instructionRevisionId,
        }),
      ]),
    );
    expect(
      operations.every((operation) => operation.instructionRevisionId === instructionRevisionId),
    ).toBe(true);
  });

  it('returns the existing immutable seed revision without creating a duplicate', async () => {
    const detail = seededDetail();
    const revision = detail.revisions[0];
    if (!revision) throw new Error('Synthetic MES3 seed test revision is missing.');
    const store = {
      loadDefinition: vi.fn().mockResolvedValue(detail),
      createDraft: vi.fn(),
    } as unknown as MesTravelerStore;

    await expect(
      seedMes3PumpCoverTravelerDraft({
        store,
        processBaselineId,
        instructionDocumentId,
        instructionRevisionId,
      }),
    ).resolves.toEqual({
      definitionId: detail.definition.id,
      revisionId: revision.id,
      contentDigestSha256: revision.contentDigestSha256,
    });
    expect(store.createDraft).not.toHaveBeenCalled();
  });

  it('fails closed if an existing seed definition has no revision history', async () => {
    const detail = seededDetail();
    const store = {
      loadDefinition: vi.fn().mockResolvedValue({ ...detail, revisions: [] }),
    } as unknown as MesTravelerStore;

    await expect(
      seedMes3PumpCoverTravelerDraft({
        store,
        processBaselineId,
        instructionDocumentId,
        instructionRevisionId,
      }),
    ).rejects.toThrow(/without revisions/i);
  });

  it('creates one deterministic synthetic draft with server-owned defaults or explicit seed actors', async () => {
    const detail = seededDetail();
    const revision = detail.revisions[0];
    if (!revision) throw new Error('Synthetic MES3 seed test revision is missing.');
    const createDraft = vi.fn(async () => ({
      definition: detail.definition,
      revision,
    }));
    const store = {
      loadDefinition: vi.fn().mockResolvedValue(null),
      createDraft,
    } as unknown as MesTravelerStore;

    await seedMes3PumpCoverTravelerDraft({
      store,
      processBaselineId,
      instructionDocumentId,
      instructionRevisionId,
    });
    expect(createDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        actorPersonId: MES3_SEED_ACTOR.personId,
        actorSessionId: MES3_SEED_ACTOR.sessionId,
        operations: expect.arrayContaining([
          expect.objectContaining({ instructionDocumentId, instructionRevisionId }),
        ]),
      }),
    );

    await seedMes3PumpCoverTravelerDraft({
      store,
      processBaselineId,
      instructionDocumentId,
      instructionRevisionId,
      actorPersonId: '0190f0e5-0000-7000-a000-00000000f004',
      actorSessionId: '0190f0e5-0000-7000-a000-00000000f005',
    });
    expect(createDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorPersonId: '0190f0e5-0000-7000-a000-00000000f004',
        actorSessionId: '0190f0e5-0000-7000-a000-00000000f005',
      }),
    );
  });

  it('uses only the read-only fake ERP adapter and returns a current synthetic observation', () => {
    expect(createMes3SeedErpAdapter().writeWorkOrder('updateWorkOrder')).toMatchObject({
      ok: false,
      code: 'ERP_WRITE_FORBIDDEN',
    });
    expect(observeMes3SeedWorkOrder('mes3-seed-observe-spec')).toMatchObject({
      status: 'OK',
      externalWorkOrderId: MES0_DISPLAY.workOrder,
      idempotencyKey: 'mes3-seed-observe-spec',
    });
  });
});
