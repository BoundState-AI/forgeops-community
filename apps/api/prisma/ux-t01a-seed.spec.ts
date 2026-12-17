// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps UX-T01A Synthetic Seed Spec
 * Purpose: Proves the pump-cover seed orchestration is deterministic and contract-bound.
 */

import {
  MES0_PUMP_COVER_IDS,
  MES4B_CONTRACT_VERSION,
  Mes4bNcrDetailSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  defaultMes4aOperationContract,
  type Mes3TravelerOperation,
  type Mes4bNcrDetail,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { MesExecutionStore } from '../src/mes-execution/mes-execution.store';
import type { MesCompetencyStore } from '../src/mes-competency/mes-competency.store';
import type { MesNcrStore } from '../src/mes-ncr/mes-ncr.store';
import type { Mes5Store } from '../src/mes5/mes5.store';
import { seedUxT01aPumpCoverGoldenThread } from './ux-t01a-seed';
import { UX_T01A_PUMP_COVER_IDS, UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS } from './ux-t01a-profile';

const REVISION_ID = '0190f0e5-0000-7000-a000-00000000001a';
const PROPOSAL_DIGEST = 'a'.repeat(64);

function operations(): Mes3TravelerOperation[] {
  const kinds = ['KITTING', 'WORKHOLDING', 'COLD_SPRAY', 'METROLOGY', 'INSPECTION'] as const;
  const ids = [
    MES0_PUMP_COVER_IDS.kittingOpDef,
    MES0_PUMP_COVER_IDS.workholdingOpDef,
    MES0_PUMP_COVER_IDS.sprayOpDef,
    MES0_PUMP_COVER_IDS.metrologyOpDef,
    MES0_PUMP_COVER_IDS.inspectionOpDef,
  ];
  return kinds.map((operationKind, index) => ({
    id: ids[index] ?? MES0_PUMP_COVER_IDS.kittingOpDef,
    revisionId: REVISION_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    sequence: index + 1,
    operationKind,
    displayId: `OP-SYN-HN-00${index + 1}`,
    instructionDocumentId: '0190f0e5-0000-7000-a000-000000000801',
    instructionRevisionId: '0190f0e5-0000-7000-a000-000000000802',
    mandatory: true,
    predecessorSequences: index === 0 ? [] : [index],
    processBaseline: null,
    executionContract: defaultMes4aOperationContract(operationKind),
  }));
}

function ncr(state: Mes4bNcrDetail['state']): Mes4bNcrDetail {
  return Mes4bNcrDetailSchema.parse({
    contractVersion: MES4B_CONTRACT_VERSION,
    id: UX_T01A_PUMP_COVER_IDS.ncr,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: 'NCR-SYN-HN-0001',
    state,
    version: 7,
    boardProposals: [],
    genealogyRevision: 1,
    boardType: 'MRB',
    sourceOperationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    sourceTravelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    sourceIdentityId: MES0_PUMP_COVER_IDS.unit,
    triggerKind: 'OUT_OF_WINDOW',
    exceptionCode: 'SYNTHETIC_SEED_UNIT_FIXTURE',
    snapshot: {
      unit: { id: MES0_PUMP_COVER_IDS.unit },
      operation: { id: MES0_PUMP_COVER_IDS.sprayOp },
      travelerRevision: { id: REVISION_ID },
      actuals: [],
      person: { id: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId },
      session: {},
      equipment: null,
      workholdingTooling: null,
      instrument: null,
      marking: {},
      sourceDigests: [],
      capturedAt: '2026-09-04T12:00:00.000Z',
    },
    snapshotSha256: 'b'.repeat(64),
    recordHoldState: 'OPEN',
    physicalQuarantineState: 'OPEN',
    disposition: ['DISPOSITIONED', 'VERIFIED', 'CLOSED'].includes(state) ? 'REWORK' : null,
    acceptanceBlocked: state !== 'CLOSED',
    acceptedAffectedItems: [],
    closureWorkItemId: null,
    packageId: null,
    escaped: false,
    transitions: [],
  });
}

function harness() {
  const competencyStore = {
    authorizeExecutionBoundary: vi.fn(async (params) => ({
      mode: 'MES2',
      decision: { id: params.decisionId },
    })),
  } as unknown as MesCompetencyStore;
  const executionStore = {
    startOperation: vi.fn(async (params) => ({ id: params.operationInstanceId })),
    transitionOperation: vi.fn(async (params) => ({ id: params.transitionId })),
    captureActual: vi.fn(async (params) => ({ ...params.value, id: params.valueId })),
    recordBuyoff: vi.fn(async (params) => ({ id: params.buyoffId })),
  } as unknown as MesExecutionStore;
  const ncrStore = {
    loadNcr: vi.fn(async () => null),
    raise: vi.fn(async () => ncr('OPEN')),
    recordScope: vi.fn(async () => ncr('OPEN')),
    recordContainment: vi
      .fn()
      .mockResolvedValueOnce(ncr('OPEN'))
      .mockResolvedValueOnce(ncr('CONTAINED'))
      .mockResolvedValueOnce(ncr('DISPOSITIONED'))
      .mockResolvedValueOnce(ncr('DISPOSITIONED')),
    transition: vi
      .fn()
      .mockResolvedValueOnce(ncr('INVESTIGATING'))
      .mockResolvedValueOnce(ncr('VERIFIED')),
    recordDecision: vi.fn<MesNcrStore['recordDecision']>(async (params) => ({
      ...ncr('INVESTIGATING'),
      boardProposals: [
        {
          id: params.decisionId,
          revision: 1,
          contentDigestSha256: PROPOSAL_DIGEST,
          request: params.request,
          boardMembers: params.request.boardMembers.map((member) => ({
            ...member,
            identityLabel: 'Synthetic independent board member',
            authority: member.role,
            independentIdentity: true,
          })),
          status: 'PENDING',
          votes: [],
        },
      ],
    })),
    recordVote: vi
      .fn<MesNcrStore['recordVote']>()
      .mockResolvedValueOnce(ncr('INVESTIGATING'))
      .mockResolvedValueOnce(ncr('DISPOSITIONED')),
    appendDispositionOperation: vi.fn(async () => UX_T01A_PUMP_COVER_IDS.ncrReworkOperation),
    close: vi.fn(async () => ncr('CLOSED')),
  } as unknown as MesNcrStore;
  const mes5Store = {
    loadArtifact: vi.fn(async () => null),
    registerIdentity: vi.fn(async (params) => ({ id: params.identityId })),
    appendGenealogy: vi.fn(async (params) => ({ operationId: params.operationId })),
    evaluateAcceptance: vi.fn(async () => ({ accepted: true, reasons: [] })),
    issueAsBuilt: vi.fn(async (params) => ({ id: params.artifactId })),
  } as unknown as Mes5Store;
  return { competencyStore, executionStore, ncrStore, mes5Store };
}

describe('UX-T01A synthetic pump-cover seed', () => {
  it('uses stable IDs and existing store contracts for the complete connected chain', async () => {
    const stores = harness();
    const result = await seedUxT01aPumpCoverGoldenThread({
      ...stores,
      travelerDefinitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
      travelerRevisionId: REVISION_ID,
      operations: operations(),
      evidenceRecordId: '0190f0e5-0000-7000-a000-000000000803',
    });

    expect(result).toEqual({
      ncrId: UX_T01A_PUMP_COVER_IDS.ncr,
      reworkOperationId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      artifactId: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
    });
    expect(stores.executionStore.startOperation).toHaveBeenCalledTimes(5);
    expect(stores.competencyStore.authorizeExecutionBoundary).toHaveBeenCalledTimes(7);
    expect(stores.executionStore.captureActual).toHaveBeenCalledTimes(3);
    expect(stores.executionStore.recordBuyoff).toHaveBeenCalledTimes(4);
    expect(stores.executionStore.transitionOperation).toHaveBeenCalledTimes(6);
    expect(stores.ncrStore.raise).toHaveBeenCalledTimes(1);
    expect(stores.ncrStore.recordDecision).toHaveBeenCalledTimes(1);
    const proposalRequest = vi.mocked(stores.ncrStore.recordDecision).mock.calls[0]?.[0].request;
    expect(proposalRequest).toMatchObject({ expectedVersion: 7, disposition: 'REWORK' });
    expect(proposalRequest).not.toHaveProperty('votes');
    const votes = vi.mocked(stores.ncrStore.recordVote).mock.calls.map(([call]) => call);
    expect(votes.map((vote) => vote.actorPersonId)).toEqual([
      SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
    ]);
    expect(votes.map((vote) => vote.actorSessionId)).toEqual([
      SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
      SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.MANUFACTURING_REVIEWER,
    ]);
    expect(votes.map((vote) => vote.idempotencyKey)).toEqual([
      'ux-t01a-ncr-vote-quality',
      'ux-t01a-ncr-vote-manufacturing',
    ]);
    for (const vote of votes) {
      expect(vote.proposalId).toBe(UX_T01A_PUMP_COVER_IDS.ncrDecision);
      expect(vote.request).toMatchObject({
        contentDigestSha256: PROPOSAL_DIGEST,
        vote: 'APPROVE',
      });
    }
    expect(stores.ncrStore.appendDispositionOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        ncrId: UX_T01A_PUMP_COVER_IDS.ncr,
        operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      }),
    );
    expect(stores.mes5Store.appendGenealogy).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: UX_T01A_PUMP_COVER_IDS.genealogyOperation,
        edgeId: UX_T01A_PUMP_COVER_IDS.genealogyEdge,
      }),
    );
    expect(stores.mes5Store.issueAsBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ artifactId: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact }),
    );

    const starts = vi.mocked(stores.executionStore.startOperation).mock.calls;
    expect(starts.map(([call]) => call.operationInstanceId)).toEqual(
      UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS,
    );
    expect(starts.map(([call]) => call.idempotencyKey)).toEqual([
      'ux-t01a-start-1',
      'ux-t01a-start-2',
      'ux-t01a-start-3',
      'ux-t01a-start-4',
      'ux-t01a-start-5',
    ]);
  });

  it('keeps every declared fixture UUID collision-free', () => {
    const ids = [
      ...UX_T01A_PUMP_COVER_IDS.operationStartChecks,
      ...UX_T01A_PUMP_COVER_IDS.operationReadyTransitions,
      ...UX_T01A_PUMP_COVER_IDS.operationStartTransitions,
      ...UX_T01A_PUMP_COVER_IDS.operationCompleteTransitions,
      ...Object.values(UX_T01A_PUMP_COVER_IDS).filter((value) => typeof value === 'string'),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses a missing proposal receipt before any independent vote or rework', async () => {
    const stores = harness();
    vi.mocked(stores.ncrStore.recordDecision).mockResolvedValue(ncr('INVESTIGATING'));
    await expect(
      seedUxT01aPumpCoverGoldenThread({
        ...stores,
        travelerDefinitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
        travelerRevisionId: REVISION_ID,
        operations: operations(),
        evidenceRecordId: '0190f0e5-0000-7000-a000-000000000803',
      }),
    ).rejects.toThrow('proposal was not retained');
    expect(stores.ncrStore.recordVote).not.toHaveBeenCalled();
    expect(stores.ncrStore.appendDispositionOperation).not.toHaveBeenCalled();
  });

  it('reconciles an already-complete fixture and refuses a partial replay', async () => {
    const complete = harness();
    vi.mocked(complete.ncrStore.loadNcr).mockResolvedValue(ncr('CLOSED'));
    vi.mocked(complete.mes5Store.loadArtifact).mockResolvedValue({
      id: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
      travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
      manifest: { acceptance: { accepted: true } },
    } as Awaited<ReturnType<Mes5Store['loadArtifact']>>);

    await expect(
      seedUxT01aPumpCoverGoldenThread({
        ...complete,
        travelerDefinitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
        travelerRevisionId: REVISION_ID,
        operations: operations(),
        evidenceRecordId: '0190f0e5-0000-7000-a000-000000000803',
      }),
    ).resolves.toEqual({
      ncrId: UX_T01A_PUMP_COVER_IDS.ncr,
      reworkOperationId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      artifactId: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
    });
    expect(complete.executionStore.startOperation).not.toHaveBeenCalled();

    const partial = harness();
    vi.mocked(partial.ncrStore.loadNcr).mockResolvedValue(ncr('CONTAINED'));
    await expect(
      seedUxT01aPumpCoverGoldenThread({
        ...partial,
        travelerDefinitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
        travelerRevisionId: REVISION_ID,
        operations: operations(),
        evidenceRecordId: '0190f0e5-0000-7000-a000-000000000803',
      }),
    ).rejects.toThrow('partial or inconsistent');
  });
});
