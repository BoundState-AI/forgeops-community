// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';

let prisma: PrismaService;

beforeAll(() => {
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma.$disconnect();
});

interface ConstraintRow {
  definition: string;
}

async function foreignKeyDefinition(name: string): Promise<string | null> {
  const rows = await prisma.$queryRawUnsafe<ConstraintRow[]>(
    'SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = $1 AND contype = $2',
    name,
    'f',
  );

  return rows[0]?.definition ?? null;
}

/**
 * These read the constraints out of the Postgres catalog rather than testing
 * behaviour, and that is deliberate.
 *
 * The composite foreign keys are declared in raw SQL and **cannot be expressed in
 * `schema.prisma`**: `organization_id` participates in several relations whose
 * referential actions differ (CASCADE for the work item, RESTRICT for the
 * document), which Prisma will not model. So Prisma does not know they exist, and
 * a future `prisma migrate dev` reads them as drift and offers to "fix" it by
 * recreating single-column keys.
 *
 * That is not hypothetical. `prisma migrate dev` silently dropped the pg_trgm
 * index on exactly this reasoning, and it was caught only because a test asserted
 * the query plan rather than the query result. This file is that lesson applied
 * before the loss instead of after it: if the tenant leaves these keys, CI says
 * so on the commit that did it.
 */
