-- T4c hardening: bind each PPTX artifact to the draft version's capture transaction.
--
-- The SHA-256 trigger proves a row's digest names its exact BYTEA content.
-- This companion guard proves that the immutable PPTX was stored while the
-- corresponding draft version was committed, not attached by a later direct
-- write to an already-existing version.

ALTER TABLE "management_deck_artifacts"
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();

CREATE FUNCTION forgeops_management_deck_artifact_requires_draft_transaction()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    draft_transaction_id BIGINT;
    draft_version INTEGER;
BEGIN
    SELECT draft."transaction_id", draft."version"
      INTO draft_transaction_id, draft_version
      FROM "management_deck_drafts" draft
     WHERE draft."organization_id" = NEW."organization_id"
       AND draft."management_deck_draft_id" = NEW."management_deck_draft_id";

    IF NOT FOUND
        OR draft_version <> NEW."version"
        OR draft_transaction_id IS DISTINCT FROM txid_current()
    THEN
        RAISE EXCEPTION
            'ManagementDeckArtifact must be inserted in its matching ManagementDeckDraft version capture transaction';
    END IF;

    -- Do not trust a caller to label a transaction.  The database records the
    -- value that it just compared above.
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER management_deck_artifacts_require_draft_capture_transaction
    BEFORE INSERT ON "management_deck_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_management_deck_artifact_requires_draft_transaction();
