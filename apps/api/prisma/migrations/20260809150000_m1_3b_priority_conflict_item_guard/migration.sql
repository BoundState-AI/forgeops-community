-- A conflict snapshot has exactly the two work items named by its parent.
-- Keep that invariant in the database so direct SQL/Prisma writes cannot
-- append a third row or attach unrelated evidence after detection.

CREATE FUNCTION forgeops_work_priority_conflict_item_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    first_work_item_id UUID;
    second_work_item_id UUID;
    existing_item_count INTEGER;
BEGIN
    SELECT conflict."first_work_item_id", conflict."second_work_item_id"
      INTO first_work_item_id, second_work_item_id
      FROM "work_priority_conflicts" conflict
     WHERE conflict."organization_id" = NEW."organization_id"
       AND conflict."work_priority_conflict_id" = NEW."conflict_id"
     FOR UPDATE;

    IF first_work_item_id IS NULL OR second_work_item_id IS NULL THEN
        RAISE EXCEPTION 'Priority conflict evidence must reference an existing parent conflict';
    END IF;

    IF NEW."organization_id" IS DISTINCT FROM (
           SELECT conflict."organization_id"
             FROM "work_priority_conflicts" conflict
            WHERE conflict."work_priority_conflict_id" = NEW."conflict_id"
       )
       OR NEW."work_item_id" NOT IN (first_work_item_id, second_work_item_id)
    THEN
        RAISE EXCEPTION 'Priority conflict evidence must belong to its parent pair';
    END IF;

    IF TG_OP = 'INSERT' THEN
        SELECT count(*)
          INTO existing_item_count
          FROM "work_priority_conflict_items" item
         WHERE item."organization_id" = NEW."organization_id"
           AND item."conflict_id" = NEW."conflict_id";

        IF existing_item_count >= 2 THEN
            RAISE EXCEPTION 'A priority conflict may contain exactly two evidence items';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_priority_conflict_items_guard
    BEFORE INSERT OR UPDATE ON "work_priority_conflict_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflict_item_guard();

