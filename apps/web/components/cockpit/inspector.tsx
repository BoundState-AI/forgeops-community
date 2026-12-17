// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useEffect, useRef, useState } from 'react';

import { StateChip, Tag } from './chip';
import { Icon } from './icon';
import type { InspectorRecord } from './inspector-record';

export const COCKPIT_INSPECTOR_ID = 'forgeops-inspector';
const COCKPIT_INSPECTOR_HEADING_ID = 'forgeops-inspector-heading';

export function isInspectorCloseKey(key: string): boolean {
  return key === 'Escape';
}

function SectionLabel({ children }: { readonly children: string }) {
  return (
    <div
      style={{
        font: '600 9px var(--mono)',
        letterSpacing: '.12em',
        color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
        padding: '10px 12px 4px',
      }}
    >
      {children}
    </div>
  );
}

function DigestFooter({ digest }: { readonly digest: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div
      style={{
        marginTop: 'auto',
        borderTop: '1px solid var(--color-divider)',
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        background: 'var(--color-neutral-100)',
      }}
    >
      <span
        style={{
          font: '600 8px var(--mono)',
          letterSpacing: '.1em',
          color: 'color-mix(in srgb, var(--color-text) 45%, transparent)',
        }}
      >
        DIGEST
      </span>
      <span
        className="fo-truncate"
        style={{
          font: '400 9.5px var(--mono)',
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
          flex: 1,
        }}
      >
        {digest}
      </span>
      <button
        type="button"
        className="fo-btn fo-btn-secondary"
        style={{ height: 22, padding: '0 7px', font: '500 9.5px var(--mono)' }}
        onClick={() => {
          // navigator.clipboard is absent on insecure origins and in some
          // embedded webviews. The digest stays selectable on screen either way,
          // so a failed copy degrades to "select it yourself" rather than to an
          // unhandled rejection in the console.
          void navigator.clipboard
            ?.writeText(digest)
            .then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => setCopied(false));
        }}
      >
        <Icon name="copy" size={11} />
        {copied ? 'copied' : 'copy'}
      </button>
    </div>
  );
}

export interface InspectorProps {
  readonly modal: boolean;
  readonly open: boolean;
  readonly record: InspectorRecord | null;
  readonly onSelectRelated: (key: string) => void;
  readonly onClose: () => void;
}

