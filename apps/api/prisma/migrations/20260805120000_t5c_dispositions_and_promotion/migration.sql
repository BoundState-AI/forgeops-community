-- T5c: disposition provenance, human-entered candidates, PROMOTED run state.
-- Candidates and dispositions remain append-only. Corrections never UPDATE a
-- candidate row. Promotion authority is separate from disposition recording.

ALTER TYPE "extraction_run_state" ADD VALUE IF NOT EXISTS 'PROMOTED';

CREATE TYPE "candidate_origin" AS ENUM ('MODEL_EXTRACTED', 'HUMAN_ENTERED');

ALTER TABLE "requirement_candidates"
    ADD COLUMN "candidate_origin" "candidate_origin" NOT NULL DEFAULT 'MODEL_EXTRACTED';

ALTER TABLE "requirement_candidate_dispositions"
    ADD COLUMN "rederived_verbatim_text" TEXT;

-- Reject without reason already enforced; require rederived text when span is corrected.
ALTER TABLE "requirement_candidate_dispositions"
    ADD CONSTRAINT "requirement_candidate_dispositions_span_rederived" CHECK (
        (
            "selected_byte_start" IS NULL
            AND "selected_byte_end" IS NULL
            AND "rederived_verbatim_text" IS NULL
        )
        OR (
            "selected_byte_start" IS NOT NULL
            AND "selected_byte_end" IS NOT NULL
            AND "selected_byte_end" > "selected_byte_start"
            AND "rederived_verbatim_text" IS NOT NULL
            AND btrim("rederived_verbatim_text") <> ''
        )
    );

-- Lineage for promoted SourceRequirement rows (one row per promoted requirement).
CREATE TABLE "extraction_promotion_links" (
    "extraction_promotion_link_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "extraction_run_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "requirement_candidate_id" UUID NOT NULL,
    "requirement_candidate_disposition_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extraction_promotion_links_pkey" PRIMARY KEY ("extraction_promotion_link_id")
);

CREATE UNIQUE INDEX "extraction_promotion_links_org_id_key"
    ON "extraction_promotion_links" ("organization_id", "extraction_promotion_link_id");
CREATE UNIQUE INDEX "extraction_promotion_links_org_run_candidate_key"
    ON "extraction_promotion_links" (
        "organization_id",
        "extraction_run_id",
        "requirement_candidate_id"
    );
CREATE INDEX "extraction_promotion_links_org_requirement_set_idx"
    ON "extraction_promotion_links" ("organization_id", "requirement_set_id");

-- PROMOTED is terminal with completed_at set (same as SUCCEEDED).
ALTER TABLE "extraction_runs"
    DROP CONSTRAINT IF EXISTS "extraction_runs_terminal_completed_at";
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_terminal_completed_at" CHECK (
        (
            "state" IN ('SUCCEEDED', 'FAILED', 'CANCELLED', 'PROMOTED')
            AND "completed_at" IS NOT NULL
        )
        OR (
            "state" IN ('PENDING', 'RUNNING')
            AND "completed_at" IS NULL
        )
    );
ALTER TABLE "extraction_runs"
    DROP CONSTRAINT IF EXISTS "extraction_runs_success_has_digest";
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_success_has_digest" CHECK (
        "state" NOT IN ('SUCCEEDED', 'PROMOTED')
        OR "candidate_set_digest" IS NOT NULL
    );

ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_extraction_run_id_fkey"
    FOREIGN KEY ("organization_id", "extraction_run_id")
    REFERENCES "extraction_runs" ("organization_id", "extraction_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_requirement_set_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_candidate_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_candidate_id")
    REFERENCES "requirement_candidates" ("organization_id", "requirement_candidate_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_disposition_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_candidate_disposition_id")
    REFERENCES "requirement_candidate_dispositions" (
        "organization_id",
        "requirement_candidate_disposition_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "extraction_promotions" (
    "extraction_promotion_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "extraction_run_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "promoted_by_person_id" UUID NOT NULL,
    "promoted_session_id" UUID,
    "promoted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promotion_fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "extraction_promotions_pkey" PRIMARY KEY ("extraction_promotion_id"),
    CONSTRAINT "extraction_promotions_fingerprint_format" CHECK (
        "promotion_fingerprint" ~ '^[0-9a-f]{64}$'
    )
);

