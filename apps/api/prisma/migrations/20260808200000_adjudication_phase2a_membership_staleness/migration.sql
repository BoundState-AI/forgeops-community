-- D-0055 Phase 2A: multi-requirement membership and claim staleness.
--
-- This slice is additive.  The Phase 1 parent selector remains in place for
-- compatibility, while new membership/dependency records make scope and
-- claim lineage explicit without rewriting legacy tailoring authority.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "adjudication_dependency_kind" AS ENUM (
    'REQUIREMENT_JUDGMENT',
    'ACTION_RECORD'
);

CREATE TYPE "adjudication_staleness_resolution_kind" AS ENUM (
    'REVIEWED',
    'REACCEPTED',
    'RETIRED'
);

CREATE TABLE "adjudication_session_requirements" (
    "adjudication_session_requirement_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_document_revision_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "engagement_pack_revision_id" UUID NOT NULL,
    "baseline_sha256" CHAR(64) NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_session_requirements_pkey"
        PRIMARY KEY ("adjudication_session_requirement_id"),
    CONSTRAINT "adjudication_session_requirements_ordinal_positive"
        CHECK ("ordinal" > 0),
    CONSTRAINT "adjudication_session_requirements_baseline_sha256_format"
        CHECK ("baseline_sha256" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE "adjudication_claim_dependencies" (
    "adjudication_claim_dependency_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "session_claim_id" UUID NOT NULL,
    "dependency_kind" "adjudication_dependency_kind" NOT NULL,
    "requirement_judgment_id" UUID,
    "action_record_id" UUID,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_claim_dependencies_pkey"
        PRIMARY KEY ("adjudication_claim_dependency_id"),
    CONSTRAINT "adjudication_claim_dependencies_one_dependent"
        CHECK (
            ("dependency_kind" = 'REQUIREMENT_JUDGMENT'
                AND "requirement_judgment_id" IS NOT NULL
                AND "action_record_id" IS NULL)
            OR ("dependency_kind" = 'ACTION_RECORD'
                AND "requirement_judgment_id" IS NULL
                AND "action_record_id" IS NOT NULL)
        )
);

CREATE TABLE "adjudication_staleness_flags" (
    "adjudication_staleness_flag_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "dependency_id" UUID NOT NULL,
    "superseded_claim_id" UUID NOT NULL,
    "successor_claim_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_staleness_flags_pkey"
        PRIMARY KEY ("adjudication_staleness_flag_id"),
    CONSTRAINT "adjudication_staleness_flags_not_self_successor"
        CHECK ("superseded_claim_id" <> "successor_claim_id")
);

CREATE TABLE "adjudication_staleness_resolutions" (
    "adjudication_staleness_resolution_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "staleness_flag_id" UUID NOT NULL,
    "resolution_kind" "adjudication_staleness_resolution_kind" NOT NULL,
    "rationale" TEXT NOT NULL,
    "resolved_by_person_id" UUID NOT NULL,
    "resolved_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_staleness_resolutions_pkey"
        PRIMARY KEY ("adjudication_staleness_resolution_id"),
    CONSTRAINT "adjudication_staleness_resolutions_rationale_nonempty"
        CHECK (btrim("rationale") <> '')
);

CREATE UNIQUE INDEX "session_requirements_org_id_key"
    ON "adjudication_session_requirements" ("organization_id", "adjudication_session_requirement_id");
CREATE UNIQUE INDEX "session_requirements_org_session_requirement_key"
    ON "adjudication_session_requirements" (
        "organization_id", "adjudication_session_id", "source_requirement_id"
    );
CREATE UNIQUE INDEX "session_requirements_org_session_ordinal_key"
    ON "adjudication_session_requirements" (
        "organization_id", "adjudication_session_id", "ordinal"
    );
CREATE UNIQUE INDEX "session_requirements_org_project_requirement_session_key"
    ON "adjudication_session_requirements" (
        "organization_id", "project_id", "source_requirement_id", "adjudication_session_id"
    );
CREATE INDEX "session_requirements_org_project_session_ordinal_idx"
    ON "adjudication_session_requirements" (
        "organization_id", "project_id", "adjudication_session_id", "ordinal"
    );

CREATE UNIQUE INDEX "claim_dependencies_org_id_key"
    ON "adjudication_claim_dependencies" ("organization_id", "adjudication_claim_dependency_id");
CREATE UNIQUE INDEX "claim_dependencies_one_judgment_edge"
    ON "adjudication_claim_dependencies" (
        "organization_id", "requirement_judgment_id", "session_claim_id"
    ) WHERE "dependency_kind" = 'REQUIREMENT_JUDGMENT';
CREATE UNIQUE INDEX "claim_dependencies_one_action_edge"
    ON "adjudication_claim_dependencies" (
        "organization_id", "action_record_id", "session_claim_id"
    ) WHERE "dependency_kind" = 'ACTION_RECORD';
CREATE INDEX "claim_dependencies_org_session_requirement_idx"
    ON "adjudication_claim_dependencies" (
        "organization_id", "adjudication_session_id", "source_requirement_id"
    );
CREATE INDEX "claim_dependencies_org_claim_idx"
    ON "adjudication_claim_dependencies" ("organization_id", "session_claim_id");

CREATE UNIQUE INDEX "staleness_flags_org_id_key"
    ON "adjudication_staleness_flags" ("organization_id", "adjudication_staleness_flag_id");
CREATE UNIQUE INDEX "staleness_flags_org_dependency_claim_pair_key"
    ON "adjudication_staleness_flags" (
        "organization_id", "dependency_id", "superseded_claim_id", "successor_claim_id"
    );
CREATE INDEX "staleness_flags_org_session_requirement_opened_idx"
    ON "adjudication_staleness_flags" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "opened_at"
    );

CREATE UNIQUE INDEX "staleness_resolutions_org_id_key"
    ON "adjudication_staleness_resolutions" (
        "organization_id", "adjudication_staleness_resolution_id"
    );
CREATE UNIQUE INDEX "staleness_resolutions_one_per_flag_key"
    ON "adjudication_staleness_resolutions" ("organization_id", "staleness_flag_id");
CREATE INDEX "staleness_resolutions_org_session_requirement_created_idx"
    ON "adjudication_staleness_resolutions" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "created_at"
    );

