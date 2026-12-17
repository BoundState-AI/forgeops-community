-- T4a: immutable matrix revisions.
--
-- A MatrixRevision is a truthful report of the selected project/requirement-set
-- matrix at one database statement snapshot.  It is deliberately not a claim
-- that every row is decided, every gap is closed, or the project is complete.
-- The JSON is materialized in PostgreSQL, then checked again immediately before
-- INSERT, so a direct writer cannot freeze a partial, stale, cross-tenant, or
-- hand-authored representation of the live governed state.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE "matrix_revisions" (
    "matrix_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_document_revision_id" UUID NOT NULL,
    "snapshot_format_version" VARCHAR(80) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "captured_by_person_id" UUID NOT NULL,
    "captured_session_id" UUID,
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Internal database correlation for the deferred same-transaction audit
    -- check.  Prisma does not write it; the insert trigger below stamps it.
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "matrix_revisions_pkey" PRIMARY KEY ("matrix_revision_id"),
    CONSTRAINT "matrix_revisions_snapshot_format_version" CHECK (
        "snapshot_format_version" = 'forgeops.matrix-revision/v1'
    ),
    CONSTRAINT "matrix_revisions_snapshot_is_object" CHECK (
        jsonb_typeof("snapshot") = 'object'
    ),
    CONSTRAINT "matrix_revisions_snapshot_format" CHECK (
        "snapshot" ->> 'format' = "snapshot_format_version"
    ),
    CONSTRAINT "matrix_revisions_snapshot_sha256_format" CHECK (
        "snapshot_sha256" ~ '^[0-9a-f]{64}$'
    )
);

CREATE UNIQUE INDEX "matrix_revisions_organization_id_matrix_revision_id_key"
    ON "matrix_revisions" ("organization_id", "matrix_revision_id");
CREATE INDEX "matrix_revisions_organization_id_project_id_requirement_set_id_captured_at_idx"
    ON "matrix_revisions" (
        "organization_id", "project_id", "requirement_set_id", "captured_at" DESC
    );

