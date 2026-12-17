// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  CanonicalSourceWorkflowRequestSchema,
  CanonicalSourceWorkflowResponseSchema,
  type CanonicalSourceArtifactSummary,
} from '@forgeops/shared';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';

export function CanonicalSourceWorkflow({
  artifact,
  canMutate,
  canExtract = false,
  onChanged,
}: {
  readonly artifact: CanonicalSourceArtifactSummary;
  readonly canMutate: boolean;
  readonly canExtract?: boolean;
  readonly onChanged: () => Promise<void>;
}) {
  const inFlight = useRef(false);
  const identity = useRef<{ fingerprint: string; key: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const state = artifact.documentRevision.state;
  const action =
    state === 'DRAFT'
      ? 'REVIEW'
      : state === 'APPROVED'
        ? 'RELEASE'
        : state === 'RELEASED'
          ? 'EXTRACT'
          : null;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!action || inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const parsed = CanonicalSourceWorkflowRequestSchema.safeParse({
      action,
      canonicalSourceArtifactId: artifact.id,
      expectedDocumentVersion: artifact.documentRevision.version,
      ...(action === 'EXTRACT'
        ? {
            rulePack: {
              name: form.get('rulePackName'),
              version: form.get('rulePackVersion'),
              digest: form.get('rulePackDigest'),
            },
          }
        : {}),
    });
    if (!parsed.success) {
      setMessage('Enter the rule-pack name, version, and exact SHA-256 digest.');
      return;
    }
    const fingerprint = JSON.stringify(parsed.data);
    if (identity.current && identity.current.fingerprint !== fingerprint) {
      setMessage(
        'The prior outcome is unknown. Replay the unchanged command or reload its status first.',
      );
      return;
    }
    identity.current ??= { fingerprint, key: `source-workflow-${crypto.randomUUID()}` };
    inFlight.current = true;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(artifact.projectId)}/source-intake/canonicalizations/${encodeURIComponent(artifact.sourceIntakeId)}/workflow`,
        {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json', 'idempotency-key': identity.current.key },
          body: fingerprint,
        },
      );
      const value: unknown = await response.json();
      if (!response.ok) {
        if (response.status < 500 && ![408, 425, 429].includes(response.status))
          identity.current = null;
        const detail =
          value &&
          typeof value === 'object' &&
          'message' in value &&
          typeof value.message === 'string'
            ? value.message
            : 'The workflow action could not be confirmed.';
        throw new Error(detail);
      }
      const result = CanonicalSourceWorkflowResponseSchema.parse(value);
      identity.current = null;
      setNextPath(result.nextPath);
      setMessage(
        action === 'RELEASE'
          ? 'Revision released by the signed-in controller.'
          : 'Workflow action recorded. Continue in the review workspace.',
      );
      await onChanged();
    } catch (error) {
      setMessage(
        `${error instanceof Error ? error.message : 'The outcome is unknown.'} Reload status before changing this request.`,
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="grid gap-3 text-sm">
      {state === 'UNDER_REVIEW' ? (
        <Link className="text-accent underline" href="/document-reviews">
          Open document review queue
        </Link>
      ) : null}
      {action && (action === 'EXTRACT' ? canExtract : canMutate) ? (
        <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
          {action === 'REVIEW' ? (
            <p className="m-0 text-muted">
              Request a quality-engineer review of this exact document version.
            </p>
          ) : null}
          {action === 'RELEASE' ? (
            <p className="m-0 text-muted">
              Release requires a document controller who is not the document author, after all
              review requirements pass.
            </p>
          ) : null}
          {action === 'EXTRACT' ? (
            <fieldset className="grid gap-2" disabled={pending}>
              <legend className="mb-2 font-semibold">Pinned extraction rule pack</legend>
              {[
                ['rulePackName', 'Rule-pack name', 120],
                ['rulePackVersion', 'Rule-pack version', 40],
                ['rulePackDigest', 'Rule-pack SHA-256', 64],
              ].map(([name, label, maximum]) => (
                <label className="grid gap-1" key={name}>
                  {label}
                  <input
                    className="min-h-10 rounded-sm border border-line bg-background px-3"
                    name={String(name)}
                    maxLength={Number(maximum)}
                    required
                  />
                </label>
              ))}
              <p className="m-0 text-muted">
                Extraction produces candidates for human review; it does not approve requirements.
              </p>
            </fieldset>
          ) : null}
          <button
            className="min-h-10 rounded-sm border border-line px-4 py-2 font-semibold disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending
              ? 'Submitting…'
              : action === 'REVIEW'
                ? 'Request quality review'
                : action === 'RELEASE'
                  ? 'Release approved revision'
                  : 'Request extraction'}
          </button>
        </form>
      ) : null}
      {message ? (
        <p className="m-0 text-muted" role="status">
          {message}
        </p>
      ) : null}
      {state === 'RELEASED' && !canExtract ? (
        <p className="m-0 text-muted">
          An authorized project engineer or quality engineer can request extraction.
        </p>
      ) : null}
      {nextPath ? (
        <Link className="text-accent underline" href={nextPath}>
          Continue to human review
        </Link>
      ) : null}
    </div>
  );
}
