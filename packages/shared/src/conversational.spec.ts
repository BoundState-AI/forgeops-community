// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ConversationalAnswerSchema,
  DecisionDraftPayloadSchema,
  DecisionDraftProviderOutputSchema,
  DecisionDraftRequestSchema,
} from './conversational';

const citation = {
  recordKind: 'WORK_ITEM' as const,
  recordId: '0190f000-0000-7000-8000-000000000001',
  revisionId: '0190f000-0000-7000-8000-000000000002',
};

describe('conversational contracts', () => {
  it('requires grounding for every non-missing claim and rejects foreign citations', () => {
    const base = {
      queryClass: 'GENERAL_RETRIEVAL' as const,
      claims: [
        { category: 'AUTHORITATIVE_FACT' as const, text: 'Synthetic fact.', citations: [citation] },
      ],
      citations: [citation],
      availability: 'READY' as const,
      disclaimer: 'Results are limited to your authorized data.' as const,
      aiExecutionRecordId: '0190f000-0000-7000-8000-000000000003',
    };

    expect(ConversationalAnswerSchema.safeParse(base).success).toBe(true);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...base,
        claims: [{ ...base.claims[0], citations: [] }],
      }).success,
    ).toBe(false);
    expect(ConversationalAnswerSchema.safeParse({ ...base, citations: [] }).success).toBe(false);
  });

  it('permits missing-information claims only without citations', () => {
    const missingAnswer = {
      queryClass: 'WHAT_IS_WAITING_ON_ME',
      claims: [
        { category: 'MISSING_INFORMATION', text: 'No assigned work was found.', citations: [] },
      ],
      citations: [],
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      aiExecutionRecordId: null,
    };
    expect(ConversationalAnswerSchema.safeParse(missingAnswer).success).toBe(true);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...missingAnswer,
        claims: [{ ...missingAnswer.claims[0], citations: [citation] }],
        citations: [citation],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate, foreign, and unused citation envelope entries', () => {
    const secondCitation = {
      ...citation,
      recordId: '0190f000-0000-7000-8000-000000000004',
      revisionId: '0190f000-0000-7000-8000-000000000005',
    };
    const base = {
      queryClass: 'GENERAL_RETRIEVAL' as const,
      claims: [
        { category: 'AUTHORITATIVE_FACT' as const, text: 'Synthetic fact.', citations: [citation] },
      ],
      citations: [citation],
      availability: 'READY' as const,
      disclaimer: 'Results are limited to your authorized data.' as const,
      aiExecutionRecordId: '0190f000-0000-7000-8000-000000000003',
    };

    expect(
      ConversationalAnswerSchema.safeParse({ ...base, citations: [citation, citation] }).success,
    ).toBe(false);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...base,
        claims: [{ ...base.claims[0], citations: [citation, citation] }],
      }).success,
    ).toBe(false);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...base,
        citations: [citation, secondCitation],
      }).success,
    ).toBe(false);
  });

  it('rejects empty ready answers and every partial rebuilding response', () => {
    const rebuilding = {
      queryClass: 'GENERAL_RETRIEVAL' as const,
      claims: [],
      citations: [],
      availability: 'REBUILDING' as const,
      disclaimer: 'Results are limited to your authorized data.' as const,
      aiExecutionRecordId: null,
    };

    expect(ConversationalAnswerSchema.safeParse(rebuilding).success).toBe(true);
    expect(
      ConversationalAnswerSchema.safeParse({ ...rebuilding, availability: 'READY' }).success,
    ).toBe(false);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...rebuilding,
        claims: [
          { category: 'MISSING_INFORMATION', text: 'Synthetic missing fact.', citations: [] },
        ],
      }).success,
    ).toBe(false);
    expect(
      ConversationalAnswerSchema.safeParse({ ...rebuilding, citations: [citation] }).success,
    ).toBe(false);
    expect(
      ConversationalAnswerSchema.safeParse({
        ...rebuilding,
        aiExecutionRecordId: '0190f000-0000-7000-8000-000000000006',
      }).success,
    ).toBe(false);
  });

  it('forces decision drafts to remain non-authoritative with one selected alternative', () => {
    const output = {
      authoritative: false as const,
      question: 'Which synthetic option should be selected?',
      context: null,
      constraints: null,
      selectedOption: 'Option A',
      rationale: 'The authorized record supports Option A.',
      evidenceSummary: null,
      dissentOrUncertainty: 'A person must accept or modify this proposal.',
      reconsiderationTrigger: null,
      alternatives: [
        { label: 'Option A', description: null, selected: true },
        { label: 'Option B', description: null, selected: false },
      ],
      citations: [citation],
    };
    expect(DecisionDraftProviderOutputSchema.safeParse(output).success).toBe(true);
    expect(
      DecisionDraftProviderOutputSchema.safeParse({ ...output, authoritative: true }).success,
    ).toBe(false);
    expect(
      DecisionDraftProviderOutputSchema.safeParse({
        ...output,
        alternatives: output.alternatives.map((alternative) => ({
          ...alternative,
          selected: false,
        })),
      }).success,
    ).toBe(false);
    expect(
      DecisionDraftProviderOutputSchema.safeParse({ ...output, selectedOption: 'Option B' })
        .success,
    ).toBe(false);
  });

  it('rejects duplicate consulted people in a draft request', () => {
    const personId = '0190f000-0000-7000-8000-000000000010';
    expect(
      DecisionDraftRequestSchema.safeParse({
        instruction: 'Draft a synthetic decision.',
        groundingQuery: 'synthetic decision basis',
        scope: { kind: 'ORGANIZATION' },
        projectId: '0190f000-0000-7000-8000-000000000011',
        decisionOwnerPersonId: personId,
        decisionAuthorityPersonId: '0190f000-0000-7000-8000-000000000012',
        decisionDate: '2026-08-16T00:00:00.000Z',
        consultedPersonIds: [personId, personId],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate consulted people in an accepted draft payload', () => {
    const personId = '0190f000-0000-7000-8000-000000000010';
    expect(
      DecisionDraftPayloadSchema.safeParse({
        question: 'Which synthetic option should be selected?',
        context: null,
        constraints: null,
        selectedOption: 'Option A',
        rationale: 'The authorized record supports Option A.',
        evidenceSummary: null,
        dissentOrUncertainty: null,
        reconsiderationTrigger: null,
        alternatives: [{ label: 'Option A', description: null, selected: true }],
        projectId: '0190f000-0000-7000-8000-000000000011',
        decisionOwnerPersonId: personId,
        decisionAuthorityPersonId: '0190f000-0000-7000-8000-000000000012',
        decisionDate: '2026-08-16T00:00:00.000Z',
        reviewDate: null,
        consultedPersonIds: [personId, personId],
      }).success,
    ).toBe(false);
  });
});
