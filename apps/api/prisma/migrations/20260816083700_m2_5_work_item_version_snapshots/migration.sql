-- M2.5 post-merge review follow-up (P1): append-only WorkItemVersionSnapshot.
-- Adds tenant-keyed, versioned snapshot table for every field consumed by
-- traceability when resolving WORK_ITEM_VERSION relationship pins.
-- Backfills current state of existing work items.
-- Installs an AFTER trigger on work_items to snapshot every committed version.
-- Enforces append-only with UPDATE/DELETE/TRUNCATE triggers.
-- Never edits any prior applied migration.

-- ---------------------------------------------------------------------------
-- Table (tenant-carrying, versioned snapshots)
-- ---------------------------------------------------------------------------

CREATE TABLE "work_item_version_snapshots" (
    "work_item_version_snapshot_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "display_id" VARCHAR(24) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "type" "work_item_type" NOT NULL,
    "state" "work_item_state" NOT NULL,
    "accountable_owner_person_id" UUID,
    "acceptance_criteria" TEXT,
    "snapshot_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_item_version_snapshots_pkey" PRIMARY KEY ("work_item_version_snapshot_id"),
    CONSTRAINT "work_item_version_snapshots_org_id_key" UNIQUE ("organization_id", "work_item_id", "version")
);

CREATE INDEX "work_item_version_snapshots_org_owner_idx"
  ON "work_item_version_snapshots" ("organization_id", "accountable_owner_person_id");

ALTER TABLE "work_item_version_snapshots"
  ADD CONSTRAINT "work_item_version_snapshots_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_item_version_snapshots"
  ADD CONSTRAINT "work_item_version_snapshots_work_item_fkey"
  FOREIGN KEY ("organization_id", "work_item_id")
  REFERENCES "work_items" ("organization_id", "work_item_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_item_version_snapshots"
  ADD CONSTRAINT "work_item_version_snapshots_accountable_owner_fkey"
  FOREIGN KEY ("organization_id", "accountable_owner_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Backfill: capture current version of every existing work item.
-- Uses the live row values as the "version N" snapshot for its current version.
-- ---------------------------------------------------------------------------

INSERT INTO "work_item_version_snapshots"
  ("work_item_version_snapshot_id", "organization_id", "work_item_id", "version",
   "display_id", "title", "description", "type", "state",
   "accountable_owner_person_id", "acceptance_criteria", "snapshot_at")
SELECT
  gen_random_uuid(),
  wi."organization_id",
  wi."work_item_id",
  wi."version",
  wi."display_id",
  wi."title",
  wi."description",
  wi."type",
  wi."state",
  wi."accountable_owner_person_id",
  wi."acceptance_criteria",
  NOW()
FROM "work_items" wi
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Trigger: snapshot NEW after every insert or update. The backfill establishes
-- the current version for rows that predate this migration; future inserts and
-- updates establish their resulting version in the same transaction. A reused
-- version may repeat the exact captured content, but it may never rewrite it.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forgeops_capture_work_item_version_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  inserted_count INTEGER;
BEGIN
  INSERT INTO "work_item_version_snapshots"
    ("work_item_version_snapshot_id", "organization_id", "work_item_id", "version",
     "display_id", "title", "description", "type", "state",
     "accountable_owner_person_id", "acceptance_criteria", "snapshot_at")
  VALUES
    (gen_random_uuid(), NEW."organization_id", NEW."work_item_id", NEW."version",
     NEW."display_id", NEW."title", NEW."description", NEW."type", NEW."state",
     NEW."accountable_owner_person_id", NEW."acceptance_criteria", NOW())
  ON CONFLICT ("organization_id", "work_item_id", "version") DO NOTHING;

  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count = 0 AND NOT EXISTS (
    SELECT 1
      FROM "work_item_version_snapshots" snapshot
     WHERE snapshot."organization_id" = NEW."organization_id"
       AND snapshot."work_item_id" = NEW."work_item_id"
       AND snapshot."version" = NEW."version"
       AND ROW(
         snapshot."display_id",
         snapshot."title",
         snapshot."description",
         snapshot."type",
         snapshot."state",
         snapshot."accountable_owner_person_id",
         snapshot."acceptance_criteria"
       ) IS NOT DISTINCT FROM ROW(
         NEW."display_id",
         NEW."title",
         NEW."description",
         NEW."type",
         NEW."state",
         NEW."accountable_owner_person_id",
         NEW."acceptance_criteria"
       )
  ) THEN
    RAISE EXCEPTION
      'WorkItem % version % cannot be reused with different traceability content',
      NEW."work_item_id",
      NEW."version";
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER work_items_capture_version_snapshot
    AFTER INSERT OR UPDATE ON "work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_capture_work_item_version_snapshot();

-- ---------------------------------------------------------------------------
-- Append-only protection for the snapshot table (like ActivityEvent).
-- UPDATE, DELETE, and TRUNCATE are rejected at the storage layer.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forgeops_work_item_version_snapshots_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'WorkItemVersionSnapshot records are append-only';
END;
$$;

CREATE TRIGGER work_item_version_snapshots_no_update_delete
    BEFORE UPDATE OR DELETE ON "work_item_version_snapshots"
    FOR EACH ROW EXECUTE FUNCTION forgeops_work_item_version_snapshots_append_only();

CREATE TRIGGER work_item_version_snapshots_no_truncate
    BEFORE TRUNCATE ON "work_item_version_snapshots"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_work_item_version_snapshots_append_only();
