// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import type { Person, Program, Project, Role } from '@forgeops/shared';
import { useActionState, useRef, useState } from 'react';

import { createProgramAction, createProjectAction, createProjectMembershipAction } from './actions';
import { INITIAL_PROJECT_SETUP_ACTION_STATE } from './project-setup-action-state';
import {
  PROJECT_SETUP_PENDING_LABEL,
  rotatedSetupIdempotencyKey,
  setupFormPayloadIdentity,
  shouldRotateSetupIdempotencyKey,
  type ProjectSetupMutationKind,
} from './retry-safe-idempotency';

interface SetupFormsProps {
  canCreateProgramsAndProjects: boolean;
  programs: ReadonlyArray<Pick<Program, 'id' | 'name'>>;
  projects: ReadonlyArray<Pick<Project, 'id' | 'name'>>;
  people: ReadonlyArray<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>>;
  roles: ReadonlyArray<Pick<Role, 'active' | 'id' | 'key' | 'name'>>;
  idempotencyKeys: {
    program: string;
    project: string;
    membership: string;
  };
}

const fieldClass =
  'min-h-11 w-full min-w-0 rounded-sm border border-line bg-background px-3 text-sm text-foreground';
const labelClass = 'font-mono text-[0.66rem] uppercase tracking-[0.16em] text-muted';
const buttonClass =
  'min-h-11 rounded-sm bg-accent px-4 font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50';

export function ProjectSetupForms({
  canCreateProgramsAndProjects,
  programs,
  projects,
  people,
  roles,
  idempotencyKeys,
}: SetupFormsProps) {
  if (!canCreateProgramsAndProjects && projects.length === 0) return null;

  return (
    <section aria-labelledby="project-setup-heading" className="grid gap-5 py-8 lg:grid-cols-3">
      <h2 className="sr-only" id="project-setup-heading">
        Project setup
      </h2>
      {canCreateProgramsAndProjects ? (
        <>
          <ProgramForm idempotencyKey={idempotencyKeys.program} />
          <ProjectForm
            idempotencyKey={idempotencyKeys.project}
            people={people}
            programs={programs}
          />
        </>
      ) : null}
      {projects.length > 0 ? (
        <MembershipForm
          idempotencyKey={idempotencyKeys.membership}
          people={people}
          projects={projects}
          roles={roles}
        />
      ) : null}
    </section>
  );
}

function ProgramForm({ idempotencyKey }: { idempotencyKey: string }) {
  const [state, action, pending] = useActionState(
    createProgramAction,
    INITIAL_PROJECT_SETUP_ACTION_STATE,
  );
  const retry = useRetrySafeIdempotencyKey('program', idempotencyKey);
  return (
    <SetupCard eyebrow="BUILD-01" title="Create program">
      <form
        action={action}
        className="grid gap-3"
        onChange={retry.rotateAfterPayloadChange}
        onSubmit={retry.captureSubmission}
      >
        <input name="idempotencyKey" readOnly type="hidden" value={retry.key} />
        <Field label="Program name" name="name" required />
        <Field label="Description" name="description" required />
        <SubmitButton pending={pending}>Create program</SubmitButton>
        <ActionMessage message={state.message} />
      </form>
    </SetupCard>
  );
}

function ProjectForm({
  idempotencyKey,
  people,
  programs,
}: {
  idempotencyKey: string;
  people: SetupFormsProps['people'];
  programs: SetupFormsProps['programs'];
}) {
  const [state, action, pending] = useActionState(
    createProjectAction,
    INITIAL_PROJECT_SETUP_ACTION_STATE,
  );
  const retry = useRetrySafeIdempotencyKey('project', idempotencyKey);
  return (
    <SetupCard eyebrow="Governed context" title="Create project">
      <form
        action={action}
        className="grid gap-3"
        onChange={retry.rotateAfterPayloadChange}
        onSubmit={retry.captureSubmission}
      >
        <input name="idempotencyKey" readOnly type="hidden" value={retry.key} />
        <Select label="Program" name="programId" required>
          <option value="">Select program</option>
          {programs.map((program) => (
            <option key={program.id} value={program.id}>
              {program.name}
            </option>
          ))}
        </Select>
        <Field label="Project name" name="name" required />
        <Field label="Description" name="description" required />
        <Select label="Project lead" name="leadPersonId">
          <option value="">Unknown / not assigned</option>
          {people
            .filter((person) => person.status === 'ACTIVE')
            .map((person) => (
              <option key={person.id} value={person.id}>
                {person.displayName}
              </option>
            ))}
        </Select>
        <Field label="Customer reference" name="customerReference" placeholder="Unknown" />
        <Field label="Contract reference" name="contractReference" placeholder="Unknown" />
        <Select
          defaultValue="UNKNOWN"
          label="Initial classification"
          name="governanceClassification"
          required
        >
          <option value="UNKNOWN">Unknown</option>
          <option value="SYNTHETIC">Synthetic</option>
        </Select>
        <SubmitButton pending={pending}>Create project</SubmitButton>
        <ActionMessage message={state.message} />
      </form>
    </SetupCard>
  );
}

