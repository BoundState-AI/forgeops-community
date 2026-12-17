-- T5a: canonical source artifacts and extraction records ([D-0047]).
--
-- Original source-file identity and canonical-text identity are separate.
-- Candidates are only admissible after span verification against the frozen
-- canonical bytes. All four tables are append-oriented: artifacts and runs are
-- fully immutable after insert; dispositions are append-only history.

ALTER TYPE "RequirementProvenance" ADD VALUE IF NOT EXISTS 'MODEL_EXTRACTED';

CREATE TYPE "ocr_disposition" AS ENUM ('NOT_APPLICABLE', 'NONE', 'OCR_APPLIED');
CREATE TYPE "extraction_run_state" AS ENUM (
    'PENDING',
    'RUNNING',
    'SUCCEEDED',
    'FAILED',
    'CANCELLED'
);
CREATE TYPE "extraction_provider_kind" AS ENUM ('ORACLE', 'FAKE');
CREATE TYPE "candidate_disposition_kind" AS ENUM ('ACCEPT', 'EDIT', 'REJECT');

CREATE TABLE "canonical_source_artifacts" (
    "canonical_source_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_revision_id" UUID NOT NULL,
    "original_source_file_sha256" CHAR(64) NOT NULL,
    "format_version" VARCHAR(80) NOT NULL,
    "extractor_id" VARCHAR(80) NOT NULL,
    "extractor_version" VARCHAR(40) NOT NULL,
    "encoding" VARCHAR(20) NOT NULL,
    "unicode_normalization" VARCHAR(20) NOT NULL,
    "line_ending_rule" VARCHAR(20) NOT NULL,
    "ocr_disposition" "ocr_disposition" NOT NULL,
    "ocr_provenance" VARCHAR(500),
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canonical_source_artifacts_pkey"
        PRIMARY KEY ("canonical_source_artifact_id"),
    CONSTRAINT "canonical_source_artifacts_original_sha_format" CHECK (
        "original_source_file_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "canonical_source_artifacts_content_sha_format" CHECK (
        "content_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "canonical_source_artifacts_format_not_blank" CHECK (
        btrim("format_version") <> ''
    ),
    CONSTRAINT "canonical_source_artifacts_extractor_not_blank" CHECK (
        btrim("extractor_id") <> '' AND btrim("extractor_version") <> ''
    ),
    CONSTRAINT "canonical_source_artifacts_encoding_utf8" CHECK (
        "encoding" = 'UTF-8'
    ),
    CONSTRAINT "canonical_source_artifacts_ocr_provenance_consistent" CHECK (
        (
            "ocr_disposition" = 'OCR_APPLIED'
            AND "ocr_provenance" IS NOT NULL
            AND btrim("ocr_provenance") <> ''
        )
        OR (
            "ocr_disposition" <> 'OCR_APPLIED'
            AND "ocr_provenance" IS NULL
        )
    ),
    CONSTRAINT "canonical_source_artifacts_content_sha_matches" CHECK (
        "content_sha256" = encode(digest("content", 'sha256'), 'hex')
    )
);

CREATE UNIQUE INDEX "canonical_source_artifacts_organization_id_id_key"
    ON "canonical_source_artifacts" ("organization_id", "canonical_source_artifact_id");
CREATE UNIQUE INDEX "canonical_source_artifacts_org_revision_extractor_content_key"
    ON "canonical_source_artifacts" (
        "organization_id",
        "document_revision_id",
        "extractor_id",
        "extractor_version",
        "content_sha256"
    );
CREATE INDEX "canonical_source_artifacts_organization_id_document_revision_id_idx"
    ON "canonical_source_artifacts" ("organization_id", "document_revision_id");

