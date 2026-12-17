// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ClosureRoadmapContentSchema,
  ImplementationGuideContentSchema,
  NarrativeDocumentDraftSchema,
  NarrativeDocumentUpdateRequestSchema,
  defaultNarrativeDocumentContent,
} from './narrative-documents';

const REQUIREMENT = '0190f000-0000-7000-8000-0000000000b0';
const OTHER_REQUIREMENT = '0190f000-0000-7000-8000-0000000000b1';

describe('narrative document contracts', () => {
  it('provides a valid default authored state for both kinds', () => {
    expect(
      ImplementationGuideContentSchema.safeParse(
        defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
      ).success,
    ).toBe(true);
    expect(
      ClosureRoadmapContentSchema.safeParse(defaultNarrativeDocumentContent('CLOSURE_ROADMAP'))
        .success,
    ).toBe(true);
  });

  it('rejects an empty requirement narrative and duplicate requirement entries', () => {
    const empty = {
      sourceRequirementId: REQUIREMENT,
      whyItExists: null,
      currentPosition: null,
      requiredAction: null,
      closureTest: null,
    };
    expect(
      ImplementationGuideContentSchema.safeParse({
        ...defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
        requirementNarratives: [empty],
      }).success,
    ).toBe(false);

    const authored = { ...empty, whyItExists: 'The control exists to bound process drift.' };
    expect(
      ImplementationGuideContentSchema.safeParse({
        ...defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
        requirementNarratives: [authored, { ...authored }],
      }).success,
    ).toBe(false);
    expect(
      ImplementationGuideContentSchema.safeParse({
        ...defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
        requirementNarratives: [authored, { ...authored, sourceRequirementId: OTHER_REQUIREMENT }],
      }).success,
    ).toBe(true);
  });

  it('rejects duplicate gate names and duplicate work-package codes within a gate', () => {
    const base = defaultNarrativeDocumentContent('CLOSURE_ROADMAP');
    const workPackage = {
      code: 'GOV-01',
      title: 'Contract authority and tailoring',
      narrative: 'Establish the tailoring authority chain.',
      gapIds: [],
    };

    expect(
      ClosureRoadmapContentSchema.safeParse({
        ...base,
        gates: [
          { name: 'Gate 0 - Governance', workPackages: [workPackage] },
          { name: 'Gate 0 - Governance', workPackages: [] },
        ],
      }).success,
    ).toBe(false);
    expect(
      ClosureRoadmapContentSchema.safeParse({
        ...base,
        gates: [{ name: 'Gate 0 - Governance', workPackages: [workPackage, { ...workPackage }] }],
      }).success,
    ).toBe(false);
  });

  it('requires draft content to match the draft kind', () => {
    const draft = {
      id: '0190f000-0000-7000-8000-0000000000b2',
      organizationId: '0190f000-0000-7000-8000-0000000000b3',
      matrixRevisionId: '0190f000-0000-7000-8000-0000000000b4',
      kind: 'CLOSURE_ROADMAP',
      version: 1,
      content: defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
      createdByPersonId: '0190f000-0000-7000-8000-0000000000b5',
      createdAt: '2026-08-07T12:00:00.000Z',
      updatedByPersonId: '0190f000-0000-7000-8000-0000000000b5',
      updatedAt: '2026-08-07T12:00:00.000Z',
      artifacts: [],
    };

    expect(NarrativeDocumentDraftSchema.safeParse(draft).success).toBe(false);
    expect(
      NarrativeDocumentDraftSchema.safeParse({
        ...draft,
        content: defaultNarrativeDocumentContent('CLOSURE_ROADMAP'),
      }).success,
    ).toBe(true);
  });

  it('accepts an update only with a positive expected version and well-formed content', () => {
    expect(
      NarrativeDocumentUpdateRequestSchema.safeParse({
        expectedVersion: 0,
        content: defaultNarrativeDocumentContent('CLOSURE_ROADMAP'),
      }).success,
    ).toBe(false);
    expect(
      NarrativeDocumentUpdateRequestSchema.safeParse({
        expectedVersion: 2,
        content: defaultNarrativeDocumentContent('IMPLEMENTATION_GUIDE'),
      }).success,
    ).toBe(true);
  });
});
