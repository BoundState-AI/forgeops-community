// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  FakeErpWorkOrderAdapter,
  MES3_SYNTHETIC_VISIBILITY,
  type AuthenticatedPrincipal,
  type Mes3TravelerDefinition,
  type Mes3TravelerRevision,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { MesTravelerService } from './mes-traveler.service';
import type { MesTravelerStore } from './mes-traveler.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000002';
const sessionId = '0190f000-0000-7000-8000-000000000003';
const projectId = '0190f000-0000-7000-8000-000000000004';
const definitionId = '0190f000-0000-7000-8000-000000000005';
const revisionId = '0190f000-0000-7000-8000-000000000006';
const successorRevisionId = '0190f000-0000-7000-8000-000000000007';
const instanceId = '0190f000-0000-7000-8000-000000000008';
const processBaselineId = '0190f000-0000-7000-8000-000000000009';
const instructionDocumentId = '0190f000-0000-7000-8000-00000000000a';
const instructionRevisionId = '0190f000-0000-7000-8000-00000000000b';
const digest = 'a'.repeat(64);

const definition: Mes3TravelerDefinition = {
  id: definitionId,
  organizationId,
  projectId,
  displayId: 'TRV-SYN-HN-PUMP-COVER',
  processFamily: 'synthetic industrial pump-cover',
  currentReleasedRevisionId: null,
  visibility: MES3_SYNTHETIC_VISIBILITY,
  createdAt: '2026-08-27T12:00:00.000Z',
  updatedAt: '2026-08-27T12:00:00.000Z',
};

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic Manufacturing Engineer',
  email: 'mfg@synthetic.invalid',
  roleKeys: ['MANUFACTURING_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function revision(overrides: Partial<Mes3TravelerRevision> = {}): Mes3TravelerRevision {
  return {
    id: revisionId,
    organizationId,
    projectId,
    definitionId,
    revisionNumber: 1,
    state: 'DRAFT',
    processFamily: 'synthetic industrial pump-cover',
    processBaselineId,
    derivationRelationshipId: null,
    contentDigestSha256: digest,
    operations: [
      {
        id: '0190f000-0000-7000-8000-0000000000c1',
        organizationId,
        revisionId,
        sequence: 1,
        operationKind: 'KITTING',
        displayId: 'OP-SYN-HN-001',
        instructionDocumentId,
        instructionRevisionId,
        mandatory: true,
        predecessorSequences: [],
        processBaseline: null,
      },
    ],
    releasedAt: null,
    releasedByPersonId: null,
    releasedBySessionId: null,
    supersededAt: null,
    supersededByRevisionId: null,
    supersededByPersonId: null,
    supersededBySessionId: null,
    visibility: MES3_SYNTHETIC_VISIBILITY,
    createdAt: '2026-08-27T12:00:00.000Z',
    updatedAt: '2026-08-27T12:00:00.000Z',
    ...overrides,
  };
}

