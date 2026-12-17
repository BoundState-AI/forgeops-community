// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import {
  ApplicabilitySchema,
  type TailoringAssessment,
  type TailoringEvidenceArtifact,
  type TailoringScheme,
} from '@forgeops/shared';

import { assessmentCodeSelectionModel } from './assessment-code-selection';
import { recordTailoringAssessmentAction, type AssessmentActionState } from './actions';
import { ApplicabilityApprovalFields } from './applicability-approval-fields';
import { EvidenceFields } from './evidence-fields';

interface AssessmentFormProps {
  projectId: string;
  requirementSetId: string;
  sourceRequirementId: string;
  currentAssessment: TailoringAssessment | null;
  activeTailoringScheme: TailoringScheme | null;
  evidenceArtifacts: readonly TailoringEvidenceArtifact[];
}

const initialState: AssessmentActionState = {};

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function SaveButton() {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Saving…' : 'Save assessment'}
    </button>
  );
}

function AssessmentCodeField({
  currentAssessment,
  activeTailoringScheme,
  restoredCode,
  restoredTailoringSchemeId,
}: {
  currentAssessment: TailoringAssessment | null;
  activeTailoringScheme: TailoringScheme | null;
  restoredCode: string;
  restoredTailoringSchemeId: string | null;
}) {
  const model = assessmentCodeSelectionModel({
    currentAssessment,
    activeTailoringScheme,
    restoredCode,
    restoredTailoringSchemeId,
  });
  const [selectedValue, setSelectedValue] = useState(model.initialChoice.value);
  const selectedChoice =
    model.choices.find((choice) => choice.value === selectedValue) ?? model.initialChoice;
  const selectedDefinition =
    selectedChoice.kind === 'ACTIVE'
      ? (activeTailoringScheme?.codes.find((definition) => definition.id === selectedChoice.code) ??
        null)
      : null;
  const hasLegacyUnboundCode =
    currentAssessment?.tailoringSchemeId === null && currentAssessment?.code !== null;
  const { pending } = useFormStatus();

  return (
    <>
      <input
        name="tailoringSchemeId"
        type="hidden"
        value={selectedChoice.tailoringSchemeId ?? ''}
      />
      <input name="code" type="hidden" value={selectedChoice.code} />

      <label className="grid gap-1 text-sm" htmlFor="tailoring-code">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Tailoring code (optional)
        </span>
        <select
          className="rounded-md border border-line bg-background px-3 py-2"
          disabled={pending}
          id="tailoring-code"
          onChange={(event) => {
            setSelectedValue(event.target.value);
          }}
          value={selectedChoice.value}
        >
          {model.choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>

      {activeTailoringScheme ? (
        <p className="m-0 text-sm text-muted">
          Code IDs are defined by the active “{activeTailoringScheme.name}” scheme.
        </p>
      ) : null}

      {selectedDefinition ? (
        <p className="m-0 rounded-md border border-line bg-surface-raised px-3 py-2 text-sm text-muted">
          <span className="font-semibold text-foreground">Selected semantics:</span>{' '}
          {[
            selectedDefinition.requiresRationale ? 'rationale required' : 'rationale optional',
            selectedDefinition.requiresEvidence ? 'evidence required' : null,
            selectedDefinition.countsAsGap ? 'creates a gap' : null,
            selectedDefinition.requiresExternalAcceptance ? 'external acceptance required' : null,
            selectedDefinition.isTerminal ? 'terminal classification' : null,
          ]
            .filter((value): value is string => value !== null)
            .join(' · ')}
        </p>
      ) : null}

      {model.historicalChoice && currentAssessment?.tailoringSchemeId ? (
        <p className="m-0 text-sm text-muted">
          Keeping the recorded “{model.historicalChoice.code}” code keeps its historical scheme.
          Choosing a code from the active scheme, or no code, moves this assessment to the active
          vocabulary.
        </p>
      ) : null}

      {hasLegacyUnboundCode ? (
        <p className="m-0 text-sm text-warning">
          This historical code is not associated with a tailoring scheme.{' '}
          {activeTailoringScheme
            ? 'Choose an active code to create a superseding assessment under the active scheme, or choose no code to clear it.'
            : 'Choose no code to clear it; a new code requires an active tailoring scheme.'}
        </p>
      ) : !selectedChoice.tailoringSchemeId ? (
        <p className="m-0 text-sm text-warning">
          No active tailoring scheme is available, so this assessment cannot assign a code.
        </p>
      ) : null}
    </>
  );
}

/**
 * One deliberately small editor, opened for the selected row only. Rendering a
 * form for every requirement would make a large corpus slow and would create
 * dozens of stale predecessor values before a person makes their first change.
 */
export function AssessmentForm({
  projectId,
  requirementSetId,
  sourceRequirementId,
  currentAssessment,
  activeTailoringScheme,
  evidenceArtifacts,
}: AssessmentFormProps) {
  const [state, formAction] = useActionState(recordTailoringAssessmentAction, initialState);
  const submitted = state.submitted;
  const applicability =
    submitted?.applicability ?? currentAssessment?.applicability ?? 'UNDETERMINED';
  const [selectedApplicability, setSelectedApplicability] = useState(applicability);
  const rationale = submitted?.rationale ?? currentAssessment?.rationale ?? '';
  const restoredCode = submitted?.code ?? currentAssessment?.code ?? '';
  const restoredTailoringSchemeId = submitted
    ? submitted.tailoringSchemeId
    : restoredCode === ''
      ? (activeTailoringScheme?.id ?? null)
      : (currentAssessment?.tailoringSchemeId ?? null);
  const selectionKey = [
    currentAssessment?.id ?? '',
    currentAssessment?.tailoringSchemeId ?? '',
    currentAssessment?.code ?? '',
    activeTailoringScheme?.id ?? '',
    activeTailoringScheme?.codes.map((definition) => definition.id).join(','),
    restoredCode,
    restoredTailoringSchemeId ?? '',
  ].join('\u0000');
  const reloadRequired = state.reloadRequired === true;

  return (
    <form action={formAction} className="grid gap-4" data-testid="tailoring-assessment-form">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="requirementSetId" type="hidden" value={requirementSetId} />
      <input name="sourceRequirementId" type="hidden" value={sourceRequirementId} />
      {/* The API treats this as an optimistic predecessor, never as a blind edit. */}
      <input name="supersedesAssessmentId" type="hidden" value={currentAssessment?.id ?? ''} />

      <label className="grid gap-1 text-sm" htmlFor="tailoring-applicability">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Applicability
        </span>
        <select
          className="rounded-md border border-line bg-background px-3 py-2"
          id="tailoring-applicability"
          name="applicability"
          onChange={(event) => {
            setSelectedApplicability(event.target.value);
          }}
          value={selectedApplicability}
        >
          {ApplicabilitySchema.options.map((option) => (
            <option key={option} value={option}>
              {option.toLowerCase().replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </label>

      <ApplicabilityApprovalFields
        defaultRequestId={submitted?.applicabilityRequestId}
        idPrefix={`assessment-${sourceRequirementId}`}
        isNotApplicable={selectedApplicability === 'NOT_APPLICABLE'}
      />

      <AssessmentCodeField
        key={selectionKey}
        activeTailoringScheme={activeTailoringScheme}
        currentAssessment={currentAssessment}
        restoredCode={restoredCode}
        restoredTailoringSchemeId={restoredTailoringSchemeId}
      />

      <label className="grid gap-1 text-sm" htmlFor="tailoring-rationale">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Rationale (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={rationale}
          id="tailoring-rationale"
          key={`rationale-${rationale}`}
          name="rationale"
          rows={4}
        />
      </label>

      <EvidenceFields
        artifacts={evidenceArtifacts}
        defaultArtifactDocumentRevisionId={submitted?.evidenceArtifactDocumentRevisionId}
        defaultSourceLabel={submitted?.evidenceSourceLabel}
        defaultSummary={submitted?.evidenceSummary}
        idPrefix={`assessment-${sourceRequirementId}`}
      />

      {reloadRequired ? (
        <Link
          className="w-fit rounded-md border border-warning/50 px-4 py-2 text-sm font-semibold text-warning hover:border-warning"
          href={matrixPath(projectId, requirementSetId)}
        >
          Reload matrix before saving
        </Link>
      ) : (
        <SaveButton />
      )}

      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      {state.saved ? (
        <p className="m-0 text-sm text-muted" role="status">
          Assessment saved.
        </p>
      ) : null}
    </form>
  );
}
