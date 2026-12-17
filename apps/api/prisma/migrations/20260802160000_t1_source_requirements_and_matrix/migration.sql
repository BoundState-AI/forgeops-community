-- T1 of the tailoring workbench ([D-0042]): source requirements and the matrix.
--
-- Authored by diffing the schema and then editing, not by `migrate dev` alone,
-- because the generated diff wanted to undo two things that are load-bearing:
--
--   ALTER TABLE document_revisions DROP CONSTRAINT ..._document_id_fkey;   -- and
--   ALTER TABLE work_item_documents DROP CONSTRAINT ..._pinned_revision_id_fkey;
--   DROP INDEX work_items_normalized_title_trgm_idx;
--
-- The first two would revert the composite tenant-carrying foreign keys added
-- yesterday to close a cross-tenant hole where seven of seven hostile rows were
-- accepted; the third would drop the pg_trgm index for the third time. Prisma
-- cannot express any of them, so it reads all three as drift and offers to
-- "fix" it. They are omitted here deliberately, and `m2-1-tenant-integrity.spec.ts`
-- is what notices if a later migration is less careful.

-- CreateEnum
CREATE TYPE "RequirementProvenance" AS ENUM ('HUMAN_ENTERED', 'STRUCTURED_IMPORT');

-- CreateEnum
CREATE TYPE "Applicability" AS ENUM ('APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED');

-- CreateTable
CREATE TABLE "requirement_sets" (
    "requirement_set_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_revision_id" UUID NOT NULL,
    "source_file_sha256" VARCHAR(64) NOT NULL,
    "source_file_name" VARCHAR(300) NOT NULL,
    "imported_by_person_id" UUID NOT NULL,
    "requirement_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requirement_sets_pkey" PRIMARY KEY ("requirement_set_id")
);

-- CreateTable
CREATE TABLE "source_requirements" (
    "source_requirement_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "document_revision_id" UUID NOT NULL,
    "source_tag" VARCHAR(200) NOT NULL,
    "verbatim_text" TEXT NOT NULL,
    "source_modality" VARCHAR(40),
    "locator_page" INTEGER,
    "locator_section" VARCHAR(120),
    "locator_additional" JSONB NOT NULL DEFAULT '{}',
    "parent_source_requirement_id" UUID,
    "ordinal" INTEGER NOT NULL,
    "provenance" "RequirementProvenance" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_requirements_pkey" PRIMARY KEY ("source_requirement_id")
);

-- CreateTable
CREATE TABLE "tailoring_assessments" (
    "tailoring_assessment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "applicability" "Applicability" NOT NULL,
    "code" VARCHAR(60),
    "rationale" TEXT,
    "adjudicated_by_person_id" UUID NOT NULL,
    "adjudicated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedes_assessment_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tailoring_assessments_pkey" PRIMARY KEY ("tailoring_assessment_id")
);

-- CreateIndex
CREATE INDEX "requirement_sets_organization_id_document_revision_id_idx" ON "requirement_sets"("organization_id", "document_revision_id");
CREATE UNIQUE INDEX "requirement_sets_organization_id_document_revision_id_sourc_key" ON "requirement_sets"("organization_id", "document_revision_id", "source_file_sha256");
CREATE UNIQUE INDEX "requirement_sets_organization_id_requirement_set_id_documen_key" ON "requirement_sets"("organization_id", "requirement_set_id", "document_revision_id");

CREATE INDEX "source_requirements_organization_id_requirement_set_id_ordi_idx" ON "source_requirements"("organization_id", "requirement_set_id", "ordinal");
CREATE UNIQUE INDEX "source_requirements_organization_id_requirement_set_id_sour_key" ON "source_requirements"("organization_id", "requirement_set_id", "source_tag");
CREATE UNIQUE INDEX "source_requirements_organization_id_source_requirement_id_key" ON "source_requirements"("organization_id", "source_requirement_id");

CREATE INDEX "tailoring_assessments_organization_id_project_id_source_req_idx" ON "tailoring_assessments"("organization_id", "project_id", "source_requirement_id");
CREATE UNIQUE INDEX "tailoring_assessments_organization_id_project_id_source_req_key" ON "tailoring_assessments"("organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id");
CREATE UNIQUE INDEX "tailoring_assessments_organization_id_tailoring_assessment__key" ON "tailoring_assessments"("organization_id", "tailoring_assessment_id");

-- ---------------------------------------------------------------------------
-- Tenant-carrying foreign keys.
--
-- Every key includes organization_id, following the correction made to M2.1
-- after seven of seven hostile cross-tenant rows were accepted through keys
-- that referenced a bare primary key. Prisma cannot model these — organization_id
-- would participate in several relations at once — so they are raw SQL and are
-- guarded by a catalog test.
-- ---------------------------------------------------------------------------
ALTER TABLE "requirement_sets"
    ADD CONSTRAINT "requirement_sets_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- M2.1 gave `document_revisions` a three-column key carrying the document as
