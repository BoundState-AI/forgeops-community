// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Injectable } from '@nestjs/common';
import type { RetrievalRecordKind } from '@forgeops/shared';

import type { RetrievalAuthorizedCandidate } from './ai-retrieval.store';

export const AI_RETRIEVAL_RANKER = Symbol('AI_RETRIEVAL_RANKER');

export interface RankedRetrievalItem {
  recordKind: RetrievalRecordKind;
  recordId: string;
  revisionId: string;
  displayId: string;
  title: string;
  snippet: string;
  rank: number;
}

export interface AiRetrievalRanker {
  rank(input: {
    query: string;
    candidates: readonly RetrievalAuthorizedCandidate[];
    limit: number;
    matchAll?: boolean;
  }): Promise<RankedRetrievalItem[]>;
}

@Injectable()
export class DeterministicAiRetrievalRanker implements AiRetrievalRanker {
  async rank(input: {
    query: string;
    candidates: readonly RetrievalAuthorizedCandidate[];
    limit: number;
    matchAll?: boolean;
  }): Promise<RankedRetrievalItem[]> {
    const tokens = uniqueTokens(input.query);

    return input.candidates
      .map((candidate) => ({
        candidate,
        score: input.matchAll ? 1 : scoreCandidate(candidate, tokens),
      }))
      .filter(({ score }) => score > 0)
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.candidate.title.localeCompare(right.candidate.title) ||
          left.candidate.recordId.localeCompare(right.candidate.recordId),
      )
      .slice(0, input.limit)
      .map(({ candidate, score }) => ({
        recordKind: candidate.recordKind,
        recordId: candidate.recordId,
        revisionId: candidate.revisionId,
        displayId: candidate.displayId,
        title: candidate.title,
        snippet: snippet(candidate.text, tokens),
        rank: score,
      }));
  }
}

function uniqueTokens(query: string): string[] {
  return [...new Set(query.toLocaleLowerCase().split(/\s+/u).filter(Boolean))];
}

function scoreCandidate(
  candidate: RetrievalAuthorizedCandidate,
  tokens: readonly string[],
): number {
  const title = candidate.title.toLocaleLowerCase();
  const text = candidate.text.toLocaleLowerCase();

  return tokens.reduce(
    (score, token) => score + (title.includes(token) ? 3 : 0) + (text.includes(token) ? 1 : 0),
    0,
  );
}

function snippet(text: string, tokens: readonly string[]): string {
  const normalized = text.trim();
  const lower = normalized.toLocaleLowerCase();
  const firstMatch = tokens
    .map((token) => lower.indexOf(token))
    .filter((index) => index >= 0)
    .sort((left, right) => left - right)[0];
  const start = Math.max(0, (firstMatch ?? 0) - 80);
  const excerpt = normalized.slice(start, start + 480).trim();
  return excerpt.length > 0 ? excerpt : 'Authorized record';
}
