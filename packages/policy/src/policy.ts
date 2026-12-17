// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import { RoleKeySchema, type RoleKey } from '@forgeops/shared';
import { MarkingClearanceSchema } from '@forgeops/shared/markings';

import { evaluateMarkingAccess, evaluateMarkingDowngrade } from './markings';

export const PolicyActionSchema = z.enum([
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
  'search.read',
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
  // M2.4 — Relationships, Evidence, Baselines (added to PolicyActionSchema so ACTION_POLICIES satisfies exhaustively)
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
  // M2.5 — Decisions and Risks (added to PolicyActionSchema so ACTION_POLICIES satisfies exhaustively)
  'decision.read',
  'decision.create',
  'decision.revise',
  'risk.read',
  'risk.create',
  'risk.revise',
  'traceability.read',
  'traceability.report.capture',
  'traceability.report.export',
  // M4.3 — synthetic marking downgrade (named authority; rationale required at evaluation)
  'marking.downgrade',
  // MES3 — traveler control (MEX-01..05, MEX-01A)
  'mes.traveler.read',
  'mes.traveler.draft',
  'mes.traveler.release',
  'mes.traveler.instantiate',
  'mes.traveler.observe_erp',
  'mes.traveler.supersede',
  'mes.traveler.disposition',
  // MES4A — bounded synthetic execution control (MEX-06..11).
  'mes.execution.read',
  'mes.execution.start',
  'mes.execution.transition',
  'mes.execution.actual',
  'mes.execution.buyoff',
  // MES4B — controlled NCR disposition (NCR-01..10; MEX-06B/C).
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
  // MES5 — genealogy, as-built, and acceptance (MEX-12..16, MEX-12A).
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
  // MES2 — competency and authorization (TRN-01..05).
  'mes.competency.read',
  'mes.competency.manage',
  'mes.competency.attain',
  'mes.competency.lifecycle',
  'mes.competency.delegate',
  'mes.competency.assign',
  'mes.competency.authorize',
  // MES2A — equipment, tooling, metrology, and read-only adapters (EQP/EXT).
  'mes.equipment.read',
  'mes.equipment.manage',
  'mes.equipment.calibrate',
  'mes.equipment.maintain',
  'mes.equipment.qualify',
  'mes.equipment.hold',
  'mes.equipment.substitute',
  'mes.equipment.readiness',
  'mes.equipment.observe_adapter',
]);
export type PolicyAction = z.infer<typeof PolicyActionSchema>;

export const PolicyPrincipalSchema = z.object({
  organizationId: z.uuid(),
  personId: z.uuid(),
  roleKeys: z.array(RoleKeySchema),
  markingClearance: MarkingClearanceSchema.optional(),
});
export type PolicyPrincipal = z.infer<typeof PolicyPrincipalSchema>;

export const PolicyResourceSchema = z.object({
  organizationId: z.uuid(),
  marking: z.unknown().optional(),
  requestedMarking: z.unknown().optional(),
  // Presence and length are structural. The downgrade evaluator owns the
  // non-blank requirement so incomplete requests receive a stable deny reason.
  markingRationale: z.string().max(2000).optional(),
});
export type PolicyResource = z.infer<typeof PolicyResourceSchema>;

export const PolicyInputSchema = z.object({
  principal: PolicyPrincipalSchema,
  action: PolicyActionSchema,
  resource: PolicyResourceSchema,
});
export type PolicyInput = z.infer<typeof PolicyInputSchema>;

export type PolicyDecision = { effect: 'ALLOW' } | { effect: 'DENY'; reason: string };

/**
 * The coarse admission rule for one action. `ANY_MEMBER` admits any
 * authenticated principal whose organization matches the resource;
 * `requireAnyRole` additionally demands one of the named directory roles.
 * Fine-grained, per-object authorization (who may take which work-item
 * transition, who may reassign parties) lives in `work-transitions.ts`; this
 * layer decides only whether the principal may use the endpoint at all.
 */
