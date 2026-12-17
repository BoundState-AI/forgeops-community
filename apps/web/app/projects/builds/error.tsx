// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';

export default function BuildInitiationsError({ reset }: { readonly reset: () => void }) {
  return (
    <main className="mx-auto grid min-h-screen w-full max-w-3xl content-start gap-4 px-5 py-10">
      <p className="m-0 font-mono text-xs uppercase tracking-[0.16em] text-warning">BUILD-02</p>
      <h1 className="m-0 text-3xl font-semibold">Build initiation is unavailable</h1>
      <p className="m-0 text-sm text-muted">
        ForgeOps did not return a trusted draft response. No empty result or successful save is
        being inferred.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-sm border border-line px-4 font-semibold"
          onClick={reset}
          type="button"
        >
          Retry
        </button>
        <Link
          className="min-h-11 rounded-sm border border-line px-4 py-2.5 font-semibold"
          href="/projects"
        >
          Return to projects
        </Link>
      </div>
    </main>
  );
}