-- The Phase 1 session parent remains the source of truth for the historical
-- selector.  This is the only migration backfill: legacy tailoring rows are
-- intentionally untouched.
INSERT INTO "adjudication_session_requirements" (
    "adjudication_session_requirement_id", "organization_id", "project_id",
    "adjudication_session_id", "ordinal", "requirement_set_id",
    "source_document_revision_id", "source_requirement_id",
    "engagement_pack_revision_id", "baseline_sha256", "created_by_person_id",
    "created_session_id", "created_at"
)
SELECT
    gen_random_uuid(),
    session."organization_id",
    session."project_id",
    session."adjudication_session_id",
    1,
    session."requirement_set_id",
    session."source_document_revision_id",
    session."source_requirement_id",
    session."engagement_pack_revision_id",
    encode(digest(convert_to(
        concat_ws('|', session."organization_id"::text, session."project_id"::text,
            session."adjudication_session_id"::text, 1::text,
            session."requirement_set_id"::text, session."source_document_revision_id"::text,
            session."source_requirement_id"::text, session."engagement_pack_revision_id"::text),
        'UTF8'), 'sha256'), 'hex'),
    session."created_by_person_id",
    session."created_session_id",
    session."created_at"
FROM "adjudication_sessions" session
WHERE NOT EXISTS (
    SELECT 1 FROM "adjudication_session_requirements" member
     WHERE member."organization_id" = session."organization_id"
       AND member."adjudication_session_id" = session."adjudication_session_id"
       AND member."source_requirement_id" = session."source_requirement_id"
);

ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_session_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_source_requirement_id_fkey"
    FOREIGN KEY (
        "organization_id", "requirement_set_id", "source_document_revision_id", "source_requirement_id"
    ) REFERENCES "source_requirements" (
        "organization_id", "requirement_set_id", "document_revision_id", "source_requirement_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_pack_revision_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "requirement_set_id", "source_document_revision_id",
        "engagement_pack_revision_id"
    ) REFERENCES "engagement_pack_revisions" (
        "organization_id", "project_id", "requirement_set_id", "source_document_revision_id",
        "engagement_pack_revision_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" (
        "organization_id", "person_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_session_requirements"
    ADD CONSTRAINT "session_requirements_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_session_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_claim_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "session_claim_id")
    REFERENCES "session_claims" (
        "organization_id", "adjudication_session_id", "session_claim_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_judgment_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_judgment_id")
    REFERENCES "requirement_judgments" ("organization_id", "requirement_judgment_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_action_id_fkey"
    FOREIGN KEY ("organization_id", "action_record_id")
    REFERENCES "action_records" ("organization_id", "action_record_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" (
        "organization_id", "person_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_claim_dependencies"
    ADD CONSTRAINT "claim_dependencies_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "adjudication_staleness_flags"
    ADD CONSTRAINT "staleness_flags_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_flags"
    ADD CONSTRAINT "staleness_flags_dependency_id_fkey"
    FOREIGN KEY ("organization_id", "dependency_id")
    REFERENCES "adjudication_claim_dependencies" (
        "organization_id", "adjudication_claim_dependency_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_flags"
    ADD CONSTRAINT "staleness_flags_superseded_claim_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "superseded_claim_id")
    REFERENCES "session_claims" (
        "organization_id", "adjudication_session_id", "session_claim_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_flags"
    ADD CONSTRAINT "staleness_flags_successor_claim_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "successor_claim_id")
    REFERENCES "session_claims" (
        "organization_id", "adjudication_session_id", "session_claim_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "adjudication_staleness_resolutions"
    ADD CONSTRAINT "staleness_resolutions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_resolutions"
    ADD CONSTRAINT "staleness_resolutions_flag_id_fkey"
    FOREIGN KEY ("organization_id", "staleness_flag_id")
    REFERENCES "adjudication_staleness_flags" (
        "organization_id", "adjudication_staleness_flag_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_resolutions"
    ADD CONSTRAINT "staleness_resolutions_resolved_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "resolved_by_person_id") REFERENCES "people" (
        "organization_id", "person_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_staleness_resolutions"
    ADD CONSTRAINT "staleness_resolutions_resolved_session_id_fkey"
    FOREIGN KEY ("organization_id", "resolved_by_person_id", "resolved_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Parent/session and baseline identity are checked again at the write
-- boundary.  The digest binds all selectors, so a raw writer cannot move a
-- member to another project or silently change the immutable source identity.
CREATE FUNCTION forgeops_adjudication_session_requirement_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    expected_sha TEXT;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id";
    IF NOT FOUND
        OR NEW."project_id" IS DISTINCT FROM session_row."project_id"
        OR NEW."requirement_set_id" IS DISTINCT FROM session_row."requirement_set_id"
        OR NEW."engagement_pack_revision_id" IS DISTINCT FROM session_row."engagement_pack_revision_id"
    THEN
        RAISE EXCEPTION 'Session membership must match its immutable session baseline';
    END IF;

    expected_sha := encode(digest(convert_to(
        concat_ws('|', NEW."organization_id"::text, NEW."project_id"::text,
            NEW."adjudication_session_id"::text, NEW."ordinal"::text,
            NEW."requirement_set_id"::text, NEW."source_document_revision_id"::text,
            NEW."source_requirement_id"::text, NEW."engagement_pack_revision_id"::text),
        'UTF8'), 'sha256'), 'hex');
    IF NEW."baseline_sha256" IS DISTINCT FROM expected_sha THEN
        RAISE EXCEPTION 'Session membership baseline digest does not match its selectors';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_session_requirements_shape
    BEFORE INSERT ON "adjudication_session_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_session_requirement_shape();
CREATE TRIGGER adjudication_session_requirements_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_session_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_session_requirements_no_truncate
    BEFORE TRUNCATE ON "adjudication_session_requirements"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_session_requirements_capture_transaction_id
    BEFORE INSERT ON "adjudication_session_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

CREATE FUNCTION forgeops_adjudication_claim_dependency_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    claim_row "session_claims"%ROWTYPE;
    judgment_row "requirement_judgments"%ROWTYPE;
    action_row "action_records"%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO claim_row
      FROM "session_claims"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "session_claim_id" = NEW."session_claim_id";
    IF NOT FOUND
        OR claim_row."approval_state" <> 'APPROVED'
        OR claim_row."superseded_at" IS NOT NULL
        OR claim_row."project_id" IS DISTINCT FROM NEW."project_id"
        OR (claim_row."source_requirement_id" IS NOT NULL
            AND claim_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id")
    THEN
        RAISE EXCEPTION 'A dependency must point to a current approved same-session claim';
    END IF;

    IF NEW."dependency_kind" = 'REQUIREMENT_JUDGMENT' THEN
        SELECT * INTO judgment_row
          FROM "requirement_judgments"
         WHERE "organization_id" = NEW."organization_id"
           AND "requirement_judgment_id" = NEW."requirement_judgment_id";
        IF NOT FOUND
            OR judgment_row."project_id" IS DISTINCT FROM NEW."project_id"
            OR judgment_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
            OR judgment_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
            OR judgment_row."superseded_at" IS NOT NULL
        THEN
            RAISE EXCEPTION 'A judgment dependency must point to a current same-session judgment';
        END IF;
    ELSE
        SELECT * INTO action_row
          FROM "action_records"
         WHERE "organization_id" = NEW."organization_id"
           AND "action_record_id" = NEW."action_record_id";
        IF NOT FOUND
            OR action_row."project_id" IS DISTINCT FROM NEW."project_id"
            OR action_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
            OR action_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
            OR action_row."superseded_at" IS NOT NULL
        THEN
            RAISE EXCEPTION 'An action dependency must point to a current same-session action';
        END IF;
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_claim_dependencies_shape
    BEFORE INSERT ON "adjudication_claim_dependencies"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_claim_dependency_shape();
CREATE TRIGGER adjudication_claim_dependencies_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_claim_dependencies"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_claim_dependencies_no_truncate
    BEFORE TRUNCATE ON "adjudication_claim_dependencies"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_claim_dependencies_capture_transaction_id
    BEFORE INSERT ON "adjudication_claim_dependencies"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

-- A claim successor creates one durable flag for every current dependent.  A
-- resolution is never inferred from the new claim or from model output.
CREATE FUNCTION forgeops_adjudication_open_claim_staleness()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."supersedes_claim_id" IS NULL THEN
        RETURN NEW;
    END IF;

    INSERT INTO "adjudication_staleness_flags" (
        "adjudication_staleness_flag_id", "organization_id", "project_id",
        "adjudication_session_id", "source_requirement_id", "dependency_id",
        "superseded_claim_id", "successor_claim_id"
    )
    SELECT
        gen_random_uuid(), dependency."organization_id", dependency."project_id",
        dependency."adjudication_session_id", dependency."source_requirement_id",
        dependency."adjudication_claim_dependency_id", NEW."supersedes_claim_id", NEW."session_claim_id"
      FROM "adjudication_claim_dependencies" dependency
      LEFT JOIN "requirement_judgments" judgment
        ON dependency."dependency_kind" = 'REQUIREMENT_JUDGMENT'
       AND judgment."organization_id" = dependency."organization_id"
       AND judgment."requirement_judgment_id" = dependency."requirement_judgment_id"
      LEFT JOIN "action_records" action
        ON dependency."dependency_kind" = 'ACTION_RECORD'
       AND action."organization_id" = dependency."organization_id"
       AND action."action_record_id" = dependency."action_record_id"
     WHERE dependency."organization_id" = NEW."organization_id"
       AND dependency."adjudication_session_id" = NEW."adjudication_session_id"
       AND dependency."session_claim_id" = NEW."supersedes_claim_id"
       AND (
            (dependency."dependency_kind" = 'REQUIREMENT_JUDGMENT'
                AND judgment."superseded_at" IS NULL)
            OR (dependency."dependency_kind" = 'ACTION_RECORD'
                AND action."superseded_at" IS NULL)
       )
    ON CONFLICT (
        "organization_id", "dependency_id", "superseded_claim_id", "successor_claim_id"
    ) DO NOTHING;

    RETURN NEW;
END;
$$;

CREATE TRIGGER session_claims_open_staleness
    AFTER INSERT ON "session_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_open_claim_staleness();

CREATE FUNCTION forgeops_adjudication_staleness_resolution_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    flag_row "adjudication_staleness_flags"%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO flag_row
      FROM "adjudication_staleness_flags"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_staleness_flag_id" = NEW."staleness_flag_id";
    IF NOT FOUND
        OR flag_row."project_id" IS DISTINCT FROM NEW."project_id"
        OR flag_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
        OR flag_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
    THEN
        RAISE EXCEPTION 'Staleness resolution must match its tenant-scoped flag';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_staleness_resolutions_shape
    BEFORE INSERT ON "adjudication_staleness_resolutions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_staleness_resolution_shape();
CREATE TRIGGER adjudication_staleness_resolutions_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_staleness_resolutions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_staleness_resolutions_no_truncate
    BEFORE TRUNCATE ON "adjudication_staleness_resolutions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_staleness_resolutions_capture_transaction_id
    BEFORE INSERT ON "adjudication_staleness_resolutions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

CREATE FUNCTION forgeops_adjudication_staleness_resolution_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO "activity_events" (
        "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
        "actor_session_id", "action", "object_type", "object_id", "correlation_id",
        "summary", "details"
    ) VALUES (
        gen_random_uuid(), NEW."organization_id", NEW."created_at", NEW."resolved_by_person_id",
        NEW."resolved_session_id", 'adjudication.staleness.resolved',
        'AdjudicationStalenessResolution', NEW."adjudication_staleness_resolution_id",
        ('db:' || NEW."transaction_id")::VARCHAR(64),
        'Resolved an adjudication claim-staleness review flag.',
        jsonb_build_object(
            'adjudicationSessionId', NEW."adjudication_session_id",
            'sourceRequirementId', NEW."source_requirement_id",
            'stalenessFlagId', NEW."staleness_flag_id",
            'resolutionKind', NEW."resolution_kind"
        )
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_staleness_resolutions_activity_event
    AFTER INSERT ON "adjudication_staleness_resolutions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_staleness_resolution_activity_event();

CREATE TRIGGER adjudication_staleness_flags_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_staleness_flags"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_staleness_flags_no_truncate
    BEFORE TRUNCATE ON "adjudication_staleness_flags"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_staleness_flags_capture_transaction_id
    BEFORE INSERT ON "adjudication_staleness_flags"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

-- Staleness events are generated by the database because a claim can be
-- superseded by a direct writer.  This preserves same-transaction audit even
-- when the application did not know which dependents existed.
CREATE FUNCTION forgeops_adjudication_staleness_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    claim_actor UUID;
    claim_session UUID;
BEGIN
    SELECT "created_by_person_id", "created_session_id"
      INTO claim_actor, claim_session
      FROM "session_claims"
     WHERE "organization_id" = NEW."organization_id"
       AND "session_claim_id" = NEW."successor_claim_id";

    INSERT INTO "activity_events" (
        "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
        "actor_session_id", "action", "object_type", "object_id", "correlation_id",
        "summary", "details"
    ) VALUES (
        gen_random_uuid(), NEW."organization_id", NEW."opened_at", claim_actor,
        claim_session, 'adjudication.staleness.opened', 'AdjudicationStalenessFlag',
        NEW."adjudication_staleness_flag_id", ('db:' || NEW."transaction_id")::VARCHAR(64),
        'Opened an attributable review flag because a depended-on claim was superseded.',
        jsonb_build_object(
            'adjudicationSessionId', NEW."adjudication_session_id",
            'sourceRequirementId', NEW."source_requirement_id",
            'dependencyId', NEW."dependency_id",
            'supersededClaimId', NEW."superseded_claim_id",
            'successorClaimId', NEW."successor_claim_id"
        )
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_staleness_flags_activity_event
    AFTER INSERT ON "adjudication_staleness_flags"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_staleness_activity_event();

-- A dependency edge itself is attributable and append-only.  Recording its
-- event here also covers raw SQL acceptance paths used by migration tests.
CREATE FUNCTION forgeops_adjudication_dependency_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    action_name TEXT;
    object_type TEXT;
    object_id UUID;
BEGIN
    IF NEW."dependency_kind" = 'REQUIREMENT_JUDGMENT' THEN
        action_name := 'adjudication.judgment.dependency_recorded';
        object_type := 'RequirementJudgment';
        object_id := NEW."requirement_judgment_id";
    ELSE
        action_name := 'adjudication.action.dependency_recorded';
        object_type := 'ActionRecord';
        object_id := NEW."action_record_id";
    END IF;

    INSERT INTO "activity_events" (
        "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
        "actor_session_id", "action", "object_type", "object_id", "correlation_id",
        "summary", "details"
    ) VALUES (
        gen_random_uuid(), NEW."organization_id", NEW."created_at", NEW."created_by_person_id",
        NEW."created_session_id", action_name, object_type, object_id,
        ('db:' || NEW."transaction_id")::VARCHAR(64),
        'Recorded an immutable claim dependency for a current adjudication conclusion.',
        jsonb_build_object(
            'adjudicationSessionId', NEW."adjudication_session_id",
            'sourceRequirementId', NEW."source_requirement_id",
            'dependencyId', NEW."adjudication_claim_dependency_id",
            'sessionClaimId', NEW."session_claim_id",
            'dependencyKind', NEW."dependency_kind"
        )
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_claim_dependencies_activity_event
    AFTER INSERT ON "adjudication_claim_dependencies"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_dependency_activity_event();
