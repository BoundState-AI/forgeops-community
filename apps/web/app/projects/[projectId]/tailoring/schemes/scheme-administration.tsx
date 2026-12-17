// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import type { TailoringCodeDefinition, TailoringSchemeAdministration } from '@forgeops/shared';

import {
  activateTailoringSchemeAction,
  createTailoringSchemeAction,
  type SchemeActivateActionState,
  type SchemeCreateActionState,
} from './actions';

interface SchemeAdministrationProps {
  projectId: string;
  schemes: TailoringSchemeAdministration[];
}

interface CodeDraft extends TailoringCodeDefinition {
  key: number;
}

const field =
  'w-full rounded-md border border-line bg-background px-3 py-2 text-sm outline-none focus:border-accent';
const label = 'mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-muted';

const initialCreateState: SchemeCreateActionState = {};
const initialActivateState: SchemeActivateActionState = {};

function blankCode(key: number): CodeDraft {
  return {
    key,
    id: '',
    label: '',
    definition: '',
    requiresRationale: true,
    requiresEvidence: false,
    countsAsGap: false,
    requiresExternalAcceptance: false,
    isTerminal: false,
  };
}

function semantics(code: TailoringCodeDefinition): string[] {
  const labels: string[] = [];

  if (code.requiresRationale) {
    labels.push('rationale required');
  }
  if (code.requiresEvidence) {
    labels.push('evidence required');
  }
  if (code.countsAsGap) {
    labels.push('creates gap');
  }
  if (code.requiresExternalAcceptance) {
    labels.push('external acceptance required');
  }
  if (code.isTerminal) {
    labels.push('terminal');
  }

  return labels;
}

/**
 * The client component is deliberately limited to editing the proposed scheme
 * document. Creation and activation remain authenticated server actions, and
 * all identifiers are validated there before an API path is constructed.
 */
export function SchemeAdministration({ projectId, schemes }: SchemeAdministrationProps) {
  return (
    <section className="grid gap-6 py-8 lg:grid-cols-[minmax(0,1fr)_25rem]">
      <SchemeList projectId={projectId} schemes={schemes} />
      <SchemeCreationForm projectId={projectId} />
    </section>
  );
}

function SchemeList({ projectId, schemes }: SchemeAdministrationProps) {
  return (
    <section aria-label="Tailoring schemes" className="grid content-start gap-4">
      {schemes.length === 0 ? (
        <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
          No tailoring scheme exists yet. Create the first vocabulary before assessing requirements.
        </p>
      ) : null}

      {schemes.map((scheme) => (
        <article className="rounded-md border border-line bg-surface" key={scheme.id}>
          <div className="flex flex-col gap-4 border-b border-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-xl font-semibold">{scheme.name}</h2>
                {scheme.isActive ? (
                  <span className="rounded-full bg-accent-soft px-2 py-1 font-mono text-[0.65rem] uppercase tracking-[0.12em] text-accent">
                    Active
                  </span>
                ) : null}
              </div>
              <p className="mb-0 mt-2 text-sm leading-6 text-muted">
                {scheme.description ?? 'No description recorded.'}
              </p>
              <p className="mb-0 mt-3 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                Created {scheme.createdAt.slice(0, 10)} · {scheme.codes.length} code
                {scheme.codes.length === 1 ? '' : 's'}
              </p>
            </div>
            <ActivateSchemeForm
              active={scheme.isActive}
              projectId={projectId}
              tailoringSchemeId={scheme.id}
            />
          </div>

          <ul className="m-0 grid list-none gap-px bg-line p-px sm:grid-cols-2">
            {scheme.codes.map((code) => {
              const codeSemantics = semantics(code);

              return (
                <li className="bg-surface px-4 py-4" key={code.id}>
                  <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-accent">
                    {code.id}
                  </p>
                  <h3 className="mb-0 mt-2 text-sm font-semibold">{code.label}</h3>
                  <p className="mb-0 mt-2 whitespace-pre-wrap text-sm leading-5 text-muted">
                    {code.definition}
                  </p>
                  <p className="mb-0 mt-3 font-mono text-[0.62rem] uppercase tracking-[0.11em] text-muted">
                    {codeSemantics.length > 0
                      ? codeSemantics.join(' · ')
                      : 'No additional semantics'}
                  </p>
                </li>
              );
            })}
          </ul>
        </article>
      ))}
    </section>
  );
}

