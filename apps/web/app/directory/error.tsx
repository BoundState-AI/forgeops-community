// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

interface DirectoryErrorProps {
  error: Error & {
    digest?: string;
  };
  reset: () => void;
}

export default function DirectoryError({ reset }: DirectoryErrorProps) {
  return (
    <main className="mx-auto grid min-h-screen w-full max-w-3xl place-items-center px-5 py-12">
      <section className="rounded-md border border-line bg-surface p-8">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-warning">
          Directory unavailable
        </p>
        <h1 className="mb-0 mt-4 text-3xl font-semibold">The API did not answer cleanly.</h1>
        <p className="mb-0 mt-4 leading-7 text-muted">
          No directory data was displayed. Retry after the service is available.
        </p>
        <button
          className="mt-7 min-h-11 rounded-sm bg-accent px-4 font-semibold text-[#08100e]"
          onClick={reset}
          type="button"
        >
          Retry
        </button>
      </section>
    </main>
  );
}
