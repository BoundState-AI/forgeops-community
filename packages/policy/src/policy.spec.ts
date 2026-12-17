// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { ACTION_POLICIES } from './policy';

import { evaluatePolicy, PolicyActionSchema, type PolicyAction, type PolicyInput } from './policy';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const otherOrganizationId = '0190f000-0000-7000-8000-000000000002';
const personId = '0190f000-0000-7000-8000-000000000020';

function input(overrides: Partial<PolicyInput> = {}): PolicyInput {
  return {
    principal: {
      organizationId,
      personId,
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    },
    action: 'directory.role_assignment.assign',
    resource: {
      organizationId,
    },
    ...overrides,
  };
}

function authorizedInputForAction(
  action: PolicyAction,
  roleKeys: PolicyInput['principal']['roleKeys'],
): PolicyInput {
  if (action !== 'marking.downgrade') {
    return input({ action, principal: { organizationId, personId, roleKeys } });
  }

  return input({
    action,
    principal: {
      organizationId,
      personId,
      roleKeys,
      markingClearance: {
        taxonomyVersion: 'synthetic-m4.3.1',
        maxLevel: 'SYNTHETIC_HIGHLY_RESTRICTED',
        compartments: [],
        exclusiveRegimes: [],
        personStatus: 'SYNTHETIC_DOMESTIC',
        foreignPersonException: false,
        exportEligible: true,
      },
    },
    resource: {
      organizationId,
      marking: {
        taxonomyVersion: 'synthetic-m4.3.1',
        level: 'SYNTHETIC_RESTRICTED',
        compartments: [],
      },
      requestedMarking: {
        taxonomyVersion: 'synthetic-m4.3.1',
        level: 'SYNTHETIC_UNCONTROLLED',
        compartments: [],
      },
      markingRationale: 'Synthetic test-only downgrade.',
    },
  });
}

