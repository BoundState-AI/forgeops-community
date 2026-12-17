// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import type { PriorityClass, WorkItemDuplicateCandidate } from '@forgeops/shared';

import {
  createWorkItemAction,
  findDuplicateCandidatesAction,
  type QuickEntryState,
} from './actions';

interface Props {
  projects: ReadonlyArray<{ id: string; name: string }>;
  requesterName: string;
  types: readonly string[];
  priorities: readonly PriorityClass[];
}

const field =
  'w-full rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent';
const label = 'mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-muted';
const subscribeToHydration = () => () => undefined;

/**
 * M1.2/M1.3a quick entry. Seven controls, all visible at once and in the order the
 * plan lists them, because the sub-minute target is met by not making anyone
 * hunt or scroll — not by removing the narrative the work item needs.
 */
export function QuickEntryForm({ projects, requesterName, types, priorities }: Props) {
  const [state, formAction, pending] = useActionState<QuickEntryState, FormData>(
    createWorkItemAction,
    {},
  );

  return (
    <QuickEntryFields
      formAction={formAction}
      // Remounting on a successful file clears the title and its candidate
      // list natively. Resetting them from an effect would mean writing state
      // during render, which cascades renders and which the lint rule that
      // caught it is right about.
      key={state.createdDisplayId ?? 'new'}
      pending={pending}
      priorities={priorities}
      projects={projects}
      requesterName={requesterName}
      state={state}
      types={types}
    />
  );
}

interface FieldsProps extends Props {
  formAction: (formData: FormData) => void;
  pending: boolean;
  state: QuickEntryState;
}

function QuickEntryFields({
  formAction,
  pending,
  priorities,
  projects,
  requesterName,
  state,
  types,
}: FieldsProps) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const [candidates, setCandidates] = useState<WorkItemDuplicateCandidate[]>([]);
  const [, startLookup] = useTransition();
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');

  // Debounced so a lookup runs on a pause in typing rather than per keystroke.
  //
  // Responses are not guaranteed to arrive in the order they were sent, so a
  // slower earlier lookup can land after a faster later one and leave the list
  // describing a title the person has already moved on from. The cancelled
  // flag discards anything that resolves after its own effect was torn down.
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      startLookup(async () => {
        const found = await findDuplicateCandidatesAction(title);

        if (!cancelled) {
          setCandidates(found);
        }
      });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [title]);

  return (
    <form action={formAction} className="flex flex-col gap-4" data-testid="quick-entry">
      {state.createdDisplayId ? (
        <p
          className="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm"
          data-testid="quick-entry-created"
          role="status"
        >
          Filed <strong>{state.createdDisplayId}</strong>. It is now awaiting triage.
        </p>
      ) : null}

      {state.error ? (
        <p
          className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      <div>
        <label className={label} htmlFor="title">
          Title
        </label>
        <input
          autoFocus
          className={field}
          data-testid="quick-entry-title"
          disabled={!hydrated}
          id="title"
          maxLength={200}
          name="title"
          onChange={(event) => setTitle(event.target.value)}
          ref={titleRef}
          required
          value={title}
        />
      </div>

      {candidates.length > 0 ? (
        <aside
          className="rounded-md border border-line bg-surface px-3 py-2 text-sm"
          data-testid="duplicate-candidates"
        >
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Similar work already exists — file anyway, or open one of these
          </p>
          <ul className="flex flex-col gap-1">
            {candidates.map((candidate) => (
              <li key={candidate.id}>
                <span className="font-mono text-xs text-accent">{candidate.displayId}</span>{' '}
                {candidate.title}{' '}
                <span className="text-muted">
                  ({Math.round(candidate.similarity * 100)}% alike)
                </span>
              </li>
            ))}
          </ul>
        </aside>
      ) : null}

      <div>
        <label className={label} htmlFor="description">
          Outcome — what needs to be true when this is done
        </label>
        <textarea className={field} id="description" name="description" required rows={3} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="projectId">
            Project
          </label>
          <select className={field} id="projectId" name="projectId" required>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={label} htmlFor="type">
            Type
          </label>
          <select className={field} defaultValue="TASK" id="type" name="type">
            {types.map((type) => (
              <option key={type} value={type}>
                {type.toLowerCase().replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={label} htmlFor="requestedDate">
            Date requested
          </label>
          <input className={field} id="requestedDate" name="requestedDate" type="date" />
        </div>

        <div>
          <label className={label} htmlFor="requesterUrgency">
            Your urgency
          </label>
          <select
            className={field}
            defaultValue="P3"
            id="requesterUrgency"
            name="requesterUrgency"
            required
          >
            {priorities.map((priority) => (
              <option key={priority} value={priority}>
                {priority}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={label} htmlFor="externalReference">
            Link (optional)
          </label>
          <input
            className={field}
            id="externalReference"
            name="externalReference"
            placeholder="https://"
            type="url"
          />
        </div>
      </div>

      <p className="text-sm text-muted">
        Filed by <strong>{requesterName}</strong> — you are the requester on anything you file here.
      </p>

      <button
        className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-bg disabled:opacity-60"
        data-testid="quick-entry-submit"
        disabled={!hydrated || pending}
        type="submit"
      >
        {pending ? 'Filing…' : 'File it'}
      </button>
    </form>
  );
}
