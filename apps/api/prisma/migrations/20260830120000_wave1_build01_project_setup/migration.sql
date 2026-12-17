-- BUILD-01: authenticated program/project setup and project-scoped membership.
-- The vocabulary is synthetic/unknown only; it conveys no legal or production authority.

CREATE TYPE "project_governance_classification" AS ENUM ('UNKNOWN', 'SYNTHETIC');

ALTER TABLE "projects"
  ADD COLUMN "customer_reference" VARCHAR(200),
  ADD COLUMN "contract_reference" VARCHAR(200),
  ADD COLUMN "governance_classification" "project_governance_classification" NOT NULL DEFAULT 'UNKNOWN';

ALTER TABLE "projects" DROP CONSTRAINT "projects_program_id_fkey";
ALTER TABLE "projects" DROP CONSTRAINT "projects_lead_person_id_fkey";

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_organization_id_program_id_fkey"
  FOREIGN KEY ("organization_id", "program_id")
  REFERENCES "programs"("organization_id", "program_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_organization_id_lead_person_id_fkey"
  FOREIGN KEY ("organization_id", "lead_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "project_memberships" (
  "project_membership_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "role_id" UUID NOT NULL,
  "assigned_by_person_id" UUID NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

  CONSTRAINT "project_memberships_pkey" PRIMARY KEY ("project_membership_id")
);

CREATE UNIQUE INDEX "project_memberships_organization_id_project_id_person_id_role_id_key"
  ON "project_memberships"("organization_id", "project_id", "person_id", "role_id");

CREATE UNIQUE INDEX "project_memberships_organization_id_project_membership_id_key"
  ON "project_memberships"("organization_id", "project_membership_id");

CREATE INDEX "project_memberships_organization_id_project_id_idx"
  ON "project_memberships"("organization_id", "project_id");

CREATE INDEX "project_memberships_organization_id_person_id_role_id_idx"
  ON "project_memberships"("organization_id", "person_id", "role_id");

ALTER TABLE "project_memberships"
  ADD CONSTRAINT "project_memberships_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_memberships"
  ADD CONSTRAINT "project_memberships_organization_id_project_id_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects"("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_memberships"
  ADD CONSTRAINT "project_memberships_organization_id_person_id_role_id_fkey"
  FOREIGN KEY ("organization_id", "person_id", "role_id")
  REFERENCES "role_assignments"("organization_id", "person_id", "role_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_memberships"
  ADD CONSTRAINT "project_memberships_organization_id_assigned_by_person_id_fkey"
  FOREIGN KEY ("organization_id", "assigned_by_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Audit correlation is a database contract. The existing ActivityEvent insert
-- trigger stamps its own transaction_id; these domain rows receive the same
-- stamp even if a caller attempts to provide another value explicitly.
CREATE FUNCTION "forgeops_wave1_capture_transaction_id"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "project_memberships_capture_transaction_id"
BEFORE INSERT ON "project_memberships"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();

CREATE FUNCTION "forgeops_build01_requires_activity_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  expected_action CONSTANT TEXT := 'programs.project_membership.assign';
  expected_object_type CONSTANT TEXT := 'ProjectMembership';
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "activity_events" event
    WHERE event."organization_id" = NEW."organization_id"
      AND event."action" = expected_action
      AND event."object_type" = expected_object_type
      AND event."object_id" = NEW."project_membership_id"
      AND event."actor_person_id" = NEW."assigned_by_person_id"
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires ActivityEvent % in the same transaction',
      TG_TABLE_NAME,
      expected_action
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "project_memberships_require_activity_event"
AFTER INSERT ON "project_memberships"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "forgeops_build01_requires_activity_event"();

CREATE FUNCTION "forgeops_project_memberships_append_only"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'project memberships are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "project_memberships_no_update_delete"
BEFORE UPDATE OR DELETE ON "project_memberships"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_project_memberships_append_only"();

CREATE TRIGGER "project_memberships_no_truncate"
BEFORE TRUNCATE ON "project_memberships"
FOR EACH STATEMENT
EXECUTE FUNCTION "forgeops_project_memberships_append_only"();
