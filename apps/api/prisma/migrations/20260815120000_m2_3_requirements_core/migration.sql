-- M2.3 requirements core: preserve source structure and add independent,
-- append-only implementation / verification / evidence axes.
--
-- Applicability remains on tailoring_assessments. Its inheritance and N/A
-- approval workflow are a separate change, so this migration does not weaken
-- the existing assessment contract while the axis history is introduced.

CREATE TYPE "source_requirement_structural_kind" AS ENUM (
    'CLAUSE',
    'LIST_ITEM',
    'TABLE_ROW'
);

CREATE TYPE "requirement_status_axis_kind" AS ENUM (
    'IMPLEMENTATION',
    'VERIFICATION',
    'EVIDENCE'
);

CREATE TYPE "requirement_implementation_status" AS ENUM (
    'NOT_ASSESSED',
    'NOT_PLANNED',
    'PLANNED',
    'IMPLEMENTED'
);

CREATE TYPE "requirement_verification_status" AS ENUM (
    'NOT_ASSESSED',
    'NOT_STARTED',
    'PENDING',
    'VERIFIED'
);

CREATE TYPE "requirement_evidence_status" AS ENUM (
    'NOT_ASSESSED',
    'MISSING',
    'AVAILABLE'
);

ALTER TABLE "source_requirements"
    ADD COLUMN "structural_kind" "source_requirement_structural_kind" NOT NULL DEFAULT 'CLAUSE',
    ADD COLUMN "locator_offset_start" INTEGER,
    ADD COLUMN "locator_offset_end" INTEGER,
    ADD COLUMN "locator_line_start" INTEGER,
    ADD COLUMN "locator_line_end" INTEGER;

ALTER TABLE "source_requirements"
    ADD CONSTRAINT "source_requirements_locator_offsets_valid" CHECK (
        ("locator_offset_start" IS NULL AND "locator_offset_end" IS NULL)
        OR ("locator_offset_start" IS NOT NULL AND "locator_offset_end" IS NOT NULL
            AND "locator_offset_start" >= 0 AND "locator_offset_end" >= "locator_offset_start")
    ),
    ADD CONSTRAINT "source_requirements_locator_lines_valid" CHECK (
        ("locator_line_start" IS NULL AND "locator_line_end" IS NULL)
        OR ("locator_line_start" IS NOT NULL AND "locator_line_end" IS NOT NULL
            AND "locator_line_start" > 0 AND "locator_line_end" >= "locator_line_start")
    );

CREATE TABLE "requirement_status_axes" (
    "requirement_status_axis_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "axis" "requirement_status_axis_kind" NOT NULL,
    "status" VARCHAR(40) NOT NULL,
    "rationale" TEXT,
    "recorded_by_person_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedes_axis_version_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "requirement_status_axes_pkey" PRIMARY KEY ("requirement_status_axis_id")
);

CREATE UNIQUE INDEX "requirement_status_axes_organization_id_id_key"
    ON "requirement_status_axes" ("organization_id", "requirement_status_axis_id");
CREATE UNIQUE INDEX "requirement_status_axes_cell_version_key"
    ON "requirement_status_axes" (
        "organization_id", "project_id", "source_requirement_id", "axis", "requirement_status_axis_id"
    );
CREATE UNIQUE INDEX "requirement_status_axes_one_successor_key"
    ON "requirement_status_axes" ("organization_id", "supersedes_axis_version_id");
CREATE UNIQUE INDEX "requirement_status_axes_one_current_per_axis"
    ON "requirement_status_axes" ("organization_id", "project_id", "source_requirement_id", "axis")
    WHERE "superseded_at" IS NULL;
CREATE INDEX "requirement_status_axes_cell_history_idx"
    ON "requirement_status_axes" ("organization_id", "project_id", "source_requirement_id", "axis", "recorded_at");

