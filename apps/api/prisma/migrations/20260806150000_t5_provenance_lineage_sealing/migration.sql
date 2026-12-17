-- Track C/D: requirement-set provenance and database-enforced extraction
-- lineage.  This migration deliberately makes promotion integrity a
-- commit-time PostgreSQL contract rather than a convention of ExtractionStore.

CREATE TYPE "requirement_set_ingestion_origin" AS ENUM (
    'STRUCTURED_IMPORT',
    'EXTRACTION_PROMOTION'
);

ALTER TABLE "requirement_sets"
    ADD COLUMN "ingestion_origin" "requirement_set_ingestion_origin"
    NOT NULL DEFAULT 'STRUCTURED_IMPORT';

-- Existing rows are historical structured imports unless an existing promotion
-- proves otherwise. Promote provenance stores the original source-file hash;
-- the projection fingerprint remains on extraction_promotions.
UPDATE "requirement_sets" requirement_set
   SET "ingestion_origin" = 'EXTRACTION_PROMOTION'
  FROM "extraction_promotions" promotion
 WHERE promotion."organization_id" = requirement_set."organization_id"
   AND promotion."requirement_set_id" = requirement_set."requirement_set_id";

DROP INDEX IF EXISTS "requirement_sets_organization_id_document_revision_id_sourc_key";

UPDATE "requirement_sets" requirement_set
   SET "source_file_sha256" = run."original_source_file_sha256"
  FROM "extraction_promotions" promotion
  JOIN "extraction_runs" run
    ON run."organization_id" = promotion."organization_id"
   AND run."extraction_run_id" = promotion."extraction_run_id"
 WHERE promotion."organization_id" = requirement_set."organization_id"
   AND promotion."requirement_set_id" = requirement_set."requirement_set_id";

-- Only structured imports are content-address-idempotent by original file
-- hash. Two deliberate extraction runs from the same source remain distinct.
CREATE UNIQUE INDEX "requirement_sets_structured_import_source_hash_key"
    ON "requirement_sets" (
        "organization_id",
        "document_revision_id",
        "source_file_sha256"
    )
    WHERE "ingestion_origin" = 'STRUCTURED_IMPORT';

ALTER TABLE "extraction_promotions"
    ADD COLUMN "document_revision_id" UUID;
UPDATE "extraction_promotions" promotion
   SET "document_revision_id" = run."document_revision_id"
  FROM "extraction_runs" run
 WHERE run."organization_id" = promotion."organization_id"
   AND run."extraction_run_id" = promotion."extraction_run_id";
ALTER TABLE "extraction_promotions"
    ALTER COLUMN "document_revision_id" SET NOT NULL;

ALTER TABLE "extraction_promotion_links"
    ADD COLUMN "extraction_promotion_id" UUID,
    ADD COLUMN "document_revision_id" UUID;
UPDATE "extraction_promotion_links" link
   SET "extraction_promotion_id" = promotion."extraction_promotion_id",
       "document_revision_id" = run."document_revision_id"
  FROM "extraction_promotions" promotion
  JOIN "extraction_runs" run
    ON run."organization_id" = promotion."organization_id"
   AND run."extraction_run_id" = promotion."extraction_run_id"
 WHERE promotion."organization_id" = link."organization_id"
   AND promotion."extraction_run_id" = link."extraction_run_id"
   AND promotion."requirement_set_id" = link."requirement_set_id";
ALTER TABLE "extraction_promotion_links"
    ALTER COLUMN "extraction_promotion_id" SET NOT NULL,
    ALTER COLUMN "document_revision_id" SET NOT NULL;

-- Private, database-stamped values bind the append-only promotion and
-- attestation records to their required ActivityEvents in the same
-- transaction. They are not part of the public API contract.
ALTER TABLE "extraction_empty_attestations"
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();
ALTER TABLE "extraction_promotions"
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();

CREATE UNIQUE INDEX "extraction_runs_org_run_revision_key"
    ON "extraction_runs" (
        "organization_id",
        "extraction_run_id",
        "document_revision_id"
    );
CREATE UNIQUE INDEX "requirement_candidates_org_run_candidate_key"
    ON "requirement_candidates" (
        "organization_id",
        "extraction_run_id",
        "requirement_candidate_id"
    );
CREATE UNIQUE INDEX "requirement_candidate_dispositions_org_candidate_id_key"
    ON "requirement_candidate_dispositions" (
        "organization_id",
        "requirement_candidate_id",
        "requirement_candidate_disposition_id"
    );