function ActivateSchemeForm({
  active,
  projectId,
  tailoringSchemeId,
}: {
  active: boolean;
  projectId: string;
  tailoringSchemeId: string;
}) {
  const [state, action, pending] = useActionState(
    activateTailoringSchemeAction,
    initialActivateState,
  );

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="tailoringSchemeId" type="hidden" value={tailoringSchemeId} />
      <button
        className="rounded-md border border-line px-3 py-2 text-sm font-semibold text-accent hover:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        disabled={active || pending}
        type="submit"
      >
        {active ? 'Active scheme' : pending ? 'Activating…' : 'Make active'}
      </button>
      {state.activatedSchemeId === tailoringSchemeId ? (
        <p className="m-0 text-sm text-accent" role="status">
          Scheme activated.
        </p>
      ) : null}
      {state.error ? (
        <p className="m-0 text-sm text-warning" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

function SchemeCreationForm({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState(createTailoringSchemeAction, initialCreateState);

  return (
    <SchemeCreationFields
      formAction={action}
      key={state.createdSchemeId ?? 'new'}
      pending={pending}
      projectId={projectId}
      state={state}
    />
  );
}

function SchemeCreationFields({
  formAction,
  pending,
  projectId,
  state,
}: {
  formAction: (formData: FormData) => void;
  pending: boolean;
  projectId: string;
  state: SchemeCreateActionState;
}) {
  const [codes, setCodes] = useState<CodeDraft[]>(() => [blankCode(1)]);

  function updateText(index: number, field: 'id' | 'label' | 'definition', value: string): void {
    setCodes((current) =>
      current.map((code, codeIndex) => (codeIndex === index ? { ...code, [field]: value } : code)),
    );
  }

  function updateFlag(
    index: number,
    field:
      | 'requiresRationale'
      | 'requiresEvidence'
      | 'countsAsGap'
      | 'requiresExternalAcceptance'
      | 'isTerminal',
    checked: boolean,
  ): void {
    setCodes((current) =>
      current.map((code, codeIndex) => {
        if (codeIndex !== index) {
          return code;
        }

        if (field === 'countsAsGap') {
          return {
            ...code,
            countsAsGap: checked,
            requiresRationale: checked ? true : code.requiresRationale,
            requiresExternalAcceptance: checked ? code.requiresExternalAcceptance : false,
          };
        }

        if (field === 'requiresExternalAcceptance') {
          return {
            ...code,
            requiresExternalAcceptance: checked,
            countsAsGap: checked ? true : code.countsAsGap,
            requiresRationale: checked ? true : code.requiresRationale,
          };
        }

        return { ...code, [field]: checked };
      }),
    );
  }

  function addCode(): void {
    setCodes((current) => [
      ...current,
      blankCode(Math.max(0, ...current.map((code) => code.key)) + 1),
    ]);
  }

  function removeCode(index: number): void {
    setCodes((current) => (current.length === 1 ? current : current.filter((_, i) => i !== index)));
  }

  return (
    <aside className="h-fit rounded-md border border-line bg-surface p-5">
      <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
        Scheme administration
      </p>
      <h2 className="mb-0 mt-3 text-xl font-semibold">Create immutable scheme</h2>
      <p className="mb-0 mt-2 text-sm leading-6 text-muted">
        A code definition cannot be edited after creation. Create a successor scheme when its
        rationale, evidence, gap, or terminal semantics need to change.
      </p>

      <form action={formAction} className="mt-6 grid gap-5">
        <input name="projectId" type="hidden" value={projectId} />
        <input
          name="codes"
          type="hidden"
          value={JSON.stringify(
            codes.map((code) => ({
              id: code.id,
              label: code.label,
              definition: code.definition,
              requiresRationale: code.requiresRationale,
              requiresEvidence: code.requiresEvidence,
              countsAsGap: code.countsAsGap,
              requiresExternalAcceptance: code.requiresExternalAcceptance,
              isTerminal: code.isTerminal,
            })),
          )}
        />

        {state.createdSchemeId ? (
          <p
            className="m-0 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm"
            role="status"
          >
            Scheme created. It is ready for use.
          </p>
        ) : null}
        {state.error ? (
          <p
            className="m-0 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
            role="alert"
          >
            {state.error}
          </p>
        ) : null}

        <div>
          <label className={label} htmlFor="scheme-name">
            Scheme name
          </label>
          <input className={field} id="scheme-name" maxLength={160} name="name" required />
        </div>

        <div>
          <label className={label} htmlFor="scheme-description">
            Description (optional)
          </label>
          <textarea
            className={field}
            id="scheme-description"
            maxLength={2000}
            name="description"
            rows={3}
          />
        </div>

        <fieldset className="grid gap-4 border-0 p-0">
          <legend className={label}>Tailoring codes</legend>
          {codes.map((code, index) => (
            <CodeFields
              code={code}
              index={index}
              key={code.key}
              onRemove={() => removeCode(index)}
              onTextChange={updateText}
              onToggle={updateFlag}
              removable={codes.length > 1}
            />
          ))}
        </fieldset>

        <button
          className="w-fit rounded-md border border-line px-3 py-2 text-sm font-semibold text-accent hover:border-accent"
          onClick={addCode}
          type="button"
        >
          Add code
        </button>

        <label className="flex items-start gap-2 text-sm text-muted" htmlFor="scheme-activate">
          <input defaultChecked id="scheme-activate" name="activate" type="checkbox" />
          <span>
            Activate immediately. This replaces the current active scheme but does not rewrite prior
            assessments.
          </span>
        </label>

        <button
          className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? 'Creating…' : 'Create scheme'}
        </button>
      </form>
    </aside>
  );
}

function CodeFields({
  code,
  index,
  onRemove,
  onTextChange,
  onToggle,
  removable,
}: {
  code: CodeDraft;
  index: number;
  onRemove: () => void;
  onTextChange: (index: number, field: 'id' | 'label' | 'definition', value: string) => void;
  onToggle: (
    index: number,
    field:
      | 'requiresRationale'
      | 'requiresEvidence'
      | 'countsAsGap'
      | 'requiresExternalAcceptance'
      | 'isTerminal',
    checked: boolean,
  ) => void;
  removable: boolean;
}) {
  const prefix = `scheme-code-${code.key}`;

  return (
    <section className="grid gap-3 rounded-md border border-line bg-surface-raised p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-sm font-semibold">Code {index + 1}</h3>
        <button
          className="text-sm text-muted hover:text-warning disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!removable}
          onClick={onRemove}
          type="button"
        >
          Remove
        </button>
      </div>

      <div>
        <label className={label} htmlFor={`${prefix}-id`}>
          Code ID
        </label>
        <input
          className={field}
          id={`${prefix}-id`}
          maxLength={60}
          onChange={(event) => onTextChange(index, 'id', event.target.value)}
          required
          value={code.id}
        />
      </div>
      <div>
        <label className={label} htmlFor={`${prefix}-label`}>
          Label
        </label>
        <input
          className={field}
          id={`${prefix}-label`}
          maxLength={160}
          onChange={(event) => onTextChange(index, 'label', event.target.value)}
          required
          value={code.label}
        />
      </div>
      <div>
        <label className={label} htmlFor={`${prefix}-definition`}>
          Definition
        </label>
        <textarea
          className={field}
          id={`${prefix}-definition`}
          maxLength={8000}
          onChange={(event) => onTextChange(index, 'definition', event.target.value)}
          required
          rows={3}
          value={code.definition}
        />
      </div>

      <fieldset className="grid gap-2 border-0 p-0">
        <legend className={label}>Code semantics</legend>
        <Flag
          checked={code.requiresRationale}
          id={`${prefix}-rationale`}
          label="Requires a rationale"
          onChange={(checked) => onToggle(index, 'requiresRationale', checked)}
          disabled={code.countsAsGap}
        />
        <Flag
          checked={code.requiresEvidence}
          id={`${prefix}-evidence`}
          label="Requires artifact-bound evidence"
          onChange={(checked) => onToggle(index, 'requiresEvidence', checked)}
        />
        <Flag
          checked={code.countsAsGap}
          id={`${prefix}-gap`}
          label="Creates a gap from a human assessment"
          onChange={(checked) => onToggle(index, 'countsAsGap', checked)}
        />
        <Flag
          checked={code.requiresExternalAcceptance}
          disabled={!code.countsAsGap}
          id={`${prefix}-external`}
          label="Requires external acceptance to close its gap"
          onChange={(checked) => onToggle(index, 'requiresExternalAcceptance', checked)}
        />
        <Flag
          checked={code.isTerminal}
          id={`${prefix}-terminal`}
          label="Marks the classification as terminal"
          onChange={(checked) => onToggle(index, 'isTerminal', checked)}
        />
      </fieldset>
    </section>
  );
}

function Flag({
  checked,
  disabled = false,
  id,
  label: flagLabel,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  id: string;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-muted" htmlFor={id}>
      <input
        checked={checked}
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span>{flagLabel}</span>
    </label>
  );
}
