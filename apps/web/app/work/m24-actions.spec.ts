// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createRelationship: vi.fn(),
  retireRelationship: vi.fn(),
  createEvidenceRecord: vi.fn(),
  createEvidenceBundleWithRevision: vi.fn(),
  createEvidenceBundleRevision: vi.fn(),
  verifyEvidenceRecord: vi.fn(),
  verifyEvidenceBundleRevision: vi.fn(),
  captureBaseline: vi.fn(),
  reproduceBaseline: vi.fn(),
  evaluateBaselineImpact: vi.fn(),
  revalidatePath: vi.fn(),
  requireSessionToken: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../lib/forgeops-api');
  return {
    ...actual,
    createRelationship: mocks.createRelationship,
    retireRelationship: mocks.retireRelationship,
    createEvidenceRecord: mocks.createEvidenceRecord,
    createEvidenceBundleWithRevision: mocks.createEvidenceBundleWithRevision,
    createEvidenceBundleRevision: mocks.createEvidenceBundleRevision,
    verifyEvidenceRecord: mocks.verifyEvidenceRecord,
    verifyEvidenceBundleRevision: mocks.verifyEvidenceBundleRevision,
    captureBaseline: mocks.captureBaseline,
    reproduceBaseline: mocks.reproduceBaseline,
    evaluateBaselineImpact: mocks.evaluateBaselineImpact,
  };
});

import { ForgeOpsApiError } from '../../lib/forgeops-api';
import {
  createRelationshipAction,
  retireRelationshipAction,
  createEvidenceRecordAction,
  createEvidenceBundleRevisionAction,
  verifyEvidenceAction,
  captureBaselineAction,
  reproduceAndEvaluateBaselineAction,
} from './m24-actions';

const workItemId = '0190f000-0000-7000-8000-000000000100';
const relationshipId = '0190f000-0000-7000-8000-000000000101';
const projectId = '0190f000-0000-7000-8000-000000000102';
const requirementSetId = '0190f000-0000-7000-8000-000000000103';

function relCreateForm() {
  const f = new FormData();
  f.set('type', 'RELATES_TO');
  f.set('sourceObjectType', 'WorkItem');
  f.set('sourceObjectId', workItemId);
  f.set('sourceRevisionKind', 'WORK_ITEM_VERSION');
  f.set('sourceVersion', '1');
  f.set('targetObjectType', 'WorkItem');
  f.set('targetObjectId', '0190f000-0000-7000-8000-000000000104');
  f.set('sourceRationale', 'test link');
  return f;
}

function evidenceRecordForm() {
  const f = new FormData();
  f.set('kind', 'TEST_REPORT');
  f.set('contentHash', 'a'.repeat(64));
  f.set('originatingSystem', 'forgeops-web-m24');
  f.set('dataReference', 'synthetic://m24');
  f.set('linkedWorkItemId', workItemId);
  return f;
}

function bundleRevForm() {
  const f = new FormData();
  f.set('linkedWorkItemId', workItemId);
  f.set('completeness', 'PARTIAL');
  f.set('originatingSystem', 'forgeops-web-m24');
  f.set('memberObjectType', 'WorkItem');
  f.set('memberObjectId', workItemId);
  f.set('memberRevisionKind', 'WORK_ITEM_VERSION');
  f.set('memberVersion', '1');
  return f;
}

function verifyForm(target: 'record' | 'bundleRev', id: string) {
  const f = new FormData();
  f.set('target', target);
  f.set('targetId', id);
  f.set('outcome', 'VERIFIED');
  f.set('rationale', 'synthetic verification');
  return f;
}

function captureForm() {
  const f = new FormData();
  f.set('purpose', 'VERIFICATION');
  f.set('projectId', projectId);
  f.set('requirementSetId', requirementSetId);
  return f;
}

function reproduceForm(baselineId: string, evaluate = false) {
  const f = new FormData();
  f.set('baselineId', baselineId);
  if (evaluate) f.set('doEvaluate', 'true');
  f.set('maxDepth', '2');
  return f;
}

describe('M2.4 web actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSessionToken.mockResolvedValue('sess');
  });

  it('creates a relationship', async () => {
    mocks.createRelationship.mockResolvedValue({ id: relationshipId });
    const res = await createRelationshipAction({}, relCreateForm());
    expect(res.created?.id).toBe(relationshipId);
    expect(mocks.revalidatePath).toHaveBeenCalled();
  });

  it('retire relationship requires rationale', async () => {
    const bad = new FormData();
    bad.set('relationshipId', relationshipId);
    const res = await retireRelationshipAction({}, bad);
    expect(res.error).toMatch(/rationale/i);
  });

  it('creates evidence record', async () => {
    mocks.createEvidenceRecord.mockResolvedValue({ id: 'rec1' });
    const res = await createEvidenceRecordAction({}, evidenceRecordForm());
    expect(res.created?.id).toBe('rec1');
  });

  it('creates bundle then revision', async () => {
    mocks.createEvidenceBundleWithRevision.mockResolvedValue({
      bundle: { id: 'bun1' },
      revision: { id: 'rev1' },
      members: [],
    });
    const res = await createEvidenceBundleRevisionAction({}, bundleRevForm());
    expect(res.bundleId).toBe('bun1');
    expect(res.revision?.revision.id).toBe('rev1');
  });

  it('verifies a record', async () => {
    mocks.verifyEvidenceRecord.mockResolvedValue({ outcome: 'VERIFIED' });
    const res = await verifyEvidenceAction({}, verifyForm('record', 'recX'));
    expect(res.verified?.outcome).toBe('VERIFIED');
  });

  it('captures a baseline', async () => {
    mocks.captureBaseline.mockResolvedValue({ id: 'base1' });
    const res = await captureBaselineAction({}, captureForm());
    expect(res.captured?.id).toBe('base1');
  });

  it('reproduces and optionally evaluates', async () => {
    mocks.reproduceBaseline.mockResolvedValue({
      storedSnapshotHashValid: true,
      matchesCurrent: false,
      delta: [],
    });
    mocks.evaluateBaselineImpact.mockResolvedValue({ batch: { id: 'b1' }, items: [{ id: 'i1' }] });
    const res = await reproduceAndEvaluateBaselineAction({}, reproduceForm('base1', true));
    expect(res.reproduced).toBeTruthy();
    expect(res.evaluated?.itemCount).toBe(1);
  });

  it('surfaces ForgeOpsApiError messages', async () => {
    mocks.createRelationship.mockRejectedValue(
      new ForgeOpsApiError(403, 'forbidden', 'RELATIONSHIP_NOT_AUTHORIZED'),
    );
    const res = await createRelationshipAction({}, relCreateForm());
    expect(res.error).toMatch(/forbidden|RELATIONSHIP/i);
  });
});
