// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { FeedstockWorkbench as Workbench } from '@forgeops/shared';

import { evaluateFeedstockG1Action, type FeedstockActionState } from './actions';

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

export function FeedstockWorkbench({
  projectId,
  pilotId,
  evaluationIntentId,
  workbench,
}: {
  projectId: string;
  pilotId: string;
  evaluationIntentId: string;
  workbench: Workbench;
}) {
  const [g1State, g1Action] = useActionState(evaluateFeedstockG1Action, {} as FeedstockActionState);
  const firstContainer = workbench.containers[0];

  return (
    <section className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="grid gap-6">
        <section>
          <h2 className="mt-0 text-2xl font-semibold">Lots and containers</h2>
          {workbench.containers.length === 0 ? (
            <p className="text-sm text-muted">No feedstock containers are visible in this pilot.</p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {workbench.containers.map((container) => {
                const lot = workbench.lots.find((item) => item.id === container.lotId);
                const passport = workbench.passports.find(
                  (item) => item.containerId === container.id,
                );
                return (
                  <li className="rounded-md border border-line p-4" key={container.id}>
                    <p className="m-0 font-semibold">{container.displayKey}</p>
                    <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      {container.status} · lot {lot?.displayKey ?? 'unknown'} · custody{' '}
                      {container.custodyHolderPersonId ? 'recorded' : 'missing'}
                    </p>
                    <p className="m-0 mt-1 text-sm text-muted">
                      Container status is recorded on the container and is never inherited from the
                      lot.
                    </p>
                    {passport ? (
                      <Link
                        className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                        href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock/${encodeURIComponent(passport.id)}`}
                      >
                        Open passport
                      </Link>
                    ) : (
                      <Link
                        className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                        href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock/${encodeURIComponent(container.id)}`}
                      >
                        Review container
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        {g1State.error ? <p className="m-0 text-sm text-danger">{g1State.error}</p> : null}
      </div>
      <aside className="rounded-md border border-line p-4">
        <h2 className="mt-0 text-xl font-semibold">Evaluate G1</h2>
        <p className="text-sm text-muted">
          Failed predicates are listed with owners. Confidence never authorizes. Production release
          remains NOT_AUTHORIZED.
        </p>
        {firstContainer ? (
          <form action={g1Action} className="grid gap-3">
            <input name="projectId" type="hidden" value={projectId} />
            <input name="pilotId" type="hidden" value={pilotId} />
            <input name="evaluationIntentId" type="hidden" value={evaluationIntentId} />
            <label className="grid gap-1 text-sm">
              Container
              <select className={fieldClass} defaultValue={firstContainer.id} name="containerId">
                {workbench.containers.map((container) => (
                  <option key={container.id} value={container.id}>
                    {container.displayKey}
                  </option>
                ))}
              </select>
            </label>
            <input
              name="containerVersions"
              type="hidden"
              value={JSON.stringify(
                Object.fromEntries(
                  workbench.containers.map((container) => [container.id, container.version]),
                ),
              )}
            />
            <label className="grid gap-1 text-sm">
              Criticality
              <select className={fieldClass} defaultValue="DEVELOPMENT" name="criticality">
                <option value="UNCLASSIFIED">UNCLASSIFIED (fails closed)</option>
                <option value="DEVELOPMENT">DEVELOPMENT</option>
                <option value="PRODUCTION_INTENT">PRODUCTION_INTENT</option>
              </select>
            </label>
            <Submit label="Evaluate G1" />
          </form>
        ) : (
          <p className="text-sm text-muted">Create a container before evaluating G1.</p>
        )}
      </aside>
    </section>
  );
}
