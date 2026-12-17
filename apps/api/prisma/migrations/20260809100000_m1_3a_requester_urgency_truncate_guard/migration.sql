-- A TRUNCATE is a statement-level operation and does not fire row-level
-- UPDATE triggers. Keep the requester statement historical even when a direct
-- database command attempts to remove the work-item rows wholesale.
CREATE OR REPLACE FUNCTION forgeops_work_item_requester_urgency_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'TRUNCATE' THEN
        RAISE EXCEPTION 'Requester urgency is immutable after work-item creation';
    END IF;

    IF NEW."requester_urgency" IS DISTINCT FROM OLD."requester_urgency" THEN
        RAISE EXCEPTION 'Requester urgency is immutable after work-item creation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_items_requester_urgency_immutable_truncate
    BEFORE TRUNCATE ON "work_items"
    FOR EACH STATEMENT
    EXECUTE FUNCTION forgeops_work_item_requester_urgency_immutable();