ALTER TABLE "matrix_revisions"
    ADD CONSTRAINT "matrix_revisions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "matrix_revisions"
    ADD CONSTRAINT "matrix_revisions_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "matrix_revisions"
    ADD CONSTRAINT "matrix_revisions_requirement_set_id_fkey"
    FOREIGN KEY (
        "organization_id", "requirement_set_id", "source_document_revision_id"
    ) REFERENCES "requirement_sets" (
        "organization_id", "requirement_set_id", "document_revision_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "matrix_revisions"
    ADD CONSTRAINT "matrix_revisions_captured_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- The capture session, when supplied, must be the session belonging to the
-- same tenant/person.  The existing bare session primary key cannot prove
-- that: this candidate key is intentionally tenant- and actor-carrying.
CREATE UNIQUE INDEX "auth_sessions_org_person_session_key"
    ON "auth_sessions" ("organization_id", "person_id", "auth_session_id");
ALTER TABLE "matrix_revisions"
    ADD CONSTRAINT "matrix_revisions_captured_session_id_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id", "captured_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- JSON timestamps deliberately have one representation.  The helper is used
-- for every timestamp in the materialization so the database digest is stable
-- and the public contract receives ordinary ISO-8601 UTC strings.
CREATE FUNCTION forgeops_matrix_revision_iso8601(value TIMESTAMPTZ)
    RETURNS TEXT
    LANGUAGE sql
    STABLE
    STRICT
    AS $$
    SELECT to_char(
        date_trunc('milliseconds', value AT TIME ZONE 'UTC'),
        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
    );
$$;

-- `jsonb::text` is PostgreSQL's canonical JSONB serialization: object keys
-- and whitespace are normalized before hashing.  This is the database-side
-- source of truth; TypeScript must obtain the materialization snapshot/hash below
-- rather than recreate a purportedly equivalent JSON string itself.
CREATE FUNCTION forgeops_matrix_revision_snapshot_sha256(value JSONB)
    RETURNS TEXT
    LANGUAGE sql
    IMMUTABLE
    STRICT
    AS $$
    SELECT encode(digest(convert_to(value::text, 'UTF8'), 'sha256'), 'hex');
$$;

-- Materialize the complete authoritative status of the selected matrix.  The
-- function intentionally excludes assistant request/proposal content: a model
-- is advisory, while only a human assessment is authoritative.  An accepted
-- assistant provenance pair remains visible on that human assessment.
CREATE FUNCTION forgeops_matrix_revision_snapshot(
    p_organization_id UUID,
    p_project_id UUID,
    p_requirement_set_id UUID
)
    RETURNS JSONB
    LANGUAGE plpgsql
    STABLE
    AS $$
DECLARE
    project_row RECORD;
    requirement_set_row RECORD;
    actual_requirement_count BIGINT;
    requirements_snapshot JSONB;
BEGIN
    SELECT
        project."project_id",
        project."program_id",
        project."name" AS project_name,
        program."name" AS program_name
      INTO project_row
      FROM "projects" project
      JOIN "programs" program
        ON program."organization_id" = project."organization_id"
       AND program."program_id" = project."program_id"
     WHERE project."organization_id" = p_organization_id
       AND project."project_id" = p_project_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'MatrixRevision project % is unavailable in organization %',
            p_project_id, p_organization_id;
    END IF;

    SELECT
        requirement_set."requirement_set_id",
        requirement_set."document_revision_id",
        requirement_set."source_file_sha256",
        requirement_set."source_file_name",
        requirement_set."requirement_count",
        requirement_set."created_at" AS imported_at,
        source_revision."document_revision_id" AS source_document_revision_id,
        source_revision."revision_label",
        source_revision."state"::text AS source_revision_state,
        source_revision."released_at" AS source_revision_released_at,
        source_revision."content_hash_algorithm",
        source_revision."content_hash_digest",
        source_document."document_id" AS source_document_id,
        source_document."document_number" AS source_document_number,
        source_document."title" AS source_document_title
      INTO requirement_set_row
      FROM "requirement_sets" requirement_set
      JOIN "document_revisions" source_revision
        ON source_revision."organization_id" = requirement_set."organization_id"
       AND source_revision."document_revision_id" = requirement_set."document_revision_id"
      JOIN "documents" source_document
        ON source_document."organization_id" = source_revision."organization_id"
       AND source_document."document_id" = source_revision."document_id"
     WHERE requirement_set."organization_id" = p_organization_id
       AND requirement_set."requirement_set_id" = p_requirement_set_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'MatrixRevision requirement set % is unavailable in organization %',
            p_requirement_set_id, p_organization_id;
    END IF;

    -- A frozen report must never repeat an import header that disagrees with
    -- the immutable source rows that actually make up its matrix.
    SELECT count(*)
      INTO actual_requirement_count
      FROM "source_requirements" requirement
     WHERE requirement."organization_id" = p_organization_id
       AND requirement."requirement_set_id" = p_requirement_set_id;

    IF actual_requirement_count <> requirement_set_row.requirement_count THEN
        RAISE EXCEPTION
            'RequirementSet % declares % requirements but materializes % source requirements; cannot freeze an inconsistent source set',
            p_requirement_set_id,
            requirement_set_row.requirement_count,
            actual_requirement_count;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', requirement."source_requirement_id"::text,
            'sourceTag', requirement."source_tag",
            'verbatimText', requirement."verbatim_text",
            'sourceModality', requirement."source_modality",
            'locator', jsonb_build_object(
                'page', requirement."locator_page",
                'section', requirement."locator_section",
                'additional', requirement."locator_additional"
            ),
            'parentId', requirement."parent_source_requirement_id"::text,
            'ordinal', requirement."ordinal",
            'provenance', requirement."provenance"::text,
            'createdAt', forgeops_matrix_revision_iso8601(requirement."created_at"),
            'assessment', CASE
                WHEN assessment."tailoring_assessment_id" IS NULL THEN 'null'::jsonb
                ELSE jsonb_build_object(
                    'id', assessment."tailoring_assessment_id"::text,
                    'applicability', assessment."applicability"::text,
                    'tailoringScheme', CASE
                        WHEN scheme."tailoring_scheme_id" IS NULL THEN 'null'::jsonb
                        ELSE jsonb_build_object(
                            'id', scheme."tailoring_scheme_id"::text,
                            'name', scheme."name",
                            'description', scheme."description"
                        )
                    END,
                    'codeDefinition', CASE
                        WHEN code."tailoring_code_id" IS NULL THEN 'null'::jsonb
                        ELSE jsonb_build_object(
                            'id', code."code_id",
                            'label', code."label",
                            'definition', code."definition",
                            'requiresRationale', code."requires_rationale",
                            'requiresEvidence', code."requires_evidence",
                            'countsAsGap', code."counts_as_gap",
                            'requiresExternalAcceptance', code."requires_external_acceptance",
                            'isTerminal', code."is_terminal"
                        )
                    END,
                    -- Pre-T2 histories can carry a legacy raw code with no
                    -- governed scheme definition.  Preserve that exact status
                    -- rather than falsely reporting no code at all; the
                    -- nullable definition still distinguishes it from a T3
                    -- governed semantic code.
                    'code', assessment."code",
                    'rationale', assessment."rationale",
                    'adjudicatedByPersonId', assessment."adjudicated_by_person_id"::text,
                    'adjudicatedAt', forgeops_matrix_revision_iso8601(assessment."adjudicated_at"),
                    'assistantRunId', assessment."assistant_run_id"::text,
                    'assistantProposalId', assessment."assistant_proposal_id"::text,
                    'evidence', evidence_snapshot.items,
                    'gap', COALESCE(gap_snapshot.item, 'null'::jsonb)
                )
            END
        ) ORDER BY
            requirement."ordinal",
            requirement."source_tag",
            requirement."source_requirement_id"
    ), '[]'::jsonb)
      INTO requirements_snapshot
      FROM "source_requirements" requirement
      LEFT JOIN "tailoring_assessments" assessment
        ON assessment."organization_id" = requirement."organization_id"
       AND assessment."project_id" = p_project_id
       AND assessment."source_requirement_id" = requirement."source_requirement_id"
       AND assessment."superseded_at" IS NULL
      LEFT JOIN "tailoring_schemes" scheme
        ON scheme."organization_id" = assessment."organization_id"
       AND scheme."project_id" = assessment."project_id"
       AND scheme."tailoring_scheme_id" = assessment."tailoring_scheme_id"
      LEFT JOIN "tailoring_codes" code
        ON code."organization_id" = assessment."organization_id"
       AND code."tailoring_scheme_id" = assessment."tailoring_scheme_id"
       AND code."code_id" = assessment."code"
      LEFT JOIN LATERAL (
          SELECT COALESCE(jsonb_agg(
              jsonb_build_object(
                  'id', evidence."tailoring_evidence_link_id"::text,
                  'summary', evidence."summary",
                  'sourceLabel', evidence."source_label",
                  'createdAt', forgeops_matrix_revision_iso8601(evidence."created_at"),
                  'artifact', jsonb_build_object(
                      'id', artifact_revision."document_revision_id"::text,
                      'document', jsonb_build_object(
                          'id', artifact_document."document_id"::text,
                          'documentNumber', artifact_document."document_number",
                          'title', artifact_document."title"
                      ),
                      'revisionLabel', artifact_revision."revision_label",
                      'state', artifact_revision."state"::text,
                      'releasedAt', forgeops_matrix_revision_iso8601(artifact_revision."released_at"),
                      'contentHashAlgorithm', artifact_revision."content_hash_algorithm",
                      'contentHashDigest', artifact_revision."content_hash_digest"
                  )
              ) ORDER BY evidence."created_at", evidence."tailoring_evidence_link_id"
          ), '[]'::jsonb) AS items
            FROM "tailoring_evidence_links" evidence
            JOIN "document_revisions" artifact_revision
              ON artifact_revision."organization_id" = evidence."organization_id"
             AND artifact_revision."document_revision_id" = evidence."artifact_document_revision_id"
            JOIN "documents" artifact_document
              ON artifact_document."organization_id" = artifact_revision."organization_id"
             AND artifact_document."document_id" = artifact_revision."document_id"
           WHERE evidence."organization_id" = requirement."organization_id"
             AND evidence."project_id" = p_project_id
             AND evidence."source_requirement_id" = requirement."source_requirement_id"
             AND evidence."tailoring_assessment_id" = assessment."tailoring_assessment_id"
             AND evidence."artifact_document_revision_id" IS NOT NULL
      ) evidence_snapshot ON TRUE
      LEFT JOIN LATERAL (
          SELECT jsonb_build_object(
              'id', gap."gap_id"::text,
              'condition', gap."condition",
              'requiresExternalAcceptance', gap."requires_external_acceptance",
              'state', gap."state"::text,
              'supersedesGapId', gap."supersedes_gap_id"::text,
              'supersededAt', forgeops_matrix_revision_iso8601(gap."superseded_at"),
              'closedAt', forgeops_matrix_revision_iso8601(gap."closed_at"),
              'closedByPersonId', gap."closed_by_person_id"::text,
              'closureRationale', gap."closure_rationale",
              'externalAcceptanceReference', gap."external_acceptance_reference",
              'externalAcceptedAt', forgeops_matrix_revision_iso8601(gap."external_accepted_at"),
              'createdAt', forgeops_matrix_revision_iso8601(gap."created_at"),
              'closureActions', COALESCE((
                  SELECT jsonb_agg(
                      jsonb_build_object(
                          'id', closure_action."gap_work_item_id"::text,
                          'linkType', closure_action."link_type"::text,
                          'createdAt', forgeops_matrix_revision_iso8601(closure_action."created_at"),
                          'workItem', jsonb_build_object(
                              'id', work_item."work_item_id"::text,
                              'displayId', work_item."display_id",
                              'title', work_item."title",
                              'type', work_item."type"::text,
                              'state', work_item."state"::text,
                              'priority', work_item."priority"::text,
                              'targetDate', forgeops_matrix_revision_iso8601(work_item."target_date"),
                              'actualFinish', forgeops_matrix_revision_iso8601(work_item."actual_finish")
                          )
                      ) ORDER BY closure_action."created_at", closure_action."gap_work_item_id"
                  )
                    FROM "gap_work_items" closure_action
                    JOIN "work_items" work_item
                      ON work_item."organization_id" = closure_action."organization_id"
                     AND work_item."project_id" = closure_action."project_id"
                     AND work_item."work_item_id" = closure_action."work_item_id"
                   WHERE closure_action."organization_id" = gap."organization_id"
                     AND closure_action."project_id" = gap."project_id"
                     AND closure_action."gap_id" = gap."gap_id"
              ), '[]'::jsonb)
          ) AS item
            FROM "gaps" gap
           WHERE gap."organization_id" = requirement."organization_id"
             AND gap."project_id" = p_project_id
             AND gap."source_requirement_id" = requirement."source_requirement_id"
             AND gap."tailoring_assessment_id" = assessment."tailoring_assessment_id"
      ) gap_snapshot ON TRUE
     WHERE requirement."organization_id" = p_organization_id
       AND requirement."requirement_set_id" = p_requirement_set_id;

    RETURN jsonb_build_object(
        'format', 'forgeops.matrix-revision/v1',
        'context', jsonb_build_object(
            'organizationId', p_organization_id::text,
            'program', jsonb_build_object(
                'id', project_row.program_id::text,
                'name', project_row.program_name
            ),
            'project', jsonb_build_object(
                'id', project_row.project_id::text,
                'name', project_row.project_name
            ),
            'requirementSet', jsonb_build_object(
                'id', requirement_set_row.requirement_set_id::text,
                'sourceFileSha256', requirement_set_row.source_file_sha256,
                'sourceFileName', requirement_set_row.source_file_name,
                'requirementCount', requirement_set_row.requirement_count,
                'importedAt', forgeops_matrix_revision_iso8601(requirement_set_row.imported_at)
            ),
            'sourceDocumentRevision', jsonb_build_object(
                'id', requirement_set_row.source_document_revision_id::text,
                'document', jsonb_build_object(
                    'id', requirement_set_row.source_document_id::text,
                    'documentNumber', requirement_set_row.source_document_number,
                    'title', requirement_set_row.source_document_title
                ),
                'revisionLabel', requirement_set_row.revision_label,
                'state', requirement_set_row.source_revision_state,
                'releasedAt', forgeops_matrix_revision_iso8601(requirement_set_row.source_revision_released_at),
                'contentHashAlgorithm', requirement_set_row.content_hash_algorithm,
                'contentHashDigest', requirement_set_row.content_hash_digest
            )
        ),
        'requirements', requirements_snapshot
    );
