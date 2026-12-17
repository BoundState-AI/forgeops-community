// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

import { ProgramSetupPortfolioSchema } from '@forgeops/shared';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

import { TOUR_SCENARIO_ID } from '../../components/tour/launch';

import {
  apiRequest,
  fetchDirectory,
  fetchPrincipal,
  ForgeOpsApiError,
} from '../../lib/forgeops-api';
import { logoutAction } from '../directory/actions';
import {
  projectSetupVisibility,
  scopedPpmProjectOptions,
  sourceIntakeProjectVisibility,
} from './project-setup-visibility';
import { ProjectSetupForms } from './setup-forms';

export const dynamic = 'force-dynamic';

export default async function ProjectsPage() {
  const sessionToken = (await cookies()).get('forgeops_session')?.value;

  if (!sessionToken) {
    redirect('/login');
  }

  let principal;
  let portfolio;
  let directory;

  try {
    [principal, portfolio, directory] = await Promise.all([
      fetchPrincipal(sessionToken),
      apiRequest('/programs/setup', sessionToken).then((response) =>
        ProgramSetupPortfolioSchema.parse(response),
      ),
      fetchDirectory(sessionToken),
    ]);
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 401) {
      redirect('/login');
    }

    throw error;
  }

  const peopleById = new Map(directory.people.map((person) => [person.id, person.displayName]));
  const rolesById = new Map(directory.roles.map((role) => [role.id, role.name]));
  const programOptions = portfolio.programs.map(({ id, name }) => ({ id, name }));
  const projectOptions = scopedPpmProjectOptions(portfolio, principal.personId, directory.roles);
  const setupVisibility = projectSetupVisibility(principal.roleKeys, projectOptions.length);
  const peopleOptions = directory.people.map(({ id, displayName, roleKeys, status }) => ({
    id,
    displayName,
    roleKeys,
    status,
  }));
  const roleOptions = directory.roles.map(({ active, id, key, name }) => ({
    active,
    id,
    key,
    name,
  }));

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
            <Link className="text-accent" href="/">
              ForgeOps
            </Link>
            <Link className="text-muted hover:text-accent" href="/directory">
              Directory
            </Link>
            {setupVisibility.createProgram ? (
              <Link className="text-muted hover:text-accent" href="/projects/builds">
                Start build
              </Link>
            ) : null}
          </nav>
          <h1 className="mb-0 mt-3 text-4xl font-semibold tracking-[-0.04em]">Project view</h1>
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

      {setupVisibility.any ? (
        <ProjectSetupForms
          canCreateProgramsAndProjects={setupVisibility.createProgram}
          idempotencyKeys={{
            program: `build01-program-${randomUUID()}`,
            project: `build01-project-${randomUUID()}`,
            membership: `build01-membership-${randomUUID()}`,
          }}
          people={peopleOptions}
          programs={programOptions}
          projects={projectOptions}
          roles={roleOptions}
        />
      ) : null}

      <section className="grid gap-6 py-8">
        {portfolio.programs.map((program) => (
          <article
            className="overflow-hidden rounded-md border border-line bg-surface"
            key={program.id}
          >
            <div className="flex flex-col gap-2 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
                  Program
                </p>
                <h2 className="mb-0 mt-2 text-2xl font-semibold">{program.name}</h2>
                <p className="mb-0 mt-2 text-sm text-muted">{program.description}</p>
              </div>
              <span className="h-fit rounded-full bg-accent-soft px-2 py-1 font-mono text-[0.65rem] text-accent">
                {program.status}
              </span>
            </div>
            <ul className="m-0 grid list-none gap-px bg-line p-0">
              {program.projects.map((project) => {
                const sourceIntakeVisibility = sourceIntakeProjectVisibility(
                  project,
                  principal.personId,
                  principal.roleKeys,
                  directory.roles,
                );
                return (
                  <li className="bg-surface px-5 py-4" key={project.id}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="m-0 font-semibold">{project.name}</p>
                        <p className="m-0 mt-1 text-sm text-muted">{project.description}</p>
                        <p className="m-0 mt-2 font-mono text-[0.65rem] uppercase tracking-[0.12em] text-muted">
                          Customer {project.customerReference ?? 'unknown'} · Contract{' '}
                          {project.contractReference ?? 'unknown'} ·{' '}
                          {project.governanceClassification}
                        </p>
                        <p
                          className="m-0 mt-2 text-xs text-muted"
                          data-forgeops-tour-volatile="project-memberships"
                        >
                          {project.memberships.length} scoped role{' '}
                          {project.memberships.length === 1 ? 'assignment' : 'assignments'}
                        </p>
                        {project.memberships.length > 0 ? (
                          <ul
                            aria-label={`${project.name} memberships`}
                            className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0"
                            data-forgeops-tour-volatile="project-memberships"
                          >
                            {project.memberships.map((membership) => (
                              <li
                                className="rounded-full border border-line px-2 py-1 text-xs text-muted"
                                key={membership.id}
                              >
                                {peopleById.get(membership.personId) ?? 'Unavailable person'} ·{' '}
                                {rolesById.get(membership.roleId) ?? 'Unavailable role'}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                      <span className="h-fit rounded-full border border-line px-2 py-1 font-mono text-[0.65rem] text-muted">
                        {project.status}
                      </span>
                      <div className="flex flex-wrap self-start gap-x-4 gap-y-2 text-sm font-semibold">
                        {sourceIntakeVisibility.read ? (
                          <Link
                            className="text-accent hover:underline"
                            href={`/projects/${encodeURIComponent(project.id)}/source-intake`}
                          >
                            Source intake
                          </Link>
                        ) : null}
                        <Link
                          className="text-accent hover:underline"
                          href={`/projects/${encodeURIComponent(project.id)}/tailoring`}
                          data-forgeops-tour={
                            project.id === SYNTHETIC_PROJECT_ID
                              ? 'portfolio.project-row'
                              : undefined
                          }
                          data-forgeops-tour-scenario={
                            project.id === SYNTHETIC_PROJECT_ID ? TOUR_SCENARIO_ID : undefined
                          }
                          data-forgeops-tour-state={
                            project.id === SYNTHETIC_PROJECT_ID
                              ? 'SYNTHETIC_PUMP_COVER_PROJECT_READY'
                              : undefined
                          }
                        >
                          Tailor requirements
                        </Link>
                        <Link
                          className="text-accent hover:underline"
                          href={`/projects/${encodeURIComponent(project.id)}/adjudication-sessions`}
                        >
                          Adjudication sessions
                        </Link>
                        <Link
                          className="text-accent hover:underline"
                          href={`/projects/${encodeURIComponent(project.id)}/governance`}
                        >
                          Governance
                        </Link>
                        <Link
                          className="text-accent hover:underline"
                          href={`/projects/${encodeURIComponent(project.id)}/process-assurance`}
                        >
                          Process assurance
                        </Link>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
        {portfolio.programs.length === 0 ? (
          <p className="m-0 text-sm text-muted">No programs are visible to this organization.</p>
        ) : null}
      </section>

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Synthetic environment · organization-scoped visibility
      </footer>
    </main>
  );
}
