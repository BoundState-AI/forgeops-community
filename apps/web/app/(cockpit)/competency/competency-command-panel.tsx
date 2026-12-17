// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** Client command surface for controlled MES2 competency workflows. */

'use client';

import { useActionState, type CSSProperties, type ReactNode } from 'react';

import {
  attainQualificationAction,
  authorizeCompetencyAction,
  createCertificationAction,
  createDelegationAction,
  createSkillAction,
  recordEligibilityAction,
  type Mes2CompetencyActionState,
} from './actions';

const initialState: Mes2CompetencyActionState = { status: 'idle', message: '' };
const inputStyle: CSSProperties = {
  width: '100%',
  minHeight: 32,
  border: '1px solid var(--line)',
  background: 'var(--surface-raised)',
  color: 'var(--text)',
  padding: '6px 8px',
  font: '500 11px var(--mono)',
};
const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: 10,
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 4, font: '600 9px var(--mono)' }}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function Submit({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      style={{
        minHeight: 32,
        border: '1px solid var(--color-accent-700)',
        background: 'var(--color-accent-700)',
        color: 'white',
        padding: '6px 12px',
        font: '700 10px var(--mono)',
        cursor: pending ? 'wait' : 'pointer',
      }}
    >
      {pending ? 'RECORDING…' : children}
    </button>
  );
}

