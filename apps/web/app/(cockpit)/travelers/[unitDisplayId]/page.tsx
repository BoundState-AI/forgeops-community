// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MES0_DISPLAY, MES1_DISPLAY } from '@forgeops/shared';

import { StateChip } from '../../../../components/cockpit/chip';
import { IdentityCell, Panel, PanelHeader } from '../../../../components/cockpit/panel';
import { AdapterOfflineState } from '../../../../components/cockpit/state-kit';
import { toneForState, toneStyle } from '../../../../components/cockpit/tone';
import { deriveMes1PowderReleaseCue } from '../../../../lib/mes1-release-cue';
import { fetchPrincipal } from '../../../../lib/forgeops-api';
import {
  authorizeMes2Competency,
  fetchMesExecution,
  fetchMesGenealogy,
  fetchMesLatestAsBuilt,
  fetchMesNcrAcceptance,
  fetchMesNcrs,
  fetchMesTravelerInstance,
  fetchMesTravelerInstances,
  listReceipts,
  supplierStatus,
  listMes2aAssets,
} from '../../../../lib/mes-api';
import { withSession } from '../../../../lib/session';
import {
  appendMesDispositionOperationAction,
  appendMesGenealogyAction,
  captureMesActualAction,
  closeMesNcrAction,
  decideMesNcrAction,
  voteMesNcrAction,
  evaluateMesAcceptanceAction,
  exportMesAsBuiltAction,
  raiseMesNcrAction,
  recordMesBuyoffAction,
  reopenMesNcrAction,
  scopeMesNcrAction,
  startMesOperationAction,
  transitionMesNcrAction,
  transitionMesOperationAction,
  containMesNcrAction,
  voidMesNcrAction,
} from '../actions';
import type { MesActionState } from '../actions';
import { ExecutionWorkbench, type CompetencyPreviewModel } from './execution-workbench';
import { Mes2aReadinessPanel } from './mes2a-readiness-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Traveler execution' };

const OPERATION_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  PLANNED: ['READY', 'SKIPPED'],
  READY: ['IN_PROGRESS', 'SKIPPED', 'HELD'],
  IN_PROGRESS: ['COMPLETE', 'HELD', 'STOPPED'],
  HELD: ['IN_PROGRESS', 'STOPPED'],
  STOPPED: ['IN_PROGRESS'],
  SKIPPED: [],
  COMPLETE: [],
};

type BoundMesAction = (previous: MesActionState, formData: FormData) => Promise<MesActionState>;

