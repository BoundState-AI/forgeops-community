-- M1.3b review hardening. Conflict lifecycle and same-transaction audit are
-- database invariants, not conventions of PrismaWorkStore.

ALTER TABLE "work_priority_conflicts"
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();

CREATE FUNCTION forgeops_work_priority_conflict_actor_is_manager(
    target_organization_id UUID,
    holder_person_id UUID,
    manager_person_id UUID,
    actor_person_id UUID
) RETURNS BOOLEAN
    LANGUAGE SQL
    STABLE
    AS $$
    SELECT actor_person_id IS NOT NULL
       AND actor_person_id <> holder_person_id
       AND (
           actor_person_id = manager_person_id
           OR EXISTS (
               SELECT 1
                 FROM "role_assignments" assignment
                 JOIN "roles" role
                   ON role."organization_id" = assignment."organization_id"
                  AND role."role_id" = assignment."role_id"
                 JOIN "people" person
                   ON person."organization_id" = assignment."organization_id"
                  AND person."person_id" = assignment."person_id"
                WHERE assignment."organization_id" = target_organization_id
                  AND assignment."person_id" = actor_person_id
                  AND role."key" = 'FUNCTIONAL_MANAGER'
                  AND role."active" = true
                  AND person."status" = 'ACTIVE'
           )
       )
    $$;

CREATE OR REPLACE FUNCTION forgeops_work_priority_conflict_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."transaction_id" := txid_current();

    IF TG_OP = 'INSERT' THEN
        RETURN NEW;
    END IF;

    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."execution_holder_person_id" IS DISTINCT FROM OLD."execution_holder_person_id"
       OR NEW."manager_person_id" IS DISTINCT FROM OLD."manager_person_id"
       OR NEW."first_work_item_id" IS DISTINCT FROM OLD."first_work_item_id"
       OR NEW."second_work_item_id" IS DISTINCT FROM OLD."second_work_item_id"
       OR NEW."detected_at" IS DISTINCT FROM OLD."detected_at"
    THEN
        RAISE EXCEPTION 'Work priority conflict identity and evidence cannot be rewritten';
    END IF;

    IF NEW."version" <> OLD."version" + 1 THEN
        RAISE EXCEPTION 'Work priority conflict version must increment exactly once';
    END IF;

    IF NOT (
        (OLD."state" = 'OPEN' AND NEW."state" IN ('ACKNOWLEDGED', 'RESOLVED', 'DISMISSED', 'AUTO_CLEARED'))
        OR (OLD."state" = 'ACKNOWLEDGED' AND NEW."state" IN ('RESOLVED', 'DISMISSED', 'AUTO_CLEARED'))
    ) THEN
        RAISE EXCEPTION 'Work priority conflict state transition is not allowed';
    END IF;

    IF OLD."state" <> 'OPEN'
       AND NEW."acknowledged_at" IS DISTINCT FROM OLD."acknowledged_at"
    THEN
        RAISE EXCEPTION 'Work priority conflict acknowledgement time is immutable once set';
    END IF;

    IF NEW."state" IN ('RESOLVED', 'DISMISSED')
       AND NOT forgeops_work_priority_conflict_actor_is_manager(
           NEW."organization_id",
           NEW."execution_holder_person_id",
           NEW."manager_person_id",
           NEW."resolved_by_person_id"
       )
    THEN
        RAISE EXCEPTION 'Only the recorded manager or an active Functional Manager may resolve a priority conflict';
    END IF;

    IF NEW."state" = 'AUTO_CLEARED'
       AND NOT EXISTS (
           SELECT 1
             FROM "people" person
            WHERE person."organization_id" = NEW."organization_id"
              AND person."person_id" = NEW."resolved_by_person_id"
              AND person."status" = 'ACTIVE'
       )
    THEN
        RAISE EXCEPTION 'An auto-cleared priority conflict requires an active actor';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_priority_conflicts_capture_transaction_id
    BEFORE INSERT ON "work_priority_conflicts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflict_guard();

CREATE FUNCTION forgeops_work_priority_conflict_requires_activity_event() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_action TEXT;
    event_actor_person_id UUID;
    event_details JSONB;
BEGIN
    IF TG_OP = 'INSERT' THEN
        expected_action := 'work.priority_conflict.detect';
    ELSIF NEW."state" = 'AUTO_CLEARED' THEN
        expected_action := 'work.priority_conflict.auto_clear';
    ELSE
        expected_action := 'work.priority_conflict.resolve';
    END IF;

    SELECT event."actor_person_id", event."details"
      INTO event_actor_person_id, event_details
      FROM "activity_events" event
     WHERE event."organization_id" = NEW."organization_id"
       AND event."action" = expected_action
       AND event."object_type" = 'WorkPriorityConflict'
       AND event."object_id" = NEW."work_priority_conflict_id"
       AND event."transaction_id" = NEW."transaction_id"
     ORDER BY event."occurred_at" DESC, event."activity_event_id" DESC
     LIMIT 1;

    IF event_details IS NULL THEN
        RAISE EXCEPTION
            'WorkPriorityConflict requires ActivityEvent % in the same transaction',
            expected_action;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF event_details->>'executionHolderPersonId' IS DISTINCT FROM NEW."execution_holder_person_id"::text
           OR event_details->>'managerPersonId' IS DISTINCT FROM NEW."manager_person_id"::text
           OR (
               SELECT count(*)
                 FROM "work_priority_conflict_items" item
                WHERE item."organization_id" = NEW."organization_id"
                  AND item."conflict_id" = NEW."work_priority_conflict_id"
                  AND item."work_item_id" IN (NEW."first_work_item_id", NEW."second_work_item_id")
           ) <> 2
        THEN
            RAISE EXCEPTION 'Priority conflict detection evidence does not match its audit event';
        END IF;

        RETURN NEW;
    END IF;

    IF event_details->>'fromState' IS DISTINCT FROM OLD."state"::text
       OR event_details->>'toState' IS DISTINCT FROM NEW."state"::text
       OR event_details->>'expectedVersion' IS DISTINCT FROM OLD."version"::text
       OR event_details->>'version' IS DISTINCT FROM NEW."version"::text
    THEN
        RAISE EXCEPTION 'Priority conflict audit event does not describe the stored transition';
    END IF;

    IF NEW."state" = 'ACKNOWLEDGED' THEN
        IF NOT forgeops_work_priority_conflict_actor_is_manager(
            NEW."organization_id",
            NEW."execution_holder_person_id",
            NEW."manager_person_id",
            event_actor_person_id
        ) THEN
            RAISE EXCEPTION 'Only the recorded manager or an active Functional Manager may acknowledge a priority conflict';
        END IF;
    ELSIF event_actor_person_id IS DISTINCT FROM NEW."resolved_by_person_id" THEN
        RAISE EXCEPTION 'Priority conflict resolver must be the actor recorded by its audit event';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER work_priority_conflicts_require_activity_event
    AFTER INSERT OR UPDATE ON "work_priority_conflicts"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflict_requires_activity_event();
