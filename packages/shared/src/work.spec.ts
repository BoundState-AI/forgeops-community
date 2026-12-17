// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  BlockerDetailsSchema,
  findNewlyGainedAuthorizingSlots,
  findWorkItemPartyConflicts,
  formatWorkItemDisplayId,
  WORK_ITEM_MAX_QUERY_OFFSET,
  WORK_ITEM_NORMALIZED_TITLE_MAX,
  updateTouchesPartyAssignment,
  updateWouldClearTriageField,
  SYNTHETIC_WORK_ITEM_TITLES,
  WORK_ITEM_PARTY_ASSIGNMENT_FIELDS,
  WORK_ITEM_TYPES_WITHOUT_REQUIRED_REVIEW,
  WorkItemAttachmentCreateRequestSchema,
  normalizeWorkItemTitle,
  WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT,
  WORK_ITEM_TRIAGE_PAGE_SIZE,
  WorkItemCancellationReasonSchema,
  WorkItemCreateRequestSchema,
  WorkItemDuplicateCandidateListSchema,
  WorkItemDuplicateCandidateSchema,
  WorkItemDuplicateQuerySchema,
  WorkItemQuerySchema,
  WorkItemDisplayIdSchema,
  WorkItemIdParamSchema,
  WorkItemProjectFilterSchema,
  WorkItemTransitionRequestSchema,
  WorkItemTypeSchema,
  WorkItemUpdateRequestSchema,
  workItemTypeRequiresReview,
  priorityChangeRequiresCriticalAuthority,
  findCompetingPriorityPairs,
  WorkPriorityConflictQuerySchema,
  workExecutionHolderId,
  WorkPriorityConflictResolutionRequestSchema,
  type WorkItemPartyAssignment,
} from './work';
import { WORK_ITEM_PRE_TRIAGE_OR_TERMINAL_STATES } from './work-lifecycle';

const projectId = '0190f000-0000-7000-8000-000000000090';

