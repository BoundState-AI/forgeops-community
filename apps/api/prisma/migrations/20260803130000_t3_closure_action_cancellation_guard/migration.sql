-- A typed closure-action link is immutable evidence of how an OPEN gap will
-- be resolved. A work item that reaches CANCELLED cannot establish closure,
-- so allowing either a pre-cancelled link or a later cancellation would strand
-- the gap permanently OPEN.
--
-- Both paths lock the work-item row. This serializes a browser/API link raced
-- against cancellation: whichever commits first is seen by the other guard.
-- Once every linked gap has been superseded, cancellation is again legitimate:
-- it cannot strand an OPEN condition and remains truthful historic context.

CREATE OR REPLACE FUNCTION forgeops_gap_work_item_requires_open_gap() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    gap_state "GapState";
    closure_action_state "work_item_state";
BEGIN
    -- Lock the parent row while deciding whether a closure action may be
    -- linked. This serializes link-versus-close: a linker either commits
    -- before a closer validates all actions, or waits and then sees CLOSED.
    SELECT gap."state" INTO gap_state
      FROM "gaps" gap
      WHERE gap."organization_id" = NEW."organization_id"
        AND gap."project_id" = NEW."project_id"
        AND gap."gap_id" = NEW."gap_id"
      FOR UPDATE;

    IF NOT FOUND OR gap_state <> 'OPEN' THEN
        RAISE EXCEPTION 'Closure actions may be linked only to an open gap';
    END IF;

    -- Take the same row lock an UPDATE takes before observing terminal state.
    -- The composite foreign key below remains responsible for a missing or
    -- cross-project work item; this trigger owns the semantic eligibility.
    SELECT work."state" INTO closure_action_state
      FROM "work_items" work
      WHERE work."organization_id" = NEW."organization_id"
        AND work."project_id" = NEW."project_id"
        AND work."work_item_id" = NEW."work_item_id"
      FOR UPDATE;

    IF closure_action_state = 'CANCELLED' THEN
        RAISE EXCEPTION 'A cancelled work item cannot be linked as a closure action';
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_linked_closure_action_cannot_cancel() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."state" = 'CANCELLED'
        AND OLD."state" IS DISTINCT FROM NEW."state"
        AND EXISTS (
            SELECT 1
              FROM "gap_work_items" link
              JOIN "gaps" gap
                ON gap."organization_id" = link."organization_id"
               AND gap."project_id" = link."project_id"
               AND gap."gap_id" = link."gap_id"
             WHERE link."organization_id" = NEW."organization_id"
               AND link."project_id" = NEW."project_id"
               AND link."work_item_id" = NEW."work_item_id"
               AND link."link_type" = 'CLOSURE_ACTION'
               AND gap."state" = 'OPEN'
        )
    THEN
        RAISE EXCEPTION 'A work item linked as a closure action cannot be cancelled';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_items_linked_closure_action_cannot_cancel
    BEFORE UPDATE OF "state" ON "work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_linked_closure_action_cannot_cancel();
