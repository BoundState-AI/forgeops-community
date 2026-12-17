-- T4b hardening: artifacts may only be captured with their frozen revision.
--
-- The trusted application renderer is the only supported boundary that turns
-- a just-materialized MatrixRevision into its exact CSV and XLSX bytes.  Bind
-- each artifact insert to the parent revision's database-stamped capture
-- transaction so a later direct write cannot attach bytes that were rendered
-- from a different state (or were not rendered by that boundary at all).
--
-- This is intentionally forward-only.  MatrixRevision rows captured before
-- T4b without artifacts remain truthful, snapshot-readable history; no
-- backfill or retroactive artifact requirement is introduced here.

CREATE FUNCTION forgeops_matrix_revision_artifact_requires_capture_transaction()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    parent_transaction_id BIGINT;
BEGIN
    SELECT revision."transaction_id"
      INTO parent_transaction_id
      FROM "matrix_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."matrix_revision_id" = NEW."matrix_revision_id";

    IF NOT FOUND
        OR parent_transaction_id IS DISTINCT FROM txid_current()
    THEN
        RAISE EXCEPTION
            'MatrixRevisionArtifact must be inserted in its MatrixRevision capture transaction';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER matrix_revision_artifacts_require_capture_transaction
    BEFORE INSERT ON "matrix_revision_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_artifact_requires_capture_transaction();