function MembershipForm({
  idempotencyKey,
  people,
  projects,
  roles,
}: {
  idempotencyKey: string;
  people: SetupFormsProps['people'];
  projects: SetupFormsProps['projects'];
  roles: SetupFormsProps['roles'];
}) {
  const [state, action, pending] = useActionState(
    createProjectMembershipAction,
    INITIAL_PROJECT_SETUP_ACTION_STATE,
  );
  const retry = useRetrySafeIdempotencyKey('membership', idempotencyKey);
  const [personId, setPersonId] = useState('');
  const selectedPerson = people.find((person) => person.id === personId);
  const eligibleRoles = roles.filter(
    (role) => role.active && selectedPerson?.roleKeys.includes(role.key),
  );

  return (
    <SetupCard eyebrow="Existing authority" title="Assign scoped role">
      <form
        action={action}
        className="grid gap-3"
        onChange={retry.rotateAfterPayloadChange}
        onSubmit={retry.captureSubmission}
      >
        <input name="idempotencyKey" readOnly type="hidden" value={retry.key} />
        <Select label="Project" name="projectId" required>
          <option value="">Select project</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
        <label className="grid gap-2">
          <span className={labelClass}>Person</span>
          <select
            className={fieldClass}
            name="personId"
            onChange={(event) => setPersonId(event.target.value)}
            required
            value={personId}
          >
            <option value="">Select person</option>
            {people
              .filter((person) => person.status === 'ACTIVE')
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
          </select>
        </label>
        <Select disabled={!selectedPerson} label="Existing role" name="roleId" required>
          <option value="">Select role</option>
          {eligibleRoles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </Select>
        <p className="m-0 text-xs text-muted">
          Project membership scopes an existing directory role; it does not grant a new role.
        </p>
        <SubmitButton pending={pending}>Assign scoped role</SubmitButton>
        <ActionMessage message={state.message} />
      </form>
    </SetupCard>
  );
}

function SetupCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article className="min-w-0 rounded-md border border-line bg-surface p-5">
      <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
        {eyebrow}
      </p>
      <h3 className="mb-4 mt-2 text-xl font-semibold">{title}</h3>
      {children}
    </article>
  );
}

function Field({
  label,
  name,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <input className={fieldClass} name={name} {...props} />
    </label>
  );
}

function Select({
  label,
  name,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <select className={fieldClass} defaultValue="" name={name} {...props}>
        {children}
      </select>
    </label>
  );
}

function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button className={buttonClass} disabled={pending} type="submit">
      {pending ? PROJECT_SETUP_PENDING_LABEL : children}
    </button>
  );
}

function useRetrySafeIdempotencyKey(kind: ProjectSetupMutationKind, initialKey: string) {
  const [key, setKey] = useState(initialKey);
  const lastSubmittedPayload = useRef<string | null>(null);

  function captureSubmission(event: React.FormEvent<HTMLFormElement>) {
    lastSubmittedPayload.current = setupFormPayloadIdentity(new FormData(event.currentTarget));
  }

  function rotateAfterPayloadChange(event: React.FormEvent<HTMLFormElement>) {
    const currentFormData = new FormData(event.currentTarget);
    if (!shouldRotateSetupIdempotencyKey(lastSubmittedPayload.current, currentFormData)) return;
    setKey(rotatedSetupIdempotencyKey(kind, globalThis.crypto.randomUUID()));
    lastSubmittedPayload.current = null;
  }

  return { key, captureSubmission, rotateAfterPayloadChange };
}

function ActionMessage({ message }: { message: string }) {
  return (
    <p aria-live="polite" className="m-0 min-h-5 text-sm text-warning">
      {message}
    </p>
  );
}
