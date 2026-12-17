// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { NarrativeDocumentContent, NarrativeDocumentKind } from '@forgeops/shared';

/**
 * The authoring form's shape for one kind: every scalar narrative section is
 * its own labeled field, and the one structured array section is authored as
 * pretty-printed JSON validated against the kind's shared Zod schema. This
 * module is plain data shared by the client form and the server actions.
 */
export interface NarrativeSectionField {
  name: string;
  label: string;
}

export const NARRATIVE_KIND_LABELS: Record<NarrativeDocumentKind, string> = {
  IMPLEMENTATION_GUIDE: 'Implementation guide',
  CLOSURE_ROADMAP: 'Closure roadmap',
};

export const NARRATIVE_SECTION_FIELDS: Record<
  NarrativeDocumentKind,
  readonly NarrativeSectionField[]
> = {
  IMPLEMENTATION_GUIDE: [
    { name: 'purpose', label: 'Purpose' },
    { name: 'translationRules', label: 'Translation rules' },
  ],
  CLOSURE_ROADMAP: [
    { name: 'managementObjective', label: 'Management objective' },
    { name: 'releaseGates', label: 'Release gates' },
    { name: 'criticalPath', label: 'Critical path' },
    { name: 'firstTenDays', label: 'First ten days' },
    { name: 'programControls', label: 'Program controls' },
  ],
};

export const NARRATIVE_ENTRIES_FIELD: Record<NarrativeDocumentKind, NarrativeSectionField> = {
  IMPLEMENTATION_GUIDE: { name: 'requirementNarratives', label: 'Requirement narratives' },
  CLOSURE_ROADMAP: { name: 'gates', label: 'Gates' },
};

/** What the person typed, kept verbatim so a rejected save loses nothing. */
export interface SubmittedNarrativeDocumentContent {
  title: string;
  sections: Record<string, string>;
  entriesJson: string;
}

export function submittedFromContent(
  content: NarrativeDocumentContent,
): SubmittedNarrativeDocumentContent {
  const authored = content as unknown as Record<string, string | null>;
  const sections: Record<string, string> = {};

  for (const field of NARRATIVE_SECTION_FIELDS[content.kind]) {
    sections[field.name] = authored[field.name] ?? '';
  }

  const entries =
    content.kind === 'IMPLEMENTATION_GUIDE' ? content.requirementNarratives : content.gates;

  return {
    title: content.title,
    sections,
    entriesJson: JSON.stringify(entries, null, 2),
  };
}