describe('M2.1: foreign keys carry the tenant, and keep carrying it', () => {
  it.each([
    [
      'document_revisions_document_id_fkey',
      /FOREIGN KEY \(organization_id, document_id\) REFERENCES documents\(organization_id, document_id\)/i,
    ],
    [
      'document_revisions_authored_by_person_id_fkey',
      /FOREIGN KEY \(organization_id, authored_by_person_id\) REFERENCES people\(organization_id, person_id\)/i,
    ],
    [
      'work_item_documents_work_item_id_fkey',
      /FOREIGN KEY \(organization_id, work_item_id\) REFERENCES work_items\(organization_id, work_item_id\)/i,
    ],
    [
      'work_item_documents_document_id_fkey',
      /FOREIGN KEY \(organization_id, document_id\) REFERENCES documents\(organization_id, document_id\)/i,
    ],
    [
      // The one that does double duty: tenant *and* "a pinned revision is a
      // revision OF THE LINKED DOCUMENT". Before this, a link could pin a
      // revision of an entirely unrelated document and read as valid.
      'work_item_documents_pinned_revision_id_fkey',
      /FOREIGN KEY \(organization_id, document_id, pinned_revision_id\) REFERENCES document_revisions\(organization_id, document_id, document_revision_id\)/i,
    ],
    [
      'requirement_sets_document_revision_id_fkey',
      /FOREIGN KEY \(organization_id, document_revision_id\) REFERENCES document_revisions\(organization_id, document_revision_id\)/i,
    ],
    [
      'requirement_sets_imported_by_person_id_fkey',
      /FOREIGN KEY \(organization_id, imported_by_person_id\) REFERENCES people\(organization_id, person_id\)/i,
    ],
    [
      // This carries both tenant and source-revision agreement. A requirement
      // cannot be attached to a set imported from a different revision.
      'source_requirements_requirement_set_id_fkey',
      /FOREIGN KEY \(organization_id, requirement_set_id, document_revision_id\) REFERENCES requirement_sets\(organization_id, requirement_set_id, document_revision_id\)/i,
    ],
    [
      // A decomposition parent is from this imported source set, not merely
      // from the same tenant. Different revisions must never share a tree.
      'source_requirements_parent_source_requirement_id_fkey',
      /FOREIGN KEY \(organization_id, requirement_set_id, parent_source_requirement_id\) REFERENCES source_requirements\(organization_id, requirement_set_id, source_requirement_id\)/i,
    ],
    [
      'tailoring_assessments_project_id_fkey',
      /FOREIGN KEY \(organization_id, project_id\) REFERENCES projects\(organization_id, project_id\)/i,
    ],
    [
      'tailoring_assessments_source_requirement_id_fkey',
      /FOREIGN KEY \(organization_id, source_requirement_id\) REFERENCES source_requirements\(organization_id, source_requirement_id\)/i,
    ],
    [
      'tailoring_assessments_adjudicated_by_person_id_fkey',
      /FOREIGN KEY \(organization_id, adjudicated_by_person_id\) REFERENCES people\(organization_id, person_id\)/i,
    ],
    [
      // A successor may replace only a decision in exactly the same matrix
      // cell; a cross-project or cross-requirement history is invalid.
      'tailoring_assessments_supersedes_assessment_id_fkey',
      /FOREIGN KEY \(organization_id, project_id, source_requirement_id, supersedes_assessment_id\) REFERENCES tailoring_assessments\(organization_id, project_id, source_requirement_id, tailoring_assessment_id\)/i,
    ],
    [
      'tailoring_schemes_project_id_fkey',
      /FOREIGN KEY \(organization_id, project_id\) REFERENCES projects\(organization_id, project_id\)/i,
    ],
    [
      'tailoring_codes_scheme_id_fkey',
      /FOREIGN KEY \(organization_id, tailoring_scheme_id\) REFERENCES tailoring_schemes\(organization_id, tailoring_scheme_id\)/i,
    ],
    [
      'assistant_runs_project_program_id_fkey',
      /FOREIGN KEY \(organization_id, program_id, project_id\) REFERENCES projects\(organization_id, program_id, project_id\)/i,
    ],
    [
      'assistant_runs_source_requirement_id_fkey',
      /FOREIGN KEY \(organization_id, requirement_set_id, source_requirement_id\) REFERENCES source_requirements\(organization_id, requirement_set_id, source_requirement_id\)/i,
    ],
    [
      'assistant_runs_scheme_id_fkey',
      /FOREIGN KEY \(organization_id, project_id, tailoring_scheme_id\) REFERENCES tailoring_schemes\(organization_id, project_id, tailoring_scheme_id\)/i,
    ],
    [
      'assistant_runs_input_assessment_id_fkey',
      /FOREIGN KEY \(organization_id, project_id, source_requirement_id, input_assessment_id\) REFERENCES tailoring_assessments\(organization_id, project_id, source_requirement_id, tailoring_assessment_id\)/i,
    ],
    [
      'assistant_runs_retry_of_id_fkey',
      /FOREIGN KEY \(organization_id, project_id, requirement_set_id, source_requirement_id, retry_of_assistant_run_id\) REFERENCES assistant_runs\(organization_id, project_id, requirement_set_id, source_requirement_id, assistant_run_id\)/i,
    ],
    [
      'assistant_proposals_code_id_fkey',
      /FOREIGN KEY \(organization_id, tailoring_scheme_id, proposed_tailoring_code_id\) REFERENCES tailoring_codes\(organization_id, tailoring_scheme_id, code_id\)/i,
    ],
    [
      'assistant_dispositions_run_proposal_id_fkey',
      /FOREIGN KEY \(organization_id, assistant_run_id, assistant_proposal_id\) REFERENCES assistant_proposals\(organization_id, assistant_run_id, assistant_proposal_id\)/i,
    ],
    [
      'activity_events_assistant_run_id_fkey',
      /FOREIGN KEY \(organization_id, assistant_run_id\) REFERENCES assistant_runs\(organization_id, assistant_run_id\)/i,
    ],
    [
      'tailoring_assessments_code_id_fkey',
      /FOREIGN KEY \(organization_id, tailoring_scheme_id, code\) REFERENCES tailoring_codes\(organization_id, tailoring_scheme_id, code_id\)/i,
    ],
    [
      'tailoring_assessments_assistant_proposal_id_fkey',
      /FOREIGN KEY \(organization_id, assistant_run_id, assistant_proposal_id\) REFERENCES assistant_proposals\(organization_id, assistant_run_id, assistant_proposal_id\)/i,
    ],
  ])('%s references its parent by tenant, not by bare key', async (name, shape) => {
    const definition = await foreignKeyDefinition(name);

    expect(definition, `${name} must exist`).not.toBeNull();
    expect(definition).toMatch(shape);
  });

  it('leaves no tenant-blind foreign key on the governed tables', () => {
    // Stated as a whole-table sweep rather than a list, so a *new* tenant-blind
    // key added by some later slice fails here too. The named assertions above
    // cannot catch a constraint nobody thought to name.
    return prisma
      .$queryRawUnsafe<{ conname: string; definition: string }[]>(
        `SELECT conname, pg_get_constraintdef(oid) AS definition
           FROM pg_constraint
          WHERE contype = 'f'
            AND conrelid IN ('document_revisions'::regclass, 'work_item_documents'::regclass,
                             'requirement_sets'::regclass, 'source_requirements'::regclass,
                             'tailoring_assessments'::regclass, 'tailoring_schemes'::regclass,
                             'tailoring_codes'::regclass, 'project_scope_claims'::regclass,
                             'tailoring_evidence_links'::regclass, 'assistant_runs'::regclass,
                             'assistant_proposals'::regclass, 'assistant_run_failures'::regclass,
                             'assistant_dispositions'::regclass, 'activity_events'::regclass)`,
      )
      .then((rows) => {
        const tenantBlind = rows.filter((row) => !row.definition.includes('organization_id'));

        expect(
          tenantBlind.map((row) => `${row.conname}: ${row.definition}`),
          'every governed foreign key must carry organization_id',
        ).toEqual([]);
      });
  });

  it('keeps the candidate keys those foreign keys depend on', async () => {
    // A composite FK cannot exist without a unique key on the parent, so if these
    // go the FKs go with them — and this says which one vanished.
    const rows = await prisma.$queryRawUnsafe<{ conname: string }[]>(
      `SELECT conname FROM pg_constraint
        WHERE contype = 'u'
          AND conrelid IN ('people'::regclass, 'work_items'::regclass,
                           'documents'::regclass, 'document_revisions'::regclass)`,
    );
    const names = rows.map((row) => row.conname);

    expect(names).toContain('people_organization_id_person_id_key');
    expect(names).toContain('work_items_organization_id_work_item_id_key');
    expect(names).toContain('documents_organization_id_document_id_key');
    expect(names).toContain('document_revisions_org_document_revision_key');
  });

  it.each([
    [
      'document_revisions',
      /\(organization_id, document_revision_id\)/i,
      'a requirement set can reference its revision tenant-safely',
    ],
    [
      'projects',
      /\(organization_id, project_id\)/i,
      'an assessment can reference its project tenant-safely',
    ],
    [
      'requirement_sets',
      /\(organization_id, requirement_set_id, document_revision_id\)/i,
      'a source requirement remains tied to its imported revision',
    ],
    [
      'source_requirements',
      /\(organization_id, source_requirement_id\)/i,
      'an assessment can reference its source requirement tenant-safely',
    ],
    [
      'source_requirements',
      /\(organization_id, requirement_set_id, source_requirement_id\)/i,
      'a decomposition parent remains inside its source set',
    ],
    [
      'tailoring_assessments',
      /\(organization_id, project_id, source_requirement_id, tailoring_assessment_id\)/i,
      'a successor can reference only a decision in its own cell',
    ],
    [
      'projects',
      /\(organization_id, program_id, project_id\)/i,
      'an assistant run cannot name a program different from its project',
    ],
    [
      'requirement_sets',
      /\(organization_id, requirement_set_id\)/i,
      'an assistant run remains tenant-scoped to its selected corpus',
    ],
    [
      'tailoring_schemes',
      /\(organization_id, project_id, tailoring_scheme_id\)/i,
      'an assistant run uses a scheme belonging to its stated project',
    ],
    [
      'tailoring_codes',
      /\(organization_id, tailoring_scheme_id, code_id\)/i,
      'an assistant proposal can use only a code defined by its scheme',
    ],
    [
      'assistant_runs',
      /\(organization_id, project_id, requirement_set_id, source_requirement_id, assistant_run_id\)/i,
      'a retry remains in the original matrix cell',
    ],
    [
      'assistant_proposals',
      /\(organization_id, assistant_run_id, assistant_proposal_id\)/i,
      'a disposition can bind the exact immutable proposal from its run',
    ],
  ])('keeps the candidate key on %s because %s', async (table, shape) => {
    const rows = await prisma.$queryRawUnsafe<{ definition: string }[]>(
      `SELECT pg_get_indexdef(i.indexrelid) AS definition
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relname = $1
          AND i.indisunique`,
      table,
    );

    expect(
      rows.some((row) => shape.test(row.definition)),
      `${table} must retain a unique candidate key shaped ${String(shape)}`,
    ).toBe(true);
  });
});

