-- D-0049: the management-deck deliverable is removed from the product. Deck
-- drafts and their PPTX artifacts are demo-phase synthetic data with no
-- retention requirement, so the feature's tables, triggers, functions, and
-- enum are dropped wholesale. Matrix-revision artifacts gain the DOCX
-- non-compliance closure report as a third capture-time format.

DROP TABLE "management_deck_artifacts";
DROP TABLE "management_deck_drafts";

DROP FUNCTION forgeops_management_deck_draft_capture_and_validate();
DROP FUNCTION forgeops_management_deck_artifact_content_hash_validate();
DROP FUNCTION forgeops_management_deck_artifact_immutable();
DROP FUNCTION forgeops_management_deck_drafts_no_truncate();
DROP FUNCTION forgeops_management_deck_draft_requires_pptx_artifact();
DROP FUNCTION forgeops_management_deck_draft_requires_activity_event();
DROP FUNCTION forgeops_management_deck_artifact_requires_draft_transaction();

DROP TYPE "ManagementDeckArtifactFormat";

ALTER TYPE "MatrixRevisionArtifactFormat" ADD VALUE 'DOCX';

-- The freeze-completeness rule now demands the closure-report DOCX beside the
-- CSV and XLSX. Replaces the T4b two-artifact check; the deferred trigger on
-- "matrix_revisions" continues to execute this function unchanged.
CREATE OR REPLACE FUNCTION forgeops_matrix_revision_requires_exact_export_artifacts()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    artifact_count BIGINT;
    csv_artifact_count BIGINT;
    xlsx_artifact_count BIGINT;
    docx_artifact_count BIGINT;
BEGIN
    SELECT
        count(*),
        count(*) FILTER (WHERE artifact."format" = 'CSV'),
        count(*) FILTER (WHERE artifact."format" = 'XLSX'),
        count(*) FILTER (WHERE artifact."format" = 'DOCX')
      INTO artifact_count, csv_artifact_count, xlsx_artifact_count, docx_artifact_count
      FROM "matrix_revision_artifacts" artifact
     WHERE artifact."organization_id" = NEW."organization_id"
       AND artifact."matrix_revision_id" = NEW."matrix_revision_id";

    IF artifact_count <> 3
        OR csv_artifact_count <> 1
        OR xlsx_artifact_count <> 1
        OR docx_artifact_count <> 1
    THEN
        RAISE EXCEPTION
            'MatrixRevision requires exactly one CSV, one XLSX, and one DOCX artifact in the same transaction';
    END IF;

    RETURN NEW;
END;
$$;
