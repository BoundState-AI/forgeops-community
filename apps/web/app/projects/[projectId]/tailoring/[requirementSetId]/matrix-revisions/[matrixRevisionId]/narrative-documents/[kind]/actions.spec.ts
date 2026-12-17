// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createNarrativeDocumentDraft: vi.fn(),
  revalidatePath: vi.fn(),
  requireSessionToken: vi.fn(),
  updateNarrativeDocumentDraft: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../../../../../../lib/session', () => ({
  requireSessionToken: mocks.requireSessionToken,
}));
vi.mock('../../../../../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../../../../../lib/forgeops-api');

  return {
    ...actual,
    createNarrativeDocumentDraft: mocks.createNarrativeDocumentDraft,
    updateNarrativeDocumentDraft: mocks.updateNarrativeDocumentDraft,
  };
});

import { ForgeOpsApiError } from '../../../../../../../../../lib/forgeops-api';
import { createNarrativeDocumentDraftAction, updateNarrativeDocumentDraftAction } from './actions';

const projectId = '0190f000-0000-7000-8000-0000000000d0';
const requirementSetId = '0190f000-0000-7000-8000-0000000000d1';
const matrixRevisionId = '0190f000-0000-7000-8000-0000000000d2';
const narrativeDocumentDraftId = '0190f000-0000-7000-8000-0000000000d3';
const sourceRequirementId = '0190f000-0000-7000-8000-0000000000d4';

function selectors(kind: string): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('matrixRevisionId', matrixRevisionId);
  form.set('kind', kind);

  return form;
}

