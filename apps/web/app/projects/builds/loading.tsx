// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export default function BuildInitiationsLoading() {
  return (
    <main aria-busy="true" className="mx-auto min-h-screen w-full max-w-3xl px-5 py-10">
      <p className="m-0 text-sm text-muted" role="status">
        Loading authorized build initiations…
      </p>
    </main>
  );
}