-- well as the tenant, because a pinned link had to be tied to its document. A
-- requirement set does not know or care which document a revision belongs to, so
-- it needs the two-column form, which did not exist until now.
CREATE UNIQUE INDEX "document_revisions_organization_id_document_revision_id_key"
    ON "document_revisions" ("organization_id", "document_revision_id");

ALTER TABLE "requirement_sets"
    ADD CONSTRAINT "requirement_sets_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "requirement_sets"
    ADD CONSTRAINT "requirement_sets_imported_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "imported_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- One key, two guarantees: the tenant matches, *and* a requirement's declared
-- source revision is the one its set was imported against. Without the second,
-- a requirement could claim to come from a revision its own set never read.
ALTER TABLE "source_requirements"
    ADD CONSTRAINT "source_requirements_requirement_set_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id", "document_revision_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "source_requirements"
    ADD CONSTRAINT "source_requirements_parent_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "parent_source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Same shape as the revision key above: `projects` carried only its primary key,
-- so a tenant-carrying reference to it had nothing to point at.
CREATE UNIQUE INDEX "projects_organization_id_project_id_key"
    ON "projects" ("organization_id", "project_id");

ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_adjudicated_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "adjudicated_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- A supersession replaces a row *for the same cell*. Four columns, so the
-- database refuses a chain that quietly reassigns a decision to another
-- project or another requirement — which would read as ordinary history.
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_supersedes_assessment_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "supersedes_assessment_id")
    REFERENCES "tailoring_assessments" ("organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- One current assessment per cell.
--
-- A partial unique index, because superseded rows are kept forever and a plain
-- unique key would make the second decision on any requirement impossible.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "tailoring_assessments_one_current_per_cell"
    ON "tailoring_assessments" ("organization_id", "project_id", "source_requirement_id")
    WHERE "superseded_at" IS NULL;

-- ---------------------------------------------------------------------------
-- A judgement carries its reason.
--
-- A CHECK is honest here **only because the predicate reads columns on this row
-- and nothing else**. At T3 a project's TailoringCode gains `requiresRationale`,
-- the rule becomes a lookup into another table, and a CHECK cannot reference
-- another table. Left as a CHECK then, it would still pass, still be named for
-- the rule, and no longer enforce it — a guard that cannot fire wearing the name
-- of one that can. [D-0043] records that T3 must replace this with a trigger
-- that reads the scheme, or snapshot the requirement onto the row under database
-- control, and must prove it with a direct-write test.
-- ---------------------------------------------------------------------------
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_judgement_has_rationale" CHECK (
        (applicability <> 'NOT_APPLICABLE' AND code IS NULL)
        OR (rationale IS NOT NULL AND btrim(rationale) <> '')
    );

-- A code, where present, is a real value rather than blank space.
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_code_meaningful" CHECK (
        code IS NULL OR btrim(code) <> ''
    );

-- ---------------------------------------------------------------------------
-- Source requirements are immutable in whole, from creation.
--
-- Not "content is immutable after release", as documents are: a requirement has
-- no lifecycle. It is what a file said, and every claim the workbench makes is a
-- claim about those words. If an import was wrong the fix is another import,
-- which leaves both visible — an edit leaves only the corrected version and no
-- evidence there was ever anything else.
--
-- Whole-row rather than a column list, so a column added by a later migration is
-- frozen by default instead of quietly editable.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forgeops_source_requirement_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
        RAISE EXCEPTION
            'SourceRequirement % is immutable: a requirement records what a source said, and is corrected by re-import rather than by edit',
            OLD.source_requirement_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER source_requirements_immutable
    BEFORE UPDATE ON "source_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_source_requirement_immutable();

-- ---------------------------------------------------------------------------
-- A superseded assessment is history and cannot be rewritten.
--
-- The product's claim is that a reader can reconstruct why a decision stands.
-- That is not satisfiable if the superseded record can be edited afterwards, so
-- the freeze is here rather than in a service.
--
-- `superseded_at` itself is settable exactly once, on the transition from NULL:
-- retiring a decision is a legitimate act, un-retiring it is not.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forgeops_tailoring_assessment_history_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.superseded_at IS NOT NULL THEN
        RAISE EXCEPTION
            'TailoringAssessment % was superseded at % and is history',
            OLD.tailoring_assessment_id, OLD.superseded_at;
    END IF;

    IF NEW.tailoring_assessment_id IS DISTINCT FROM OLD.tailoring_assessment_id
        OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
        OR NEW.project_id IS DISTINCT FROM OLD.project_id
        OR NEW.source_requirement_id IS DISTINCT FROM OLD.source_requirement_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION
            'TailoringAssessment % identity is immutable from creation',
            OLD.tailoring_assessment_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_assessments_history_immutable
    BEFORE UPDATE ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_history_immutable();

-- Neither table is emptied by a statement that row triggers never see.
CREATE FUNCTION forgeops_tailoring_no_truncate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% holds adjudication history and cannot be truncated', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER source_requirements_no_truncate
    BEFORE TRUNCATE ON "source_requirements"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();

CREATE TRIGGER tailoring_assessments_no_truncate
    BEFORE TRUNCATE ON "tailoring_assessments"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
