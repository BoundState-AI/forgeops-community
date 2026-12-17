// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import type { ProcessAssuranceProcessWorkbench as Workbench } from '@forgeops/shared';

import { TestResultReview } from './test-result-review';

export function ProcessEvidenceWorkbench({
  projectId,
  pilotId,
  workbench,
}: {
  projectId: string;
  pilotId: string;
  workbench: Workbench;
}) {
  return (
    <section className="grid gap-8 py-8 lg:grid-cols-2">
      <div className="grid gap-6">
        <section>
          <h2 className="mt-0 text-2xl font-semibold">Transfer assessments</h2>
          {workbench.transfers.length === 0 ? (
            <p className="text-sm text-muted">
              No transfer assessments exist on this pilot. Cross-identity parameter copy remains
              refused.
            </p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {workbench.transfers.map((transfer) => (
                <li className="rounded-md border border-line p-4" key={transfer.id}>
                  <p className="m-0 font-semibold">{transfer.displayKey}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {transfer.conclusion} · {transfer.validity} · {transfer.productionReleaseState}
                  </p>
                  <Link
                    className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                    href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/transfer/${encodeURIComponent(transfer.id)}`}
                  >
                    Review transfer
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="mt-0 text-2xl font-semibold">Runs and coupons</h2>
          {workbench.runs.length === 0 ? (
            <p className="text-sm text-muted">No process runs are visible in this pilot.</p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {workbench.runs.map((run) => {
                const coupons = workbench.coupons.filter((coupon) => coupon.runId === run.id);
                const couponIds = new Set(coupons.map((coupon) => coupon.id));
                const testResults = workbench.testResults.filter((result) =>
                  couponIds.has(result.couponId),
                );
                return (
                  <li className="rounded-md border border-line p-4" key={run.id}>
                    <p className="m-0 font-semibold">{run.displayKey}</p>
                    <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      {run.materialIdentityKey} · {coupons.length} coupon
                      {coupons.length === 1 ? '' : 's'} · {run.productionReleaseState}
                    </p>
                    {testResults.map((result) => (
                      <TestResultReview
                        key={result.id}
                        pilotId={pilotId}
                        projectId={projectId}
                        result={result}
                      />
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <div className="grid gap-6">
        <section>
          <h2 className="mt-0 text-2xl font-semibold">Process envelopes</h2>
          {workbench.envelopes.length === 0 ? (
            <p className="text-sm text-muted">
              No process envelopes exist. A single coupon can create only OBSERVED_POINT.
            </p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {workbench.envelopes.map((envelope) => (
                <li className="rounded-md border border-line p-4" key={envelope.id}>
                  <p className="m-0 font-semibold">{envelope.displayKey}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {envelope.state} · {envelope.couponIds.length} coupon
                    {envelope.couponIds.length === 1 ? '' : 's'} · {envelope.productionReleaseState}
                  </p>
                  <Link
                    className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                    href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/envelopes/${encodeURIComponent(envelope.id)}`}
                  >
                    Review envelope
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="mt-0 text-2xl font-semibold">DOE plans</h2>
          {workbench.doePlans.length === 0 ? (
            <p className="text-sm text-muted">
              No DOE plans are recorded. DOE is not run authority.
            </p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {workbench.doePlans.map((plan) => (
                <li className="rounded-md border border-line p-4" key={plan.id}>
                  <p className="m-0 font-semibold">{plan.displayKey}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {plan.authority} · {plan.productionReleaseState}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
