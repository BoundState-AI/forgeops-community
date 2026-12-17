-- T5c follow-up: after SUCCEEDED, only the PROMOTED state flip is allowed.
-- Field mutations while remaining SUCCEEDED must be refused (terminal freeze).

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

    -- SUCCEEDED is terminal for identity/fingerprint fields. The only legal
    -- mutation is the atomic promotion state flip to PROMOTED.
    IF OLD."state" = 'SUCCEEDED' AND NEW."state" = 'PROMOTED' THEN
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
            OR NEW."completed_at" IS DISTINCT FROM OLD."completed_at"
            OR NEW."failure_code" IS DISTINCT FROM OLD."failure_code"
            OR NEW."external_job_id" IS DISTINCT FROM OLD."external_job_id"
        THEN
            RAISE EXCEPTION 'extraction_runs promotion may only flip state to PROMOTED';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD."state" = 'SUCCEEDED' THEN
        RAISE EXCEPTION 'extraction_runs after SUCCEEDED may only transition to PROMOTED';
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