ALTER TABLE "requirement_status_axes"
    ADD CONSTRAINT "requirement_status_axes_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "requirement_status_axes_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "requirement_status_axes_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id") REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "requirement_status_axes_recorded_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "recorded_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "requirement_status_axes_supersedes_axis_version_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "source_requirement_id", "axis", "supersedes_axis_version_id"
    ) REFERENCES "requirement_status_axes" (
        "organization_id", "project_id", "source_requirement_id", "axis", "requirement_status_axis_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "requirement_status_axes"
    ADD CONSTRAINT "requirement_status_axes_status_matches_axis" CHECK (
        ("axis" = 'IMPLEMENTATION' AND "status" IN ('NOT_ASSESSED', 'NOT_PLANNED', 'PLANNED', 'IMPLEMENTED'))
        OR ("axis" = 'VERIFICATION' AND "status" IN ('NOT_ASSESSED', 'NOT_STARTED', 'PENDING', 'VERIFIED'))
        OR ("axis" = 'EVIDENCE' AND "status" IN ('NOT_ASSESSED', 'MISSING', 'AVAILABLE'))
    );

-- A status version is immutable. The only legal update retires the current
-- version by moving superseded_at from NULL to a timestamp; every other change
-- is a new row and therefore leaves a reconstructable history.
CREATE FUNCTION forgeops_requirement_status_axis_history_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    old_frozen jsonb;
    new_frozen jsonb;
BEGIN
    IF OLD."superseded_at" IS NOT NULL THEN
        RAISE EXCEPTION
            'RequirementStatusAxis % was superseded at % and is history',
            OLD."requirement_status_axis_id", OLD."superseded_at";
    END IF;

    old_frozen := to_jsonb(OLD) - 'superseded_at';
    new_frozen := to_jsonb(NEW) - 'superseded_at';

    IF new_frozen IS DISTINCT FROM old_frozen THEN
        RAISE EXCEPTION
            'RequirementStatusAxis % is immutable: record a superseding version rather than editing it',
            OLD."requirement_status_axis_id";
    END IF;

    IF NEW."superseded_at" IS NULL THEN
        RAISE EXCEPTION
            'RequirementStatusAxis % cannot be un-superseded', OLD."requirement_status_axis_id";
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER requirement_status_axes_history_immutable
    BEFORE UPDATE ON "requirement_status_axes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_status_axis_history_immutable();

CREATE FUNCTION forgeops_requirement_status_axis_no_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        'requirement_status_axes is append-only and cannot be deleted; record a superseding version instead';
END;
$$;

CREATE TRIGGER requirement_status_axes_no_delete
    BEFORE DELETE ON "requirement_status_axes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_status_axis_no_delete();

CREATE TRIGGER requirement_status_axes_no_truncate
    BEFORE TRUNCATE ON "requirement_status_axes"
    FOR EACH STATEMENT
    EXECUTE FUNCTION forgeops_requirement_status_axis_no_delete();

CREATE FUNCTION forgeops_requirement_status_axis_same_tx_audit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "transaction_id" = NEW."transaction_id"
           AND "action" = 'tailoring.status_axes.record'
           AND "object_type" = 'RequirementStatusAxis'
           AND "object_id" = NEW."requirement_status_axis_id"
           AND "actor_person_id" = NEW."recorded_by_person_id"
    ) THEN
        RAISE EXCEPTION 'requirement_status_axes requires a same-transaction ActivityEvent (tailoring.status_axes.record)';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER requirement_status_axes_requires_audit
    AFTER INSERT ON "requirement_status_axes"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_requirement_status_axis_same_tx_audit();

CREATE FUNCTION forgeops_source_requirement_parent_chain_acyclic() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    cycle_found BOOLEAN;
BEGIN
    WITH RECURSIVE reachable AS (
        SELECT
            inserted."organization_id",
            inserted."requirement_set_id",
            inserted."source_requirement_id"
          FROM inserted_source_requirements AS inserted
         WHERE inserted."parent_source_requirement_id" IS NULL
            OR NOT EXISTS (
                SELECT 1
                  FROM inserted_source_requirements AS parent
                 WHERE parent."organization_id" = inserted."organization_id"
                   AND parent."requirement_set_id" = inserted."requirement_set_id"
                   AND parent."source_requirement_id" = inserted."parent_source_requirement_id"
            )

        UNION ALL

        SELECT
            child."organization_id",
            child."requirement_set_id",
            child."source_requirement_id"
          FROM inserted_source_requirements AS child
          JOIN reachable AS parent
            ON parent."organization_id" = child."organization_id"
           AND parent."requirement_set_id" = child."requirement_set_id"
           AND parent."source_requirement_id" = child."parent_source_requirement_id"
    )
    SELECT EXISTS (
        SELECT 1
          FROM inserted_source_requirements AS inserted
         WHERE NOT EXISTS (
             SELECT 1
               FROM reachable
              WHERE reachable."organization_id" = inserted."organization_id"
                AND reachable."requirement_set_id" = inserted."requirement_set_id"
                AND reachable."source_requirement_id" = inserted."source_requirement_id"
         )
    ) INTO cycle_found;

    IF cycle_found THEN
        RAISE EXCEPTION 'source requirement parent chain contains a cycle';
    END IF;

    RETURN NULL;
