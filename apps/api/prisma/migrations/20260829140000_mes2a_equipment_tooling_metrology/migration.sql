-- MES2A equipment, tooling, and metrology masters (EQP-01..05, EXT-01..05).
-- Asset/hold rows are controlled projections. History tables are append-only.
-- Adapters remain read/reference only: erp_inventory_mutated and
-- controller_command_issued are constrained false. No CS3 EquipmentConfiguration
-- rewrite and no live Epicor/SprayManager command path.

CREATE TYPE "mes2a_asset_kind" AS ENUM (
  'EQUIPMENT', 'GUN', 'NOZZLE', 'TOOLING', 'FIXTURE', 'METROLOGY'
);
CREATE TYPE "mes2a_lifecycle_state" AS ENUM (
  'CANDIDATE', 'APPROVED', 'IN_SERVICE', 'SUSPENDED', 'QUARANTINED', 'RETIRED'
);
CREATE TYPE "mes2a_hold_state" AS ENUM ('OPEN', 'RELEASED');
CREATE TYPE "mes2a_calibration_validity" AS ENUM (
  'VALID', 'EXPIRED', 'MISSING', 'INDETERMINATE'
);
CREATE TYPE "mes2a_qualification_status" AS ENUM (
  'QUALIFIED', 'EXPIRED', 'MISSING', 'REVOKED', 'INDETERMINATE'
);
CREATE TYPE "mes2a_method_revision_state" AS ENUM ('DRAFT', 'RELEASED', 'SUPERSEDED');
CREATE TYPE "mes2a_maintenance_kind" AS ENUM ('PERFORMED', 'DUE', 'OVERDUE');
CREATE TYPE "mes2a_adapter_kind" AS ENUM ('ERP_WORK_ORDER', 'PROCESS_CONTROLLER');
CREATE TYPE "mes2a_adapter_source_shape" AS ENUM (
  'EPICOR_SHAPED', 'SPRAYMANAGER_SHAPED', 'GENERIC'
);
CREATE TYPE "mes2a_adapter_fallback_mode" AS ENUM ('NONE', 'SIMULATED', 'MANUAL');
CREATE TYPE "mes2a_readiness_status" AS ENUM ('PASS', 'REFUSED');

