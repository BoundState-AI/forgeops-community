// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  RelationshipSuggestionAcceptanceRequestSchema,
  RelationshipSuggestionEditSchema,
  RelationshipSuggestionGenerateResultSchema,
  RelationshipSuggestionKindSchema,
  RelationshipSuggestionProposalSchema,
  RelationshipSuggestionProviderOutputSchema,
} from './suggestions';

const WORK_A = '0190f000-0000-7000-8000-0000000000a1';
const WORK_B = '0190f000-0000-7000-8000-0000000000a2';
const PROPOSAL = '0190f000-0000-7000-8000-000000000003';
const EXECUTION = '0190f000-0000-7000-8000-000000000004';
const REV_A = '0190f000-0000-7000-8000-0000000000b1';

const payload = {
  kind: 'DUPLICATE_WORK' as const,
  relationshipType: 'RELATES_TO' as const,
  source: { objectType: 'WorkItem' as const, objectId: WORK_A, revision: null },
  target: { objectType: 'WorkItem' as const, objectId: WORK_B, revision: null },
  rationale: 'Titles share the same synthetic qualifier tokens.',
  confidence: 0.82,
};

describe('relationship suggestion contracts', () => {
  it('exposes all seven §16.3 suggestion kinds', () => {
    expect(RelationshipSuggestionKindSchema.options).toEqual([
      'DUPLICATE_WORK',
      'MISSING_DEPENDENCY',
      'RELEVANT_REQUIREMENT',
      'AFFECTED_DOCUMENT',
      'LIKELY_REVIEWER',
      'RELATED_PRIOR_DECISION',
      'POSSIBLE_RESOURCE_CONFLICT',
    ]);
  });

  it('accepts a non-authoritative proposal with endpoint citations', () => {
    expect(
      RelationshipSuggestionProposalSchema.parse({
        proposalId: PROPOSAL,
        aiExecutionRecordId: EXECUTION,
        authoritative: false,
        payload,
        citations: [
          { recordKind: 'WORK_ITEM', recordId: WORK_A, revisionId: REV_A },
          { recordKind: 'WORK_ITEM', recordId: WORK_B, revisionId: null },
        ],
        disclaimer: 'Results are limited to your authorized data.',
      }).authoritative,
    ).toBe(false);
  });

  it('rejects acceptance edits that try to carry type or endpoints', () => {
    expect(
      RelationshipSuggestionAcceptanceRequestSchema.safeParse({
        proposalId: PROPOSAL,
        editedPayload: payload,
      }).success,
    ).toBe(false);
    expect(
      RelationshipSuggestionEditSchema.parse({
        rationale: 'Confirmed after human review.',
        confidence: 0.9,
      }).rationale,
    ).toBe('Confirmed after human review.');
  });

  it('rejects authoritative provider output', () => {
    expect(
      RelationshipSuggestionProviderOutputSchema.safeParse({
        authoritative: true,
        suggestions: [payload],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate provider edges before persistence', () => {
    expect(
      RelationshipSuggestionProviderOutputSchema.safeParse({
        authoritative: false,
        suggestions: [payload, payload],
      }).success,
    ).toBe(false);
  });

  it('enforces edit, citation, and rebuilding invariants on every branch', () => {
    const proposal = {
      proposalId: PROPOSAL,
      aiExecutionRecordId: EXECUTION,
      authoritative: false as const,
      payload,
      citations: [
        { recordKind: 'WORK_ITEM' as const, recordId: WORK_A, revisionId: REV_A },
        { recordKind: 'WORK_ITEM' as const, recordId: WORK_B, revisionId: null },
      ],
      disclaimer: 'Results are limited to your authorized data.' as const,
    };

    expect(RelationshipSuggestionEditSchema.safeParse({}).success).toBe(false);
    expect(
      RelationshipSuggestionProviderOutputSchema.safeParse({
        authoritative: false,
        suggestions: [payload],
      }).success,
    ).toBe(true);
    expect(
      RelationshipSuggestionProposalSchema.safeParse({
        ...proposal,
        citations: [proposal.citations[0], proposal.citations[0]],
      }).success,
    ).toBe(false);
    expect(
      RelationshipSuggestionGenerateResultSchema.safeParse({
        proposals: [],
        aiExecutionRecordId: null,
        availability: 'REBUILDING',
        disclaimer: 'Results are limited to your authorized data.',
      }).success,
    ).toBe(true);
    expect(
      RelationshipSuggestionGenerateResultSchema.safeParse({
        proposals: [proposal],
        aiExecutionRecordId: null,
        availability: 'REBUILDING',
        disclaimer: 'Results are limited to your authorized data.',
      }).success,
    ).toBe(false);
    expect(
      RelationshipSuggestionGenerateResultSchema.safeParse({
        proposals: [],
        aiExecutionRecordId: EXECUTION,
        availability: 'REBUILDING',
        disclaimer: 'Results are limited to your authorized data.',
      }).success,
    ).toBe(false);
    expect(
      RelationshipSuggestionGenerateResultSchema.safeParse({
        proposals: [],
        aiExecutionRecordId: null,
        availability: 'READY',
        disclaimer: 'Results are limited to your authorized data.',
      }).success,
    ).toBe(true);
  });
});
