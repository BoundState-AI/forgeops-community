// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import BuildInitiationsError from './error';
import BuildInitiationsLoading from './loading';

describe('BUILD-02 route states', () => {
  it('announces protected loading without implying an empty portfolio', () => {
    const html = renderToStaticMarkup(createElement(BuildInitiationsLoading));

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Loading authorized build initiations');
    expect(html).not.toContain('No BUILD-02 drafts');
  });

  it('renders an explicit retryable failure without claiming a successful load', () => {
    const reset = vi.fn();
    const html = renderToStaticMarkup(createElement(BuildInitiationsError, { reset }));

    expect(html).toContain('Build initiation is unavailable');
    expect(html).toContain('No empty result or successful save is being inferred.');
    expect(html).toContain('Retry');
    expect(html).toContain('Return to projects');
  });
});
