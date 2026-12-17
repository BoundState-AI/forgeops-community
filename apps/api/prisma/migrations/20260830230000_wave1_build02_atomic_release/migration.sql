-- BUILD-02 atomic release. This migration adds only common build-intake
-- identities and DRAFT aggregate roots. It does not fabricate requirements,
-- baselines, schemes, pilot/application cases, work-item scheduling, process
-- families, operations, classification, visibility, or production authority.

-- Candidate keys for exact immutable release-revision bindings.
CREATE UNIQUE INDEX "build_initiation_revisions_org_build_id_key"
  ON "build_initiation_revisions"(
    "organization_id", "build_initiation_id", "build_initiation_revision_id"
  );
CREATE UNIQUE INDEX "build_initiation_revisions_org_id_key"
  ON "build_initiation_revisions"("organization_id", "build_initiation_revision_id");

-- Projects predate the repository-wide transaction provenance convention.
-- BUILD-02 needs the newly created common project to prove same-transaction
-- membership in the release graph, while existing projects receive only this
-- migration transaction's provenance value.
ALTER TABLE "projects"
  ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();

CREATE TABLE "builds" (
  "build_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "program_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "source_build_initiation_id" UUID NOT NULL,
  "source_initiation_revision_id" UUID NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "builds_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_program_fkey" FOREIGN KEY ("organization_id", "program_id")
    REFERENCES "programs"("organization_id", "program_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_project_fkey" FOREIGN KEY ("organization_id", "program_id", "project_id")
    REFERENCES "projects"("organization_id", "program_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_initiation_fkey" FOREIGN KEY ("organization_id", "source_build_initiation_id")
    REFERENCES "build_initiations"("organization_id", "build_initiation_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_initiation_revision_fkey" FOREIGN KEY (
    "organization_id", "source_build_initiation_id", "source_initiation_revision_id"
  ) REFERENCES "build_initiation_revisions"(
    "organization_id", "build_initiation_id", "build_initiation_revision_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "builds_creator_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "builds_org_id_key" ON "builds"("organization_id", "build_id");
CREATE UNIQUE INDEX "builds_org_initiation_key"
  ON "builds"("organization_id", "source_build_initiation_id");
CREATE UNIQUE INDEX "builds_org_initiation_revision_key"
  ON "builds"(
    "organization_id", "source_build_initiation_id", "source_initiation_revision_id"
  );
CREATE UNIQUE INDEX "builds_org_project_id_key"
  ON "builds"("organization_id", "project_id", "build_id");

CREATE TABLE "build_source_sets" (
  "build_source_set_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "build_id" UUID NOT NULL,
  "state" VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "build_source_sets_state_check" CHECK ("state" = 'DRAFT'),
  CONSTRAINT "build_source_sets_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_source_sets_creator_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_source_sets_creator_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "build_source_sets_org_id_key"
  ON "build_source_sets"("organization_id", "build_source_set_id");
CREATE UNIQUE INDEX "build_source_sets_org_build_key"
  ON "build_source_sets"("organization_id", "build_id");
CREATE UNIQUE INDEX "build_source_sets_org_project_id_key"
  ON "build_source_sets"("organization_id", "project_id", "build_source_set_id");
CREATE UNIQUE INDEX "build_source_sets_org_project_build_id_key"
  ON "build_source_sets"("organization_id", "project_id", "build_id", "build_source_set_id");
CREATE UNIQUE INDEX "build_source_sets_org_project_build_key"
  ON "build_source_sets"("organization_id", "project_id", "build_id");

CREATE TABLE "build_source_set_entries" (
  "build_source_set_entry_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "source_set_id" UUID NOT NULL,
  "ordinal" INTEGER NOT NULL,
  "kind" VARCHAR(40) NOT NULL,
  "title" VARCHAR(300) NOT NULL,
  "reference" VARCHAR(300),
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "build_source_set_entries_ordinal_check" CHECK ("ordinal" >= 1),
  CONSTRAINT "build_source_set_entries_kind_check" CHECK ("kind" IN (
    'DRAWING', 'SPECIFICATION', 'STATEMENT_OF_WORK', 'PROCESS_PLAN',
    'INSPECTION_PLAN', 'CUSTOMER_DOCUMENT', 'OTHER'
  )),
  CONSTRAINT "build_source_set_entries_title_check" CHECK (length(btrim("title")) > 0),
  CONSTRAINT "build_source_set_entries_set_fkey" FOREIGN KEY (
    "organization_id", "project_id", "source_set_id"
  ) REFERENCES "build_source_sets"(
    "organization_id", "project_id", "build_source_set_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "build_source_set_entries_org_id_key"
  ON "build_source_set_entries"("organization_id", "build_source_set_entry_id");
CREATE UNIQUE INDEX "build_source_set_entries_org_set_ordinal_key"
  ON "build_source_set_entries"("organization_id", "source_set_id", "ordinal");

CREATE TABLE "tailoring_efforts" (
  "tailoring_effort_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "build_id" UUID NOT NULL,
  "state" VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  "explicit_unknowns_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "tailoring_efforts_state_check" CHECK ("state" = 'DRAFT'),
  CONSTRAINT "tailoring_efforts_unknowns_check" CHECK (
    "forgeops_build02_unknowns_json_is_valid"("explicit_unknowns_json")
  ),
  CONSTRAINT "tailoring_efforts_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "tailoring_efforts_creator_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "tailoring_efforts_creator_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "tailoring_efforts_org_id_key"
  ON "tailoring_efforts"("organization_id", "tailoring_effort_id");
CREATE UNIQUE INDEX "tailoring_efforts_org_build_key"
  ON "tailoring_efforts"("organization_id", "build_id");
CREATE UNIQUE INDEX "tailoring_efforts_org_project_build_id_key"
  ON "tailoring_efforts"("organization_id", "project_id", "build_id", "tailoring_effort_id");
CREATE UNIQUE INDEX "tailoring_efforts_org_project_build_key"
  ON "tailoring_efforts"("organization_id", "project_id", "build_id");

CREATE TABLE "process_assurance_cases" (
  "process_assurance_case_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "build_id" UUID NOT NULL,
  "state" VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  "acceptance_basis" TEXT,
  "evidence_requirements_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "process_assurance_cases_state_check" CHECK ("state" = 'DRAFT'),
  CONSTRAINT "process_assurance_cases_evidence_check" CHECK (
    jsonb_typeof("evidence_requirements_json") = 'array'
  ),
  CONSTRAINT "process_assurance_cases_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "process_assurance_cases_creator_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "process_assurance_cases_creator_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "process_assurance_cases_org_id_key"
  ON "process_assurance_cases"("organization_id", "process_assurance_case_id");
CREATE UNIQUE INDEX "process_assurance_cases_org_build_key"
  ON "process_assurance_cases"("organization_id", "build_id");
CREATE UNIQUE INDEX "process_assurance_cases_org_project_build_id_key"
  ON "process_assurance_cases"(
    "organization_id", "project_id", "build_id", "process_assurance_case_id"
  );
CREATE UNIQUE INDEX "process_assurance_cases_org_project_build_key"
  ON "process_assurance_cases"("organization_id", "project_id", "build_id");

CREATE TABLE "work_plans" (
  "work_plan_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "build_id" UUID NOT NULL,
  "state" VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  "route_summary" TEXT,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "work_plans_state_check" CHECK ("state" = 'DRAFT'),
  CONSTRAINT "work_plans_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "work_plans_creator_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "work_plans_creator_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "work_plans_org_id_key" ON "work_plans"("organization_id", "work_plan_id");
CREATE UNIQUE INDEX "work_plans_org_build_key" ON "work_plans"("organization_id", "build_id");
CREATE UNIQUE INDEX "work_plans_org_project_build_id_key"
  ON "work_plans"("organization_id", "project_id", "build_id", "work_plan_id");
CREATE UNIQUE INDEX "work_plans_org_project_build_key"
  ON "work_plans"("organization_id", "project_id", "build_id");

-- A BUILD_INITIATION traveler is an intentionally incomplete DRAFT. It has no
-- process family, baseline, visibility claim, operation, or production release
-- authority. Every pre-existing MES3 traveler stays on the strict MES3 branch.
ALTER TABLE "traveler_definitions"
  ALTER COLUMN "process_family" DROP NOT NULL,
  ALTER COLUMN "visibility_json" DROP NOT NULL,
  ADD COLUMN "origin_type" VARCHAR(32) NOT NULL DEFAULT 'MES3',
  ADD COLUMN "source_build_id" UUID;
ALTER TABLE "traveler_definitions"
  DROP CONSTRAINT "traveler_definitions_family_check",
  DROP CONSTRAINT "traveler_definitions_visibility_check",
  ADD CONSTRAINT "traveler_definitions_origin_shape_check" CHECK (
    (
      "origin_type" = 'MES3'
      AND "process_family" IS NOT NULL
      AND length(btrim("process_family")) > 0
      AND "visibility_json" IS NOT NULL
      AND mes3_visibility_is_synthetic(
        "visibility_json", "production_release_state"
      ) IS TRUE
      AND "source_build_id" IS NULL
    ) OR (
      "origin_type" = 'BUILD_INITIATION'
      AND "production_release_state" = 'NOT_AUTHORIZED'
      AND "source_build_id" IS NOT NULL
      AND (
        (
          "process_family" IS NULL
          AND "current_released_revision_id" IS NULL
          AND "visibility_json" IS NULL
        ) OR (
          "process_family" IS NOT NULL
          AND length(btrim("process_family")) > 0
          AND "visibility_json" IS NOT NULL
          AND mes3_visibility_is_synthetic(
            "visibility_json", "production_release_state"
          ) IS TRUE
        )
      )
    )
  ),
  ADD CONSTRAINT "traveler_definitions_source_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "source_build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "traveler_definitions_org_source_build_key"
  ON "traveler_definitions"("organization_id", "source_build_id")
  WHERE "source_build_id" IS NOT NULL;

ALTER TABLE "traveler_revisions"
  ALTER COLUMN "process_family" DROP NOT NULL,
  ALTER COLUMN "process_baseline_id" DROP NOT NULL,
  ALTER COLUMN "visibility_json" DROP NOT NULL,
  ADD COLUMN "origin_type" VARCHAR(32) NOT NULL DEFAULT 'MES3',
  ADD COLUMN "build_initiation_revision_id" UUID,
  ADD COLUMN "work_plan_id" UUID;
ALTER TABLE "traveler_revisions"
  DROP CONSTRAINT "traveler_revisions_family_check",
  DROP CONSTRAINT "traveler_revisions_visibility_check",
  ADD CONSTRAINT "traveler_revisions_origin_shape_check" CHECK (
    (
      "origin_type" = 'MES3'
      AND "process_family" IS NOT NULL
      AND length(btrim("process_family")) > 0
      AND "process_baseline_id" IS NOT NULL
      AND "visibility_json" IS NOT NULL
      AND mes3_visibility_is_synthetic(
        "visibility_json", "production_release_state"
      ) IS TRUE
      AND "build_initiation_revision_id" IS NULL
      AND "work_plan_id" IS NULL
    ) OR (
      "origin_type" = 'BUILD_INITIATION'
      AND "production_release_state" = 'NOT_AUTHORIZED'
      AND "build_initiation_revision_id" IS NOT NULL
      AND "work_plan_id" IS NOT NULL
      AND (
        (
          "state" = 'DRAFT'
          AND "revision_number" = 1
          AND "previous_revision_id" IS NULL
          AND "process_family" IS NULL
          AND "process_baseline_id" IS NULL
          AND "derivation_relationship_id" IS NULL
          AND "visibility_json" IS NULL
        ) OR (
          "process_family" IS NOT NULL
          AND length(btrim("process_family")) > 0
          AND "process_baseline_id" IS NOT NULL
          AND "visibility_json" IS NOT NULL
          AND mes3_visibility_is_synthetic(
            "visibility_json", "production_release_state"
          ) IS TRUE
        )
      )
    )
  ),
  ADD CONSTRAINT "traveler_revisions_build_initiation_revision_fkey" FOREIGN KEY (
    "organization_id", "build_initiation_revision_id"
  ) REFERENCES "build_initiation_revisions"(
    "organization_id", "build_initiation_revision_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "traveler_revisions_work_plan_fkey" FOREIGN KEY (
    "organization_id", "work_plan_id"
  ) REFERENCES "work_plans"("organization_id", "work_plan_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- The MES3 guards predate BUILD-02 and intentionally allow only baseline/digest
-- edits on a draft. A BUILD intake has one additional, one-way transition:
-- establish its family and synthetic visibility together while it is still a
-- draft. Keep the original MES3 guards for every other update.
CREATE OR REPLACE FUNCTION forgeops_build02_guard_definition_maturation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'process_family' - 'visibility_json' - 'updated_at' - 'transaction_id'
     IS DISTINCT FROM
     to_jsonb(OLD) - 'process_family' - 'visibility_json' - 'updated_at' - 'transaction_id'
     OR mes3_visibility_is_synthetic(
       NEW."visibility_json", NEW."production_release_state"
     ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'BUILD_INITIATION traveler definition maturation is malformed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER "mes3_b_definitions_update_guard" ON "traveler_definitions";
CREATE TRIGGER "mes3_b_definitions_update_guard"
BEFORE UPDATE ON "traveler_definitions"
FOR EACH ROW
WHEN (NOT (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."current_released_revision_id" IS NULL
  AND NEW."current_released_revision_id" IS NULL
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
))
EXECUTE FUNCTION mes3_guard_definition_update();
CREATE TRIGGER "forgeops_build02_a_definition_maturation_guard"
BEFORE UPDATE ON "traveler_definitions"
FOR EACH ROW
WHEN (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."current_released_revision_id" IS NULL
  AND NEW."current_released_revision_id" IS NULL
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
)
EXECUTE FUNCTION forgeops_build02_guard_definition_maturation();

CREATE OR REPLACE FUNCTION forgeops_build02_guard_revision_maturation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW)
       - 'process_family' - 'visibility_json' - 'process_baseline_id'
       - 'content_digest_sha256' - 'updated_at' - 'transaction_id'
     IS DISTINCT FROM
     to_jsonb(OLD)
       - 'process_family' - 'visibility_json' - 'process_baseline_id'
       - 'content_digest_sha256' - 'updated_at' - 'transaction_id'
     OR NEW."process_baseline_id" IS NULL
     OR mes3_visibility_is_synthetic(
       NEW."visibility_json", NEW."production_release_state"
     ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'BUILD_INITIATION traveler revision maturation is malformed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER "mes3_b_revisions_update_guard" ON "traveler_revisions";
CREATE TRIGGER "mes3_b_revisions_update_guard"
BEFORE UPDATE ON "traveler_revisions"
FOR EACH ROW
WHEN (NOT (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."state" = 'DRAFT'
  AND NEW."state" = 'DRAFT'
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
))
EXECUTE FUNCTION mes3_guard_revision_update();
CREATE TRIGGER "forgeops_build02_a_revision_maturation_guard"
BEFORE UPDATE ON "traveler_revisions"
FOR EACH ROW
WHEN (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."state" = 'DRAFT'
  AND NEW."state" = 'DRAFT'
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
)
EXECUTE FUNCTION forgeops_build02_guard_revision_maturation();

-- A definition update normally represents a release pointer advance. BUILD-02
-- maturation instead reuses the exact authenticated draft-update audit written
-- for its bound revision.
CREATE OR REPLACE FUNCTION forgeops_build02_require_definition_maturation_activity()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  revision_id UUID;
BEGIN
  SELECT revision."traveler_revision_id"
    INTO revision_id
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."definition_id" = NEW."traveler_definition_id"
     AND revision."state" = 'DRAFT'
     AND revision."process_family" = NEW."process_family"
     AND revision."visibility_json" = NEW."visibility_json"
     AND revision."transaction_id" = txid_current();

  IF revision_id IS NULL OR NOT EXISTS (
    SELECT 1
      FROM "activity_events" event
      JOIN "auth_sessions" session
        ON session."organization_id" = event."organization_id"
       AND session."person_id" = event."actor_person_id"
       AND session."auth_session_id" = event."actor_session_id"
     WHERE event."organization_id" = NEW."organization_id"
       AND event."action" = 'mes.traveler.draft.update'
       AND event."object_type" = 'TravelerRevision'
       AND event."object_id" = revision_id
       AND event."actor_person_id" IS NOT NULL
       AND event."actor_session_id" IS NOT NULL
       AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'traveler_definitions requires exact ActivityEvent mes.traveler.draft.update in the same transaction';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER "mes3_definitions_require_activity" ON "traveler_definitions";
CREATE CONSTRAINT TRIGGER "mes3_definitions_require_activity"
AFTER INSERT ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER "mes3_definitions_require_activity_update"
AFTER UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (NOT (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."current_released_revision_id" IS NULL
  AND NEW."current_released_revision_id" IS NULL
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
))
EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER "forgeops_build02_definition_maturation_requires_activity"
AFTER UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (
  OLD."origin_type" = 'BUILD_INITIATION'
  AND NEW."origin_type" = 'BUILD_INITIATION'
  AND OLD."current_released_revision_id" IS NULL
  AND NEW."current_released_revision_id" IS NULL
  AND OLD."process_family" IS NULL
  AND OLD."visibility_json" IS NULL
  AND NEW."process_family" IS NOT NULL
  AND NEW."visibility_json" IS NOT NULL
)
EXECUTE FUNCTION forgeops_build02_require_definition_maturation_activity();

-- The MES3 release-integrity function assumes every definition UPDATE advances
-- current_released_revision_id. BUILD-02 introduces a separate family/
-- visibility maturation update, so keep that guard scoped to actual pointer
-- transitions while preserving the original release check unchanged.
DROP TRIGGER "mes3_definitions_require_release_transaction" ON "traveler_definitions";
CREATE CONSTRAINT TRIGGER "mes3_definitions_require_release_transaction"
AFTER UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (
  OLD."current_released_revision_id"
    IS DISTINCT FROM NEW."current_released_revision_id"
)
EXECUTE FUNCTION mes3_require_release_transaction_integrity();

-- The family/visibility pair must mature atomically across the definition and
-- every bound revision. Mature drafts also require a baseline and at least one
-- operation; incomplete intake drafts require all three fields to stay null.
CREATE OR REPLACE FUNCTION forgeops_build02_require_traveler_pair()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  definition RECORD;
  target_organization_id UUID;
  target_definition_id UUID;
BEGIN
  IF TG_TABLE_NAME = 'traveler_definitions' THEN
    target_organization_id := NEW."organization_id";
    target_definition_id := NEW."traveler_definition_id";
  ELSIF TG_TABLE_NAME = 'traveler_revisions' THEN
    target_organization_id := NEW."organization_id";
    target_definition_id := NEW."definition_id";
  ELSE
    SELECT revision."organization_id", revision."definition_id"
      INTO target_organization_id, target_definition_id
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = CASE
       WHEN TG_OP = 'DELETE' THEN OLD."organization_id" ELSE NEW."organization_id"
     END
       AND revision."traveler_revision_id" = CASE
         WHEN TG_OP = 'DELETE' THEN OLD."revision_id" ELSE NEW."revision_id"
       END;
  END IF;

  SELECT row.*
    INTO definition
    FROM "traveler_definitions" row
   WHERE row."organization_id" = target_organization_id
     AND row."traveler_definition_id" = target_definition_id;

  IF NOT FOUND OR definition."origin_type" <> 'BUILD_INITIATION' THEN
    RETURN NEW;
  END IF;

  IF definition."process_family" IS NULL THEN
    IF definition."visibility_json" IS NOT NULL OR EXISTS (
      SELECT 1
        FROM "traveler_revisions" revision
       WHERE revision."organization_id" = definition."organization_id"
         AND revision."definition_id" = definition."traveler_definition_id"
         AND (
           revision."state" <> 'DRAFT'
           OR revision."revision_number" <> 1
           OR revision."previous_revision_id" IS NOT NULL
           OR revision."process_family" IS NOT NULL
           OR revision."process_baseline_id" IS NOT NULL
           OR revision."visibility_json" IS NOT NULL
         )
    ) OR EXISTS (
      SELECT 1
        FROM "traveler_revisions" revision
        JOIN "traveler_revision_operations" operation
          ON operation."organization_id" = revision."organization_id"
         AND operation."revision_id" = revision."traveler_revision_id"
       WHERE revision."organization_id" = definition."organization_id"
         AND revision."definition_id" = definition."traveler_definition_id"
    ) THEN
      RAISE EXCEPTION 'BUILD_INITIATION traveler intake must remain atomically incomplete';
    END IF;
  ELSIF definition."visibility_json" IS NULL
     OR mes3_visibility_is_synthetic(
       definition."visibility_json", definition."production_release_state"
     ) IS DISTINCT FROM TRUE
     OR EXISTS (
    SELECT 1
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = definition."organization_id"
       AND revision."definition_id" = definition."traveler_definition_id"
       AND (
         revision."process_family" IS DISTINCT FROM definition."process_family"
         OR revision."process_baseline_id" IS NULL
         OR revision."visibility_json" IS DISTINCT FROM definition."visibility_json"
         OR mes3_visibility_is_synthetic(
           revision."visibility_json", revision."production_release_state"
         ) IS DISTINCT FROM TRUE
         OR NOT EXISTS (
           SELECT 1
             FROM "traveler_revision_operations" operation
            WHERE operation."organization_id" = revision."organization_id"
              AND operation."revision_id" = revision."traveler_revision_id"
         )
       )
  ) THEN
    RAISE EXCEPTION 'BUILD_INITIATION traveler definition/revision maturation must be atomic';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "forgeops_build02_definitions_require_pair"
AFTER INSERT OR UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_require_traveler_pair();
CREATE CONSTRAINT TRIGGER "forgeops_build02_revisions_require_pair"
AFTER INSERT OR UPDATE ON "traveler_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_require_traveler_pair();
CREATE CONSTRAINT TRIGGER "forgeops_build02_operations_require_pair"
AFTER INSERT OR UPDATE OR DELETE ON "traveler_revision_operations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_require_traveler_pair();

CREATE OR REPLACE FUNCTION mes3_validate_revision_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  definition_family TEXT;
  definition_origin TEXT;
  definition_build UUID;
  revision_build UUID;
  plan_build UUID;
  previous_definition UUID;
  previous_number INTEGER;
  previous_state "traveler_revision_state";
  previous_origin TEXT;
  previous_build_initiation_revision_id UUID;
  previous_work_plan_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || NEW."definition_id"::text
  ));

  IF NEW."state" <> 'DRAFT'
     OR NEW."derivation_relationship_id" IS NOT NULL
     OR NEW."released_at" IS NOT NULL
     OR NEW."released_by_person_id" IS NOT NULL
     OR NEW."released_by_session_id" IS NOT NULL
     OR NEW."superseded_at" IS NOT NULL
     OR NEW."superseded_by_revision_id" IS NOT NULL
     OR NEW."superseded_by_person_id" IS NOT NULL
     OR NEW."superseded_by_session_id" IS NOT NULL THEN
    RAISE EXCEPTION 'Traveler revisions are created only as unreleased DRAFT records';
  END IF;

  SELECT definition."process_family", definition."origin_type", definition."source_build_id"
    INTO definition_family, definition_origin, definition_build
    FROM "traveler_definitions" definition
   WHERE definition."organization_id" = NEW."organization_id"
     AND definition."project_id" = NEW."project_id"
     AND definition."traveler_definition_id" = NEW."definition_id";

  IF NEW."origin_type" = 'BUILD_INITIATION' THEN
    SELECT revision."build_id" INTO revision_build
      FROM "build_initiation_revisions" snapshot
      JOIN "builds" revision
        ON revision."organization_id" = snapshot."organization_id"
       AND revision."source_build_initiation_id" = snapshot."build_initiation_id"
       AND revision."source_initiation_revision_id" = snapshot."build_initiation_revision_id"
     WHERE snapshot."organization_id" = NEW."organization_id"
       AND snapshot."build_initiation_revision_id" = NEW."build_initiation_revision_id";
    SELECT plan."build_id" INTO plan_build
      FROM "work_plans" plan
     WHERE plan."organization_id" = NEW."organization_id"
       AND plan."project_id" = NEW."project_id"
       AND plan."work_plan_id" = NEW."work_plan_id";
    IF definition_origin <> 'BUILD_INITIATION'
       OR definition_build IS NULL
       OR revision_build IS DISTINCT FROM definition_build
       OR plan_build IS DISTINCT FROM definition_build
       OR definition_family IS DISTINCT FROM NEW."process_family" THEN
      RAISE EXCEPTION 'BUILD_INITIATION traveler draft graph binding is invalid';
    END IF;
  ELSIF NEW."origin_type" <> 'MES3'
        OR definition_origin <> 'MES3'
        OR definition_family IS NULL
        OR definition_family <> NEW."process_family" THEN
    RAISE EXCEPTION 'Traveler revision definition/project/process-family binding is invalid';
  END IF;

  IF NEW."revision_number" = 1 THEN
    IF NEW."previous_revision_id" IS NOT NULL THEN
      RAISE EXCEPTION 'The first traveler revision cannot name a predecessor';
    END IF;
  ELSE
    IF NEW."previous_revision_id" IS NULL THEN
      RAISE EXCEPTION 'A successor traveler revision requires its exact predecessor';
    END IF;
    SELECT previous."definition_id", previous."revision_number", previous."state",
           previous."origin_type", previous."build_initiation_revision_id", previous."work_plan_id"
      INTO previous_definition, previous_number, previous_state, previous_origin,
           previous_build_initiation_revision_id, previous_work_plan_id
      FROM "traveler_revisions" previous
     WHERE previous."organization_id" = NEW."organization_id"
       AND previous."project_id" = NEW."project_id"
       AND previous."traveler_revision_id" = NEW."previous_revision_id";
    IF previous_definition IS NULL
       OR previous_definition <> NEW."definition_id"
       OR previous_number <> NEW."revision_number" - 1
       OR previous_state <> 'RELEASED'
       OR previous_origin IS DISTINCT FROM NEW."origin_type"
       OR previous_build_initiation_revision_id IS DISTINCT FROM NEW."build_initiation_revision_id"
       OR previous_work_plan_id IS DISTINCT FROM NEW."work_plan_id" THEN
      RAISE EXCEPTION 'Traveler successor must follow the current released revision by one';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_guard_definition_origin_binding()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."origin_type" IS DISTINCT FROM OLD."origin_type"
    OR NEW."source_build_id" IS DISTINCT FROM OLD."source_build_id"
  THEN
    RAISE EXCEPTION 'Traveler definition origin/build binding is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_guard_revision_origin_binding()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."origin_type" IS DISTINCT FROM OLD."origin_type"
    OR NEW."build_initiation_revision_id" IS DISTINCT FROM OLD."build_initiation_revision_id"
    OR NEW."work_plan_id" IS DISTINCT FROM OLD."work_plan_id"
  THEN
    RAISE EXCEPTION 'Traveler revision BUILD-02 origin bindings are immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "build02_traveler_definitions_origin_immutable"
BEFORE UPDATE ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_definition_origin_binding();
CREATE TRIGGER "build02_traveler_revisions_origin_immutable"
BEFORE UPDATE ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_revision_origin_binding();

CREATE TABLE "build_release_receipts" (
  "build_release_receipt_id" UUID PRIMARY KEY,
  "contract_version" INTEGER NOT NULL DEFAULT 1,
  "organization_id" UUID NOT NULL,
  "program_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "build_id" UUID NOT NULL,
  "build_initiation_id" UUID NOT NULL,
  "released_initiation_version" INTEGER NOT NULL,
  "draft_digest_sha256" CHAR(64) NOT NULL,
  "validation_digest_sha256" CHAR(64) NOT NULL,
  "acknowledged_unknowns_json" JSONB NOT NULL,
  "source_set_id" UUID NOT NULL,
  "tailoring_effort_id" UUID NOT NULL,
  "process_assurance_case_id" UUID NOT NULL,
  "work_plan_id" UUID NOT NULL,
  "traveler_draft_revision_id" UUID NOT NULL,
  "released_by_person_id" UUID NOT NULL,
  "released_by_session_id" UUID NOT NULL,
  "released_at" TIMESTAMPTZ(6) NOT NULL,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "build_release_receipts_contract_check" CHECK ("contract_version" = 1),
  CONSTRAINT "build_release_receipts_version_check" CHECK ("released_initiation_version" >= 2),
  CONSTRAINT "build_release_receipts_draft_digest_check" CHECK (
    "draft_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "build_release_receipts_validation_digest_check" CHECK (
    "validation_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "build_release_receipts_acknowledged_check" CHECK (
    jsonb_typeof("acknowledged_unknowns_json") = 'array'
  ),
  CONSTRAINT "build_release_receipts_program_fkey" FOREIGN KEY (
    "organization_id", "program_id"
  ) REFERENCES "programs"("organization_id", "program_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_project_fkey" FOREIGN KEY (
    "organization_id", "program_id", "project_id"
  ) REFERENCES "projects"("organization_id", "program_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_build_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id"
  ) REFERENCES "builds"("organization_id", "project_id", "build_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_initiation_fkey" FOREIGN KEY (
    "organization_id", "build_initiation_id"
  ) REFERENCES "build_initiations"("organization_id", "build_initiation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_source_set_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id", "source_set_id"
  ) REFERENCES "build_source_sets"(
    "organization_id", "project_id", "build_id", "build_source_set_id"
  )
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_tailoring_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id", "tailoring_effort_id"
  ) REFERENCES "tailoring_efforts"(
    "organization_id", "project_id", "build_id", "tailoring_effort_id"
  )
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_assurance_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id", "process_assurance_case_id"
  ) REFERENCES "process_assurance_cases"(
    "organization_id", "project_id", "build_id", "process_assurance_case_id"
  )
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_work_plan_fkey" FOREIGN KEY (
    "organization_id", "project_id", "build_id", "work_plan_id"
  ) REFERENCES "work_plans"("organization_id", "project_id", "build_id", "work_plan_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_traveler_revision_fkey" FOREIGN KEY (
    "organization_id", "project_id", "traveler_draft_revision_id"
  ) REFERENCES "traveler_revisions"("organization_id", "project_id", "traveler_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_releaser_fkey" FOREIGN KEY (
    "organization_id", "released_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_release_receipts_releaser_session_fkey" FOREIGN KEY (
    "organization_id", "released_by_person_id", "released_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "build_release_receipts_org_id_key"
  ON "build_release_receipts"("organization_id", "build_release_receipt_id");
CREATE UNIQUE INDEX "build_release_receipts_org_initiation_key"
  ON "build_release_receipts"("organization_id", "build_initiation_id");
CREATE UNIQUE INDEX "build_release_receipts_org_build_key"
  ON "build_release_receipts"("organization_id", "build_id");
CREATE UNIQUE INDEX "build_release_receipts_org_project_build_key"
  ON "build_release_receipts"("organization_id", "project_id", "build_id");
CREATE UNIQUE INDEX "build_release_receipts_source_set_binding_key"
  ON "build_release_receipts"("organization_id", "project_id", "build_id", "source_set_id");
CREATE UNIQUE INDEX "build_release_receipts_tailoring_binding_key"
  ON "build_release_receipts"(
    "organization_id", "project_id", "build_id", "tailoring_effort_id"
  );
CREATE UNIQUE INDEX "build_release_receipts_assurance_binding_key"
  ON "build_release_receipts"(
    "organization_id", "project_id", "build_id", "process_assurance_case_id"
  );
CREATE UNIQUE INDEX "build_release_receipts_work_plan_binding_key"
  ON "build_release_receipts"("organization_id", "project_id", "build_id", "work_plan_id");
CREATE UNIQUE INDEX "build_release_receipts_traveler_binding_key"
  ON "build_release_receipts"(
    "organization_id", "project_id", "traveler_draft_revision_id"
  );

CREATE OR REPLACE FUNCTION forgeops_build02_capture_release_txid()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'projects', 'builds', 'build_source_sets', 'build_source_set_entries', 'tailoring_efforts',
    'process_assurance_cases', 'work_plans', 'build_release_receipts'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION forgeops_build02_capture_release_txid()',
      'build02_' || table_name || '_capture_txid', table_name
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_guard_project_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."transaction_id" IS DISTINCT FROM OLD."transaction_id" THEN
    RAISE EXCEPTION 'Project creation transaction provenance is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "build02_projects_transaction_id_immutable"
BEFORE UPDATE ON "projects"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_project_transaction_id();

CREATE OR REPLACE FUNCTION forgeops_build02_reject_release_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is an immutable BUILD-02 release record', TG_TABLE_NAME
    USING ERRCODE = '23514';
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['builds', 'build_release_receipts'] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_release_record_mutation()',
      'build02_' || table_name || '_immutable', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forgeops_build02_reject_release_record_mutation()',
      'build02_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_guard_released_root_binding()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bound BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'build_source_set_entries' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = CASE
          WHEN TG_OP = 'INSERT' THEN NEW."organization_id" ELSE OLD."organization_id"
        END
        AND receipt."project_id" = CASE
          WHEN TG_OP = 'INSERT' THEN NEW."project_id" ELSE OLD."project_id"
        END
        AND receipt."source_set_id" = CASE
          WHEN TG_OP = 'INSERT' THEN NEW."source_set_id" ELSE OLD."source_set_id"
        END
    ) INTO bound;
    IF bound THEN
      RAISE EXCEPTION 'Released BUILD-02 source entries are immutable' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'build_source_sets' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = OLD."organization_id"
        AND receipt."source_set_id" = OLD."build_source_set_id"
    ) INTO bound;
  ELSIF TG_TABLE_NAME = 'tailoring_efforts' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = OLD."organization_id"
        AND receipt."tailoring_effort_id" = OLD."tailoring_effort_id"
    ) INTO bound;
  ELSIF TG_TABLE_NAME = 'process_assurance_cases' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = OLD."organization_id"
        AND receipt."process_assurance_case_id" = OLD."process_assurance_case_id"
    ) INTO bound;
  ELSIF TG_TABLE_NAME = 'work_plans' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = OLD."organization_id"
        AND receipt."work_plan_id" = OLD."work_plan_id"
    ) INTO bound;
  END IF;

  IF bound AND TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Released BUILD-02 aggregate identity/provenance is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF bound AND (
    NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
    OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
    OR NEW."build_id" IS DISTINCT FROM OLD."build_id"
    OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
    OR NEW."created_by_session_id" IS DISTINCT FROM OLD."created_by_session_id"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    OR NEW."transaction_id" IS DISTINCT FROM OLD."transaction_id"
  ) THEN
    RAISE EXCEPTION 'Released BUILD-02 aggregate identity/provenance is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "build02_source_sets_binding_immutable"
BEFORE UPDATE OR DELETE ON "build_source_sets"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_released_root_binding();
CREATE TRIGGER "build02_source_entries_immutable"
BEFORE INSERT OR UPDATE OR DELETE ON "build_source_set_entries"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_released_root_binding();
CREATE TRIGGER "build02_source_entries_no_truncate"
BEFORE TRUNCATE ON "build_source_set_entries"
FOR EACH STATEMENT EXECUTE FUNCTION forgeops_build02_reject_release_record_mutation();
CREATE TRIGGER "build02_tailoring_binding_immutable"
BEFORE UPDATE OR DELETE ON "tailoring_efforts"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_released_root_binding();
CREATE TRIGGER "build02_assurance_binding_immutable"
BEFORE UPDATE OR DELETE ON "process_assurance_cases"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_released_root_binding();
CREATE TRIGGER "build02_work_plan_binding_immutable"
BEFORE UPDATE OR DELETE ON "work_plans"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_guard_released_root_binding();

-- If callers force the release constraint IMMEDIATE, they must not mutate a
-- dependency after the receipt has already passed validation in that same
-- transaction. Later lifecycle transactions remain free to mature governed
-- roots, including the traveler intake.
CREATE OR REPLACE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  staged BOOLEAN := false;
BEGIN
  IF TG_TABLE_NAME = 'projects' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."project_id" = OLD."project_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'build_source_set_entries' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."project_id" = OLD."project_id"
         AND receipt."source_set_id" = OLD."source_set_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'build_source_sets' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."source_set_id" = OLD."build_source_set_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'tailoring_efforts' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."tailoring_effort_id" = OLD."tailoring_effort_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'process_assurance_cases' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."process_assurance_case_id" = OLD."process_assurance_case_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'work_plans' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."work_plan_id" = OLD."work_plan_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'traveler_revisions' THEN
    SELECT EXISTS (
      SELECT 1 FROM "build_release_receipts" receipt
       WHERE receipt."organization_id" = OLD."organization_id"
         AND receipt."project_id" = OLD."project_id"
         AND receipt."traveler_draft_revision_id" = OLD."traveler_revision_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  ELSIF TG_TABLE_NAME = 'traveler_definitions' THEN
    SELECT EXISTS (
      SELECT 1
        FROM "build_release_receipts" receipt
        JOIN "traveler_revisions" revision
          ON revision."organization_id" = receipt."organization_id"
         AND revision."project_id" = receipt."project_id"
         AND revision."traveler_revision_id" = receipt."traveler_draft_revision_id"
       WHERE receipt."organization_id" = OLD."organization_id"
         AND revision."definition_id" = OLD."traveler_definition_id"
         AND receipt."transaction_id" = txid_current()
    ) INTO staged;
  END IF;

  IF staged THEN
    RAISE EXCEPTION 'BUILD-02 release graph cannot change after its receipt is staged'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "build02_projects_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "projects"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_source_sets_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "build_source_sets"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_source_entries_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "build_source_set_entries"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_tailoring_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "tailoring_efforts"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_assurance_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "process_assurance_cases"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_work_plan_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "work_plans"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_traveler_definition_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();
CREATE TRIGGER "build02_traveler_revision_recheck_staged_receipt"
BEFORE UPDATE OR DELETE ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_graph_mutation();

CREATE OR REPLACE FUNCTION forgeops_build02_reject_post_receipt_authority_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  organization UUID := OLD."organization_id";
BEGIN
  IF EXISTS (
    SELECT 1 FROM "build_release_receipts" receipt
     WHERE receipt."organization_id" = organization
       AND receipt."transaction_id" = txid_current()
  ) THEN
    RAISE EXCEPTION 'BUILD-02 release authority cannot change after its receipt is staged'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'programs', 'people', 'auth_sessions', 'auth_identities', 'roles', 'role_assignments'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forgeops_build02_reject_post_receipt_authority_mutation()',
      'build02_' || table_name || '_recheck_staged_receipt', table_name
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_unknown_path_declared(
  unknowns JSONB,
  required_path TEXT
)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(unknowns) = 'array' THEN unknowns ELSE '[]'::jsonb END
    ) declaration
    WHERE declaration ->> 'path' = required_path
  );
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_release_shape_is_ready(
  draft JSONB,
  unknowns JSONB
)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF jsonb_typeof(draft) IS DISTINCT FROM 'object'
     OR jsonb_typeof(unknowns) IS DISTINCT FROM 'array'
     OR jsonb_typeof(draft -> 'scope') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'product') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'controls') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'team') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'sources') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'process') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'quality') IS DISTINCT FROM 'object'
     OR jsonb_typeof(draft -> 'reviewRelease') IS DISTINCT FROM 'object'
     OR draft #>> '{scope,projectName}' IS NULL
     OR draft #>> '{scope,projectDescription}' IS NULL THEN
    RETURN FALSE;
  END IF;

  IF (draft #>> '{scope,customerReference}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'scope.customerReference'))
     OR (draft #>> '{scope,contractReference}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'scope.contractReference'))
     OR (draft #>> '{scope,intendedUse}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'scope.intendedUse'))
     OR (draft #>> '{scope,criticality}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'scope.criticality'))
     OR (draft #>> '{product,partNumber}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.partNumber'))
     OR (draft #>> '{product,revision}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.revision'))
     OR (draft #>> '{product,quantity}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.quantity'))
     OR draft #> '{product,serialLotStrategy}' IS NULL
     OR (COALESCE(draft #>> '{product,serialLotStrategy}', 'UNKNOWN') = 'UNKNOWN'
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.serialLotStrategy'))
     OR (draft #>> '{product,material}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.material'))
     OR (jsonb_typeof(draft #> '{product,drawingReferences}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{product,drawingReferences}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.drawingReferences')))
     OR (jsonb_typeof(draft #> '{product,specificationReferences}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{product,specificationReferences}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'product.specificationReferences')))
     OR draft #> '{controls,governanceClassification}' IS NULL
     OR (COALESCE(draft #>> '{controls,governanceClassification}', 'UNKNOWN') = 'UNKNOWN'
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'controls.governanceClassification'))
     OR draft #> '{controls,exportControlStatus}' IS NULL
     OR (COALESCE(draft #>> '{controls,exportControlStatus}', 'UNKNOWN') IN ('UNKNOWN', 'NOT_EVALUATED')
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'controls.exportControlStatus'))
     OR draft #> '{controls,itarStatus}' IS NULL
     OR (COALESCE(draft #>> '{controls,itarStatus}', 'UNKNOWN') IN ('UNKNOWN', 'NOT_EVALUATED')
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'controls.itarStatus'))
     OR (jsonb_typeof(draft #> '{controls,qualityRegimes}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{controls,qualityRegimes}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'controls.qualityRegimes')))
     OR (draft #>> '{controls,retentionPolicy}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'controls.retentionPolicy'))
     OR (draft #>> '{team,responsibleEngineerPersonId}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.responsibleEngineerPersonId'))
     OR (draft #>> '{team,qualityEngineerPersonId}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.qualityEngineerPersonId'))
     OR (draft #>> '{team,manufacturingEngineerPersonId}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.manufacturingEngineerPersonId'))
     OR (draft #>> '{team,materialsEngineerPersonId}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.materialsEngineerPersonId'))
     OR (jsonb_typeof(draft #> '{team,approverPersonIds}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{team,approverPersonIds}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.approverPersonIds')))
     OR (jsonb_typeof(draft #> '{team,deputyPersonIds}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{team,deputyPersonIds}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'team.deputyPersonIds')))
     OR (jsonb_typeof(draft #> '{sources,plannedSources}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{sources,plannedSources}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'sources.plannedSources')))
     OR (draft #>> '{process,routeSummary}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'process.routeSummary'))
     OR draft #> '{process,coldSprayApplicability}' IS NULL
     OR (COALESCE(draft #>> '{process,coldSprayApplicability}', 'UNKNOWN') = 'UNKNOWN'
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'process.coldSprayApplicability'))
     OR jsonb_typeof(draft #> '{process,equipmentFamilies}') IS DISTINCT FROM 'array'
     OR (draft #>> '{process,coldSprayApplicability}' = 'APPLICABLE'
      AND jsonb_array_length(draft #> '{process,equipmentFamilies}') = 0
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'process.equipmentFamilies'))
     OR (jsonb_typeof(draft #> '{process,outsourcedOperations}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{process,outsourcedOperations}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'process.outsourcedOperations')))
     OR (jsonb_typeof(draft #> '{process,integrations}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{process,integrations}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'process.integrations')))
     OR (draft #>> '{quality,acceptanceBasis}' IS NULL
      AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.acceptanceBasis'))
     OR (jsonb_typeof(draft #> '{quality,evidenceRequirements}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{quality,evidenceRequirements}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.evidenceRequirements')))
     OR (jsonb_typeof(draft #> '{quality,specialProcesses}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{quality,specialProcesses}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.specialProcesses')))
     OR (jsonb_typeof(draft #> '{quality,inspectionRequirements}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{quality,inspectionRequirements}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.inspectionRequirements')))
     OR (jsonb_typeof(draft #> '{quality,ndtRequirements}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{quality,ndtRequirements}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.ndtRequirements')))
     OR (jsonb_typeof(draft #> '{quality,metrologyRequirements}') IS DISTINCT FROM 'array'
      OR (jsonb_array_length(draft #> '{quality,metrologyRequirements}') = 0
       AND NOT forgeops_build02_unknown_path_declared(unknowns, 'quality.metrologyRequirements'))) THEN
    RETURN FALSE;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_build02_require_release_graph()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  receipt RECORD;
  referenced_person_count INTEGER;
  locked_person_count INTEGER;
BEGIN
  SELECT result.* INTO receipt
    FROM "build_release_receipts" result
   WHERE result."organization_id" = NEW."organization_id"
     AND result."build_initiation_id" = NEW."build_initiation_id"
     AND result."released_initiation_version" = NEW."version"
     AND result."program_id" = NEW."program_id"
     AND result."released_by_person_id" = NEW."updated_by_person_id"
     AND result."released_by_session_id" = NEW."updated_by_session_id"
     AND result."released_at" = NEW."released_at"
     AND result."acknowledged_unknowns_json" =
       NEW."draft_json" #> '{reviewRelease,acknowledgedUnknownPaths}'
     AND result."transaction_id" = NEW."transaction_id";

  IF receipt."build_release_receipt_id" IS NULL OR NOT EXISTS (
    SELECT 1
      FROM "builds" build
      JOIN "build_initiation_revisions" snapshot
        ON snapshot."organization_id" = build."organization_id"
       AND snapshot."build_initiation_id" = build."source_build_initiation_id"
       AND snapshot."build_initiation_revision_id" = build."source_initiation_revision_id"
      JOIN "projects" project
        ON project."organization_id" = build."organization_id"
       AND project."program_id" = build."program_id"
       AND project."project_id" = build."project_id"
      JOIN "build_source_sets" sources
        ON sources."organization_id" = build."organization_id"
       AND sources."project_id" = build."project_id"
       AND sources."build_id" = build."build_id"
      JOIN "tailoring_efforts" tailoring
        ON tailoring."organization_id" = build."organization_id"
       AND tailoring."project_id" = build."project_id"
       AND tailoring."build_id" = build."build_id"
      JOIN "process_assurance_cases" assurance
        ON assurance."organization_id" = build."organization_id"
       AND assurance."project_id" = build."project_id"
       AND assurance."build_id" = build."build_id"
      JOIN "work_plans" plan
        ON plan."organization_id" = build."organization_id"
       AND plan."project_id" = build."project_id"
       AND plan."build_id" = build."build_id"
      JOIN "traveler_revisions" traveler
        ON traveler."organization_id" = build."organization_id"
       AND traveler."project_id" = build."project_id"
       AND traveler."traveler_revision_id" = receipt."traveler_draft_revision_id"
       AND traveler."build_initiation_revision_id" = build."source_initiation_revision_id"
       AND traveler."work_plan_id" = plan."work_plan_id"
       AND traveler."origin_type" = 'BUILD_INITIATION'
       AND traveler."state" = 'DRAFT'
      JOIN "traveler_definitions" traveler_definition
        ON traveler_definition."organization_id" = traveler."organization_id"
       AND traveler_definition."project_id" = traveler."project_id"
       AND traveler_definition."traveler_definition_id" = traveler."definition_id"
       AND traveler_definition."origin_type" = 'BUILD_INITIATION'
       AND traveler_definition."source_build_id" = build."build_id"
     WHERE build."organization_id" = NEW."organization_id"
       AND build."build_id" = receipt."build_id"
       AND build."source_build_initiation_id" = NEW."build_initiation_id"
       AND build."source_initiation_revision_id" = snapshot."build_initiation_revision_id"
       AND build."program_id" = NEW."program_id"
       AND build."project_id" = receipt."project_id"
       AND snapshot."program_id" = NEW."program_id"
       AND snapshot."state" = 'RELEASED'
       AND snapshot."version" = NEW."version"
       AND snapshot."updated_by_person_id" = NEW."updated_by_person_id"
       AND snapshot."updated_by_session_id" = NEW."updated_by_session_id"
       AND snapshot."released_at" = NEW."released_at"
       AND snapshot."transaction_id" = NEW."transaction_id"
       AND snapshot."draft_json" = NEW."draft_json"
       AND snapshot."explicit_unknowns_json" = NEW."explicit_unknowns_json"
       AND project."name" = NEW."draft_json" #>> '{scope,projectName}'
       AND project."description" = NEW."draft_json" #>> '{scope,projectDescription}'
       AND project."customer_reference" IS NOT DISTINCT FROM
         NEW."draft_json" #>> '{scope,customerReference}'
       AND project."contract_reference" IS NOT DISTINCT FROM
         NEW."draft_json" #>> '{scope,contractReference}'
       AND project."governance_classification"::text =
         NEW."draft_json" #>> '{controls,governanceClassification}'
       AND project."lead_person_id" IS NOT DISTINCT FROM
         (NEW."draft_json" #>> '{team,responsibleEngineerPersonId}')::uuid
       AND project."status" = 'ACTIVE'
       AND sources."build_source_set_id" = receipt."source_set_id"
       AND sources."state" = 'DRAFT'
       AND tailoring."tailoring_effort_id" = receipt."tailoring_effort_id"
       AND tailoring."state" = 'DRAFT'
       AND tailoring."explicit_unknowns_json" = NEW."explicit_unknowns_json"
       AND assurance."process_assurance_case_id" = receipt."process_assurance_case_id"
       AND assurance."state" = 'DRAFT'
       AND assurance."acceptance_basis" IS NOT DISTINCT FROM
         NEW."draft_json" #>> '{quality,acceptanceBasis}'
       AND assurance."evidence_requirements_json" =
         NEW."draft_json" #> '{quality,evidenceRequirements}'
       AND plan."work_plan_id" = receipt."work_plan_id"
       AND plan."state" = 'DRAFT'
       AND plan."route_summary" IS NOT DISTINCT FROM
         NEW."draft_json" #>> '{process,routeSummary}'
       AND traveler."revision_number" = 1
       AND traveler."previous_revision_id" IS NULL
       AND traveler."process_family" IS NULL
       AND traveler."process_baseline_id" IS NULL
       AND traveler."visibility_json" IS NULL
       AND traveler."content_digest_sha256" = receipt."draft_digest_sha256"
       AND traveler_definition."process_family" IS NULL
       AND traveler_definition."visibility_json" IS NULL
       AND traveler_definition."current_released_revision_id" IS NULL
       AND build."transaction_id" = NEW."transaction_id"
       AND project."transaction_id" = NEW."transaction_id"
       AND sources."transaction_id" = NEW."transaction_id"
       AND tailoring."transaction_id" = NEW."transaction_id"
       AND assurance."transaction_id" = NEW."transaction_id"
       AND plan."transaction_id" = NEW."transaction_id"
       AND traveler."transaction_id" = NEW."transaction_id"
       AND traveler_definition."transaction_id" = NEW."transaction_id"
       AND build."created_by_person_id" = NEW."updated_by_person_id"
       AND build."created_by_session_id" = NEW."updated_by_session_id"
       AND sources."created_by_person_id" = NEW."updated_by_person_id"
       AND sources."created_by_session_id" = NEW."updated_by_session_id"
       AND tailoring."created_by_person_id" = NEW."updated_by_person_id"
       AND tailoring."created_by_session_id" = NEW."updated_by_session_id"
       AND assurance."created_by_person_id" = NEW."updated_by_person_id"
       AND assurance."created_by_session_id" = NEW."updated_by_session_id"
       AND plan."created_by_person_id" = NEW."updated_by_person_id"
       AND plan."created_by_session_id" = NEW."updated_by_session_id"
       AND traveler."created_by_person_id" = NEW."updated_by_person_id"
       AND traveler."created_by_session_id" = NEW."updated_by_session_id"
       AND traveler_definition."created_by_person_id" = NEW."updated_by_person_id"
       AND traveler_definition."created_by_session_id" = NEW."updated_by_session_id"
       AND EXISTS (
         SELECT 1
         FROM "project_memberships" membership
         JOIN "roles" role
           ON role."organization_id" = membership."organization_id"
          AND role."role_id" = membership."role_id"
          AND role."key" = 'PROGRAM_PROJECT_MANAGER'
          AND role."active" = TRUE
         WHERE membership."organization_id" = NEW."organization_id"
           AND membership."project_id" = build."project_id"
           AND membership."person_id" = NEW."updated_by_person_id"
           AND membership."assigned_by_person_id" = NEW."updated_by_person_id"
           AND membership."transaction_id" = NEW."transaction_id"
       )
       AND forgeops_build02_release_shape_is_ready(
         NEW."draft_json", NEW."explicit_unknowns_json"
       )
       AND receipt."acknowledged_unknowns_json" = COALESCE((
         SELECT jsonb_agg(to_jsonb(declaration.value ->> 'path') ORDER BY declaration.ordinal)
         FROM jsonb_array_elements(NEW."explicit_unknowns_json")
           WITH ORDINALITY declaration(value, ordinal)
       ), '[]'::jsonb)
       AND COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'kind', entry."kind",
           'title', entry."title",
           'reference', entry."reference",
           'notes', entry."notes"
         ) ORDER BY entry."ordinal")
         FROM "build_source_set_entries" entry
          WHERE entry."organization_id" = NEW."organization_id"
            AND entry."project_id" = build."project_id"
            AND entry."source_set_id" = sources."build_source_set_id"
            AND entry."transaction_id" = NEW."transaction_id"
       ), '[]'::jsonb) = NEW."draft_json" #> '{sources,plannedSources}'
  ) THEN
    RAISE EXCEPTION 'Build initiation release requires the exact same-transaction BUILD-02 graph'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
    FROM "programs" program
    JOIN "people" actor
      ON actor."organization_id" = program."organization_id"
     AND actor."person_id" = NEW."updated_by_person_id"
     AND actor."status" = 'ACTIVE'
    JOIN "auth_sessions" session
      ON session."organization_id" = actor."organization_id"
     AND session."person_id" = actor."person_id"
     AND session."auth_session_id" = NEW."updated_by_session_id"
     AND session."revoked_at" IS NULL
     AND session."expires_at" > clock_timestamp()
    JOIN "auth_identities" identity
      ON identity."organization_id" = session."organization_id"
     AND identity."person_id" = session."person_id"
     AND identity."auth_identity_id" = session."auth_identity_id"
     AND identity."active" = TRUE
    JOIN "role_assignments" assignment
      ON assignment."organization_id" = actor."organization_id"
     AND assignment."person_id" = actor."person_id"
    JOIN "roles" role
      ON role."organization_id" = assignment."organization_id"
     AND role."role_id" = assignment."role_id"
     AND role."active" = TRUE
     AND role."key" = 'PROGRAM_PROJECT_MANAGER'
   WHERE program."organization_id" = NEW."organization_id"
     AND program."program_id" = NEW."program_id"
     AND program."status" = 'ACTIVE'
   LIMIT 1
   FOR NO KEY UPDATE OF program, actor, session, identity, assignment, role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BUILD-02 release requires active program, identity, session, and manager authority at commit'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO referenced_person_count
  FROM (
    SELECT (NEW."draft_json" #>> path)::uuid AS person_id
    FROM (VALUES
      (ARRAY['team', 'responsibleEngineerPersonId']::text[]),
      (ARRAY['team', 'qualityEngineerPersonId']::text[]),
      (ARRAY['team', 'manufacturingEngineerPersonId']::text[]),
      (ARRAY['team', 'materialsEngineerPersonId']::text[])
    ) paths(path)
    WHERE NEW."draft_json" #>> path IS NOT NULL
    UNION
    SELECT value::uuid
    FROM jsonb_array_elements_text(NEW."draft_json" #> '{team,approverPersonIds}') value
    UNION
    SELECT value::uuid
    FROM jsonb_array_elements_text(NEW."draft_json" #> '{team,deputyPersonIds}') value
    UNION
    SELECT (declaration ->> 'resolutionOwnerPersonId')::uuid
    FROM jsonb_array_elements(NEW."explicit_unknowns_json") declaration
    WHERE declaration ->> 'resolutionOwnerPersonId' IS NOT NULL
  ) referenced;

  SELECT count(*) INTO locked_person_count
  FROM (
    SELECT person."person_id"
    FROM "people" person
    JOIN (
      SELECT (NEW."draft_json" #>> path)::uuid AS person_id
      FROM (VALUES
        (ARRAY['team', 'responsibleEngineerPersonId']::text[]),
        (ARRAY['team', 'qualityEngineerPersonId']::text[]),
        (ARRAY['team', 'manufacturingEngineerPersonId']::text[]),
        (ARRAY['team', 'materialsEngineerPersonId']::text[])
      ) paths(path)
      WHERE NEW."draft_json" #>> path IS NOT NULL
      UNION
      SELECT value::uuid
      FROM jsonb_array_elements_text(NEW."draft_json" #> '{team,approverPersonIds}') value
      UNION
      SELECT value::uuid
      FROM jsonb_array_elements_text(NEW."draft_json" #> '{team,deputyPersonIds}') value
      UNION
      SELECT (declaration ->> 'resolutionOwnerPersonId')::uuid
      FROM jsonb_array_elements(NEW."explicit_unknowns_json") declaration
      WHERE declaration ->> 'resolutionOwnerPersonId' IS NOT NULL
    ) referenced ON referenced.person_id = person."person_id"
    WHERE person."organization_id" = NEW."organization_id"
      AND person."status" = 'ACTIVE'
    FOR NO KEY UPDATE OF person
  ) locked_people;

  IF locked_person_count <> referenced_person_count THEN
    RAISE EXCEPTION 'BUILD-02 release references an unavailable person at commit'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
     WHERE event."organization_id" = NEW."organization_id"
       AND event."action" = 'build.initiation.released'
       AND event."object_type" = 'BuildInitiation'
       AND event."object_id" = NEW."build_initiation_id"
       AND event."actor_person_id" = NEW."updated_by_person_id"
       AND event."actor_session_id" = NEW."updated_by_session_id"
       AND event."details" ->> 'version' = NEW."version"::text
       AND event."details" ->> 'buildId' = receipt."build_id"::text
       AND event."details" ->> 'projectId' = receipt."project_id"::text
       AND event."details" ->> 'draftDigestSha256' = receipt."draft_digest_sha256"
       AND event."details" ->> 'validationDigestSha256' = receipt."validation_digest_sha256"
       AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'BUILD-02 release requires its exact same-transaction initiation audit event'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
     WHERE event."organization_id" = NEW."organization_id"
       AND event."action" = 'build.release.created'
       AND event."object_type" = 'Build'
       AND event."object_id" = receipt."build_id"
       AND event."actor_person_id" = NEW."updated_by_person_id"
       AND event."actor_session_id" = NEW."updated_by_session_id"
       AND event."details" ->> 'buildInitiationId' = NEW."build_initiation_id"::text
       AND event."details" ->> 'releasedInitiationVersion' = NEW."version"::text
       AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'BUILD-02 release graph requires an exact same-transaction ActivityEvent'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "build_initiations_release_requires_graph"
AFTER UPDATE ON "build_initiations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (OLD."state" = 'DRAFT' AND NEW."state" = 'RELEASED')
EXECUTE FUNCTION forgeops_build02_require_release_graph();

CREATE OR REPLACE FUNCTION forgeops_build02_receipt_requires_release()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "build_initiations" initiation
    JOIN "build_initiation_revisions" snapshot
      ON snapshot."organization_id" = initiation."organization_id"
     AND snapshot."build_initiation_id" = initiation."build_initiation_id"
     AND snapshot."version" = initiation."version"
    JOIN "builds" build
      ON build."organization_id" = initiation."organization_id"
     AND build."source_build_initiation_id" = initiation."build_initiation_id"
     AND build."source_initiation_revision_id" = snapshot."build_initiation_revision_id"
   WHERE initiation."organization_id" = NEW."organization_id"
     AND initiation."build_initiation_id" = NEW."build_initiation_id"
     AND initiation."program_id" = NEW."program_id"
     AND initiation."state" = 'RELEASED'
     AND initiation."version" = NEW."released_initiation_version"
     AND initiation."updated_by_person_id" = NEW."released_by_person_id"
     AND initiation."updated_by_session_id" = NEW."released_by_session_id"
     AND initiation."released_at" = NEW."released_at"
     AND initiation."transaction_id" = NEW."transaction_id"
     AND snapshot."state" = 'RELEASED'
     AND snapshot."program_id" = NEW."program_id"
     AND snapshot."updated_by_person_id" = NEW."released_by_person_id"
     AND snapshot."updated_by_session_id" = NEW."released_by_session_id"
     AND snapshot."released_at" = NEW."released_at"
     AND snapshot."transaction_id" = NEW."transaction_id"
     AND snapshot."draft_json" = initiation."draft_json"
     AND snapshot."explicit_unknowns_json" = initiation."explicit_unknowns_json"
     AND build."build_id" = NEW."build_id"
     AND build."project_id" = NEW."project_id"
     AND build."program_id" = NEW."program_id"
     AND build."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'BUILD-02 receipt requires the exact same-transaction released initiation revision'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "build_release_receipts_require_release"
AFTER INSERT ON "build_release_receipts"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION forgeops_build02_receipt_requires_release();

CREATE OR REPLACE FUNCTION forgeops_build02_build_requires_receipt()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "build_release_receipts" receipt
     WHERE receipt."organization_id" = NEW."organization_id"
       AND receipt."build_id" = NEW."build_id"
       AND receipt."project_id" = NEW."project_id"
       AND receipt."build_initiation_id" = NEW."source_build_initiation_id"
       AND receipt."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'Common Build creation requires its same-transaction immutable release receipt'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "builds_require_release_receipt"
AFTER INSERT ON "builds"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION forgeops_build02_build_requires_receipt();

CREATE OR REPLACE FUNCTION "forgeops_guard_build_initiation_transition"()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."build_initiation_id" IS DISTINCT FROM OLD."build_initiation_id"
     OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."contract_version" IS DISTINCT FROM OLD."contract_version"
     OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
     OR NEW."created_by_session_id" IS DISTINCT FROM OLD."created_by_session_id"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Build initiation identity and creation provenance are immutable.'
      USING ERRCODE = '23514';
  END IF;
  IF OLD."state" = 'RELEASED' THEN
    RAISE EXCEPTION 'Released build initiations are immutable.' USING ERRCODE = '23514';
  END IF;
  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Build initiation updates must increment version exactly once.'
      USING ERRCODE = '23514';
  END IF;
  IF NEW."state" IS DISTINCT FROM OLD."state" AND (
    OLD."state" <> 'DRAFT'
    OR NEW."state" <> 'RELEASED'
    OR NEW."released_at" IS NULL
    OR NEW."program_id" IS DISTINCT FROM OLD."program_id"
    OR NEW."draft_json" IS DISTINCT FROM OLD."draft_json"
    OR NEW."explicit_unknowns_json" IS DISTINCT FROM OLD."explicit_unknowns_json"
    OR NEW."current_step" IS DISTINCT FROM OLD."current_step"
  ) THEN
    RAISE EXCEPTION 'Build initiation release transition is invalid.' USING ERRCODE = '23514';
  END IF;
  IF NEW."state" = 'DRAFT' AND NEW."released_at" IS NOT NULL THEN
    RAISE EXCEPTION 'Draft build initiations cannot have a release timestamp.' USING ERRCODE = '23514';
  END IF;
  NEW."updated_at" := clock_timestamp();
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;