CREATE TABLE "mes2a_equipment_assets" (
  "mes2a_equipment_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "location" VARCHAR(200) NOT NULL,
  "owner_person_id" UUID,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "configuration_revision" VARCHAR(40) NOT NULL,
  "effective_from" TIMESTAMPTZ(6) NOT NULL,
  "effective_to" TIMESTAMPTZ(6),
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_equipment_assets_pkey" PRIMARY KEY ("mes2a_equipment_asset_id"),
  CONSTRAINT "mes2a_equipment_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("location")) > 0
    AND length(trim("configuration_revision")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_equipment_assets_effective_check" CHECK (
    "effective_to" IS NULL OR "effective_to" > "effective_from"
  ),
  CONSTRAINT "mes2a_equipment_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_equipment_assets_org_id_key"
  ON "mes2a_equipment_assets" ("organization_id", "mes2a_equipment_asset_id");
CREATE UNIQUE INDEX "mes2a_equipment_assets_org_project_id_key"
  ON "mes2a_equipment_assets" ("organization_id", "project_id", "mes2a_equipment_asset_id");
CREATE UNIQUE INDEX "mes2a_equipment_assets_display_key"
  ON "mes2a_equipment_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_equipment_assets_idempotency_key"
  ON "mes2a_equipment_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_equipment_assets_lifecycle_idx"
  ON "mes2a_equipment_assets" ("organization_id", "project_id", "lifecycle_state");
ALTER TABLE "mes2a_equipment_assets"
  ADD CONSTRAINT "mes2a_equipment_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_assets"
  ADD CONSTRAINT "mes2a_equipment_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_assets"
  ADD CONSTRAINT "mes2a_equipment_assets_owner_fkey"
  FOREIGN KEY ("organization_id", "owner_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_assets"
  ADD CONSTRAINT "mes2a_equipment_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_assets"
  ADD CONSTRAINT "mes2a_equipment_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_gun_assets" (
  "mes2a_gun_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "equipment_asset_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "configuration_revision" VARCHAR(40) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_gun_assets_pkey" PRIMARY KEY ("mes2a_gun_asset_id"),
  CONSTRAINT "mes2a_gun_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("configuration_revision")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_gun_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_gun_assets_org_id_key"
  ON "mes2a_gun_assets" ("organization_id", "mes2a_gun_asset_id");
CREATE UNIQUE INDEX "mes2a_gun_assets_org_project_id_key"
  ON "mes2a_gun_assets" ("organization_id", "project_id", "mes2a_gun_asset_id");
CREATE UNIQUE INDEX "mes2a_gun_assets_display_key"
  ON "mes2a_gun_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_gun_assets_idempotency_key"
  ON "mes2a_gun_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_gun_assets_equipment_idx"
  ON "mes2a_gun_assets" ("organization_id", "project_id", "equipment_asset_id");
ALTER TABLE "mes2a_gun_assets"
  ADD CONSTRAINT "mes2a_gun_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_gun_assets"
  ADD CONSTRAINT "mes2a_gun_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_gun_assets"
  ADD CONSTRAINT "mes2a_gun_assets_equipment_fkey"
  FOREIGN KEY ("organization_id", "project_id", "equipment_asset_id")
  REFERENCES "mes2a_equipment_assets" ("organization_id", "project_id", "mes2a_equipment_asset_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_gun_assets"
  ADD CONSTRAINT "mes2a_gun_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_gun_assets"
  ADD CONSTRAINT "mes2a_gun_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_nozzle_assets" (
  "mes2a_nozzle_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "gun_asset_id" UUID,
  "equipment_asset_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "configuration_revision" VARCHAR(40) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_nozzle_assets_pkey" PRIMARY KEY ("mes2a_nozzle_asset_id"),
  CONSTRAINT "mes2a_nozzle_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("configuration_revision")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_nozzle_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_nozzle_assets_org_id_key"
  ON "mes2a_nozzle_assets" ("organization_id", "mes2a_nozzle_asset_id");
CREATE UNIQUE INDEX "mes2a_nozzle_assets_org_project_id_key"
  ON "mes2a_nozzle_assets" ("organization_id", "project_id", "mes2a_nozzle_asset_id");
CREATE UNIQUE INDEX "mes2a_nozzle_assets_display_key"
  ON "mes2a_nozzle_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_nozzle_assets_idempotency_key"
  ON "mes2a_nozzle_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_nozzle_assets_equipment_idx"
  ON "mes2a_nozzle_assets" ("organization_id", "project_id", "equipment_asset_id");
CREATE INDEX "mes2a_nozzle_assets_gun_idx"
  ON "mes2a_nozzle_assets" ("organization_id", "project_id", "gun_asset_id");
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_equipment_fkey"
  FOREIGN KEY ("organization_id", "project_id", "equipment_asset_id")
  REFERENCES "mes2a_equipment_assets" ("organization_id", "project_id", "mes2a_equipment_asset_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_gun_fkey"
  FOREIGN KEY ("organization_id", "project_id", "gun_asset_id")
  REFERENCES "mes2a_gun_assets" ("organization_id", "project_id", "mes2a_gun_asset_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_nozzle_assets"
  ADD CONSTRAINT "mes2a_nozzle_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_equipment_config_revisions" (
  "mes2a_equipment_config_revision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "equipment_asset_id" UUID NOT NULL,
  "revision" VARCHAR(40) NOT NULL,
  "configuration_json" JSONB NOT NULL,
  "effective_from" TIMESTAMPTZ(6) NOT NULL,
  "effective_to" TIMESTAMPTZ(6),
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_equipment_config_revisions_pkey" PRIMARY KEY ("mes2a_equipment_config_revision_id"),
  CONSTRAINT "mes2a_equipment_config_revisions_text_check" CHECK (
    length(trim("revision")) > 0 AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_equipment_config_revisions_json_check" CHECK (
    jsonb_typeof("configuration_json") = 'object'
  ),
  CONSTRAINT "mes2a_equipment_config_revisions_effective_check" CHECK (
    "effective_to" IS NULL OR "effective_to" > "effective_from"
  ),
  CONSTRAINT "mes2a_equipment_config_revisions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_equipment_config_revisions_org_id_key"
  ON "mes2a_equipment_config_revisions" ("organization_id", "mes2a_equipment_config_revision_id");
CREATE UNIQUE INDEX "mes2a_equipment_config_revisions_revision_key"
  ON "mes2a_equipment_config_revisions" ("organization_id", "project_id", "equipment_asset_id", "revision");
CREATE UNIQUE INDEX "mes2a_equipment_config_revisions_idempotency_key"
  ON "mes2a_equipment_config_revisions" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_equipment_config_revisions_equipment_idx"
  ON "mes2a_equipment_config_revisions" ("organization_id", "project_id", "equipment_asset_id", "created_at");
ALTER TABLE "mes2a_equipment_config_revisions"
  ADD CONSTRAINT "mes2a_equipment_config_revisions_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_config_revisions"
  ADD CONSTRAINT "mes2a_equipment_config_revisions_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_config_revisions"
  ADD CONSTRAINT "mes2a_equipment_config_revisions_equipment_fkey"
  FOREIGN KEY ("organization_id", "project_id", "equipment_asset_id")
  REFERENCES "mes2a_equipment_assets" ("organization_id", "project_id", "mes2a_equipment_asset_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_config_revisions"
  ADD CONSTRAINT "mes2a_equipment_config_revisions_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_equipment_config_revisions"
  ADD CONSTRAINT "mes2a_equipment_config_revisions_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_tooling_assets" (
  "mes2a_tooling_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "revision" VARCHAR(40) NOT NULL,
  "setup_instructions" VARCHAR(2000) NOT NULL,
  "applicable_operation_kinds" TEXT[] NOT NULL,
  "torque_orientation_sensitive" BOOLEAN NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_tooling_assets_pkey" PRIMARY KEY ("mes2a_tooling_asset_id"),
  CONSTRAINT "mes2a_tooling_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("revision")) > 0
    AND length(trim("setup_instructions")) > 0
    AND length(trim("idempotency_key")) > 0
    AND cardinality("applicable_operation_kinds") >= 1
  ),
  CONSTRAINT "mes2a_tooling_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_tooling_assets_org_id_key"
  ON "mes2a_tooling_assets" ("organization_id", "mes2a_tooling_asset_id");
CREATE UNIQUE INDEX "mes2a_tooling_assets_org_project_id_key"
  ON "mes2a_tooling_assets" ("organization_id", "project_id", "mes2a_tooling_asset_id");
CREATE UNIQUE INDEX "mes2a_tooling_assets_display_key"
  ON "mes2a_tooling_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_tooling_assets_idempotency_key"
  ON "mes2a_tooling_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_tooling_assets_lifecycle_idx"
  ON "mes2a_tooling_assets" ("organization_id", "project_id", "lifecycle_state");
ALTER TABLE "mes2a_tooling_assets"
  ADD CONSTRAINT "mes2a_tooling_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_tooling_assets"
  ADD CONSTRAINT "mes2a_tooling_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_tooling_assets"
  ADD CONSTRAINT "mes2a_tooling_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_tooling_assets"
  ADD CONSTRAINT "mes2a_tooling_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_fixture_assets" (
  "mes2a_fixture_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "revision" VARCHAR(40) NOT NULL,
  "setup_instructions" VARCHAR(2000) NOT NULL,
  "applicable_operation_kinds" TEXT[] NOT NULL,
  "torque_orientation_sensitive" BOOLEAN NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_fixture_assets_pkey" PRIMARY KEY ("mes2a_fixture_asset_id"),
  CONSTRAINT "mes2a_fixture_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("revision")) > 0
    AND length(trim("setup_instructions")) > 0
    AND length(trim("idempotency_key")) > 0
    AND cardinality("applicable_operation_kinds") >= 1
  ),
  CONSTRAINT "mes2a_fixture_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_fixture_assets_org_id_key"
  ON "mes2a_fixture_assets" ("organization_id", "mes2a_fixture_asset_id");
CREATE UNIQUE INDEX "mes2a_fixture_assets_org_project_id_key"
  ON "mes2a_fixture_assets" ("organization_id", "project_id", "mes2a_fixture_asset_id");
CREATE UNIQUE INDEX "mes2a_fixture_assets_display_key"
  ON "mes2a_fixture_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_fixture_assets_idempotency_key"
  ON "mes2a_fixture_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_fixture_assets_lifecycle_idx"
  ON "mes2a_fixture_assets" ("organization_id", "project_id", "lifecycle_state");
ALTER TABLE "mes2a_fixture_assets"
  ADD CONSTRAINT "mes2a_fixture_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_fixture_assets"
  ADD CONSTRAINT "mes2a_fixture_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_fixture_assets"
  ADD CONSTRAINT "mes2a_fixture_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_fixture_assets"
  ADD CONSTRAINT "mes2a_fixture_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_metrology_assets" (
  "mes2a_metrology_asset_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "lifecycle_state" "mes2a_lifecycle_state" NOT NULL,
  "units" VARCHAR(40) NOT NULL,
  "resolution" VARCHAR(80),
  "uncertainty" VARCHAR(80),
  "current_method_revision_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_metrology_assets_pkey" PRIMARY KEY ("mes2a_metrology_asset_id"),
  CONSTRAINT "mes2a_metrology_assets_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("name")) > 0
    AND length(trim("units")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_metrology_assets_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_metrology_assets_org_id_key"
  ON "mes2a_metrology_assets" ("organization_id", "mes2a_metrology_asset_id");
CREATE UNIQUE INDEX "mes2a_metrology_assets_org_project_id_key"
  ON "mes2a_metrology_assets" ("organization_id", "project_id", "mes2a_metrology_asset_id");
CREATE UNIQUE INDEX "mes2a_metrology_assets_display_key"
  ON "mes2a_metrology_assets" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_metrology_assets_idempotency_key"
  ON "mes2a_metrology_assets" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_metrology_assets_lifecycle_idx"
  ON "mes2a_metrology_assets" ("organization_id", "project_id", "lifecycle_state");
ALTER TABLE "mes2a_metrology_assets"
  ADD CONSTRAINT "mes2a_metrology_assets_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_metrology_assets"
  ADD CONSTRAINT "mes2a_metrology_assets_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_metrology_assets"
  ADD CONSTRAINT "mes2a_metrology_assets_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_metrology_assets"
  ADD CONSTRAINT "mes2a_metrology_assets_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_method_revisions" (
  "mes2a_method_revision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "metrology_asset_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "method_name" VARCHAR(160) NOT NULL,
  "revision" VARCHAR(40) NOT NULL,
  "state" "mes2a_method_revision_state" NOT NULL,
  "required_qualifiers" TEXT[] NOT NULL,
  "units" VARCHAR(40) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_method_revisions_pkey" PRIMARY KEY ("mes2a_method_revision_id"),
  CONSTRAINT "mes2a_method_revisions_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("method_name")) > 0
    AND length(trim("revision")) > 0
    AND length(trim("units")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_method_revisions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_method_revisions_org_id_key"
  ON "mes2a_method_revisions" ("organization_id", "mes2a_method_revision_id");
CREATE UNIQUE INDEX "mes2a_method_revisions_org_project_id_key"
  ON "mes2a_method_revisions" ("organization_id", "project_id", "mes2a_method_revision_id");
CREATE UNIQUE INDEX "mes2a_method_revisions_display_key"
  ON "mes2a_method_revisions" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes2a_method_revisions_asset_revision_key"
  ON "mes2a_method_revisions" ("organization_id", "project_id", "metrology_asset_id", "revision");
CREATE UNIQUE INDEX "mes2a_method_revisions_idempotency_key"
  ON "mes2a_method_revisions" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_method_revisions_metrology_idx"
  ON "mes2a_method_revisions" ("organization_id", "project_id", "metrology_asset_id");
ALTER TABLE "mes2a_method_revisions"
  ADD CONSTRAINT "mes2a_method_revisions_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_method_revisions"
  ADD CONSTRAINT "mes2a_method_revisions_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_method_revisions"
  ADD CONSTRAINT "mes2a_method_revisions_metrology_fkey"
  FOREIGN KEY ("organization_id", "project_id", "metrology_asset_id")
  REFERENCES "mes2a_metrology_assets" ("organization_id", "project_id", "mes2a_metrology_asset_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_method_revisions"
  ADD CONSTRAINT "mes2a_method_revisions_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_method_revisions"
  ADD CONSTRAINT "mes2a_method_revisions_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_calibration_records" (
  "mes2a_calibration_record_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "asset_kind" "mes2a_asset_kind" NOT NULL,
  "asset_id" UUID NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "validity" "mes2a_calibration_validity" NOT NULL,
  "calibrated_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "evidence_record_ids" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_calibration_records_pkey" PRIMARY KEY ("mes2a_calibration_record_id"),
  CONSTRAINT "mes2a_calibration_records_text_check" CHECK (
    length(trim("asset_display_id")) > 0 AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_calibration_records_window_check" CHECK ("expires_at" > "calibrated_at"),
  CONSTRAINT "mes2a_calibration_records_evidence_check" CHECK (
    jsonb_typeof("evidence_record_ids") = 'array'
    AND jsonb_array_length("evidence_record_ids") >= 1
  ),
  CONSTRAINT "mes2a_calibration_records_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_calibration_records_org_id_key"
  ON "mes2a_calibration_records" ("organization_id", "mes2a_calibration_record_id");
CREATE UNIQUE INDEX "mes2a_calibration_records_idempotency_key"
  ON "mes2a_calibration_records" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_calibration_records_asset_idx"
  ON "mes2a_calibration_records" ("organization_id", "project_id", "asset_kind", "asset_id", "commit_time");
CREATE INDEX "mes2a_calibration_records_display_idx"
  ON "mes2a_calibration_records" ("organization_id", "project_id", "asset_display_id", "commit_time");
ALTER TABLE "mes2a_calibration_records"
  ADD CONSTRAINT "mes2a_calibration_records_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_calibration_records"
  ADD CONSTRAINT "mes2a_calibration_records_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_calibration_records"
  ADD CONSTRAINT "mes2a_calibration_records_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_calibration_records"
  ADD CONSTRAINT "mes2a_calibration_records_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_maintenance_records" (
  "mes2a_maintenance_record_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "asset_kind" "mes2a_asset_kind" NOT NULL,
  "asset_id" UUID NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "maintenance_kind" "mes2a_maintenance_kind" NOT NULL,
  "due_at" TIMESTAMPTZ(6),
  "performed_at" TIMESTAMPTZ(6),
  "evidence_record_ids" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_maintenance_records_pkey" PRIMARY KEY ("mes2a_maintenance_record_id"),
  CONSTRAINT "mes2a_maintenance_records_text_check" CHECK (
    length(trim("asset_display_id")) > 0 AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_maintenance_records_timing_check" CHECK (
    ("maintenance_kind" = 'PERFORMED' AND "performed_at" IS NOT NULL)
    OR ("maintenance_kind" IN ('DUE', 'OVERDUE') AND "due_at" IS NOT NULL)
  ),
  CONSTRAINT "mes2a_maintenance_records_evidence_check" CHECK (
    jsonb_typeof("evidence_record_ids") = 'array'
  ),
  CONSTRAINT "mes2a_maintenance_records_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_maintenance_records_org_id_key"
  ON "mes2a_maintenance_records" ("organization_id", "mes2a_maintenance_record_id");
CREATE UNIQUE INDEX "mes2a_maintenance_records_idempotency_key"
  ON "mes2a_maintenance_records" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_maintenance_records_asset_idx"
  ON "mes2a_maintenance_records" ("organization_id", "project_id", "asset_kind", "asset_id", "commit_time");
ALTER TABLE "mes2a_maintenance_records"
  ADD CONSTRAINT "mes2a_maintenance_records_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_maintenance_records"
  ADD CONSTRAINT "mes2a_maintenance_records_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_maintenance_records"
  ADD CONSTRAINT "mes2a_maintenance_records_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_maintenance_records"
  ADD CONSTRAINT "mes2a_maintenance_records_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_qualification_records" (
  "mes2a_qualification_record_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "asset_kind" "mes2a_asset_kind" NOT NULL,
  "asset_id" UUID NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "status" "mes2a_qualification_status" NOT NULL,
  "qualified_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "evidence_record_ids" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_qualification_records_pkey" PRIMARY KEY ("mes2a_qualification_record_id"),
  CONSTRAINT "mes2a_qualification_records_text_check" CHECK (
    length(trim("asset_display_id")) > 0 AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_qualification_records_window_check" CHECK (
    "expires_at" IS NULL OR "expires_at" > "qualified_at"
  ),
  CONSTRAINT "mes2a_qualification_records_evidence_check" CHECK (
    jsonb_typeof("evidence_record_ids") = 'array'
    AND jsonb_array_length("evidence_record_ids") >= 1
  ),
  CONSTRAINT "mes2a_qualification_records_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_qualification_records_org_id_key"
  ON "mes2a_qualification_records" ("organization_id", "mes2a_qualification_record_id");
CREATE UNIQUE INDEX "mes2a_qualification_records_idempotency_key"
  ON "mes2a_qualification_records" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_qualification_records_asset_idx"
  ON "mes2a_qualification_records" ("organization_id", "project_id", "asset_kind", "asset_id", "commit_time");
ALTER TABLE "mes2a_qualification_records"
  ADD CONSTRAINT "mes2a_qualification_records_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_qualification_records"
  ADD CONSTRAINT "mes2a_qualification_records_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_qualification_records"
  ADD CONSTRAINT "mes2a_qualification_records_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_qualification_records"
  ADD CONSTRAINT "mes2a_qualification_records_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_quality_holds" (
  "mes2a_quality_hold_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "asset_kind" "mes2a_asset_kind" NOT NULL,
  "asset_id" UUID NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "state" "mes2a_hold_state" NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "opened_at" TIMESTAMPTZ(6) NOT NULL,
  "released_at" TIMESTAMPTZ(6),
  "opened_by_person_id" UUID NOT NULL,
  "opened_by_session_id" UUID NOT NULL,
  "released_by_person_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_quality_holds_pkey" PRIMARY KEY ("mes2a_quality_hold_id"),
  CONSTRAINT "mes2a_quality_holds_text_check" CHECK (
    length(trim("asset_display_id")) > 0
    AND length(trim("reason")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_quality_holds_release_check" CHECK (
    ("state" = 'OPEN' AND "released_at" IS NULL AND "released_by_person_id" IS NULL)
    OR ("state" = 'RELEASED' AND "released_at" IS NOT NULL AND "released_by_person_id" IS NOT NULL
        AND "released_at" >= "opened_at")
  ),
  CONSTRAINT "mes2a_quality_holds_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_quality_holds_org_id_key"
  ON "mes2a_quality_holds" ("organization_id", "mes2a_quality_hold_id");
CREATE UNIQUE INDEX "mes2a_quality_holds_org_project_id_key"
  ON "mes2a_quality_holds" ("organization_id", "project_id", "mes2a_quality_hold_id");
CREATE UNIQUE INDEX "mes2a_quality_holds_idempotency_key"
  ON "mes2a_quality_holds" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_quality_holds_asset_state_idx"
  ON "mes2a_quality_holds" ("organization_id", "project_id", "asset_kind", "asset_id", "state");
ALTER TABLE "mes2a_quality_holds"
  ADD CONSTRAINT "mes2a_quality_holds_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_quality_holds"
  ADD CONSTRAINT "mes2a_quality_holds_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_quality_holds"
  ADD CONSTRAINT "mes2a_quality_holds_opened_person_fkey"
  FOREIGN KEY ("organization_id", "opened_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_quality_holds"
  ADD CONSTRAINT "mes2a_quality_holds_opened_session_fkey"
  FOREIGN KEY ("organization_id", "opened_by_person_id", "opened_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_quality_holds"
  ADD CONSTRAINT "mes2a_quality_holds_released_person_fkey"
  FOREIGN KEY ("organization_id", "released_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_setup_verifications" (
  "mes2a_setup_verification_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "fixture_or_tooling_asset_id" UUID NOT NULL,
  "asset_kind" VARCHAR(16) NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "operation_instance_id" UUID,
  "torque_value" VARCHAR(40),
  "orientation_value" VARCHAR(40),
  "measured_at" TIMESTAMPTZ(6) NOT NULL,
  "evidence_record_ids" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_setup_verifications_pkey" PRIMARY KEY ("mes2a_setup_verification_id"),
  CONSTRAINT "mes2a_setup_verifications_text_check" CHECK (
    length(trim("asset_display_id")) > 0 AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_setup_verifications_asset_kind_check" CHECK (
    "asset_kind" IN ('FIXTURE', 'TOOLING')
  ),
  CONSTRAINT "mes2a_setup_verifications_evidence_check" CHECK (
    jsonb_typeof("evidence_record_ids") = 'array'
  ),
  CONSTRAINT "mes2a_setup_verifications_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_setup_verifications_org_id_key"
  ON "mes2a_setup_verifications" ("organization_id", "mes2a_setup_verification_id");
CREATE UNIQUE INDEX "mes2a_setup_verifications_idempotency_key"
  ON "mes2a_setup_verifications" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_setup_verifications_asset_idx"
  ON "mes2a_setup_verifications" ("organization_id", "project_id", "fixture_or_tooling_asset_id", "measured_at");
ALTER TABLE "mes2a_setup_verifications"
  ADD CONSTRAINT "mes2a_setup_verifications_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_setup_verifications"
  ADD CONSTRAINT "mes2a_setup_verifications_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_setup_verifications"
  ADD CONSTRAINT "mes2a_setup_verifications_operation_fkey"
  FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
  REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_setup_verifications"
  ADD CONSTRAINT "mes2a_setup_verifications_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_setup_verifications"
  ADD CONSTRAINT "mes2a_setup_verifications_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_substitution_dispositions" (
  "mes2a_substitution_disposition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "original_asset_kind" "mes2a_asset_kind" NOT NULL,
  "original_asset_id" UUID NOT NULL,
  "original_display_id" VARCHAR(120) NOT NULL,
  "replacement_asset_kind" "mes2a_asset_kind" NOT NULL,
  "replacement_asset_id" UUID NOT NULL,
  "replacement_display_id" VARCHAR(120) NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "baseline_impact_ref" VARCHAR(120) NOT NULL,
  "effective_time" TIMESTAMPTZ(6) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_substitution_dispositions_pkey" PRIMARY KEY ("mes2a_substitution_disposition_id"),
  CONSTRAINT "mes2a_substitution_dispositions_text_check" CHECK (
    length(trim("original_display_id")) > 0
    AND length(trim("replacement_display_id")) > 0
    AND length(trim("reason")) > 0
    AND length(trim("baseline_impact_ref")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_substitution_dispositions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_substitution_dispositions_org_id_key"
  ON "mes2a_substitution_dispositions" ("organization_id", "mes2a_substitution_disposition_id");
CREATE UNIQUE INDEX "mes2a_substitution_dispositions_idempotency_key"
  ON "mes2a_substitution_dispositions" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_substitution_dispositions_original_idx"
  ON "mes2a_substitution_dispositions" ("organization_id", "project_id", "original_asset_id", "effective_time");
ALTER TABLE "mes2a_substitution_dispositions"
  ADD CONSTRAINT "mes2a_substitution_dispositions_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_substitution_dispositions"
  ADD CONSTRAINT "mes2a_substitution_dispositions_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_substitution_dispositions"
  ADD CONSTRAINT "mes2a_substitution_dispositions_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_substitution_dispositions"
  ADD CONSTRAINT "mes2a_substitution_dispositions_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_adapter_observations" (
  "mes2a_adapter_observation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "adapter_kind" "mes2a_adapter_kind" NOT NULL,
  "source_shape" "mes2a_adapter_source_shape" NOT NULL,
  "adapter_contract_version" VARCHAR(120) NOT NULL,
  "status" VARCHAR(32) NOT NULL,
  "fallback_mode" "mes2a_adapter_fallback_mode" NOT NULL,
  "external_id" VARCHAR(120) NOT NULL,
  "external_session_id" VARCHAR(120),
  "equipment_display_id" VARCHAR(120),
  "traveler_instance_id" UUID,
  "operation_instance_id" UUID,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "snapshot_digest_sha256" CHAR(64) NOT NULL,
  "erp_inventory_mutated" BOOLEAN NOT NULL DEFAULT FALSE,
  "controller_command_issued" BOOLEAN NOT NULL DEFAULT FALSE,
  "provenance_json" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_adapter_observations_pkey" PRIMARY KEY ("mes2a_adapter_observation_id"),
  CONSTRAINT "mes2a_adapter_observations_text_check" CHECK (
    length(trim("adapter_contract_version")) > 0
    AND length(trim("external_id")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_adapter_observations_status_check" CHECK (
    "status" IN (
      'OK', 'UNAVAILABLE', 'STALE', 'MALFORMED',
      'UNAUTHORIZED', 'UNBOUND', 'CONTRACT_INCOMPATIBLE'
    )
  ),
  CONSTRAINT "mes2a_adapter_observations_mutation_check" CHECK (
    "erp_inventory_mutated" = FALSE AND "controller_command_issued" = FALSE
  ),
  CONSTRAINT "mes2a_adapter_observations_digest_check" CHECK (
    "snapshot_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "mes2a_adapter_observations_provenance_check" CHECK (
    jsonb_typeof("provenance_json") = 'object'
  ),
  CONSTRAINT "mes2a_adapter_observations_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_adapter_observations_org_id_key"
  ON "mes2a_adapter_observations" ("organization_id", "mes2a_adapter_observation_id");
CREATE UNIQUE INDEX "mes2a_adapter_observations_idempotency_key"
  ON "mes2a_adapter_observations" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_adapter_observations_kind_idx"
  ON "mes2a_adapter_observations" ("organization_id", "project_id", "adapter_kind", "observed_at");
CREATE INDEX "mes2a_adapter_observations_instance_idx"
  ON "mes2a_adapter_observations" ("organization_id", "project_id", "traveler_instance_id");
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_traveler_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_operation_fkey"
  FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
  REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_adapter_observations"
  ADD CONSTRAINT "mes2a_adapter_observations_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_operation_readiness" (
  "mes2a_operation_readiness_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID,
  "operation_kind" VARCHAR(40) NOT NULL,
  "equipment_display_id" VARCHAR(120) NOT NULL,
  "gun_display_id" VARCHAR(120),
  "nozzle_display_id" VARCHAR(120),
  "fixture_display_id" VARCHAR(120) NOT NULL,
  "tooling_display_id" VARCHAR(120),
  "instrument_display_id" VARCHAR(120) NOT NULL,
  "method_display_id" VARCHAR(120) NOT NULL,
  "status" "mes2a_readiness_status" NOT NULL,
  "refusals_json" JSONB NOT NULL,
  "adapter_observation_ids" JSONB NOT NULL,
  "evaluated_at" TIMESTAMPTZ(6) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_operation_readiness_pkey" PRIMARY KEY ("mes2a_operation_readiness_id"),
  CONSTRAINT "mes2a_operation_readiness_text_check" CHECK (
    length(trim("operation_kind")) > 0
    AND length(trim("equipment_display_id")) > 0
    AND length(trim("fixture_display_id")) > 0
    AND length(trim("instrument_display_id")) > 0
    AND length(trim("method_display_id")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_operation_readiness_json_check" CHECK (
    jsonb_typeof("refusals_json") = 'array'
    AND jsonb_typeof("adapter_observation_ids") = 'array'
  ),
  CONSTRAINT "mes2a_operation_readiness_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_operation_readiness_org_id_key"
  ON "mes2a_operation_readiness" ("organization_id", "mes2a_operation_readiness_id");
CREATE UNIQUE INDEX "mes2a_operation_readiness_idempotency_key"
  ON "mes2a_operation_readiness" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_operation_readiness_scope_idx"
  ON "mes2a_operation_readiness" ("organization_id", "project_id", "evaluated_at");
CREATE INDEX "mes2a_operation_readiness_instance_idx"
  ON "mes2a_operation_readiness" ("organization_id", "project_id", "traveler_instance_id", "evaluated_at");
ALTER TABLE "mes2a_operation_readiness"
  ADD CONSTRAINT "mes2a_operation_readiness_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_operation_readiness"
  ADD CONSTRAINT "mes2a_operation_readiness_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_operation_readiness"
  ADD CONSTRAINT "mes2a_operation_readiness_traveler_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_operation_readiness"
  ADD CONSTRAINT "mes2a_operation_readiness_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_operation_readiness"
  ADD CONSTRAINT "mes2a_operation_readiness_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2a_lifecycle_events" (
  "mes2a_lifecycle_event_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "asset_kind" "mes2a_asset_kind" NOT NULL,
  "asset_id" UUID NOT NULL,
  "asset_display_id" VARCHAR(120) NOT NULL,
  "from_state" "mes2a_lifecycle_state",
  "to_state" "mes2a_lifecycle_state" NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "effective_time" TIMESTAMPTZ(6) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2a_lifecycle_events_pkey" PRIMARY KEY ("mes2a_lifecycle_event_id"),
  CONSTRAINT "mes2a_lifecycle_events_text_check" CHECK (
    length(trim("asset_display_id")) > 0
    AND length(trim("reason")) > 0
    AND length(trim("idempotency_key")) > 0
  ),
  CONSTRAINT "mes2a_lifecycle_events_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')
  )
);
CREATE UNIQUE INDEX "mes2a_lifecycle_events_org_id_key"
  ON "mes2a_lifecycle_events" ("organization_id", "mes2a_lifecycle_event_id");
CREATE UNIQUE INDEX "mes2a_lifecycle_events_idempotency_key"
  ON "mes2a_lifecycle_events" ("organization_id", "idempotency_key");
CREATE INDEX "mes2a_lifecycle_events_asset_idx"
  ON "mes2a_lifecycle_events" ("organization_id", "project_id", "asset_kind", "asset_id", "effective_time");
ALTER TABLE "mes2a_lifecycle_events"
  ADD CONSTRAINT "mes2a_lifecycle_events_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_lifecycle_events"
  ADD CONSTRAINT "mes2a_lifecycle_events_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_lifecycle_events"
  ADD CONSTRAINT "mes2a_lifecycle_events_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes2a_lifecycle_events"
  ADD CONSTRAINT "mes2a_lifecycle_events_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION mes2a_asset_reference_exists(
  checked_organization_id UUID,
  checked_project_id UUID,
  checked_asset_kind mes2a_asset_kind,
  checked_asset_id UUID,
  checked_display_id TEXT
)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN CASE checked_asset_kind
    WHEN 'EQUIPMENT' THEN EXISTS (
      SELECT 1 FROM "mes2a_equipment_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_equipment_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    WHEN 'GUN' THEN EXISTS (
      SELECT 1 FROM "mes2a_gun_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_gun_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    WHEN 'NOZZLE' THEN EXISTS (
      SELECT 1 FROM "mes2a_nozzle_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_nozzle_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    WHEN 'TOOLING' THEN EXISTS (
      SELECT 1 FROM "mes2a_tooling_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_tooling_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    WHEN 'FIXTURE' THEN EXISTS (
      SELECT 1 FROM "mes2a_fixture_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_fixture_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    WHEN 'METROLOGY' THEN EXISTS (
      SELECT 1 FROM "mes2a_metrology_assets" asset
      WHERE asset."organization_id" = checked_organization_id
        AND asset."project_id" = checked_project_id
        AND asset."mes2a_metrology_asset_id" = checked_asset_id
        AND asset."display_id" = checked_display_id
    )
    ELSE FALSE
  END;
END;
$$;

CREATE FUNCTION mes2a_validate_asset_reference()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payload JSONB := to_jsonb(NEW);
  checked_kind mes2a_asset_kind;
  checked_id UUID;
  checked_display_id TEXT;
BEGIN
  IF TG_TABLE_NAME = 'mes2a_substitution_dispositions' THEN
    IF NEW."original_asset_kind" <> NEW."replacement_asset_kind"
       OR NEW."original_asset_id" = NEW."replacement_asset_id" THEN
      RAISE EXCEPTION 'MES2A substitution requires distinct assets of the same kind';
    END IF;
    IF NOT mes2a_asset_reference_exists(
      NEW."organization_id", NEW."project_id", NEW."original_asset_kind",
      NEW."original_asset_id", NEW."original_display_id"
    ) OR NOT mes2a_asset_reference_exists(
      NEW."organization_id", NEW."project_id", NEW."replacement_asset_kind",
      NEW."replacement_asset_id", NEW."replacement_display_id"
    ) THEN
      RAISE EXCEPTION 'MES2A substitution asset reference does not match tenant/project identity';
    END IF;
    RETURN NEW;
  END IF;

  checked_kind := (payload ->> 'asset_kind')::mes2a_asset_kind;
  checked_id := COALESCE(
    payload ->> 'asset_id',
    payload ->> 'fixture_or_tooling_asset_id'
  )::uuid;
  checked_display_id := payload ->> 'asset_display_id';

  IF TG_TABLE_NAME = 'mes2a_setup_verifications'
     AND checked_kind NOT IN ('FIXTURE', 'TOOLING') THEN
    RAISE EXCEPTION 'MES2A setup verification requires fixture or tooling identity';
  END IF;
  IF NOT mes2a_asset_reference_exists(
    NEW."organization_id", NEW."project_id", checked_kind, checked_id, checked_display_id
  ) THEN
    RAISE EXCEPTION '% asset reference does not match tenant/project identity', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_calibration_records',
    'mes2a_maintenance_records',
    'mes2a_qualification_records',
    'mes2a_quality_holds',
    'mes2a_setup_verifications',
    'mes2a_substitution_dispositions',
    'mes2a_lifecycle_events'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION mes2a_validate_asset_reference()',
      'mes2a_' || table_name || '_asset_reference', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes2a_capture_transaction_id()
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
    'mes2a_equipment_assets',
    'mes2a_gun_assets',
    'mes2a_nozzle_assets',
    'mes2a_equipment_config_revisions',
    'mes2a_tooling_assets',
    'mes2a_fixture_assets',
    'mes2a_metrology_assets',
    'mes2a_method_revisions',
    'mes2a_calibration_records',
    'mes2a_maintenance_records',
    'mes2a_qualification_records',
    'mes2a_quality_holds',
    'mes2a_setup_verifications',
    'mes2a_substitution_dispositions',
    'mes2a_adapter_observations',
    'mes2a_operation_readiness',
    'mes2a_lifecycle_events'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mes2a_capture_transaction_id()',
      'mes2a_' || table_name || '_capture_tx', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes2a_asset_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES2A asset projections cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes2a_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES2A asset lifecycle fields can only be changed by the controlled service';
  END IF;
  IF TG_TABLE_NAME = 'mes2a_metrology_assets' THEN
    IF to_jsonb(NEW) - 'lifecycle_state' - 'current_method_revision_id' - 'updated_at' - 'transaction_id'
       <> to_jsonb(OLD) - 'lifecycle_state' - 'current_method_revision_id' - 'updated_at' - 'transaction_id' THEN
      RAISE EXCEPTION 'MES2A metrology projections may change only lifecycle_state, current_method_revision_id, updated_at, and transaction_id';
    END IF;
  ELSIF to_jsonb(NEW) - 'lifecycle_state' - 'updated_at' - 'transaction_id'
        <> to_jsonb(OLD) - 'lifecycle_state' - 'updated_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'MES2A asset projections may change only lifecycle_state, updated_at, and transaction_id';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_equipment_assets',
    'mes2a_gun_assets',
    'mes2a_nozzle_assets',
    'mes2a_tooling_assets',
    'mes2a_fixture_assets',
    'mes2a_metrology_assets'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes2a_asset_projection_guard()',
      'mes2a_' || table_name || '_projection_guard', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes2a_hold_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES2A quality holds cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes2a_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES2A quality hold state can only be changed by the controlled service';
  END IF;
  IF to_jsonb(NEW) - 'state' - 'released_at' - 'released_by_person_id' - 'updated_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'state' - 'released_at' - 'released_by_person_id' - 'updated_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'MES2A quality holds may change only state/release fields, updated_at, and transaction_id';
  END IF;
  IF NOT (
    (OLD."state" = 'OPEN' AND NEW."state" IN ('OPEN', 'RELEASED'))
    OR (OLD."state" = NEW."state")
  ) THEN
    RAISE EXCEPTION 'MES2A quality hold transition % -> % is not allowed', OLD."state", NEW."state";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes2a_quality_holds_projection_guard
BEFORE UPDATE OR DELETE ON "mes2a_quality_holds"
FOR EACH ROW EXECUTE FUNCTION mes2a_hold_projection_guard();

CREATE FUNCTION mes2a_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES2A', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_equipment_config_revisions',
    'mes2a_method_revisions',
    'mes2a_calibration_records',
    'mes2a_maintenance_records',
    'mes2a_qualification_records',
    'mes2a_setup_verifications',
    'mes2a_substitution_dispositions',
    'mes2a_adapter_observations',
    'mes2a_operation_readiness',
    'mes2a_lifecycle_events'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes2a_reject_immutable_mutation()',
      'mes2a_' || table_name || '_immutable', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes2a_reject_immutable_mutation()',
      'mes2a_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_equipment_assets',
    'mes2a_gun_assets',
    'mes2a_nozzle_assets',
    'mes2a_tooling_assets',
    'mes2a_fixture_assets',
    'mes2a_metrology_assets',
    'mes2a_quality_holds'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes2a_reject_immutable_mutation()',
      'mes2a_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes2a_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_type TEXT;
  expected_id UUID;
  row_actor UUID;
  row_session UUID;
  projection BOOLEAN := FALSE;
BEGIN
  expected_action := CASE TG_TABLE_NAME
    WHEN 'mes2a_equipment_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_gun_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_nozzle_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_equipment_config_revisions' THEN 'mes.equipment.manage'
    WHEN 'mes2a_tooling_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_fixture_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_metrology_assets' THEN 'mes.equipment.manage'
    WHEN 'mes2a_method_revisions' THEN 'mes.equipment.manage'
    WHEN 'mes2a_lifecycle_events' THEN 'mes.equipment.manage'
    WHEN 'mes2a_calibration_records' THEN 'mes.equipment.calibrate'
    WHEN 'mes2a_maintenance_records' THEN 'mes.equipment.maintain'
    WHEN 'mes2a_qualification_records' THEN 'mes.equipment.qualify'
    WHEN 'mes2a_quality_holds' THEN 'mes.equipment.hold'
    WHEN 'mes2a_setup_verifications' THEN 'mes.equipment.readiness'
    WHEN 'mes2a_operation_readiness' THEN 'mes.equipment.readiness'
    WHEN 'mes2a_substitution_dispositions' THEN 'mes.equipment.substitute'
    WHEN 'mes2a_adapter_observations' THEN 'mes.equipment.observe_adapter'
  END;
  expected_type := CASE TG_TABLE_NAME
    WHEN 'mes2a_equipment_assets' THEN 'Mes2aEquipmentAsset'
    WHEN 'mes2a_gun_assets' THEN 'Mes2aGunAsset'
    WHEN 'mes2a_nozzle_assets' THEN 'Mes2aNozzleAsset'
    WHEN 'mes2a_equipment_config_revisions' THEN 'Mes2aEquipmentConfigRevision'
    WHEN 'mes2a_tooling_assets' THEN 'Mes2aToolingAsset'
    WHEN 'mes2a_fixture_assets' THEN 'Mes2aFixtureAsset'
    WHEN 'mes2a_metrology_assets' THEN 'Mes2aMetrologyAsset'
    WHEN 'mes2a_method_revisions' THEN 'Mes2aMethodRevision'
    WHEN 'mes2a_lifecycle_events' THEN 'Mes2aLifecycleEvent'
    WHEN 'mes2a_calibration_records' THEN 'Mes2aCalibrationRecord'
    WHEN 'mes2a_maintenance_records' THEN 'Mes2aMaintenanceRecord'
    WHEN 'mes2a_qualification_records' THEN 'Mes2aQualificationRecord'
    WHEN 'mes2a_quality_holds' THEN 'Mes2aQualityHold'
    WHEN 'mes2a_setup_verifications' THEN 'Mes2aSetupVerification'
    WHEN 'mes2a_operation_readiness' THEN 'Mes2aOperationReadiness'
    WHEN 'mes2a_substitution_dispositions' THEN 'Mes2aSubstitutionDisposition'
    WHEN 'mes2a_adapter_observations' THEN 'Mes2aAdapterObservation'
  END;
  expected_id := (
    to_jsonb(NEW) ->> CASE TG_TABLE_NAME
      WHEN 'mes2a_equipment_assets' THEN 'mes2a_equipment_asset_id'
      WHEN 'mes2a_gun_assets' THEN 'mes2a_gun_asset_id'
      WHEN 'mes2a_nozzle_assets' THEN 'mes2a_nozzle_asset_id'
      WHEN 'mes2a_equipment_config_revisions' THEN 'mes2a_equipment_config_revision_id'
      WHEN 'mes2a_tooling_assets' THEN 'mes2a_tooling_asset_id'
      WHEN 'mes2a_fixture_assets' THEN 'mes2a_fixture_asset_id'
      WHEN 'mes2a_metrology_assets' THEN 'mes2a_metrology_asset_id'
      WHEN 'mes2a_method_revisions' THEN 'mes2a_method_revision_id'
      WHEN 'mes2a_lifecycle_events' THEN 'mes2a_lifecycle_event_id'
      WHEN 'mes2a_calibration_records' THEN 'mes2a_calibration_record_id'
      WHEN 'mes2a_maintenance_records' THEN 'mes2a_maintenance_record_id'
      WHEN 'mes2a_qualification_records' THEN 'mes2a_qualification_record_id'
      WHEN 'mes2a_quality_holds' THEN 'mes2a_quality_hold_id'
      WHEN 'mes2a_setup_verifications' THEN 'mes2a_setup_verification_id'
      WHEN 'mes2a_operation_readiness' THEN 'mes2a_operation_readiness_id'
      WHEN 'mes2a_substitution_dispositions' THEN 'mes2a_substitution_disposition_id'
      WHEN 'mes2a_adapter_observations' THEN 'mes2a_adapter_observation_id'
    END
  )::uuid;

  IF TG_TABLE_NAME IN (
    'mes2a_equipment_assets', 'mes2a_gun_assets', 'mes2a_nozzle_assets',
    'mes2a_tooling_assets', 'mes2a_fixture_assets', 'mes2a_metrology_assets',
    'mes2a_equipment_config_revisions', 'mes2a_method_revisions'
  ) THEN
    IF TG_OP = 'INSERT' THEN
      row_actor := (to_jsonb(NEW) ->> 'created_by_person_id')::uuid;
      row_session := (to_jsonb(NEW) ->> 'created_by_session_id')::uuid;
    ELSE
      projection := TRUE;
    END IF;
  ELSIF TG_TABLE_NAME = 'mes2a_quality_holds' THEN
    IF TG_OP = 'INSERT' THEN
      row_actor := NEW."opened_by_person_id";
      row_session := NEW."opened_by_session_id";
    ELSE
      projection := TRUE;
    END IF;
  ELSE
    row_actor := (to_jsonb(NEW) ->> 'actor_person_id')::uuid;
    row_session := (to_jsonb(NEW) ->> 'actor_session_id')::uuid;
  END IF;

  IF projection THEN
    IF NOT EXISTS (
      SELECT 1 FROM "activity_events" event
      JOIN "auth_sessions" session
        ON session."organization_id" = event."organization_id"
       AND session."person_id" = event."actor_person_id"
       AND session."auth_session_id" = event."actor_session_id"
      WHERE event."organization_id" = NEW."organization_id"
        AND event."action" = expected_action
        AND event."object_type" = expected_type
        AND event."object_id" = expected_id
        AND event."actor_person_id" IS NOT NULL
        AND event."actor_session_id" IS NOT NULL
        AND event."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION '% projection requires an authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
    END IF;
  ELSIF row_actor IS NULL OR row_session IS NULL OR NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    JOIN "auth_sessions" session
      ON session."organization_id" = event."organization_id"
     AND session."person_id" = event."actor_person_id"
     AND session."auth_session_id" = event."actor_session_id"
    WHERE event."organization_id" = NEW."organization_id"
      AND event."action" = expected_action
      AND event."object_type" = expected_type
      AND event."object_id" = expected_id
      AND event."actor_person_id" = row_actor
      AND event."actor_session_id" = row_session
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires the exact authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_equipment_assets',
    'mes2a_gun_assets',
    'mes2a_nozzle_assets',
    'mes2a_tooling_assets',
    'mes2a_fixture_assets',
    'mes2a_metrology_assets',
    'mes2a_quality_holds'
  ] LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes2a_require_activity_event()',
      'mes2a_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2a_equipment_config_revisions',
    'mes2a_method_revisions',
    'mes2a_calibration_records',
    'mes2a_maintenance_records',
    'mes2a_qualification_records',
    'mes2a_setup_verifications',
    'mes2a_substitution_dispositions',
    'mes2a_adapter_observations',
    'mes2a_operation_readiness',
    'mes2a_lifecycle_events'
  ] LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes2a_require_activity_event()',
      'mes2a_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;
