-- Track B: terminal empty-corpus attestation and empty-promotion gate.
-- One immutable attestation per extraction run. Review writes freeze after
-- attestation. Empty (zero-row / all-REJECT) promotion must reference it.

CREATE TABLE "extraction_empty_attestations" (
    "extraction_empty_attestation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "extraction_run_id" UUID NOT NULL,
    "rationale" VARCHAR(4000) NOT NULL,
    "attested_by_person_id" UUID NOT NULL,
    "attested_session_id" UUID,
    "attested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extraction_empty_attestations_pkey"
        PRIMARY KEY ("extraction_empty_attestation_id"),
    CONSTRAINT "extraction_empty_attestations_rationale_nonblank" CHECK (
        btrim("rationale") <> ''
    )
);

CREATE UNIQUE INDEX "extraction_empty_attestations_org_id_key"
    ON "extraction_empty_attestations" (
        "organization_id",
        "extraction_empty_attestation_id"
    );
CREATE UNIQUE INDEX "extraction_empty_attestations_org_run_key"
    ON "extraction_empty_attestations" (
        "organization_id",
        "extraction_run_id"
    );

ALTER TABLE "extraction_empty_attestations"
    ADD CONSTRAINT "extraction_empty_attestations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_empty_attestations"
    ADD CONSTRAINT "extraction_empty_attestations_extraction_run_id_fkey"
    FOREIGN KEY ("organization_id", "extraction_run_id")
    REFERENCES "extraction_runs" ("organization_id", "extraction_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_empty_attestations"
    ADD CONSTRAINT "extraction_empty_attestations_attested_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "attested_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "extraction_empty_attestations"
    ADD CONSTRAINT "extraction_empty_attestations_attested_session_id_fkey"
    FOREIGN KEY ("organization_id", "attested_by_person_id", "attested_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER extraction_empty_attestations_no_update
    BEFORE UPDATE ON "extraction_empty_attestations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_empty_attestations_no_delete
    BEFORE DELETE ON "extraction_empty_attestations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
CREATE TRIGGER extraction_empty_attestations_no_truncate
    BEFORE TRUNCATE ON "extraction_empty_attestations"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_reject_mutation();

-- Parent run must be SUCCEEDED and unpromoted at insert time.
CREATE OR REPLACE FUNCTION forgeops_empty_attestations_require_reviewable_run()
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
        RAISE EXCEPTION 'extraction_empty_attestations requires a parent extraction run';
    END IF;

    IF run_state <> 'SUCCEEDED' THEN
        RAISE EXCEPTION
            'extraction_empty_attestations require a SUCCEEDED run that is not yet promoted';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER extraction_empty_attestations_require_reviewable_run
    BEFORE INSERT ON "extraction_empty_attestations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_empty_attestations_require_reviewable_run();

-- Freeze review writes after empty attestation.
CREATE OR REPLACE FUNCTION forgeops_requirement_candidate_dispositions_require_reviewable_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
    run_id UUID;
    attested BOOLEAN;
BEGIN
    SELECT run."state", run."extraction_run_id" INTO run_state, run_id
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

    SELECT EXISTS (
        SELECT 1
          FROM "extraction_empty_attestations" attestation
         WHERE attestation."organization_id" = NEW."organization_id"
           AND attestation."extraction_run_id" = run_id
    ) INTO attested;

    IF attested THEN
        RAISE EXCEPTION
            'requirement_candidate_dispositions refuse writes after empty attestation';
    END IF;

    RETURN NEW;
END;
$$;

-- Extend open-run candidate insert rule: freeze HUMAN_ENTERED after attestation.
CREATE OR REPLACE FUNCTION forgeops_requirement_candidates_require_open_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
    attested BOOLEAN;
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

        SELECT EXISTS (
            SELECT 1
              FROM "extraction_empty_attestations" attestation
             WHERE attestation."organization_id" = NEW."organization_id"
               AND attestation."extraction_run_id" = NEW."extraction_run_id"
        ) INTO attested;

        IF attested THEN
            RAISE EXCEPTION
                'HUMAN_ENTERED candidates refuse writes after empty attestation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- Promotion may reference the empty attestation used for zero-row promotion.
ALTER TABLE "extraction_promotions"
    ADD COLUMN "empty_attestation_id" UUID;

ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_empty_attestation_id_fkey"
    FOREIGN KEY ("organization_id", "empty_attestation_id")
    REFERENCES "extraction_empty_attestations" (
        "organization_id",
        "extraction_empty_attestation_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;
