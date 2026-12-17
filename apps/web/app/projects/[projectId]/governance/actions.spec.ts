// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createDecision: vi.fn(),
  createDecisionRevision: vi.fn(),
  createRelationship: vi.fn(),
  createRisk: vi.fn(),
  createRiskRevision: vi.fn(),
  revalidatePath: vi.fn(),
  requireSessionToken: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../lib/forgeops-api');
  return {
    ...actual,
    createDecision: mocks.createDecision,
    createDecisionRevision: mocks.createDecisionRevision,
    createRelationship: mocks.createRelationship,
    createRisk: mocks.createRisk,
    createRiskRevision: mocks.createRiskRevision,
  };
});

import { ForgeOpsApiError } from '../../../../lib/forgeops-api';
import {
  createDecisionAction,
  createDecisionRelationshipAction,
  createDecisionRevisionAction,
  createRiskAction,
  createRiskRelationshipAction,
  createRiskRevisionAction,
} from './actions';

const projectId = '0190f000-0000-7000-8000-000000000090';
const decisionId = '0190f000-0000-7000-8000-000000000200';
const predecessorRevisionId = '0190f000-0000-7000-8000-000000000201';
const currentRevisionId = '0190f000-0000-7000-8000-000000000202';
const ownerId = '0190f000-0000-7000-8000-000000000002';
const authorityId = '0190f000-0000-7000-8000-000000000003';
const targetId = '0190f000-0000-7000-8000-000000000300';
const evidenceId = '0190f000-0000-7000-8000-000000000400';
const bundleRevisionId = '0190f000-0000-7000-8000-000000000401';
const riskId = '0190f000-0000-7000-8000-000000000500';
const riskRevisionId = '0190f000-0000-7000-8000-000000000501';
const mitigationOwnerId = '0190f000-0000-7000-8000-000000000004';
const workItemId = '0190f000-0000-7000-8000-000000000600';
const workItemVersion = 7;

const alternatives = [
  { label: 'Route A', description: 'Pinned route', selected: true },
  { label: 'Route B', description: 'Rejected', selected: false },
];

function createDecisionForm(): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('question', 'Choose the qualification route?');
  form.set('selectedOption', 'Route A');
  form.set('rationale', 'Route A preserves revision pins and satisfies the contract.');
  form.set('decisionOwnerPersonId', ownerId);
  form.set('decisionAuthorityPersonId', authorityId);
  form.set('decisionDate', '2026-08-15T12:00:00.000Z');
  form.set('reviewDate', '');
  form.set('alternativesJson', JSON.stringify(alternatives));
  form.set('consultedPersonIds', '');
  return form;
}

function revisionForm(): FormData {
  const form = createDecisionForm();
  form.set('decisionId', decisionId);
  form.set('expectedRevisionNumber', '2');
  form.set('predecessorRevisionId', predecessorRevisionId);
  form.set('rationale', 'Confirmed after review.');
  form.set('decisionDate', '2026-08-15T13:00:00.000Z');
  return form;
}

function relationshipForm(type: 'AFFECTS' | 'EVIDENCE_FOR'): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('decisionId', decisionId);
  form.set('decisionRevisionId', currentRevisionId);
  form.set('type', type);
  form.set('direction', type === 'AFFECTS' ? 'affects' : 'evidence');
  return form;
}