END;
$$;

CREATE TRIGGER source_requirements_parent_chain_acyclic
    AFTER INSERT ON "source_requirements"
    REFERENCING NEW TABLE AS inserted_source_requirements
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_source_requirement_parent_chain_acyclic();

-- Existing snapshot and citation functions contain extensive security checks.
-- Patch only their canonical locator builders instead of copying those bodies
-- and risking a fork from the active definitions. Each replacement fails the
-- migration closed if the expected prior definition is not present exactly.
DO $$
DECLARE
    function_name text;
    original_definition text;
    updated_definition text;
BEGIN
    FOREACH function_name IN ARRAY ARRAY[
        'forgeops_tailoring_assistant_run_input_matches_source',
        'forgeops_adjudication_advisor_run_input_matches_source'
    ]
    LOOP
        SELECT pg_get_functiondef(to_regprocedure(function_name || '()'))
          INTO original_definition;
        updated_definition := replace(
            original_definition,
            $old$'page', source_row."locator_page",
            'section', source_row."locator_section",
            'additional', source_row."locator_additional"$old$,
            $new$'page', source_row."locator_page",
            'section', source_row."locator_section",
            'structuralKind', source_row."structural_kind",
            'offsetStart', source_row."locator_offset_start",
            'offsetEnd', source_row."locator_offset_end",
            'lineStart', source_row."locator_line_start",
            'lineEnd', source_row."locator_line_end",
            'additional', source_row."locator_additional"$new$
        );
        IF updated_definition IS NULL OR updated_definition = original_definition THEN
            RAISE EXCEPTION 'M2.3 could not update locator projection in function %', function_name;
        END IF;
        EXECUTE updated_definition;
    END LOOP;

    SELECT pg_get_functiondef(
        to_regprocedure('forgeops_adjudication_citations_are_valid(uuid,uuid,uuid,uuid,jsonb)')
    ) INTO original_definition;
    updated_definition := replace(
        original_definition,
        $old$'page', requirement."locator_page",
        'section', requirement."locator_section",
        'additional', requirement."locator_additional"$old$,
        $new$'page', requirement."locator_page",
        'section', requirement."locator_section",
        'structuralKind', requirement."structural_kind",
        'offsetStart', requirement."locator_offset_start",
        'offsetEnd', requirement."locator_offset_end",
        'lineStart', requirement."locator_line_start",
        'lineEnd', requirement."locator_line_end",
        'additional', requirement."locator_additional"$new$
    );
    IF updated_definition IS NULL OR updated_definition = original_definition THEN
        RAISE EXCEPTION 'M2.3 could not update locator projection in adjudication citations';
    END IF;
    EXECUTE updated_definition;

    SELECT pg_get_functiondef(
        to_regprocedure('forgeops_matrix_revision_snapshot(uuid,uuid,uuid)')
    ) INTO original_definition;
    updated_definition := replace(
        original_definition,
        $old$'page', requirement."locator_page",
                'section', requirement."locator_section",
                'additional', requirement."locator_additional"$old$,
        $new$'page', requirement."locator_page",
                'section', requirement."locator_section",
                'structuralKind', requirement."structural_kind",
                'offsetStart', requirement."locator_offset_start",
                'offsetEnd', requirement."locator_offset_end",
                'lineStart', requirement."locator_line_start",
                'lineEnd', requirement."locator_line_end",
                'additional', requirement."locator_additional"$new$
    );
    IF updated_definition IS NULL OR updated_definition = original_definition THEN
        RAISE EXCEPTION 'M2.3 could not update locator projection in matrix revision snapshots';
    END IF;
    EXECUTE updated_definition;
END;
$$;
