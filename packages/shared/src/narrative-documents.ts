// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * Narrative documents are human-authored Word deliverables layered over one
 * immutable frozen MatrixRevision — the implementation guide and the gap
 * closure roadmap from the originating tailoring workflow ([D-0051]). A draft
 * never alters the frozen record or re-interprets its status, and it is
 * intentionally free of model or assistant fields: the assistant may inform
 * the author, but only human-authored content enters a draft.
 */
export const NarrativeDocumentKindSchema = z.enum(['IMPLEMENTATION_GUIDE', 'CLOSURE_ROADMAP']);
export type NarrativeDocumentKind = z.infer<typeof NarrativeDocumentKindSchema>;

const NarrativeText = (max: number) => z.string().trim().min(1).max(max);
const NarrativeSection = NarrativeText(20_000).nullable();

/**
 * Authored commentary for one requirement in the frozen revision. Frozen
 * facts (verbatim text, assessment, evidence, gaps) come from the revision at
 * render time; these fields carry only what a human adds around them.
 */
export const RequirementNarrativeSchema = z
  .object({
    sourceRequirementId: z.uuid(),
    whyItExists: NarrativeSection,
    currentPosition: NarrativeSection,
    requiredAction: NarrativeSection,
    closureTest: NarrativeSection,
  })
  .strict()
  .refine(
    (value) =>
      value.whyItExists !== null ||
      value.currentPosition !== null ||
      value.requiredAction !== null ||
      value.closureTest !== null,
    { message: 'A requirement narrative must carry at least one authored section.' },
  );
export type RequirementNarrative = z.infer<typeof RequirementNarrativeSchema>;

export const ImplementationGuideContentSchema = z
  .object({
    kind: z.literal('IMPLEMENTATION_GUIDE'),
    title: NarrativeText(200),
    purpose: NarrativeSection,
    translationRules: NarrativeSection,
    requirementNarratives: z
      .array(RequirementNarrativeSchema)
      .max(2_000)
      .default([])
      .refine(
        (narratives) =>
          new Set(narratives.map((narrative) => narrative.sourceRequirementId)).size ===
          narratives.length,
        { message: 'Each requirement may carry at most one narrative entry.' },
      ),
  })
  .strict();
export type ImplementationGuideContent = z.infer<typeof ImplementationGuideContentSchema>;

export const RoadmapWorkPackageSchema = z
  .object({
    code: NarrativeText(40),
    title: NarrativeText(200),
    narrative: NarrativeSection,
    /** Frozen gaps this package closes; membership is validated server-side. */
    gapIds: z.array(z.uuid()).max(200).default([]),
  })
  .strict();
export type RoadmapWorkPackage = z.infer<typeof RoadmapWorkPackageSchema>;

export const RoadmapGateSchema = z
  .object({
    name: NarrativeText(200),
    workPackages: z
      .array(RoadmapWorkPackageSchema)
      .max(100)
      .default([])
      .refine((packages) => new Set(packages.map((item) => item.code)).size === packages.length, {
        message: 'Work-package codes must be unique within a gate.',
      }),
  })
  .strict();
export type RoadmapGate = z.infer<typeof RoadmapGateSchema>;

export const ClosureRoadmapContentSchema = z
  .object({
    kind: z.literal('CLOSURE_ROADMAP'),
    title: NarrativeText(200),
    managementObjective: NarrativeSection,
    releaseGates: NarrativeSection,
    criticalPath: NarrativeSection,
    firstTenDays: NarrativeSection,
    programControls: NarrativeSection,
    gates: z
      .array(RoadmapGateSchema)
      .max(50)
      .default([])
      .refine((gates) => new Set(gates.map((gate) => gate.name)).size === gates.length, {
        message: 'Gate names must be unique.',
      }),
  })
  .strict();
export type ClosureRoadmapContent = z.infer<typeof ClosureRoadmapContentSchema>;

export const NarrativeDocumentContentSchema = z.discriminatedUnion('kind', [
  ImplementationGuideContentSchema,
  ClosureRoadmapContentSchema,
]);
export type NarrativeDocumentContent = z.infer<typeof NarrativeDocumentContentSchema>;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IsoDateTimeSchema = z.iso.datetime();

/** Exact DOCX bytes rendered for one committed draft version. */
export const NarrativeDocumentArtifactSchema = z
  .object({
    id: z.uuid(),
    narrativeDocumentDraftId: z.uuid(),
    version: z.number().int().positive(),
    format: z.literal('DOCX'),
    contentSha256: Sha256Schema,
    rendererVersion: z.string().trim().min(1).max(80),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type NarrativeDocumentArtifact = z.infer<typeof NarrativeDocumentArtifactSchema>;

/** A mutable draft never edits the MatrixRevision itself. */
export const NarrativeDocumentDraftSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    matrixRevisionId: z.uuid(),
    kind: NarrativeDocumentKindSchema,
    version: z.number().int().positive(),
    content: NarrativeDocumentContentSchema,
    createdByPersonId: z.uuid(),
    createdAt: IsoDateTimeSchema,
    updatedByPersonId: z.uuid(),
    updatedAt: IsoDateTimeSchema,
    artifacts: z.array(NarrativeDocumentArtifactSchema).default([]),
  })
  .strict()
  .refine((draft) => draft.content.kind === draft.kind, {
    message: 'Draft content must match the draft kind.',
  });
export type NarrativeDocumentDraft = z.infer<typeof NarrativeDocumentDraftSchema>;

export const NarrativeDocumentCreateRequestSchema = z
  .object({
    matrixRevisionId: z.uuid(),
    kind: NarrativeDocumentKindSchema,
  })
  .strict();
export type NarrativeDocumentCreateRequest = z.infer<typeof NarrativeDocumentCreateRequestSchema>;

export const NarrativeDocumentUpdateRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    content: NarrativeDocumentContentSchema,
  })
  .strict();
export type NarrativeDocumentUpdateRequest = z.infer<typeof NarrativeDocumentUpdateRequestSchema>;

export const NarrativeDocumentDraftPathSchema = z
  .object({ narrativeDocumentDraftId: z.uuid() })
  .strict();
export type NarrativeDocumentDraftPath = z.infer<typeof NarrativeDocumentDraftPathSchema>;

export const NarrativeDocumentArtifactPathSchema = z
  .object({
    narrativeDocumentDraftId: z.uuid(),
    version: z.coerce.number().int().positive(),
  })
  .strict();
export type NarrativeDocumentArtifactPath = z.infer<typeof NarrativeDocumentArtifactPathSchema>;

export const NarrativeDocumentSelectorSchema = z
  .object({
    matrixRevisionId: z.uuid(),
    kind: NarrativeDocumentKindSchema,
  })
  .strict();
export type NarrativeDocumentSelector = z.infer<typeof NarrativeDocumentSelectorSchema>;

/** The initial authored state for a just-created draft of the given kind. */
export function defaultNarrativeDocumentContent(
  kind: NarrativeDocumentKind,
): NarrativeDocumentContent {
  if (kind === 'IMPLEMENTATION_GUIDE') {
    return {
      kind,
      title: 'Requirement implementation guide',
      purpose: null,
      translationRules: null,
      requirementNarratives: [],
    };
  }

  return {
    kind,
    title: 'Gap closure roadmap',
    managementObjective: null,
    releaseGates: null,
    criticalPath: null,
    firstTenDays: null,
    programControls: null,
    gates: [],
  };
}
