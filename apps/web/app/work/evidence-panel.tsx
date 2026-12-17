// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import type {
  EndpointRevisionRef,
  EvidenceBundle,
  EvidenceBundleMember,
  EvidenceBundleRevision,
  EvidenceRecord,
  EvidenceVerificationEvent,
} from '@forgeops/shared';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import {
  createEvidenceBundleRevisionAction,
  createEvidenceRecordAction,
  verifyEvidenceAction,
  type EvidenceBundleActionState,
  type EvidenceRecordActionState,
  type EvidenceVerifyActionState,
} from './m24-actions';

export interface EvidenceRecordView {
  record: EvidenceRecord;
  verifications: readonly EvidenceVerificationEvent[];
}

export interface EvidenceBundleRevisionView {
  revision: EvidenceBundleRevision;
  members: readonly EvidenceBundleMember[];
  verifications: readonly EvidenceVerificationEvent[];
}

export interface EvidenceBundleView {
  bundle: EvidenceBundle;
  revisions: readonly EvidenceBundleRevisionView[];
}

interface EvidencePanelProps {
  workItemId: string;
  workItemVersion: number;
  records: readonly EvidenceRecordView[];
  bundles: readonly EvidenceBundleView[];
}

const initialRecordState: EvidenceRecordActionState = {};
const initialBundleState: EvidenceBundleActionState = {};
const initialVerifyState: EvidenceVerifyActionState = {};

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Working…' : children}
    </button>
  );
}

function revisionLabel(revision: EndpointRevisionRef | null): string {
  if (!revision) return 'immutable identity';
  switch (revision.kind) {
    case 'WORK_ITEM_VERSION':
      return `WorkItem version ${String(revision.version)}`;
    case 'DOCUMENT_REVISION':
      return `DocumentRevision ${revision.revisionId}`;
    case 'EVIDENCE_BUNDLE_REV':
      return `EvidenceBundleRevision ${revision.bundleRevisionId}`;
    case 'DECISION_REVISION':
      return `DecisionRevision ${revision.revisionId}`;
    case 'RISK_REVISION':
      return `RiskRevision ${revision.revisionId}`;
    case 'CONFIGURATION_BASELINE':
      return `ConfigurationBaseline ${revision.baselineId}`;
  }
}

function VerificationSummary({ events }: { events: readonly EvidenceVerificationEvent[] }) {
  const latest = events.at(-1);
  return latest ? (
    <p className="mt-1 text-xs text-muted">
      Latest verification: <span className="font-semibold text-foreground">{latest.outcome}</span>
      {' · '}
      {new Date(latest.verifiedAt).toLocaleString()}
    </p>
  ) : (
    <p className="mt-1 text-xs text-muted">Not verified.</p>
  );
}

function VerificationForm({
  action,
  target,
  targetId,
  workItemId,
}: {
  action: (payload: FormData) => void;
  target: 'record' | 'bundleRev';
  targetId: string;
  workItemId: string;
}) {
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="targetId" value={targetId} />
      <input type="hidden" name="workItemId" value={workItemId} />
      <label className="text-xs text-muted">
        Outcome
        <select
          name="outcome"
          className="mt-1 block rounded border border-line bg-background px-2 py-1 text-sm"
        >
          <option value="VERIFIED">VERIFIED</option>
          <option value="FAILED">FAILED</option>
          <option value="RETRACTED">RETRACTED</option>
        </select>
      </label>
      <label className="min-w-64 flex-1 text-xs text-muted">
        Rationale
        <input
          name="rationale"
          className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
          required
        />
      </label>
      <Submit>Record verification</Submit>
    </form>
  );
}

