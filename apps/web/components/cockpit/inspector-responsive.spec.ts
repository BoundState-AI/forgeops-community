// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { COCKPIT_INSPECTOR_ID, Inspector, isInspectorCloseKey } from './inspector';
import {
  CockpitShell,
  type CockpitShellProps,
  isCockpitInspectorModal,
  resolveCockpitInspectorOpen,
  shouldRestoreCockpitInspectorTrigger,
} from './shell';

vi.mock('next/navigation', () => ({ usePathname: () => '/command' }));

const ServerTestCockpitShell = CockpitShell as ComponentType<Omit<CockpitShellProps, 'children'>>;

describe('responsive cockpit inspector', () => {
  it('lets data-inspector=off win over the component display style', () => {
    const markup = renderToStaticMarkup(
      createElement(Inspector, {
        modal: false,
        open: true,
        record: null,
        onClose: vi.fn(),
        onSelectRelated: vi.fn(),
      }),
    );
    const css = readFileSync(new URL('./cockpit.css', import.meta.url), 'utf8');
    const asideOpenTag = markup.slice(0, markup.indexOf('>') + 1);

    expect(asideOpenTag).not.toContain('display:flex');
    expect(css).toMatch(/\.fo-shell > \.fo-inspector \{[\s\S]*?display: flex;/u);
    expect(css).toMatch(/\.fo-shell\[data-inspector='off'\] > \.fo-inspector \{\s*display: none;/u);
  });

  it('renders the server shell fail-closed with disclosure wiring', () => {
    const markup = renderToStaticMarkup(
      createElement(
        ServerTestCockpitShell,
        {
          deployment: { apiCommitId: null, webCommitId: null },
          principal: { displayName: 'Synthetic Operator', roleKeys: [] },
        },
        createElement('a', { href: '#proof' }, 'Proof content'),
      ),
    );
    const shellStart = markup.indexOf('<div class="fo-cockpit fo-shell"');
    const shellOpenTag = markup.slice(shellStart, markup.indexOf('>', shellStart) + 1);
    const toggleOpenTag = markup.slice(
      markup.lastIndexOf('<button', markup.indexOf('Toggle inspector')),
      markup.indexOf('>', markup.indexOf('Toggle inspector')) + 1,
    );
    const inspectorStart = markup.indexOf(`<aside aria-hidden="true"`);
    const inspectorOpenTag = markup.slice(inspectorStart, markup.indexOf('>', inspectorStart) + 1);

    expect(shellOpenTag).toContain('data-inspector="off"');
    expect(toggleOpenTag).toContain(`aria-controls="${COCKPIT_INSPECTOR_ID}"`);
    expect(toggleOpenTag).toContain('aria-expanded="false"');
    expect(inspectorOpenTag).toContain(`id="${COCKPIT_INSPECTOR_ID}"`);
    expect(inspectorOpenTag).not.toContain('role="dialog"');
    expect(inspectorOpenTag).not.toContain('aria-modal');
  });

  it('keeps desktop default behavior docked and makes an explicit narrow open modal', () => {
    expect(resolveCockpitInspectorOpen(null, false)).toBe(true);
    expect(isCockpitInspectorModal(false, true)).toBe(false);
    expect(resolveCockpitInspectorOpen(null, true)).toBe(false);
    expect(resolveCockpitInspectorOpen(true, true)).toBe(true);
    expect(isCockpitInspectorModal(true, true)).toBe(true);
    expect(shouldRestoreCockpitInspectorTrigger(true, false, true)).toBe(true);
    expect(shouldRestoreCockpitInspectorTrigger(true, false, false)).toBe(false);
  });

  it('renders a named modal dialog only for the open narrow presentation', () => {
    const markup = renderToStaticMarkup(
      createElement(Inspector, {
        modal: true,
        open: true,
        record: null,
        onClose: vi.fn(),
        onSelectRelated: vi.fn(),
      }),
    );
    const asideOpenTag = markup.slice(0, markup.indexOf('>') + 1);

    expect(asideOpenTag).toContain('role="dialog"');
    expect(asideOpenTag).toContain('aria-modal="true"');
    expect(asideOpenTag).toContain('aria-labelledby="forgeops-inspector-heading"');
    expect(markup).toContain('id="forgeops-inspector-heading"');
    expect(isInspectorCloseKey('Escape')).toBe(true);
    expect(isInspectorCloseKey('Enter')).toBe(false);
  });
});
