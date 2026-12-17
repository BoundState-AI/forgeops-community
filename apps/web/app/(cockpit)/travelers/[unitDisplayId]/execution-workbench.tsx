// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  MES0_DISPLAY,
  type Mes3TravelerOperation,
  type Mes4aExecutionDetail,
  type Mes4bNcrDetail,
  type Mes5GenealogyEvent,
  type Mes5Identity,
} from '@forgeops/shared';

import { StateChip } from '../../../../components/cockpit/chip';
import { Panel, PanelHeader } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import { TOUR_SCENARIO_ID } from '../../../../components/tour/launch';
import type { MesActionState } from '../actions';
import {
  createNcrReviewKeyStore,
  executeNcrReviewCommand,
  type NcrReviewKeyStore,
  type NcrReviewScope,
} from '../../../../lib/mes-ncr-review-command';

type FormAction = (previous: MesActionState, formData: FormData) => Promise<MesActionState>;

const PROPOSAL_REVIEW_FIELDS = [
  'expectedVersion',
  'disposition',
  'qualityPersonId',
  'technicalSeat',
  'rationale',
] as const;
const VOTE_REVIEW_FIELDS = ['vote', 'rationale'] as const;

function useNcrReviewAction(action: FormAction, scope: NcrReviewScope, fields: readonly string[]) {
  const keys = useRef<NcrReviewKeyStore | null>(null);
  return useActionState<MesActionState, FormData>(
    async (previous, formData) => {
      const keyStore = keys.current ?? (keys.current = createNcrReviewKeyStore());
      try {
        return await executeNcrReviewCommand(
          scope,
          fields,
          formData,
          (data) => action(previous, data),
          keyStore,
        );
      } catch {
        return {
          status: 'error',
          message:
            'The review outcome is unconfirmed. Retry the unchanged form to reuse its retained command key.',
        };
      }
    },
    { status: 'idle', message: '' },
  );
}

export type CompetencyPreviewModel = {
  readonly available: boolean;
  readonly authorized: boolean | null;
  readonly personDisplayName: string;
  readonly operationDisplayId: string;
  readonly operationKind: string;
  readonly purpose: string;
  readonly refusalCode: string | null;
  readonly refusalMessage: string | null;
};

type OperationModel = {
  readonly definition: Mes3TravelerOperation;
  readonly execution: Mes4aExecutionDetail | null;
};

type ArtifactModel = {
  readonly id: string;
  readonly contentSha256: string;
  readonly cutoff: string;
  readonly manifest: {
    readonly sourceRecords: readonly {
      sourceType: string;
      sourceId: string;
      sourceDigestSha256: string;
    }[];
    readonly acceptance: { accepted: boolean; reasonCodes: readonly string[] };
  };
};

type AcceptanceGate =
  | { readonly accepted: true }
  | { readonly accepted: false; readonly code: string; readonly message: string };

type GenealogyModel = {
  readonly identities: readonly Mes5Identity[];
  readonly edges: readonly Mes5GenealogyEvent[];
};

type NcrActions = {
  readonly holdPlace: FormAction;
  readonly quarantinePlace: FormAction;
  readonly holdRelease: FormAction;
  readonly quarantineRelease: FormAction;
  readonly scope: FormAction;
  readonly decision: FormAction;
  readonly votes?: Readonly<Record<string, FormAction>>;
  readonly personId?: string;
  readonly sessionId?: string;
  readonly appendDisposition: FormAction;
  readonly investigating: FormAction;
  readonly dispositioned: FormAction;
  readonly verified: FormAction;
  readonly close: FormAction;
  readonly reopen: FormAction;
  readonly voidNcr: FormAction;
};

export function ExecutionWorkbench({
  instanceId,
  unitDisplayId,
  operations,
  selected,
  ncrs,
  ncrActions,
  genealogy,
  acceptance,
  latestArtifact,
  competencyPreview,
  actions,
}: {
  readonly instanceId: string;
  readonly unitDisplayId: string;
  readonly operations: readonly OperationModel[];
  readonly selected: OperationModel | null;
  readonly ncrs: readonly Mes4bNcrDetail[] | null;
  readonly ncrActions: Readonly<Record<string, NcrActions>>;
  readonly genealogy: GenealogyModel | null;
  readonly acceptance: AcceptanceGate | null;
  readonly latestArtifact: ArtifactModel | null;
  readonly competencyPreview: CompetencyPreviewModel | null;
  readonly actions: {
    readonly start: FormAction | null;
    readonly transition: Readonly<Record<string, FormAction>>;
    readonly actual: FormAction | null;
    readonly buyoff: FormAction | null;
    readonly raiseNcr: FormAction | null;
    readonly genealogy: FormAction | null;
    readonly evaluateAcceptance: FormAction;
    readonly exportAsBuilt: FormAction;
  };
}) {
  const tourScenario = unitDisplayId === MES0_DISPLAY.unit;
  return (
    <>
      <OperationRail
        unitDisplayId={unitDisplayId}
        operations={operations}
        selected={selected}
        tourScenario={tourScenario}
      />
      <div
        className="mes6-workbench-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.55fr) minmax(300px, .85fr)',
          gap: 14,
          alignItems: 'start',
        }}
      >
        <div style={{ minWidth: 0, display: 'grid', gap: 12 }}>
          <OperationPanel
            selected={selected}
            actions={actions}
            instanceId={instanceId}
            tourScenario={tourScenario}
          />
          <NcrWorkspace ncrs={ncrs} ncrActions={ncrActions} />
          <GenealogyPanel
            genealogy={genealogy}
            action={actions.genealogy}
            tourScenario={tourScenario}
          />
        </div>
        <div style={{ minWidth: 0, display: 'grid', gap: 12 }}>
          <CompetencyStatusPanel preview={competencyPreview} />
          <AcceptancePanel
            instanceId={instanceId}
            acceptance={acceptance}
            latestArtifact={latestArtifact}
            actions={actions}
            tourScenario={tourScenario}
          />
          <ReadOnlyEvidence selected={selected} />
        </div>
      </div>
    </>
  );
}

