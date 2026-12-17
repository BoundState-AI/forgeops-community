-- D-0055 Phase 2C: immutable session freeze and four retained outputs.
--
-- A freeze is a transactionally complete snapshot.  The live session becomes
-- FROZEN only after the snapshot and exactly four artifact rows exist, so a
-- raw writer cannot manufacture a green status without the retained bytes.

CREATE TYPE "adjudication_freeze_artifact_kind" AS ENUM (
    'CONTRACT_DISPOSITION',
    'READINESS_ROADMAP',
    'IMPLEMENTATION_GUIDE',
    'RECONCILIATION_REPORT'
);

CREATE TABLE "adjudication_freezes" (
    "adjudication_freeze_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "snapshot" BYTEA NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_freezes_pkey" PRIMARY KEY ("adjudication_freeze_id"),
    CONSTRAINT "adjudication_freezes_snapshot_nonempty" CHECK (octet_length("snapshot") > 0),
    CONSTRAINT "adjudication_freezes_snapshot_sha256_format" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE "adjudication_freeze_artifacts" (
    "adjudication_freeze_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "adjudication_freeze_id" UUID NOT NULL,
    "kind" "adjudication_freeze_artifact_kind" NOT NULL,
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_freeze_artifacts_pkey" PRIMARY KEY ("adjudication_freeze_artifact_id"),
    CONSTRAINT "adjudication_freeze_artifacts_content_nonempty" CHECK (octet_length("content") > 0),
    CONSTRAINT "adjudication_freeze_artifacts_content_sha256_format" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "adjudication_freeze_artifacts_renderer_nonempty" CHECK (btrim("renderer_version") <> '')
);

CREATE UNIQUE INDEX "adjudication_freezes_org_id_key"
    ON "adjudication_freezes" ("organization_id", "adjudication_freeze_id");
CREATE UNIQUE INDEX "adjudication_freezes_one_per_session_key"
    ON "adjudication_freezes" ("organization_id", "adjudication_session_id");
CREATE UNIQUE INDEX "adjudication_freeze_artifacts_org_id_key"
    ON "adjudication_freeze_artifacts" ("organization_id", "adjudication_freeze_artifact_id");
CREATE UNIQUE INDEX "adjudication_freeze_artifacts_one_per_kind_key"
    ON "adjudication_freeze_artifacts" (
        "organization_id", "adjudication_freeze_id", "kind"
    );
CREATE INDEX "adjudication_freeze_artifacts_org_session_created_idx"
    ON "adjudication_freeze_artifacts" (
        "organization_id", "adjudication_session_id", "created_at"
    );

ALTER TABLE "adjudication_freezes"
    ADD CONSTRAINT "adjudication_freezes_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_freezes"
    ADD CONSTRAINT "adjudication_freezes_session_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_freezes"
    ADD CONSTRAINT "adjudication_freezes_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" (
        "organization_id", "person_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_freezes"
    ADD CONSTRAINT "adjudication_freezes_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "adjudication_freeze_artifacts"
    ADD CONSTRAINT "adjudication_freeze_artifacts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_freeze_artifacts"
    ADD CONSTRAINT "adjudication_freeze_artifacts_freeze_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_freeze_id")
    REFERENCES "adjudication_freezes" ("organization_id", "adjudication_freeze_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 1 treated the session as immutable.  Phase 2C permits one audited
-- IN_REVIEW -> FROZEN transition while retaining every baseline selector.
DROP TRIGGER IF EXISTS adjudication_sessions_immutable ON "adjudication_sessions";

CREATE FUNCTION forgeops_adjudication_session_freeze_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'adjudication_sessions is immutable and cannot be deleted';
    END IF;

    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
        OR NEW."program_id" IS DISTINCT FROM OLD."program_id"
        OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
        OR NEW."requirement_set_id" IS DISTINCT FROM OLD."requirement_set_id"
        OR NEW."source_document_revision_id" IS DISTINCT FROM OLD."source_document_revision_id"
        OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
        OR NEW."engagement_pack_revision_id" IS DISTINCT FROM OLD."engagement_pack_revision_id"
        OR NEW."tailoring_scheme_id" IS DISTINCT FROM OLD."tailoring_scheme_id"
        OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
        OR NEW."created_session_id" IS DISTINCT FROM OLD."created_session_id"
        OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
        OR NEW."superseded_at" IS DISTINCT FROM OLD."superseded_at"
    THEN
        RAISE EXCEPTION 'An adjudication session retains its immutable baseline identity';
    END IF;

    IF OLD."state" <> 'IN_REVIEW' OR NEW."state" <> 'FROZEN'
        OR NEW."frozen_by_person_id" IS NULL
        OR NEW."frozen_at" IS NULL
    THEN
        RAISE EXCEPTION 'An adjudication session may move only IN_REVIEW -> FROZEN with human attribution';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "adjudication_freezes" frozen_snapshot
         WHERE frozen_snapshot."organization_id" = NEW."organization_id"
           AND frozen_snapshot."adjudication_session_id" = NEW."adjudication_session_id"
    )
    THEN
        RAISE EXCEPTION 'A session cannot become FROZEN without an immutable freeze snapshot';
    END IF;

    NEW."updated_at" := CURRENT_TIMESTAMP;
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_sessions_freeze_transition
    BEFORE UPDATE OR DELETE ON "adjudication_sessions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_session_freeze_transition();

CREATE FUNCTION forgeops_adjudication_freeze_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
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
        OR session_row."state" <> 'IN_REVIEW'
        OR forgeops_assistant_contains_transport_secret(convert_from(NEW."snapshot", 'UTF8'))
    THEN
        RAISE EXCEPTION 'A freeze must target an in-review tenant/project session without transport secrets';
    END IF;

    -- This cast also rejects arbitrary binary data: a freeze snapshot is a
    -- canonical JSON document, not a renderer-specific opaque blob.
    PERFORM convert_from(NEW."snapshot", 'UTF8')::JSONB;
    IF encode(digest(NEW."snapshot", 'sha256'), 'hex') IS DISTINCT FROM NEW."snapshot_sha256" THEN
        RAISE EXCEPTION 'Freeze snapshot SHA-256 does not match its retained bytes';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_freezes_shape
    BEFORE INSERT ON "adjudication_freezes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_freeze_shape();
CREATE TRIGGER adjudication_freezes_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_freezes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_freezes_no_truncate
    BEFORE TRUNCATE ON "adjudication_freezes"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_freezes_capture_transaction_id
    BEFORE INSERT ON "adjudication_freezes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

CREATE FUNCTION forgeops_adjudication_freeze_artifact_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    freeze_row "adjudication_freezes"%ROWTYPE;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO freeze_row
      FROM "adjudication_freezes"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_freeze_id" = NEW."adjudication_freeze_id";
    IF NOT FOUND
        OR NEW."project_id" IS DISTINCT FROM freeze_row."project_id"
        OR NEW."adjudication_session_id" IS DISTINCT FROM freeze_row."adjudication_session_id"
        OR forgeops_assistant_contains_transport_secret(convert_from(NEW."content", 'UTF8'))
    THEN
        RAISE EXCEPTION 'A freeze artifact must match its immutable tenant/session freeze';
    END IF;

    IF encode(digest(NEW."content", 'sha256'), 'hex') IS DISTINCT FROM NEW."content_sha256" THEN
        RAISE EXCEPTION 'Freeze artifact SHA-256 does not match its retained bytes';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_freeze_artifacts_shape
    BEFORE INSERT ON "adjudication_freeze_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_freeze_artifact_shape();
CREATE TRIGGER adjudication_freeze_artifacts_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_freeze_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_freeze_artifacts_no_truncate
    BEFORE TRUNCATE ON "adjudication_freeze_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_freeze_artifacts_capture_transaction_id
    BEFORE INSERT ON "adjudication_freeze_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

-- Artifact cardinality is checked at commit, after the four rows are inserted.
CREATE FUNCTION forgeops_adjudication_freeze_has_four_artifacts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    artifact_count INTEGER;
BEGIN
    SELECT count(*) INTO artifact_count
      FROM "adjudication_freeze_artifacts"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_freeze_id" = NEW."adjudication_freeze_id";
    IF artifact_count <> 4 THEN
        RAISE EXCEPTION 'An adjudication freeze requires exactly four immutable artifacts';
    END IF;
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER adjudication_freezes_require_four_artifacts
    AFTER INSERT ON "adjudication_freezes"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_freeze_has_four_artifacts();

CREATE FUNCTION forgeops_adjudication_freeze_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO "activity_events" (
        "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
        "actor_session_id", "action", "object_type", "object_id", "correlation_id",
        "summary", "details"
    ) VALUES (
        gen_random_uuid(), NEW."organization_id", NEW."created_at", NEW."created_by_person_id",
        NEW."created_session_id", 'adjudication.session.freeze.snapshot.created',
        'AdjudicationFreeze', NEW."adjudication_freeze_id", ('db:' || NEW."transaction_id")::VARCHAR(64),
        'Captured the canonical immutable adjudication session freeze snapshot.',
        jsonb_build_object(
            'adjudicationSessionId', NEW."adjudication_session_id",
            'snapshotSha256', NEW."snapshot_sha256"
        )
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_freezes_activity_event
    AFTER INSERT ON "adjudication_freezes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_freeze_activity_event();

CREATE FUNCTION forgeops_adjudication_freeze_artifact_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    freeze_row "adjudication_freezes"%ROWTYPE;
BEGIN
    SELECT * INTO freeze_row
      FROM "adjudication_freezes"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_freeze_id" = NEW."adjudication_freeze_id";

    INSERT INTO "activity_events" (
        "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
        "actor_session_id", "action", "object_type", "object_id", "correlation_id",
        "summary", "details"
    ) VALUES (
        gen_random_uuid(), NEW."organization_id", NEW."created_at", freeze_row."created_by_person_id",
        freeze_row."created_session_id", 'adjudication.session.freeze.artifact.created',
        'AdjudicationFreezeArtifact', NEW."adjudication_freeze_artifact_id",
        ('db:' || NEW."transaction_id")::VARCHAR(64),
        'Captured one immutable adjudication freeze artifact.',
        jsonb_build_object(
            'adjudicationSessionId', NEW."adjudication_session_id",
            'adjudicationFreezeId', NEW."adjudication_freeze_id",
            'kind', NEW."kind",
            'contentSha256', NEW."content_sha256",
            'rendererVersion', NEW."renderer_version"
        )
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_freeze_artifacts_activity_event
    AFTER INSERT ON "adjudication_freeze_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_freeze_artifact_activity_event();

CREATE FUNCTION forgeops_adjudication_session_frozen_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD."state" = 'IN_REVIEW' AND NEW."state" = 'FROZEN' THEN
        INSERT INTO "activity_events" (
            "activity_event_id", "organization_id", "occurred_at", "actor_person_id",
            "actor_session_id", "action", "object_type", "object_id", "correlation_id",
            "summary", "details"
        ) VALUES (
            gen_random_uuid(), NEW."organization_id", NEW."frozen_at", NEW."frozen_by_person_id",
            NULL, 'adjudication.session.frozen', 'AdjudicationSession',
            NEW."adjudication_session_id", ('db:' || NEW."transaction_id")::VARCHAR(64),
            'Froze a complete adjudication session after its four artifacts were retained.',
            jsonb_build_object('adjudicationSessionId', NEW."adjudication_session_id")
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_sessions_frozen_activity_event
    AFTER UPDATE ON "adjudication_sessions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_session_frozen_activity_event();