export default async function TravelerExecutionPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitDisplayId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { unitDisplayId } = await params;
  const query = (await searchParams) ?? {};
  const requestedOp = Array.isArray(query['op']) ? query['op'][0] : query['op'];

  const data = await withSession(async (sessionToken) => {
    const instances = await fetchMesTravelerInstances(sessionToken);
    const instance = instances.find(
      (candidate) => candidate.serializedUnitDisplayId === unitDisplayId,
    );
    if (!instance) return null;

    const [
      detail,
      execution,
      ncrs,
      genealogy,
      acceptance,
      latestArtifact,
      mes1Status,
      mes1Receipts,
      principal,
      mes2aRoster,
    ] = await Promise.all([
      fetchMesTravelerInstance(sessionToken, instance.id),
      Promise.resolve(fetchMesExecution(sessionToken, instance.id)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(fetchMesNcrs(sessionToken, instance.projectId)).then(
        (value) => ({
          status: 'fulfilled' as const,
          value: value.filter((ncr) => ncr.sourceTravelerInstanceId === instance.id),
        }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(fetchMesGenealogy(sessionToken, instance.id)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(fetchMesNcrAcceptance(sessionToken, instance.id)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(fetchMesLatestAsBuilt(sessionToken, instance.id)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(
        supplierStatus(sessionToken, instance.projectId, {
          commodity: 'POWDER_FEEDSTOCK',
          processFamily: 'COLD_SPRAY',
        }),
      ).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(listReceipts(sessionToken, instance.projectId)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      fetchPrincipal(sessionToken),
      Promise.resolve(listMes2aAssets(sessionToken, instance.projectId)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
    ]);
    return {
      instance,
      detail,
      execution,
      ncrs,
      genealogy,
      acceptance,
      latestArtifact,
      mes1Status,
      mes1Receipts,
      principal,
      sessionToken,
      mes2aRoster,
    };
  });

  if (!data) notFound();

  const execution = data.execution.status === 'fulfilled' ? data.execution.value : [];
  const isTourUnit = data.instance.serializedUnitDisplayId === MES0_DISPLAY.unit;
  const operationBySequence = new Map(execution.map((item) => [item.operation.sequence, item]));
  const operations = data.detail.boundRevision.operations.map((definition) => ({
    definition,
    execution: operationBySequence.get(definition.sequence) ?? null,
  }));
  const selected =
    operations.find((item) => item.definition.displayId === requestedOp) ??
    operations.find((item) => item.execution?.operation.state !== 'COMPLETE') ??
    operations[0] ??
    null;
  const selectedExecution = selected?.execution ?? null;
  const mes1Cue = deriveMes1PowderReleaseCue({
    statusRows: data.mes1Status.status === 'fulfilled' ? data.mes1Status.value : null,
    receipts: data.mes1Receipts.status === 'fulfilled' ? data.mes1Receipts.value : null,
    powderLotDisplayId: MES1_DISPLAY.powderLot,
  });
  const mes1Tone = toneStyle(mes1Cue.tone);

  let competencyPreview: CompetencyPreviewModel | null = null;
  if (selected) {
    try {
      const decision = await authorizeMes2Competency(
        data.sessionToken,
        {
          projectId: data.instance.projectId,
          personId: data.principal.personId,
          purpose: 'EXECUTION_START',
          operationKind: selected.definition.operationKind,
          travelerRevisionOperationId: selected.definition.id,
          operationInstanceId: selectedExecution?.operation.id,
          priorBuyoffPersonIds: [],
        },
        `mes2-preview-${selected.definition.id}-${randomUUID()}`,
      );
      competencyPreview = {
        available: true,
        authorized: decision.authorized,
        personDisplayName: data.principal.displayName,
        operationDisplayId: selected.definition.displayId,
        operationKind: selected.definition.operationKind,
        purpose: decision.purpose,
        refusalCode: decision.refusalCode,
        refusalMessage: decision.refusalMessage,
      };
    } catch {
      competencyPreview = {
        available: false,
        authorized: null,
        personDisplayName: data.principal.displayName,
        operationDisplayId: selected.definition.displayId,
        operationKind: selected.definition.operationKind,
        purpose: 'EXECUTION_START',
        refusalCode: null,
        refusalMessage: null,
      };
    }
  }

  const ncrs = data.ncrs.status === 'fulfilled' ? data.ncrs.value : null;
  const ncrActions = Object.fromEntries(
    (ncrs ?? []).map((ncr) => [
      ncr.id,
      {
        holdPlace: containMesNcrAction.bind(null, data.instance.id, ncr.id, 'RECORD_HOLD', 'PLACE'),
        quarantinePlace: containMesNcrAction.bind(
          null,
          data.instance.id,
          ncr.id,
          'PHYSICAL_QUARANTINE',
          'PLACE',
        ),
        holdRelease: containMesNcrAction.bind(
          null,
          data.instance.id,
          ncr.id,
          'RECORD_HOLD',
          'RELEASE',
        ),
        quarantineRelease: containMesNcrAction.bind(
          null,
          data.instance.id,
          ncr.id,
          'PHYSICAL_QUARANTINE',
          'RELEASE',
        ),
        scope: scopeMesNcrAction.bind(null, data.instance.id, ncr.id),
        decision: decideMesNcrAction.bind(null, data.instance.id, ncr.id),
        personId: data.principal.personId,
        sessionId: data.principal.sessionId,
        votes: Object.fromEntries(
          ncr.boardProposals.map((proposal) => [
            proposal.id,
            voteMesNcrAction.bind(
              null,
              data.instance.id,
              ncr.id,
              proposal.id,
              proposal.contentDigestSha256,
            ),
          ]),
        ),
        appendDisposition: appendMesDispositionOperationAction.bind(
          null,
          data.instance.id,
          ncr.id,
          ncr.sourceOperationInstanceId,
        ),
        investigating: transitionMesNcrAction.bind(null, data.instance.id, ncr.id, 'INVESTIGATING'),
        dispositioned: transitionMesNcrAction.bind(null, data.instance.id, ncr.id, 'DISPOSITIONED'),
        verified: transitionMesNcrAction.bind(null, data.instance.id, ncr.id, 'VERIFIED'),
        close: closeMesNcrAction.bind(null, data.instance.id, ncr.id),
        reopen: reopenMesNcrAction.bind(null, data.instance.id, ncr.id),
        voidNcr: voidMesNcrAction.bind(null, data.instance.id, ncr.id),
      },
    ]),
  );

  const transitionActions: Record<string, BoundMesAction> = {};
  if (selectedExecution) {
    for (const toState of OPERATION_TRANSITIONS[selectedExecution.operation.state] ?? []) {
      transitionActions[toState] = transitionMesOperationAction.bind(
        null,
        data.instance.id,
        selectedExecution.operation.id,
        toState,
      ) as BoundMesAction;
    }
  }

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          flexWrap: 'wrap',
          marginBottom: 12,
        }}
      >
        <h1 className="fo-h1">TRAVELER EXECUTION</h1>
        <span
          style={{
            marginLeft: 'auto',
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              font: '600 9.5px var(--mono)',
              letterSpacing: '.08em',
              color: 'var(--warn-text)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 8px',
            }}
          >
            SYNTHETIC · NOT AUTHORIZED FOR PRODUCTION
          </span>
          <StateChip
            label={`UNIT ${data.instance.state}`}
            tone={toneForState(data.instance.state)}
          />
        </span>
      </div>

      <Panel style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap' }}>
          <IdentityCell label="SERIALIZED UNIT">
            <span style={{ font: '600 15px var(--mono)', color: 'var(--color-accent-800)' }}>
              {data.instance.serializedUnitDisplayId}
            </span>
          </IdentityCell>
          <IdentityCell label="TRAVELER INSTANCE">
            <span style={{ font: '500 12px var(--mono)' }}>{data.instance.displayId}</span>
          </IdentityCell>
          <IdentityCell
            label="PINNED REVISION"
            sub={data.detail.currentBinding.revisionContentDigestSha256}
            tourTarget={isTourUnit ? 'traveler.pinned-rev' : undefined}
            tourState={isTourUnit ? 'SYNTHETIC_TRAVELER_READY' : undefined}
          >
            <span style={{ font: '500 12px var(--mono)' }}>
              REV {data.detail.boundRevision.revisionNumber}
            </span>
          </IdentityCell>
          <IdentityCell label="PROCESS FAMILY">
            <span style={{ fontSize: 12 }}>{data.detail.boundRevision.processFamily}</span>
          </IdentityCell>
          <IdentityCell
            label="ERP OBSERVATION"
            sub={data.detail.associatedObservation?.synchronizationStatus ?? 'not associated'}
          >
            <span style={{ font: '500 12px var(--mono)' }}>
              {data.detail.associatedObservation?.externalWorkOrderId ?? 'NO ASSOCIATION'}
            </span>
          </IdentityCell>
          <IdentityCell label="VISIBILITY" grow>
            <span style={{ font: '500 10px var(--mono)', color: 'var(--color-accent-700)' }}>
              {data.instance.visibility.labels.join(' · ')} · server scope
            </span>
          </IdentityCell>
        </div>
      </Panel>

      {data.execution.status === 'rejected' ? (
        <AdapterOfflineState detail="MES4A execution read failed for this authenticated traveler. Controls and progress are withheld; no planned row is presented as executable." />
      ) : null}
      {data.ncrs.status === 'rejected' ? (
        <AdapterOfflineState detail="MES4B NCR read failed for this project scope. The workspace shows no NCR count because an unavailable quality read is not an empty result." />
      ) : null}
      {data.genealogy.status === 'rejected' ? (
        <AdapterOfflineState detail="MES5 genealogy read failed. Lineage is not inferred from the traveler or ERP adapter." />
      ) : null}
      {data.mes2aRoster.status === 'rejected' ? (
        <AdapterOfflineState detail="MES2A equipment readiness read failed. Missing masters are not treated as ready-to-start." />
      ) : null}

      <div style={{ marginBottom: 12 }}>
        <Mes2aReadinessPanel
          roster={data.mes2aRoster.status === 'fulfilled' ? data.mes2aRoster.value : null}
        />
      </div>

      <Panel style={{ marginBottom: 14 }}>
        <PanelHeader
          title="MES1 POWDER ADMISSION"
          meta="read-only cue · does not mutate MES6 execution"
          right={
            <Link
              href="/receiving"
              style={{
                font: '600 9px var(--mono)',
                color: 'var(--color-accent-700)',
                textDecoration: 'none',
              }}
            >
              RECEIVING
            </Link>
          }
        />
        <div
          style={{
            padding: 12,
            display: 'grid',
            gap: 8,
            borderLeft: `3px solid ${mes1Tone.solid}`,
            background: mes1Tone.background,
          }}
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <StateChip label={mes1Cue.label} tone={mes1Cue.tone} />
            <span style={{ font: '500 10px var(--mono)', color: 'var(--color-accent-700)' }}>
              {MES1_DISPLAY.powderLot}
              {mes1Cue.receiptDisplayId ? ` · ${mes1Cue.receiptDisplayId}` : ''}
              {mes1Cue.supplierDisplayId ? ` · ${mes1Cue.supplierDisplayId}` : ''}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, maxWidth: 820 }}>
            {mes1Cue.detail}
          </p>
        </div>
      </Panel>

      <ExecutionWorkbench
        instanceId={data.instance.id}
        unitDisplayId={data.instance.serializedUnitDisplayId}
        operations={data.execution.status === 'fulfilled' ? operations : []}
        selected={data.execution.status === 'fulfilled' ? selected : null}
        ncrs={ncrs}
        ncrActions={ncrActions}
        genealogy={data.genealogy.status === 'fulfilled' ? data.genealogy.value : null}
        acceptance={data.acceptance.status === 'fulfilled' ? data.acceptance.value : null}
        latestArtifact={
          data.latestArtifact.status === 'fulfilled' ? data.latestArtifact.value : null
        }
        competencyPreview={data.execution.status === 'fulfilled' ? competencyPreview : null}
        actions={{
          start: selected
            ? startMesOperationAction.bind(null, data.instance.id, selected.definition.sequence)
            : null,
          transition: transitionActions,
          actual: selectedExecution
            ? captureMesActualAction.bind(null, data.instance.id, selectedExecution.operation.id)
            : null,
          buyoff: selectedExecution
            ? recordMesBuyoffAction.bind(null, data.instance.id, selectedExecution.operation.id)
            : null,
          raiseNcr: selectedExecution
            ? raiseMesNcrAction.bind(null, data.instance.id, selectedExecution.operation.id)
            : null,
          genealogy: selectedExecution
            ? appendMesGenealogyAction.bind(null, data.instance.id, selectedExecution.operation.id)
            : null,
          evaluateAcceptance: evaluateMesAcceptanceAction.bind(null, data.instance.id),
          exportAsBuilt: exportMesAsBuiltAction.bind(null, data.instance.id),
        }}
      />
    </section>
  );
}
