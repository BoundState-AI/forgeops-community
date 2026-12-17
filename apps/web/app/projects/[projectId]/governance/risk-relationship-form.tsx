// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { createRiskRelationshipAction, type RiskRelationshipActionState } from './actions';

interface RiskRelationshipFormProps {
  projectId: string;
  riskId: string;
  currentRevisionId: string;
}

const initialState: RiskRelationshipActionState = {};

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Linking…' : children}
    </button>
  );
}

export function RiskRelationshipForm({
  projectId,
  riskId,
  currentRevisionId,
}: RiskRelationshipFormProps) {
  const [state, formAction] = useActionState(createRiskRelationshipAction, initialState);
  const [linkType, setLinkType] = useState<'AFFECTS' | 'MITIGATES' | 'EVIDENCE_FOR'>('AFFECTS');
  const [direction, setDirection] = useState<'affects' | 'mitigates' | 'evidence'>('affects');
  const [targetType, setTargetType] = useState<'WorkItem' | 'SourceRequirement' | 'Project'>(
    'WorkItem',
  );
  const [evidenceType, setEvidenceType] = useState<'EvidenceRecord' | 'EvidenceBundle'>(
    'EvidenceRecord',
  );

  return (
    <form
      action={formAction}
      className="mt-3 space-y-3 rounded border border-line bg-surface p-4 text-sm"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="riskId" value={riskId} />
      <input type="hidden" name="riskRevisionId" value={currentRevisionId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Link type
          <select
            name="type"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1"
            value={linkType}
            onChange={(e) => {
              const v = e.target.value as 'AFFECTS' | 'MITIGATES' | 'EVIDENCE_FOR';
              setLinkType(v);
              setDirection(
                v === 'AFFECTS' ? 'affects' : v === 'MITIGATES' ? 'mitigates' : 'evidence',
              );
            }}
          >
            <option value="AFFECTS">AFFECTS (Risk governs work/req/project)</option>
            <option value="MITIGATES">MITIGATES (WorkItem mitigates this Risk)</option>
            <option value="EVIDENCE_FOR">EVIDENCE_FOR (evidence for this Risk)</option>
          </select>
        </label>
        <input type="hidden" name="direction" value={direction} />

        {linkType === 'AFFECTS' ? (
          <>
            <label className="text-sm">
              Target type
              <select
                name="targetObjectType"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1"
                value={targetType}
                onChange={(e) =>
                  setTargetType(e.target.value as 'WorkItem' | 'SourceRequirement' | 'Project')
                }
              >
                <option value="WorkItem">WorkItem (pin required)</option>
                <option value="SourceRequirement">SourceRequirement</option>
                <option value="Project">Project</option>
              </select>
            </label>
            <label className="text-sm">
              Target object id
              <input
                name="targetObjectId"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                required
              />
            </label>
            {targetType === 'WorkItem' ? (
              <label className="text-sm">
                Target version
                <input type="hidden" name="targetRevisionKind" value="WORK_ITEM_VERSION" />
                <input
                  name="targetVersion"
                  type="number"
                  min="1"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                  required
                />
              </label>
            ) : (
              <>
                <input type="hidden" name="targetRevisionKind" value="" />
                <input type="hidden" name="targetRevisionId" value="" />
                <input type="hidden" name="targetVersion" value="" />
              </>
            )}
          </>
        ) : linkType === 'MITIGATES' ? (
          <>
            <label className="text-sm">
              WorkItem id (source)
              <input
                name="sourceObjectId"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                required
              />
            </label>
            <label className="text-sm">
              WorkItem version (positive pin required)
              <input
                name="sourceVersion"
                type="number"
                min="1"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
              />
            </label>
          </>
        ) : (
          <>
            <label className="text-sm">
              Evidence source type
              <select
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1"
                name="sourceObjectType"
                onChange={(event) => setEvidenceType(event.target.value as typeof evidenceType)}
                value={evidenceType}
              >
                <option value="EvidenceRecord">EvidenceRecord</option>
                <option value="EvidenceBundle">
                  EvidenceBundle (EVIDENCE_BUNDLE_REV pin required)
                </option>
              </select>
            </label>
            <label className="text-sm">
              Evidence source id
              <input
                name="sourceObjectId"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                required
              />
            </label>
            {evidenceType === 'EvidenceBundle' ? (
              <label className="text-sm">
                Evidence bundle revision id
                <input
                  name="sourceRevisionId"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                  required
                />
              </label>
            ) : null}
          </>
        )}
      </div>

      <label className="block text-sm">
        Rationale (optional)
        <input
          name="sourceRationale"
          className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
        />
      </label>

      {state.error ? (
        <p className="text-sm text-red-600" role="alert">
          {state.error}
        </p>
      ) : null}

      <div>
        <Submit>Create pinned link</Submit>
      </div>

      {state.created ? <p className="text-sm text-emerald-700">Link created.</p> : null}
      <p className="text-[10px] text-muted">
        Risk AFFECTS requires RISK_REVISION source pin. WorkItem MITIGATES requires positive
        WORK_ITEM_VERSION source and RISK_REVISION target. EVIDENCE_FOR requires RISK_REVISION
        target; bundles require EVIDENCE_BUNDLE_REV.
      </p>
    </form>
  );
}