describe('policy engine', () => {
  it('allows an explicitly authorized role-based action', () => {
    expect(evaluatePolicy(input())).toEqual({ effect: 'ALLOW' });
  });

  it('allows authenticated-only actions without special roles', () => {
    for (const action of [
      'identity.principal.read',
      'identity.session.revoke',
      'directory.snapshot.read',
      'programs.portfolio.read',
      'search.read',
    ] as const) {
      expect(
        evaluatePolicy(
          input({
            action,
            principal: { organizationId, personId, roleKeys: [] },
          }),
        ),
      ).toEqual({ effect: 'ALLOW' });
    }
  });

  it('denies when the required role is missing', () => {
    expect(
      evaluatePolicy(
        input({
          principal: { organizationId, personId, roleKeys: ['ENGINEER'] },
        }),
      ),
    ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
  });

  it('restricts authoritative relationship mutations to engineering, quality, or manager roles', () => {
    for (const action of ['relationship.create', 'relationship.retire'] as const) {
      expect(
        evaluatePolicy(
          input({
            action,
            principal: { organizationId, personId, roleKeys: [] },
          }),
        ),
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });

      for (const roleKey of [
        'ENGINEER',
        'QUALITY_ENGINEER',
        'FUNCTIONAL_MANAGER',
        'PROGRAM_PROJECT_MANAGER',
      ] as const) {
        expect(
          evaluatePolicy(
            input({
              action,
              principal: { organizationId, personId, roleKeys: [roleKey] },
            }),
          ),
        ).toEqual({ effect: 'ALLOW' });
      }
    }
  });

  it('denies on an organization scope mismatch', () => {
    expect(evaluatePolicy(input({ resource: { organizationId: otherOrganizationId } }))).toEqual({
      effect: 'DENY',
      reason: 'organization-scope-mismatch',
    });
  });

  it('denies unknown actions and malformed input instead of throwing', () => {
    expect(evaluatePolicy({ ...input(), action: 'unknown.action' })).toEqual({
      effect: 'DENY',
      reason: 'policy-input-invalid',
    });
    expect(evaluatePolicy(undefined)).toEqual({
      effect: 'DENY',
      reason: 'policy-input-invalid',
    });
    expect(evaluatePolicy({ principal: null, action: null, resource: null })).toEqual({
      effect: 'DENY',
      reason: 'policy-input-invalid',
    });
  });

  it('denies with a fault reason when reading the input itself throws', () => {
    const trapped = {
      get principal(): never {
        throw new Error('adversarial getter');
      },
      action: 'directory.snapshot.read',
      resource: {
        organizationId,
      },
    };

    expect(evaluatePolicy(trapped)).toEqual({
      effect: 'DENY',
      reason: 'policy-evaluation-fault',
    });
  });

  it('exposes every governed action through the action catalog', () => {
    const expectedActions = [
      'identity.principal.read',
      'identity.session.revoke',
      'directory.snapshot.read',
      'directory.role_assignment.assign',
      'programs.portfolio.read',
      'programs.program.create',
      'programs.project.create',
      'programs.project_membership.assign',
      'build.initiation.read',
      'build.initiation.create',
      'build.initiation.update',
      'build.initiation.validate',
      'build.initiation.release',
      'work.item.read',
      'work.dashboard.personal.read',
      'work.dashboard.manager.read',
      'notifications.read',
      'notifications.read_state.update',
      'document.reviews.read',
      'document.reviews.create',
      'document.reviews.decide',
      'document.reviews.comment',
      'document.reviews.comment.disposition',
      'search.read',
      'work.item.create',
      'work.item.update',
      'work.priority.assign_critical',
      'work.priority_conflict.read',
      'work.priority_conflict.resolve',
      'work.item.transition',
      'work.dependency.read',
      'work.dependency.create',
      'work.dependency.delete',
      'work.comment.create',
      'work.attachment.create',
      'adjudication.sessions.read',
      'adjudication.sessions.manage',
      'adjudication.claims.record',
      'adjudication.advisor.request',
      'adjudication.judgments.record',
      'adjudication.actions.confirm',
      'tailoring.requirements.read',
      'tailoring.source_intake.read',
      'tailoring.source_intake.create',
      'tailoring.source_intake.scan_retry',
      'tailoring.requirements.import',
      'tailoring.assessments.record',
      'tailoring.status_axes.record',
      'tailoring.schemes.manage',
      'tailoring.scope_claims.record',
      'tailoring.evidence.record',
      'tailoring.gaps.link_closure_action',
      'tailoring.gaps.close',
      'tailoring.assistant.request',
      'tailoring.assistant.disposition',
      'tailoring.applicability.request',
      'tailoring.applicability.approve',
      'tailoring.matrix_revisions.freeze',
      'tailoring.matrix_revisions.export',
      'tailoring.narrative_documents.manage',
      'tailoring.narrative_documents.read',
      'tailoring.canonical_source.freeze',
      'tailoring.extraction.request',
      'tailoring.extraction.read',
      'tailoring.extraction.disposition',
      'tailoring.extraction.attest_empty',
      'tailoring.extraction.promote',
      'processAssurance.pilot.read',
      'processAssurance.matrix.manage',
      'processAssurance.matrix.review',
      'processAssurance.matrix.publish',
      'processAssurance.seats.assign',
      'processAssurance.gate.evaluate',
      'processAssurance.case.read',
      'processAssurance.case.manage',
      'processAssurance.case.freeze',
      'processAssurance.disposition.create',
      'processAssurance.gap.command',
      'processAssurance.artifact.export',
      'processAssurance.feedstock.read',
      'processAssurance.feedstock.manage',
      'processAssurance.feedstock.characterize',
      'processAssurance.passport.issue',
      'processAssurance.transfer.read',
      'processAssurance.transfer.manage',
      'processAssurance.process.read',
      'processAssurance.process.manage',
      'processAssurance.envelope.promote',
      'processAssurance.readiness.read',
      'processAssurance.readiness.manage',
      'processAssurance.readiness.review',
      'processAssurance.readiness.issue',
      'processAssurance.qualification.read',
      'processAssurance.qualification.manage',
      'processAssurance.qualification.review',
      'processAssurance.qualification.issue',
      'processAssurance.assistant.request',
      'relationship.create',
      'relationship.retire',
      'relationship.read',
      'relationship.suggestion.generate',
      'relationship.suggestion.reject',
      'evidence.record.create',
      'evidence.bundle.revision.create',
      'evidence.verify',
      'evidence.read',
      'baseline.capture',
      'baseline.read',
      'baseline.reproduce',
      'baseline.impact.read',
      'decision.read',
      'decision.create',
      'decision.revise',
      'risk.read',
      'risk.create',
      'risk.revise',
      'traceability.read',
      'traceability.report.capture',
      'traceability.report.export',
      'marking.downgrade',
      'mes.traveler.read',
      'mes.traveler.draft',
      'mes.traveler.release',
      'mes.traveler.instantiate',
      'mes.traveler.observe_erp',
      'mes.traveler.supersede',
      'mes.traveler.disposition',
      'mes.execution.read',
      'mes.execution.start',
      'mes.execution.transition',
      'mes.execution.actual',
      'mes.execution.buyoff',
      'mes.ncr.read',
      'mes.ncr.raise',
      'mes.ncr.containment',
      'mes.ncr.scope',
      'mes.ncr.decision',
      'mes.ncr.disposition_operation',
      'mes.ncr.transition',
      'mes.ncr.closure',
      'mes.ncr.reopen',
      'mes.ncr.void',
      'mes.ncr.escape',
      'mes.ncr.package.export',
      'mes.genealogy.read',
      'mes.genealogy.write',
      'mes.acceptance.read',
      'mes.acceptance.evaluate',
      'mes.as-built.read',
      'mes.as-built.export',
      'mes.supplier.read',
      'mes.supplier.manage',
      'mes.supplier.transition',
      'mes.supplier.scope',
      'mes.receiving.read',
      'mes.receiving.observe_po',
      'mes.receiving.receipt',
      'mes.receiving.certificate',
      'mes.receiving.inspect',
      'mes.receiving.hold',
      'mes.receiving.release',
      'mes.competency.read',
      'mes.competency.manage',
      'mes.competency.attain',
      'mes.competency.lifecycle',
      'mes.competency.delegate',
      'mes.competency.assign',
      'mes.competency.authorize',
      'mes.equipment.read',
      'mes.equipment.manage',
      'mes.equipment.calibrate',
      'mes.equipment.maintain',
      'mes.equipment.qualify',
      'mes.equipment.hold',
      'mes.equipment.substitute',
      'mes.equipment.readiness',
      'mes.equipment.observe_adapter',
    ] as const;

    // Catalog order is a presentation detail. The contract is that every
    // governed action is present exactly once, not where a newly added action
    // happens to be inserted in the enum.
    expect(PolicyActionSchema.options).toHaveLength(expectedActions.length);
    expect([...PolicyActionSchema.options].sort()).toEqual([...expectedActions].sort());
  });

  // Finding C2: the engine must be fail-closed. Every governed action has an
  // explicit policy; none reaches ALLOW through a fallthrough. If a future
  // action is added to the schema without a policy, this test denies it with
  // `action-unmapped` and fails here rather than defaulting the action open.
  it('maps every governed action explicitly — an unmapped action never allows', () => {
    // Holding every role-gated key, each governed action must resolve to an
    // explicit ALLOW; a future action added without a policy would instead
    // deny with `action-unmapped` and fail here.
    const allRoles: PolicyInput['principal']['roleKeys'] = [
      'DOCUMENT_CONTROLLER_ADMIN',
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'MANUFACTURING_ENGINEER',
      'TECHNICIAN_OPERATOR',
      'PROGRAM_PROJECT_MANAGER',
    ];

    for (const action of PolicyActionSchema.options) {
      expect(evaluatePolicy(authorizedInputForAction(action, allRoles))).toEqual({
        effect: 'ALLOW',
      });
    }
  });

  it('admits collaborative work actions to any member by an explicit rule, not a default', () => {
    for (const action of [
      'work.item.read',
      'work.dashboard.personal.read',
      'notifications.read',
      'notifications.read_state.update',
      'work.item.create',
      'work.item.update',
      'work.item.transition',
      'work.dependency.read',
      'work.dependency.create',
      'work.dependency.delete',
      'work.comment.create',
      'work.attachment.create',
      'tailoring.requirements.read',
    ] as const) {
      expect(
        evaluatePolicy(input({ action, principal: { organizationId, personId, roleKeys: [] } })),
      ).toEqual({ effect: 'ALLOW' });
    }
  });

  it('reserves critical work priority changes to a Functional Manager', () => {
    expect(ACTION_POLICIES['work.priority.assign_critical']).toEqual({
      requireAnyRole: ['FUNCTIONAL_MANAGER'],
    });

    for (const roleKeys of [
      [],
      ['ENGINEER'],
      ['QUALITY_ENGINEER'],
      ['PROGRAM_PROJECT_MANAGER'],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['TECHNICIAN_OPERATOR'],
    ] as const) {
      expect(
        evaluatePolicy(
          input({
            action: 'work.priority.assign_critical',
            principal: { organizationId, personId, roleKeys: [...roleKeys] },
          }),
        ),
        roleKeys.join(',') || 'no role',
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }

    expect(
      evaluatePolicy(
        input({
          action: 'work.priority.assign_critical',
          principal: { organizationId, personId, roleKeys: ['FUNCTIONAL_MANAGER'] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('gates review mutation actions to review-capable roles', () => {
    for (const action of [
      'document.reviews.create',
      'document.reviews.decide',
      'document.reviews.comment',
      'document.reviews.comment.disposition',
    ] as const) {
      expect(
        evaluatePolicy(
          input({
            action,
            principal: { organizationId, personId, roleKeys: ['PROGRAM_PROJECT_MANAGER'] },
          }),
        ),
        action,
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }

    expect(
      evaluatePolicy(
        input({
          action: 'document.reviews.read',
          principal: { organizationId, personId, roleKeys: ['PROGRAM_PROJECT_MANAGER'] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('admits conflict resolution before the service applies manager scoping', () => {
    expect(
      evaluatePolicy(
        input({
          action: 'work.priority_conflict.read',
          principal: { organizationId, personId, roleKeys: [] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });

    expect(
      evaluatePolicy(
        input({
          action: 'work.priority_conflict.resolve',
          principal: { organizationId, personId, roleKeys: ['ENGINEER'] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluatePolicy(
        input({
          action: 'work.priority_conflict.resolve',
          principal: { organizationId, personId, roleKeys: ['FUNCTIONAL_MANAGER'] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('gates a requirement import behind document-control authority', () => {
    // Importing establishes what a project is assessed against, and a wrong or
    // partial import is not visibly wrong afterwards — the matrix simply is not
    // the matrix anybody checked. So it is not an any-member act, unlike reading.
    expect(
      evaluatePolicy(
        input({
          action: 'tailoring.requirements.import',
          principal: { organizationId, personId, roleKeys: [] },
        }),
      ).effect,
    ).toBe('DENY');

    for (const role of ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER']) {
      expect(
        evaluatePolicy(
          input({
            action: 'tailoring.requirements.import',
            principal: { organizationId, personId, roleKeys: [role] },
          }),
        ),
        role,
      ).toEqual({ effect: 'ALLOW' });
    }
  });
  it('gates assessment recording to technical or quality judgement authority', () => {
    // Importing preserves the corpus; an assessment decides how that corpus
    // bears on a project. The latter is technical judgement, independently
    // reviewable by quality, and document control alone is not enough.
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['PROGRAM_PROJECT_MANAGER'],
    ];

    for (const roleKeys of deniedRoleSets) {
      expect(
        evaluatePolicy(
          input({
            action: 'tailoring.assessments.record',
            principal: { organizationId, personId, roleKeys },
          }),
        ),
        roleKeys.join(',') || 'no role',
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }

    for (const role of ['ENGINEER', 'QUALITY_ENGINEER'] as const) {
      expect(
        evaluatePolicy(
          input({
            action: 'tailoring.assessments.record',
            principal: { organizationId, personId, roleKeys: [role] },
          }),
        ),
        role,
      ).toEqual({ effect: 'ALLOW' });
    }
  });

  it('keeps freeze technical while allowing management to export', () => {
    expect(
      evaluatePolicy(
        input({
          action: 'tailoring.matrix_revisions.freeze',
          principal: { organizationId, personId, roleKeys: ['PROGRAM_PROJECT_MANAGER'] },
        }),
      ),
    ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });

    expect(
      evaluatePolicy(
        input({
          action: 'tailoring.matrix_revisions.export',
          principal: { organizationId, personId, roleKeys: ['PROGRAM_PROJECT_MANAGER'] },
        }),
      ),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('preserves every individual technical, quality, and management authority', () => {
    // These are deliberately individual principals, not an all-roles fixture.
    // Every pair below corresponds to a role literal in ACTION_POLICIES, so a
    // mutation that removes one of the named authorities must fail this test.
    const requiredAuthorizations = [
      ['tailoring.requirements.import', 'QUALITY_ENGINEER'],
      ['tailoring.assessments.record', 'ENGINEER'],
      ['tailoring.assessments.record', 'QUALITY_ENGINEER'],
      ['tailoring.status_axes.record', 'ENGINEER'],
      ['tailoring.status_axes.record', 'QUALITY_ENGINEER'],
      ['tailoring.schemes.manage', 'QUALITY_ENGINEER'],
      ['tailoring.scope_claims.record', 'ENGINEER'],
      ['tailoring.scope_claims.record', 'QUALITY_ENGINEER'],
      ['tailoring.evidence.record', 'ENGINEER'],
      ['tailoring.evidence.record', 'QUALITY_ENGINEER'],
      ['tailoring.gaps.link_closure_action', 'ENGINEER'],
      ['tailoring.gaps.link_closure_action', 'QUALITY_ENGINEER'],
      ['tailoring.gaps.close', 'ENGINEER'],
      ['tailoring.gaps.close', 'QUALITY_ENGINEER'],
      ['tailoring.assistant.request', 'ENGINEER'],
      ['tailoring.assistant.request', 'QUALITY_ENGINEER'],
      ['tailoring.assistant.disposition', 'ENGINEER'],
      ['tailoring.assistant.disposition', 'QUALITY_ENGINEER'],
      ['tailoring.matrix_revisions.freeze', 'ENGINEER'],
      ['tailoring.matrix_revisions.freeze', 'QUALITY_ENGINEER'],
      ['tailoring.matrix_revisions.export', 'ENGINEER'],
      ['tailoring.matrix_revisions.export', 'QUALITY_ENGINEER'],
      ['tailoring.matrix_revisions.export', 'PROGRAM_PROJECT_MANAGER'],
      ['tailoring.narrative_documents.manage', 'ENGINEER'],
      ['tailoring.narrative_documents.manage', 'QUALITY_ENGINEER'],
      ['tailoring.narrative_documents.read', 'ENGINEER'],
      ['tailoring.narrative_documents.read', 'QUALITY_ENGINEER'],
      ['tailoring.narrative_documents.read', 'PROGRAM_PROJECT_MANAGER'],
      ['tailoring.canonical_source.freeze', 'DOCUMENT_CONTROLLER_ADMIN'],
      ['tailoring.extraction.request', 'ENGINEER'],
      ['tailoring.extraction.request', 'QUALITY_ENGINEER'],
      ['tailoring.extraction.read', 'ENGINEER'],
      ['tailoring.extraction.read', 'QUALITY_ENGINEER'],
      ['tailoring.extraction.disposition', 'ENGINEER'],
      ['tailoring.extraction.disposition', 'QUALITY_ENGINEER'],
      ['tailoring.extraction.attest_empty', 'ENGINEER'],
      ['tailoring.extraction.attest_empty', 'QUALITY_ENGINEER'],
      ['tailoring.extraction.promote', 'ENGINEER'],
      ['tailoring.extraction.promote', 'QUALITY_ENGINEER'],
      ['adjudication.sessions.read', 'ENGINEER'],
      ['adjudication.sessions.read', 'QUALITY_ENGINEER'],
      ['adjudication.sessions.read', 'PROGRAM_PROJECT_MANAGER'],
      ['adjudication.sessions.manage', 'ENGINEER'],
      ['adjudication.sessions.manage', 'QUALITY_ENGINEER'],
      ['adjudication.claims.record', 'ENGINEER'],
      ['adjudication.claims.record', 'QUALITY_ENGINEER'],
      ['adjudication.advisor.request', 'ENGINEER'],
      ['adjudication.advisor.request', 'QUALITY_ENGINEER'],
      ['adjudication.judgments.record', 'ENGINEER'],
      ['adjudication.judgments.record', 'QUALITY_ENGINEER'],
      ['adjudication.actions.confirm', 'ENGINEER'],
      ['adjudication.actions.confirm', 'QUALITY_ENGINEER'],
      ['work.priority.assign_critical', 'FUNCTIONAL_MANAGER'],
      ['processAssurance.pilot.read', 'ENGINEER'],
      ['processAssurance.pilot.read', 'QUALITY_ENGINEER'],
      ['processAssurance.matrix.manage', 'QUALITY_ENGINEER'],
      ['processAssurance.matrix.review', 'ENGINEER'],
      ['processAssurance.matrix.review', 'QUALITY_ENGINEER'],
      ['processAssurance.matrix.publish', 'QUALITY_ENGINEER'],
      ['processAssurance.seats.assign', 'QUALITY_ENGINEER'],
      ['processAssurance.seats.assign', 'FUNCTIONAL_MANAGER'],
      ['processAssurance.gate.evaluate', 'ENGINEER'],
      ['processAssurance.gate.evaluate', 'QUALITY_ENGINEER'],
      ['processAssurance.case.read', 'ENGINEER'],
      ['processAssurance.case.manage', 'ENGINEER'],
      ['processAssurance.case.freeze', 'QUALITY_ENGINEER'],
      ['processAssurance.disposition.create', 'ENGINEER'],
      ['processAssurance.gap.command', 'ENGINEER'],
      ['processAssurance.artifact.export', 'QUALITY_ENGINEER'],
      ['processAssurance.feedstock.read', 'ENGINEER'],
      ['processAssurance.feedstock.manage', 'QUALITY_ENGINEER'],
      ['processAssurance.feedstock.characterize', 'ENGINEER'],
      ['processAssurance.passport.issue', 'QUALITY_ENGINEER'],
      ['processAssurance.transfer.read', 'ENGINEER'],
      ['processAssurance.transfer.manage', 'QUALITY_ENGINEER'],
      ['processAssurance.process.read', 'ENGINEER'],
      ['processAssurance.process.manage', 'MANUFACTURING_ENGINEER'],
      ['processAssurance.envelope.promote', 'QUALITY_ENGINEER'],
      ['processAssurance.readiness.read', 'ENGINEER'],
      ['processAssurance.readiness.manage', 'MANUFACTURING_ENGINEER'],
      ['processAssurance.readiness.review', 'ENGINEER'],
      ['processAssurance.readiness.issue', 'QUALITY_ENGINEER'],
      ['processAssurance.qualification.read', 'ENGINEER'],
      ['processAssurance.qualification.manage', 'MANUFACTURING_ENGINEER'],
      ['processAssurance.qualification.review', 'ENGINEER'],
      ['processAssurance.qualification.issue', 'QUALITY_ENGINEER'],
      ['processAssurance.assistant.request', 'ENGINEER'],
      ['processAssurance.assistant.request', 'QUALITY_ENGINEER'],
      ['processAssurance.assistant.request', 'MANUFACTURING_ENGINEER'],
      ['marking.downgrade', 'DOCUMENT_CONTROLLER_ADMIN'],
    ] as const;

    for (const [action, role] of requiredAuthorizations) {
      expect(evaluatePolicy(authorizedInputForAction(action, [role])), `${action}:${role}`).toEqual(
        { effect: 'ALLOW' },
      );
    }
  });

  it('gates tailoring scheme administration to document control or quality authority', () => {
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['ENGINEER'],
      ['PROGRAM_PROJECT_MANAGER'],
    ];

    for (const roleKeys of deniedRoleSets) {
      expect(
        evaluatePolicy(
          input({
            action: 'tailoring.schemes.manage',
            principal: { organizationId, personId, roleKeys },
          }),
        ),
        roleKeys.join(',') || 'no role',
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }

    for (const role of ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER'] as const) {
      expect(
        evaluatePolicy(
          input({
            action: 'tailoring.schemes.manage',
            principal: { organizationId, personId, roleKeys: [role] },
          }),
        ),
        role,
      ).toEqual({ effect: 'ALLOW' });
    }
  });
  it('gates scope, evidence, and gap closure actions to technical or quality authority', () => {
    const technicalActions = [
      'tailoring.scope_claims.record',
      'tailoring.evidence.record',
      'tailoring.gaps.link_closure_action',
      'tailoring.gaps.close',
    ] as const;
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['PROGRAM_PROJECT_MANAGER'],
      ['TECHNICIAN_OPERATOR'],
    ];

    for (const action of technicalActions) {
      for (const roleKeys of deniedRoleSets) {
        expect(
          evaluatePolicy(input({ action, principal: { organizationId, personId, roleKeys } })),
          `${action}:${roleKeys.join(',') || 'no role'}`,
        ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
      }

      for (const role of ['ENGINEER', 'QUALITY_ENGINEER'] as const) {
        expect(
          evaluatePolicy(
            input({ action, principal: { organizationId, personId, roleKeys: [role] } }),
          ),
          `${action}:${role}`,
        ).toEqual({ effect: 'ALLOW' });
      }
    }
  });
  it('gates every assistant action to an adjudicator', () => {
    // The model's recommendation is never authoritative, but both requesting
    // it and deciding its fate are part of the same technical judgement as an
    // assessment. A document controller may control the source corpus without
    // acquiring authority to ask, accept, edit, or reject a recommendation.
    const assistantActions = [
      'tailoring.assistant.request',
      'tailoring.assistant.disposition',
    ] as const;
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['PROGRAM_PROJECT_MANAGER'],
      ['TECHNICIAN_OPERATOR'],
    ];

    for (const action of assistantActions) {
      for (const roleKeys of deniedRoleSets) {
        expect(
          evaluatePolicy(input({ action, principal: { organizationId, personId, roleKeys } })),
          `${action}:${roleKeys.join(',') || 'no role'}`,
        ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
      }

      for (const role of ['ENGINEER', 'QUALITY_ENGINEER'] as const) {
        expect(
          evaluatePolicy(
            input({ action, principal: { organizationId, personId, roleKeys: [role] } }),
          ),
          `${action}:${role}`,
        ).toEqual({ effect: 'ALLOW' });
      }
    }
  });
  it('gates process-assurance assistant requests to the same roles as pilot read', () => {
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['FUNCTIONAL_MANAGER'],
      ['PROGRAM_PROJECT_MANAGER'],
      ['TECHNICIAN_OPERATOR'],
    ];

    for (const roleKeys of deniedRoleSets) {
      expect(
        evaluatePolicy(
          input({
            action: 'processAssurance.assistant.request',
            principal: { organizationId, personId, roleKeys },
          }),
        ),
        roleKeys.join(',') || 'no role',
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }

    for (const role of ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'] as const) {
      expect(
        evaluatePolicy(
          input({
            action: 'processAssurance.assistant.request',
            principal: { organizationId, personId, roleKeys: [role] },
          }),
        ),
        role,
      ).toEqual({ effect: 'ALLOW' });
    }
  });
  it('permits adjudication-session reads without granting adjudication authority', () => {
    for (const role of ['ENGINEER', 'QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'] as const) {
      expect(
        evaluatePolicy(
          input({
            action: 'adjudication.sessions.read',
            principal: { organizationId, personId, roleKeys: [role] },
          }),
        ),
        role,
      ).toEqual({ effect: 'ALLOW' });
    }

    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['TECHNICIAN_OPERATOR'],
    ];

    for (const roleKeys of deniedRoleSets) {
      expect(
        evaluatePolicy(
          input({
            action: 'adjudication.sessions.read',
            principal: { organizationId, personId, roleKeys },
          }),
        ),
        roleKeys.join(',') || 'no role',
      ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
    }
  });
  it('gates generic adjudication mutations to technical or quality authority', () => {
    const mutationActions = [
      'adjudication.sessions.manage',
      'adjudication.claims.record',
      'adjudication.advisor.request',
      'adjudication.judgments.record',
      'adjudication.actions.confirm',
    ] as const;
    const deniedRoleSets: PolicyInput['principal']['roleKeys'][] = [
      [],
      ['DOCUMENT_CONTROLLER_ADMIN'],
      ['PROGRAM_PROJECT_MANAGER'],
      ['TECHNICIAN_OPERATOR'],
    ];

    for (const action of mutationActions) {
      for (const roleKeys of deniedRoleSets) {
        expect(
          evaluatePolicy(input({ action, principal: { organizationId, personId, roleKeys } })),
          `${action}:${roleKeys.join(',') || 'no role'}`,
        ).toEqual({ effect: 'DENY', reason: 'required-role-missing' });
      }

      for (const role of ['ENGINEER', 'QUALITY_ENGINEER'] as const) {
        expect(
          evaluatePolicy(
            input({ action, principal: { organizationId, personId, roleKeys: [role] } }),
          ),
          `${action}:${role}`,
        ).toEqual({ effect: 'ALLOW' });
      }
    }
  });
  it('denies a marked resource when clearance is missing or weaker', () => {
    const restricted = {
      taxonomyVersion: 'synthetic-m4.3.1',
      level: 'SYNTHETIC_RESTRICTED',
      compartments: [],
    };

    expect(
      evaluatePolicy(
        input({
          action: 'work.item.read',
          principal: { organizationId, personId, roleKeys: [] },
          resource: { organizationId, marking: restricted },
        }),
      ),
    ).toEqual({ effect: 'DENY', reason: 'marking-clearance-missing' });

    expect(
      evaluatePolicy(
        input({
          action: 'work.item.read',
          principal: {
            organizationId,
            personId,
            roleKeys: [],
            markingClearance: {
              taxonomyVersion: 'synthetic-m4.3.1',
              maxLevel: 'SYNTHETIC_UNCONTROLLED',
              compartments: [],
              exclusiveRegimes: [],
              personStatus: 'SYNTHETIC_DOMESTIC',
              foreignPersonException: false,
              exportEligible: false,
            },
          },
          resource: { organizationId, marking: restricted },
        }),
      ),
    ).toEqual({ effect: 'DENY', reason: 'marking-insufficient' });
  });

  it('denies incomplete marking downgrade requests instead of treating absent fields as optional', () => {
    const restricted = {
      taxonomyVersion: 'synthetic-m4.3.1' as const,
      level: 'SYNTHETIC_RESTRICTED' as const,
      compartments: [],
    };
    const principal = {
      organizationId,
      personId,
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN' as const],
      markingClearance: {
        taxonomyVersion: 'synthetic-m4.3.1' as const,
        maxLevel: 'SYNTHETIC_HIGHLY_RESTRICTED' as const,
        compartments: [],
        exclusiveRegimes: [],
        personStatus: 'SYNTHETIC_DOMESTIC' as const,
        foreignPersonException: false,
        exportEligible: true,
      },
    };

    expect(
      evaluatePolicy({
        principal,
        action: 'marking.downgrade',
        resource: {
          organizationId,
          marking: restricted,
          markingRationale: 'A target was not supplied.',
        },
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-unknown' });
  });

  it('maps every catalog action in the policy table, checked by key not by outcome', () => {
    // The property the old test claimed: no action reaches a decision through a
    // default. Asserted against the table's keys, so a permissive fallback
    // cannot satisfy it — and the compiler already refuses an unmapped action
    // because the table is declared `satisfies Record<PolicyAction, ActionPolicy>`.
    expect(Object.keys(ACTION_POLICIES).sort()).toEqual([...PolicyActionSchema.options].sort());
  });
});
