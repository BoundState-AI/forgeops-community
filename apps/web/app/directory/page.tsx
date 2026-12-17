// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DOCUMENT_CONTROLLER_ADMIN_ROLE } from '@forgeops/shared';

import { fetchDirectory, fetchPrincipal, ForgeOpsApiError } from '../../lib/forgeops-api';
import { logoutAction } from './actions';
import { RoleAssignmentForm } from './role-assignment-form';

export const dynamic = 'force-dynamic';

export default async function DirectoryPage() {
  const sessionToken = (await cookies()).get('forgeops_session')?.value;

  if (!sessionToken) {
    redirect('/login');
  }

  let principal;
  let directory;

  try {
    [principal, directory] = await Promise.all([
      fetchPrincipal(sessionToken),
      fetchDirectory(sessionToken),
    ]);
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 401) {
      redirect('/login');
    }

    throw error;
  }

  const canAssignRoles = principal.roleKeys.includes(DOCUMENT_CONTROLLER_ADMIN_ROLE);

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
            <Link className="text-accent" href="/">
              ForgeOps
            </Link>
            <Link className="text-muted hover:text-accent" href="/projects">
              Projects
            </Link>
          </nav>
          <h1 className="mb-0 mt-3 text-4xl font-semibold tracking-[-0.04em]">
            Identity directory
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="m-0 text-sm font-semibold">{principal.displayName}</p>
            <p className="m-0 mt-1 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
              {principal.roleKeys.join(' · ') || 'No assigned role'}
            </p>
          </div>
          <form action={logoutAction}>
            <button
              className="min-h-10 rounded-sm border border-line px-4 text-sm hover:border-accent"
              type="submit"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <section className="grid gap-6 py-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-6">
          <section className="overflow-hidden rounded-md border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="m-0 text-xl font-semibold">People</h2>
              <span className="font-mono text-xs text-muted">
                {directory.people.length} records
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">
                    <th className="px-5 py-3 font-normal">Person</th>
                    <th className="px-5 py-3 font-normal">Department</th>
                    <th className="px-5 py-3 font-normal">Roles</th>
                    <th className="px-5 py-3 font-normal">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.people.map((person) => (
                    <tr className="border-b border-line last:border-0" key={person.id}>
                      <td className="px-5 py-4">
                        <p className="m-0 font-semibold">{person.displayName}</p>
                        <p className="m-0 mt-1 text-sm text-muted">{person.email}</p>
                      </td>
                      <td className="px-5 py-4 text-sm text-muted">{person.department ?? '—'}</td>
                      <td className="px-5 py-4 text-sm text-muted">
                        {person.roleKeys.join(', ') || 'Unassigned'}
                      </td>
                      <td className="px-5 py-4">
                        <span className="rounded-full bg-accent-soft px-2 py-1 font-mono text-[0.65rem] text-accent">
                          {person.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            {directory.sites.map((site) => (
              <article className="rounded-md border border-line bg-surface p-5" key={site.id}>
                <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
                  Site
                </p>
                <h2 className="mb-0 mt-3 text-xl font-semibold">{site.name}</h2>
                <p className="mb-0 mt-2 text-sm text-muted">
                  {site.timezone} · {site.securityClassification ?? 'No marking'}
                </p>
              </article>
            ))}
          </section>
        </div>

        <aside className="h-fit rounded-md border border-line bg-surface p-5">
          <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
            Directory administration
          </p>
          <h2 className="mb-6 mt-3 text-xl font-semibold">Assign role</h2>
          {canAssignRoles ? (
            <RoleAssignmentForm people={directory.people} roles={directory.roles} />
          ) : (
            <p className="m-0 text-sm leading-6 text-muted">
              Your authenticated role does not permit directory administration.
            </p>
          )}
          <p className="mb-0 mt-6 border-t border-line pt-5 text-sm leading-6 text-warning">
            Synthetic identities only. Assignments authorize through the central policy service and
            write audit events.
          </p>
        </aside>
      </section>
    </main>
  );
}