describe('M1.1: the §6.6 work-item contract', () => {
  it('offers the thirteen specified work-item types', () => {
    expect(WorkItemTypeSchema.options).toHaveLength(13);
    expect(WorkItemTypeSchema.options).toContain('ENGINEERING_CHANGE');
    expect(WorkItemTypeSchema.options).toContain('CORRECTIVE_ACTION');
  });

  it('requires review for every type except the explicitly exempt ones', () => {
    for (const type of WorkItemTypeSchema.options) {
      expect(workItemTypeRequiresReview(type)).toBe(
        !WORK_ITEM_TYPES_WITHOUT_REQUIRED_REVIEW.includes(type),
      );
    }

    expect(workItemTypeRequiresReview('ENGINEERING_CHANGE')).toBe(true);
    expect(workItemTypeRequiresReview('TASK')).toBe(false);
  });

  it('derives a padded, human-readable display identifier', () => {
    expect(formatWorkItemDisplayId(1)).toBe('WORK-000001');
    expect(formatWorkItemDisplayId(123456)).toBe('WORK-123456');
    expect(formatWorkItemDisplayId(1234567)).toBe('WORK-1234567');
    expect(WorkItemDisplayIdSchema.safeParse('WORK-000001').success).toBe(true);
    expect(WorkItemDisplayIdSchema.safeParse('WORK-1').success).toBe(false);
    expect(WorkItemDisplayIdSchema.safeParse('0190f000-0000-7000-8000-000000000001').success).toBe(
      false,
    );
  });

  it('accepts a minimal creation request and rejects an empty title', () => {
    expect(
      WorkItemCreateRequestSchema.safeParse({
        title: 'Synthetic',
        description: 'Synthetic description.',
        type: 'TASK',
        projectId,
        requesterUrgency: 'P3',
      }).success,
    ).toBe(true);
    expect(
      WorkItemCreateRequestSchema.safeParse({
        title: '   ',
        description: 'Synthetic description.',
        type: 'TASK',
        projectId,
        requesterUrgency: 'P3',
      }).success,
    ).toBe(false);
  });

  it('requires a requester urgency statement on new work without treating it as priority', () => {
    const request = {
      title: 'Synthetic',
      description: 'Synthetic description.',
      type: 'TASK' as const,
      projectId,
    };

    expect(WorkItemCreateRequestSchema.safeParse(request).success).toBe(false);
    expect(
      WorkItemCreateRequestSchema.parse({ ...request, requesterUrgency: 'P1' }).requesterUrgency,
    ).toBe('P1');
  });

  it('rejects requester urgency through the generic update contract', () => {
    expect(
      WorkItemUpdateRequestSchema.safeParse({
        expectedVersion: 1,
        requesterUrgency: 'P0',
        priority: 'P3',
      }).success,
    ).toBe(false);
  });

  it('records only why work was cancelled, never who cancelled it (D-0009)', () => {
    // The cancelling authority is its own field. A reason code naming an actor
    // would split the enum on a dimension it does not own, and would let the
    // same cancellation be described two ways.
    expect([...WorkItemCancellationReasonSchema.options].sort()).toEqual([
      'BLOCKER_UNRESOLVABLE',
      'CUSTOMER_CANCELLED',
      'DUPLICATE',
      'FUNDING_WITHDRAWN',
      'INVALID',
      'NO_LONGER_REQUIRED',
      'PROGRAM_CANCELLED',
      'SUPERSEDED',
    ]);
    // Every code names a cause, never an actor: funding withdrawn and customer
    // cancelled are things that happened to the work, not people who acted.
    expect(WorkItemCancellationReasonSchema.safeParse('WITHDRAWN_BY_REQUESTER').success).toBe(
      false,
    );

    for (const reason of WorkItemCancellationReasonSchema.options) {
      expect(reason, `${reason} names an actor rather than a cause`).not.toMatch(
        /REQUESTER|OWNER|MANAGER|APPROVER|REVIEWER|EXECUTOR/,
      );
    }
  });

  it('rejects a state field on the generic update contract', () => {
    expect(
      WorkItemUpdateRequestSchema.safeParse({
        expectedVersion: 3,
        title: 'Renamed',
        state: 'VERIFIED',
      }).success,
    ).toBe(false);
    expect(WorkItemUpdateRequestSchema.safeParse({ title: 'Renamed' }).success).toBe(false);
  });

  it('requires an idempotency key and a concurrency version on every transition', () => {
    expect(
      WorkItemTransitionRequestSchema.safeParse({ to: 'SUBMITTED', expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        to: 'SUBMITTED',
        idempotencyKey: 'synthetic-idempotency-key-1',
      }).success,
    ).toBe(false);
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        to: 'SUBMITTED',
        expectedVersion: 1,
        idempotencyKey: 'short',
      }).success,
    ).toBe(false);
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        to: 'SUBMITTED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-1',
      }).success,
    ).toBe(true);
  });

  it('demands all six §7.8 blocker fields, defaulting only the escalation state', () => {
    const complete = {
      blockerDescription: 'A synthetic blocker.',
      blockerOwnerPersonId: '0190f000-0000-7000-8000-000000000025',
      expectedResolutionDate: '2026-08-24T00:00:00.000Z',
      blockerImpact: 'A synthetic impact.',
    };

    expect(BlockerDetailsSchema.parse(complete).escalationState).toBe('NONE');

    for (const omitted of Object.keys(complete)) {
      const partial = Object.fromEntries(
        Object.entries(complete).filter(([field]) => field !== omitted),
      );
      expect(BlockerDetailsSchema.safeParse(partial).success, `${omitted} is required`).toBe(false);
    }
  });

  it('binds an attachment to a link or an object, never neither', () => {
    expect(
      WorkItemAttachmentCreateRequestSchema.safeParse({
        kind: 'LINK',
        label: 'Synthetic',
        uri: 'https://synthetic.invalid/doc',
      }).success,
    ).toBe(true);
    expect(
      WorkItemAttachmentCreateRequestSchema.safeParse({ kind: 'LINK', label: 'Synthetic' }).success,
    ).toBe(false);
    expect(
      WorkItemAttachmentCreateRequestSchema.safeParse({
        kind: 'OBJECT',
        label: 'Synthetic',
        storageKey: 'synthetic/key',
      }).success,
    ).toBe(true);
    expect(
      WorkItemAttachmentCreateRequestSchema.safeParse({ kind: 'OBJECT', label: 'Synthetic' })
        .success,
    ).toBe(false);
  });

  it('validates route parameters and the optional project filter', () => {
    expect(WorkItemIdParamSchema.safeParse('0190f000-0000-7000-8000-0000000000a0').success).toBe(
      true,
    );
    expect(WorkItemIdParamSchema.safeParse('nope').success).toBe(false);
    expect(WorkItemProjectFilterSchema.safeParse(undefined).success).toBe(true);
    expect(WorkItemProjectFilterSchema.safeParse('nope').success).toBe(false);
  });
});

