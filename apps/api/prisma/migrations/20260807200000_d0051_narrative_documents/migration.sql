-- D-0051: narrative-document drafts and immutable DOCX artifacts.
--
-- A draft is an editable, human-authored Word deliverable (implementation
-- guide or closure roadmap) layered over exactly one frozen MatrixRevision.
-- It never alters the revision or re-interprets its status.  Every committed
-- draft version has one exact DOCX artifact, so a later download retrieves
-- the bytes that were actually rendered for that version.  This migration
-- deliberately adds no model, assistant, or other AI fields.  Adapted from
-- the retired T4c management-deck guards (D-0046/D-0049) with authored
-- content held as kind-validated JSONB instead of discrete columns.

CREATE TYPE "NarrativeDocumentKind" AS ENUM ('IMPLEMENTATION_GUIDE', 'CLOSURE_ROADMAP');

CREATE TYPE "NarrativeDocumentArtifactFormat" AS ENUM ('DOCX');

CREATE TABLE "narrative_document_drafts" (
    "narrative_document_draft_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "matrix_revision_id" UUID NOT NULL,
    "kind" "NarrativeDocumentKind" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "content" JSONB NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_person_id" UUID NOT NULL,
    "updated_session_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Database-owned correlation for the deferred ActivityEvent guard.
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "narrative_document_drafts_pkey" PRIMARY KEY ("narrative_document_draft_id"),
    CONSTRAINT "narrative_document_drafts_version_positive" CHECK ("version" > 0),
    -- Shape is enforced by the shared Zod contract at the service boundary;
    -- the database still refuses a content document of the wrong kind.
    -- Null-safe: a missing or JSON-null kind must fail, not satisfy, the
    -- check ("kind" is NOT NULL, so the right side never introduces NULL).
    CONSTRAINT "narrative_document_drafts_content_kind_matches" CHECK (
        ("content" ->> 'kind') IS NOT DISTINCT FROM ("kind")::text
    )
);

-- The tenant-carrying UUID key is used by artifacts and authorization paths.
-- One draft of each kind is intentionally allowed per frozen MatrixRevision.
CREATE UNIQUE INDEX "narrative_document_drafts_org_id_draft_id_key"
    ON "narrative_document_drafts" ("organization_id", "narrative_document_draft_id");
