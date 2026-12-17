-- T4c: editable management-deck drafts and immutable PPTX artifacts.
--
-- A draft is an editable, human-authored presentation of exactly one frozen
-- MatrixRevision.  It never alters the revision or re-interprets its status.
-- Every committed draft version has one exact PPTX artifact, so a later
-- download retrieves the bytes that were actually rendered for that version.
-- This migration deliberately adds no model, assistant, or other AI fields.

CREATE TYPE "ManagementDeckArtifactFormat" AS ENUM ('PPTX');

CREATE TABLE "management_deck_drafts" (
    "management_deck_draft_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "matrix_revision_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" VARCHAR(200) NOT NULL,
    "executive_summary" TEXT,
    "open_gap_narrative" TEXT,
    "closure_action_narrative" TEXT,
    "notes" TEXT,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_person_id" UUID NOT NULL,
    "updated_session_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Database-owned correlation for the deferred ActivityEvent guard.
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "management_deck_drafts_pkey" PRIMARY KEY ("management_deck_draft_id"),
    CONSTRAINT "management_deck_drafts_version_positive" CHECK ("version" > 0),
    CONSTRAINT "management_deck_drafts_title_not_blank" CHECK (btrim("title") <> ''),
    CONSTRAINT "management_deck_drafts_executive_summary_not_blank" CHECK (
        "executive_summary" IS NULL OR btrim("executive_summary") <> ''
    ),
    CONSTRAINT "management_deck_drafts_open_gap_narrative_not_blank" CHECK (
        "open_gap_narrative" IS NULL OR btrim("open_gap_narrative") <> ''
    ),
    CONSTRAINT "management_deck_drafts_closure_action_narrative_not_blank" CHECK (
        "closure_action_narrative" IS NULL OR btrim("closure_action_narrative") <> ''
    ),
    CONSTRAINT "management_deck_drafts_notes_not_blank" CHECK (
        "notes" IS NULL OR btrim("notes") <> ''
    )
);

-- The tenant-carrying UUID key is used by artifacts and authorization paths.
-- One draft is intentionally allowed for each frozen MatrixRevision.
CREATE UNIQUE INDEX "management_deck_drafts_organization_id_management_deck_draft_id_key"
    ON "management_deck_drafts" ("organization_id", "management_deck_draft_id");