describe('M1.1 (fix D-0014): §8 distinct-party separation of duties', () => {
  const requester = '0190f000-0000-7000-8000-000000000001';
  const executor = '0190f000-0000-7000-8000-000000000002';
  const approver = '0190f000-0000-7000-8000-000000000003';
  const reviewer = '0190f000-0000-7000-8000-000000000004';
  const owner = '0190f000-0000-7000-8000-000000000005';
  const contributor = '0190f000-0000-7000-8000-000000000006';

  function assignment(overrides: Partial<WorkItemPartyAssignment> = {}): WorkItemPartyAssignment {
    return {
      requesterPersonId: requester,
      approverPersonId: approver,
      accountableOwnerPersonId: owner,
      executorPersonId: executor,
      contributorPersonIds: [contributor],
      reviewerPersonIds: [reviewer],
      ...overrides,
    };
  }

  it('accepts fully distinct parties', () => {
    expect(findWorkItemPartyConflicts(assignment())).toEqual([]);
  });

  it('rejects an executor who is also a reviewer (the self-verification vector)', () => {
    const conflicts = findWorkItemPartyConflicts(
      assignment({ reviewerPersonIds: [reviewer, executor] }),
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatch(/executor.*reviewer/i);
  });

  it('rejects an executor who is also the approver, and a requester who is the approver', () => {
    expect(findWorkItemPartyConflicts(assignment({ approverPersonId: executor }))).toHaveLength(1);
    expect(findWorkItemPartyConflicts(assignment({ approverPersonId: requester }))).toHaveLength(1);
  });

  it('M1.2 remediation: rejects an accountable owner who is also a reviewer', () => {
    // The owner is a member of the transition matrix's execution party, so an
    // owner holding the reviewer slot verifies work they could have done
    // themselves. Disqualifying only the role literally named "executor" left
    // this open.
    const conflicts = findWorkItemPartyConflicts(
      assignment({ reviewerPersonIds: [reviewer, owner] }),
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatch(/accountable owner.*reviewers/i);
  });

  it('M1.2 remediation: rejects a contributor who is also a reviewer', () => {
    const conflicts = findWorkItemPartyConflicts(
      assignment({ reviewerPersonIds: [reviewer, contributor] }),
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatch(/contributor.*reviewers/i);
  });

  it('M1.2 remediation: still allows the accountable owner to be the approver (§7.4)', () => {
    // §7.4 is "the accountable manager or authority accepts the work", so this
    // pairing is the intended arrangement, not a conflict. Guarding it stops a
    // future tightening from over-reaching into a legitimate workflow.
    expect(findWorkItemPartyConflicts(assignment({ approverPersonId: owner }))).toEqual([]);
  });

  it('tolerates null approver and executor slots', () => {
    expect(
      findWorkItemPartyConflicts(
        assignment({ approverPersonId: null, executorPersonId: null, reviewerPersonIds: [] }),
      ),
    ).toEqual([]);
  });

  it('detects a party assignment touch only when a party field is present', () => {
    expect(updateTouchesPartyAssignment({ expectedVersion: 1, title: 'x' })).toBe(false);
    expect(updateTouchesPartyAssignment({ expectedVersion: 1, executorPersonId: executor })).toBe(
      true,
    );
    expect(
      updateTouchesPartyAssignment({ expectedVersion: 1, reviewerPersonIds: [reviewer] }),
    ).toBe(true);
    // Every declared party field flips the detector.
    for (const field of WORK_ITEM_PARTY_ASSIGNMENT_FIELDS) {
      const value = field.endsWith('Ids') ? [reviewer] : reviewer;
      expect(updateTouchesPartyAssignment({ expectedVersion: 1, [field]: value }), field).toBe(
        true,
      );
    }
  });
});

describe('M1.2: title normalization for duplicate surfacing', () => {
  it('folds the differences that hide a duplicate', () => {
    // Case, punctuation, and spacing are exactly how the same request gets
    // filed twice and looks different both times.
    expect(normalizeWorkItemTitle('Re-calibrate  Nozzle #3')).toBe('re calibrate nozzle 3');
    expect(normalizeWorkItemTitle('recalibrate nozzle 3')).toBe('recalibrate nozzle 3');
    expect(normalizeWorkItemTitle('RE-CALIBRATE NOZZLE #3')).toBe(
      normalizeWorkItemTitle('re-calibrate nozzle #3'),
    );
  });

  it('folds diacritics, because a pasted title carries them and a typed one does not', () => {
    expect(normalizeWorkItemTitle('Réparer la buse')).toBe('reparer la buse');
    expect(normalizeWorkItemTitle('Réparer la buse')).toBe(
      normalizeWorkItemTitle('Reparer la buse'),
    );
  });

  it('keeps digits and letters from other scripts rather than deleting them', () => {
    expect(normalizeWorkItemTitle('Ω-ring seal 12')).toBe('ω ring seal 12');
  });

  it('reduces a title of pure punctuation to nothing, so it can be refused', () => {
    expect(normalizeWorkItemTitle('---')).toBe('');
    expect(normalizeWorkItemTitle('   ')).toBe('');
  });

  it('is idempotent — normalizing a normalized title changes nothing', () => {
    for (const title of ['Re-calibrate  Nozzle #3', 'Réparer la buse', 'plain title']) {
      const once = normalizeWorkItemTitle(title);

      expect(normalizeWorkItemTitle(once)).toBe(once);
    }
  });
});

describe('M1.2: the intake and triage query contracts', () => {
  it('accepts the link on create as a URL, and rejects a non-URL', () => {
    const base = {
      title: 'Synthetic',
      description: 'Synthetic description.',
      type: 'TASK' as const,
      projectId,
      requesterUrgency: 'P3' as const,
    };

    expect(
      WorkItemCreateRequestSchema.safeParse({
        ...base,
        externalReference: 'https://synthetic.invalid/ticket/1',
      }).success,
    ).toBe(true);
    expect(
      WorkItemCreateRequestSchema.safeParse({ ...base, externalReference: 'nope' }).success,
    ).toBe(false);
    // Absent is fine; the link is optional.
    expect(WorkItemCreateRequestSchema.safeParse(base).success).toBe(true);
  });

  it('bounds every queue page, so no query can ask for the whole table', () => {
    const parsed = WorkItemQuerySchema.parse({});

    expect(parsed.limit).toBe(WORK_ITEM_TRIAGE_PAGE_SIZE);
    expect(parsed.offset).toBe(0);
    expect(WorkItemQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(WorkItemQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(WorkItemQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });

  it('coerces the query-string forms a browser actually sends', () => {
    const parsed = WorkItemQuerySchema.parse({ awaitingTriage: 'true', limit: '10', offset: '5' });

    expect(parsed).toMatchObject({ awaitingTriage: true, limit: 10, offset: 5 });
  });

  it('reads every boolean form for what it says, not for its truthiness', () => {
    // z.coerce.boolean() would make all four of these true, so a caller asking
    // for the unfiltered queue would silently get the filtered one.
    for (const [input, expected] of [
      ['true', true],
      ['1', true],
      ['false', false],
      ['0', false],
      [true, true],
      [false, false],
    ] as const) {
      expect(
        WorkItemQuerySchema.parse({ awaitingTriage: input }).awaitingTriage,
        `${String(input)} must parse as ${String(expected)}`,
      ).toBe(expected);
    }

    // Anything else is a malformed query, not a silent default.
    expect(WorkItemQuerySchema.safeParse({ awaitingTriage: 'yes' }).success).toBe(false);
  });

  it('requires a title to look for duplicates and caps the candidate list', () => {
    expect(WorkItemDuplicateQuerySchema.safeParse({ title: '' }).success).toBe(false);
    expect(WorkItemDuplicateQuerySchema.safeParse({ title: 'Recalibrate' }).success).toBe(true);
    expect(
      WorkItemDuplicateCandidateListSchema.safeParse(
        Array.from({ length: WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT + 1 }, () => candidate()),
      ).success,
    ).toBe(false);
  });

  it('holds a candidate similarity inside 0..1', () => {
    expect(WorkItemDuplicateCandidateSchema.safeParse(candidate({ similarity: 1 })).success).toBe(
      true,
    );
    expect(WorkItemDuplicateCandidateSchema.safeParse(candidate({ similarity: 1.5 })).success).toBe(
      false,
    );
  });
});

function candidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '0190f000-0000-7000-8000-0000000000a0',
    displayId: 'WORK-000001',
    title: 'Synthetic',
    state: 'SUBMITTED',
    projectId,
    requesterPersonId: '0190f000-0000-7000-8000-000000000021',
    createdAt: '2026-07-26T00:00:00.000Z',
    similarity: 0.9,
    ...overrides,
  };
}

describe('M1.2 (Codex review): a title must survive normalization', () => {
  const base = {
    description: 'Synthetic description.',
    type: 'TASK' as const,
    projectId,
    requesterUrgency: 'P3' as const,
  };

  it('rejects a title that reduces to nothing, rather than letting the database refuse it', () => {
    // These pass a bare length check and normalize to '', which the
    // normalized_title CHECK then rejects — a 500 for what is a bad request.
    for (const title of ['---', '   ...   ', '###', '—–—']) {
      expect(
        WorkItemCreateRequestSchema.safeParse({ ...base, title }).success,
        `create should reject ${JSON.stringify(title)}`,
      ).toBe(false);
      expect(
        WorkItemUpdateRequestSchema.safeParse({ expectedVersion: 1, title }).success,
        `update should reject ${JSON.stringify(title)}`,
      ).toBe(false);
    }
  });

  it('accepts a title carrying any letter or digit, including non-Latin scripts', () => {
    for (const title of ['Recalibrate #2', '3', 'Ω-ring', 'Réparer la buse']) {
      expect(
        WorkItemCreateRequestSchema.safeParse({ ...base, title }).success,
        `create should accept ${JSON.stringify(title)}`,
      ).toBe(true);
      expect(normalizeWorkItemTitle(title).length).toBeGreaterThan(0);
    }
  });
});

describe('M1.3a: P0/P1 changes have a narrow, pure authority predicate', () => {
  it.each([
    ['P2', 'P3', false],
    ['P1', 'P1', false],
    ['P2', 'P1', true],
    ['P1', 'P2', true],
    [null, 'P0', true],
    ['P0', null, true],
  ] as const)('%s -> %s requires critical authority: %s', (current, next, expected) => {
    expect(priorityChangeRequiresCriticalAuthority(current, next)).toBe(expected);
  });
});

describe('M1.2 remediation: assignment cannot mint the authority it confers', () => {
  const actor = '0190f000-0000-7000-8000-0000000000a1';
  const other = '0190f000-0000-7000-8000-0000000000a2';

  function assignment(overrides: Partial<WorkItemPartyAssignment> = {}): WorkItemPartyAssignment {
    return {
      requesterPersonId: other,
      approverPersonId: null,
      accountableOwnerPersonId: null,
      executorPersonId: null,
      contributorPersonIds: [],
      reviewerPersonIds: [],
      ...overrides,
    };
  }

  it('names each authorizing slot the actor newly occupies', () => {
    const before = assignment();

    expect(
      findNewlyGainedAuthorizingSlots(actor, before, assignment({ approverPersonId: actor })),
    ).toEqual(['approverPersonId']);
    expect(
      findNewlyGainedAuthorizingSlots(
        actor,
        before,
        assignment({ accountableOwnerPersonId: actor }),
      ),
    ).toEqual(['accountableOwnerPersonId']);
    expect(
      findNewlyGainedAuthorizingSlots(actor, before, assignment({ reviewerPersonIds: [actor] })),
    ).toEqual(['reviewerPersonIds']);
  });

  it('ignores slots granted to someone else — assigning others is the normal act', () => {
    expect(
      findNewlyGainedAuthorizingSlots(
        actor,
        assignment(),
        assignment({
          approverPersonId: other,
          accountableOwnerPersonId: other,
          reviewerPersonIds: [other],
        }),
      ),
    ).toEqual([]);
  });

  it('treats re-writing a slot the actor already held as a no-op, not an escalation', () => {
    const held = assignment({ approverPersonId: actor, reviewerPersonIds: [actor, other] });

    expect(findNewlyGainedAuthorizingSlots(actor, held, held)).toEqual([]);
  });

  it('does not treat the executor slot as authorizing — it confers no approval', () => {
    expect(
      findNewlyGainedAuthorizingSlots(actor, assignment(), assignment({ executorPersonId: actor })),
    ).toEqual([]);
  });
});

describe('M1.2 remediation: the title bound covers what is stored, not only what is typed', () => {
  // `description` is required; omitting it would make every create assertion
  // below fail for that reason instead of the title, which would make the
  // rejection test pass whether or not the bound exists.
  const base = {
    title: 'placeholder',
    description: 'Synthetic description.',
    type: 'TASK' as const,
    projectId,
    requesterUrgency: 'P3' as const,
    requestedDate: '2026-07-01T00:00:00.000Z',
  };

  it('rejects a title whose normalized form overflows the column', () => {
    // NFKD decomposes each ligature into three characters, so this passes the
    // 200-character input bound and produces 300 characters for a VARCHAR(200)
    // column — a storage error where a validation error belongs.
    const title = 'ﬃ'.repeat(100);

    expect(title.length).toBeLessThanOrEqual(200);
    expect(normalizeWorkItemTitle(title).length).toBeGreaterThan(WORK_ITEM_NORMALIZED_TITLE_MAX);
    expect(WorkItemCreateRequestSchema.safeParse({ ...base, title }).success).toBe(false);
    expect(WorkItemUpdateRequestSchema.safeParse({ expectedVersion: 1, title }).success).toBe(
      false,
    );
  });

  it('accepts a ligature title that still fits once decomposed', () => {
    const title = 'ﬃ'.repeat(60);

    expect(normalizeWorkItemTitle(title).length).toBeLessThanOrEqual(
      WORK_ITEM_NORMALIZED_TITLE_MAX,
    );
    expect(WorkItemCreateRequestSchema.safeParse({ ...base, title }).success).toBe(true);
  });
});

describe('M1.2 remediation: paging inputs are bounded and strictly parsed', () => {
  it('refuses an offset beyond the paging bound', () => {
    expect(WorkItemQuerySchema.safeParse({ offset: WORK_ITEM_MAX_QUERY_OFFSET }).success).toBe(
      true,
    );
    expect(WorkItemQuerySchema.safeParse({ offset: WORK_ITEM_MAX_QUERY_OFFSET + 1 }).success).toBe(
      false,
    );
  });

  it('refuses numeric forms a query string never legitimately carries', () => {
    // z.coerce.number() accepts every one of these; an HTTP integer contract
    // does not.
    for (const offset of ['1e3', ' 12 ', '', '-1', '1.5', [5]]) {
      expect(
        WorkItemQuerySchema.safeParse({ offset }).success,
        `${JSON.stringify(offset)} must not parse as an offset`,
      ).toBe(false);
    }

    expect(WorkItemQuerySchema.parse({ offset: '25', limit: '10' })).toMatchObject({
      offset: 25,
      limit: 10,
    });
  });
});

describe('M1.2 remediation: an item past triage keeps an owner and a priority', () => {
  const person = '0190f000-0000-7000-8000-0000000000b1';
  const other = '0190f000-0000-7000-8000-0000000000b2';
  const stored = { accountableOwnerPersonId: person, priority: 'P3' as const };

  it('reports a clear when either field is explicitly nulled', () => {
    expect(
      updateWouldClearTriageField(stored, { expectedVersion: 1, accountableOwnerPersonId: null }),
    ).toBe(true);
    expect(updateWouldClearTriageField(stored, { expectedVersion: 1, priority: null })).toBe(true);
  });

  it('does not report a clear for a reassignment', () => {
    // Changing who holds the slot is not emptying it, and refusing that would
    // make a mis-assignment permanent.
    expect(
      updateWouldClearTriageField(stored, { expectedVersion: 1, accountableOwnerPersonId: other }),
    ).toBe(false);
    expect(updateWouldClearTriageField(stored, { expectedVersion: 1, priority: 'P1' })).toBe(false);
  });

  it('leaves an omitted field at its stored value', () => {
    expect(updateWouldClearTriageField(stored, { expectedVersion: 1, title: 'Renamed' })).toBe(
      false,
    );
    // Already empty and untouched still counts as a clear, because the
    // resulting record is the thing being judged, not the request.
    expect(
      updateWouldClearTriageField(
        { accountableOwnerPersonId: null, priority: 'P3' },
        { expectedVersion: 1, title: 'Renamed' },
      ),
    ).toBe(true);
  });

  it('groups the states that owe nobody an owner: before triage, or stopped', () => {
    expect([...WORK_ITEM_PRE_TRIAGE_OR_TERMINAL_STATES].sort()).toEqual([
      'CANCELLED',
      'CLOSED',
      'DRAFT',
      'SUBMITTED',
    ]);
  });
});

describe('M1.3b: competing priority work is detected for the execution holder', () => {
  const base = {
    state: 'IN_PROGRESS' as const,
    accountableOwnerPersonId: '0190f000-0000-7000-8000-0000000000b1',
    executorPersonId: null,
    targetDate: null,
    estimatedEffortHours: null,
    remainingEffortHours: null,
  };

  it('bounds and validates conflict queue pagination', () => {
    expect(WorkPriorityConflictQuerySchema.parse({ limit: '25', offset: '50' })).toEqual({
      limit: 25,
      offset: 50,
    });
    expect(() => WorkPriorityConflictQuerySchema.parse({ limit: '101' })).toThrow();
    expect(() => WorkPriorityConflictQuerySchema.parse({ offset: '-1' })).toThrow();
  });

  it('uses executor first and owner as the fallback holder', () => {
    expect(workExecutionHolderId(base)).toBe(base.accountableOwnerPersonId);
    expect(
      workExecutionHolderId({ ...base, executorPersonId: '0190f000-0000-7000-8000-0000000000b2' }),
    ).toBe('0190f000-0000-7000-8000-0000000000b2');
  });

  it('pairs different requesters with different approved priorities', () => {
    const pairs = findCompetingPriorityPairs([
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c1',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d1',
        priority: 'P1',
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c2',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d2',
        priority: 'P3',
      },
    ]);

    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.map((item) => item.id)).toEqual([
      '0190f000-0000-7000-8000-0000000000c1',
      '0190f000-0000-7000-8000-0000000000c2',
    ]);
  });

  it('ignores same-requester, same-priority, unassigned, and terminal work', () => {
    const pairs = findCompetingPriorityPairs([
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c3',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d3',
        priority: 'P1',
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c4',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d3',
        priority: 'P3',
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c5',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d3',
        priority: 'P1',
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c6',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d3',
        priority: 'P1',
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c7',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d6',
        priority: 'P2',
        accountableOwnerPersonId: null,
      },
      {
        ...base,
        id: '0190f000-0000-7000-8000-0000000000c8',
        requesterPersonId: '0190f000-0000-7000-8000-0000000000d7',
        priority: 'P0',
        state: 'CLOSED',
      },
    ]);

    expect(pairs).toHaveLength(0);
  });
});

describe('M1.3b: conflict resolution requests carry complete decisions', () => {
  const base = { expectedVersion: 1 };

  it('allows an acknowledgement without terminal resolution fields', () => {
    expect(
      WorkPriorityConflictResolutionRequestSchema.safeParse({
        ...base,
        state: 'ACKNOWLEDGED',
      }).success,
    ).toBe(true);
  });

  it('rejects an acknowledgement that includes a terminal resolution code', () => {
    const parsed = WorkPriorityConflictResolutionRequestSchema.safeParse({
      ...base,
      state: 'ACKNOWLEDGED',
      resolutionCode: 'RESEQUENCED',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message)).toContain(
      'Acknowledgement cannot carry a terminal resolution code.',
    );
  });

  it('requires both a code and summary for terminal decisions', () => {
    const missingBoth = WorkPriorityConflictResolutionRequestSchema.safeParse({
      ...base,
      state: 'RESOLVED',
    });
    const missingSummary = WorkPriorityConflictResolutionRequestSchema.safeParse({
      ...base,
      state: 'DISMISSED',
      resolutionCode: 'NOT_A_CONFLICT',
    });

    expect(missingBoth.success).toBe(false);
    expect(missingBoth.error?.issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([
        'A terminal conflict decision requires a resolution code.',
        'A terminal conflict decision requires a summary.',
      ]),
    );
    expect(missingSummary.success).toBe(false);
    expect(missingSummary.error?.issues.map((issue) => issue.message)).toContain(
      'A terminal conflict decision requires a summary.',
    );
  });

  it('accepts a terminal decision when both fields are present', () => {
    expect(
      WorkPriorityConflictResolutionRequestSchema.safeParse({
        ...base,
        state: 'RESOLVED',
        resolutionCode: 'CONDITION_CLEARED',
        resolutionSummary: 'Synthetic conflict condition cleared.',
      }).success,
    ).toBe(true);
  });
});

describe('the seeded duplicate pair is near, not identical', () => {
  it('normalizes to two different strings', () => {
    // Identical normalized forms score 1.0, which passes a "similarity above
    // the threshold" check while proving only that equality works. This is the
    // cheap guard; verify-seed measures the actual trigram score.
    const first = normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE);
    const second = normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.NEAR_DUPLICATE);

    expect(first).not.toBe(second);
    // Still recognisably the same request: most tokens shared, so the pair sits
    // well above the surfacing threshold rather than merely differing.
    const shared = first.split(' ').filter((token) => second.split(' ').includes(token));
    expect(shared.length).toBeGreaterThanOrEqual(4);
  });

  it('says on its face that it is synthetic', () => {
    for (const title of Object.values(SYNTHETIC_WORK_ITEM_TITLES)) {
      expect(title.toLowerCase(), title).toContain('synthetic fixture');
    }
  });
});
