// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Tone } from './tone';

/**
 * Who may act on a record, and what the assistant's role is.
 *
 * `aiRole` is typed as the literal `'NONE'` rather than a free string. The
 * product rule is that the AI layer is a proposer and never an approver, and a
 * widened type here is exactly how a future screen would come to render
 * "AI: AUTO-APPROVED" without anyone editing an authorization rule. The type
 * system is the cheapest place to hold that line.
 */
export interface InspectorAuthority {
  /** The seat that holds authority over this record's state, e.g. `QE-1`. */
  readonly seat: string;
  /** Plain-language statement of what that seat can do here. */
  readonly canAct: string;
  readonly aiRole: 'NONE';
}

export interface InspectorRelationship {
  /** Target record key, in the same `kind:id` space as `InspectorRecord.key`. */
  readonly key: string;
  readonly label: string;
  readonly detail?: string | undefined;
}

/**
 * One record as the Inspector shows it. Clicking any row, tile, node, chip, or
 * citation anywhere in the cockpit resolves to one of these.
 */
export interface InspectorRecord {
  /** Stable `kind:id` key, e.g. `op:FLG-0017:OP-082`. */
  readonly key: string;
  readonly tag: string;
  readonly state: string;
  readonly tone?: Tone | undefined;
  readonly id: string;
  readonly title: string;
  /** Key/value technical fields; values render monospace. */
  readonly fields: ReadonlyArray<readonly [string, string]>;
  readonly authority: InspectorAuthority;
  /** An optional caution shown above the relationships list. */
  readonly warning?: string | undefined;
  readonly relationships: readonly InspectorRelationship[];
  /** Content digest of the record, shown in the Inspector footer with a copy action. */
  readonly digest: string;
}