CREATE UNIQUE INDEX "source_requirements_org_set_revision_requirement_key"
    ON "source_requirements" (
        "organization_id",
        "requirement_set_id",
        "document_revision_id",
        "source_requirement_id"
    );
CREATE UNIQUE INDEX "extraction_empty_attestations_org_attestation_run_key"
    ON "extraction_empty_attestations" (
        "organization_id",
        "extraction_empty_attestation_id",
        "extraction_run_id"
    );
CREATE UNIQUE INDEX "extraction_promotions_org_requirement_set_key"
    ON "extraction_promotions" ("organization_id", "requirement_set_id");
CREATE UNIQUE INDEX "extraction_promotions_org_promotion_run_set_revision_key"
    ON "extraction_promotions" (
        "organization_id",
        "extraction_promotion_id",
        "extraction_run_id",
        "requirement_set_id",
        "document_revision_id"
    );
CREATE UNIQUE INDEX "extraction_promotion_links_org_promotion_requirement_key"
    ON "extraction_promotion_links" (
        "organization_id",
        "extraction_promotion_id",
        "source_requirement_id"
    );

-- Replace tenant-only lineage references with composite references that prove
-- every link belongs to one immutable promotion, run, requirement set, source
-- revision, candidate, and exact disposition.
ALTER TABLE "extraction_promotions"
    DROP CONSTRAINT IF EXISTS "extraction_promotions_extraction_run_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotions_requirement_set_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotions_empty_attestation_id_fkey";