describe('M2.5 governance decision actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSessionToken.mockResolvedValue('sess');
  });

  it('creates a decision with the validated contract payload', async () => {
    const created = { decision: { id: decisionId } };
    mocks.createDecision.mockResolvedValue(created);

    await expect(createDecisionAction({}, createDecisionForm())).resolves.toEqual({ created });
    expect(mocks.createDecision).toHaveBeenCalledWith('sess', {
      projectId,
      question: 'Choose the qualification route?',
      context: null,
      constraints: null,
      selectedOption: 'Route A',
      rationale: 'Route A preserves revision pins and satisfies the contract.',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: ownerId,
      decisionAuthorityPersonId: authorityId,
      decisionDate: '2026-08-15T12:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives,
      consultedPersonIds: [],
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/projects/${projectId}/governance`);
  });

  it('rejects malformed decision data before authenticating', async () => {
    const form = createDecisionForm();
    form.set('decisionDate', '2026-08-15T12:00');

    const result = await createDecisionAction({}, form);

    expect(result.error).toMatch(/decisionDate/i);
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
    expect(mocks.createDecision).not.toHaveBeenCalled();
  });

  it('passes the exact predecessor and expected revision number', async () => {
    const revised = { latestRevision: { revisionNumber: 2 } };
    mocks.createDecisionRevision.mockResolvedValue(revised);

    await expect(createDecisionRevisionAction({}, revisionForm())).resolves.toEqual({ revised });
    expect(mocks.createDecisionRevision).toHaveBeenCalledWith(
      'sess',
      decisionId,
      expect.objectContaining({
        expectedRevisionNumber: 2,
        predecessorRevisionId,
      }),
    );
  });

  it('surfaces optimistic concurrency failures from revision creation', async () => {
    mocks.createDecisionRevision.mockRejectedValue(
      new ForgeOpsApiError(409, 'The decision revision is stale.', 'VERSION_CONFLICT'),
    );

    const result = await createDecisionRevisionAction({}, revisionForm());

    expect(result).toEqual({ error: 'The decision revision is stale.' });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('constructs AFFECTS endpoints server-side with both required pins', async () => {
    const created = { id: 'relationship-1' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = relationshipForm('AFFECTS');
    form.set('sourceObjectType', 'Risk');
    form.set('sourceObjectId', targetId);
    form.set('targetObjectType', 'WorkItem');
    form.set('targetObjectId', targetId);
    form.set('targetVersion', '3');
    form.set('sourceRationale', 'Decision governs this work.');

    await expect(createDecisionRelationshipAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRelationship).toHaveBeenCalledWith('sess', {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: currentRevisionId },
      },
      target: {
        objectType: 'WorkItem',
        objectId: targetId,
        revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
      },
      sourceRationale: 'Decision governs this work.',
    });
  });

  it('constructs EVIDENCE_FOR with an immutable bundle and decision pin', async () => {
    const created = { id: 'relationship-2' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = relationshipForm('EVIDENCE_FOR');
    form.set('sourceObjectType', 'EvidenceBundle');
    form.set('sourceObjectId', evidenceId);
    form.set('sourceRevisionId', bundleRevisionId);

    await expect(createDecisionRelationshipAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRelationship).toHaveBeenCalledWith('sess', {
      type: 'EVIDENCE_FOR',
      source: {
        objectType: 'EvidenceBundle',
        objectId: evidenceId,
        revision: { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId },
      },
      target: {
        objectType: 'Decision',
        objectId: decisionId,
        revision: { kind: 'DECISION_REVISION', revisionId: currentRevisionId },
      },
      sourceRationale: null,
    });
  });

  it('rejects a revisioned target without a pin before authenticating', async () => {
    const form = relationshipForm('AFFECTS');
    form.set('targetObjectType', 'Document');
    form.set('targetObjectId', targetId);

    const result = await createDecisionRelationshipAction({}, form);

    expect(result.error).toMatch(/pinned Document revision/i);
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
    expect(mocks.createRelationship).not.toHaveBeenCalled();
  });

  it('rejects a client-selected relationship direction before authenticating', async () => {
    const form = relationshipForm('AFFECTS');
    form.set('direction', 'evidence');
    form.set('targetObjectType', 'Project');
    form.set('targetObjectId', projectId);

    const result = await createDecisionRelationshipAction({}, form);

    expect(result.error).toMatch(/only Decision AFFECTS/i);
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
  });
});

function createRiskForm(): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('title', 'Battery thermal runaway');
  form.set('description', 'Cell venting under fast charge can lead to thermal event.');
  form.set('cause', 'Overcharge at low SOC');
  form.set('event', 'Cell venting and exothermic reaction');
  form.set('consequence', 'Fire and loss of mission');
  form.set('likelihood', '2');
  form.set('severity', '5');
  form.set('detectability', '');
  form.set('mitigationOwnerPersonId', mitigationOwnerId);
  form.set('mitigationPlan', 'Add thermal fuse and derate charge current.');
  form.set('residualLikelihood', '');
  form.set('residualSeverity', '');
  form.set('reviewDate', '2026-09-01T00:00:00.000Z');
  form.set('state', 'OPEN');
  form.set('rationale', 'Initial risk entry per M2.5.');
  return form;
}

function riskRevisionForm(): FormData {
  const form = createRiskForm();
  form.set('riskId', riskId);
  form.set('expectedRevisionNumber', '2');
  form.set('predecessorRevisionId', riskRevisionId);
  form.set('likelihood', '2');
  form.set('severity', '4');
  form.set('rationale', 'Reassessed after test data.');
  form.set('reviewDate', '2026-09-02T00:00:00.000Z');
  form.set('state', 'MITIGATING');
  return form;
}

function riskRelationshipForm(type: 'AFFECTS' | 'MITIGATES' | 'EVIDENCE_FOR'): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('riskId', riskId);
  form.set('riskRevisionId', riskRevisionId);
  form.set('type', type);
  form.set(
    'direction',
    type === 'AFFECTS' ? 'affects' : type === 'MITIGATES' ? 'mitigates' : 'evidence',
  );
  return form;
}

describe('M2.5 governance risk actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSessionToken.mockResolvedValue('sess');
  });

  it('creates a risk with the validated contract payload (state OPEN default)', async () => {
    const created = { risk: { id: riskId } };
    mocks.createRisk.mockResolvedValue(created);

    const form = createRiskForm();
    form.set('state', 'ACCEPTED');
    await expect(createRiskAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRisk).toHaveBeenCalledWith('sess', {
      projectId,
      title: 'Battery thermal runaway',
      description: 'Cell venting under fast charge can lead to thermal event.',
      cause: 'Overcharge at low SOC',
      event: 'Cell venting and exothermic reaction',
      consequence: 'Fire and loss of mission',
      likelihood: 2,
      severity: 5,
      detectability: null,
      mitigationOwnerPersonId: mitigationOwnerId,
      mitigationPlan: 'Add thermal fuse and derate charge current.',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-09-01T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'Initial risk entry per M2.5.',
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/projects/${projectId}/governance`);
  });

  it('creates a risk revision with exact predecessor and expected revision number', async () => {
    const revised = { latestRevision: { revisionNumber: 2 } };
    mocks.createRiskRevision.mockResolvedValue(revised);

    await expect(createRiskRevisionAction({}, riskRevisionForm())).resolves.toEqual({ revised });
    expect(mocks.createRiskRevision).toHaveBeenCalledWith(
      'sess',
      riskId,
      expect.objectContaining({
        expectedRevisionNumber: 2,
        predecessorRevisionId: riskRevisionId,
      }),
    );
  });

  it('surfaces stale 409 from risk revision creation', async () => {
    mocks.createRiskRevision.mockRejectedValue(
      new ForgeOpsApiError(409, 'The risk revision is stale.', 'VERSION_CONFLICT'),
    );

    const result = await createRiskRevisionAction({}, riskRevisionForm());

    expect(result).toEqual({ error: 'The risk revision is stale.' });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('rejects malformed risk create before authenticating', async () => {
    const form = createRiskForm();
    form.set('likelihood', '0');

    const result = await createRiskAction({}, form);

    expect(result.error).toMatch(/likelihood/i);
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });

  it('constructs Risk AFFECTS with exact RISK_REVISION source pin', async () => {
    const created = { id: 'rel-risk-affects' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = riskRelationshipForm('AFFECTS');
    form.set('targetObjectType', 'WorkItem');
    form.set('targetObjectId', workItemId);
    form.set('targetVersion', '3');
    form.set('sourceRationale', 'Risk governs this work item.');

    await expect(createRiskRelationshipAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRelationship).toHaveBeenCalledWith('sess', {
      type: 'AFFECTS',
      source: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      target: {
        objectType: 'WorkItem',
        objectId: workItemId,
        revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
      },
      sourceRationale: 'Risk governs this work item.',
    });
  });

  it('constructs WorkItem MITIGATES Risk using server riskRevisionId context, ignoring any client target pin', async () => {
    const created = { id: 'rel-mitigates' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = riskRelationshipForm('MITIGATES');
    form.set('sourceObjectId', workItemId);
    form.set('sourceVersion', String(workItemVersion));
    // Attempt tamper: client supplies a different revision pin (must be ignored)
    form.set('targetRiskRevisionId', '0190f000-0000-7000-8000-000000000999');

    await expect(createRiskRelationshipAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRelationship).toHaveBeenCalledWith('sess', {
      type: 'MITIGATES',
      source: {
        objectType: 'WorkItem',
        objectId: workItemId,
        revision: { kind: 'WORK_ITEM_VERSION', version: workItemVersion },
      },
      target: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      sourceRationale: null,
    });
  });

  it('proof: tampered client Risk revision field cannot replace the current server context pin', async () => {
    const created = { id: 'rel-tamper-proof' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = riskRelationshipForm('MITIGATES');
    form.set('sourceObjectId', workItemId);
    form.set('sourceVersion', '1');
    form.set('targetRiskRevisionId', '0190f000-0000-7000-8000-000000000abc'); // tampered

    await createRiskRelationshipAction({}, form);

    const callArg = mocks.createRelationship.mock.calls[0]?.[1];
    expect(callArg?.target?.revision?.revisionId).toBe(riskRevisionId);
    expect(callArg?.target?.revision?.revisionId).not.toBe('0190f000-0000-7000-8000-000000000abc');
  });

  it('constructs EVIDENCE_FOR Risk with exact RISK_REVISION target from server context', async () => {
    const created = { id: 'rel-evidence-risk' };
    mocks.createRelationship.mockResolvedValue(created);
    const form = riskRelationshipForm('EVIDENCE_FOR');
    form.set('sourceObjectType', 'EvidenceBundle');
    form.set('sourceObjectId', evidenceId);
    form.set('sourceRevisionId', bundleRevisionId);

    await expect(createRiskRelationshipAction({}, form)).resolves.toEqual({ created });
    expect(mocks.createRelationship).toHaveBeenCalledWith('sess', {
      type: 'EVIDENCE_FOR',
      source: {
        objectType: 'EvidenceBundle',
        objectId: evidenceId,
        revision: { kind: 'EVIDENCE_BUNDLE_REV', bundleRevisionId },
      },
      target: {
        objectType: 'Risk',
        objectId: riskId,
        revision: { kind: 'RISK_REVISION', revisionId: riskRevisionId },
      },
      sourceRationale: null,
    });
  });

  it('rejects malformed risk relationship inputs before authenticating', async () => {
    const form = riskRelationshipForm('MITIGATES');
    form.set('sourceVersion', '0');

    const result = await createRiskRelationshipAction({}, form);

    expect(result.error).toMatch(/positive WorkItem version/i);
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
    expect(mocks.createRelationship).not.toHaveBeenCalled();
  });
});