END;
$$;

-- This is the one supported way for the application to obtain the exact source
-- revision/snapshot/hash triple it will persist.  The insert trigger recomputes the
-- same pair, so a concurrent source change becomes a safe retry rather than a
-- stale frozen report.
CREATE FUNCTION forgeops_matrix_revision_materialization(
    p_organization_id UUID,
    p_project_id UUID,
    p_requirement_set_id UUID
)
    RETURNS TABLE (
        "source_document_revision_id" UUID,
        "snapshot" JSONB,
        "sha256" TEXT
    )
    LANGUAGE sql
    STABLE
    AS $$
    WITH materialized AS (
        SELECT forgeops_matrix_revision_snapshot(
            p_organization_id,
            p_project_id,
            p_requirement_set_id
        ) AS snapshot
    )
    SELECT
        (materialized.snapshot #>> '{context,sourceDocumentRevision,id}')::uuid,
        materialized.snapshot,
        forgeops_matrix_revision_snapshot_sha256(materialized.snapshot)
      FROM materialized;
$$;

-- Freeze time and transaction identity come from the database, not from a
-- client clock.  Re-materializing immediately before insertion prevents direct
-- SQL from claiming a different source, scheme definition, evidence artifact,
-- gap, closure-action state, or digest than the governed records actually say.
CREATE FUNCTION forgeops_matrix_revision_capture_and_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_source_document_revision_id UUID;
    expected_snapshot JSONB;
    expected_snapshot_sha256 TEXT;
BEGIN
    NEW."captured_at" := transaction_timestamp();
    NEW."transaction_id" := txid_current();

    IF NEW."snapshot_format_version" <> 'forgeops.matrix-revision/v1' THEN
        RAISE EXCEPTION 'MatrixRevision snapshot format version is unsupported';
    END IF;

    SELECT
        materialization."source_document_revision_id",
        materialization."snapshot",
        materialization."sha256"
      INTO
        expected_source_document_revision_id,
        expected_snapshot,
        expected_snapshot_sha256
      FROM forgeops_matrix_revision_materialization(
          NEW."organization_id",
          NEW."project_id",
          NEW."requirement_set_id"
      ) materialization;

    IF NEW."source_document_revision_id" IS DISTINCT FROM expected_source_document_revision_id THEN
        RAISE EXCEPTION
            'MatrixRevision source document revision must be the requirement set source revision';
    END IF;

    IF NEW."snapshot" IS DISTINCT FROM expected_snapshot THEN
        RAISE EXCEPTION
            'MatrixRevision snapshot must exactly match the current governed matrix for project % and requirement set %',
            NEW."project_id", NEW."requirement_set_id";
    END IF;

    IF NEW."snapshot_sha256" IS DISTINCT FROM expected_snapshot_sha256 THEN
        RAISE EXCEPTION
            'MatrixRevision snapshot SHA-256 must exactly match the canonical materialization';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER matrix_revisions_capture_and_validate
    BEFORE INSERT ON "matrix_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_capture_and_validate();

-- Matrix revisions are durable reports.  A changed judgement, evidence link,
-- gap, closure action, code definition, or project state gets a new revision;
-- no update or delete can make the original report say something new.
CREATE FUNCTION forgeops_matrix_revision_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        'MatrixRevision % is immutable and cannot be changed or deleted',
        OLD."matrix_revision_id";
END;
$$;

CREATE TRIGGER matrix_revisions_immutable
    BEFORE UPDATE OR DELETE ON "matrix_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_immutable();

CREATE FUNCTION forgeops_matrix_revisions_no_truncate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% holds frozen matrix history and cannot be truncated', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER matrix_revisions_no_truncate
    BEFORE TRUNCATE ON "matrix_revisions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_matrix_revisions_no_truncate();

-- Same-transaction audit is a database constraint, not merely a store
-- convention.  `activity_events.transaction_id` is stamped by T2's existing
-- database trigger, and this deferred guard permits either normal write order
-- while rejecting a direct frozen row that has no matching audit event.
CREATE FUNCTION forgeops_matrix_revision_requires_activity_event()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."action" = 'tailoring.matrix_revisions.frozen'
           AND event."object_type" = 'MatrixRevision'
           AND event."object_id" = NEW."matrix_revision_id"
           AND event."actor_person_id" IS NOT DISTINCT FROM NEW."captured_by_person_id"
           AND event."actor_session_id" IS NOT DISTINCT FROM NEW."captured_session_id"
           AND event."transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION
            'MatrixRevision requires ActivityEvent tailoring.matrix_revisions.frozen in the same transaction';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER matrix_revisions_require_activity_event
    AFTER INSERT ON "matrix_revisions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_requires_activity_event();