function guideUpdateForm(overrides: Record<string, string> = {}): FormData {
  const form = selectors('IMPLEMENTATION_GUIDE');
  form.set('narrativeDocumentDraftId', narrativeDocumentDraftId);
  form.set('expectedVersion', '1');
  form.set('title', 'Synthetic implementation guide');
  form.set('purpose', 'Explains how each frozen requirement is met.');
  form.set('translationRules', 'Plain language only; the frozen text stays verbatim.');
  form.set(
    'requirementNarratives',
    JSON.stringify([
      {
        sourceRequirementId,
        whyItExists: 'Synthetic rationale.',
        currentPosition: null,
        requiredAction: null,
        closureTest: null,
      },
    ]),
  );

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function roadmapUpdateForm(overrides: Record<string, string> = {}): FormData {
  const form = selectors('CLOSURE_ROADMAP');
  form.set('narrativeDocumentDraftId', narrativeDocumentDraftId);
  form.set('expectedVersion', '3');
  form.set('title', 'Synthetic closure roadmap');
  form.set('managementObjective', 'Close every open gap before release.');
  form.set('releaseGates', 'Two synthetic release gates.');
  form.set('criticalPath', 'The single synthetic critical path.');
  form.set('firstTenDays', 'Synthetic first-ten-days plan.');
  form.set('programControls', 'Weekly synthetic program controls.');
  form.set(
    'gates',
    JSON.stringify([
      {
        name: 'Gate A',
        workPackages: [{ code: 'WP-1', title: 'Synthetic package', narrative: null, gapIds: [] }],
      },
    ]),
  );

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

describe('narrative document server actions', () => {
  beforeEach(() => {
    mocks.createNarrativeDocumentDraft.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.requireSessionToken.mockReset();
    mocks.requireSessionToken.mockResolvedValue('synthetic-session');
    mocks.updateNarrativeDocumentDraft.mockReset();
  });

  it('creates or reuses the one draft of a kind for an explicit frozen revision', async () => {
    mocks.createNarrativeDocumentDraft.mockResolvedValue({
      id: narrativeDocumentDraftId,
      matrixRevisionId,
      kind: 'IMPLEMENTATION_GUIDE',
    });

    const result = await createNarrativeDocumentDraftAction({}, selectors('IMPLEMENTATION_GUIDE'));

    expect(mocks.createNarrativeDocumentDraft).toHaveBeenCalledWith(
      'synthetic-session',
      matrixRevisionId,
      'IMPLEMENTATION_GUIDE',
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/matrix-revisions/${matrixRevisionId}`,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/matrix-revisions/${matrixRevisionId}/narrative-documents/IMPLEMENTATION_GUIDE`,
    );
    expect(result).toEqual({ createdDraftId: narrativeDocumentDraftId });
  });

  it('does not send malformed selectors to draft creation', async () => {
    await expect(createNarrativeDocumentDraftAction({}, selectors('POWERPOINT'))).resolves.toEqual({
      error: 'The narrative document reference is not valid.',
    });
    expect(mocks.createNarrativeDocumentDraft).not.toHaveBeenCalled();
  });

  it('saves the authored guide content and requests a new DOCX version', async () => {
    const updatedDraft = {
      id: narrativeDocumentDraftId,
      matrixRevisionId,
      kind: 'IMPLEMENTATION_GUIDE',
      version: 2,
      artifacts: [],
    };
    mocks.updateNarrativeDocumentDraft.mockResolvedValue(updatedDraft);

    const result = await updateNarrativeDocumentDraftAction({}, guideUpdateForm());

    expect(mocks.updateNarrativeDocumentDraft).toHaveBeenCalledWith(
      'synthetic-session',
      narrativeDocumentDraftId,
      {
        expectedVersion: 1,
        content: {
          kind: 'IMPLEMENTATION_GUIDE',
          title: 'Synthetic implementation guide',
          purpose: 'Explains how each frozen requirement is met.',
          translationRules: 'Plain language only; the frozen text stays verbatim.',
          requirementNarratives: [
            {
              sourceRequirementId,
              whyItExists: 'Synthetic rationale.',
              currentPosition: null,
              requiredAction: null,
              closureTest: null,
            },
          ],
        },
      },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/matrix-revisions/${matrixRevisionId}`,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/matrix-revisions/${matrixRevisionId}/narrative-documents/IMPLEMENTATION_GUIDE`,
    );
    expect(result).toEqual({ updatedDraft });
  });

  it('saves the authored roadmap content, sending blank sections as null', async () => {
    const updatedDraft = {
      id: narrativeDocumentDraftId,
      matrixRevisionId,
      kind: 'CLOSURE_ROADMAP',
      version: 4,
      artifacts: [],
    };
    mocks.updateNarrativeDocumentDraft.mockResolvedValue(updatedDraft);

    const result = await updateNarrativeDocumentDraftAction(
      {},
      roadmapUpdateForm({ criticalPath: '   ' }),
    );

    expect(mocks.updateNarrativeDocumentDraft).toHaveBeenCalledWith(
      'synthetic-session',
      narrativeDocumentDraftId,
      {
        expectedVersion: 3,
        content: {
          kind: 'CLOSURE_ROADMAP',
          title: 'Synthetic closure roadmap',
          managementObjective: 'Close every open gap before release.',
          releaseGates: 'Two synthetic release gates.',
          criticalPath: null,
          firstTenDays: 'Synthetic first-ten-days plan.',
          programControls: 'Weekly synthetic program controls.',
          gates: [
            {
              name: 'Gate A',
              workPackages: [
                { code: 'WP-1', title: 'Synthetic package', narrative: null, gapIds: [] },
              ],
            },
          ],
        },
      },
    );
    expect(result).toEqual({ updatedDraft });
  });

  it('rejects a structured section that is not valid JSON without calling the API', async () => {
    const result = await updateNarrativeDocumentDraftAction(
      {},
      guideUpdateForm({ requirementNarratives: '[{"sourceRequirementId": }' }),
    );

    expect(result.error).toMatch(/requirement narratives field is not valid JSON/);
    expect(result.submitted?.entriesJson).toBe('[{"sourceRequirementId": }');
    expect(mocks.updateNarrativeDocumentDraft).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('surfaces the shared Zod message verbatim when the structured section breaks the contract', async () => {
    const result = await updateNarrativeDocumentDraftAction(
      {},
      guideUpdateForm({
        requirementNarratives: JSON.stringify([
          {
            sourceRequirementId,
            whyItExists: null,
            currentPosition: null,
            requiredAction: null,
            closureTest: null,
          },
        ]),
      }),
    );

    expect(result.error).toBe('A requirement narrative must carry at least one authored section.');
    expect(mocks.updateNarrativeDocumentDraft).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('keeps a person’s text and requires an explicit reload after a version conflict', async () => {
    mocks.updateNarrativeDocumentDraft.mockRejectedValue(
      new ForgeOpsApiError(
        409,
        'This narrative document changed; reload before saving.',
        'VERSION_CONFLICT',
      ),
    );

    const result = await updateNarrativeDocumentDraftAction({}, roadmapUpdateForm());

    expect(result.error).toBe('This narrative document changed; reload before saving.');
    expect(result.reloadRequired).toBe(true);
    expect(result.submitted?.title).toBe('Synthetic closure roadmap');
    expect(result.submitted?.sections['managementObjective']).toBe(
      'Close every open gap before release.',
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
