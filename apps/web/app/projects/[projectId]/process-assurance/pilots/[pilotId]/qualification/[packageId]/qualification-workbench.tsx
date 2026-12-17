// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { QualificationDomain, QualificationPackageDetail } from '@forgeops/shared';

import {
  approveQualificationAction,
  approveQualificationDeviationAction,
  evaluateQualificationAction,
  issueQualificationAction,
  type QualificationActionState,
} from './actions';

const QUALIFICATION_DOMAINS: readonly QualificationDomain[] = ['POWDER', 'PROCESS', 'APPLICATION'];

const GATE_ORDER = ['G0', 'G1', 'G2', 'G3', 'G4'] as const;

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

export function QualificationWorkbench({ detail }: { detail: QualificationPackageDetail }) {
  const [approvalState, approvalAction] = useActionState(
    approveQualificationAction,
    {} as QualificationActionState,
  );
  const [evaluationState, evaluationAction] = useActionState(
    evaluateQualificationAction,
    {} as QualificationActionState,
  );
  const [deviationState, deviationAction] = useActionState(
    approveQualificationDeviationAction,
    {} as QualificationActionState,
  );
  const [issueState, issueAction] = useActionState(
    issueQualificationAction,
    {} as QualificationActionState,
  );
  const current =
    issueState.detail ??
    evaluationState.detail ??
    approvalState.detail ??
    deviationState.detail ??
    detail;
  const error =
    issueState.error ?? evaluationState.error ?? approvalState.error ?? deviationState.error;
  const pendingDeviations = current.requirements
    .map((requirement) => requirement.deviation)
    .filter(
      (deviation): deviation is NonNullable<typeof deviation> =>
        deviation !== null && !deviation.approved,
    );
  const canIssue =
    current.artifact === null &&
    current.gateEvaluationId !== null &&
    current.validity === 'VALID' &&
    (current.state === 'PASS' || current.state === 'PASS_WITH_CONSTRAINT');

  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <section className="grid gap-6">
        <section className="rounded-md border border-line p-4" aria-labelledby="authority-heading">
          <h2 className="mt-0 text-xl font-semibold" id="authority-heading">
            Authority strip
          </h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-muted">Gates G0–G4</dt>
              <dd className="m-0 font-semibold">
                {GATE_ORDER.map((gate) => (
                  <span className="mr-3 inline-block" key={gate}>
                    {gate} {current.authorityStrip.gates[gate] ?? 'NOT_EVALUATED'}
                  </span>
                ))}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Package state</dt>
              <dd className="m-0 font-semibold">{current.state}</dd>
            </div>
            <div>
              <dt className="text-muted">Validity</dt>
              <dd className="m-0 font-semibold">{current.authorityStrip.validity}</dd>
            </div>
            <div>
              <dt className="text-muted">AI role</dt>
              <dd className="m-0 font-semibold">{current.authorityStrip.aiRole}</dd>
            </div>
            <div>
              <dt className="text-muted">Named approver</dt>
              <dd className="m-0 font-mono text-xs">
                {current.authorityStrip.namedApproverPersonId ?? 'QUORUM INCOMPLETE'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Snapshot SHA-256</dt>
              <dd className="m-0 break-all font-mono text-xs">
                {current.authorityStrip.snapshotHash}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Release boundary</dt>
              <dd className="m-0 font-semibold">
                {current.authorityStrip.productionReleaseLabel} ·{' '}
                {current.authorityStrip.productionReleaseState}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Powder / process / application</dt>
              <dd className="m-0 font-mono text-xs uppercase tracking-[0.08em]">
                {current.powderQualificationState} / {current.processQualificationState} /{' '}
                {current.applicationQualificationState}
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h2 className="mt-0 text-xl font-semibold">Requirement matrix</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {QUALIFICATION_DOMAINS.map((domain) => {
              const requirements = current.requirements.filter(
                (requirement) => requirement.domain === domain,
              );
              return (
                <article className="rounded-md border border-line p-4" key={domain}>
                  <h3 className="mt-0 text-base font-semibold">{domain}</h3>
                  {requirements.length === 0 ? (
                    <p className="text-sm text-muted">No scoped requirements in this domain.</p>
                  ) : (
                    <ul className="grid list-none gap-3 p-0">
                      {requirements.map((requirement) => (
                        <li key={requirement.id}>
                          <p className="m-0 font-semibold">{requirement.title}</p>
                          <p className="m-0 text-sm text-muted">
                            {requirement.disposition} · owner seat {requirement.ownerSeat}
                            {requirement.scoped ? '' : ' · unscoped'}
                          </p>
                          <p className="m-0 text-xs text-muted">
                            Evidence classes: {requirement.requiredEvidenceClasses.join(', ')} ·{' '}
                            {requirement.evidenceLinks.length} linked
                          </p>
                          {requirement.evidenceLinks.length > 0 ? (
                            <ul className="mt-2 grid list-none gap-1 p-0">
                              {requirement.evidenceLinks.map((link) => (
                                <li className="text-xs text-muted" key={link.id}>
                                  {link.evidenceClass} · {link.title} ·{' '}
                                  {link.accepted && link.current && link.representative
                                    ? 'accepted/current/representative'
                                    : 'not closing'}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {requirement.deviation ? (
                            <p className="m-0 mt-2 text-sm">
                              Deviation: {requirement.deviation.reason}
                              {requirement.deviation.approved ? ' · approved' : ' · unapproved'} ·
                              bound rev {requirement.deviation.boundPackageRevision}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="mt-0 text-xl font-semibold">Requalification triggers</h2>
          {current.triggers.length === 0 ? (
            <p className="text-sm text-danger">No triggers frozen. G4 must fail closed.</p>
          ) : (
            <ul className="grid list-none gap-2 p-0">
              {current.triggers.map((trigger) => (
                <li className="rounded-md border border-line p-3" key={trigger.id}>
                  <p className="m-0 font-semibold">{trigger.triggerKey}</p>
                  <p className="m-0 mt-1 text-sm">{trigger.description}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {trigger.active ? 'ACTIVE' : 'INACTIVE'} · {trigger.ownerSeat} ·{' '}
                    {trigger.monitoredRecordType} rev {trigger.baselineRevision}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mt-0 text-xl font-semibold">Failed predicates and owned work</h2>
          {current.gateEvaluationId === null ? (
            <p className="text-sm text-muted">
              G4 has not been evaluated. No qualification conclusion exists.
            </p>
          ) : current.failedPredicates.length === 0 ? (
            <p className="text-sm text-muted">
              No failed G4 predicates. This remains a pilot qualification claim, not production
              release.
            </p>
          ) : (
            <ul className="grid list-none gap-2 p-0">
              {current.failedPredicates.map((predicate) => (
                <li
                  className="rounded-md border border-line p-3"
                  key={`${predicate.code}-${predicate.message}`}
                >
                  <p className="m-0 font-semibold">{predicate.code}</p>
                  <p className="m-0 mt-1 text-sm">{predicate.message}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {predicate.ownerSeat} · {predicate.ownerPersonId ?? 'OWNER VACANT'} ·{' '}
                    {predicate.workItemDisplayId ?? 'WORK PENDING'}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {current.gapWorkItems.length > 0 ? (
            <ul className="mt-3 grid list-none gap-2 p-0">
              {current.gapWorkItems.map((item) => (
                <li className="rounded-md border border-line p-3" key={item.id}>
                  <p className="m-0 font-mono text-xs uppercase tracking-[0.12em]">
                    Closure work {item.workItemDisplayId} · {item.linkType}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p className="m-0 text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </section>
      </section>

      <aside className="grid content-start gap-4">
        {current.gateEvaluationId === null && pendingDeviations.length > 0 ? (
          <section className="rounded-md border border-line p-4">
            <h2 className="mt-0 text-xl font-semibold">Review deviations</h2>
            <div className="grid gap-4">
              {pendingDeviations.map((deviation) => (
                <form action={deviationAction} className="grid gap-3" key={deviation.id}>
                  <HiddenInputs detail={current} />
                  <input name="deviationId" type="hidden" value={deviation.id} />
                  <p className="m-0 text-sm">{deviation.reason}</p>
                  <label className="grid gap-1 text-sm">
                    Authority seat
                    <select
                      className="w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm"
                      name="seat"
                      required
                    >
                      {current.requiredSeats.map((seat) => (
                        <option key={seat} value={seat}>
                          {seat}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input name="decision" type="hidden" value="APPROVE" />
                  <Submit label="Approve exact deviation" />
                </form>
              ))}
            </div>
          </section>
        ) : null}

        {current.gateEvaluationId === null ? (
          <section className="rounded-md border border-line p-4">
            <h2 className="mt-0 text-xl font-semibold">Record quorum review</h2>
            <form action={approvalAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <label className="grid gap-1 text-sm">
                Authority seat
                <select
                  className="w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm"
                  name="seat"
                  required
                >
                  {current.requiredSeats.map((seat) => (
                    <option key={seat} value={seat}>
                      {seat}
                    </option>
                  ))}
                </select>
              </label>
              <input name="decision" type="hidden" value="APPROVE" />
              <Submit label="Approve exact snapshot" />
            </form>
          </section>
        ) : null}

        {current.gateEvaluationId === null ? (
          <section className="rounded-md border border-line p-4">
            <h2 className="mt-0 text-xl font-semibold">Evaluate G4</h2>
            <p className="text-sm text-muted">
              Missing G0–G3 lineage, evidence, deviations, or triggers produces FAIL and owned work.
            </p>
            <form action={evaluationAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <Submit label="Evaluate frozen snapshot" />
            </form>
          </section>
        ) : null}

        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Immutable qualification claim</h2>
          {canIssue ? (
            <form action={issueAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <input name="evaluationId" type="hidden" value={current.gateEvaluationId ?? ''} />
              <Submit label="Issue qualification claim" />
            </form>
          ) : null}
          {current.artifact ? (
            <p className="m-0 text-sm">
              <a
                className="font-semibold text-accent hover:underline"
                href={`/api/process-assurance/qualification-packages/${encodeURIComponent(current.id)}/export`}
              >
                Download issued JSON
              </a>
              <span className="mt-1 block break-all font-mono text-xs text-muted">
                {current.artifact.contentSha256}
              </span>
              <span className="mt-1 block text-xs text-muted">
                {current.artifact.productionReleaseLabel}
              </span>
            </p>
          ) : (
            <p className="m-0 text-sm text-muted">No eligible artifact has been issued.</p>
          )}
        </section>
      </aside>
    </div>
  );
}

function HiddenInputs({ detail }: { detail: QualificationPackageDetail }) {
  return (
    <>
      <input name="projectId" type="hidden" value={detail.projectId} />
      <input name="pilotId" type="hidden" value={detail.pilotId} />
      <input name="packageId" type="hidden" value={detail.id} />
      <input name="expectedRevision" type="hidden" value={String(detail.revision)} />
    </>
  );
}
