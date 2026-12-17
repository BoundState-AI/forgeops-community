// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import type { Person, Role } from '@forgeops/shared';
import { useActionState } from 'react';

import { assignRoleAction, type RoleAssignmentActionState } from './actions';

interface RoleAssignmentFormProps {
  people: Person[];
  roles: Role[];
}

const initialState: RoleAssignmentActionState = {
  status: 'idle',
  message: '',
};

export function RoleAssignmentForm({ people, roles }: RoleAssignmentFormProps) {
  const [state, action, pending] = useActionState(assignRoleAction, initialState);

  return (
    <form action={action} className="grid gap-4">
      <div className="grid gap-2">
        <label
          className="font-mono text-[0.66rem] uppercase tracking-[0.16em] text-muted"
          htmlFor="personId"
        >
          Person
        </label>
        <select
          className="min-h-11 rounded-sm border border-line bg-background px-3 text-foreground"
          defaultValue=""
          id="personId"
          name="personId"
          required
        >
          <option disabled value="">
            Select person
          </option>
          {people
            .filter(({ status }) => status === 'ACTIVE')
            .map((person) => (
              <option key={person.id} value={person.id}>
                {person.displayName}
              </option>
            ))}
        </select>
      </div>

      <div className="grid gap-2">
        <label
          className="font-mono text-[0.66rem] uppercase tracking-[0.16em] text-muted"
          htmlFor="roleId"
        >
          Role
        </label>
        <select
          className="min-h-11 rounded-sm border border-line bg-background px-3 text-foreground"
          defaultValue=""
          id="roleId"
          name="roleId"
          required
        >
          <option disabled value="">
            Select role
          </option>
          {roles
            .filter(({ active }) => active)
            .map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
        </select>
      </div>

      <button
        className="min-h-11 rounded-sm bg-accent px-4 font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50"
        disabled={pending}
        type="submit"
      >
        {pending ? 'Saving…' : 'Assign role'}
      </button>

      <p
        aria-live="polite"
        className={`m-0 min-h-6 text-sm ${
          state.status === 'error' ? 'text-warning' : 'text-muted'
        }`}
      >
        {state.message}
      </p>
    </form>
  );
}
