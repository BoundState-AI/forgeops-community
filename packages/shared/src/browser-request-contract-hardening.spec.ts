// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { CredentialsLoginRequestSchema, OidcCallbackQuerySchema } from './auth';
import { RoleAssignmentRequestSchema } from './directory';
import {
  EvidenceBundleCreateWithRevisionRequestSchema,
  EvidenceRecordCreateRequestSchema,
  EvidenceVerificationCreateRequestSchema,
} from './evidence';
import {
  WorkItemAttachmentCreateRequestSchema,
  WorkItemCreateRequestSchema,
  WorkItemTransitionRequestSchema,
  WorkItemUpdateRequestSchema,
} from './work';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const personId = '0190f000-0000-7000-8000-000000000003';
const roleId = '0190f000-0000-7000-8000-000000000004';
const workItemId = '0190f000-0000-7000-8000-000000000005';

interface RequestSchema {
  safeParse(input: unknown): { success: boolean };
}

function expectStrictRequest(
  schema: RequestSchema,
  valid: Record<string, unknown>,
  injected: Record<string, unknown>,
): void {
  expect(schema.safeParse(valid).success).toBe(true);
  expect(schema.safeParse({ ...valid, ...injected }).success).toBe(false);
}

describe('FC-01: browser request schemas reject client-supplied authority', () => {
  it('hardens authentication and role-assignment payloads', () => {
    expectStrictRequest(
      CredentialsLoginRequestSchema,
      {
        email: 'alex.admin@synthetic.invalid',
        password: 'synthetic-only-change-me',
      },
      { organizationId, roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'] },
    );
    expectStrictRequest(
      OidcCallbackQuerySchema,
      { code: 'synthetic-code', state: 's'.repeat(32) },
      { organizationId },
    );
    expectStrictRequest(
      RoleAssignmentRequestSchema,
      { personId, roleId },
      { organizationId, assignedByPersonId: personId },
    );
  });

  it('hardens work creation, editing, transition, and attachment payloads', () => {
    expectStrictRequest(
      WorkItemCreateRequestSchema,
      {
        title: 'Synthetic contract check',
        description: 'Synthetic request used only to verify the contract.',
        type: 'TASK',
        projectId,
        requesterUrgency: 'P3',
      },
      { organizationId, requesterPersonId: personId },
    );
    expectStrictRequest(
      WorkItemUpdateRequestSchema,
      { expectedVersion: 1, title: 'Synthetic updated title' },
      { actorPersonId: personId, organizationId },
    );
    expectStrictRequest(
      WorkItemTransitionRequestSchema,
      {
        to: 'SUBMITTED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-transition-0001',
      },
      { actorPersonId: personId, organizationId },
    );
    expectStrictRequest(
      WorkItemAttachmentCreateRequestSchema,
      { kind: 'LINK', label: 'Synthetic evidence', uri: 'https://example.invalid/evidence' },
      { uploadedByPersonId: personId, organizationId },
    );
  });

  it('hardens evidence capture, bundle, and verification payloads at nested boundaries', () => {
    expectStrictRequest(
      EvidenceRecordCreateRequestSchema,
      {
        kind: 'Synthetic result',
        contentHash: 'a'.repeat(64),
        originatingSystem: 'Synthetic harness',
        dataReference: 'synthetic://result',
        linkedWorkItemId: workItemId,
      },
      { capturedByPersonId: personId, organizationId },
    );
    expectStrictRequest(
      EvidenceVerificationCreateRequestSchema,
      { outcome: 'VERIFIED', rationale: 'Synthetic verification rationale.' },
      { verifiedByPersonId: personId, organizationId },
    );

    const bundle = {
      linkedWorkItemId: workItemId,
      revision: {
        completeness: 'COMPLETE',
        originatingSystem: 'Synthetic harness',
        members: [
          {
            memberObjectType: 'WorkItem',
            memberObjectId: workItemId,
            pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: 1 },
            memberContentHash: null,
          },
        ],
      },
    };
    expect(EvidenceBundleCreateWithRevisionRequestSchema.safeParse(bundle).success).toBe(true);
    expect(
      EvidenceBundleCreateWithRevisionRequestSchema.safeParse({
        ...bundle,
        revision: { ...bundle.revision, capturedByPersonId: personId },
      }).success,
    ).toBe(false);
    expect(
      EvidenceBundleCreateWithRevisionRequestSchema.safeParse({
        ...bundle,
        revision: {
          ...bundle.revision,
          members: [{ ...bundle.revision.members[0], organizationId }],
        },
      }).success,
    ).toBe(false);
  });

  it('rejects authority injected into nested blocker details', () => {
    const blocked = {
      to: 'BLOCKED',
      expectedVersion: 1,
      idempotencyKey: 'synthetic-transition-0002',
      blocker: {
        blockerDescription: 'Synthetic blocker description.',
        blockerOwnerPersonId: personId,
        expectedResolutionDate: '2026-09-01T00:00:00.000Z',
        blockerImpact: 'Synthetic blocker impact.',
      },
    };

    expect(WorkItemTransitionRequestSchema.safeParse(blocked).success).toBe(true);
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        ...blocked,
        blocker: { ...blocked.blocker, organizationId },
      }).success,
    ).toBe(false);
  });
});