CREATE UNIQUE INDEX "extraction_promotions_organization_id_id_key"
    ON "extraction_promotions" ("organization_id", "extraction_promotion_id");
CREATE UNIQUE INDEX "extraction_promotions_organization_id_run_key"
    ON "extraction_promotions" ("organization_id", "extraction_run_id");

ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_extraction_run_id_fkey"
    FOREIGN KEY ("organization_id", "extraction_run_id")
    REFERENCES "extraction_runs" ("organization_id", "extraction_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_requirement_set_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_promoted_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "promoted_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER extraction_promotions_no_update
    BEFORE UPDATE ON "extraction_promotions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_promotions_no_delete
    BEFORE DELETE ON "extraction_promotions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_promotions_no_truncate
    BEFORE TRUNCATE ON "extraction_promotions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

CREATE TRIGGER extraction_promotion_links_no_update
    BEFORE UPDATE ON "extraction_promotion_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_promotion_links_no_delete
    BEFORE DELETE ON "extraction_promotion_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_promotion_links_no_truncate
    BEFORE TRUNCATE ON "extraction_promotion_links"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

-- Replace open-run candidate insert rule: MODEL_EXTRACTED only on non-terminal
-- completion path; HUMAN_ENTERED only while SUCCEEDED (review window).
CREATE OR REPLACE FUNCTION forgeops_requirement_candidates_require_open_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
BEGIN
    SELECT run."state" INTO run_state
      FROM "extraction_runs" run
     WHERE run."organization_id" = NEW."organization_id"
       AND run."extraction_run_id" = NEW."extraction_run_id";

    IF run_state IS NULL THEN
        RAISE EXCEPTION 'requirement_candidates requires a parent extraction run';
    END IF;

    IF NEW."candidate_origin" = 'MODEL_EXTRACTED' THEN
        IF run_state IN ('SUCCEEDED', 'FAILED', 'CANCELLED', 'PROMOTED') THEN
            RAISE EXCEPTION
                'MODEL_EXTRACTED candidates cannot be inserted against a terminal extraction run';
        END IF;
    ELSIF NEW."candidate_origin" = 'HUMAN_ENTERED' THEN
        IF run_state <> 'SUCCEEDED' THEN
            RAISE EXCEPTION
                'HUMAN_ENTERED candidates require a SUCCEEDED extraction run that is not yet promoted';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_requirement_candidate_dispositions_require_reviewable_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
BEGIN
    SELECT run."state" INTO run_state
      FROM "extraction_runs" run
      JOIN "requirement_candidates" candidate
        ON candidate."organization_id" = run."organization_id"
       AND candidate."extraction_run_id" = run."extraction_run_id"
     WHERE candidate."organization_id" = NEW."organization_id"
       AND candidate."requirement_candidate_id" = NEW."requirement_candidate_id";

    IF run_state IS NULL THEN
        RAISE EXCEPTION 'requirement_candidate_dispositions requires a parent extraction run';
    END IF;

    IF run_state <> 'SUCCEEDED' THEN
        RAISE EXCEPTION
            'requirement_candidate_dispositions require a SUCCEEDED run that is not yet promoted';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER requirement_candidate_dispositions_require_reviewable_run
    BEFORE INSERT ON "requirement_candidate_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_candidate_dispositions_require_reviewable_run();

-- Allow SUCCEEDED → PROMOTED while keeping other terminal states frozen.
CREATE OR REPLACE FUNCTION forgeops_extraction_runs_guard_update()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD."state" = 'PROMOTED' THEN
        RAISE EXCEPTION 'extraction_runs rejects mutation of a promoted run';
    END IF;

    IF OLD."state" IN ('FAILED', 'CANCELLED') THEN
        RAISE EXCEPTION 'extraction_runs rejects mutation of a terminal run';
    END IF;

    IF OLD."state" = 'SUCCEEDED' AND NEW."state" <> 'PROMOTED' AND NEW."state" <> OLD."state" THEN
        -- Identity fields still frozen; only PROMOTED transition is allowed after success.
        IF NEW."state" IS DISTINCT FROM OLD."state" THEN
            RAISE EXCEPTION 'extraction_runs after SUCCEEDED may only transition to PROMOTED';
        END IF;
    END IF;

    IF OLD."state" = 'SUCCEEDED' AND NEW."state" = 'PROMOTED' THEN
        -- Permit only the promotion state flip; identity/fingerprint remain fixed.
        IF NEW."extraction_run_id" IS DISTINCT FROM OLD."extraction_run_id"
            OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
            OR NEW."document_revision_id" IS DISTINCT FROM OLD."document_revision_id"
            OR NEW."canonical_source_artifact_id" IS DISTINCT FROM OLD."canonical_source_artifact_id"
            OR NEW."original_source_file_sha256" IS DISTINCT FROM OLD."original_source_file_sha256"
            OR NEW."canonical_content_sha256" IS DISTINCT FROM OLD."canonical_content_sha256"
            OR NEW."job_fingerprint" IS DISTINCT FROM OLD."job_fingerprint"
            OR NEW."contract_version" IS DISTINCT FROM OLD."contract_version"
            OR NEW."job_type" IS DISTINCT FROM OLD."job_type"
            OR NEW."rule_pack_name" IS DISTINCT FROM OLD."rule_pack_name"
            OR NEW."rule_pack_version" IS DISTINCT FROM OLD."rule_pack_version"
            OR NEW."rule_pack_digest" IS DISTINCT FROM OLD."rule_pack_digest"
            OR NEW."analysis_options" IS DISTINCT FROM OLD."analysis_options"
            OR NEW."provider_kind" IS DISTINCT FROM OLD."provider_kind"
            OR NEW."requested_by_person_id" IS DISTINCT FROM OLD."requested_by_person_id"
            OR NEW."requested_session_id" IS DISTINCT FROM OLD."requested_session_id"
            OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            OR NEW."candidate_set_digest" IS DISTINCT FROM OLD."candidate_set_digest"
        THEN
            RAISE EXCEPTION 'extraction_runs promotion may only flip state to PROMOTED';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD."state" IN ('SUCCEEDED', 'FAILED', 'CANCELLED', 'PROMOTED')
        AND NEW."state" IS DISTINCT FROM OLD."state"
        AND NOT (OLD."state" = 'SUCCEEDED' AND NEW."state" = 'PROMOTED')
    THEN
        RAISE EXCEPTION 'extraction_runs rejects mutation of a terminal run';
    END IF;

    IF NEW."extraction_run_id" IS DISTINCT FROM OLD."extraction_run_id"
        OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
        OR NEW."document_revision_id" IS DISTINCT FROM OLD."document_revision_id"
        OR NEW."canonical_source_artifact_id" IS DISTINCT FROM OLD."canonical_source_artifact_id"
        OR NEW."original_source_file_sha256" IS DISTINCT FROM OLD."original_source_file_sha256"
        OR NEW."canonical_content_sha256" IS DISTINCT FROM OLD."canonical_content_sha256"
        OR NEW."job_fingerprint" IS DISTINCT FROM OLD."job_fingerprint"
        OR NEW."contract_version" IS DISTINCT FROM OLD."contract_version"
        OR NEW."job_type" IS DISTINCT FROM OLD."job_type"
        OR NEW."rule_pack_name" IS DISTINCT FROM OLD."rule_pack_name"
        OR NEW."rule_pack_version" IS DISTINCT FROM OLD."rule_pack_version"
        OR NEW."rule_pack_digest" IS DISTINCT FROM OLD."rule_pack_digest"
        OR NEW."analysis_options" IS DISTINCT FROM OLD."analysis_options"
        OR NEW."provider_kind" IS DISTINCT FROM OLD."provider_kind"
        OR NEW."requested_by_person_id" IS DISTINCT FROM OLD."requested_by_person_id"
        OR NEW."requested_session_id" IS DISTINCT FROM OLD."requested_session_id"
        OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    THEN
        RAISE EXCEPTION 'extraction_runs rejects mutation of identity or fingerprint fields';
    END IF;

    RETURN NEW;
END;
$$;