CREATE UNIQUE INDEX "narrative_document_drafts_org_matrix_revision_id_kind_key"
    ON "narrative_document_drafts" ("organization_id", "matrix_revision_id", "kind");

ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_matrix_revision_id_fkey"
    FOREIGN KEY ("organization_id", "matrix_revision_id")
    REFERENCES "matrix_revisions" ("organization_id", "matrix_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_updated_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "updated_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
-- T4a provides this tenant- and actor-carrying candidate key on auth_sessions.
ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "narrative_document_drafts"
    ADD CONSTRAINT "narrative_document_drafts_updated_session_id_fkey"
    FOREIGN KEY ("organization_id", "updated_by_person_id", "updated_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "narrative_document_artifacts" (
    "narrative_document_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "narrative_document_draft_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "format" "NarrativeDocumentArtifactFormat" NOT NULL DEFAULT 'DOCX',
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Database-owned correlation binding the artifact to its draft write.
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "narrative_document_artifacts_pkey" PRIMARY KEY ("narrative_document_artifact_id"),
    CONSTRAINT "narrative_document_artifacts_version_positive" CHECK ("version" > 0),
    CONSTRAINT "narrative_document_artifacts_content_sha256_format" CHECK (
        "content_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "narrative_document_artifacts_renderer_version_not_blank" CHECK (
        btrim("renderer_version") <> ''
    )
);

CREATE UNIQUE INDEX "narrative_document_artifacts_org_id_artifact_id_key"
    ON "narrative_document_artifacts" ("organization_id", "narrative_document_artifact_id");
CREATE UNIQUE INDEX "narrative_document_artifacts_org_draft_id_version_key"
    ON "narrative_document_artifacts" (
        "organization_id", "narrative_document_draft_id", "version"
    );

ALTER TABLE "narrative_document_artifacts"
    ADD CONSTRAINT "narrative_document_artifacts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "narrative_document_artifacts"
    ADD CONSTRAINT "narrative_document_artifacts_narrative_document_draft_id_fkey"
    FOREIGN KEY ("organization_id", "narrative_document_draft_id")
    REFERENCES "narrative_document_drafts" ("organization_id", "narrative_document_draft_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- New drafts always start at version one.  An update cannot move a draft to
-- an arbitrary version, change what frozen revision it describes, or rewrite
-- its initial authorship.  Capture the mutable version's time and transaction
-- in PostgreSQL rather than accepting a caller clock or transaction id.
CREATE FUNCTION forgeops_narrative_document_draft_capture_and_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'NarrativeDocumentDraft % cannot be deleted', OLD."narrative_document_draft_id";
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW."version" <> 1 THEN
            RAISE EXCEPTION 'A new NarrativeDocumentDraft must start at version 1';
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

    IF NEW."narrative_document_draft_id" IS DISTINCT FROM OLD."narrative_document_draft_id"
        OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
        OR NEW."matrix_revision_id" IS DISTINCT FROM OLD."matrix_revision_id"
        OR NEW."kind" IS DISTINCT FROM OLD."kind"
        OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
        OR NEW."created_session_id" IS DISTINCT FROM OLD."created_session_id"
        OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    THEN
        RAISE EXCEPTION
            'NarrativeDocumentDraft % identity, frozen revision, kind, and creation provenance are immutable',
            OLD."narrative_document_draft_id";
    END IF;

    IF NEW."version" <> OLD."version" + 1 THEN
        RAISE EXCEPTION
            'NarrativeDocumentDraft % version must increase by exactly one',
            OLD."narrative_document_draft_id";
    END IF;

    NEW."updated_at" := transaction_timestamp();
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER narrative_document_drafts_capture_and_validate
    BEFORE INSERT OR UPDATE OR DELETE ON "narrative_document_drafts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_draft_capture_and_validate();

-- Exact stored artifact bytes, not a regenerated approximation, are the
-- download contract.  T4a installed pgcrypto for its snapshot hash.
CREATE FUNCTION forgeops_narrative_document_artifact_content_hash_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_content_sha256 TEXT;
BEGIN
    IF octet_length(NEW."content") = 0 THEN
        RAISE EXCEPTION 'NarrativeDocumentArtifact content cannot be empty';
    END IF;

    expected_content_sha256 := encode(digest(NEW."content", 'sha256'), 'hex');

    IF NEW."content_sha256" IS DISTINCT FROM expected_content_sha256 THEN
        RAISE EXCEPTION
            'NarrativeDocumentArtifact content SHA-256 must exactly match the stored bytes';
    END IF;

    NEW."created_at" := transaction_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER narrative_document_artifacts_content_hash_validate
    BEFORE INSERT ON "narrative_document_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_artifact_content_hash_validate();

CREATE FUNCTION forgeops_narrative_document_artifact_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        'NarrativeDocumentArtifact % is immutable and cannot be changed or deleted',
        OLD."narrative_document_artifact_id";
END;
$$;

CREATE TRIGGER narrative_document_artifacts_immutable
    BEFORE UPDATE OR DELETE ON "narrative_document_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_artifact_immutable();

CREATE FUNCTION forgeops_narrative_document_drafts_no_truncate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% holds narrative-document history and cannot be truncated', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER narrative_document_drafts_no_truncate
    BEFORE TRUNCATE ON "narrative_document_drafts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_narrative_document_drafts_no_truncate();
CREATE TRIGGER narrative_document_artifacts_no_truncate
    BEFORE TRUNCATE ON "narrative_document_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_narrative_document_drafts_no_truncate();

-- A draft version becomes valid only with exactly one stored DOCX rendered
-- from that same draft state.  The deferred check permits the normal order of
-- update draft, insert immutable artifact, and append ActivityEvent.
CREATE FUNCTION forgeops_narrative_document_draft_requires_docx_artifact()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    artifact_count BIGINT;
BEGIN
    SELECT count(*)
      INTO artifact_count
      FROM "narrative_document_artifacts" artifact
     WHERE artifact."organization_id" = NEW."organization_id"
       AND artifact."narrative_document_draft_id" = NEW."narrative_document_draft_id"
       AND artifact."version" = NEW."version"
       AND artifact."format" = 'DOCX';

    IF artifact_count <> 1 THEN
        RAISE EXCEPTION
            'NarrativeDocumentDraft version % requires exactly one DOCX artifact in the same transaction',
            NEW."version";
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER narrative_document_drafts_require_docx_artifact
    AFTER INSERT OR UPDATE ON "narrative_document_drafts"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_draft_requires_docx_artifact();

-- Narrative authorship remains attributable to its human editor.  An audit row
-- from an earlier transaction, another actor/session, or the wrong draft does
-- not satisfy this database-side guard.
CREATE FUNCTION forgeops_narrative_document_draft_requires_activity_event()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_action TEXT;
    expected_actor_person_id UUID;
    expected_actor_session_id UUID;
BEGIN
    IF TG_OP = 'INSERT' THEN
        expected_action := 'tailoring.narrative_documents.created';
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
    ELSE
        expected_action := 'tailoring.narrative_documents.updated';
        expected_actor_person_id := NEW."updated_by_person_id";
        expected_actor_session_id := NEW."updated_session_id";
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."action" = expected_action
           AND event."object_type" = 'NarrativeDocumentDraft'
           AND event."object_id" = NEW."narrative_document_draft_id"
           AND event."actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND event."actor_session_id" IS NOT DISTINCT FROM expected_actor_session_id
           AND event."transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION
            'NarrativeDocumentDraft requires ActivityEvent % in the same transaction',
            expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER narrative_document_drafts_require_activity_event
    AFTER INSERT OR UPDATE ON "narrative_document_drafts"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_draft_requires_activity_event();

-- Bind each DOCX artifact to the draft version's capture transaction: the
-- immutable artifact must be stored while its draft version commits, never
-- attached by a later direct write to an already-existing version.
CREATE FUNCTION forgeops_narrative_document_artifact_requires_draft_transaction()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    draft_transaction_id BIGINT;
    draft_version INTEGER;
BEGIN
    SELECT draft."transaction_id", draft."version"
      INTO draft_transaction_id, draft_version
      FROM "narrative_document_drafts" draft
     WHERE draft."organization_id" = NEW."organization_id"
       AND draft."narrative_document_draft_id" = NEW."narrative_document_draft_id";

    IF NOT FOUND
        OR draft_version <> NEW."version"
        OR draft_transaction_id IS DISTINCT FROM txid_current()
    THEN
        RAISE EXCEPTION
            'NarrativeDocumentArtifact must be inserted in its matching NarrativeDocumentDraft version capture transaction';
    END IF;

    -- Do not trust a caller to label a transaction.  The database records the
    -- value that it just compared above.
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER narrative_document_artifacts_require_draft_capture_transaction
    BEFORE INSERT ON "narrative_document_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_narrative_document_artifact_requires_draft_transaction();
