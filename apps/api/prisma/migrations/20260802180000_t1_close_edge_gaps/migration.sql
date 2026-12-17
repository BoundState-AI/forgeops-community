-- Three gaps in the T1 enforcement, found in review. All the same shape: the
-- state of a record was guarded and the transitions into and out of it were not.
--
-- 1. A CURRENT ASSESSMENT COULD BE REWRITTEN IN PLACE.
--    While `superseded_at` was NULL the trigger compared only identity columns,
--    so an ordinary UPDATE could change applicability, code, rationale,
--    adjudicator or timestamp — including in the same statement that retired the
--    row. That destroys the original decision instead of superseding it, and the
--    supersession chain still reads as intact afterwards, which is worse than an
--    obvious gap.
--
-- 2. NOTHING BLOCKED DELETE.
--    TRUNCATE was blocked and DELETE was not. A current assessment could be
--    removed outright, and a chain peeled newest-first as each foreign-key
--    reference disappeared, leaving a history with no evidence anything was
--    removed. A source requirement could go the same way.
--
-- 3. A PARENT COULD COME FROM ANOTHER IMPORT.
--    The parent key carried the tenant but not the set, so a requirement could
--    be given a parent from a different requirement set — a different revision
--    of a different standard — and the decomposition tree would silently span
--    two sources.

-- ---------------------------------------------------------------------------
-- 3. Parents stay inside their own requirement set.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "source_requirements_org_set_requirement_key"
    ON "source_requirements" ("organization_id", "requirement_set_id", "source_requirement_id");

ALTER TABLE "source_requirements" DROP CONSTRAINT "source_requirements_parent_source_requirement_id_fkey";
ALTER TABLE "source_requirements"
    ADD CONSTRAINT "source_requirements_parent_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id", "parent_source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "requirement_set_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 1. A decision is superseded, never edited.
--
-- The only update a current assessment admits is the one that retires it. Every
-- other column is frozen from creation, so "change your mind" is always a new
-- row pointing at the old one — which is the only shape that leaves a history to
-- read.
--
-- `superseded_at` moves NULL -> a value exactly once: retiring a decision is a
-- legitimate act, un-retiring one is not.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forgeops_tailoring_assessment_history_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    old_frozen jsonb;
    new_frozen jsonb;
BEGIN
    IF OLD.superseded_at IS NOT NULL THEN
        RAISE EXCEPTION
            'TailoringAssessment % was superseded at % and is history',
            OLD.tailoring_assessment_id, OLD.superseded_at;
    END IF;

    -- Whole-row minus the single field allowed to move, so a column added by a
    -- later migration is frozen by default rather than quietly editable.
    old_frozen := to_jsonb(OLD) - 'superseded_at';
    new_frozen := to_jsonb(NEW) - 'superseded_at';

    IF new_frozen IS DISTINCT FROM old_frozen THEN
        RAISE EXCEPTION
            'TailoringAssessment % is immutable: record a superseding assessment rather than editing this one',
            OLD.tailoring_assessment_id;
    END IF;

    IF NEW.superseded_at IS NULL THEN
        RAISE EXCEPTION
            'TailoringAssessment % cannot be un-superseded', OLD.tailoring_assessment_id;
    END IF;

    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Neither table admits DELETE.
--
-- A requirement records what a source said and an assessment records what a
-- person decided. Neither is a working row, so neither is removable: the only
-- correction is another record that leaves both visible.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forgeops_tailoring_no_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        '% is an immutable record and cannot be deleted; correct it by recording another',
        TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER source_requirements_no_delete
    BEFORE DELETE ON "source_requirements"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_no_delete();

CREATE TRIGGER tailoring_assessments_no_delete
    BEFORE DELETE ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_no_delete();