CREATE UNIQUE INDEX "management_deck_drafts_organization_id_matrix_revision_id_key"
    ON "management_deck_drafts" ("organization_id", "matrix_revision_id");

ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_matrix_revision_id_fkey"
    FOREIGN KEY ("organization_id", "matrix_revision_id")
    REFERENCES "matrix_revisions" ("organization_id", "matrix_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_updated_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "updated_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
-- T4a provides this tenant- and actor-carrying candidate key on auth_sessions.
ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "management_deck_drafts"
    ADD CONSTRAINT "management_deck_drafts_updated_session_id_fkey"
    FOREIGN KEY ("organization_id", "updated_by_person_id", "updated_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "management_deck_artifacts" (
    "management_deck_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "management_deck_draft_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "format" "ManagementDeckArtifactFormat" NOT NULL DEFAULT 'PPTX',
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "management_deck_artifacts_pkey" PRIMARY KEY ("management_deck_artifact_id"),
    CONSTRAINT "management_deck_artifacts_version_positive" CHECK ("version" > 0),
    CONSTRAINT "management_deck_artifacts_content_sha256_format" CHECK (
        "content_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "management_deck_artifacts_renderer_version_not_blank" CHECK (
        btrim("renderer_version") <> ''
    )
);

CREATE UNIQUE INDEX "management_deck_artifacts_organization_id_management_deck_artifact_id_key"
    ON "management_deck_artifacts" ("organization_id", "management_deck_artifact_id");
CREATE UNIQUE INDEX "management_deck_artifacts_organization_id_draft_id_version_key"
    ON "management_deck_artifacts" (
        "organization_id", "management_deck_draft_id", "version"
    );

ALTER TABLE "management_deck_artifacts"
    ADD CONSTRAINT "management_deck_artifacts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "management_deck_artifacts"
    ADD CONSTRAINT "management_deck_artifacts_management_deck_draft_id_fkey"
    FOREIGN KEY ("organization_id", "management_deck_draft_id")
    REFERENCES "management_deck_drafts" ("organization_id", "management_deck_draft_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- New drafts always start at version one.  An update cannot move a draft to
-- an arbitrary version, change what frozen revision it describes, or rewrite
-- its initial authorship.  Capture the mutable version's time and transaction
-- in PostgreSQL rather than accepting a caller clock or transaction id.
CREATE FUNCTION forgeops_management_deck_draft_capture_and_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'ManagementDeckDraft % cannot be deleted', OLD."management_deck_draft_id";
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW."version" <> 1 THEN
            RAISE EXCEPTION 'A new ManagementDeckDraft must start at version 1';
        END IF;

        -- Creation is also the first update state.  Do not allow a direct
        -- writer to claim it was last edited by another actor/session.
        NEW."updated_by_person_id" := NEW."created_by_person_id";
        NEW."updated_session_id" := NEW."created_session_id";
        NEW."created_at" := transaction_timestamp();
        NEW."updated_at" := NEW."created_at";
        NEW."transaction_id" := txid_current();
        RETURN NEW;
    END IF;

    IF NEW."management_deck_draft_id" IS DISTINCT FROM OLD."management_deck_draft_id"
        OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
        OR NEW."matrix_revision_id" IS DISTINCT FROM OLD."matrix_revision_id"
        OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
        OR NEW."created_session_id" IS DISTINCT FROM OLD."created_session_id"
        OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    THEN
        RAISE EXCEPTION
            'ManagementDeckDraft % identity, frozen revision, and creation provenance are immutable',
            OLD."management_deck_draft_id";
    END IF;

    IF NEW."version" <> OLD."version" + 1 THEN
        RAISE EXCEPTION
            'ManagementDeckDraft % version must increase by exactly one',
            OLD."management_deck_draft_id";
    END IF;

    NEW."updated_at" := transaction_timestamp();
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER management_deck_drafts_capture_and_validate
    BEFORE INSERT OR UPDATE OR DELETE ON "management_deck_drafts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_draft_capture_and_validate();

-- Exact stored artifact bytes, not a regenerated approximation, are the
-- download contract.  T4a installed pgcrypto for its snapshot hash.
CREATE FUNCTION forgeops_management_deck_artifact_content_hash_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_content_sha256 TEXT;
BEGIN
    IF octet_length(NEW."content") = 0 THEN
        RAISE EXCEPTION 'ManagementDeckArtifact content cannot be empty';
    END IF;

    expected_content_sha256 := encode(digest(NEW."content", 'sha256'), 'hex');

    IF NEW."content_sha256" IS DISTINCT FROM expected_content_sha256 THEN
        RAISE EXCEPTION
            'ManagementDeckArtifact content SHA-256 must exactly match the stored bytes';
    END IF;

    NEW."created_at" := transaction_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER management_deck_artifacts_content_hash_validate
    BEFORE INSERT ON "management_deck_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_artifact_content_hash_validate();

CREATE FUNCTION forgeops_management_deck_artifact_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        'ManagementDeckArtifact % is immutable and cannot be changed or deleted',
        OLD."management_deck_artifact_id";
END;
$$;

CREATE TRIGGER management_deck_artifacts_immutable
    BEFORE UPDATE OR DELETE ON "management_deck_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_artifact_immutable();

CREATE FUNCTION forgeops_management_deck_drafts_no_truncate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% holds management-deck history and cannot be truncated', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER management_deck_drafts_no_truncate
    BEFORE TRUNCATE ON "management_deck_drafts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_management_deck_drafts_no_truncate();
CREATE TRIGGER management_deck_artifacts_no_truncate
    BEFORE TRUNCATE ON "management_deck_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_management_deck_drafts_no_truncate();

-- A draft version becomes valid only with exactly one stored PPTX rendered
-- from that same draft state.  The deferred check permits the normal order of
-- update draft, insert immutable artifact, and append ActivityEvent.
CREATE FUNCTION forgeops_management_deck_draft_requires_pptx_artifact()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    artifact_count BIGINT;
BEGIN
    SELECT count(*)
      INTO artifact_count
      FROM "management_deck_artifacts" artifact
     WHERE artifact."organization_id" = NEW."organization_id"
       AND artifact."management_deck_draft_id" = NEW."management_deck_draft_id"
       AND artifact."version" = NEW."version"
       AND artifact."format" = 'PPTX';

    IF artifact_count <> 1 THEN
        RAISE EXCEPTION
            'ManagementDeckDraft version % requires exactly one PPTX artifact in the same transaction',
            NEW."version";
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER management_deck_drafts_require_pptx_artifact
    AFTER INSERT OR UPDATE ON "management_deck_drafts"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_draft_requires_pptx_artifact();

-- Deck communication remains attributable to its human editor.  An audit row
-- from an earlier transaction, another actor/session, or the wrong draft does
-- not satisfy this database-side guard.
CREATE FUNCTION forgeops_management_deck_draft_requires_activity_event()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_action TEXT;
    expected_actor_person_id UUID;
    expected_actor_session_id UUID;
BEGIN
    IF TG_OP = 'INSERT' THEN
        expected_action := 'tailoring.management_decks.created';
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
    ELSE
        expected_action := 'tailoring.management_decks.updated';
        expected_actor_person_id := NEW."updated_by_person_id";
        expected_actor_session_id := NEW."updated_session_id";
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."action" = expected_action
           AND event."object_type" = 'ManagementDeckDraft'
           AND event."object_id" = NEW."management_deck_draft_id"
           AND event."actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND event."actor_session_id" IS NOT DISTINCT FROM expected_actor_session_id
           AND event."transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION
            'ManagementDeckDraft requires ActivityEvent % in the same transaction',
            expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER management_deck_drafts_require_activity_event
    AFTER INSERT OR UPDATE ON "management_deck_drafts"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_draft_requires_activity_event();
