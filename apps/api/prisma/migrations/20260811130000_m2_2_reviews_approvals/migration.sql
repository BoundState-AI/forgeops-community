-- M2.2 document-revision reviews and approvals.
--
-- A review is a version-bound workflow. The application calculates the
-- mode-specific completion rule, while these constraints prevent direct SQL
-- from rewriting approval evidence, crossing tenants, or moving a review
-- through an unapproved lifecycle.

CREATE TYPE "DocumentReviewMode" AS ENUM ('SEQUENTIAL', 'PARALLEL', 'QUORUM', 'ROLE_BASED');
CREATE TYPE "DocumentReviewStatus" AS ENUM ('OPEN', 'APPROVED', 'CHANGES_REQUESTED', 'SUPERSEDED');
CREATE TYPE "DocumentReviewDecisionKind" AS ENUM ('APPROVE', 'REQUEST_CHANGES');
CREATE TYPE "DocumentReviewCommentDisposition" AS ENUM ('OPEN', 'ADDRESSED', 'REJECTED', 'WONT_FIX');

CREATE TABLE "document_reviews" (
    "document_review_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_revision_id" UUID NOT NULL,
    "target_document_version" INTEGER NOT NULL,
    "review_mode" "DocumentReviewMode" NOT NULL,
    "quorum" INTEGER,
    "status" "DocumentReviewStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_person_id" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "document_reviews_pkey" PRIMARY KEY ("document_review_id"),
    CONSTRAINT "document_reviews_target_version_positive" CHECK ("target_document_version" > 0),
    CONSTRAINT "document_reviews_version_positive" CHECK ("version" > 0),
    CONSTRAINT "document_reviews_quorum_contract" CHECK (
        ("review_mode" = 'QUORUM' AND "quorum" IS NOT NULL AND "quorum" > 0)
        OR ("review_mode" <> 'QUORUM' AND "quorum" IS NULL)
    )
);

CREATE TABLE "document_review_requirements" (
    "document_review_requirement_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_review_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "person_id" UUID,
    "role_key" VARCHAR(64),

    CONSTRAINT "document_review_requirements_pkey" PRIMARY KEY ("document_review_requirement_id"),
    CONSTRAINT "document_review_requirements_sequence_positive" CHECK ("sequence" > 0),
    CONSTRAINT "document_review_requirements_exactly_one_target" CHECK (num_nonnulls("person_id", "role_key") = 1)
);

CREATE TABLE "document_review_decisions" (
    "document_review_decision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_review_id" UUID NOT NULL,
    "document_review_requirement_id" UUID NOT NULL,
    "reviewer_person_id" UUID NOT NULL,
    "decision" "DocumentReviewDecisionKind" NOT NULL,
    "reviewed_document_version" INTEGER NOT NULL,
    "review_version" INTEGER NOT NULL,
    "authentication_context" JSONB NOT NULL,
    "comment" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_review_decisions_pkey" PRIMARY KEY ("document_review_decision_id"),
    CONSTRAINT "document_review_decisions_document_version_positive" CHECK ("reviewed_document_version" > 0),
    CONSTRAINT "document_review_decisions_review_version_positive" CHECK ("review_version" > 0)
);

CREATE TABLE "document_review_comments" (
    "document_review_comment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_review_id" UUID NOT NULL,
    "author_person_id" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "disposition" "DocumentReviewCommentDisposition" NOT NULL DEFAULT 'OPEN',
    "disposition_rationale" VARCHAR(1000),
    "disposed_by_person_id" UUID,
    "disposed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "document_review_comments_pkey" PRIMARY KEY ("document_review_comment_id"),
    CONSTRAINT "document_review_comments_body_present" CHECK (btrim("body") <> ''),
    CONSTRAINT "document_review_comments_disposition_contract" CHECK (
        ("disposition" = 'OPEN'
            AND "disposition_rationale" IS NULL
            AND "disposed_by_person_id" IS NULL
            AND "disposed_at" IS NULL)
        OR ("disposition" <> 'OPEN'
            AND btrim(COALESCE("disposition_rationale", '')) <> ''
            AND "disposed_by_person_id" IS NOT NULL
            AND "disposed_at" IS NOT NULL)
    )
);

-- Candidate keys are created before the composite foreign keys below so
-- PostgreSQL can validate the tenant-carrying references at DDL time.
CREATE UNIQUE INDEX "document_reviews_organization_id_id_key"
    ON "document_reviews" ("organization_id", "document_review_id");
CREATE UNIQUE INDEX "document_review_requirements_organization_id_id_key"
    ON "document_review_requirements" ("organization_id", "document_review_requirement_id");
CREATE UNIQUE INDEX "document_review_requirements_organization_id_review_id_id_key"
    ON "document_review_requirements" ("organization_id", "document_review_id", "document_review_requirement_id");
