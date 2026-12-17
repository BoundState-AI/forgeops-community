-- Purpose: Adds governed feedstock genealogy, characterization, waiver, passport, and G1 enforcement persistence.
--
-- Spec Reference: CS2 Feedstock Passport; FORGEOPS-PRELIMINARY-SPEC-REV0.7 §22.1–§22.5

-- CS2 Feedstock Passport (G1): product/lot/container/sample/exposure/
-- characterization/waiver/passport persistence, genealogy DAG, and
-- fail-closed G1 backing-record enforcement.

CREATE TYPE "feedstock_genealogy_operation_type" AS ENUM (
  'RECEIVED',
  'BLEND',
  'SPLIT',
  'CONDITION'
);

CREATE TYPE "feedstock_container_status" AS ENUM (
  'SEALED',
  'OPEN',
  'QUARANTINE',
  'DEPLETED',
  'INVALIDATED'
);

CREATE TYPE "exposure_event_kind" AS ENUM (
  'OPENED',
  'ATMOSPHERE',
  'HUMIDITY',
  'TEMPERATURE',
  'TRANSFER',
  'CONTAMINATION',
  'OTHER'
);

CREATE TYPE "characterization_method_family" AS ENUM (
  'PSD_LASER_DIFFRACTION',
  'PSD_SIEVE',
  'CHEMISTRY_ICP',
  'CHEMISTRY_OES',
  'MORPHOLOGY_SEM',
  'DENSITY_FLOW_HALL',
  'INTERNAL_STATE_XRD',
  'PHASES_XRD',
  'INTERSTITIAL_LECO',
  'PACKAGING_RECORD',
  'SAMPLING_RECORD',
  'MANUFACTURING_ROUTE_RECORD'
);

CREATE TYPE "characterization_source_path" AS ENUM (
  'PSD_CSV',
  'CHEMISTRY_CSV',
  'MANUAL'
);

CREATE TYPE "psd_basis" AS ENUM (
  'NUMBER',
  'VOLUME',
  'MASS'
);

ALTER TABLE "process_assurance_gate_evaluations"
  ADD COLUMN "lot_id" UUID,
  ADD COLUMN "container_id" UUID,
  ADD COLUMN "sample_id" UUID,
  ADD COLUMN "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID';

ALTER TABLE "process_assurance_gaps"
  ALTER COLUMN "case_id" DROP NOT NULL,
  ADD COLUMN "lot_id" UUID,
  ADD COLUMN "container_id" UUID,
  ADD COLUMN "passport_id" UUID;

ALTER TABLE "process_assurance_gaps"
  DROP CONSTRAINT IF EXISTS "pa_gaps_org_pilot_case_eval_fkey";

ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_eval_fkey"
  FOREIGN KEY ("organization_id", "gate_evaluation_id")
  REFERENCES "process_assurance_gate_evaluations" ("organization_id", "process_assurance_gate_evaluation_id")
  ON DELETE RESTRICT;

ALTER TABLE "process_assurance_issued_artifacts"
  ALTER COLUMN "case_id" DROP NOT NULL,
  ALTER COLUMN "disposition_id" DROP NOT NULL,
  ADD COLUMN "passport_id" UUID,
  ADD COLUMN "lot_id" UUID,
  ADD COLUMN "container_id" UUID;

CREATE TABLE "feedstock_products" (
    "feedstock_product_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "material_identity_id" UUID NOT NULL,
    "material_identity_key" VARCHAR(120) NOT NULL,
    "designation" VARCHAR(80) NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "supplier_name" VARCHAR(160) NOT NULL,
    "supplier_site" VARCHAR(160) NOT NULL,
    "packaging" VARCHAR(200) NOT NULL,
    "data_rights" VARCHAR(200) NOT NULL,
    "is_candidate" BOOLEAN NOT NULL,
    "is_new_product" BOOLEAN NOT NULL,
    "supplier_changed" BOOLEAN NOT NULL,
    "manufacturing_route_changed" BOOLEAN NOT NULL,
    "field_classifications" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_products_pkey" PRIMARY KEY ("feedstock_product_id")
);

CREATE UNIQUE INDEX "feedstock_products_org_id_key"
  ON "feedstock_products" ("organization_id", "feedstock_product_id");
CREATE UNIQUE INDEX "feedstock_products_org_pilot_key_key"
  ON "feedstock_products" ("organization_id", "pilot_id", "display_key");
CREATE INDEX "feedstock_products_org_project_pilot_idx"
  ON "feedstock_products" ("organization_id", "project_id", "pilot_id");

ALTER TABLE "feedstock_products"
  ADD CONSTRAINT "feedstock_products_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_products"
  ADD CONSTRAINT "feedstock_products_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_products"
  ADD CONSTRAINT "feedstock_products_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_products"
  ADD CONSTRAINT "feedstock_products_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_genealogy_operations" (
    "feedstock_genealogy_operation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "type" "feedstock_genealogy_operation_type" NOT NULL,
    "payload" JSONB NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_genealogy_operations_pkey" PRIMARY KEY ("feedstock_genealogy_operation_id")
);

CREATE UNIQUE INDEX "feedstock_ops_org_id_key"
  ON "feedstock_genealogy_operations" ("organization_id", "feedstock_genealogy_operation_id");
CREATE INDEX "feedstock_ops_org_pilot_idx"
  ON "feedstock_genealogy_operations" ("organization_id", "pilot_id", "created_at");

ALTER TABLE "feedstock_genealogy_operations"
  ADD CONSTRAINT "feedstock_ops_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_operations"
  ADD CONSTRAINT "feedstock_ops_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_operations"
  ADD CONSTRAINT "feedstock_ops_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_operations"
  ADD CONSTRAINT "feedstock_ops_org_creator_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_operations"
  ADD CONSTRAINT "feedstock_ops_creator_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_lots" (
    "feedstock_lot_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "material_identity_id" UUID NOT NULL,
    "material_identity_key" VARCHAR(120) NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "origin_operation" "feedstock_genealogy_operation_type" NOT NULL,
    "origin_operation_id" UUID NOT NULL,
    "supplier_lot_code" VARCHAR(120) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_lots_pkey" PRIMARY KEY ("feedstock_lot_id")
);

CREATE UNIQUE INDEX "feedstock_lots_org_id_key"
  ON "feedstock_lots" ("organization_id", "feedstock_lot_id");
CREATE UNIQUE INDEX "feedstock_lots_org_pilot_key_key"
  ON "feedstock_lots" ("organization_id", "pilot_id", "display_key");
