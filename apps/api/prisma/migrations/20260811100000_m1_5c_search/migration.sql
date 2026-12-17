-- M1.5c permission-filtered PostgreSQL search.
--
-- The source tables remain authoritative.  The index is deliberately
-- transactional for this first vertical: a work-item write and its searchable
-- representation commit together, so there is no silent lag window in which a
-- result can point at a record that does not exist.  The permission version and
-- explicit index state leave the later asynchronous rebuild path fail-closed.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "search_index_status" AS ENUM ('READY', 'REBUILDING');

CREATE TABLE "search_index_states" (
    "organization_id" UUID NOT NULL,
    "permission_version" INTEGER NOT NULL DEFAULT 1,
    "status" "search_index_status" NOT NULL DEFAULT 'READY',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_index_states_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "search_index_states_permission_version_check" CHECK ("permission_version" > 0)
);

CREATE TABLE "search_documents" (
    "search_document_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "record_type" VARCHAR(64) NOT NULL,
    "record_id" UUID NOT NULL,
    "permission_version" INTEGER NOT NULL,
    "display_id" VARCHAR(64) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "search_text" TEXT NOT NULL,
    "project_id" UUID,
    "state" "work_item_state",
    "type" "work_item_type",
    "priority" "priority_class",
    "target_date" TIMESTAMPTZ(6),
    "accountable_owner_person_id" UUID,
    "requester_person_id" UUID,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "indexed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_documents_pkey" PRIMARY KEY ("search_document_id"),
    CONSTRAINT "search_documents_record_type_present" CHECK (btrim("record_type") <> ''),
    CONSTRAINT "search_documents_permission_version_check" CHECK ("permission_version" > 0),
    CONSTRAINT "search_documents_display_id_present" CHECK (btrim("display_id") <> '')
);

CREATE UNIQUE INDEX "search_documents_organization_id_record_type_record_id_key"
    ON "search_documents" ("organization_id", "record_type", "record_id");

CREATE INDEX "search_documents_organization_id_permission_version_idx"
    ON "search_documents" ("organization_id", "permission_version");

CREATE INDEX "search_documents_organization_id_project_id_idx"
    ON "search_documents" ("organization_id", "project_id");

CREATE INDEX "search_documents_organization_id_state_idx"
    ON "search_documents" ("organization_id", "state");

CREATE INDEX "search_documents_search_text_fts_idx"
    ON "search_documents"
    USING GIN (to_tsvector('simple', "search_text"));

ALTER TABLE "search_index_states"
    ADD CONSTRAINT "search_index_states_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "search_documents"
    ADD CONSTRAINT "search_documents_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "search_documents"
    ADD CONSTRAINT "search_documents_index_state_tenant_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "search_index_states"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_search_index_state_for_organization() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    INSERT INTO "search_index_states" ("organization_id")
    VALUES (NEW."organization_id")
    ON CONFLICT ("organization_id") DO NOTHING;
    RETURN NEW;
END;
$$;

CREATE TRIGGER organizations_search_index_state
    AFTER INSERT ON "organizations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_search_index_state_for_organization();

CREATE FUNCTION forgeops_search_index_work_item() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    current_permission_version INTEGER;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM "search_documents"
         WHERE "organization_id" = OLD."organization_id"
           AND "record_type" = 'WORK_ITEM'
           AND "record_id" = OLD."work_item_id";
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD."organization_id" <> NEW."organization_id" THEN
        DELETE FROM "search_documents"
         WHERE "organization_id" = OLD."organization_id"
           AND "record_type" = 'WORK_ITEM'
           AND "record_id" = OLD."work_item_id";
    END IF;

    INSERT INTO "search_index_states" ("organization_id")
    VALUES (NEW."organization_id")
    ON CONFLICT ("organization_id") DO NOTHING;

    SELECT "permission_version"
      INTO current_permission_version
      FROM "search_index_states"
     WHERE "organization_id" = NEW."organization_id";

    INSERT INTO "search_documents" (
        "search_document_id",
        "organization_id",
        "record_type",
        "record_id",
        "permission_version",
        "display_id",
        "title",
        "search_text",
        "project_id",
        "state",
        "type",
        "priority",
        "target_date",
        "accountable_owner_person_id",
        "requester_person_id",
        "source_updated_at",
        "indexed_at"
    )
    VALUES (
        gen_random_uuid(),
        NEW."organization_id",
        'WORK_ITEM',
        NEW."work_item_id",
        COALESCE(current_permission_version, 1),
        NEW."display_id",
        NEW."title",
        concat_ws(
            ' ',
            NEW."title",
            NEW."description",
            NEW."next_action",
            NEW."acceptance_criteria",
            array_to_string(NEW."tags", ' '),
            NEW."location",
            array_to_string(NEW."required_skills", ' '),
            NEW."external_reference",
            NEW."blocker_description",
            NEW."blocker_impact"
        ),
        NEW."project_id",
        NEW."state",
        NEW."type",
        NEW."priority",
        NEW."target_date",
        NEW."accountable_owner_person_id",
        NEW."requester_person_id",
        NEW."updated_at",
        CURRENT_TIMESTAMP
    )
    ON CONFLICT ("organization_id", "record_type", "record_id") DO UPDATE
    SET "permission_version" = EXCLUDED."permission_version",
        "display_id" = EXCLUDED."display_id",
        "title" = EXCLUDED."title",
        "search_text" = EXCLUDED."search_text",
        "project_id" = EXCLUDED."project_id",
        "state" = EXCLUDED."state",
        "type" = EXCLUDED."type",
        "priority" = EXCLUDED."priority",
        "target_date" = EXCLUDED."target_date",
        "accountable_owner_person_id" = EXCLUDED."accountable_owner_person_id",
        "requester_person_id" = EXCLUDED."requester_person_id",
        "source_updated_at" = EXCLUDED."source_updated_at",
        "indexed_at" = CURRENT_TIMESTAMP;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_items_search_index
    AFTER INSERT OR UPDATE OR DELETE ON "work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_search_index_work_item();

-- Existing organizations and work items must be searchable immediately after
-- the migration. Future rows are maintained by the triggers above.
INSERT INTO "search_index_states" ("organization_id")
SELECT "organization_id" FROM "organizations"
ON CONFLICT ("organization_id") DO NOTHING;

INSERT INTO "search_documents" (
    "search_document_id",
    "organization_id",
    "record_type",
    "record_id",
    "permission_version",
    "display_id",
    "title",
    "search_text",
    "project_id",
    "state",
    "type",
    "priority",
    "target_date",
    "accountable_owner_person_id",
    "requester_person_id",
    "source_updated_at",
    "indexed_at"
)
SELECT
    gen_random_uuid(),
    work."organization_id",
    'WORK_ITEM',
    work."work_item_id",
    state."permission_version",
    work."display_id",
    work."title",
    concat_ws(
        ' ',
        work."title",
        work."description",
        work."next_action",
        work."acceptance_criteria",
        array_to_string(work."tags", ' '),
        work."location",
        array_to_string(work."required_skills", ' '),
        work."external_reference",
        work."blocker_description",
        work."blocker_impact"
    ),
    work."project_id",
    work."state",
    work."type",
    work."priority",
    work."target_date",
    work."accountable_owner_person_id",
    work."requester_person_id",
    work."updated_at",
    CURRENT_TIMESTAMP
FROM "work_items" AS work
JOIN "search_index_states" AS state
  ON state."organization_id" = work."organization_id"
ON CONFLICT ("organization_id", "record_type", "record_id") DO NOTHING;