function createService(store: Partial<MesTravelerStore>, effect: 'ALLOW' | 'DENY' = 'ALLOW') {
  const policy = {
    decide: vi.fn().mockReturnValue({ effect, reason: effect === 'DENY' ? 'denied' : undefined }),
  } as unknown as PolicyService;
  const programs = {
    assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProgramsService;
  return new MesTravelerService(store as MesTravelerStore, policy, programs, {
    sourceSystem: 'UNBOUND_ERP_ADAPTER',
    adapter: new FakeErpWorkOrderAdapter({}),
  });
}

describe('MES3 traveler service', () => {
  it('lists only the authenticated organization and validates an optional project scope', async () => {
    const instances = [{ id: '0190f000-0000-7000-8000-0000000000aa' }];
    const listInstances = vi.fn().mockResolvedValue(instances);
    const service = createService({ listInstances });

    await expect(service.listInstances(principal, projectId)).resolves.toEqual(instances);
    expect(listInstances).toHaveBeenCalledWith(organizationId, projectId);

    await expect(service.listInstances(principal)).resolves.toEqual(instances);
    expect(listInstances).toHaveBeenCalledWith(organizationId, undefined);
  });

  it('authorizes before existence disclosure', async () => {
    const store: Partial<MesTravelerStore> = { loadRevision: vi.fn().mockResolvedValue(null) };
    await expect(
      createService(store, 'DENY').getRevision(principal, revisionId),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(store.loadRevision).not.toHaveBeenCalled();
  });

  it('scopes reads to the authenticated organization and does not disclose a foreign revision', async () => {
    const foreignOrganizationId = '0190f000-0000-7000-8000-0000000000f0';
    const loadRevision = vi.fn(async (requestedOrganizationId: string) =>
      requestedOrganizationId === organizationId ? revision() : null,
    );
    const foreignPrincipal = { ...principal, organizationId: foreignOrganizationId };

    await expect(
      createService({ loadRevision }).getRevision(foreignPrincipal, revisionId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(loadRevision).toHaveBeenCalledWith(foreignOrganizationId, revisionId);
  });

  it('delegates release gates to one atomic store command', async () => {
    const released = revision({
      state: 'RELEASED',
      releasedAt: '2026-08-27T13:00:00.000Z',
      releasedByPersonId: personId,
      releasedBySessionId: sessionId,
    });
    const store: Partial<MesTravelerStore> = {
      loadRevision: vi.fn().mockResolvedValue(revision()),
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      releaseRevision: vi.fn().mockResolvedValue(released),
    };
    await expect(
      createService(store).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'idem-mes3-release-atomic',
      ),
    ).resolves.toEqual(released);
    expect(store.releaseRevision).toHaveBeenCalledTimes(1);
  });

  it('creates a sequenced synthetic draft through one atomic store command', async () => {
    const drafted = revision();
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      createDraft: vi.fn().mockResolvedValue({ definition, revision: drafted }),
    };
    await expect(
      createService(store).createDraft(
        principal,
        {
          projectId,
          displayId: definition.displayId,
          processFamily: definition.processFamily,
          processBaselineId,
          operations: drafted.operations.map((operation) => ({
            sequence: operation.sequence,
            operationKind: operation.operationKind,
            displayId: operation.displayId,
            instructionDocumentId: operation.instructionDocumentId,
            instructionRevisionId: operation.instructionRevisionId,
            mandatory: operation.mandatory,
            predecessorSequences: operation.predecessorSequences,
            processBaseline: operation.processBaseline,
          })),
        },
        'idem-mes3-create-draft',
      ),
    ).resolves.toEqual({ definition, revision: drafted });
    expect(store.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        projectId,
        displayId: definition.displayId,
        actorPersonId: personId,
        actorSessionId: sessionId,
      }),
    );
  });

  it('creates and safely replays a successor draft from a released predecessor', async () => {
    const predecessor = revision({
      state: 'RELEASED',
      releasedAt: '2026-08-27T13:00:00.000Z',
      releasedByPersonId: personId,
      releasedBySessionId: sessionId,
    });
    const successor = revision({
      id: '0190f000-0000-7000-8000-0000000000f1',
      revisionNumber: 2,
    });
    const createSuccessorDraft = vi.fn().mockResolvedValue({
      predecessor,
      draft: successor,
    });
    const store: Partial<MesTravelerStore> = {
      loadRevision: vi
        .fn()
        .mockImplementation(async (_organizationId: string, requestedRevisionId: string) =>
          requestedRevisionId === successor.id ? successor : predecessor,
        ),
      findIdempotentResult: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ resultRef: successor.id }),
      createSuccessorDraft,
    };
    const service = createService(store);
    const request = { rationale: 'Synthetic successor draft for coverage.' };

    await expect(
      service.supersedeRevision(principal, predecessor.id, request, 'idem-mes3-successor-new'),
    ).resolves.toEqual({ predecessor, draft: successor });
    await expect(
      service.supersedeRevision(principal, predecessor.id, request, 'idem-mes3-successor-replay'),
    ).resolves.toEqual({ predecessor, draft: successor });
    expect(createSuccessorDraft).toHaveBeenCalledTimes(1);
  });

  it('fails release on state, digest, missing result, invalid idempotency key, or absent session', async () => {
    const released = revision({ state: 'RELEASED' });
    const baseStore: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadRevision: vi.fn().mockResolvedValue(revision()),
      releaseRevision: vi.fn().mockResolvedValue(null),
    };
    await expect(
      createService(baseStore).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'short',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
    await expect(
      createService(baseStore).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'x'.repeat(201),
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });

    const releasedStore = {
      ...baseStore,
      loadRevision: vi.fn().mockResolvedValue(released),
    };
    await expect(
      createService(releasedStore).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'idem-mes3-release-state',
      ),
    ).rejects.toMatchObject({ details: { code: 'REVISION_NOT_DRAFT' } });
    await expect(
      createService(baseStore).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: 'b'.repeat(64) },
        'idem-mes3-release-digest',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      createService(baseStore).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'idem-mes3-release-missing',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      createService(baseStore).releaseRevision(
        { ...principal, sessionId: '' },
        revisionId,
        { expectedContentDigestSha256: digest },
        'idem-mes3-release-no-session',
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('refuses updates to released revisions before store mutation', async () => {
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadDraftSeed: vi.fn().mockResolvedValue({
        id: revisionId,
        originType: 'MES3',
        state: 'RELEASED',
        processFamily: definition.processFamily,
        processBaselineId,
        contentDigestSha256: digest,
        operations: revision().operations,
      }),
      updateDraftRevision: vi.fn(),
    };
    await expect(
      createService(store).updateDraftRevision(
        principal,
        revisionId,
        { processBaselineId },
        'idem-mes3-update-released',
      ),
    ).rejects.toMatchObject({ details: { code: 'REVISION_IMMUTABLE' } });
    expect(store.updateDraftRevision).not.toHaveBeenCalled();
  });

  it('rejects an incomplete BUILD_INITIATION intake update before store mutation', async () => {
    const updateDraftRevision = vi.fn();
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadDraftSeed: vi.fn().mockResolvedValue({
        id: revisionId,
        originType: 'BUILD_INITIATION',
        state: 'DRAFT',
        processFamily: null,
        processBaselineId: null,
        contentDigestSha256: digest,
        operations: [],
      }),
      updateDraftRevision,
    };

    await expect(
      createService(store).updateDraftRevision(
        principal,
        revisionId,
        {
          processBaselineId,
          operations: [
            {
              sequence: 1,
              operationKind: 'KITTING',
              displayId: 'OP-SYN-HN-001',
              instructionDocumentId,
              instructionRevisionId,
              mandatory: true,
              predecessorSequences: [],
              processBaseline: null,
            },
          ],
        },
        'idem-mes3-update-incomplete-build-intake',
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      details: { code: 'BUILD_TRAVELER_INTAKE_INCOMPLETE' },
    });
    expect(updateDraftRevision).not.toHaveBeenCalled();
  });

  it('matures a complete BUILD_INITIATION intake with controlled visibility and fields', async () => {
    const matured = revision();
    const operation = {
      sequence: 1,
      operationKind: 'KITTING' as const,
      displayId: 'OP-SYN-HN-001',
      instructionDocumentId,
      instructionRevisionId,
      mandatory: true,
      predecessorSequences: [],
      processBaseline: null,
    };
    const updateDraftRevision = vi.fn().mockResolvedValue(matured);
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadDraftSeed: vi.fn().mockResolvedValue({
        id: revisionId,
        originType: 'BUILD_INITIATION',
        state: 'DRAFT',
        processFamily: null,
        processBaselineId: null,
        contentDigestSha256: digest,
        operations: [],
      }),
      updateDraftRevision,
    };

    await expect(
      createService(store).updateDraftRevision(
        principal,
        revisionId,
        {
          processFamily: definition.processFamily,
          processBaselineId,
          operations: [operation],
        },
        'idem-mes3-update-complete-build-intake',
      ),
    ).resolves.toEqual(matured);
    expect(updateDraftRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        revisionId,
        processFamily: definition.processFamily,
        processBaselineId,
        visibility: MES3_SYNTHETIC_VISIBILITY,
        operations: [expect.objectContaining({ ...operation, id: expect.any(String) })],
        contentDigestSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'idem-mes3-update-complete-build-intake',
        requestFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/u),
      }),
    );
  });

  it('treats a repeated established process family as a no-op', async () => {
    const matured = revision();
    const updateDraftRevision = vi.fn().mockResolvedValue(matured);
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadDraftSeed: vi.fn().mockResolvedValue({
        id: revisionId,
        originType: 'BUILD_INITIATION',
        state: 'DRAFT',
        processFamily: definition.processFamily,
        processBaselineId,
        contentDigestSha256: digest,
        operations: revision().operations,
      }),
      updateDraftRevision,
    };

    await expect(
      createService(store).updateDraftRevision(
        principal,
        revisionId,
        { processFamily: definition.processFamily },
        'idem-mes3-update-same-process-family',
      ),
    ).resolves.toEqual(matured);
    expect(updateDraftRevision).toHaveBeenCalledWith(
      expect.not.objectContaining({
        processFamily: expect.anything(),
        visibility: expect.anything(),
      }),
    );
  });

  it('rejects changing an established traveler process family before store mutation', async () => {
    const updateDraftRevision = vi.fn();
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadDraftSeed: vi.fn().mockResolvedValue({
        id: revisionId,
        originType: 'BUILD_INITIATION',
        state: 'DRAFT',
        processFamily: definition.processFamily,
        processBaselineId,
        contentDigestSha256: digest,
        operations: revision().operations,
      }),
      updateDraftRevision,
    };

    await expect(
      createService(store).updateDraftRevision(
        principal,
        revisionId,
        { processFamily: 'different synthetic process family' },
        'idem-mes3-update-change-process-family',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'PROCESS_FAMILY_IMMUTABLE' },
    });
    expect(updateDraftRevision).not.toHaveBeenCalled();
  });

  it('refuses idempotency-key reuse with another request fingerprint', async () => {
    const store: Partial<MesTravelerStore> = {
      loadRevision: vi.fn().mockResolvedValue(revision()),
      findIdempotentResult: vi.fn().mockResolvedValue('mismatch'),
      releaseRevision: vi.fn(),
    };
    await expect(
      createService(store).releaseRevision(
        principal,
        revisionId,
        { expectedContentDigestSha256: digest },
        'idem-mes3-release-reused',
      ),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(store.releaseRevision).not.toHaveBeenCalled();
  });

  it('reports a stale disposition source as a conflict before store mutation', async () => {
    const loadRevision = vi.fn().mockResolvedValue(revision({ state: 'SUPERSEDED' }));
    const recordDisposition = vi.fn();
    const store: Partial<MesTravelerStore> = {
      findIdempotentResult: vi.fn().mockResolvedValue(null),
      loadInstance: vi.fn().mockResolvedValue({
        currentBinding: { travelerRevisionId: successorRevisionId },
      }),
      loadRevision,
      recordDisposition,
    };

    await expect(
      createService(store).recordDisposition(
        principal,
        instanceId,
        {
          disposition: 'MIGRATE_TO_NEW_REVISION',
          fromRevisionId: revisionId,
          targetRevisionId: successorRevisionId,
          rationale: 'Synthetic stale migration request after a concurrent winner committed.',
          inputDigestSha256: digest,
        },
        'idem-mes3-disposition-stale-source',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'DISPOSITION_INVALID' },
    });
    expect(loadRevision).toHaveBeenCalledTimes(1);
    expect(recordDisposition).not.toHaveBeenCalled();
  });

  it('rejects lot cardinality before loading or instantiating a revision', async () => {
    const store: Partial<MesTravelerStore> = {
      loadRevision: vi.fn(),
      instantiate: vi.fn(),
    };
    await expect(
      createService(store).instantiate(
        principal,
        revisionId,
        {
          displayId: 'TRV-SYN-HN-PUMP-COVER-INST-0001',
          serializedUnitIdentityId: '0190f000-0000-7000-8000-0000000000d1',
          serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
          cardinality: 'LOT_CONTROLLED',
        },
        'idem-mes3-instantiate-lot',
      ),
    ).rejects.toThrow();
    expect(store.loadRevision).not.toHaveBeenCalled();
    expect(store.instantiate).not.toHaveBeenCalled();
  });

  it('rejects client-supplied actor and session identity as a bad request before mutation', async () => {
    const store: Partial<MesTravelerStore> = {
      loadRevision: vi.fn(),
      instantiate: vi.fn(),
    };
    await expect(
      createService(store).instantiate(
        principal,
        revisionId,
        {
          displayId: 'TRV-SYN-HN-PUMP-COVER-INST-FORGED',
          serializedUnitIdentityId: '0190f000-0000-7000-8000-0000000000e1',
          serializedUnitDisplayId: 'UNIT-SYN-HN-FORGED',
          actorPersonId: '0190f000-0000-7000-8000-0000000000e2',
          actorSessionId: '0190f000-0000-7000-8000-0000000000e3',
        },
        'idem-mes3-instantiate-forged-actor',
      ),
    ).rejects.toBeInstanceOf(ForgeOpsError);
    expect(store.loadRevision).not.toHaveBeenCalled();
    expect(store.instantiate).not.toHaveBeenCalled();
  });
});