ALTER TABLE "canonical_source_artifacts"
    ADD CONSTRAINT "canonical_source_artifacts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "canonical_source_artifacts"
    ADD CONSTRAINT "canonical_source_artifacts_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "canonical_source_artifacts"
    ADD CONSTRAINT "canonical_source_artifacts_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "canonical_source_artifacts"
    ADD CONSTRAINT "canonical_source_artifacts_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "extraction_runs" (
    "extraction_run_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_revision_id" UUID NOT NULL,
    "canonical_source_artifact_id" UUID NOT NULL,
    "original_source_file_sha256" CHAR(64) NOT NULL,
    "canonical_content_sha256" CHAR(64) NOT NULL,
    "job_fingerprint" CHAR(64) NOT NULL,
    "contract_version" VARCHAR(80) NOT NULL,
    "job_type" VARCHAR(80) NOT NULL,
    "rule_pack_name" VARCHAR(120) NOT NULL,
    "rule_pack_version" VARCHAR(40) NOT NULL,
    "rule_pack_digest" CHAR(64) NOT NULL,
    "analysis_options" JSONB NOT NULL,
    "provider_kind" "extraction_provider_kind" NOT NULL,
    "external_job_id" VARCHAR(200),
    "state" "extraction_run_state" NOT NULL,
    "failure_code" VARCHAR(80),
    "candidate_set_digest" CHAR(64),
    "requested_by_person_id" UUID NOT NULL,
    "requested_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "extraction_runs_pkey" PRIMARY KEY ("extraction_run_id"),
    CONSTRAINT "extraction_runs_original_sha_format" CHECK (
        "original_source_file_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "extraction_runs_canonical_sha_format" CHECK (
        "canonical_content_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "extraction_runs_fingerprint_format" CHECK (
        "job_fingerprint" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "extraction_runs_rule_pack_digest_format" CHECK (
        "rule_pack_digest" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "extraction_runs_candidate_set_digest_format" CHECK (
        "candidate_set_digest" IS NULL
        OR "candidate_set_digest" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "extraction_runs_terminal_completed_at" CHECK (
        (
            "state" IN ('SUCCEEDED', 'FAILED', 'CANCELLED')
            AND "completed_at" IS NOT NULL
        )
        OR (
            "state" IN ('PENDING', 'RUNNING')
            AND "completed_at" IS NULL
        )
    ),
    CONSTRAINT "extraction_runs_success_has_digest" CHECK (
        "state" <> 'SUCCEEDED'
        OR "candidate_set_digest" IS NOT NULL
    ),
    CONSTRAINT "extraction_runs_failure_has_code" CHECK (
        "state" <> 'FAILED'
        OR ("failure_code" IS NOT NULL AND btrim("failure_code") <> '')
    )
);

CREATE UNIQUE INDEX "extraction_runs_organization_id_id_key"
    ON "extraction_runs" ("organization_id", "extraction_run_id");
CREATE UNIQUE INDEX "extraction_runs_organization_id_job_fingerprint_key"
    ON "extraction_runs" ("organization_id", "job_fingerprint");
CREATE INDEX "extraction_runs_organization_id_document_revision_id_created_at_idx"
    ON "extraction_runs" ("organization_id", "document_revision_id", "created_at");
CREATE INDEX "extraction_runs_organization_id_state_idx"
    ON "extraction_runs" ("organization_id", "state");

ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_canonical_source_artifact_id_fkey"
    FOREIGN KEY ("organization_id", "canonical_source_artifact_id")
    REFERENCES "canonical_source_artifacts" ("organization_id", "canonical_source_artifact_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_requested_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "requested_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_runs"
    ADD CONSTRAINT "extraction_runs_requested_session_id_fkey"
    FOREIGN KEY ("organization_id", "requested_by_person_id", "requested_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "requirement_candidates" (
    "requirement_candidate_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "extraction_run_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "claimed_source_tag" VARCHAR(200),
    "claimed_verbatim_text" TEXT NOT NULL,
    "byte_start" INTEGER NOT NULL,
    "byte_end" INTEGER NOT NULL,
    "source_modality" VARCHAR(40),
    "parent_source_tag" VARCHAR(200),
    "locator_page" INTEGER,
    "locator_section" VARCHAR(120),
    "locator_additional" JSONB NOT NULL DEFAULT '{}',
    "confidence" NUMERIC(5, 4) NOT NULL,
    "candidate_digest" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requirement_candidates_pkey" PRIMARY KEY ("requirement_candidate_id"),
    CONSTRAINT "requirement_candidates_ordinal_nonnegative" CHECK ("ordinal" >= 0),
    CONSTRAINT "requirement_candidates_span_ordered" CHECK ("byte_end" > "byte_start"),
    CONSTRAINT "requirement_candidates_byte_start_nonnegative" CHECK ("byte_start" >= 0),
    CONSTRAINT "requirement_candidates_verbatim_not_blank" CHECK (
        btrim("claimed_verbatim_text") <> ''
    ),
    CONSTRAINT "requirement_candidates_confidence_range" CHECK (
        "confidence" >= 0 AND "confidence" <= 1
    ),
    CONSTRAINT "requirement_candidates_digest_format" CHECK (
        "candidate_digest" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "requirement_candidates_locator_page_positive" CHECK (
        "locator_page" IS NULL OR "locator_page" > 0
    )
);

CREATE UNIQUE INDEX "requirement_candidates_organization_id_id_key"
    ON "requirement_candidates" ("organization_id", "requirement_candidate_id");
CREATE UNIQUE INDEX "requirement_candidates_organization_id_run_ordinal_key"
    ON "requirement_candidates" ("organization_id", "extraction_run_id", "ordinal");
CREATE UNIQUE INDEX "requirement_candidates_organization_id_run_digest_key"
    ON "requirement_candidates" ("organization_id", "extraction_run_id", "candidate_digest");
CREATE INDEX "requirement_candidates_organization_id_extraction_run_id_idx"
    ON "requirement_candidates" ("organization_id", "extraction_run_id");

ALTER TABLE "requirement_candidates"
    ADD CONSTRAINT "requirement_candidates_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_candidates"
    ADD CONSTRAINT "requirement_candidates_extraction_run_id_fkey"
    FOREIGN KEY ("organization_id", "extraction_run_id")
    REFERENCES "extraction_runs" ("organization_id", "extraction_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "requirement_candidate_dispositions" (
    "requirement_candidate_disposition_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "requirement_candidate_id" UUID NOT NULL,
    "kind" "candidate_disposition_kind" NOT NULL,
    "selected_byte_start" INTEGER,
    "selected_byte_end" INTEGER,
    "source_tag" VARCHAR(200),
    "source_modality" VARCHAR(40),
    "parent_source_tag" VARCHAR(200),
    "locator_page" INTEGER,
    "locator_section" VARCHAR(120),
    "locator_additional" JSONB,
    "reason" VARCHAR(4000),
    "disposed_by_person_id" UUID NOT NULL,
    "disposed_session_id" UUID,
    "disposed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requirement_candidate_dispositions_pkey"
        PRIMARY KEY ("requirement_candidate_disposition_id"),
    CONSTRAINT "requirement_candidate_dispositions_selected_span_ordered" CHECK (
        "selected_byte_start" IS NULL
        OR (
            "selected_byte_end" IS NOT NULL
            AND "selected_byte_end" > "selected_byte_start"
            AND "selected_byte_start" >= 0
        )
    ),
    CONSTRAINT "requirement_candidate_dispositions_reject_has_reason" CHECK (
        "kind" <> 'REJECT'
        OR ("reason" IS NOT NULL AND btrim("reason") <> '')
    ),
    CONSTRAINT "requirement_candidate_dispositions_locator_page_positive" CHECK (
        "locator_page" IS NULL OR "locator_page" > 0
    )
);

CREATE UNIQUE INDEX "requirement_candidate_dispositions_organization_id_id_key"
    ON "requirement_candidate_dispositions" (
        "organization_id",
        "requirement_candidate_disposition_id"
    );
CREATE INDEX "requirement_candidate_dispositions_org_candidate_disposed_at_idx"
    ON "requirement_candidate_dispositions" (
        "organization_id",
        "requirement_candidate_id",
        "disposed_at"
    );

ALTER TABLE "requirement_candidate_dispositions"
    ADD CONSTRAINT "requirement_candidate_dispositions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_candidate_dispositions"
    ADD CONSTRAINT "requirement_candidate_dispositions_candidate_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_candidate_id")
    REFERENCES "requirement_candidates" ("organization_id", "requirement_candidate_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_candidate_dispositions"
    ADD CONSTRAINT "requirement_candidate_dispositions_disposed_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "disposed_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_candidate_dispositions"
    ADD CONSTRAINT "requirement_candidate_dispositions_disposed_session_id_fkey"
    FOREIGN KEY ("organization_id", "disposed_by_person_id", "disposed_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Immutability: no update/delete/truncate on artifacts, candidates, dispositions.
-- Extraction runs may advance state only while non-terminal; terminal rows freeze.

CREATE FUNCTION forgeops_reject_mutation()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% is append-only and rejects %', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER canonical_source_artifacts_no_update
    BEFORE UPDATE ON "canonical_source_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER canonical_source_artifacts_no_delete
    BEFORE DELETE ON "canonical_source_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER canonical_source_artifacts_no_truncate
    BEFORE TRUNCATE ON "canonical_source_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

CREATE TRIGGER requirement_candidates_no_update
    BEFORE UPDATE ON "requirement_candidates"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER requirement_candidates_no_delete
    BEFORE DELETE ON "requirement_candidates"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER requirement_candidates_no_truncate
    BEFORE TRUNCATE ON "requirement_candidates"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

CREATE TRIGGER requirement_candidate_dispositions_no_update
    BEFORE UPDATE ON "requirement_candidate_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER requirement_candidate_dispositions_no_delete
    BEFORE DELETE ON "requirement_candidate_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER requirement_candidate_dispositions_no_truncate
    BEFORE TRUNCATE ON "requirement_candidate_dispositions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

CREATE FUNCTION forgeops_extraction_runs_guard_update()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD."state" IN ('SUCCEEDED', 'FAILED', 'CANCELLED') THEN
        RAISE EXCEPTION 'extraction_runs rejects mutation of a terminal run';
    END IF;

    -- Identity and semantic fingerprint fields never change after insert.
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

CREATE TRIGGER extraction_runs_guard_update
    BEFORE UPDATE ON "extraction_runs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_runs_guard_update();
CREATE TRIGGER extraction_runs_no_delete
    BEFORE DELETE ON "extraction_runs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_runs_no_truncate
    BEFORE TRUNCATE ON "extraction_runs"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

-- Candidates may only attach to a non-terminal run during completion. A
-- SUCCEEDED run's candidate set is frozen with the run.
CREATE FUNCTION forgeops_requirement_candidates_require_open_run()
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

    IF run_state IN ('SUCCEEDED', 'FAILED', 'CANCELLED') THEN
        RAISE EXCEPTION 'requirement_candidates rejects inserts against a terminal extraction run';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER requirement_candidates_require_open_run
    BEFORE INSERT ON "requirement_candidates"
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_candidates_require_open_run();
