// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  RELATIONSHIP_TYPES,
  pinRequired,
  type EndpointRevisionRef,
  type RelationshipListItem,
  type RelationshipTypeKey,
} from '@forgeops/shared';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import {
  createRelationshipAction,
  retireRelationshipAction,
  type RelationshipActionState,
} from './m24-actions';

interface RelationshipPanelProps {
  workItemId: string;
  workItemVersion: number;
  relationships: readonly RelationshipListItem[];
}

const initialState: RelationshipActionState = {};
const workItemRelationshipTypes = RELATIONSHIP_TYPES.filter((definition) =>
  (definition.allowedSources as readonly string[]).includes('WorkItem'),
);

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
  if (!revision) return 'live object';
  switch (revision.kind) {
    case 'WORK_ITEM_VERSION':
      return `version ${String(revision.version)}`;
    case 'DOCUMENT_REVISION':
      return `document revision ${revision.revisionId}`;
    case 'EVIDENCE_BUNDLE_REV':
      return `bundle revision ${revision.bundleRevisionId}`;
    case 'DECISION_REVISION':
      return `decision revision ${revision.revisionId}`;
    case 'RISK_REVISION':
      return `risk revision ${revision.revisionId}`;
    case 'CONFIGURATION_BASELINE':
      return `configuration baseline ${revision.baselineId}`;
  }
}

export function RelationshipPanel({
  workItemId,
  workItemVersion,
  relationships,
}: RelationshipPanelProps) {
  const [createState, createAction] = useActionState(createRelationshipAction, initialState);
  const [retireState, retireAction] = useActionState(retireRelationshipAction, initialState);
  const [showCreate, setShowCreate] = useState(false);
  const [relationshipType, setRelationshipType] = useState<RelationshipTypeKey>('RELATES_TO');
  const definition = workItemRelationshipTypes.find((entry) => entry.key === relationshipType)!;
  const [targetObjectType, setTargetObjectType] = useState<string>(definition.allowedTargets[0]!);
  const targetRequiresPin = pinRequired(relationshipType, targetObjectType, 'target');

  function selectRelationshipType(nextType: RelationshipTypeKey) {
    const nextDefinition = workItemRelationshipTypes.find((entry) => entry.key === nextType)!;
    setRelationshipType(nextType);
    setTargetObjectType(nextDefinition.allowedTargets[0]!);
  }

  return (
    <section
      className="mt-6 rounded-md border border-line bg-surface p-5"
      aria-labelledby="rel-heading"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="rel-heading" className="text-lg font-semibold">
          Relationships
        </h2>
        <button
          type="button"
          className="text-sm text-accent hover:underline"
          onClick={() => setShowCreate((visible) => !visible)}
        >
          {showCreate ? 'Cancel' : 'Create relationship'}
        </button>
      </div>

      {relationships.length === 0 ? (
        <p className="mt-3 text-sm text-muted" data-testid="rel-empty">
          No relationships involving this work item yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm" data-testid="rel-list">
          {relationships.map((relationship) => (
            <li
              key={`${relationship.id}:${relationship.type}:${relationship.source.objectId}`}
              className="rounded border border-line p-3"
            >
              <div className="flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted">
                <span>{relationship.type}</span>
                <span className="uppercase tracking-[0.1em]">{relationship.effectiveState}</span>
                {relationship.pinDelta?.source || relationship.pinDelta?.target ? (
                  <span className="rounded bg-amber-100 px-1 text-amber-900">pin delta</span>
                ) : null}
              </div>
              <p className="mt-1 break-all text-foreground">
                {relationship.source.objectType} {relationship.source.objectId} (
                {revisionLabel(relationship.source.revision)}){' → '}
                {relationship.target.objectType} {relationship.target.objectId} (
                {revisionLabel(relationship.target.revision)})
              </p>
              {relationship.sourceRationale ? (
                <p className="mt-1 text-xs text-muted">{relationship.sourceRationale}</p>
              ) : null}
              {relationship.effectiveState !== 'RETIRED' ? (
                <form action={retireAction} className="mt-2">
                  <input type="hidden" name="relationshipId" value={relationship.id} />
                  <input type="hidden" name="workItemId" value={workItemId} />
                  <label className="block text-xs text-muted">
                    Retire rationale
                    <input
                      className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                      name="rationale"
                      placeholder="Reason for retirement"
                      required
                    />
                  </label>
                  <div className="mt-2">
                    <Submit>Retire</Submit>
                  </div>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {showCreate ? (
        <form action={createAction} className="mt-4 space-y-3 border-t border-line pt-4">
          <input type="hidden" name="workItemId" value={workItemId} />
          <input type="hidden" name="sourceObjectType" value="WorkItem" />
          <input type="hidden" name="sourceObjectId" value={workItemId} />
          <input type="hidden" name="sourceRevisionKind" value="WORK_ITEM_VERSION" />
          <input type="hidden" name="sourceVersion" value={workItemVersion} />

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Type
              <select
                name="type"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                value={relationshipType}
                onChange={(event) =>
                  selectRelationshipType(event.target.value as RelationshipTypeKey)
                }
              >
                {workItemRelationshipTypes.map((entry) => (
                  <option key={entry.key} value={entry.key}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Target object type
              <select
                name="targetObjectType"
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                value={targetObjectType}
                onChange={(event) => setTargetObjectType(event.target.value)}
              >
                {definition.allowedTargets.map((objectType) => (
                  <option key={objectType} value={objectType}>
                    {objectType}
                  </option>
                ))}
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
            {targetRequiresPin && targetObjectType === 'WorkItem' ? (
              <label className="text-sm">
                Target WorkItem version
                <input type="hidden" name="targetRevisionKind" value="WORK_ITEM_VERSION" />
                <input
                  name="targetVersion"
                  type="number"
                  min="1"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                  required
                />
              </label>
            ) : null}
            {targetRequiresPin && targetObjectType === 'Document' ? (
              <label className="text-sm">
                Target document revision id
                <input type="hidden" name="targetRevisionKind" value="DOCUMENT_REVISION" />
                <input
                  name="targetRevisionId"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                  required
                />
              </label>
            ) : null}
            {targetRequiresPin && targetObjectType === 'EvidenceBundle' ? (
              <label className="text-sm">
                Target bundle revision id
                <input type="hidden" name="targetRevisionKind" value="EVIDENCE_BUNDLE_REV" />
                <input
                  name="targetRevisionId"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                  required
                />
              </label>
            ) : null}
            {targetRequiresPin && targetObjectType === 'Risk' ? (
              <label className="text-sm">
                Target risk revision id
                <input type="hidden" name="targetRevisionKind" value="RISK_REVISION" />
                <input
                  name="targetRevisionId"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
                  required
                />
              </label>
            ) : null}
          </div>

          <label className="block text-sm">
            Rationale
            <input
              name="sourceRationale"
              className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            />
          </label>

          <Submit>Create</Submit>
          {createState.error ? <p className="text-sm text-danger">{createState.error}</p> : null}
          {createState.created ? (
            <p className="text-sm text-accent">Created {createState.created.id}</p>
          ) : null}
        </form>
      ) : null}

      {retireState.error ? <p className="mt-2 text-sm text-danger">{retireState.error}</p> : null}
      {retireState.retired ? (
        <p className="mt-2 text-sm text-accent">Relationship retired.</p>
      ) : null}
    </section>
  );
}