export function EvidencePanel({
  workItemId,
  workItemVersion,
  records,
  bundles,
}: EvidencePanelProps) {
  const [recordState, recordAction] = useActionState(
    createEvidenceRecordAction,
    initialRecordState,
  );
  const [bundleState, bundleAction] = useActionState(
    createEvidenceBundleRevisionAction,
    initialBundleState,
  );
  const [verifyState, verifyAction] = useActionState(verifyEvidenceAction, initialVerifyState);
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [showBundleForm, setShowBundleForm] = useState(false);
  const [memberObjectType, setMemberObjectType] = useState('WorkItem');

  return (
    <section
      className="mt-6 rounded-md border border-line bg-surface p-5"
      aria-labelledby="ev-heading"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="ev-heading" className="text-lg font-semibold">
          Evidence
        </h2>
        <div className="flex gap-3 text-sm">
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => setShowRecordForm((visible) => !visible)}
          >
            {showRecordForm ? 'Cancel record' : 'Create evidence record'}
          </button>
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => setShowBundleForm((visible) => !visible)}
          >
            {showBundleForm ? 'Cancel bundle' : 'Create bundle revision'}
          </button>
        </div>
      </div>

      {records.length === 0 && bundles.length === 0 ? (
        <p className="mt-3 text-sm text-muted" data-testid="ev-empty">
          No evidence is linked to this work item yet.
        </p>
      ) : null}

      {records.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-semibold">Evidence records</h3>
          <ul className="mt-2 space-y-2" data-testid="ev-linked-records">
            {records.map(({ record, verifications }) => (
              <li key={record.id} className="rounded border border-line p-3 text-sm">
                <p className="font-mono text-xs text-muted">
                  {record.kind} · {record.originatingSystem}
                </p>
                <p className="break-all text-xs text-muted">hash {record.contentHash}</p>
                <VerificationSummary events={verifications} />
                <VerificationForm
                  action={verifyAction}
                  target="record"
                  targetId={record.id}
                  workItemId={workItemId}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {bundles.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-semibold">Evidence bundles</h3>
          <ul className="mt-2 space-y-3" data-testid="ev-linked-bundles">
            {bundles.map(({ bundle, revisions }) => (
              <li key={bundle.id} className="rounded border border-line p-3 text-sm">
                <p className="break-all font-mono text-xs text-muted">bundle {bundle.id}</p>
                {revisions.length === 0 ? (
                  <p className="mt-1 text-xs text-muted">No revisions.</p>
                ) : (
                  <ol className="mt-2 space-y-2">
                    {revisions.map(({ revision, members, verifications }) => (
                      <li key={revision.id} className="rounded bg-background p-3">
                        <p className="font-semibold">
                          Revision {String(revision.revisionNumber)} · {revision.completeness}
                        </p>
                        <p className="break-all font-mono text-xs text-muted">
                          manifest {revision.manifestSha256}
                        </p>
                        <ul className="mt-1 text-xs text-muted">
                          {members.map((member) => (
                            <li
                              key={`${member.memberObjectType}:${member.memberObjectId}`}
                              className="break-all"
                            >
                              {member.memberObjectType} {member.memberObjectId} ·{' '}
                              {revisionLabel(member.pinnedRevision)}
                            </li>
                          ))}
                        </ul>
                        <VerificationSummary events={verifications} />
                        <VerificationForm
                          action={verifyAction}
                          target="bundleRev"
                          targetId={revision.id}
                          workItemId={workItemId}
                        />
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showRecordForm ? (
        <form action={recordAction} className="mt-4 space-y-2 border-t border-line pt-4">
          <input type="hidden" name="workItemId" value={workItemId} />
          <input type="hidden" name="linkedWorkItemId" value={workItemId} />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">
              Kind
              <input
                name="kind"
                defaultValue="TEST_REPORT"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
              />
            </label>
            <label className="text-sm">
              Content hash
              <input
                name="contentHash"
                defaultValue={'a'.repeat(64)}
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                required
              />
            </label>
            <label className="text-sm">
              Originating system
              <input
                name="originatingSystem"
                defaultValue="forgeops-web-m24"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
              />
            </label>
            <label className="text-sm">
              Data reference
              <input
                name="dataReference"
                defaultValue="synthetic://m24/record"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
              />
            </label>
          </div>
          <Submit>Create record</Submit>
          {recordState.error ? <p className="text-sm text-danger">{recordState.error}</p> : null}
          {recordState.created ? (
            <p className="text-sm text-accent">Created record {recordState.created.id}</p>
          ) : null}
        </form>
      ) : null}

      {showBundleForm ? (
        <form action={bundleAction} className="mt-4 space-y-2 border-t border-line pt-4">
          <input type="hidden" name="workItemId" value={workItemId} />
          <input type="hidden" name="linkedWorkItemId" value={workItemId} />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">
              Existing bundle
              <select
                name="bundleId"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                defaultValue=""
              >
                <option value="">Create a new bundle</option>
                {bundles.map(({ bundle }) => (
                  <option key={bundle.id} value={bundle.id}>
                    {bundle.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Completeness
              <select
                name="completeness"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                defaultValue="PARTIAL"
              >
                <option value="PARTIAL">PARTIAL</option>
                <option value="COMPLETE">COMPLETE</option>
                <option value="UNKNOWN">UNKNOWN</option>
              </select>
            </label>
            <label className="text-sm">
              Member object type
              <select
                name="memberObjectType"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                value={memberObjectType}
                onChange={(event) => setMemberObjectType(event.target.value)}
              >
                <option value="WorkItem">WorkItem</option>
                <option value="EvidenceRecord">EvidenceRecord</option>
                <option value="SourceRequirement">SourceRequirement</option>
                <option value="Document">Document</option>
              </select>
            </label>
            <label className="text-sm">
              Member object id
              <input
                name="memberObjectId"
                defaultValue={workItemId}
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                required
              />
            </label>
            {memberObjectType === 'WorkItem' ? (
              <label className="text-sm">
                WorkItem version
                <input type="hidden" name="memberRevisionKind" value="WORK_ITEM_VERSION" />
                <input
                  name="memberVersion"
                  type="number"
                  min="1"
                  defaultValue={workItemVersion}
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                  required
                />
              </label>
            ) : null}
            {memberObjectType === 'Document' ? (
              <label className="text-sm">
                Document revision id
                <input type="hidden" name="memberRevisionKind" value="DOCUMENT_REVISION" />
                <input
                  name="memberRevisionId"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                  required
                />
              </label>
            ) : null}
            <label className="text-sm">
              Member content hash (optional)
              <input
                name="memberContentHash"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
              />
            </label>
            <label className="text-sm">
              Originating system
              <input
                name="originatingSystem"
                defaultValue="forgeops-web-m24"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
              />
            </label>
          </div>
          <Submit>Create revision</Submit>
          {bundleState.error ? <p className="text-sm text-danger">{bundleState.error}</p> : null}
          {bundleState.revision ? (
            <p className="text-sm text-accent">
              Created bundle {bundleState.bundleId}, revision {bundleState.revision.revision.id}
            </p>
          ) : null}
        </form>
      ) : null}

      {verifyState.error ? <p className="mt-2 text-sm text-danger">{verifyState.error}</p> : null}
      {verifyState.verified ? (
        <p className="mt-2 text-sm text-accent">
          Verification recorded: {verifyState.verified.outcome}
        </p>
      ) : null}
    </section>
  );
}