CREATE UNIQUE INDEX "document_review_decisions_organization_id_id_key"
    ON "document_review_decisions" ("organization_id", "document_review_decision_id");
CREATE UNIQUE INDEX "document_review_comments_organization_id_id_key"
    ON "document_review_comments" ("organization_id", "document_review_comment_id");

ALTER TABLE "document_reviews"
    ADD CONSTRAINT "document_reviews_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_reviews_revision_fkey"
    FOREIGN KEY ("organization_id", "document_revision_id")
    REFERENCES "document_revisions"("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_reviews_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "document_review_requirements"
    ADD CONSTRAINT "document_review_requirements_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_requirements_review_fkey"
    FOREIGN KEY ("organization_id", "document_review_id")
    REFERENCES "document_reviews"("organization_id", "document_review_id")
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_requirements_person_fkey"
    FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "document_review_decisions"
    ADD CONSTRAINT "document_review_decisions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_decisions_review_fkey"
    FOREIGN KEY ("organization_id", "document_review_id")
    REFERENCES "document_reviews"("organization_id", "document_review_id")
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_decisions_requirement_fkey"
    FOREIGN KEY ("organization_id", "document_review_id", "document_review_requirement_id")
    REFERENCES "document_review_requirements"("organization_id", "document_review_id", "document_review_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_decisions_reviewer_fkey"
    FOREIGN KEY ("organization_id", "reviewer_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "document_review_comments"
    ADD CONSTRAINT "document_review_comments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_comments_review_fkey"
    FOREIGN KEY ("organization_id", "document_review_id")
    REFERENCES "document_reviews"("organization_id", "document_review_id")
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_comments_author_fkey"
    FOREIGN KEY ("organization_id", "author_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "document_review_comments_disposer_fkey"
    FOREIGN KEY ("organization_id", "disposed_by_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "document_reviews_organization_id_revision_open_key"
    ON "document_reviews" ("organization_id", "document_revision_id")
    WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "document_review_requirements_organization_id_review_id_sequence_key"
    ON "document_review_requirements" ("organization_id", "document_review_id", "sequence");
CREATE UNIQUE INDEX "document_review_decisions_organization_id_review_id_requirement_key"
    ON "document_review_decisions" ("organization_id", "document_review_id", "document_review_requirement_id");
CREATE INDEX "document_reviews_organization_id_document_revision_id_status_idx"
    ON "document_reviews" ("organization_id", "document_revision_id", "status");
CREATE INDEX "document_reviews_organization_id_status_created_at_idx"
    ON "document_reviews" ("organization_id", "status", "created_at");
CREATE INDEX "document_review_requirements_organization_id_review_id_idx"
    ON "document_review_requirements" ("organization_id", "document_review_id");
CREATE INDEX "document_review_decisions_organization_id_review_id_created_at_idx"
    ON "document_review_decisions" ("organization_id", "document_review_id", "created_at");
CREATE INDEX "document_review_comments_organization_id_review_id_disposition_idx"
    ON "document_review_comments" ("organization_id", "document_review_id", "disposition");

CREATE OR REPLACE FUNCTION forgeops_document_review_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'DocumentReview % is immutable history and cannot be deleted', OLD.document_review_id;
    END IF;

    IF OLD.document_review_id IS DISTINCT FROM NEW.document_review_id
        OR OLD.organization_id IS DISTINCT FROM NEW.organization_id
        OR OLD.document_revision_id IS DISTINCT FROM NEW.document_revision_id
        OR OLD.target_document_version IS DISTINCT FROM NEW.target_document_version
        OR OLD.review_mode IS DISTINCT FROM NEW.review_mode
        OR OLD.quorum IS DISTINCT FROM NEW.quorum
        OR OLD.created_by_person_id IS DISTINCT FROM NEW.created_by_person_id
        OR OLD.created_at IS DISTINCT FROM NEW.created_at
    THEN
        RAISE EXCEPTION 'DocumentReview % configuration is immutable', OLD.document_review_id;
    END IF;

    IF NEW.version < OLD.version THEN
        RAISE EXCEPTION 'DocumentReview % version cannot move backwards', OLD.document_review_id;
    END IF;

    IF OLD.status <> NEW.status AND NOT (
        (OLD.status = 'OPEN' AND NEW.status IN ('APPROVED', 'CHANGES_REQUESTED', 'SUPERSEDED'))
    ) THEN
        RAISE EXCEPTION 'DocumentReview % may not move from % to %', OLD.document_review_id, OLD.status, NEW.status;
    END IF;

    IF OLD.status = 'APPROVED' AND NEW.status <> OLD.status THEN
        RAISE EXCEPTION 'Approved DocumentReview % is terminal', OLD.document_review_id;
    END IF;

    IF OLD.approved_at IS NOT NULL AND NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
        RAISE EXCEPTION 'Approved DocumentReview % approval time is immutable', OLD.document_review_id;
    END IF;

    IF NEW.approved_at IS NOT NULL AND NEW.status <> 'APPROVED' THEN
        RAISE EXCEPTION 'DocumentReview % may record approval time only when approved', NEW.document_review_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_reviews_immutable
    BEFORE UPDATE OR DELETE ON "document_reviews"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_immutable();

CREATE OR REPLACE FUNCTION forgeops_document_review_no_truncate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'DocumentReview history cannot be truncated';
END;
$$;

CREATE TRIGGER document_reviews_no_truncate
    BEFORE TRUNCATE ON "document_reviews"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_document_review_no_truncate();

CREATE OR REPLACE FUNCTION forgeops_document_review_requirement_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'DocumentReviewRequirement % is immutable', COALESCE(OLD.document_review_requirement_id, NEW.document_review_requirement_id);
END;
$$;

CREATE TRIGGER document_review_requirements_immutable
    BEFORE UPDATE OR DELETE ON "document_review_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_requirement_immutable();
CREATE TRIGGER document_review_requirements_no_truncate
    BEFORE TRUNCATE ON "document_review_requirements"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_document_review_no_truncate();

CREATE OR REPLACE FUNCTION forgeops_document_review_decision_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'DocumentReviewDecision % is append-only', COALESCE(OLD.document_review_decision_id, NEW.document_review_decision_id);
END;
$$;

CREATE TRIGGER document_review_decisions_append_only
    BEFORE UPDATE OR DELETE ON "document_review_decisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_decision_append_only();
CREATE TRIGGER document_review_decisions_no_truncate
    BEFORE TRUNCATE ON "document_review_decisions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_document_review_no_truncate();

CREATE OR REPLACE FUNCTION forgeops_document_review_comment_contract() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE'
        OR NEW.document_review_comment_id IS DISTINCT FROM OLD.document_review_comment_id
        OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
        OR NEW.document_review_id IS DISTINCT FROM OLD.document_review_id
        OR NEW.author_person_id IS DISTINCT FROM OLD.author_person_id
        OR NEW.body IS DISTINCT FROM OLD.body
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'DocumentReviewComment % content is immutable', COALESCE(OLD.document_review_comment_id, NEW.document_review_comment_id);
    END IF;

    IF OLD.disposition <> 'OPEN' THEN
        RAISE EXCEPTION 'DocumentReviewComment % has already been disposed', OLD.document_review_comment_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_review_comments_contract
    BEFORE UPDATE OR DELETE ON "document_review_comments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_comment_contract();
CREATE TRIGGER document_review_comments_no_truncate
    BEFORE TRUNCATE ON "document_review_comments"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_document_review_no_truncate();

CREATE OR REPLACE FUNCTION forgeops_document_review_completion_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    current_document_version INTEGER;
    approved_count INTEGER;
    assignment_count INTEGER;
    open_comment_count INTEGER;
    required_count INTEGER;
BEGIN
    IF NEW.status = 'APPROVED' AND OLD.status <> 'APPROVED' THEN
        SELECT revision."version"
          INTO current_document_version
          FROM "document_revisions" AS revision
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."document_revision_id" = NEW."document_revision_id";

        IF current_document_version IS NULL OR current_document_version <> NEW."target_document_version" THEN
            RAISE EXCEPTION 'DocumentReview % targets a stale document revision version', NEW.document_review_id;
        END IF;

        SELECT COUNT(*)::INTEGER INTO approved_count
          FROM "document_review_decisions"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id"
           AND "decision" = 'APPROVE';
        SELECT COUNT(*)::INTEGER INTO assignment_count
          FROM "document_review_requirements"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id";
        SELECT COUNT(*)::INTEGER INTO open_comment_count
          FROM "document_review_comments"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id"
           AND "disposition" = 'OPEN';

        required_count := CASE
            WHEN NEW."review_mode" = 'QUORUM' THEN COALESCE(NEW."quorum", assignment_count + 1)
            ELSE assignment_count
        END;

        IF approved_count < required_count
            OR (NEW."review_mode" <> 'QUORUM' AND approved_count <> assignment_count)
            OR open_comment_count > 0
        THEN
            RAISE EXCEPTION 'DocumentReview % has not satisfied its approval or comment-disposition requirements', NEW.document_review_id;
        END IF;
    ELSIF NEW.status = 'CHANGES_REQUESTED' AND OLD.status <> 'CHANGES_REQUESTED' THEN
        IF NOT EXISTS (
            SELECT 1 FROM "document_review_decisions"
             WHERE "organization_id" = NEW."organization_id"
               AND "document_review_id" = NEW."document_review_id"
               AND "decision" = 'REQUEST_CHANGES'
        ) THEN
            RAISE EXCEPTION 'DocumentReview % cannot request changes without a decision', NEW.document_review_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_reviews_completion_guard
    BEFORE UPDATE ON "document_reviews"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_completion_guard();
