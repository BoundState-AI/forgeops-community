// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { ApplicationCaseDetail } from '@forgeops/shared';

import {
  createDispositionAction,
  createGapCommandAction,
  evaluateG0Action,
  exportFeasibilityAction,
  freezeApplicationCaseAction,
  updateApplicationCaseAction,
  type ProcessAssuranceActionState,
} from '../../actions';

const initialState: ProcessAssuranceActionState = {};
const fieldClass = 'w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Working…' : label}
    </button>
  );
}

function ErrorText({ state }: { state: ProcessAssuranceActionState }) {
  return state.error ? <p className="m-0 text-sm text-danger">{state.error}</p> : null;
}

export function CaseWorkbench({ detail }: { detail: ApplicationCaseDetail }) {
  const [editState, editAction] = useActionState(updateApplicationCaseAction, initialState);
  const [freezeState, freezeAction] = useActionState(freezeApplicationCaseAction, initialState);
  const [g0State, g0Action] = useActionState(evaluateG0Action, initialState);
  const [dispositionState, dispositionAction] = useActionState(
    createDispositionAction,
    initialState,
  );
  const [gapState, gapAction] = useActionState(createGapCommandAction, initialState);
  const [exportState, exportAction] = useActionState(exportFeasibilityAction, initialState);
  const currentDisposition =
    detail.authorityStrip.validity === 'VALID'
      ? detail.dispositions.find(
          (disposition) =>
            disposition.validity === 'VALID' && disposition.caseRevision === detail.revision,
        )
      : undefined;

  return (
    <div className="grid gap-8">
      {detail.state === 'DRAFT' ? (
        <section className="grid gap-3 rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Edit draft intake</h2>
          <form action={editAction} className="grid gap-3">
            <input name="projectId" type="hidden" value={detail.projectId} />
            <input name="pilotId" type="hidden" value={detail.pilotId} />
            <input name="caseId" type="hidden" value={detail.id} />
            <input name="expectedRevision" type="hidden" value={detail.revision} />
            <label className="grid gap-1 text-sm">
              Display key
              <input className={fieldClass} defaultValue={detail.displayKey} name="displayKey" />
            </label>
            <label className="grid gap-1 text-sm">
              Function
              <textarea className={fieldClass} defaultValue={detail.function} name="function" />
            </label>
            <label className="grid gap-1 text-sm">
              Criticality
              <select className={fieldClass} defaultValue={detail.criticality} name="criticality">
                <option value="UNCLASSIFIED">UNCLASSIFIED (fails closed)</option>
                <option value="DEVELOPMENT">DEVELOPMENT</option>
                <option value="PRODUCTION_INTENT">PRODUCTION_INTENT</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Substrate
              <input className={fieldClass} defaultValue={detail.substrate} name="substrate" />
            </label>
            <label className="grid gap-1 text-sm">
              Substrate condition
              <input
                className={fieldClass}
                defaultValue={detail.substrateCondition}
                name="substrateCondition"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Geometry / access
              <input
                className={fieldClass}
                defaultValue={detail.geometryAccess}
                name="geometryAccess"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Environment
              <input className={fieldClass} defaultValue={detail.environment} name="environment" />
            </label>
            <label className="grid gap-1 text-sm">
              Required properties
              <textarea
                className={fieldClass}
                defaultValue={detail.requiredProperties}
                name="requiredProperties"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Finishing / inspection
              <textarea
                className={fieldClass}
                defaultValue={detail.finishingInspection}
                name="finishingInspection"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Assumptions JSON
              <textarea
                className={fieldClass}
                defaultValue={JSON.stringify(detail.assumptions, null, 2)}
                name="assumptionsJson"
                rows={4}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Analogues JSON
              <textarea
                className={fieldClass}
                defaultValue={JSON.stringify(detail.analogues, null, 2)}
                name="analoguesJson"
                rows={4}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Released requirements baseline revision id
              <input
                className={fieldClass}
                defaultValue={detail.requirementsBaselineRevisionId}
                name="requirementsBaselineRevisionId"
              />
            </label>
            <ErrorText state={editState} />
            <Submit label="Save draft" />
          </form>
          <form action={freezeAction} className="grid gap-3">
            <input name="projectId" type="hidden" value={detail.projectId} />
            <input name="pilotId" type="hidden" value={detail.pilotId} />
            <input name="caseId" type="hidden" value={detail.id} />
            <input name="expectedRevision" type="hidden" value={detail.revision} />
            <ErrorText state={freezeState} />
            <Submit label="Freeze revision" />
          </form>
        </section>
      ) : null}

      {detail.state === 'FROZEN' ? (
        <section className="grid gap-4 rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">G0 and disposition</h2>
          <form action={g0Action} className="grid gap-3">
            <input name="projectId" type="hidden" value={detail.projectId} />
            <input name="pilotId" type="hidden" value={detail.pilotId} />
            <input name="caseId" type="hidden" value={detail.id} />
            <input name="expectedRevision" type="hidden" value={detail.revision} />
            <label className="grid gap-1 text-sm">
              Requested disposition for G0
              <select
                className={fieldClass}
                defaultValue="DEVELOPMENT_REQUIRED"
                name="requestedDisposition"
              >
                <option value="DEVELOPMENT_REQUIRED">DEVELOPMENT_REQUIRED</option>
                <option value="UNSUPPORTED">UNSUPPORTED</option>
                <option value="FEASIBLE">FEASIBLE</option>
                <option value="NONE">NONE</option>
              </select>
            </label>
            <ErrorText state={g0State} />
            <Submit label="Evaluate G0" />
          </form>
          <form action={dispositionAction} className="grid gap-3">
            <input name="projectId" type="hidden" value={detail.projectId} />
            <input name="pilotId" type="hidden" value={detail.pilotId} />
            <input name="caseId" type="hidden" value={detail.id} />
            <input name="expectedRevision" type="hidden" value={detail.revision} />
            <input name="gateEvaluationId" type="hidden" value={detail.latestEvaluationId ?? ''} />
            <label className="grid gap-1 text-sm">
              Outcome
              <select className={fieldClass} defaultValue="DEVELOPMENT_REQUIRED" name="outcome">
                <option value="DEVELOPMENT_REQUIRED">DEVELOPMENT_REQUIRED</option>
                <option value="UNSUPPORTED">UNSUPPORTED</option>
                <option value="FEASIBLE">FEASIBLE</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Claims JSON (inferred must be false)
              <textarea className={fieldClass} defaultValue="[]" name="claimsJson" rows={3} />
            </label>
            <label className="grid gap-1 text-sm">
              Limits JSON (no inferred values)
              <textarea className={fieldClass} defaultValue="[]" name="limitsJson" rows={3} />
            </label>
            <ErrorText state={dispositionState} />
            <Submit label="Record disposition" />
          </form>
          <form action={gapAction} className="grid gap-3">
            <input name="projectId" type="hidden" value={detail.projectId} />
            <input name="pilotId" type="hidden" value={detail.pilotId} />
            <input name="caseId" type="hidden" value={detail.id} />
            <input name="expectedRevision" type="hidden" value={detail.revision} />
            <label className="grid gap-1 text-sm">
              Human gap code
              <input className={fieldClass} name="code" />
            </label>
            <label className="grid gap-1 text-sm">
              Message
              <textarea className={fieldClass} name="message" />
            </label>
            <label className="grid gap-1 text-sm">
              Owner seat
              <select className={fieldClass} defaultValue="APPLICATION" name="ownerSeat">
                <option value="TECHNICAL">TECHNICAL</option>
                <option value="MATERIALS">MATERIALS</option>
                <option value="PROCESS">PROCESS</option>
                <option value="QUALITY">QUALITY</option>
                <option value="SAFETY">SAFETY</option>
                <option value="APPLICATION">APPLICATION</option>
              </select>
            </label>
            <ErrorText state={gapState} />
            <Submit label="Create governed gap" />
          </form>
          {currentDisposition ? (
            <form action={exportAction} className="grid gap-3">
              <input name="projectId" type="hidden" value={detail.projectId} />
              <input name="pilotId" type="hidden" value={detail.pilotId} />
              <input name="caseId" type="hidden" value={detail.id} />
              <input name="expectedRevision" type="hidden" value={detail.revision} />
              <input name="dispositionId" type="hidden" value={currentDisposition.id} />
              <ErrorText state={exportState} />
              <Submit label="Issue feasibility export" />
            </form>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
