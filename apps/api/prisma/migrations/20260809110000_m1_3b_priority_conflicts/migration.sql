CREATE TYPE "work_priority_conflict_state" AS ENUM (
    'OPEN',
    'ACKNOWLEDGED',
    'RESOLVED',
    'DISMISSED',
    'AUTO_CLEARED'
);

CREATE TYPE "work_priority_conflict_resolution_code" AS ENUM (
    'RESEQUENCED',
    'REASSIGNED',
    'PRIORITY_REVIEWED',
    'NOT_A_CONFLICT',
    'CONDITION_CLEARED'
);

CREATE TABLE "work_priority_conflicts" (
    "work_priority_conflict_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "execution_holder_person_id" UUID NOT NULL,
    "manager_person_id" UUID NOT NULL,
    "first_work_item_id" UUID NOT NULL,
    "second_work_item_id" UUID NOT NULL,
    "state" "work_priority_conflict_state" NOT NULL DEFAULT 'OPEN',
    "resolution_code" "work_priority_conflict_resolution_code",
    "resolution_summary" VARCHAR(2000),
    "resolved_by_person_id" UUID,
    "detected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "work_priority_conflicts_pkey" PRIMARY KEY ("work_priority_conflict_id"),
    CONSTRAINT "work_priority_conflicts_pair_order_check" CHECK ("first_work_item_id" < "second_work_item_id"),
    CONSTRAINT "work_priority_conflicts_holder_manager_check" CHECK ("execution_holder_person_id" <> "manager_person_id"),
    CONSTRAINT "work_priority_conflicts_lifecycle_check" CHECK (
        ("state" IN ('OPEN', 'ACKNOWLEDGED') AND "resolution_code" IS NULL AND "resolved_by_person_id" IS NULL AND "resolved_at" IS NULL)
        OR
        ("state" IN ('RESOLVED', 'DISMISSED', 'AUTO_CLEARED') AND "resolution_code" IS NOT NULL AND "resolved_by_person_id" IS NOT NULL AND "resolved_at" IS NOT NULL)
    ),
    CONSTRAINT "work_priority_conflicts_acknowledged_check" CHECK (
        ("state" = 'OPEN' AND "acknowledged_at" IS NULL)
        OR ("state" <> 'OPEN' AND "acknowledged_at" IS NOT NULL)
    )
);

CREATE TABLE "work_priority_conflict_items" (
    "work_priority_conflict_item_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "conflict_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "work_item_display_id" VARCHAR(24) NOT NULL,
    "work_item_title" VARCHAR(200) NOT NULL,
    "requester_person_id" UUID NOT NULL,
    "priority" "priority_class" NOT NULL,
    "target_date" TIMESTAMPTZ(6),
    "estimated_effort_hours" DECIMAL(10,2),
    "remaining_effort_hours" DECIMAL(10,2),
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_priority_conflict_items_pkey" PRIMARY KEY ("work_priority_conflict_item_id")
);

CREATE UNIQUE INDEX "work_priority_conflicts_one_open_pair"
    ON "work_priority_conflicts" ("organization_id", "execution_holder_person_id", "first_work_item_id", "second_work_item_id")
    WHERE "state" IN ('OPEN', 'ACKNOWLEDGED');

CREATE UNIQUE INDEX "work_priority_conflicts_organization_id_id_key"
    ON "work_priority_conflicts" ("organization_id", "work_priority_conflict_id");

CREATE UNIQUE INDEX "work_priority_conflict_items_organization_id_conflict_id_work_item_id_key"
    ON "work_priority_conflict_items" ("organization_id", "conflict_id", "work_item_id");

CREATE INDEX "work_priority_conflicts_organization_id_state_manager_person_id_idx"
    ON "work_priority_conflicts" ("organization_id", "state", "manager_person_id");

CREATE INDEX "work_priority_conflicts_organization_id_state_execution_holder_person_id_idx"
    ON "work_priority_conflicts" ("organization_id", "state", "execution_holder_person_id");

CREATE INDEX "work_priority_conflicts_organization_id_first_work_item_id_idx"
    ON "work_priority_conflicts" ("organization_id", "first_work_item_id");

CREATE INDEX "work_priority_conflicts_organization_id_second_work_item_id_idx"
    ON "work_priority_conflicts" ("organization_id", "second_work_item_id");

CREATE INDEX "work_priority_conflict_items_organization_id_work_item_id_idx"
    ON "work_priority_conflict_items" ("organization_id", "work_item_id");

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_holder_fkey"
    FOREIGN KEY ("organization_id", "execution_holder_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_manager_fkey"
    FOREIGN KEY ("organization_id", "manager_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_resolver_fkey"
    FOREIGN KEY ("organization_id", "resolved_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_first_work_item_fkey"
    FOREIGN KEY ("organization_id", "first_work_item_id") REFERENCES "work_items"("organization_id", "work_item_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflicts"
    ADD CONSTRAINT "work_priority_conflicts_second_work_item_fkey"
    FOREIGN KEY ("organization_id", "second_work_item_id") REFERENCES "work_items"("organization_id", "work_item_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflict_items"
    ADD CONSTRAINT "work_priority_conflict_items_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflict_items"
    ADD CONSTRAINT "work_priority_conflict_items_conflict_fkey"
    FOREIGN KEY ("organization_id", "conflict_id") REFERENCES "work_priority_conflicts"("organization_id", "work_priority_conflict_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflict_items"
    ADD CONSTRAINT "work_priority_conflict_items_work_item_fkey"
    FOREIGN KEY ("organization_id", "work_item_id") REFERENCES "work_items"("organization_id", "work_item_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_priority_conflict_items"
    ADD CONSTRAINT "work_priority_conflict_items_requester_fkey"
    FOREIGN KEY ("organization_id", "requester_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_work_priority_conflict_immutable_items() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'Work priority conflict evidence is immutable';
END;
$$;

CREATE TRIGGER work_priority_conflict_items_immutable
    BEFORE UPDATE OR DELETE ON "work_priority_conflict_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflict_immutable_items();

CREATE TRIGGER work_priority_conflict_items_no_truncate
    BEFORE TRUNCATE ON "work_priority_conflict_items"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_work_priority_conflict_immutable_items();

CREATE FUNCTION forgeops_work_priority_conflict_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."execution_holder_person_id" IS DISTINCT FROM OLD."execution_holder_person_id"
       OR NEW."manager_person_id" IS DISTINCT FROM OLD."manager_person_id"
       OR NEW."first_work_item_id" IS DISTINCT FROM OLD."first_work_item_id"
       OR NEW."second_work_item_id" IS DISTINCT FROM OLD."second_work_item_id"
       OR NEW."detected_at" IS DISTINCT FROM OLD."detected_at"
    THEN
        RAISE EXCEPTION 'Work priority conflict identity and evidence cannot be rewritten';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_priority_conflicts_guard
    BEFORE UPDATE ON "work_priority_conflicts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflict_guard();

CREATE FUNCTION forgeops_work_priority_conflicts_no_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'Work priority conflict history cannot be deleted';
END;
$$;

CREATE TRIGGER work_priority_conflicts_no_delete
    BEFORE DELETE ON "work_priority_conflicts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_priority_conflicts_no_delete();

CREATE FUNCTION forgeops_work_priority_conflicts_no_truncate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'Work priority conflict history cannot be truncated';
END;
$$;

CREATE TRIGGER work_priority_conflicts_no_truncate
    BEFORE TRUNCATE ON "work_priority_conflicts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_work_priority_conflicts_no_truncate();
