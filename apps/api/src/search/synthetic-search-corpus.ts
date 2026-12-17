// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { PILOT_ACTIVE_WORK_ITEMS } from '@forgeops/shared';

export const M42_LEAK_QUERY = 'fictional compartment omega';
export const M42_SELECTIVE_QUERY = 'cedar quill beacon';
export const M42_COMMON_QUERY = 'synthetic fixture';
export const M42_PHRASE_QUERY = 'thermal loop checkout';

export const M42_ORGANIZATION_ID = '0190f042-0000-7000-8000-000000000001';
export const M42_PROJECT_ID = '0190f042-0000-7000-8000-000000000010';
export const M42_REQUESTER_ID = '0190f042-0000-7000-8000-000000000020';
export const M42_RESTRICTED_ID = '0190f042-0000-7000-8000-000000000006';
export const M42_RESTRICTED_REVISION_ID = '0190f042-0000-7000-8000-000000000007';
export const M42_VISIBLE_WORK_ID = '0190f042-0000-7000-8000-000000000004';
export const M42_VISIBLE_WORK_REVISION_ID = '0190f042-0000-7000-8000-000000000005';

export interface SyntheticSearchDocument {
  id: string;
  organizationId: string;
  recordType: 'WORK_ITEM';
  recordId: string;
  displayId: string;
  title: string;
  searchText: string;
  projectId: string;
  projectName: string;
  type: 'TASK';
  state: 'SUBMITTED';
  priority: 'P3';
  targetDate: null;
  permissionVersion: number;
  visible: boolean;
}

export interface SyntheticSearchCorpus {
  organizationId: string;
  projectId: string;
  projectName: string;
  permissionVersion: number;
  documents: SyntheticSearchDocument[];
}

export function paddedUuid(prefix: string, value: number): string {
  return `${prefix}${value.toString(16).padStart(12, '0')}`;
}

export function workDisplayId(sequence: number): string {
  return `WORK-${sequence.toString().padStart(6, '0')}`;
}

export function buildSyntheticSearchCorpus(options?: {
  workItemCount?: number;
  startIndex?: number;
  includeRestrictedMatch?: boolean;
  organizationId?: string;
  projectId?: string;
  permissionVersion?: number;
}): SyntheticSearchCorpus {
  const workItemCount = options?.workItemCount ?? PILOT_ACTIVE_WORK_ITEMS;
  const startIndex = options?.startIndex ?? 0;
  const organizationId = options?.organizationId ?? M42_ORGANIZATION_ID;
  const projectId = options?.projectId ?? M42_PROJECT_ID;
  const permissionVersion = options?.permissionVersion ?? 1;
  const projectName = 'Synthetic Cedar Quill Pilot';
  const documents: SyntheticSearchDocument[] = [];

  for (let index = 0; index < workItemCount; index += 1) {
    const ordinal = startIndex + index;
    const sequence = 900_001 + ordinal;
    const recordId = paddedUuid('0190f042-0000-7000-8000-', ordinal + 1);
    const selective = ordinal % 100 === 0;
    const title = selective
      ? `Cedar Quill beacon ${sequence}`
      : `Synthetic fixture loop ${sequence}`;
    const searchText = [
      title,
      'Synthetic fixture for the Cedar Quill thermal loop checkout.',
      selective ? M42_SELECTIVE_QUERY : 'ordinary checkout notes',
    ].join(' ');

    documents.push({
      id: paddedUuid('0190f042-1000-7000-8000-', ordinal + 1),
      organizationId,
      recordType: 'WORK_ITEM',
      recordId,
      displayId: workDisplayId(sequence),
      title,
      searchText,
      projectId,
      projectName,
      type: 'TASK',
      state: 'SUBMITTED',
      priority: 'P3',
      targetDate: null,
      permissionVersion,
      visible: true,
    });
  }

  if (options?.includeRestrictedMatch) {
    documents.push({
      id: paddedUuid('0190f042-2000-7000-8000-', 1),
      organizationId,
      recordType: 'WORK_ITEM',
      recordId: M42_RESTRICTED_ID,
      displayId: workDisplayId(999_999),
      title: 'Restricted synthetic narrative',
      searchText: `Only this restricted record contains ${M42_LEAK_QUERY}.`,
      projectId,
      projectName,
      type: 'TASK',
      state: 'SUBMITTED',
      priority: 'P3',
      targetDate: null,
      permissionVersion,
      visible: false,
    });
  }

  return {
    organizationId,
    projectId,
    projectName,
    permissionVersion,
    documents,
  };
}