CREATE INDEX "feedstock_lots_org_product_idx"
  ON "feedstock_lots" ("organization_id", "product_id");

ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_product_fkey"
  FOREIGN KEY ("organization_id", "product_id")
  REFERENCES "feedstock_products"("organization_id", "feedstock_product_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_origin_fkey"
  FOREIGN KEY ("organization_id", "origin_operation_id")
  REFERENCES "feedstock_genealogy_operations"("organization_id", "feedstock_genealogy_operation_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_genealogy_edges" (
    "feedstock_genealogy_edge_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "operation_type" "feedstock_genealogy_operation_type" NOT NULL,
    "ancestor_lot_id" UUID NOT NULL,
    "descendant_lot_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_genealogy_edges_pkey" PRIMARY KEY ("feedstock_genealogy_edge_id"),
    CONSTRAINT "feedstock_edges_no_self" CHECK ("ancestor_lot_id" <> "descendant_lot_id")
);

CREATE UNIQUE INDEX "feedstock_edges_org_id_key"
  ON "feedstock_genealogy_edges" ("organization_id", "feedstock_genealogy_edge_id");
CREATE UNIQUE INDEX "feedstock_edges_unique_key"
  ON "feedstock_genealogy_edges" ("organization_id", "ancestor_lot_id", "descendant_lot_id", "operation_id");
CREATE INDEX "feedstock_edges_descendant_idx"
  ON "feedstock_genealogy_edges" ("organization_id", "descendant_lot_id");

ALTER TABLE "feedstock_genealogy_edges"
  ADD CONSTRAINT "feedstock_edges_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_edges"
  ADD CONSTRAINT "feedstock_edges_org_op_fkey"
  FOREIGN KEY ("organization_id", "operation_id")
  REFERENCES "feedstock_genealogy_operations"("organization_id", "feedstock_genealogy_operation_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_edges"
  ADD CONSTRAINT "feedstock_edges_org_ancestor_fkey"
  FOREIGN KEY ("organization_id", "ancestor_lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_genealogy_edges"
  ADD CONSTRAINT "feedstock_edges_org_descendant_fkey"
  FOREIGN KEY ("organization_id", "descendant_lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_containers" (
    "feedstock_container_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "status" "feedstock_container_status" NOT NULL,
    "custody_holder_person_id" UUID,
    "custody_recorded_at" TIMESTAMPTZ(6),
    "custody_location" VARCHAR(160),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_containers_pkey" PRIMARY KEY ("feedstock_container_id")
);

CREATE UNIQUE INDEX "feedstock_containers_org_id_key"
  ON "feedstock_containers" ("organization_id", "feedstock_container_id");
CREATE UNIQUE INDEX "feedstock_containers_org_lot_key_key"
  ON "feedstock_containers" ("organization_id", "lot_id", "display_key");
CREATE INDEX "feedstock_containers_org_pilot_idx"
  ON "feedstock_containers" ("organization_id", "pilot_id");

ALTER TABLE "feedstock_containers"
  ADD CONSTRAINT "feedstock_containers_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_containers"
  ADD CONSTRAINT "feedstock_containers_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_containers"
  ADD CONSTRAINT "feedstock_containers_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_containers"
  ADD CONSTRAINT "feedstock_containers_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_containers"
  ADD CONSTRAINT "feedstock_containers_org_custody_fkey"
  FOREIGN KEY ("organization_id", "custody_holder_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;

CREATE TABLE "container_custody_events" (
    "container_custody_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "custody_holder_person_id" UUID NOT NULL,
    "custody_location" VARCHAR(160) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "recorded_by_person_id" UUID NOT NULL,
    "recorded_session_id" UUID NOT NULL,
    CONSTRAINT "container_custody_events_pkey" PRIMARY KEY ("container_custody_event_id"),
    CONSTRAINT "container_custody_events_location_present"
      CHECK (NULLIF(BTRIM("custody_location"), '') IS NOT NULL)
);

CREATE UNIQUE INDEX "container_custody_events_org_id_key"
  ON "container_custody_events" ("organization_id", "container_custody_event_id");
CREATE INDEX "container_custody_events_container_idx"
  ON "container_custody_events" ("organization_id", "container_id", "recorded_at");

ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_holder_fkey"
  FOREIGN KEY ("organization_id", "custody_holder_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_org_recorder_fkey"
  FOREIGN KEY ("organization_id", "recorded_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "container_custody_events"
  ADD CONSTRAINT "container_custody_events_recorder_session_fkey"
  FOREIGN KEY ("organization_id", "recorded_by_person_id", "recorded_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

CREATE TABLE "characterization_methods" (
    "characterization_method_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "method_key" VARCHAR(120) NOT NULL,
    "family" "characterization_method_family" NOT NULL,
    "domain" VARCHAR(80) NOT NULL,
    "display_name" VARCHAR(160) NOT NULL,
    "default_units" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "characterization_methods_pkey" PRIMARY KEY ("characterization_method_id")
);

CREATE UNIQUE INDEX "characterization_methods_org_id_key"
  ON "characterization_methods" ("organization_id", "characterization_method_id");
CREATE UNIQUE INDEX "characterization_methods_org_key_key"
  ON "characterization_methods" ("organization_id", "method_key");

ALTER TABLE "characterization_methods"
  ADD CONSTRAINT "characterization_methods_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;

CREATE TABLE "powder_samples" (
    "powder_sample_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "material_identity_id" UUID NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "representative" BOOLEAN NOT NULL,
    "sampling_event_at" TIMESTAMPTZ(6) NOT NULL,
    "method_id" UUID NOT NULL,
    "sampled_by_person_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "powder_samples_pkey" PRIMARY KEY ("powder_sample_id")
);

CREATE UNIQUE INDEX "powder_samples_org_id_key"
  ON "powder_samples" ("organization_id", "powder_sample_id");
CREATE UNIQUE INDEX "powder_samples_org_container_key_key"
  ON "powder_samples" ("organization_id", "container_id", "display_key");
CREATE INDEX "powder_samples_org_lot_idx"
  ON "powder_samples" ("organization_id", "lot_id");

ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_method_fkey"
  FOREIGN KEY ("organization_id", "method_id")
  REFERENCES "characterization_methods"("organization_id", "characterization_method_id") ON DELETE RESTRICT;
ALTER TABLE "powder_samples"
  ADD CONSTRAINT "powder_samples_org_sampler_fkey"
  FOREIGN KEY ("organization_id", "sampled_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;

CREATE TABLE "exposure_events" (
    "exposure_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "kind" "exposure_event_kind" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" VARCHAR(1000) NOT NULL,
    "recorded_by_person_id" UUID NOT NULL,
    CONSTRAINT "exposure_events_pkey" PRIMARY KEY ("exposure_event_id")
);

CREATE UNIQUE INDEX "exposure_events_org_id_key"
  ON "exposure_events" ("organization_id", "exposure_event_id");
CREATE INDEX "exposure_events_container_idx"
  ON "exposure_events" ("organization_id", "container_id", "occurred_at");

ALTER TABLE "exposure_events"
  ADD CONSTRAINT "exposure_events_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "exposure_events"
  ADD CONSTRAINT "exposure_events_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "exposure_events"
  ADD CONSTRAINT "exposure_events_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "exposure_events"
  ADD CONSTRAINT "exposure_events_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "exposure_events"
  ADD CONSTRAINT "exposure_events_org_recorder_fkey"
  FOREIGN KEY ("organization_id", "recorded_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;

CREATE TABLE "characterization_results" (
    "characterization_result_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "method_id" UUID NOT NULL,
    "method_key" VARCHAR(120) NOT NULL,
    "method_family" "characterization_method_family" NOT NULL,
    "sample_id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "material_identity_id" UUID NOT NULL,
    "material_identity_key" VARCHAR(120) NOT NULL,
    "domain" VARCHAR(80) NOT NULL,
    "evidence_type" VARCHAR(40) NOT NULL,
    "pin_kind" VARCHAR(40) NOT NULL,
    "validity" VARCHAR(40) NOT NULL,
    "data_classification" "process_assurance_data_classification" NOT NULL,
    "source_path" "characterization_source_path" NOT NULL,
    "raw_asset_sha256" CHAR(64) NOT NULL,
    "instrument_id" VARCHAR(120) NOT NULL,
    "laboratory_id" VARCHAR(120) NOT NULL,
    "payload" JSONB NOT NULL,
    "basis" "psd_basis",
    "units" VARCHAR(40),
    "confidence" DECIMAL(4,3),
    "reviewer_person_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID NOT NULL,
    "real_world_authority" BOOLEAN NOT NULL DEFAULT FALSE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "characterization_results_pkey" PRIMARY KEY ("characterization_result_id"),
    CONSTRAINT "characterization_results_authority_false" CHECK ("real_world_authority" = FALSE),
    CONSTRAINT "characterization_results_provenance_present" CHECK (
      NULLIF(BTRIM("instrument_id"), '') IS NOT NULL
      AND NULLIF(BTRIM("laboratory_id"), '') IS NOT NULL
    ),
    CONSTRAINT "characterization_results_assumed_not_measured" CHECK (
      NOT ("evidence_type" IN ('ASSUMED') AND "validity" = 'VERIFIED')
    )
);

CREATE UNIQUE INDEX "characterization_results_org_id_key"
  ON "characterization_results" ("organization_id", "characterization_result_id");
CREATE INDEX "characterization_results_sample_domain_idx"
  ON "characterization_results" ("organization_id", "sample_id", "domain");

ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_method_fkey"
  FOREIGN KEY ("organization_id", "method_id")
  REFERENCES "characterization_methods"("organization_id", "characterization_method_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_sample_fkey"
  FOREIGN KEY ("organization_id", "sample_id")
  REFERENCES "powder_samples"("organization_id", "powder_sample_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_reviewer_fkey"
  FOREIGN KEY ("organization_id", "reviewer_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_org_creator_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "characterization_results"
  ADD CONSTRAINT "characterization_results_creator_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_waivers" (
    "feedstock_waiver_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "lot_id" UUID,
    "container_id" UUID,
    "sample_id" UUID,
    "domain" VARCHAR(80) NOT NULL,
    "rationale" VARCHAR(1000) NOT NULL,
    "residual_risk" VARCHAR(1000) NOT NULL,
    "expiry" TIMESTAMPTZ(6) NOT NULL,
    "reopening_triggers" JSONB NOT NULL,
    "approval_event_id" UUID,
    "sets_field_verified" BOOLEAN NOT NULL DEFAULT FALSE,
    "created_by_person_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_waivers_pkey" PRIMARY KEY ("feedstock_waiver_id"),
    CONSTRAINT "feedstock_waivers_never_verified" CHECK ("sets_field_verified" = FALSE)
);

CREATE UNIQUE INDEX "feedstock_waivers_org_id_key"
  ON "feedstock_waivers" ("organization_id", "feedstock_waiver_id");
CREATE INDEX "feedstock_waivers_org_lot_idx"
  ON "feedstock_waivers" ("organization_id", "lot_id");

ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_sample_fkey"
  FOREIGN KEY ("organization_id", "sample_id")
  REFERENCES "powder_samples"("organization_id", "powder_sample_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_waivers"
  ADD CONSTRAINT "feedstock_waivers_org_creator_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;

CREATE TABLE "feedstock_passports" (
    "feedstock_passport_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "sample_id" UUID,
    "evaluation_id" UUID NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "snapshot" JSONB NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
    "invalidation_reason" VARCHAR(500),
    "invalidated_at" TIMESTAMPTZ(6),
    "issued_by_person_id" UUID NOT NULL,
    "issued_session_id" UUID NOT NULL,
    "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedstock_passports_pkey" PRIMARY KEY ("feedstock_passport_id"),
    CONSTRAINT "feedstock_passports_not_authorized" CHECK ("production_release_state" = 'NOT_AUTHORIZED')
);

CREATE UNIQUE INDEX "feedstock_passports_org_id_key"
  ON "feedstock_passports" ("organization_id", "feedstock_passport_id");
CREATE UNIQUE INDEX "feedstock_passports_org_container_rev_key"
  ON "feedstock_passports" ("organization_id", "container_id", "revision");
CREATE INDEX "feedstock_passports_org_lot_idx"
  ON "feedstock_passports" ("organization_id", "lot_id");

ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_revision_positive" CHECK ("revision" > 0),
  ADD CONSTRAINT "feedstock_passports_sha256_format"
    CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "feedstock_passports_snapshot_hash_matches"
    CHECK (
      encode(
        digest(convert_to(forgeops_pa_canonical_json_text("snapshot"), 'UTF8'), 'sha256'),
        'hex'
      ) = "snapshot_sha256"
    );

ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_product_fkey"
  FOREIGN KEY ("organization_id", "product_id")
  REFERENCES "feedstock_products"("organization_id", "feedstock_product_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_sample_fkey"
  FOREIGN KEY ("organization_id", "sample_id")
  REFERENCES "powder_samples"("organization_id", "powder_sample_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_eval_fkey"
  FOREIGN KEY ("organization_id", "evaluation_id")
  REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_org_issuer_fkey"
  FOREIGN KEY ("organization_id", "issued_by_person_id")
  REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "feedstock_passports"
  ADD CONSTRAINT "feedstock_passports_issuer_session_fkey"
  FOREIGN KEY ("organization_id", "issued_by_person_id", "issued_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_sample_fkey"
  FOREIGN KEY ("organization_id", "sample_id")
  REFERENCES "powder_samples"("organization_id", "powder_sample_id") ON DELETE RESTRICT;

ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_passport_fkey"
  FOREIGN KEY ("organization_id", "passport_id")
  REFERENCES "feedstock_passports"("organization_id", "feedstock_passport_id") ON DELETE RESTRICT;

ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_passport_fkey"
  FOREIGN KEY ("organization_id", "passport_id")
  REFERENCES "feedstock_passports"("organization_id", "feedstock_passport_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_lot_fkey"
  FOREIGN KEY ("organization_id", "lot_id")
  REFERENCES "feedstock_lots"("organization_id", "feedstock_lot_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION forgeops_pa_forbid_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'append-only process-assurance feedstock records cannot be updated or deleted';
END;
$$;

CREATE TRIGGER feedstock_lots_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_lots"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER feedstock_products_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_products"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER feedstock_ops_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_genealogy_operations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER feedstock_edges_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_genealogy_edges"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER powder_samples_immutable
  BEFORE UPDATE OR DELETE ON "powder_samples"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER exposure_events_immutable
  BEFORE UPDATE OR DELETE ON "exposure_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER container_custody_events_immutable
  BEFORE UPDATE OR DELETE ON "container_custody_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER characterization_methods_immutable
  BEFORE UPDATE OR DELETE ON "characterization_methods"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER characterization_results_immutable
  BEFORE UPDATE OR DELETE ON "characterization_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE TRIGGER feedstock_waivers_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_waivers"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_forbid_mutation();

CREATE OR REPLACE FUNCTION forgeops_pa_custody_event_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM 1
    FROM "feedstock_containers" container
   WHERE container."organization_id" = NEW."organization_id"
     AND container."project_id" = NEW."project_id"
     AND container."pilot_id" = NEW."pilot_id"
     AND container."feedstock_container_id" = NEW."container_id"
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'custody event must match its container project and pilot';
  END IF;

  PERFORM 1
    FROM "auth_sessions" session
   WHERE session."organization_id" = NEW."organization_id"
     AND session."person_id" = NEW."recorded_by_person_id"
     AND session."auth_session_id" = NEW."recorded_session_id"
     AND session."revoked_at" IS NULL
     AND session."expires_at" > CURRENT_TIMESTAMP;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'custody event requires a current authenticated recorder session';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER container_custody_events_insert_guard
  BEFORE INSERT ON "container_custody_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_custody_event_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_container_custody_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'feedstock containers cannot be deleted';
  END IF;

  IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
     OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id"
     OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
     OR NEW."display_key" IS DISTINCT FROM OLD."display_key"
     OR NEW."status" IS DISTINCT FROM OLD."status"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
     OR NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'only a versioned custody event may update a feedstock container';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "container_custody_events" event
     WHERE event."organization_id" = NEW."organization_id"
       AND event."container_id" = NEW."feedstock_container_id"
       AND event."custody_holder_person_id" = NEW."custody_holder_person_id"
       AND event."custody_location" = NEW."custody_location"
       AND event."recorded_at" = NEW."custody_recorded_at"
  ) THEN
    RAISE EXCEPTION 'container custody update requires its immutable custody event';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER feedstock_containers_custody_only
  BEFORE UPDATE OR DELETE ON "feedstock_containers"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_container_custody_only();

CREATE OR REPLACE FUNCTION forgeops_pa_issued_artifact_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'issued process-assurance artifacts cannot be deleted';
  END IF;
  IF NEW."content" IS DISTINCT FROM OLD."content"
     OR NEW."content_sha256" IS DISTINCT FROM OLD."content_sha256"
     OR NEW."input_snapshot" IS DISTINCT FROM OLD."input_snapshot"
     OR NEW."input_snapshot_sha256" IS DISTINCT FROM OLD."input_snapshot_sha256"
     OR NEW."generator_version" IS DISTINCT FROM OLD."generator_version"
     OR NEW."kind" IS DISTINCT FROM OLD."kind" THEN
    RAISE EXCEPTION 'issued process-assurance artifact bytes are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pa_artifacts_bytes_immutable ON "process_assurance_issued_artifacts";
CREATE TRIGGER pa_artifacts_bytes_immutable
  BEFORE UPDATE OR DELETE ON "process_assurance_issued_artifacts"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_issued_artifact_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_evaluation_validity_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'process-assurance evaluations cannot be deleted';
  END IF;
  IF NEW."snapshot" IS DISTINCT FROM OLD."snapshot"
     OR NEW."snapshot_sha256" IS DISTINCT FROM OLD."snapshot_sha256"
     OR NEW."result" IS DISTINCT FROM OLD."result"
     OR NEW."gate" IS DISTINCT FROM OLD."gate"
     OR NEW."status" IS DISTINCT FROM OLD."status"
     OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
     OR NEW."container_id" IS DISTINCT FROM OLD."container_id"
     OR NEW."sample_id" IS DISTINCT FROM OLD."sample_id" THEN
    RAISE EXCEPTION 'process-assurance evaluation snapshots are immutable';
  END IF;
  IF OLD."validity" <> 'VALID' AND NEW."validity" = 'VALID' THEN
    RAISE EXCEPTION 'invalidated evaluations cannot return to VALID';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gate_evaluations_append_only ON "process_assurance_gate_evaluations";
DROP TRIGGER IF EXISTS pa_evaluations_snapshot_immutable ON "process_assurance_gate_evaluations";
CREATE TRIGGER pa_evaluations_snapshot_immutable
  BEFORE UPDATE OR DELETE ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_evaluation_validity_only();

CREATE OR REPLACE FUNCTION forgeops_pa_passport_validity_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'feedstock passports cannot be deleted';
  END IF;
  IF NEW."snapshot" IS DISTINCT FROM OLD."snapshot"
     OR NEW."snapshot_sha256" IS DISTINCT FROM OLD."snapshot_sha256"
     OR NEW."evaluation_id" IS DISTINCT FROM OLD."evaluation_id"
     OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
     OR NEW."container_id" IS DISTINCT FROM OLD."container_id" THEN
    RAISE EXCEPTION 'feedstock passport snapshots are immutable';
  END IF;
  IF OLD."validity" <> 'VALID' AND NEW."validity" = 'VALID' THEN
    RAISE EXCEPTION 'invalidated passports cannot return to VALID';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER feedstock_passports_snapshot_immutable
  BEFORE UPDATE OR DELETE ON "feedstock_passports"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_passport_validity_only();

CREATE OR REPLACE FUNCTION forgeops_pa_genealogy_acyclic()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  operation_record RECORD;
  ancestor_record RECORD;
  descendant_record RECORD;
BEGIN
  IF NEW."ancestor_lot_id" = NEW."descendant_lot_id" THEN
    RAISE EXCEPTION 'genealogy self-edge is forbidden';
  END IF;

  SELECT "project_id", "pilot_id", "type"::TEXT
    INTO operation_record
    FROM "feedstock_genealogy_operations"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_genealogy_operation_id" = NEW."operation_id";
  SELECT "project_id", "pilot_id", "material_identity_id"
    INTO ancestor_record
    FROM "feedstock_lots"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_lot_id" = NEW."ancestor_lot_id";
  SELECT "project_id", "pilot_id", "material_identity_id", "origin_operation_id"
    INTO descendant_record
    FROM "feedstock_lots"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_lot_id" = NEW."descendant_lot_id";

  IF operation_record."project_id" IS NULL
     OR ancestor_record."project_id" IS NULL
     OR descendant_record."project_id" IS NULL
     OR operation_record."project_id" IS DISTINCT FROM ancestor_record."project_id"
     OR operation_record."project_id" IS DISTINCT FROM descendant_record."project_id"
     OR operation_record."pilot_id" IS DISTINCT FROM ancestor_record."pilot_id"
     OR operation_record."pilot_id" IS DISTINCT FROM descendant_record."pilot_id"
     OR operation_record."type" IS DISTINCT FROM NEW."operation_type"::TEXT
     OR descendant_record."origin_operation_id" IS DISTINCT FROM NEW."operation_id"
     OR ancestor_record."material_identity_id" IS DISTINCT FROM descendant_record."material_identity_id" THEN
    RAISE EXCEPTION 'genealogy edge must preserve operation, project, pilot, and material identity boundaries';
  END IF;

  IF EXISTS (
    WITH RECURSIVE walk AS (
      SELECT NEW."descendant_lot_id" AS lot_id
      UNION
      SELECT e."descendant_lot_id"
        FROM "feedstock_genealogy_edges" e
        JOIN walk ON e."organization_id" = NEW."organization_id"
                  AND e."ancestor_lot_id" = walk.lot_id
    )
    SELECT 1 FROM walk WHERE lot_id = NEW."ancestor_lot_id"
  ) THEN
    RAISE EXCEPTION 'genealogy cycle is forbidden';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER feedstock_edges_acyclic
  BEFORE INSERT ON "feedstock_genealogy_edges"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_genealogy_acyclic();

CREATE OR REPLACE FUNCTION forgeops_pa_sample_identity_consistent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  container_lot UUID;
  container_project UUID;
  container_pilot UUID;
  lot_identity UUID;
BEGIN
  SELECT "lot_id", "project_id", "pilot_id"
    INTO container_lot, container_project, container_pilot
    FROM "feedstock_containers"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_container_id" = NEW."container_id";

  IF container_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'sample lot must match the container lot; identity is not inherited silently';
  END IF;

  IF container_project IS DISTINCT FROM NEW."project_id"
     OR container_pilot IS DISTINCT FROM NEW."pilot_id" THEN
    RAISE EXCEPTION 'sample project and pilot must match the container';
  END IF;

  SELECT "material_identity_id" INTO lot_identity
    FROM "feedstock_lots"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_lot_id" = NEW."lot_id";

  IF lot_identity IS DISTINCT FROM NEW."material_identity_id" THEN
    RAISE EXCEPTION 'sample material identity must match the lot identity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "characterization_methods" method
     WHERE method."organization_id" = NEW."organization_id"
       AND method."characterization_method_id" = NEW."method_id"
       AND method."family" = 'SAMPLING_RECORD'
       AND method."domain" = 'SAMPLING'
  ) THEN
    RAISE EXCEPTION 'sample must cite a registered SAMPLING_RECORD method';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER powder_samples_identity_consistent
  BEFORE INSERT ON "powder_samples"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_sample_identity_consistent();

CREATE OR REPLACE FUNCTION forgeops_pa_result_identity_consistent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sample_lot UUID;
  sample_container UUID;
  sample_identity UUID;
  sample_project UUID;
  sample_pilot UUID;
  lot_identity_key TEXT;
  registered_method RECORD;
BEGIN
  SELECT "lot_id", "container_id", "material_identity_id", "project_id", "pilot_id"
    INTO sample_lot, sample_container, sample_identity, sample_project, sample_pilot
    FROM "powder_samples"
   WHERE "organization_id" = NEW."organization_id"
     AND "powder_sample_id" = NEW."sample_id";

  IF sample_lot IS DISTINCT FROM NEW."lot_id"
     OR sample_container IS DISTINCT FROM NEW."container_id"
     OR sample_identity IS DISTINCT FROM NEW."material_identity_id"
     OR sample_project IS DISTINCT FROM NEW."project_id"
     OR sample_pilot IS DISTINCT FROM NEW."pilot_id" THEN
    RAISE EXCEPTION 'characterization result lot/container/sample identity is inconsistent';
  END IF;

  SELECT "material_identity_key" INTO lot_identity_key
    FROM "feedstock_lots"
   WHERE "organization_id" = NEW."organization_id"
     AND "feedstock_lot_id" = NEW."lot_id";

  IF lot_identity_key IS DISTINCT FROM NEW."material_identity_key" THEN
    RAISE EXCEPTION 'characterization result material identity key does not match the lot';
  END IF;

  SELECT "method_key", "family"::TEXT, "domain"
    INTO registered_method
    FROM "characterization_methods"
   WHERE "organization_id" = NEW."organization_id"
     AND "characterization_method_id" = NEW."method_id";

  IF NOT FOUND
     OR registered_method."method_key" IS DISTINCT FROM NEW."method_key"
     OR registered_method."family" IS DISTINCT FROM NEW."method_family"::TEXT
     OR registered_method."domain" IS DISTINCT FROM NEW."domain" THEN
    RAISE EXCEPTION 'characterization result does not match its registered method';
  END IF;

  IF NEW."source_path" = 'PSD_CSV'
     AND (NEW."domain" <> 'PSD_RAW' OR registered_method."family" NOT LIKE 'PSD_%') THEN
    RAISE EXCEPTION 'PSD CSV requires a PSD method in the PSD_RAW domain';
  END IF;

  IF NEW."source_path" = 'CHEMISTRY_CSV'
     AND (NEW."domain" <> 'CHEMISTRY' OR registered_method."family" NOT LIKE 'CHEMISTRY_%') THEN
    RAISE EXCEPTION 'chemistry CSV requires a chemistry method in the CHEMISTRY domain';
  END IF;

  IF NEW."validity" = 'VERIFIED'
     AND (
       NEW."reviewer_person_id" IS NULL
       OR NEW."reviewed_at" IS NULL
       OR NEW."reviewer_person_id" IS DISTINCT FROM NEW."created_by_person_id"
     ) THEN
    RAISE EXCEPTION 'verified characterization requires review by the authenticated creator';
  END IF;

  IF NEW."validity" = 'VERIFIED' AND NOT EXISTS (
    SELECT 1
      FROM "process_assurance_authority_seats" seat
     WHERE seat."organization_id" = NEW."organization_id"
       AND seat."pilot_id" = NEW."pilot_id"
       AND seat."seat" IN ('MATERIALS', 'QUALITY')
       AND NEW."reviewer_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
  ) THEN
    RAISE EXCEPTION 'verified characterization reviewer must hold the MATERIALS or QUALITY authority seat';
  END IF;

  IF NEW."validity" = 'VERIFIED'
     AND (NEW."evidence_type" = 'ASSUMED' OR NEW."pin_kind" = 'FIXTURE_ASSUMPTION') THEN
    RAISE EXCEPTION 'assumed or fixture evidence cannot become VERIFIED';
  END IF;

  IF NEW."domain" = 'PSD_RAW' AND NEW."validity" = 'VERIFIED' AND (
       jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object'
       OR jsonb_typeof(NEW."payload" -> 'bins') IS DISTINCT FROM 'array'
       OR jsonb_array_length(NEW."payload" -> 'bins') < 2
       OR jsonb_typeof(NEW."payload" -> 'repeats') IS DISTINCT FROM 'array'
       OR jsonb_array_length(NEW."payload" -> 'repeats') < 1
       OR NULLIF(BTRIM(NEW."payload" ->> 'methodKey'), '') IS NULL
       OR NEW."payload" ->> 'methodKey' IS DISTINCT FROM NEW."method_key"
       OR NEW."payload" ->> 'basis' IS DISTINCT FROM NEW."basis"::TEXT
       OR NEW."payload" ->> 'units' IS DISTINCT FROM NEW."units"
       OR NEW."payload" -> 'd10' IS NULL
       OR NEW."payload" -> 'd50' IS NULL
       OR NEW."payload" -> 'd90' IS NULL
       OR NEW."payload" -> 'lowerTailFraction' IS NULL
       OR NEW."payload" -> 'upperTailFraction' IS NULL
     ) THEN
    RAISE EXCEPTION 'PSD characterization payload is structurally incomplete or method-inconsistent';
  END IF;

  IF NEW."domain" = 'CHEMISTRY' AND NEW."validity" = 'VERIFIED' AND (
       jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object'
       OR jsonb_typeof(NEW."payload" -> 'analytes') IS DISTINCT FROM 'array'
       OR jsonb_array_length(NEW."payload" -> 'analytes') < 1
       OR NEW."payload" ->> 'methodKey' IS DISTINCT FROM NEW."method_key"
       OR NEW."payload" ->> 'unitsBasis' IS DISTINCT FROM NEW."units"
     ) THEN
    RAISE EXCEPTION 'chemistry characterization payload is structurally incomplete or method-inconsistent';
  END IF;

  IF NEW."domain" NOT IN ('PSD_RAW', 'CHEMISTRY')
     AND NEW."validity" = 'VERIFIED' AND (
       jsonb_typeof(NEW."payload") IS DISTINCT FROM 'object'
       OR NEW."payload" ->> 'methodKey' IS DISTINCT FROM NEW."method_key"
       OR jsonb_typeof(NEW."payload" -> 'facts') IS DISTINCT FROM 'array'
       OR jsonb_array_length(NEW."payload" -> 'facts') < 1
       OR EXISTS (
         SELECT 1
           FROM jsonb_array_elements(NEW."payload" -> 'facts') fact
          WHERE jsonb_typeof(fact) IS DISTINCT FROM 'object'
             OR NULLIF(BTRIM(fact ->> 'factKey'), '') IS NULL
             OR jsonb_typeof(fact -> 'value') NOT IN ('string', 'number', 'boolean')
             OR (fact -> 'unit' IS NOT NULL AND jsonb_typeof(fact -> 'unit') NOT IN ('string', 'null'))
             OR (fact -> 'qualifier' IS NOT NULL AND jsonb_typeof(fact -> 'qualifier') NOT IN ('string', 'null'))
       )
     ) THEN
    RAISE EXCEPTION 'feedstock BOK fact payload is structurally incomplete or method-inconsistent';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER characterization_results_identity_consistent
  BEFORE INSERT ON "characterization_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_result_identity_consistent();

CREATE OR REPLACE FUNCTION forgeops_pa_characterization_change_invalidates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "gate" = 'G1'
     AND "validity" = 'VALID';

  UPDATE "feedstock_passports"
     SET "validity" = 'INVALIDATED',
         "invalidation_reason" = 'Characterization evidence changed after G1 evaluation.',
         "invalidated_at" = CURRENT_TIMESTAMP
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "validity" = 'VALID';

  RETURN NEW;
END;
$$;

CREATE TRIGGER characterization_results_invalidate_g1
  AFTER INSERT ON "characterization_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_characterization_change_invalidates();

CREATE OR REPLACE FUNCTION forgeops_pa_late_exposure_invalidates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  cutoff TIMESTAMPTZ;
BEGIN
  cutoff := GREATEST(NEW."occurred_at", NEW."recorded_at");

  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "gate" = 'G1'
     AND "validity" = 'VALID'
     AND "created_at" < cutoff;

  UPDATE "feedstock_passports"
     SET "validity" = 'INVALIDATED',
         "invalidation_reason" = 'Late container exposure event invalidated prior G1 eligibility.',
         "invalidated_at" = CURRENT_TIMESTAMP
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "validity" = 'VALID'
     AND "created_at" < cutoff;

  RETURN NEW;
END;
$$;

CREATE TRIGGER exposure_events_invalidate_g1
  AFTER INSERT ON "exposure_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_late_exposure_invalidates();

CREATE OR REPLACE FUNCTION forgeops_pa_custody_change_invalidates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "gate" = 'G1'
     AND "validity" = 'VALID'
     AND "created_at" < NEW."recorded_at";

  UPDATE "feedstock_passports"
     SET "validity" = 'INVALIDATED',
         "invalidation_reason" = 'Container custody changed after G1 evaluation.',
         "invalidated_at" = CURRENT_TIMESTAMP
   WHERE "organization_id" = NEW."organization_id"
     AND "container_id" = NEW."container_id"
     AND "validity" = 'VALID'
     AND "created_at" < NEW."recorded_at";

  RETURN NEW;
END;
$$;

CREATE TRIGGER container_custody_events_invalidate_g1
  AFTER INSERT ON "container_custody_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_custody_change_invalidates();

CREATE OR REPLACE FUNCTION forgeops_pa_g1_rule_matches(
    p_predicates JSONB,
    p_snapshot JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF jsonb_typeof(p_predicates) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' THEN
    RETURN FALSE;
  END IF;

  RETURN
    (p_predicates ->> 'identityKey' IS NULL
      OR p_predicates ->> 'identityKey' = p_snapshot ->> 'targetMaterialIdentityKey')
    AND (p_predicates ->> 'designation' IS NULL
      OR p_predicates ->> 'designation' = p_snapshot ->> 'designation')
    AND (p_predicates ->> 'isCandidate' IS NULL
      OR (p_predicates ->> 'isCandidate')::BOOLEAN = (p_snapshot ->> 'isCandidate')::BOOLEAN)
    AND (p_predicates ->> 'isNewProduct' IS NULL
      OR (p_predicates ->> 'isNewProduct')::BOOLEAN = (p_snapshot ->> 'isNewProduct')::BOOLEAN)
    AND (p_predicates ->> 'criticality' IS NULL
      OR p_predicates ->> 'criticality' = p_snapshot ->> 'criticality')
    AND (p_predicates ->> 'intendedEvidenceUse' IS NULL
      OR p_predicates ->> 'intendedEvidenceUse' = p_snapshot ->> 'intendedEvidenceUse')
    AND (
      p_predicates -> 'supplierManufacturingChange' IS NULL
      OR p_predicates -> 'supplierManufacturingChange' = 'null'::JSONB
      OR p_predicates -> 'supplierManufacturingChange'
        = p_snapshot -> 'supplierManufacturingChange'
    )
    AND (
      p_predicates -> 'invokedRequirements' IS NULL
      OR p_predicates -> 'invokedRequirements' = 'null'::JSONB
      OR (
        jsonb_typeof(p_predicates -> 'invokedRequirements') = 'array'
        AND jsonb_typeof(p_snapshot -> 'invokedRequirements') = 'array'
        AND jsonb_array_length(p_predicates -> 'invokedRequirements')
          = jsonb_array_length(p_snapshot -> 'invokedRequirements')
        AND (p_predicates -> 'invokedRequirements')
          @> (p_snapshot -> 'invokedRequirements')
        AND (p_predicates -> 'invokedRequirements')
          <@ (p_snapshot -> 'invokedRequirements')
      )
    );
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_g1_pass_backed_by_records(
    p_organization_id UUID,
    p_pilot_id UUID,
    p_matrix_id UUID,
    p_matrix_version INTEGER,
    p_lot_id UUID,
    p_container_id UUID,
    p_sample_id UUID,
    p_snapshot JSONB,
    p_result JSONB,
    p_gate_value TEXT,
    p_status_value TEXT,
    p_validity "process_assurance_record_validity"
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  latest_exposure_id UUID;
  latest_exposure_cutoff TIMESTAMPTZ;
  custody_recorded_at TIMESTAMPTZ;
  expected_rule_ids JSONB;
  prohibited_rule_present BOOLEAN;
  required_domain TEXT;
BEGIN
  IF p_gate_value <> 'G1' OR p_status_value NOT IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
    RETURN TRUE;
  END IF;

  IF p_validity <> 'VALID' THEN
    RETURN TRUE;
  END IF;

  IF p_organization_id IS NULL OR p_pilot_id IS NULL OR p_matrix_id IS NULL
     OR p_matrix_version IS NULL OR p_lot_id IS NULL OR p_container_id IS NULL
     OR p_sample_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF jsonb_typeof(p_snapshot -> 'feedstockContext') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_snapshot #> '{feedstockContext,evidenceResultIds}') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot -> 'evidence') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_result) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_result -> 'ruleIds') IS DISTINCT FROM 'array'
     OR p_result ->> 'gate' IS DISTINCT FROM 'G1'
     OR p_result ->> 'status' IS DISTINCT FROM p_status_value
     OR p_result ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED' THEN
    RETURN FALSE;
  END IF;

  SELECT jsonb_agg(to_jsonb(rule."rule_key") ORDER BY rule."sort_order"),
         COALESCE(bool_or(rule."default_action" = 'PROHIBIT'), FALSE)
    INTO expected_rule_ids, prohibited_rule_present
    FROM "process_assurance_applicability_rules" rule
   WHERE rule."organization_id" = p_organization_id
     AND rule."matrix_id" = p_matrix_id
     AND forgeops_pa_g1_rule_matches(rule."predicates", p_snapshot);

  IF expected_rule_ids IS NULL
     OR prohibited_rule_present
     OR p_result -> 'ruleIds' IS DISTINCT FROM expected_rule_ids THEN
    RETURN FALSE;
  END IF;

  IF jsonb_array_length(p_snapshot #> '{feedstockContext,evidenceResultIds}') = 0
     OR jsonb_array_length(p_snapshot #> '{feedstockContext,evidenceResultIds}')
        <> jsonb_array_length(p_snapshot -> 'evidence')
     OR p_snapshot #>> '{feedstockContext,lotId}' IS DISTINCT FROM p_lot_id::TEXT
     OR p_snapshot #>> '{feedstockContext,containerId}' IS DISTINCT FROM p_container_id::TEXT
     OR p_snapshot #>> '{feedstockContext,sampleId}' IS DISTINCT FROM p_sample_id::TEXT
     OR NULLIF(BTRIM(p_snapshot #>> '{feedstockContext,asOf}'), '') IS NULL THEN
    RETURN FALSE;
  END IF;

  IF (
    SELECT COUNT(DISTINCT result_id)
      FROM jsonb_array_elements_text(
        p_snapshot #> '{feedstockContext,evidenceResultIds}'
      ) AS result(result_id)
  ) <> jsonb_array_length(p_snapshot #> '{feedstockContext,evidenceResultIds}') THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "process_assurance_applicability_matrices" matrix
      JOIN "process_assurance_pilots" pilot
        ON pilot."organization_id" = matrix."organization_id"
       AND pilot."process_assurance_pilot_id" = matrix."pilot_id"
     WHERE matrix."organization_id" = p_organization_id
       AND matrix."pilot_id" = p_pilot_id
       AND matrix."process_assurance_applicability_matrix_id" = p_matrix_id
       AND matrix."version" = p_matrix_version
       AND matrix."state" = 'RELEASED'
       AND pilot."data_classification"::TEXT = p_snapshot ->> 'dataClassification'
  ) THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT required_seat
      FROM unnest(ARRAY['MATERIALS', 'QUALITY']::TEXT[]) required(required_seat)
     WHERE NOT EXISTS (
       SELECT 1
         FROM "process_assurance_authority_seats" seat
        WHERE seat."organization_id" = p_organization_id
          AND seat."pilot_id" = p_pilot_id
          AND seat."seat"::TEXT = required.required_seat
     )
  ) THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "feedstock_containers" c
      JOIN "feedstock_lots" l
        ON l."organization_id" = c."organization_id"
       AND l."feedstock_lot_id" = c."lot_id"
      JOIN "feedstock_products" product
        ON product."organization_id" = l."organization_id"
       AND product."feedstock_product_id" = l."product_id"
      JOIN "process_assurance_material_identities" identity
        ON identity."organization_id" = l."organization_id"
       AND identity."process_assurance_material_identity_id" = l."material_identity_id"
      JOIN "powder_samples" s
        ON s."organization_id" = c."organization_id"
       AND s."powder_sample_id" = p_sample_id
      JOIN "characterization_methods" sampling_method
        ON sampling_method."organization_id" = s."organization_id"
       AND sampling_method."characterization_method_id" = s."method_id"
     WHERE c."organization_id" = p_organization_id
       AND c."pilot_id" = p_pilot_id
       AND c."feedstock_container_id" = p_container_id
       AND c."lot_id" = p_lot_id
       AND l."pilot_id" = p_pilot_id
       AND s."pilot_id" = p_pilot_id
       AND s."container_id" = p_container_id
       AND s."lot_id" = p_lot_id
       AND s."representative" = TRUE
       AND sampling_method."family" = 'SAMPLING_RECORD'
       AND sampling_method."domain" = 'SAMPLING'
       AND c."custody_holder_person_id" IS NOT NULL
       AND c."custody_recorded_at" IS NOT NULL
       AND c."status" IN ('SEALED', 'OPEN')
       AND EXISTS (
         SELECT 1
           FROM "container_custody_events" custody_event
          WHERE custody_event."organization_id" = c."organization_id"
            AND custody_event."container_id" = c."feedstock_container_id"
            AND custody_event."custody_holder_person_id" = c."custody_holder_person_id"
            AND custody_event."custody_location" = c."custody_location"
            AND custody_event."recorded_at" = c."custody_recorded_at"
            AND p_snapshot #>> '{feedstockContext,latestCustodyEventId}' = custody_event."container_custody_event_id"::TEXT
            AND NOT EXISTS (
              SELECT 1
                FROM "container_custody_events" newer_custody
               WHERE newer_custody."organization_id" = custody_event."organization_id"
                 AND newer_custody."container_id" = custody_event."container_id"
                 AND (
                   newer_custody."recorded_at" > custody_event."recorded_at"
                   OR (
                     newer_custody."recorded_at" = custody_event."recorded_at"
                     AND newer_custody."container_custody_event_id" > custody_event."container_custody_event_id"
                   )
                 )
            )
       )
       AND p_snapshot #>> '{feedstockContext,productId}' = product."feedstock_product_id"::TEXT
       AND p_snapshot #>> '{feedstockContext,custodyHolderPersonId}' = c."custody_holder_person_id"::TEXT
       AND (p_snapshot #>> '{feedstockContext,custodyRecordedAt}')::TIMESTAMPTZ = c."custody_recorded_at"
       AND p_snapshot ->> 'targetMaterialIdentityKey' = l."material_identity_key"
       AND p_snapshot ->> 'evidenceMaterialIdentityKey' = l."material_identity_key"
       AND p_snapshot ->> 'governingSpecRevision' = identity."governing_spec_revision"
       AND (p_snapshot ->> 'isCandidate')::BOOLEAN = product."is_candidate"
       AND (p_snapshot ->> 'isNewProduct')::BOOLEAN = product."is_new_product"
  ) THEN
    RETURN FALSE;
  END IF;

  SELECT e."exposure_event_id", GREATEST(e."occurred_at", e."recorded_at")
    INTO latest_exposure_id, latest_exposure_cutoff
    FROM "exposure_events" e
   WHERE e."organization_id" = p_organization_id
     AND e."container_id" = p_container_id
   ORDER BY GREATEST(e."occurred_at", e."recorded_at") DESC, e."exposure_event_id" DESC
   LIMIT 1;

  SELECT c."custody_recorded_at"
    INTO custody_recorded_at
    FROM "feedstock_containers" c
   WHERE c."organization_id" = p_organization_id
     AND c."feedstock_container_id" = p_container_id;

  IF latest_exposure_id IS NULL
     OR p_snapshot #>> '{feedstockContext,latestExposureId}' IS DISTINCT FROM latest_exposure_id::TEXT THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements_text(
        p_snapshot #> '{feedstockContext,evidenceResultIds}'
      ) AS context_result(result_id)
     WHERE NOT EXISTS (
       SELECT 1
         FROM "characterization_results" r
        WHERE r."organization_id" = p_organization_id
          AND r."characterization_result_id"::TEXT = context_result.result_id
          AND r."sample_id" = p_sample_id
          AND r."lot_id" = p_lot_id
          AND r."container_id" = p_container_id
          AND r."validity" = 'VERIFIED'
          AND r."evidence_type" IN ('MEASURED', 'HUMAN_APPROVED')
          AND r."pin_kind" <> 'FIXTURE_ASSUMPTION'
          AND r."reviewer_person_id" = r."created_by_person_id"
          AND r."reviewed_at" IS NOT NULL
          AND r."real_world_authority" = FALSE
          AND r."created_at" <= (p_snapshot #>> '{feedstockContext,asOf}')::TIMESTAMPTZ
          AND NOT EXISTS (
            SELECT 1
              FROM "characterization_results" newer_result
             WHERE newer_result."organization_id" = r."organization_id"
               AND newer_result."sample_id" = r."sample_id"
               AND newer_result."domain" = r."domain"
               AND (
                 newer_result."created_at" > r."created_at"
                 OR (
                   newer_result."created_at" = r."created_at"
                   AND newer_result."characterization_result_id" > r."characterization_result_id"
                 )
               )
          )
          AND EXISTS (
            SELECT 1
              FROM jsonb_array_elements(p_snapshot -> 'evidence') evidence
             WHERE evidence ->> 'domain' = r."domain"
               AND evidence ->> 'materialIdentityKey' = r."material_identity_key"
               AND evidence ->> 'methodId' = r."method_key"
               AND evidence ->> 'instrumentId' = r."instrument_id"
               AND evidence ->> 'laboratoryId' = r."laboratory_id"
               AND evidence ->> 'rawAssetSha256' = r."raw_asset_sha256"
               AND evidence ->> 'reviewerPersonId' = r."reviewer_person_id"::TEXT
          )
     )
  ) THEN
    RETURN FALSE;
  END IF;

  FOR required_domain IN
    SELECT domain
      FROM (
        VALUES ('SAMPLING'), ('CHEMISTRY'), ('PSD_RAW'), ('EXPOSURE_CUSTODY')
      ) always_on(domain)
    UNION
    SELECT required.domain
      FROM "process_assurance_applicability_rules" rule
      CROSS JOIN LATERAL jsonb_array_elements_text(rule."required_domains") required(domain)
     WHERE rule."organization_id" = p_organization_id
       AND rule."matrix_id" = p_matrix_id
       AND forgeops_pa_g1_rule_matches(rule."predicates", p_snapshot)
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM "characterization_results" r
        JOIN jsonb_array_elements_text(
          p_snapshot #> '{feedstockContext,evidenceResultIds}'
        ) context_result(result_id)
          ON context_result.result_id = r."characterization_result_id"::TEXT
       WHERE r."organization_id" = p_organization_id
         AND r."sample_id" = p_sample_id
         AND r."lot_id" = p_lot_id
         AND r."container_id" = p_container_id
         AND r."domain" = required_domain
         AND r."validity" = 'VERIFIED'
         AND r."evidence_type" IN ('MEASURED', 'HUMAN_APPROVED')
         AND r."pin_kind" <> 'FIXTURE_ASSUMPTION'
         AND r."reviewer_person_id" = r."created_by_person_id"
         AND r."reviewed_at" IS NOT NULL
         AND r."real_world_authority" = FALSE
         AND NOT EXISTS (
           SELECT 1
             FROM "characterization_results" newer_result
            WHERE newer_result."organization_id" = r."organization_id"
              AND newer_result."sample_id" = r."sample_id"
              AND newer_result."domain" = r."domain"
              AND (
                newer_result."created_at" > r."created_at"
                OR (
                  newer_result."created_at" = r."created_at"
                  AND newer_result."characterization_result_id" > r."characterization_result_id"
                )
              )
         )
         AND EXISTS (
           SELECT 1
             FROM "process_assurance_applicability_rules" permitting_rule
            WHERE permitting_rule."organization_id" = p_organization_id
              AND permitting_rule."matrix_id" = p_matrix_id
              AND forgeops_pa_g1_rule_matches(permitting_rule."predicates", p_snapshot)
              AND permitting_rule."required_domains" ? required_domain
              AND permitting_rule."permitted_evidence_types" ? r."evidence_type"::TEXT
         )
    ) THEN
      RETURN FALSE;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
      FROM "characterization_results" r
      JOIN jsonb_array_elements_text(
        p_snapshot #> '{feedstockContext,evidenceResultIds}'
      ) AS context_result(result_id)
        ON context_result.result_id = r."characterization_result_id"::TEXT
     WHERE r."organization_id" = p_organization_id
       AND r."sample_id" = p_sample_id
       AND r."container_id" = p_container_id
       AND r."domain" = 'EXPOSURE_CUSTODY'
       AND r."created_at" >= latest_exposure_cutoff
       AND r."created_at" >= custody_recorded_at
  ) THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_g1_pass_insert_requires_valid()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '23514',
    MESSAGE = 'A newly inserted G1 PASS or PASS_WITH_CONSTRAINT evaluation must be VALID.',
    CONSTRAINT = 'pa_evaluations_g1_pass_insert_valid';
END;
$$;

DROP TRIGGER IF EXISTS pa_evaluations_g1_pass_insert_valid
  ON "process_assurance_gate_evaluations";
CREATE TRIGGER pa_evaluations_g1_pass_insert_valid
  BEFORE INSERT ON "process_assurance_gate_evaluations"
  FOR EACH ROW
  WHEN (
    NEW."gate" = 'G1'
    AND NEW."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
    AND NEW."validity" IS DISTINCT FROM 'VALID'
  )
  EXECUTE FUNCTION forgeops_pa_g1_pass_insert_requires_valid();

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_g1_pass_backed_by_records"
  CHECK (
    forgeops_pa_g1_pass_backed_by_records(
      "organization_id", "pilot_id", "matrix_id", "matrix_version",
      "lot_id", "container_id", "sample_id", "snapshot", "result", "gate", "status", "validity"
    )
  ) NOT VALID;

ALTER FUNCTION forgeops_pa_gaps_insert_guard()
  RENAME TO forgeops_pa_feasibility_gaps_insert_guard;

DROP TRIGGER IF EXISTS pa_gaps_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_feasibility_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW
  WHEN (NEW."case_id" IS NOT NULL)
  EXECUTE FUNCTION forgeops_pa_feasibility_gaps_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_feedstock_gaps_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NULL OR NEW."container_id" IS NULL THEN
    RAISE EXCEPTION 'feedstock gap has an invalid object binding';
  END IF;

  PERFORM 1
    FROM "auth_sessions" session
   WHERE session."organization_id" = NEW."organization_id"
     AND session."person_id" = NEW."created_by_person_id"
     AND session."auth_session_id" = NEW."created_session_id"
     AND session."revoked_at" IS NULL
     AND session."expires_at" > CURRENT_TIMESTAMP;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'feedstock gap requires a current authenticated creator session';
  END IF;

  IF NEW."owner_person_id" IS NOT NULL THEN
    PERFORM 1
      FROM "process_assurance_authority_seats" seat
     WHERE seat."organization_id" = NEW."organization_id"
       AND seat."pilot_id" = NEW."pilot_id"
       AND seat."seat" = NEW."owner_seat"
       AND NEW."owner_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
     FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'feedstock gap owner must hold its named authority seat';
    END IF;
  END IF;

  IF NEW."origin" = 'GATE_EVALUATION' THEN
    PERFORM 1
      FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = NEW."organization_id"
       AND evaluation."pilot_id" = NEW."pilot_id"
       AND evaluation."lot_id" = NEW."lot_id"
       AND evaluation."container_id" = NEW."container_id"
       AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
       AND EXISTS (
         SELECT 1
           FROM jsonb_array_elements(evaluation."result" -> 'gaps') gap
          WHERE gap ->> 'code' = NEW."code"
            AND gap ->> 'message' = NEW."message"
       )
     FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'feedstock gate gap must be emitted by its deterministic evaluation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_feedstock_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW
  WHEN (NEW."case_id" IS NULL)
  EXECUTE FUNCTION forgeops_pa_feedstock_gaps_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_feedstock_gap_refs_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
     OR NEW."container_id" IS DISTINCT FROM OLD."container_id"
     OR NEW."passport_id" IS DISTINCT FROM OLD."passport_id" THEN
    RAISE EXCEPTION 'feedstock gap lineage is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_feedstock_refs_immutable
  BEFORE UPDATE ON "process_assurance_gaps"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_feedstock_gap_refs_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_feedstock_passport_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  evaluation_record RECORD;
  latest_evaluation_id UUID;
BEGIN
  SELECT evaluation."lot_id", evaluation."container_id", evaluation."sample_id",
         evaluation."pilot_id", evaluation."gate", evaluation."status", evaluation."validity",
         evaluation."snapshot", evaluation."snapshot_sha256", evaluation."result"
    INTO evaluation_record
    FROM "process_assurance_gate_evaluations" evaluation
   WHERE evaluation."organization_id" = NEW."organization_id"
     AND evaluation."process_assurance_gate_evaluation_id" = NEW."evaluation_id"
   FOR KEY SHARE;

  IF NOT FOUND
     OR evaluation_record."pilot_id" IS DISTINCT FROM NEW."pilot_id"
     OR evaluation_record."lot_id" IS DISTINCT FROM NEW."lot_id"
     OR evaluation_record."container_id" IS DISTINCT FROM NEW."container_id"
     OR evaluation_record."sample_id" IS DISTINCT FROM NEW."sample_id"
     OR evaluation_record."gate" IS DISTINCT FROM 'G1'
     OR evaluation_record."status" NOT IN ('PASS', 'PASS_WITH_CONSTRAINT')
     OR evaluation_record."validity" IS DISTINCT FROM 'VALID' THEN
    RAISE EXCEPTION 'feedstock passport requires a matching current passing G1 evaluation';
  END IF;

  SELECT evaluation."process_assurance_gate_evaluation_id"
    INTO latest_evaluation_id
    FROM "process_assurance_gate_evaluations" evaluation
   WHERE evaluation."organization_id" = NEW."organization_id"
     AND evaluation."container_id" = NEW."container_id"
     AND evaluation."gate" = 'G1'
   ORDER BY evaluation."created_at" DESC,
            evaluation."process_assurance_gate_evaluation_id" DESC
   LIMIT 1;

  IF latest_evaluation_id IS DISTINCT FROM NEW."evaluation_id" THEN
    RAISE EXCEPTION 'feedstock passport requires the latest G1 evaluation for its container';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "feedstock_containers" container
      JOIN "feedstock_lots" lot
        ON lot."organization_id" = container."organization_id"
       AND lot."feedstock_lot_id" = container."lot_id"
      JOIN "feedstock_products" product
        ON product."organization_id" = lot."organization_id"
       AND product."feedstock_product_id" = lot."product_id"
      JOIN "powder_samples" sample
        ON sample."organization_id" = container."organization_id"
       AND sample."powder_sample_id" = NEW."sample_id"
     WHERE container."organization_id" = NEW."organization_id"
       AND container."project_id" = NEW."project_id"
       AND container."pilot_id" = NEW."pilot_id"
       AND container."feedstock_container_id" = NEW."container_id"
       AND lot."feedstock_lot_id" = NEW."lot_id"
       AND product."feedstock_product_id" = NEW."product_id"
       AND sample."container_id" = NEW."container_id"
       AND sample."lot_id" = NEW."lot_id"
       AND sample."representative" = TRUE
  ) THEN
    RAISE EXCEPTION 'feedstock passport product, lot, container, and sample lineage is inconsistent';
  END IF;

  IF NEW."snapshot" #>> '{product,id}' IS DISTINCT FROM NEW."product_id"::TEXT
     OR NEW."snapshot" #>> '{lot,id}' IS DISTINCT FROM NEW."lot_id"::TEXT
     OR NEW."snapshot" #>> '{container,id}' IS DISTINCT FROM NEW."container_id"::TEXT
     OR NEW."snapshot" #>> '{sample,id}' IS DISTINCT FROM NEW."sample_id"::TEXT
     OR NEW."snapshot" -> 'evaluation' IS DISTINCT FROM evaluation_record."result"
     OR NEW."snapshot" -> 'snapshot' IS DISTINCT FROM evaluation_record."snapshot"
     OR NEW."snapshot" ->> 'snapshotSha256' IS DISTINCT FROM evaluation_record."snapshot_sha256"
     OR NEW."snapshot" ->> 'productionReleaseLabel' IS DISTINCT FROM 'PILOT / NOT PRODUCTION RELEASE'
     OR NEW."snapshot" ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
     OR NEW."snapshot" ->> 'aiRole' IS DISTINCT FROM 'NONE' THEN
    RAISE EXCEPTION 'feedstock passport snapshot does not match its governed decision lineage';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER feedstock_passports_insert_guard
  BEFORE INSERT ON "feedstock_passports"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_feedstock_passport_insert_guard();

ALTER FUNCTION forgeops_pa_artifacts_insert_guard()
  RENAME TO forgeops_pa_feasibility_artifacts_insert_guard;

DROP TRIGGER IF EXISTS pa_artifacts_insert_guard ON "process_assurance_issued_artifacts";
CREATE TRIGGER pa_artifacts_feasibility_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW
  WHEN (NEW."kind" <> 'FEEDSTOCK_PASSPORT')
  EXECUTE FUNCTION forgeops_pa_feasibility_artifacts_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_feedstock_artifact_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  passport_record RECORD;
  content_json JSONB;
BEGIN
  IF NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."passport_id" IS NULL OR NEW."lot_id" IS NULL OR NEW."container_id" IS NULL THEN
    RAISE EXCEPTION 'feedstock passport artifact has an invalid object binding';
  END IF;

  SELECT passport."project_id", passport."pilot_id", passport."lot_id",
         passport."container_id", passport."snapshot", passport."snapshot_sha256",
         passport."validity", evaluation."status", evaluation."result",
         evaluation."snapshot" AS evaluation_snapshot,
         evaluation."snapshot_sha256" AS evaluation_snapshot_sha256
    INTO passport_record
    FROM "feedstock_passports" passport
    JOIN "process_assurance_gate_evaluations" evaluation
      ON evaluation."organization_id" = passport."organization_id"
     AND evaluation."process_assurance_gate_evaluation_id" = passport."evaluation_id"
   WHERE passport."organization_id" = NEW."organization_id"
     AND passport."feedstock_passport_id" = NEW."passport_id"
   FOR KEY SHARE OF passport, evaluation;

  IF NOT FOUND
     OR passport_record."project_id" IS DISTINCT FROM NEW."project_id"
     OR passport_record."pilot_id" IS DISTINCT FROM NEW."pilot_id"
     OR passport_record."lot_id" IS DISTINCT FROM NEW."lot_id"
     OR passport_record."container_id" IS DISTINCT FROM NEW."container_id"
     OR passport_record."validity" IS DISTINCT FROM 'VALID'
     OR passport_record."status" NOT IN ('PASS', 'PASS_WITH_CONSTRAINT')
     OR passport_record."status" IS DISTINCT FROM NEW."approval_state" THEN
    RAISE EXCEPTION 'feedstock artifact requires a matching current passport and G1 decision';
  END IF;

  BEGIN
    content_json := convert_from(NEW."content", 'UTF8')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'feedstock passport artifact content must be UTF-8 JSON';
  END;

  IF NEW."input_snapshot" IS DISTINCT FROM passport_record."snapshot"
     OR content_json IS DISTINCT FROM passport_record."snapshot"
     OR NEW."input_snapshot_sha256" IS DISTINCT FROM passport_record."snapshot_sha256"
     OR NEW."input_snapshot" ->> 'generatorVersion' IS DISTINCT FROM NEW."generator_version"
     OR NEW."input_snapshot" -> 'evaluation' IS DISTINCT FROM passport_record."result"
     OR NEW."input_snapshot" -> 'snapshot' IS DISTINCT FROM passport_record."evaluation_snapshot"
     OR NEW."input_snapshot" ->> 'snapshotSha256' IS DISTINCT FROM passport_record."evaluation_snapshot_sha256"
     OR NEW."production_release_label" IS DISTINCT FROM 'PILOT / NOT PRODUCTION RELEASE'
     OR NEW."production_release_state" IS DISTINCT FROM 'NOT_AUTHORIZED'
     OR NEW."input_snapshot" ->> 'productionReleaseLabel' IS DISTINCT FROM NEW."production_release_label"
     OR NEW."input_snapshot" ->> 'productionReleaseState' IS DISTINCT FROM NEW."production_release_state"
     OR NEW."input_snapshot" ->> 'aiRole' IS DISTINCT FROM 'NONE' THEN
    RAISE EXCEPTION 'feedstock passport artifact bytes do not match governed passport lineage';
  END IF;

  PERFORM 1
    FROM "process_assurance_pilots" pilot
   WHERE pilot."organization_id" = NEW."organization_id"
     AND pilot."project_id" = NEW."project_id"
     AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
     AND pilot."data_classification" = NEW."data_classification";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'feedstock artifact classification must match its pilot';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_artifacts_feedstock_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW
  WHEN (NEW."kind" = 'FEEDSTOCK_PASSPORT')
  EXECUTE FUNCTION forgeops_pa_feedstock_artifact_insert_guard();
