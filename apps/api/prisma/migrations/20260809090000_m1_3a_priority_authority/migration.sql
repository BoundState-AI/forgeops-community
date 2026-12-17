-- §9 separates the requester's stated urgency from an approved operational
-- priority. Historical rows retain NULL rather than receiving an invented
-- statement during migration.
ALTER TABLE "work_items"
    ADD COLUMN "requester_urgency" "priority_class";

-- A requester statement is historical input, not an untracked generic-edit
-- field. Future revisions need their own attributable command rather than a
-- raw UPDATE that rewrites the intake record.
CREATE FUNCTION forgeops_work_item_requester_urgency_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."requester_urgency" IS DISTINCT FROM OLD."requester_urgency" THEN
        RAISE EXCEPTION 'Requester urgency is immutable after work-item creation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_items_requester_urgency_immutable
    BEFORE UPDATE OF "requester_urgency" ON "work_items"
    FOR EACH ROW
    EXECUTE FUNCTION forgeops_work_item_requester_urgency_immutable();