export function Inspector({ modal, open, record, onSelectRelated, onClose }: InspectorProps) {
  const closeButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!modal || !open) return;

    closeButton.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (!isInspectorCloseKey(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [modal, onClose, open]);

  return (
    <aside
      aria-hidden={open ? undefined : true}
      aria-labelledby={COCKPIT_INSPECTOR_HEADING_ID}
      aria-modal={modal ? true : undefined}
      className="fo-inspector"
      id={COCKPIT_INSPECTOR_ID}
      role={modal ? 'dialog' : undefined}
      style={{
        flexDirection: 'column',
        borderLeft: '1px solid var(--color-divider)',
        background: 'var(--color-bg)',
        overflow: 'auto',
        minWidth: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          borderBottom: '1px solid var(--color-divider)',
          position: 'sticky',
          top: 0,
          background: 'var(--color-bg)',
          zIndex: 1,
        }}
      >
        <h2 className="fo-panel-title" id={COCKPIT_INSPECTOR_HEADING_ID} style={{ margin: 0 }}>
          INSPECTOR
        </h2>
        <button
          type="button"
          aria-label="Close inspector"
          className="fo-btn fo-btn-secondary"
          style={{ marginLeft: 'auto', width: 24, height: 24, padding: 0 }}
          onClick={onClose}
          ref={closeButton}
        >
          <Icon name="x" size={13} />
        </button>
      </div>

      {record === null ? (
        // An explicit empty state, never a blank panel. A blank right-hand column
        // reads as "this record has nothing" rather than "nothing is selected".
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <div
            style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-neutral-400)' }}
          >
            <Icon name="eye" size={22} />
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 10 }}>Nothing selected</div>
          <div
            style={{
              fontSize: 11.5,
              lineHeight: 1.55,
              color: 'color-mix(in srgb, var(--color-text) 58%, transparent)',
              marginTop: 5,
            }}
          >
            Select any row, tile, chip, or citation to load that record here with its authority and
            relationships.
          </div>
        </div>
      ) : (
        <>
          <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-divider)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <Tag>{record.tag}</Tag>
              <StateChip label={record.state} tone={record.tone} size="sm" />
            </div>
            <div
              style={{
                font: '600 13px var(--mono)',
                color: 'var(--color-accent-800)',
                marginTop: 7,
              }}
            >
              {record.id}
            </div>
            <div style={{ fontSize: 12.5, lineHeight: 1.45, marginTop: 2 }}>{record.title}</div>
          </div>

          {record.fields.length > 0 ? (
            <>
              <SectionLabel>FIELDS</SectionLabel>
              <div style={{ padding: '0 12px 8px' }}>
                {record.fields.map(([key, value]) => (
                  <div
                    key={key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '112px minmax(0, 1fr)',
                      gap: 8,
                      padding: '4.5px 0',
                      borderBottom:
                        '1px solid color-mix(in srgb, var(--color-text) 5%, transparent)',
                    }}
                  >
                    <span
                      style={{
                        font: '500 9.5px var(--mono)',
                        color: 'color-mix(in srgb, var(--color-text) 50%, transparent)',
                      }}
                    >
                      {key}
                    </span>
                    <span style={{ font: '500 11px var(--mono)', wordBreak: 'break-word' }}>
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <SectionLabel>AUTHORITY</SectionLabel>
          <div style={{ padding: '0 12px 10px' }}>
            <div
              style={{
                border: '1px solid var(--color-accent-300)',
                background: 'color-mix(in srgb, var(--color-accent-100) 60%, transparent)',
                padding: '8px 10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span
                  style={{
                    font: '600 8.5px var(--mono)',
                    letterSpacing: '.1em',
                    color: 'var(--color-accent-700)',
                  }}
                >
                  SEAT
                </span>
                <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {record.authority.seat}
                </span>
              </div>
              <div style={{ fontSize: 11.5, lineHeight: 1.5, marginTop: 5 }}>
                {record.authority.canAct}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  marginTop: 7,
                  paddingTop: 6,
                  borderTop: '1px solid var(--color-accent-200)',
                }}
              >
                <span
                  style={{
                    font: '600 8.5px var(--mono)',
                    letterSpacing: '.1em',
                    color: 'var(--color-accent-700)',
                  }}
                >
                  AI ROLE
                </span>
                <span style={{ font: '600 11px var(--mono)' }}>{record.authority.aiRole}</span>
                <span
                  style={{
                    font: '400 9.5px var(--mono)',
                    color: 'color-mix(in srgb, var(--color-text) 52%, transparent)',
                  }}
                >
                  proposer only — never an approver
                </span>
              </div>
            </div>
          </div>

          {record.warning ? (
            <div style={{ padding: '0 12px 10px' }}>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  border: '1px solid rgba(168,107,0,.45)',
                  background: 'rgba(168,107,0,.05)',
                  padding: '7px 10px',
                  fontSize: 11,
                  lineHeight: 1.5,
                  color: '#6b4a00',
                }}
              >
                <Icon name="alert" size={13} style={{ marginTop: 1 }} />
                <span>{record.warning}</span>
              </div>
            </div>
          ) : null}

          {record.relationships.length > 0 ? (
            <>
              <SectionLabel>RELATIONSHIPS</SectionLabel>
              <div style={{ paddingBottom: 8 }}>
                {record.relationships.map((relationship) => (
                  <button
                    key={relationship.key}
                    type="button"
                    className="fo-row"
                    style={{ gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8 }}
                    onClick={() => onSelectRelated(relationship.key)}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 11.5 }}>{relationship.label}</span>
                      {relationship.detail ? (
                        <span
                          style={{
                            display: 'block',
                            font: '400 9.5px var(--mono)',
                            color: 'color-mix(in srgb, var(--color-text) 52%, transparent)',
                            marginTop: 1,
                          }}
                        >
                          {relationship.detail}
                        </span>
                      ) : null}
                    </span>
                    <Icon name="chr" size={12} style={{ color: 'var(--color-accent-700)' }} />
                  </button>
                ))}
              </div>
            </>
          ) : null}

          <DigestFooter digest={record.digest} />
        </>
      )}
    </aside>
  );
}