type ActionPolicy = 'ANY_MEMBER' | { requireAnyRole: readonly RoleKey[] };

/**
 * The admission policy for every governed action. Written as an exhaustive
 * switch on purpose: adding an action to `PolicyActionSchema` without a case
 * here is a compile error (the function stops returning `ActionPolicy` on
 * every path), so an action can never silently default to allow. This is the
 * load-bearing half of invariant 3 — the engine is fail-closed by
 * construction, not by a fallthrough. (Fix D-0014 / finding C2.)
 */
/**
 * Every governed action, mapped explicitly.
 *
 * A `Record<PolicyAction, ActionPolicy>` rather than a switch, and `satisfies`
 * rather than a type annotation, so **the compiler** refuses an action added to
 * the catalog without a policy. The switch it replaces was exhaustive and safe,
 * but the test guarding that property could not prove it: it granted every
 * privileged role and asserted ALLOW, which a permissive default would also
 * satisfy. A guard whose test cannot fail on its own defect is this project's
 * most repeated bug, so the property moved somewhere it is checked mechanically.
 */
export const ACTION_POLICIES = {
  'identity.principal.read': 'ANY_MEMBER',
  'identity.session.revoke': 'ANY_MEMBER',
  'directory.snapshot.read': 'ANY_MEMBER',
  'directory.role_assignment.assign': { requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN'] },
  'programs.portfolio.read': 'ANY_MEMBER',
  'programs.program.create': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'programs.project.create': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'programs.project_membership.assign': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  // Draft initiations do not yet have a server-owned collaborator ACL. Keep
  // every foundation operation PPM-only so draft TEAM input can never grant
  // authority and organization membership alone cannot expose controlled work.
  'build.initiation.read': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'build.initiation.create': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'build.initiation.update': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'build.initiation.validate': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'build.initiation.release': { requireAnyRole: ['PROGRAM_PROJECT_MANAGER'] },
  'search.read': 'ANY_MEMBER',
  'work.item.read': 'ANY_MEMBER',
  'work.dashboard.personal.read': 'ANY_MEMBER',
  'work.dashboard.manager.read': {
    requireAnyRole: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
  },
  'notifications.read': 'ANY_MEMBER',
  'notifications.read_state.update': 'ANY_MEMBER',
  'document.reviews.read': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'DOCUMENT_CONTROLLER_ADMIN',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'document.reviews.create': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'DOCUMENT_CONTROLLER_ADMIN'],
  },
  'document.reviews.decide': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'DOCUMENT_CONTROLLER_ADMIN',
    ],
  },
  'document.reviews.comment': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'DOCUMENT_CONTROLLER_ADMIN',
    ],
  },
  'document.reviews.comment.disposition': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'DOCUMENT_CONTROLLER_ADMIN',
    ],
  },
  'work.item.create': 'ANY_MEMBER',
  'work.item.update': 'ANY_MEMBER',
  /**
   * P0/P1 assignments (and de-escalations from them) affect organizational
   * authority, not merely a work-item field. Functional Managers are the
   * directory role defined to approve priorities and resolve their conflicts.
   * The work service invokes this payload-dependent action in addition to the
   * coarse `work.item.update` admission check.
   */
  'work.priority.assign_critical': { requireAnyRole: ['FUNCTIONAL_MANAGER'] },
  'work.priority_conflict.read': 'ANY_MEMBER',
  // Admission is intentionally broad; the work service narrows this to the
  // recorded manager, with Functional Managers receiving organization-wide
  // escalation authority.
  'work.priority_conflict.resolve': 'ANY_MEMBER',
  'work.item.transition': 'ANY_MEMBER',
  'work.dependency.read': 'ANY_MEMBER',
  'work.dependency.create': 'ANY_MEMBER',
  'work.dependency.delete': 'ANY_MEMBER',
  'work.comment.create': 'ANY_MEMBER',
  'work.attachment.create': 'ANY_MEMBER',
  /**
   * An adjudication session is a project-facing status and decision record.
   * Its read access mirrors other project reporting: technical and quality
   * roles may inspect it, and program/project management may read it without
   * gaining authority to alter the adjudication.
   */
  'adjudication.sessions.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  /**
   * Creating or changing a session, recording its claims, requesting advisor
   * help, recording native judgements, and confirming an action-to-work link
   * are technical/quality adjudication acts. The read grant above deliberately
   * does not convey any of these mutation authorities.
   */
  'adjudication.sessions.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'adjudication.claims.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'adjudication.advisor.request': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'adjudication.judgments.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'adjudication.actions.confirm': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.requirements.read': 'ANY_MEMBER',
  'tailoring.source_intake.read': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'DOCUMENT_CONTROLLER_ADMIN',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'tailoring.source_intake.create': {
    requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN'],
  },
  'tailoring.source_intake.scan_retry': {
    requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN'],
  },
  /**
   * Importing establishes what a project is assessed against. A wrong or partial
   * import is not visibly wrong afterwards — the matrix simply is not the matrix
   * anybody checked — so it is a document-control act, not an any-member one.
   */
  'tailoring.requirements.import': {
    requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER'],
  },
  /**
   * Recording an assessment is a technical or quality judgement. Engineers
   * establish how a requirement applies to the work; quality engineers may
   * make the same traceable judgement during independent assurance. Document
   * control governs the source corpus, not the project's technical position.
   */
  'tailoring.assessments.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /** Independent implementation, verification, and evidence status is a
   * technical/quality judgement, with the same role boundary as applicability.
   */
  'tailoring.status_axes.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * A tailoring scheme defines the durable meaning of every code. Schemes are
   * append-only rather than editable, but creating or activating one still
   * changes the vocabulary used for later adjudications and is therefore a
   * document-control and quality-governance act.
   */
  'tailoring.schemes.manage': {
    requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER'],
  },
  /**
   * Scope claims, evidence links, and gap closure actions are all part of the
   * technical case for an assessment. Engineers establish that case and
   * quality engineers may independently supply or review it.
   */
  'tailoring.scope_claims.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.evidence.record': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.gaps.link_closure_action': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.gaps.close': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * The assistant supplies a non-authoritative proposal, but selecting its
   * context and asking it to reason about a requirement is still adjudication
   * work. Only a person who may make that judgement may request it or later
   * accept, edit, or reject its proposal.
   */
  'tailoring.assistant.request': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.assistant.disposition': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * Requesting an N/A applicability decision is a technical or quality judgement.
   * Creating the request proposes the exact payload that will later be recorded.
   */
  'tailoring.applicability.request': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * Approving an N/A request requires an independent QUALITY_ENGINEER.
   * Self-approval is rejected in the service layer and by database trigger.
   */
  'tailoring.applicability.approve': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  /**
   * Freezing is a technical/quality assertion of the matrix's actual state.
   * It can capture undecided or open work, but it must be attributable to a
   * person authorized to adjudicate the underlying requirements.
   */
  'tailoring.matrix_revisions.freeze': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * A stored export is a truthful status report rather than a new technical
   * judgement. Program/project management may retrieve it alongside engineers
   * and quality; this permission does not grant assessment authority.
   */
  'tailoring.matrix_revisions.export': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  /**
   * Narrative documents ([D-0051]) carry authored technical positions over a
   * frozen revision, so authoring is a technical/quality act. Retrieval is a
   * status-report read and additionally admits program/project management,
   * mirroring export authority; neither grants assessment authority.
   */
  'tailoring.narrative_documents.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.narrative_documents.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  /**
   * Request, cancel, and complete extraction under [D-0047].
   * Does not expand assessment authority.
   */
  'tailoring.canonical_source.freeze': {
    requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN'],
  },
  'tailoring.extraction.request': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'tailoring.extraction.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /** Human review of candidates — distinct from authoritative promotion. */
  'tailoring.extraction.disposition': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * Terminal empty-corpus attestation (zero candidates or all-REJECT).
   * Distinct from disposition and promote so audit authority stays separate.
   */
  'tailoring.extraction.attest_empty': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  /**
   * Creation of an authoritative requirement set from a fully reviewed run.
   * Separated from disposition so audit and authority stay distinct even when
   * the initial role sets coincide (T5c originator instruction).
   */
  'tailoring.extraction.promote': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'processAssurance.pilot.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.matrix.manage': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'processAssurance.matrix.review': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.matrix.publish': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'processAssurance.seats.assign': {
    requireAnyRole: ['QUALITY_ENGINEER', 'FUNCTIONAL_MANAGER'],
  },
  'processAssurance.gate.evaluate': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.case.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.case.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.case.freeze': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.disposition.create': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.gap.command': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.artifact.export': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.feedstock.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.feedstock.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.feedstock.characterize': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'processAssurance.passport.issue': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.transfer.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.transfer.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.process.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.process.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.envelope.promote': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.readiness.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.readiness.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.readiness.review': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.readiness.issue': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'processAssurance.qualification.read': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.qualification.manage': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.qualification.review': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'processAssurance.qualification.issue': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'processAssurance.assistant.request': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  // M2.4 — Relationships, Evidence, Baselines
  'relationship.create': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'relationship.retire': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  // Suggestion generation/rejection are non-authoritative proposals; the
  // acceptance route remains governed by relationship.create.
  'relationship.suggestion.generate': 'ANY_MEMBER',
  'relationship.suggestion.reject': 'ANY_MEMBER',
  'relationship.read': 'ANY_MEMBER',
  'evidence.record.create': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'evidence.bundle.revision.create': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER'],
  },
  'evidence.verify': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'evidence.read': 'ANY_MEMBER',
  'baseline.capture': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  'baseline.read': 'ANY_MEMBER',
  'baseline.reproduce': 'ANY_MEMBER',
  'baseline.impact.read': 'ANY_MEMBER',
  // M2.5 — Decisions and Risks (reads for org members; mutations for technical/quality/program roles)
  'decision.read': 'ANY_MEMBER',
  'decision.create': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'decision.revise': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'risk.read': 'ANY_MEMBER',
  'risk.create': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'risk.revise': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'PROGRAM_PROJECT_MANAGER',
    ],
  },
  'traceability.read': 'ANY_MEMBER',
  'traceability.report.capture': {
    requireAnyRole: ['QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  'traceability.report.export': {
    requireAnyRole: ['QUALITY_ENGINEER', 'PROGRAM_PROJECT_MANAGER'],
  },
  /**
   * Loosening a synthetic marking is a named-authority act. The engine still
   * rejects the change without a recorded rationale and never treats an
   * unknown or incomparable pair as a downgrade.
   */
  'marking.downgrade': { requireAnyRole: ['DOCUMENT_CONTROLLER_ADMIN'] },
  // MES3 — traveler control. Reads are org-scoped; mutations use MES0 seats.
  'mes.traveler.read': 'ANY_MEMBER',
  'mes.traveler.draft': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.traveler.release': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.traveler.instantiate': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.traveler.observe_erp': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.traveler.supersede': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.traveler.disposition': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.execution.read': 'ANY_MEMBER',
  'mes.execution.start': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.execution.transition': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER', 'TECHNICIAN_OPERATOR'],
  },
  'mes.execution.actual': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.execution.buyoff': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER', 'TECHNICIAN_OPERATOR'],
  },
  'mes.ncr.read': 'ANY_MEMBER',
  'mes.ncr.raise': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.ncr.containment': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER', 'TECHNICIAN_OPERATOR'],
  },
  'mes.ncr.scope': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.ncr.decision': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.ncr.disposition_operation': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.ncr.transition': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.ncr.closure': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.ncr.reopen': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.ncr.void': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.ncr.escape': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.ncr.package.export': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.genealogy.read': 'ANY_MEMBER',
  'mes.genealogy.write': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.acceptance.read': 'ANY_MEMBER',
  'mes.acceptance.evaluate': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.as-built.read': 'ANY_MEMBER',
  'mes.as-built.export': {
    requireAnyRole: ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.supplier.read': 'ANY_MEMBER',
  'mes.supplier.manage': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.supplier.transition': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.supplier.scope': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.receiving.read': 'ANY_MEMBER',
  'mes.receiving.observe_po': {
    requireAnyRole: ['ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.receiving.receipt': {
    requireAnyRole: [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'MANUFACTURING_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.receiving.certificate': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.receiving.inspect': {
    requireAnyRole: ['QUALITY_ENGINEER', 'TECHNICIAN_OPERATOR'],
  },
  'mes.receiving.hold': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER', 'TECHNICIAN_OPERATOR'],
  },
  'mes.receiving.release': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.competency.read': 'ANY_MEMBER',
  'mes.competency.manage': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.competency.attain': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.competency.lifecycle': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.competency.delegate': {
    requireAnyRole: ['QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER'],
  },
  'mes.competency.assign': {
    requireAnyRole: ['MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'],
  },
  'mes.competency.authorize': {
    requireAnyRole: [
      'ENGINEER',
      'MANUFACTURING_ENGINEER',
      'QUALITY_ENGINEER',
      'TECHNICIAN_OPERATOR',
    ],
  },
  'mes.equipment.read': 'ANY_MEMBER',
  'mes.equipment.manage': {
    requireAnyRole: ['PROGRAM_PROJECT_MANAGER', 'QUALITY_ENGINEER'],
  },
  'mes.equipment.calibrate': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'mes.equipment.maintain': {
    requireAnyRole: ['TECHNICIAN_OPERATOR', 'QUALITY_ENGINEER'],
  },
  'mes.equipment.qualify': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'mes.equipment.hold': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'mes.equipment.substitute': {
    requireAnyRole: ['QUALITY_ENGINEER'],
  },
  'mes.equipment.readiness': {
    requireAnyRole: ['TECHNICIAN_OPERATOR', 'QUALITY_ENGINEER'],
  },
  'mes.equipment.observe_adapter': {
    requireAnyRole: ['PROGRAM_PROJECT_MANAGER', 'QUALITY_ENGINEER'],
  },
} satisfies Record<PolicyAction, ActionPolicy>;

function policyForAction(action: PolicyAction): ActionPolicy {
  return ACTION_POLICIES[action];
}

export function deny(reason: string): PolicyDecision {
  return { effect: 'DENY', reason };
}

/**
 * Pure, deterministic, fail-closed policy evaluation. Malformed input, an
 * unknown action, organization mismatches, and internal faults all deny; only
 * an explicit policy match allows.
 */
export function evaluatePolicy(input: unknown): PolicyDecision {
  try {
    const parsed = PolicyInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('policy-input-invalid');
    }

    const { principal, action, resource } = parsed.data;

    if (principal.organizationId !== resource.organizationId) {
      return deny('organization-scope-mismatch');
    }

    const policy = policyForAction(action);

    if (policy !== 'ANY_MEMBER') {
      const authorized = policy.requireAnyRole.some((role) => principal.roleKeys.includes(role));

      if (!authorized) {
        return deny('required-role-missing');
      }
    }

    if (resource.marking !== undefined) {
      const markingDecision = evaluateMarkingAccess({
        resourceMarking: resource.marking,
        clearance: principal.markingClearance,
        action,
      });

      if (markingDecision.effect !== 'ALLOW') {
        return markingDecision;
      }
    }

    if (action === 'marking.downgrade') {
      const downgrade = evaluateMarkingDowngrade({
        current: resource.marking,
        target: resource.requestedMarking,
        rationale: resource.markingRationale,
        roleKeys: principal.roleKeys,
      });

      if (downgrade.outcome !== 'OK') {
        return deny(downgrade.reason);
      }
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('policy-evaluation-fault');
  }
}
