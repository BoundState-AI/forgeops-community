// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { type ReactNode, useEffect, useId, useRef } from 'react';

import { NAVIGATION_SURFACES } from '../cockpit/surface-registry';
import { TOUR_CATALOG } from './catalog';
import type { TourProgress } from './persistence';

export interface TourDialogsProps {
  readonly catalogOpen: boolean;
  readonly paletteOpen: boolean;
  readonly resumeProgress: TourProgress | null;
  readonly staleNotice: boolean;
  readonly onCloseCatalog: () => void;
  readonly onClosePalette: () => void;
  readonly onDismissResume: () => void;
  readonly onDismissStale: () => void;
  readonly onOpenCatalogFromPalette: () => void;
  readonly onResume: (progress: TourProgress) => void;
  readonly onStartOver: (progress: TourProgress) => void;
  readonly onStartTour: (tourId: string) => void;
}

function DialogFrame({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || dialog.current === null) return;
      const focusable = Array.from(
        dialog.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) return;
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === dialog.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || document.activeElement === dialog.current)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [onClose]);

  return (
    <div className="fo-tour-dialog-backdrop" data-forgeops-tour-ui="dialog-backdrop">
      <div
        ref={dialog}
        className="fo-tour-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-forgeops-tour-ui="dialog"
      >
        <div className="fo-tour-dialog-heading">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="fo-btn fo-btn-icon" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function TourDialogs({
  catalogOpen,
  paletteOpen,
  resumeProgress,
  staleNotice,
  onCloseCatalog,
  onClosePalette,
  onDismissResume,
  onDismissStale,
  onOpenCatalogFromPalette,
  onResume,
  onStartOver,
  onStartTour,
}: TourDialogsProps) {
  const root = typeof document === 'undefined' ? null : document.querySelector('.fo-cockpit');
  const resumeTour =
    resumeProgress === null
      ? undefined
      : TOUR_CATALOG.tours.find((tour) => tour.id === resumeProgress.tourId);
  const resumeStepNumber =
    resumeTour === undefined || resumeProgress === null
      ? undefined
      : resumeTour.steps.findIndex((step) => step.id === resumeProgress.stepId) + 1;
  if (root === null) return null;

  return createPortal(
    <>
      {catalogOpen ? (
        <DialogFrame title="Tour ForgeOps" onClose={onCloseCatalog}>
          <p className="fo-tour-dialog-subtitle">
            Guided passes through a live session. Synthetic build, real screens, your permissions.
          </p>
          <div className="fo-tour-catalog">
            {TOUR_CATALOG.tours.map((tour) => (
              <button
                key={tour.id}
                type="button"
                className="fo-tour-catalog-card"
                onClick={() => onStartTour(tour.id)}
              >
                <span>{tour.title}</span>
                <small>{tour.description}</small>
                <b>▸</b>
              </button>
            ))}
          </div>
        </DialogFrame>
      ) : null}

      {paletteOpen ? (
        <DialogFrame title="Command palette" onClose={onClosePalette}>
          <div className="fo-command-list" role="list">
            <button type="button" className="fo-command-item" onClick={onOpenCatalogFromPalette}>
              <span>Tour ForgeOps</span>
              <small>Open guided live-product chapters</small>
            </button>
            {NAVIGATION_SURFACES.filter((surface) => surface.aliasOf === undefined).map(
              (surface) => (
                <Link
                  key={surface.id}
                  href={surface.route}
                  className="fo-command-item"
                  onClick={onClosePalette}
                >
                  <span>{surface.label}</span>
                  <small>{surface.route}</small>
                </Link>
              ),
            )}
          </div>
        </DialogFrame>
      ) : null}

      {resumeProgress !== null ? (
        <DialogFrame title="Resume tour" onClose={onDismissResume}>
          <p className="fo-tour-dialog-subtitle">
            Resume {resumeTour?.title ?? 'this tour'} at step {resumeStepNumber ?? 1} of{' '}
            {resumeTour?.steps.length ?? 1}?
          </p>
          <div className="fo-tour-controls">
            <button
              type="button"
              className="fo-btn fo-btn-primary"
              onClick={() => onResume(resumeProgress)}
            >
              Resume
            </button>
            <button type="button" className="fo-btn" onClick={() => onStartOver(resumeProgress)}>
              Start over
            </button>
            <button type="button" className="fo-btn" onClick={onDismissResume}>
              Dismiss
            </button>
          </div>
        </DialogFrame>
      ) : null}

      {staleNotice ? (
        <DialogFrame title="Saved tour cleared" onClose={onDismissStale}>
          <p className="fo-tour-dialog-subtitle">
            Your saved tour no longer matches this build or scenario, so it was cleared. Start fresh
            from the catalog.
          </p>
          <div className="fo-tour-controls">
            <button
              type="button"
              className="fo-btn fo-btn-primary"
              onClick={() => {
                onDismissStale();
                onOpenCatalogFromPalette();
              }}
            >
              Open catalog
            </button>
            <button type="button" className="fo-btn" onClick={onDismissStale}>
              Dismiss
            </button>
          </div>
        </DialogFrame>
      ) : null}
    </>,
    root,
  );
}