function OperationRail({
  unitDisplayId,
  operations,
  selected,
  tourScenario,
}: {
  readonly unitDisplayId: string;
  readonly operations: readonly OperationModel[];
  readonly selected: OperationModel | null;
  readonly tourScenario: boolean;
}) {
  const router = useRouter();
  return (
    <Panel
      tourTarget={tourScenario ? 'traveler.operation-rail' : undefined}
      tourState={tourScenario && operations.length > 0 ? 'SYNTHETIC_TRAVELER_READY' : undefined}
    >
      <PanelHeader
        title="OPERATION RAIL"
        meta={`${operations.filter((item) => item.execution?.operation.state === 'COMPLETE').length} / ${operations.length} complete`}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        {operations.map((item) => {
          const state = item.execution?.operation.state ?? 'PLANNED';
          const isSelected = selected?.definition.id === item.definition.id;
          return (
            <Link
              key={item.definition.id}
              href={`/travelers/${encodeURIComponent(unitDisplayId)}?op=${encodeURIComponent(item.definition.displayId)}`}
              onClick={(event) => {
                event.preventDefault();
                router.push(
                  `/travelers/${encodeURIComponent(unitDisplayId)}?op=${encodeURIComponent(item.definition.displayId)}`,
                  { scroll: false },
                );
              }}
              aria-current={isSelected ? 'true' : undefined}
              style={{
                display: 'block',
                textDecoration: 'none',
                color: 'inherit',
                textAlign: 'left',
                padding: '10px 12px',
                borderRight: '1px solid color-mix(in srgb, var(--color-text) 6%, transparent)',
                borderBottom: '1px solid color-mix(in srgb, var(--color-text) 6%, transparent)',
                borderLeft: `3px solid ${isSelected ? 'var(--color-accent)' : 'transparent'}`,
                background: isSelected ? 'var(--color-accent-100)' : 'transparent',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ font: '600 10px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {item.definition.displayId}
                </span>
                <span style={{ marginLeft: 'auto' }}>
                  <StateChip label={state} tone={toneForState(state)} size="sm" />
                </span>
              </span>
              <span style={{ display: 'block', marginTop: 4, fontSize: 11.5 }}>
                {humanize(item.definition.operationKind)}
              </span>
              <span
                style={{
                  display: 'block',
                  marginTop: 3,
                  font: '400 9px var(--mono)',
                  color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
                }}
              >
                seq {item.definition.sequence} ·{' '}
                {item.definition.mandatory ? 'mandatory' : 'optional'}
              </span>
            </Link>
          );
        })}
      </div>
    </Panel>
  );
}

function OperationPanel({
  instanceId,
  selected,
  actions,
  tourScenario,
}: {
  readonly instanceId: string;
  readonly selected: OperationModel | null;
  readonly tourScenario: boolean;
  readonly actions: {
    readonly start: FormAction | null;
    readonly transition: Readonly<Record<string, FormAction>>;
    readonly actual: FormAction | null;
    readonly buyoff: FormAction | null;
    readonly raiseNcr: FormAction | null;
    readonly genealogy: FormAction | null;
    readonly evaluateAcceptance: FormAction;
    readonly exportAsBuilt: FormAction;
  };
}) {
  if (!selected) {
    return (
      <Panel>
        <PanelHeader title="EXECUTION" />
        <div style={{ padding: 16, fontSize: 12.5 }}>
          Execution data is unavailable or no operation is defined. The page has not inferred an
          executable state.
        </div>
      </Panel>
    );
  }

  const operation = selected.execution;
  const state = operation?.operation.state ?? 'PLANNED';
  const transitionLabels: Readonly<Record<string, string>> = {
    READY: 'Mark ready',
    IN_PROGRESS: state === 'HELD' || state === 'STOPPED' ? 'Resume' : 'Start execution',
    HELD: 'Hold',
    STOPPED: 'Stop',
    COMPLETE: 'Complete',
    SKIPPED: 'Skip',
  };
  const allowedTransitions = Object.keys(actions.transition);
  const requiresActual =
    operation?.executionContract.requiredActualNames ??
    selected.definition.executionContract?.requiredActualNames ??
    [];
  const requiredBuyoffs =
    operation?.executionContract.requiredBuyoffRoles ??
    selected.definition.executionContract?.requiredBuyoffRoles ??
    [];
  const entryConditionChecks = [
    selected.definition.instructionRevisionId.length > 0,
    selected.definition.processBaseline !== null,
    operation !== null && operation.operation.state !== 'PLANNED',
  ];
  const passedEntryConditions = entryConditionChecks.filter(Boolean).length;

  return (
    <Panel>
      <PanelHeader
        title={`${selected.definition.displayId} · ${humanize(selected.definition.operationKind)}`}
        meta={`sequence ${selected.definition.sequence}`}
      />
      <div style={{ padding: '12px 14px', display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ font: '600 14px var(--mono)', color: 'var(--color-accent-800)' }}>
            {selected.definition.displayId}
          </span>
          <StateChip label={state} tone={toneForState(state)} />
          {operation?.operation.reworkOfOperationInstanceId ||
          operation?.operation.repairOfOperationInstanceId ? (
            <span
              style={{
                font: '600 8.5px var(--mono)',
                border: '1px solid var(--color-accent-400)',
                color: 'var(--color-accent-700)',
                padding: '2px 6px',
              }}
            >
              APPENDED DISPOSITION OPERATION
            </span>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
          {actions.start && ['PLANNED', 'READY'].includes(state) ? (
            <ActionForm action={actions.start} label="Start" primary />
          ) : null}
          {allowedTransitions.map((target) => (
            <TransitionForm
              key={target}
              action={actions.transition[target] ?? null}
              target={target}
              label={transitionLabels[target] ?? target}
            />
          ))}
        </div>

        <StatusNote stateKey="operation" />

        <InfoBlock
          label="ENTRY CONDITIONS · INSPECTION"
          tourTarget={tourScenario ? 'traveler.entry-conditions' : undefined}
          tourState={
            tourScenario && passedEntryConditions === entryConditionChecks.length
              ? 'SYNTHETIC_TRAVELER_READY'
              : undefined
          }
        >
          <StateChip
            label={`${String(passedEntryConditions)} / ${String(entryConditionChecks.length)} PASS`}
            tone={
              passedEntryConditions === entryConditionChecks.length
                ? toneForState('COMPLETE')
                : toneForState('HELD')
            }
          />
          <span style={{ display: 'block', marginTop: 6, fontSize: 11, lineHeight: 1.45 }}>
            Released instruction, process baseline, and observed server-authorized execution are
            inspected here. The tour does not start or transition the operation.
          </span>
        </InfoBlock>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          <InfoBlock label="PINNED INSTRUCTION">
            <code style={{ fontSize: 10.5, wordBreak: 'break-all' }}>
              {selected.definition.instructionRevisionId}
            </code>
            <span style={{ display: 'block', marginTop: 5, fontSize: 11, lineHeight: 1.45 }}>
              The operation cites this exact immutable revision; the UI never substitutes “latest”.
            </span>
          </InfoBlock>
          <InfoBlock label="PROCESS BASELINE">
            <code style={{ fontSize: 10.5, wordBreak: 'break-all' }}>
              {selected.definition.processBaseline
                ? JSON.stringify(selected.definition.processBaseline)
                : 'NOT PINNED'}
            </code>
            <span style={{ display: 'block', marginTop: 5, fontSize: 11, lineHeight: 1.45 }}>
              A missing baseline remains a server-side start refusal.
            </span>
          </InfoBlock>
        </div>

        <div
          className="mes6-two-col"
          style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}
        >
          <ActualPanel
            action={actions.actual}
            operation={operation}
            requiredNames={requiresActual}
            tourScenario={tourScenario}
          />
          <BuyoffPanel
            action={actions.buyoff}
            operation={operation}
            requiredRoles={requiredBuyoffs}
            tourScenario={tourScenario}
          />
        </div>

        <NcrRaisePanel action={actions.raiseNcr} operation={operation} />
        <div
          style={{
            font: '400 9px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
          }}
        >
          UNIT ROUTE · {instanceId} · server actions re-read the current operation before each
          mutation
        </div>
      </div>
    </Panel>
  );
}

function ActionForm({
  action,
  label,
  primary = false,
}: {
  readonly action: FormAction;
  readonly label: string;
  readonly primary?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form action={formAction} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button
        type="submit"
        disabled={pending}
        className={`fo-btn ${primary ? 'fo-btn-primary' : 'fo-btn-secondary'}`}
      >
        {pending ? 'Submitting…' : label}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function TransitionForm({
  action,
  target,
  label,
}: {
  readonly action: FormAction | null;
  readonly target: string;
  readonly label: string;
}) {
  const [state, formAction, pending] = useActionState(action ?? unavailableAction, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  if (!action) return null;
  return (
    <form
      action={formAction}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
    >
      <input
        name="rationale"
        aria-label={`${target} rationale`}
        placeholder={target === 'SKIPPED' ? 'skip rationale' : undefined}
        style={{ display: target === 'SKIPPED' ? 'inline-block' : 'none' }}
      />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? 'Submitting…' : label}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function ActualPanel({
  action,
  operation,
  requiredNames,
  tourScenario,
}: {
  readonly action: FormAction | null;
  readonly operation: Mes4aExecutionDetail | null;
  readonly requiredNames: readonly string[];
  readonly tourScenario: boolean;
}) {
  const [state, formAction, pending] = useActionState(action ?? unavailableAction, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <InfoBlock
      label="ACTUALS · APPEND ONLY"
      tourTarget={tourScenario ? 'traveler.actuals' : undefined}
      tourState={
        tourScenario && (operation?.actuals.length ?? 0) > 0
          ? 'SYNTHETIC_AS_BUILT_READY'
          : undefined
      }
    >
      {operation?.actuals.length ? (
        <div style={{ display: 'grid', gap: 5, marginBottom: 8 }}>
          {operation.actuals.map((actual) => (
            <div key={actual.id} style={{ fontSize: 11 }}>
              <strong>{actual.name}</strong> · {actual.numericValue} {actual.unit} ·{' '}
              {actual.valueRole}
              <span
                style={{
                  display: 'block',
                  font: '400 8.5px var(--mono)',
                  color: 'color-mix(in srgb, var(--color-text) 52%, transparent)',
                }}
              >
                {actual.captureSource} · {actual.instrumentId ?? 'no instrument'} · {actual.id}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <span style={{ display: 'block', fontSize: 11, marginBottom: 8 }}>
          No actuals recorded for this operation.
        </span>
      )}
      {action ? (
        <form
          action={formAction}
          className="mes6-form-grid"
          style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}
        >
          <input
            name="name"
            aria-label="Actual name"
            defaultValue={requiredNames[0]}
            placeholder="value name"
            style={{ flex: '1 1 140px', minWidth: 0, maxWidth: '100%' }}
          />
          <input
            name="numericValue"
            aria-label="Measured value"
            placeholder="value"
            required
            style={{ width: 92, minWidth: 0, maxWidth: '100%' }}
          />
          <input
            name="unit"
            aria-label="Unit"
            defaultValue={
              operation?.executionContract.disagreementTolerance.unit === 'UNSPECIFIED'
                ? ''
                : operation?.executionContract.disagreementTolerance.unit
            }
            placeholder="unit"
            style={{ width: 54, minWidth: 0, maxWidth: '100%' }}
          />
          <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
            {pending ? '…' : 'Capture'}
          </button>
        </form>
      ) : null}
      <StatusMessage state={state} />
    </InfoBlock>
  );
}

function BuyoffPanel({
  action,
  operation,
  requiredRoles,
  tourScenario,
}: {
  readonly action: FormAction | null;
  readonly operation: Mes4aExecutionDetail | null;
  readonly requiredRoles: readonly string[];
  readonly tourScenario: boolean;
}) {
  const recorded = new Set(operation?.buyoffs.map((buyoff) => buyoff.role) ?? []);
  return (
    <InfoBlock
      label="BUYOFF · INDEPENDENT IDENTITY"
      tourTarget={tourScenario ? 'traveler.buyoffs' : undefined}
      tourState={
        tourScenario && (operation?.buyoffs.length ?? 0) > 0
          ? 'SYNTHETIC_AS_BUILT_READY'
          : undefined
      }
    >
      {requiredRoles.length ? (
        <div style={{ font: '400 9.5px var(--mono)', marginBottom: 7 }}>
          required · {requiredRoles.join(' · ')}
        </div>
      ) : null}
      {operation?.buyoffs.length ? (
        <div style={{ display: 'grid', gap: 5, marginBottom: 8 }}>
          {operation.buyoffs.map((buyoff) => (
            <div key={buyoff.id} style={{ fontSize: 11 }}>
              <StateChip label={buyoff.role} tone="ok" size="sm" />{' '}
              <span style={{ font: '400 8.5px var(--mono)' }}>
                {buyoff.actorPersonId} · {buyoff.id}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <span style={{ display: 'block', fontSize: 11, marginBottom: 8 }}>No buyoff recorded.</span>
      )}
      {action ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {(['OPERATOR', 'INSPECTOR'] as const).map((role) => (
            <BuyoffAction key={role} action={action} role={role} disabled={recorded.has(role)} />
          ))}
        </div>
      ) : null}
    </InfoBlock>
  );
}

function BuyoffAction({
  action,
  role,
  disabled,
}: {
  readonly action: FormAction;
  readonly role: 'OPERATOR' | 'INSPECTOR';
  readonly disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form action={formAction} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
      <input type="hidden" name="role" value={role} />
      <button type="submit" disabled={disabled || pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : disabled ? `${role} recorded` : `Record ${role}`}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrRaisePanel({
  action,
  operation,
}: {
  readonly action: FormAction | null;
  readonly operation: Mes4aExecutionDetail | null;
}) {
  const [state, formAction, pending] = useActionState(action ?? unavailableAction, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <div
      style={{
        border: '1px solid rgba(194,59,59,.35)',
        background: 'rgba(194,59,59,.035)',
        padding: 10,
      }}
    >
      <div
        style={{ font: '600 9px var(--mono)', letterSpacing: '.1em', color: 'var(--danger-text)' }}
      >
        NCR FROM THIS OPERATION
      </div>
      <div style={{ fontSize: 11.5, lineHeight: 1.45, margin: '6px 0 9px' }}>
        Raise only from server-read actual IDs. The API captures the unit, revision, person/session,
        resources, marking, and source digests; a browser cannot supply or overwrite that snapshot.
      </div>
      {action ? (
        <form
          action={formAction}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <select
            name="triggerKind"
            defaultValue="OUT_OF_WINDOW"
            aria-label="NCR trigger"
            style={{ width: 150, minWidth: 0, maxWidth: '100%' }}
          >
            <option value="OUT_OF_WINDOW">Out of window</option>
            <option value="DISAGREEMENT">Disagreement</option>
            <option value="WORKHOLDING_FAILURE">Workholding failure</option>
            <option value="OTHER">Other</option>
          </select>
          <select
            name="boardClass"
            defaultValue="INTERNAL"
            aria-label="NCR board class"
            style={{ width: 125, minWidth: 0, maxWidth: '100%' }}
          >
            <option value="INTERNAL">MRB · internal</option>
            <option value="DELIVERED">FRB · delivered</option>
            <option value="FLIGHT">FRB · flight</option>
            <option value="BOARD_DEFINED">FRB · board-defined</option>
          </select>
          <input
            name="rationale"
            aria-label="NCR rationale"
            style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%' }}
            placeholder={
              operation?.actuals.length
                ? 'operator rationale'
                : 'No server actuals: raise will fail closed'
            }
          />
          <button
            type="submit"
            disabled={pending || !operation?.actuals.length}
            className="fo-btn fo-btn-secondary"
          >
            {pending ? '…' : 'Raise NCR'}
          </button>
        </form>
      ) : (
        <span style={{ fontSize: 11 }}>
          NCR command unavailable because this operation has no server execution record.
        </span>
      )}
      <StatusMessage state={state} />
    </div>
  );
}

function NcrWorkspace({
  ncrs,
  ncrActions,
}: {
  readonly ncrs: readonly Mes4bNcrDetail[] | null;
  readonly ncrActions: Readonly<Record<string, NcrActions>>;
}) {
  return (
    <Panel>
      <PanelHeader
        title="NCR WORKSPACE"
        meta={
          ncrs === null
            ? 'read unavailable'
            : ncrs.length
              ? `${ncrs.length} scoped record${ncrs.length === 1 ? '' : 's'}`
              : 'no NCR records returned'
        }
      />
      {ncrs === null ? (
        <div style={{ padding: 14, fontSize: 12, lineHeight: 1.5 }}>
          NCR read is unavailable; no empty result or clear acceptance state is inferred.
        </div>
      ) : ncrs.length === 0 ? (
        <div style={{ padding: 14, fontSize: 12, lineHeight: 1.5 }}>
          No NCR is visible for this traveler. This statement is limited to the authenticated
          project scope.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10, padding: 10 }}>
          {ncrs.map((ncr) => (
            <NcrCard key={ncr.id} ncr={ncr} actions={ncrActions[ncr.id]} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function NcrCard({
  ncr,
  actions,
}: {
  readonly ncr: Mes4bNcrDetail;
  readonly actions: NcrActions | undefined;
}) {
  return (
    <details
      open={ncr.state !== 'CLOSED'}
      style={{ border: '1px solid var(--color-divider)', background: 'var(--color-bg)' }}
    >
      <summary
        style={{
          cursor: 'pointer',
          padding: '9px 11px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          listStylePosition: 'inside',
        }}
      >
        <strong style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
          {ncr.displayId}
        </strong>
        <span style={{ fontSize: 12 }}>{ncr.exceptionCode}</span>
        <StateChip label={ncr.state} tone={toneForState(ncr.state)} size="sm" />
        <span style={{ marginLeft: 'auto', font: '400 9px var(--mono)' }}>
          {ncr.disposition ?? 'UNRESOLVED'}
        </span>
      </summary>
      <div style={{ padding: '0 11px 12px', display: 'grid', gap: 9 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
            gap: 7,
          }}
        >
          <Gate label="Record hold" value={ncr.recordHoldState} />
          <Gate label="Physical quarantine" value={ncr.physicalQuarantineState} />
          <Gate label="NCR acceptance" value={ncr.acceptanceBlocked ? 'BLOCKED' : 'CLEAR'} />
          <Gate label="Board" value={ncr.boardType} />
        </div>
        <div style={{ fontSize: 11.5, lineHeight: 1.45 }}>
          Source operation <code>{ncr.sourceOperationInstanceId}</code> · source identity{' '}
          <code>{ncr.sourceIdentityId}</code> · trigger <strong>{ncr.triggerKind}</strong>
        </div>
        <div
          style={{
            border: '1px solid color-mix(in srgb, var(--color-text) 8%, transparent)',
            padding: 8,
            fontSize: 10.5,
            lineHeight: 1.45,
          }}
        >
          <strong>IMMUTABLE SNAPSHOT</strong>
          <br />
          <code style={{ wordBreak: 'break-all' }}>{ncr.snapshotSha256}</code>
          <br />
          <span>
            captured {ncr.snapshot.capturedAt} · {ncr.snapshot.sourceDigests.length} source digest
            {ncr.snapshot.sourceDigests.length === 1 ? '' : 's'}
          </span>
        </div>
        <div>
          <strong style={{ fontSize: 11 }}>Accepted affected scope</strong>
          {ncr.acceptedAffectedItems.length ? (
            <ul style={{ margin: '5px 0 0 18px', padding: 0, fontSize: 11 }}>
              {ncr.acceptedAffectedItems.map((item) => (
                <li key={item.identityId}>
                  {item.identityDisplayId} · {item.source}
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: 11, marginTop: 4 }}>
              No human-confirmed set. Genealogy proposal does not authorize scope.
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
          {actions ? (
            <>
              <ContainmentAction action={actions.holdPlace} label="Place record hold" />
              <ContainmentAction
                action={actions.quarantinePlace}
                label="Place physical quarantine"
              />
              <ContainmentAction action={actions.holdRelease} label="Release record hold" />
              <ContainmentAction
                action={actions.quarantineRelease}
                label="Release physical quarantine"
              />
            </>
          ) : null}
        </div>
        {actions ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              gap: 8,
            }}
          >
            <NcrScopeForm action={actions.scope} />
            <NcrDecisionForm
              action={actions.decision}
              ncr={ncr}
              personId={actions.personId ?? ''}
              sessionId={actions.sessionId ?? ''}
            />
          </div>
        ) : null}
        {actions && ['REWORK', 'REPAIR'].includes(ncr.disposition ?? '') ? (
          <NcrDispositionOperationForm
            action={actions.appendDisposition}
            kind={ncr.disposition as 'REWORK' | 'REPAIR'}
          />
        ) : null}
        <NcrBoardReviews ncr={ncr} actions={actions} />
        {actions ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            <NcrTransitionForm action={actions.investigating} label="Investigating" />
            <NcrTransitionForm action={actions.dispositioned} label="Mark dispositioned" />
            <NcrTransitionForm action={actions.verified} label="Verify disposition" />
            <NcrCloseForm action={actions.close} />
            <NcrTransitionForm action={actions.reopen} label="Reopen" />
            <NcrTransitionForm action={actions.voidNcr} label="Void" />
          </div>
        ) : (
          <div style={{ fontSize: 11 }}>
            NCR mutation controls are unavailable in this authenticated scope.
          </div>
        )}
      </div>
    </details>
  );
}

function ContainmentAction({
  action,
  label,
}: {
  readonly action: FormAction;
  readonly label: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form
      action={formAction}
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        gap: 5,
        alignItems: 'center',
        minWidth: 0,
      }}
    >
      <input
        name="location"
        aria-label={`${label} location`}
        placeholder="location"
        style={{ minWidth: 0, maxWidth: '100%' }}
      />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : label}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrScopeForm({ action }: { readonly action: FormAction }) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form
      action={formAction}
      style={{ border: '1px solid var(--color-divider)', padding: 8, display: 'grid', gap: 5 }}
    >
      <strong style={{ fontSize: 11 }}>Human affected-scope decision</strong>
      <select name="decision" aria-label="Affected scope decision" defaultValue="CONFIRM">
        <option value="CONFIRM">Confirm genealogy proposal</option>
        <option value="EDIT">Edit proposed scope</option>
        <option value="REJECT">Reject proposal</option>
      </select>
      <input
        name="editedIdentityId"
        aria-label="Edited identity id"
        placeholder="edited identity UUID (edit only)"
      />
      <input
        name="editedIdentityDisplayId"
        aria-label="Edited identity display id"
        placeholder="edited display id (edit only)"
      />
      <input name="rationale" aria-label="Scope rationale" placeholder="rationale" required />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : 'Record scope decision'}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrDecisionForm({
  action,
  ncr,
  personId,
  sessionId,
}: {
  readonly action: FormAction;
  readonly ncr: Mes4bNcrDetail;
  readonly personId: string;
  readonly sessionId: string;
}) {
  const [state, formAction, pending] = useNcrReviewAction(
    action,
    {
      organizationId: ncr.organizationId,
      personId,
      sessionId,
      ncrId: ncr.id,
      command: 'proposal',
      target: `${ncr.version}:${ncr.snapshotSha256}:${ncr.boardType}`,
    },
    PROPOSAL_REVIEW_FIELDS,
  );
  const [draft, setDraft] = useState({
    disposition: 'REWORK',
    qualityPersonId: '',
    technicalSeat: '',
    rationale: '',
  });
  return (
    <form
      action={formAction}
      style={{ border: '1px solid var(--color-divider)', padding: 8, display: 'grid', gap: 5 }}
    >
      <strong style={{ fontSize: 11 }}>{ncr.boardType} disposition proposal</strong>
      <input type="hidden" name="idempotencyKey" value="" readOnly />
      <input type="hidden" name="expectedVersion" value={ncr.version} />
      <select
        name="disposition"
        aria-label="Disposition"
        value={draft.disposition}
        onChange={(event) => setDraft({ ...draft, disposition: event.currentTarget.value })}
      >
        <option value="USE_AS_IS">Use as-is</option>
        <option value="REWORK">Rework</option>
        <option value="REPAIR">Repair</option>
        <option value="SCRAP">Scrap</option>
        <option value="RETURN">Return</option>
      </select>
      <select
        name="qualityPersonId"
        aria-label="Quality reviewer"
        required
        value={draft.qualityPersonId}
        onChange={(event) => setDraft({ ...draft, qualityPersonId: event.currentTarget.value })}
      >
        <option value="" disabled>
          Select quality reviewer
        </option>
        {ncr.boardReviewers
          .filter((member) => member.role === 'QUALITY_ENGINEER')
          .map((member) => (
            <option key={member.personId} value={member.personId}>
              {member.displayName}
            </option>
          ))}
      </select>
      <select
        name="technicalSeat"
        aria-label="Technical reviewer"
        required
        value={draft.technicalSeat}
        onChange={(event) => setDraft({ ...draft, technicalSeat: event.currentTarget.value })}
      >
        <option value="" disabled>
          Select engineering or manufacturing reviewer
        </option>
        {ncr.boardReviewers
          .filter(
            (member) => member.role === 'MANUFACTURING_ENGINEER' || member.role === 'ENGINEER',
          )
          .map((member) => (
            <option
              key={`${member.personId}:${member.role}`}
              value={`${member.personId}:${member.role}`}
            >
              {member.displayName} · {member.role}
            </option>
          ))}
      </select>
      <input
        name="rationale"
        aria-label="Board rationale"
        placeholder="Disposition rationale"
        value={draft.rationale}
        onChange={(event) => setDraft({ ...draft, rationale: event.currentTarget.value })}
        required
      />
      <button
        type="submit"
        disabled={pending || ncr.state !== 'INVESTIGATING'}
        className="fo-btn fo-btn-secondary"
      >
        {pending ? 'Submitting…' : 'Propose board disposition'}
      </button>
      <span style={{ fontSize: 11 }}>
        The proposal includes the immutable NCR snapshot. Both assigned reviewers must approve from
        their own signed-in sessions.
      </span>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrBoardReviews({
  ncr,
  actions,
}: {
  readonly ncr: Mes4bNcrDetail;
  readonly actions: NcrActions | undefined;
}) {
  return ncr.boardProposals.map((proposal) => (
    <section
      key={proposal.id}
      aria-label={`Board proposal ${proposal.revision}`}
      style={{ border: '1px solid var(--color-divider)', padding: 8, display: 'grid', gap: 6 }}
    >
      <strong>
        {proposal.request.boardType} proposal {proposal.revision}: {proposal.request.disposition} ·{' '}
        {proposal.status}
      </strong>
      <div>{proposal.request.rationale}</div>
      <div>
        Quorum {proposal.request.quorum} · {proposal.request.votingRule} · {proposal.votes.length}{' '}
        recorded decisions
      </div>
      <ul>
        {proposal.boardMembers.map((member) => {
          const vote = proposal.votes.find((candidate) => candidate.personId === member.personId);
          return (
            <li key={member.personId}>
              {member.identityLabel} · {member.authority}:{' '}
              {vote
                ? `${vote.vote} at ${vote.createdAt} — ${vote.rationale}`
                : 'Awaiting personal decision'}
            </li>
          );
        })}
      </ul>
      <div>
        Reviewed proposal digest:{' '}
        <code style={{ overflowWrap: 'anywhere' }}>{proposal.contentDigestSha256}</code>
      </div>
      <ul aria-label="Proposal evidence">
        {proposal.request.evidence.map((evidence, index) => (
          <li key={`${evidence.reference}-${index}`} style={{ overflowWrap: 'anywhere' }}>
            {evidence.reference} · <code>{evidence.digestSha256}</code> · {evidence.observedAt}
          </li>
        ))}
      </ul>
      {actions?.votes?.[proposal.id] &&
      proposal.boardMembers.some((member) => member.personId === actions.personId) ? (
        <NcrVoteForm
          action={actions.votes[proposal.id]!}
          scope={{
            organizationId: ncr.organizationId,
            personId: actions.personId ?? '',
            sessionId: actions.sessionId ?? '',
            ncrId: ncr.id,
            command: 'vote',
            target: `${proposal.id}:${proposal.contentDigestSha256}`,
          }}
          disabled={
            proposal.status !== 'PENDING' ||
            proposal.votes.some((vote) => vote.personId === actions.personId)
          }
        />
      ) : null}
    </section>
  ));
}

function NcrVoteForm({
  action,
  disabled,
  scope,
}: {
  readonly action: FormAction;
  readonly disabled: boolean;
  readonly scope: NcrReviewScope;
}) {
  const [state, formAction, pending] = useNcrReviewAction(action, scope, VOTE_REVIEW_FIELDS);
  const [rationale, setRationale] = useState('');
  return (
    <form action={formAction} style={{ display: 'grid', gap: 5 }}>
      <input type="hidden" name="idempotencyKey" value="" readOnly />
      <label>
        Your review rationale
        <input
          name="rationale"
          aria-label="Your review rationale"
          required
          disabled={disabled}
          value={rationale}
          onChange={(event) => setRationale(event.currentTarget.value)}
        />
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          name="vote"
          value="APPROVE"
          type="submit"
          disabled={pending || disabled}
          className="fo-btn fo-btn-primary"
        >
          Approve disposition
        </button>
        <button
          name="vote"
          value="REJECT"
          type="submit"
          disabled={pending || disabled}
          className="fo-btn fo-btn-secondary"
        >
          Reject disposition
        </button>
      </div>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrDispositionOperationForm({
  action,
  kind,
}: {
  readonly action: FormAction;
  readonly kind: 'REWORK' | 'REPAIR';
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form
      action={formAction}
      style={{
        border: '1px solid var(--color-accent-300)',
        padding: 8,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 6,
        alignItems: 'center',
      }}
    >
      <strong style={{ fontSize: 11 }}>{kind} path</strong>
      <span style={{ fontSize: 11 }}>
        append operation and re-buyoff; completed history is never overwritten
      </span>
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : `Append ${kind}`}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrTransitionForm({
  action,
  label,
}: {
  readonly action: FormAction;
  readonly label: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form
      action={formAction}
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 5,
        minWidth: 0,
      }}
    >
      <input
        name="rationale"
        aria-label={`${label} rationale`}
        placeholder="authority rationale"
        style={{ minWidth: 0, maxWidth: '100%' }}
      />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : label}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function NcrCloseForm({ action }: { readonly action: FormAction }) {
  const [state, formAction, pending] = useActionState(action, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <form
      action={formAction}
      style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}
    >
      <input
        name="waiverReason"
        aria-label="Closure waiver reason"
        placeholder="waiver reason (or work item)"
      />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-primary">
        {pending ? '…' : 'Close NCR'}
      </button>
      <StatusMessage state={state} />
    </form>
  );
}

function GenealogyPanel({
  genealogy,
  action,
  tourScenario,
}: {
  readonly genealogy: GenealogyModel | null;
  readonly action: FormAction | null;
  readonly tourScenario: boolean;
}) {
  const [state, formAction, pending] = useActionState(action ?? unavailableAction, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  if (!genealogy)
    return (
      <Panel>
        <PanelHeader title="GENEALOGY" />
        <div style={{ padding: 14, fontSize: 12 }}>
          Genealogy read is unavailable; no lineage is inferred.
        </div>
      </Panel>
    );
  return (
    <Panel
      tourTarget={tourScenario ? 'traveler.genealogy' : undefined}
      tourState={
        tourScenario && genealogy.identities.length >= 2 && genealogy.edges.length > 0
          ? 'SYNTHETIC_AS_BUILT_READY'
          : undefined
      }
    >
      <PanelHeader
        title="GENEALOGY · QUALITY TRACEABILITY"
        meta={`${genealogy.identities.length} identities · ${genealogy.edges.length} append-only edges`}
      />
      <div style={{ padding: 11, display: 'grid', gap: 9 }}>
        <div style={{ fontSize: 11.5, lineHeight: 1.45 }}>
          MES5 lineage is not ERP inventory mutation. Every displayed edge carries{' '}
          <strong>ERP decrement = false</strong> and its source digest.
        </div>
        <div style={{ display: 'grid', gap: 5 }}>
          {genealogy.identities.map((identity) => (
            <div
              key={identity.id}
              className="mes6-genealogy-row"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
                fontSize: 10.5,
              }}
            >
              <span style={{ flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{identity.displayId}</strong>
                <span style={{ display: 'block', font: '400 8.5px var(--mono)' }}>
                  {identity.identityKind} · {identity.id}
                </span>
              </span>
              <StateChip label={identity.status} tone={toneForState(identity.status)} size="sm" />
              <span>
                {identity.remainingQuantity} {identity.quantityUnit} remaining
              </span>
              <span>{identity.markingKnown ? 'MARKING KNOWN' : 'MARKING UNKNOWN'}</span>
            </div>
          ))}
        </div>
        <div
          style={{
            borderTop: '1px solid var(--color-divider)',
            paddingTop: 8,
            display: 'grid',
            gap: 4,
          }}
        >
          {genealogy.edges.map((edge) => (
            <div key={edge.id} style={{ fontSize: 10.5 }}>
              <strong>{edge.edgeType}</strong> · {edge.quantity} {edge.quantityUnit} ·{' '}
              {edge.ancestorIdentityId ?? 'issue'} → {edge.descendantIdentityId ?? 'terminal'}
              <span
                style={{ display: 'block', font: '400 8.5px var(--mono)', wordBreak: 'break-all' }}
              >
                source {edge.sourceDigestSha256} · ERP decrement false
              </span>
            </div>
          ))}
        </div>
        {action && genealogy.identities.length ? (
          <form
            action={formAction}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 5,
            }}
          >
            <select
              name="ancestorIdentityId"
              aria-label="Genealogy ancestor identity"
              defaultValue={genealogy.identities[0]?.id}
              style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%' }}
            >
              {genealogy.identities.map((identity) => (
                <option key={identity.id} value={identity.id}>
                  {identity.displayId}
                </option>
              ))}
            </select>
            <input
              name="quantity"
              aria-label="Genealogy quantity"
              placeholder="quantity"
              style={{ width: 90, minWidth: 0, maxWidth: '100%' }}
              required
            />
            <input
              name="quantityUnit"
              aria-label="Genealogy unit"
              defaultValue="g"
              style={{ width: 65, minWidth: 0, maxWidth: '100%' }}
            />
            <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
              {pending ? '…' : 'Append consume edge'}
            </button>
          </form>
        ) : null}
        <StatusMessage state={state} />
      </div>
    </Panel>
  );
}

function AcceptancePanel({
  instanceId,
  acceptance,
  latestArtifact,
  actions,
  tourScenario,
}: {
  readonly instanceId: string;
  readonly acceptance: AcceptanceGate | null;
  readonly latestArtifact: ArtifactModel | null;
  readonly actions: { readonly evaluateAcceptance: FormAction; readonly exportAsBuilt: FormAction };
  readonly tourScenario: boolean;
}) {
  const [evaluateState, evaluateAction, evaluatePending] = useActionState(
    actions.evaluateAcceptance,
    { status: 'idle', message: '' } satisfies MesActionState,
  );
  const [exportState, exportAction, exportPending] = useActionState(actions.exportAsBuilt, {
    status: 'idle',
    message: '',
  } satisfies MesActionState);
  return (
    <Panel
      tourTarget={tourScenario ? 'traveler.as-built' : undefined}
      tourState={
        tourScenario &&
        acceptance?.accepted === true &&
        latestArtifact?.manifest.acceptance.accepted
          ? 'SYNTHETIC_AS_BUILT_READY'
          : undefined
      }
    >
      <PanelHeader title="NCR GATE · AS-BUILT" meta="deterministic, cutoff-bound" />
      <div style={{ padding: 11, display: 'grid', gap: 9 }}>
        {acceptance ? (
          <div
            style={{
              border: `1px solid ${acceptance.accepted ? 'rgba(33,133,87,.45)' : 'rgba(194,59,59,.45)'}`,
              padding: 9,
              background: acceptance.accepted ? 'rgba(33,133,87,.06)' : 'rgba(194,59,59,.04)',
            }}
          >
            <StateChip
              label={acceptance.accepted ? 'ACCEPTED' : 'BLOCKED'}
              tone={acceptance.accepted ? 'ok' : 'danger'}
            />
            <div style={{ marginTop: 6, fontSize: 11.5, lineHeight: 1.45 }}>
              {acceptance.accepted
                ? 'No NCR gate is open for this traveler.'
                : `${acceptance.code} · ${acceptance.message}`}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 11.5 }}>
            NCR gate read unavailable; acceptance readiness is not claimed.
          </div>
        )}
        <form action={evaluateAction}>
          <button type="submit" disabled={evaluatePending} className="fo-btn fo-btn-secondary">
            {evaluatePending ? 'Evaluating…' : 'Evaluate MES5 acceptance'}
          </button>
          <StatusMessage state={evaluateState} />
        </form>
        <div style={{ borderTop: '1px solid var(--color-divider)', paddingTop: 8 }}>
          <strong style={{ fontSize: 11 }}>Issued artifact</strong>
          {latestArtifact ? (
            <div style={{ marginTop: 5, fontSize: 10.5, lineHeight: 1.5 }}>
              <span style={{ display: 'block' }}>cutoff · {latestArtifact.cutoff}</span>
              <code style={{ display: 'block', wordBreak: 'break-all' }}>
                {latestArtifact.contentSha256}
              </code>
              <span style={{ display: 'block' }}>
                {latestArtifact.manifest.sourceRecords.length} immutable source records ·{' '}
                {latestArtifact.manifest.acceptance.accepted
                  ? 'accepted at issue'
                  : 'blocked at issue'}
              </span>
              <Link
                href={`/api/mes/as-built/artifacts/${encodeURIComponent(latestArtifact.id)}`}
                className="fo-link"
                style={{ display: 'inline-block', marginTop: 5 }}
              >
                DOWNLOAD EXACT ISSUED JSON
              </Link>
            </div>
          ) : (
            <div style={{ marginTop: 5, fontSize: 11 }}>
              No issued as-built artifact is visible. Export remains server-gated.
            </div>
          )}
        </div>
        <form action={exportAction}>
          <button type="submit" disabled={exportPending} className="fo-btn fo-btn-primary">
            {exportPending ? 'Issuing…' : 'Issue immutable as-built'}
          </button>
          <StatusMessage state={exportState} />
        </form>
        <span
          style={{
            font: '400 8.5px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
            wordBreak: 'break-all',
          }}
        >
          traveler {instanceId} · later events create impact; they never rewrite this issued
          artifact
        </span>
      </div>
    </Panel>
  );
}

function CompetencyStatusPanel({ preview }: { readonly preview: CompetencyPreviewModel | null }) {
  const statusLabel = !preview
    ? 'NO OPERATION'
    : !preview.available
      ? 'UNAVAILABLE'
      : preview.authorized
        ? 'AUTHORIZED'
        : 'BLOCKED';
  const statusTone =
    !preview || !preview.available
      ? toneForState('PLANNED')
      : preview.authorized
        ? toneForState('COMPLETE')
        : toneForState('HELD');

  return (
    <Panel>
      <PanelHeader title="COMPETENCY STATUS" meta="MES2 TRN-03 authorize preview · read-only" />
      <div style={{ padding: 11, display: 'grid', gap: 8, fontSize: 11.5, lineHeight: 1.45 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <StateChip label={statusLabel} tone={statusTone} />
          <Link
            href="/competency"
            style={{ font: '600 10px var(--mono)', color: 'var(--color-accent-800)' }}
          >
            Open competency matrix
          </Link>
        </div>
        {!preview ? (
          <div>Select an operation to preview execution-start competency authorization.</div>
        ) : (
          <>
            <div>
              <strong style={{ font: '600 10px var(--mono)' }}>{preview.operationDisplayId}</strong>
              {' · '}
              {humanize(preview.operationKind)} · {preview.purpose}
            </div>
            <div>Operator under review: {preview.personDisplayName}</div>
            {!preview.available ? (
              <div>
                Competency authorize preview is unavailable. Start and buyoff still fail closed on
                the server; this panel does not invent an authorized state.
              </div>
            ) : preview.authorized ? (
              <div>
                Preview authorized for this person and operation. Execution still re-evaluates
                TRN-03 at the governed start/buyoff boundary.
              </div>
            ) : (
              <div>
                <span style={{ font: '600 10px var(--mono)', color: 'var(--warn-text)' }}>
                  BLOCKED
                  {preview.refusalCode ? ` · ${preview.refusalCode}` : ''}
                </span>
                <div style={{ marginTop: 4 }}>
                  {preview.refusalMessage ??
                    'Competency requirements are not satisfied for this authorization preview.'}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

function ReadOnlyEvidence({ selected }: { readonly selected: OperationModel | null }) {
  const operation = selected?.execution?.operation;
  return (
    <Panel>
      <PanelHeader title="RESOURCE / ADAPTER EVIDENCE" meta="read-only observations" />
      <div style={{ padding: 11, display: 'grid', gap: 7, fontSize: 11 }}>
        <EvidenceLine label="Equipment" value={operation?.equipment} />
        <EvidenceLine label="Workholding / fixture" value={operation?.fixture} />
        <EvidenceLine label="Instrument" value={operation?.metrology} />
        <EvidenceLine label="Process baseline" value={operation?.processBaseline} />
        <div
          style={{ borderTop: '1px solid var(--color-divider)', paddingTop: 7, lineHeight: 1.45 }}
        >
          Epicor and SprayManager are adapter observations only. This MES6 surface contains no
          client-side ERP write path and no production/equipment command path.
        </div>
      </div>
    </Panel>
  );
}

function EvidenceLine({ label, value }: { readonly label: string; readonly value: unknown }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '120px minmax(0,1fr)',
        gap: 8,
        alignItems: 'start',
      }}
    >
      <span style={{ color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
        {label}
      </span>
      <code style={{ fontSize: 9.5, wordBreak: 'break-all' }}>
        {value == null ? 'NOT RECORDED' : JSON.stringify(value)}
      </code>
    </div>
  );
}

function InfoBlock({
  label,
  children,
  tourTarget,
  tourState,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly tourTarget?: string | undefined;
  readonly tourState?: string | undefined;
}) {
  return (
    <div
      data-forgeops-tour={tourTarget}
      data-forgeops-tour-scenario={tourState === undefined ? undefined : TOUR_SCENARIO_ID}
      data-forgeops-tour-state={tourState}
      style={{
        border: '1px solid color-mix(in srgb, var(--color-text) 9%, transparent)',
        padding: 9,
        minWidth: 0,
      }}
    >
      <div
        style={{
          font: '600 8.5px var(--mono)',
          letterSpacing: '.1em',
          color: 'color-mix(in srgb, var(--color-text) 53%, transparent)',
          marginBottom: 6,
        }}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

function Gate({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div style={{ border: '1px solid var(--color-divider)', padding: 7 }}>
      <span
        style={{
          display: 'block',
          font: '600 8px var(--mono)',
          color: 'color-mix(in srgb, var(--color-text) 52%, transparent)',
        }}
      >
        {label}
      </span>
      <StateChip label={value} tone={toneForState(value)} size="sm" />
    </div>
  );
}

function StatusMessage({ state }: { readonly state: MesActionState }) {
  if (state.status === 'idle') return null;
  return (
    <span
      role={state.status === 'error' ? 'alert' : 'status'}
      style={{
        display: 'block',
        marginTop: 5,
        font: '400 9px var(--mono)',
        color: state.status === 'error' ? 'var(--danger-text)' : 'var(--ok-text)',
        maxWidth: 520,
      }}
    >
      {state.status === 'error' && state.code ? `${state.code} · ` : ''}
      {state.message}
    </span>
  );
}

function StatusNote({ stateKey }: { readonly stateKey: string }) {
  return (
    <div
      style={{
        border: '1px solid var(--color-divider)',
        padding: '7px 9px',
        fontSize: 10.5,
        lineHeight: 1.45,
      }}
    >
      Displayed state is a read projection for <strong>{stateKey}</strong>. Each command submits
      through a server action, re-reads the current record, checks the pinned revision and tenant
      scope, and records an idempotent governed event.
    </div>
  );
}

function humanize(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

async function unavailableAction(): Promise<MesActionState> {
  return {
    status: 'error',
    message: 'This command is unavailable because the required live record was not read.',
    code: 'READ_UNAVAILABLE',
  };
}
