// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useEffect } from 'react';

import { Icon } from '../cockpit/icon';
import { useOptionalTourControls } from './provider';

export function TourShellControls() {
  const controls = useOptionalTourControls();

  useEffect(() => {
    if (controls === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        controls.openCommandPalette();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controls]);

  if (controls === null) return null;

  return (
    <>
      <button type="button" className="fo-btn fo-tour-launch" onClick={controls.openCatalog}>
        Tour ForgeOps
      </button>
      <button
        type="button"
        className="fo-btn fo-btn-icon fo-hide-mobile"
        aria-label="Open command palette"
        title="Command palette (Ctrl+K)"
        onClick={controls.openCommandPalette}
      >
        <Icon name="search" size={15} />
      </button>
    </>
  );
}