ALTER TABLE "extraction_promotions"
    ADD CONSTRAINT "extraction_promotions_run_revision_fkey"
    FOREIGN KEY ("organization_id", "extraction_run_id", "document_revision_id")
    REFERENCES "extraction_runs" (
        "organization_id",
        "extraction_run_id",
        "document_revision_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "extraction_promotions_set_revision_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id", "document_revision_id")
    REFERENCES "requirement_sets" (
        "organization_id",
        "requirement_set_id",
        "document_revision_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "extraction_promotions_empty_attestation_run_fkey"
    FOREIGN KEY (
        "organization_id",
        "empty_attestation_id",
        "extraction_run_id"
    )
    REFERENCES "extraction_empty_attestations" (
        "organization_id",
        "extraction_empty_attestation_id",
        "extraction_run_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "extraction_promotion_links"
    DROP CONSTRAINT IF EXISTS "extraction_promotion_links_extraction_run_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotion_links_requirement_set_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotion_links_source_requirement_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotion_links_candidate_id_fkey",
    DROP CONSTRAINT IF EXISTS "extraction_promotion_links_disposition_id_fkey";
ALTER TABLE "extraction_promotion_links"
    ADD CONSTRAINT "extraction_promotion_links_promotion_fkey"
    FOREIGN KEY (
        "organization_id",
        "extraction_promotion_id",
        "extraction_run_id",
        "requirement_set_id",
        "document_revision_id"
    )
    REFERENCES "extraction_promotions" (
        "organization_id",
        "extraction_promotion_id",
        "extraction_run_id",
        "requirement_set_id",
        "document_revision_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "extraction_promotion_links_source_requirement_fkey"
    FOREIGN KEY (
        "organization_id",
        "requirement_set_id",
        "document_revision_id",
        "source_requirement_id"
    )
    REFERENCES "source_requirements" (
        "organization_id",
        "requirement_set_id",
        "document_revision_id",
        "source_requirement_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "extraction_promotion_links_candidate_run_fkey"
    FOREIGN KEY (
        "organization_id",
        "extraction_run_id",
        "requirement_candidate_id"
    )
    REFERENCES "requirement_candidates" (
        "organization_id",
        "extraction_run_id",
        "requirement_candidate_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "extraction_promotion_links_disposition_candidate_fkey"
    FOREIGN KEY (
        "organization_id",
        "requirement_candidate_id",
        "requirement_candidate_disposition_id"
    )
    REFERENCES "requirement_candidate_dispositions" (
        "organization_id",
        "requirement_candidate_id",
        "requirement_candidate_disposition_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- All review and promotion writes take the same parent-run lock. This closes
-- the otherwise-torn attestation/disposition/promotion snapshots for direct
-- writers as well as through ExtractionStore.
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
       AND run."extraction_run_id" = NEW."extraction_run_id"
     FOR UPDATE;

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
       AND candidate."requirement_candidate_id" = NEW."requirement_candidate_id"
     FOR UPDATE OF run;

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
       AND run."extraction_run_id" = NEW."extraction_run_id"
     FOR UPDATE;

    IF run_state IS NULL THEN
        RAISE EXCEPTION 'extraction_empty_attestations requires a parent extraction run';
    END IF;

    IF run_state <> 'SUCCEEDED' THEN
        RAISE EXCEPTION
            'extraction_empty_attestations require a SUCCEEDED run that is not yet promoted';
    END IF;

    -- The same total order as candidate-review.ts: (disposed_at, id).
    IF EXISTS (
        SELECT 1
          FROM "requirement_candidates" candidate
          LEFT JOIN LATERAL (
              SELECT disposition."kind"
                FROM "requirement_candidate_dispositions" disposition
               WHERE disposition."organization_id" = candidate."organization_id"
                 AND disposition."requirement_candidate_id" = candidate."requirement_candidate_id"
               ORDER BY
                   disposition."disposed_at" DESC,
                   disposition."requirement_candidate_disposition_id" DESC
               LIMIT 1
          ) latest ON TRUE
         WHERE candidate."organization_id" = NEW."organization_id"
           AND candidate."extraction_run_id" = NEW."extraction_run_id"
           AND latest."kind" IS DISTINCT FROM 'REJECT'
    ) THEN
        RAISE EXCEPTION
            'extraction_empty_attestations require zero candidates or every latest disposition to be REJECT';
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_extraction_promotions_require_reviewable_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
BEGIN
    SELECT run."state" INTO run_state
      FROM "extraction_runs" run
     WHERE run."organization_id" = NEW."organization_id"
       AND run."extraction_run_id" = NEW."extraction_run_id"
     FOR UPDATE;

    IF run_state IS NULL THEN
        RAISE EXCEPTION 'extraction_promotions requires a parent extraction run';
    END IF;

    IF run_state <> 'SUCCEEDED' THEN
        RAISE EXCEPTION
            'extraction_promotions require a SUCCEEDED run that is not yet promoted';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER extraction_promotions_require_reviewable_run
    BEFORE INSERT ON "extraction_promotions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotions_require_reviewable_run();

CREATE FUNCTION forgeops_extraction_promotion_links_lock_run()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_state "extraction_run_state";
BEGIN
    SELECT run."state" INTO run_state
      FROM "extraction_runs" run
     WHERE run."organization_id" = NEW."organization_id"
       AND run."extraction_run_id" = NEW."extraction_run_id"
     FOR UPDATE;

    IF run_state IS NULL THEN
        RAISE EXCEPTION 'extraction_promotion_links requires a parent extraction run';
    END IF;

    IF run_state <> 'SUCCEEDED' THEN
        RAISE EXCEPTION
            'extraction_promotion_links require a SUCCEEDED run that is not yet promoted';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER extraction_promotion_links_lock_run
    BEFORE INSERT ON "extraction_promotion_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_links_lock_run();

CREATE FUNCTION forgeops_extraction_capture_transaction_id()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER extraction_empty_attestations_capture_transaction_id
    BEFORE INSERT ON "extraction_empty_attestations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_capture_transaction_id();
CREATE TRIGGER extraction_promotions_capture_transaction_id
    BEFORE INSERT ON "extraction_promotions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_capture_transaction_id();

-- Track B's two audit events are database requirements. A direct insert cannot
-- manufacture an attestation or promotion without an attributable event in the
-- same transaction.
CREATE FUNCTION forgeops_extraction_requires_activity_event()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_action TEXT;
    expected_object_type TEXT;
    expected_object_id UUID;
    expected_actor_person_id UUID;
    expected_actor_session_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'extraction_empty_attestations' THEN
        expected_action := 'tailoring.extraction_runs.empty_attested';
        expected_object_type := 'ExtractionEmptyAttestation';
        expected_object_id := NEW."extraction_empty_attestation_id";
        expected_actor_person_id := NEW."attested_by_person_id";
        expected_actor_session_id := NEW."attested_session_id";
    ELSE
        expected_action := 'tailoring.extraction_runs.promoted';
        expected_object_type := 'ExtractionRun';
        expected_object_id := NEW."extraction_run_id";
        expected_actor_person_id := NEW."promoted_by_person_id";
        expected_actor_session_id := NEW."promoted_session_id";
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."action" = expected_action
           AND event."object_type" = expected_object_type
           AND event."object_id" = expected_object_id
           AND event."actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND event."actor_session_id" IS NOT DISTINCT FROM expected_actor_session_id
           AND event."transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION
            '% requires ActivityEvent % in the same transaction',
            TG_TABLE_NAME,
            expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER extraction_empty_attestations_require_activity_event
    AFTER INSERT ON "extraction_empty_attestations"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_requires_activity_event();
CREATE CONSTRAINT TRIGGER extraction_promotions_require_activity_event
    AFTER INSERT ON "extraction_promotions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_requires_activity_event();

-- An ingestion origin and an ExtractionPromotion are reciprocal facts. This
-- deferred check permits a single transaction to create both rows in either
-- order, while refusing raw orphan/mislabeled writes at COMMIT.
CREATE FUNCTION forgeops_requirement_set_origin_reciprocity()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    set_origin "requirement_set_ingestion_origin";
    promotion_count BIGINT;
    target_organization_id UUID;
    target_requirement_set_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'requirement_sets' THEN
        target_organization_id := NEW."organization_id";
        target_requirement_set_id := NEW."requirement_set_id";
        set_origin := NEW."ingestion_origin";
    ELSE
        target_organization_id := NEW."organization_id";
        target_requirement_set_id := NEW."requirement_set_id";
        SELECT requirement_set."ingestion_origin" INTO set_origin
          FROM "requirement_sets" requirement_set
         WHERE requirement_set."organization_id" = target_organization_id
           AND requirement_set."requirement_set_id" = target_requirement_set_id;
    END IF;

    IF set_origin IS NULL THEN
        RAISE EXCEPTION 'extraction promotion requires a requirement set with an ingestion origin';
    END IF;

    SELECT count(*) INTO promotion_count
      FROM "extraction_promotions" promotion
     WHERE promotion."organization_id" = target_organization_id
       AND promotion."requirement_set_id" = target_requirement_set_id;

    IF set_origin = 'EXTRACTION_PROMOTION' AND promotion_count <> 1 THEN
        RAISE EXCEPTION
            'EXTRACTION_PROMOTION requirement set requires exactly one ExtractionPromotion';
    END IF;

    IF set_origin = 'STRUCTURED_IMPORT' AND promotion_count <> 0 THEN
        RAISE EXCEPTION
            'STRUCTURED_IMPORT requirement set must not have an ExtractionPromotion';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER requirement_sets_origin_reciprocity
    AFTER INSERT OR UPDATE ON "requirement_sets"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_set_origin_reciprocity();
CREATE CONSTRAINT TRIGGER extraction_promotions_origin_reciprocity
    AFTER INSERT ON "extraction_promotions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_set_origin_reciprocity();

-- The final seal checks the complete projection at COMMIT. Composite foreign
-- keys establish pairwise identity; this function establishes the set-wide
-- facts that no set of independent foreign keys can express.
CREATE FUNCTION forgeops_extraction_promotion_lineage_seal()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    promotion_row "extraction_promotions"%ROWTYPE;
    run_row "extraction_runs"%ROWTYPE;
    requirement_set_row "requirement_sets"%ROWTYPE;
    source_count BIGINT;
    link_count BIGINT;
BEGIN
    IF TG_TABLE_NAME = 'extraction_promotions' THEN
        promotion_row := NEW;
    ELSIF TG_TABLE_NAME = 'extraction_promotion_links' THEN
        SELECT * INTO promotion_row
          FROM "extraction_promotions" promotion
         WHERE promotion."organization_id" = NEW."organization_id"
           AND promotion."extraction_promotion_id" = NEW."extraction_promotion_id";
        IF NOT FOUND THEN
            RAISE EXCEPTION 'extraction_promotion_links requires its parent promotion';
        END IF;
    ELSIF TG_TABLE_NAME = 'source_requirements' THEN
        SELECT * INTO promotion_row
          FROM "extraction_promotions" promotion
         WHERE promotion."organization_id" = NEW."organization_id"
           AND promotion."requirement_set_id" = NEW."requirement_set_id";
        IF NOT FOUND THEN
            RETURN NEW;
        END IF;
    ELSIF TG_TABLE_NAME = 'requirement_sets' THEN
        SELECT * INTO promotion_row
          FROM "extraction_promotions" promotion
         WHERE promotion."organization_id" = NEW."organization_id"
           AND promotion."requirement_set_id" = NEW."requirement_set_id";
        IF NOT FOUND THEN
            RETURN NEW;
        END IF;
    ELSIF TG_TABLE_NAME = 'extraction_runs' THEN
        IF NEW."state" <> 'PROMOTED' THEN
            RETURN NEW;
        END IF;
        SELECT * INTO promotion_row
          FROM "extraction_promotions" promotion
         WHERE promotion."organization_id" = NEW."organization_id"
           AND promotion."extraction_run_id" = NEW."extraction_run_id";
        IF NOT FOUND THEN
            RAISE EXCEPTION 'PROMOTED extraction run requires exactly one ExtractionPromotion';
        END IF;
    ELSE
        RAISE EXCEPTION 'unexpected extraction lineage seal trigger table %', TG_TABLE_NAME;
    END IF;

    SELECT * INTO run_row
      FROM "extraction_runs" run
     WHERE run."organization_id" = promotion_row."organization_id"
       AND run."extraction_run_id" = promotion_row."extraction_run_id";
    IF NOT FOUND OR run_row."state" <> 'PROMOTED' THEN
        RAISE EXCEPTION 'ExtractionPromotion requires a PROMOTED extraction run at commit';
    END IF;

    SELECT * INTO requirement_set_row
      FROM "requirement_sets" requirement_set
     WHERE requirement_set."organization_id" = promotion_row."organization_id"
       AND requirement_set."requirement_set_id" = promotion_row."requirement_set_id";
    IF NOT FOUND
       OR requirement_set_row."ingestion_origin" <> 'EXTRACTION_PROMOTION'
       OR requirement_set_row."document_revision_id" <> promotion_row."document_revision_id"
       OR run_row."document_revision_id" <> promotion_row."document_revision_id"
       OR requirement_set_row."source_file_sha256" <> run_row."original_source_file_sha256"
       OR requirement_set_row."imported_by_person_id" <> promotion_row."promoted_by_person_id"
    THEN
        RAISE EXCEPTION
            'ExtractionPromotion source provenance, actors, run, requirement set, and document revision must agree';
    END IF;

    SELECT count(*) INTO source_count
      FROM "source_requirements" requirement
     WHERE requirement."organization_id" = promotion_row."organization_id"
       AND requirement."requirement_set_id" = promotion_row."requirement_set_id";
    SELECT count(*) INTO link_count
      FROM "extraction_promotion_links" link
     WHERE link."organization_id" = promotion_row."organization_id"
       AND link."extraction_promotion_id" = promotion_row."extraction_promotion_id";

    IF requirement_set_row."requirement_count" <> source_count THEN
        RAISE EXCEPTION
            'ExtractionPromotion requirement_count must equal committed SourceRequirement rows';
    END IF;

    IF source_count = 0 THEN
        IF promotion_row."empty_attestation_id" IS NULL THEN
            RAISE EXCEPTION
                'empty ExtractionPromotion requires its terminal empty-corpus attestation';
        END IF;
        IF link_count <> 0 THEN
            RAISE EXCEPTION
                'empty ExtractionPromotion must not have candidate lineage links';
        END IF;
        IF EXISTS (
            SELECT 1
              FROM "requirement_candidates" candidate
              LEFT JOIN LATERAL (
                  SELECT disposition."kind"
                    FROM "requirement_candidate_dispositions" disposition
                   WHERE disposition."organization_id" = candidate."organization_id"
                     AND disposition."requirement_candidate_id" = candidate."requirement_candidate_id"
                   ORDER BY
                       disposition."disposed_at" DESC,
                       disposition."requirement_candidate_disposition_id" DESC
                   LIMIT 1
              ) latest ON TRUE
             WHERE candidate."organization_id" = promotion_row."organization_id"
               AND candidate."extraction_run_id" = promotion_row."extraction_run_id"
               AND latest."kind" IS DISTINCT FROM 'REJECT'
        ) THEN
            RAISE EXCEPTION
                'empty ExtractionPromotion requires zero candidates or every latest disposition REJECT';
        END IF;
        RETURN NEW;
    END IF;

    IF promotion_row."empty_attestation_id" IS NOT NULL THEN
        RAISE EXCEPTION
            'nonempty ExtractionPromotion must not reference an empty-corpus attestation';
    END IF;
    IF link_count <> source_count THEN
        RAISE EXCEPTION
            'nonempty ExtractionPromotion requires exactly one lineage link per SourceRequirement';
    END IF;
    IF EXISTS (
        SELECT 1
          FROM "source_requirements" requirement
          LEFT JOIN "extraction_promotion_links" link
            ON link."organization_id" = requirement."organization_id"
           AND link."extraction_promotion_id" = promotion_row."extraction_promotion_id"
           AND link."source_requirement_id" = requirement."source_requirement_id"
         WHERE requirement."organization_id" = promotion_row."organization_id"
           AND requirement."requirement_set_id" = promotion_row."requirement_set_id"
           AND link."extraction_promotion_link_id" IS NULL
    ) THEN
        RAISE EXCEPTION
            'nonempty ExtractionPromotion has a SourceRequirement without lineage';
    END IF;
    IF EXISTS (
        SELECT 1
          FROM "requirement_candidates" candidate
          LEFT JOIN LATERAL (
              SELECT disposition."requirement_candidate_disposition_id"
                FROM "requirement_candidate_dispositions" disposition
               WHERE disposition."organization_id" = candidate."organization_id"
                 AND disposition."requirement_candidate_id" = candidate."requirement_candidate_id"
               ORDER BY
                   disposition."disposed_at" DESC,
                   disposition."requirement_candidate_disposition_id" DESC
               LIMIT 1
          ) latest ON TRUE
         WHERE candidate."organization_id" = promotion_row."organization_id"
           AND candidate."extraction_run_id" = promotion_row."extraction_run_id"
           AND latest."requirement_candidate_disposition_id" IS NULL
    ) THEN
        RAISE EXCEPTION
            'ExtractionPromotion cannot leave a candidate unresolved';
    END IF;
    IF EXISTS (
        SELECT 1
          FROM "requirement_candidates" candidate
          JOIN LATERAL (
              SELECT
                  disposition."requirement_candidate_disposition_id",
                  disposition."kind"
                FROM "requirement_candidate_dispositions" disposition
               WHERE disposition."organization_id" = candidate."organization_id"
                 AND disposition."requirement_candidate_id" = candidate."requirement_candidate_id"
               ORDER BY
                   disposition."disposed_at" DESC,
                   disposition."requirement_candidate_disposition_id" DESC
               LIMIT 1
          ) latest ON TRUE
         WHERE candidate."organization_id" = promotion_row."organization_id"
           AND candidate."extraction_run_id" = promotion_row."extraction_run_id"
           AND latest."kind" IN ('ACCEPT', 'EDIT')
           AND NOT EXISTS (
               SELECT 1
                 FROM "extraction_promotion_links" link
                WHERE link."organization_id" = promotion_row."organization_id"
                  AND link."extraction_promotion_id" = promotion_row."extraction_promotion_id"
                  AND link."requirement_candidate_id" = candidate."requirement_candidate_id"
                  AND link."requirement_candidate_disposition_id" =
                      latest."requirement_candidate_disposition_id"
           )
    ) THEN
        RAISE EXCEPTION
            'ExtractionPromotion must link every latest ACCEPT or EDIT disposition';
    END IF;
    IF EXISTS (
        SELECT 1
          FROM "extraction_promotion_links" link
          LEFT JOIN LATERAL (
              SELECT
                  disposition."requirement_candidate_disposition_id",
                  disposition."kind"
                FROM "requirement_candidate_dispositions" disposition
               WHERE disposition."organization_id" = link."organization_id"
                 AND disposition."requirement_candidate_id" = link."requirement_candidate_id"
               ORDER BY
                   disposition."disposed_at" DESC,
                   disposition."requirement_candidate_disposition_id" DESC
               LIMIT 1
          ) latest ON TRUE
         WHERE link."organization_id" = promotion_row."organization_id"
           AND link."extraction_promotion_id" = promotion_row."extraction_promotion_id"
           AND (
               latest."requirement_candidate_disposition_id"
                   IS DISTINCT FROM link."requirement_candidate_disposition_id"
               OR latest."kind" NOT IN ('ACCEPT', 'EDIT')
           )
    ) THEN
        RAISE EXCEPTION
            'ExtractionPromotion lineage must reference each candidate''s exact latest ACCEPT or EDIT disposition';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER extraction_promotions_lineage_seal
    AFTER INSERT ON "extraction_promotions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_lineage_seal();
CREATE CONSTRAINT TRIGGER extraction_promotion_links_lineage_seal
    AFTER INSERT ON "extraction_promotion_links"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_lineage_seal();
CREATE CONSTRAINT TRIGGER source_requirements_extraction_lineage_seal
    AFTER INSERT ON "source_requirements"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_lineage_seal();
CREATE CONSTRAINT TRIGGER requirement_sets_extraction_lineage_seal
    AFTER INSERT OR UPDATE ON "requirement_sets"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_lineage_seal();
CREATE CONSTRAINT TRIGGER extraction_runs_lineage_seal
    AFTER UPDATE ON "extraction_runs"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_extraction_promotion_lineage_seal();