describe('M2.1: the database and TypeScript agree on the lifecycle', () => {
  it('enforces the transition matrix in Postgres, not only in the shared package', async () => {
    // The matrix is stated twice — once in DOCUMENT_REVISION_TRANSITIONS and once
    // in the trigger — because invariant 6 puts transition contracts server-side
    // and the database is the last server there is. Two statements of one truth
    // drift, so this asserts the trigger exists and names every legal edge the
    // TypeScript matrix declares.
    const rows = await prisma.$queryRawUnsafe<{ definition: string }[]>(
      'SELECT prosrc AS definition FROM pg_proc WHERE proname = $1',
      'forgeops_document_revision_transition_legal',
    );

    expect(rows[0], 'the transition trigger function must exist').toBeDefined();
    const source = rows[0]?.definition ?? '';

    const { DOCUMENT_REVISION_TRANSITIONS } = await import('@forgeops/shared');

    for (const [from, targets] of Object.entries(DOCUMENT_REVISION_TRANSITIONS)) {
      for (const to of targets) {
        expect(
          source.includes(`'${from}'`) && source.includes(`'${to}'`),
          `${from} -> ${to} must appear in the database transition contract`,
        ).toBe(true);
      }
    }
  });

  it('keeps every trigger enabled, because a disabled trigger is a deleted one', async () => {
    // `tgenabled` is 'O' for enabled and 'D' for disabled. A suite that disables a
    // trigger for teardown and dies mid-way leaves 'D' behind, and every later run
    // passes without the guard. This is the check that notices.
    const rows = await prisma.$queryRawUnsafe<{ tgname: string; tgenabled: string }[]>(
      `SELECT t.tgname, t.tgenabled::text AS tgenabled
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal
          AND c.relname IN ('document_revisions', 'activity_events')`,
    );

    expect(rows.length).toBeGreaterThanOrEqual(6);

    const disabled = rows.filter((row) => row.tgenabled !== 'O').map((row) => row.tgname);
    expect(disabled, 'these triggers are switched off in the database').toEqual([]);
  });
});
