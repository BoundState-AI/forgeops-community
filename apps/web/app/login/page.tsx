// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import { resolveLoginDestination } from './login-destination';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const credentialsEnabled = process.env['FORGEOPS_CREDENTIALS_ENABLED']?.toLowerCase() === 'true';
  const entraEnabled = process.env['FORGEOPS_ENTRA_ENABLED']?.toLowerCase() === 'true';
  const returnTo = resolveLoginDestination((await searchParams)?.['next']);

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-5 py-10 lg:grid-cols-[1fr_28rem] lg:px-12">
      <section>
        <Link className="font-mono text-xs uppercase tracking-[0.18em] text-accent" href="/">
          ← ForgeOps
        </Link>
        <p className="mb-5 mt-14 font-mono text-xs uppercase tracking-[0.22em] text-accent">
          ForgeOps Community
        </p>
        <h1 className="m-0 max-w-3xl text-5xl font-semibold leading-none tracking-[-0.05em] sm:text-6xl">
          Sign in to ForgeOps
        </h1>
        <p className="mb-0 mt-7 max-w-2xl text-lg leading-8 text-muted">
          Use erin.engineer@synthetic.invalid with the demo password from your local setup. Use
          fictional records only.
        </p>
      </section>

      <section className="rounded-md border border-line bg-surface p-6 shadow-[0_2rem_7rem_rgb(0_0_0/0.24)] sm:p-8">
        <p className="m-0 font-mono text-[0.66rem] uppercase tracking-[0.18em] text-accent">
          Sign in
        </p>
        <h2 className="mb-8 mt-3 text-2xl font-semibold tracking-tight">Demo environment</h2>
        <LoginForm
          credentialsEnabled={credentialsEnabled}
          entraEnabled={entraEnabled}
          returnTo={returnTo}
        />
      </section>
    </main>
  );
}
