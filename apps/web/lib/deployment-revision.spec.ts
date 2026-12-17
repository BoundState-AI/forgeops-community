// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { resolveWebCommitId } from './deployment-revision';

describe('FC-00: frontend deployment revision', () => {
  it('prefers the immutable platform revision over a custom fallback', () => {
    expect(
      resolveWebCommitId({
        FORGEOPS_WEB_COMMIT_SHA: 'EFA4C442000952E81C142C95C650ABFDDADD5D3F',
        VERCEL_GIT_COMMIT_SHA: '7080a3e34add5d3fefa4c442000952e81c142c95',
      }),
    ).toBe('7080a3e34add5d3fefa4c442000952e81c142c95');
  });

  it('renders unknown rather than accepting a mutable deployment label', () => {
    expect(resolveWebCommitId({ FORGEOPS_WEB_COMMIT_SHA: 'production-latest' })).toBeNull();
  });
});