function Result({ state }: { state: Mes2CompetencyActionState }) {
  if (state.status === 'idle') return null;
  return (
    <p
      role={state.status === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      style={{
        margin: '8px 0 0',
        color: state.status === 'error' ? 'var(--danger-text)' : 'var(--success-text)',
        font: '600 10px var(--mono)',
      }}
    >
      {state.code ? `${state.code}: ` : ''}
      {state.message}
    </p>
  );
}

function Workflow({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <details style={{ borderTop: '1px solid var(--line)', padding: '10px 12px' }}>
      <summary style={{ cursor: 'pointer', font: '700 10px var(--mono)' }}>
        {title} · <span style={{ fontWeight: 500 }}>{summary}</span>
      </summary>
      <div style={{ paddingTop: 10 }}>{children}</div>
    </details>
  );
}

function CreateSkillForm() {
  const [state, action, pending] = useActionState(createSkillAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <Field label="DISPLAY ID">
        <input name="displayId" required maxLength={80} style={inputStyle} />
      </Field>
      <Field label="NAME">
        <input name="name" required maxLength={160} style={inputStyle} />
      </Field>
      <Field label="DESCRIPTION">
        <input name="description" required maxLength={1000} style={inputStyle} />
      </Field>
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>CREATE SKILL</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

function CreateCertificationForm() {
  const [state, action, pending] = useActionState(createCertificationAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <Field label="DISPLAY ID">
        <input name="displayId" required maxLength={80} style={inputStyle} />
      </Field>
      <Field label="NAME">
        <input name="name" required maxLength={160} style={inputStyle} />
      </Field>
      <Field label="ISSUING BODY">
        <input name="issuingBody" required maxLength={160} style={inputStyle} />
      </Field>
      <Field label="DESCRIPTION">
        <input name="description" required maxLength={1000} style={inputStyle} />
      </Field>
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>CREATE CERTIFICATION</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

function AttainQualificationForm({ projectId }: { readonly projectId: string }) {
  const [state, action, pending] = useActionState(attainQualificationAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <input type="hidden" name="projectId" value={projectId} />
      <Field label="PERSON UUID">
        <input name="personId" required style={inputStyle} />
      </Field>
      <Field label="SCOPE REVISION UUID">
        <input name="scopeRevisionId" required style={inputStyle} />
      </Field>
      <Field label="SKILL UUID (OPTIONAL)">
        <input name="skillId" style={inputStyle} />
      </Field>
      <Field label="CERTIFICATION UUID (OPTIONAL)">
        <input name="certificationId" style={inputStyle} />
      </Field>
      <Field label="EFFECTIVE AT">
        <input name="effectiveAt" required type="datetime-local" style={inputStyle} />
      </Field>
      <Field label="EXPIRES AT (OPTIONAL)">
        <input name="expiresAt" type="datetime-local" style={inputStyle} />
      </Field>
      <input type="hidden" name="evidenceRequired" value="true" />
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>ATTAIN QUALIFICATION</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

function DelegationForm({ projectId }: { readonly projectId: string }) {
  const [state, action, pending] = useActionState(createDelegationAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <input type="hidden" name="projectId" value={projectId} />
      <Field label="PRINCIPAL PERSON UUID">
        <input name="principalPersonId" required style={inputStyle} />
      </Field>
      <Field label="DEPUTY PERSON UUID">
        <input name="deputyPersonId" required style={inputStyle} />
      </Field>
      <Field label="SCOPE REVISION UUID">
        <input name="scopeRevisionId" required style={inputStyle} />
      </Field>
      <Field label="EXPIRES AT">
        <input name="expiresAt" required type="datetime-local" style={inputStyle} />
      </Field>
      <Field label="RATIONALE">
        <input name="rationale" required maxLength={2000} style={inputStyle} />
      </Field>
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>CREATE DELEGATION</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

function EligibilityForm({ projectId }: { readonly projectId: string }) {
  const [state, action, pending] = useActionState(recordEligibilityAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <input type="hidden" name="projectId" value={projectId} />
      <Field label="PERSON UUID">
        <input name="personId" required style={inputStyle} />
      </Field>
      <Field label="TRAVELER REVISION OPERATION UUID">
        <input name="travelerRevisionOperationId" required style={inputStyle} />
      </Field>
      <Field label="REQUIREMENT UUID">
        <input name="requirementId" required style={inputStyle} />
      </Field>
      <Field label="ACTING FOR PERSON UUID (OPTIONAL)">
        <input name="actingAsDeputyForPersonId" style={inputStyle} />
      </Field>
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>RECORD ELIGIBILITY</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

function AuthorizationForm({ projectId }: { readonly projectId: string }) {
  const [state, action, pending] = useActionState(authorizeCompetencyAction, initialState);
  return (
    <form action={action} style={gridStyle}>
      <input type="hidden" name="projectId" value={projectId} />
      <Field label="PERSON UUID">
        <input name="personId" required style={inputStyle} />
      </Field>
      <Field label="PURPOSE">
        <select name="purpose" defaultValue="ASSIGNMENT_PREVIEW" style={inputStyle}>
          <option value="ASSIGNMENT_PREVIEW">ASSIGNMENT_PREVIEW</option>
          <option value="EXECUTION_START">EXECUTION_START</option>
          <option value="BUYOFF">BUYOFF</option>
        </select>
      </Field>
      <Field label="OPERATION KIND">
        <select name="operationKind" defaultValue="COLD_SPRAY" style={inputStyle}>
          <option value="COLD_SPRAY">COLD_SPRAY</option>
          <option value="INSPECTION">INSPECTION</option>
          <option value="KITTING">KITTING</option>
        </select>
      </Field>
      <Field label="TRAVELER REVISION OPERATION UUID">
        <input name="travelerRevisionOperationId" required style={inputStyle} />
      </Field>
      <Field label="BUYOFF ROLE (BUYOFF ONLY)">
        <select name="buyoffRole" defaultValue="" style={inputStyle}>
          <option value="">NONE</option>
          <option value="OPERATOR">OPERATOR</option>
          <option value="INSPECTOR">INSPECTOR</option>
          <option value="QUALITY">QUALITY</option>
        </select>
      </Field>
      <Field label="ACTING FOR PERSON UUID (OPTIONAL)">
        <input name="actingAsDeputyForPersonId" style={inputStyle} />
      </Field>
      <div style={{ alignSelf: 'end' }}>
        <Submit pending={pending}>PREVIEW AUTHORIZATION</Submit>
        <Result state={state} />
      </div>
    </form>
  );
}

export function CompetencyCommandPanel({
  projectId,
  projectLabel,
}: {
  readonly projectId: string;
  readonly projectLabel: string;
}) {
  return (
    <section
      aria-labelledby="mes2-command-panel-heading"
      style={{ border: '1px solid var(--line)', marginBottom: 14 }}
    >
      <div style={{ padding: '10px 12px' }}>
        <h2 id="mes2-command-panel-heading" style={{ margin: 0, font: '700 11px var(--mono)' }}>
          CONTROLLED COMPETENCY COMMANDS
        </h2>
        <p style={{ margin: '4px 0 0', fontSize: 12 }}>
          Commands target {projectLabel} ({projectId}) and are policy-checked, tenant-scoped,
          idempotent, and atomically audited by the API.
        </p>
      </div>
      <Workflow title="CATALOG · SKILL" summary="create an immutable skill master">
        <CreateSkillForm />
      </Workflow>
      <Workflow title="CATALOG · CERTIFICATION" summary="create an immutable certification master">
        <CreateCertificationForm />
      </Workflow>
      <Workflow title="QUALIFICATION" summary="attain a scoped person qualification">
        <AttainQualificationForm projectId={projectId} />
      </Workflow>
      <Workflow title="DEPUTY" summary="record a bounded deputy delegation">
        <DelegationForm projectId={projectId} />
      </Workflow>
      <Workflow title="ASSIGNMENT" summary="persist an eligibility snapshot">
        <EligibilityForm projectId={projectId} />
      </Workflow>
      <Workflow title="AUTHORIZATION" summary="preview the fail-closed boundary decision">
        <AuthorizationForm projectId={projectId} />
      </Workflow>
    </section>
  );
}
