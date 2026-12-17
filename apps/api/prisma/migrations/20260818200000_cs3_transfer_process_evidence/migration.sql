-- Purpose: Adds transfer assessments, process evidence, envelopes, and G2 enforcement persistence.
--
-- Spec Reference: CS3 Transfer and Process Evidence; FORGEOPS-PRELIMINARY-SPEC-REV0.7 §22.1–§22.5

CREATE TYPE "process_envelope_state" AS ENUM (
  'OBSERVED_POINT',
  'DEVELOPMENT_REGION',
  'QUALIFICATION_CANDIDATE',
  'APPROVED_PROCESS_REGION',
  'INVALIDATED'
);

CREATE TYPE "transfer_conclusion" AS ENUM (
  'TRANSFER_SCREENABLE',
  'DEVELOPMENT_REQUIRED',
  'NON_COMPARABLE',
  'UNSUPPORTED'
);

CREATE TYPE "process_setting_authority" AS ENUM (
  'NOT_RUN_AUTHORITY',
  'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL'
);

ALTER TYPE "process_assurance_issued_artifact_kind"
  ADD VALUE IF NOT EXISTS 'TRANSFER_EXPORT';
ALTER TYPE "process_assurance_issued_artifact_kind"
  ADD VALUE IF NOT EXISTS 'PROCESS_DECISION_PACKET';

ALTER TABLE "process_assurance_gate_evaluations"
  ADD COLUMN "envelope_id" UUID,
  ADD COLUMN "run_id" UUID;

ALTER TABLE "process_assurance_gaps"
  ADD COLUMN "transfer_assessment_id" UUID,
  ADD COLUMN "envelope_id" UUID,
  ADD COLUMN "run_id" UUID;

ALTER TABLE "process_assurance_gaps"
  DROP CONSTRAINT "pa_gaps_origin_shape",
  ADD CONSTRAINT "pa_gaps_origin_shape"
  CHECK (
    ("origin" = 'GATE_EVALUATION' AND
      ("gate_evaluation_id" IS NOT NULL OR "transfer_assessment_id" IS NOT NULL))
    OR ("origin" = 'HUMAN_COMMAND' AND "gate_evaluation_id" IS NULL)
  );

ALTER TABLE "process_assurance_issued_artifacts"
  ADD COLUMN "transfer_assessment_id" UUID,
  ADD COLUMN "envelope_id" UUID,
  ADD COLUMN "run_id" UUID;

ALTER TABLE "process_assurance_material_identities"
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "equipment_configurations" (
  "equipment_configuration_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "cell_id" VARCHAR(80) NOT NULL,
  "machine_id" VARCHAR(80) NOT NULL,
  "gun_id" VARCHAR(80) NOT NULL,
  "nozzle_id" VARCHAR(80) NOT NULL,
  "nozzle_revision" VARCHAR(40) NOT NULL,
  "feeder_id" VARCHAR(80) NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "equipment_configurations_pkey" PRIMARY KEY ("equipment_configuration_id")
);

CREATE TABLE "process_configurations" (
  "process_configuration_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "equipment_configuration_id" UUID NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "parameters" JSONB NOT NULL,
  "copied_from_material_identity_key" VARCHAR(120),
  "authority" "process_setting_authority" NOT NULL DEFAULT 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL',
  "content_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "process_configurations_pkey" PRIMARY KEY ("process_configuration_id")
);

CREATE TABLE "run_records" (
  "run_record_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "equipment_configuration_id" UUID NOT NULL,
  "process_configuration_id" UUID NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "container_id" UUID,
  "display_key" VARCHAR(120) NOT NULL,
  "started_at" TIMESTAMPTZ(6) NOT NULL,
  "completed_at" TIMESTAMPTZ(6),
  "notes" VARCHAR(1000),
  "content_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "run_records_pkey" PRIMARY KEY ("run_record_id")
);

CREATE TABLE "coupons" (
  "coupon_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "run_id" UUID NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "substrate_note" VARCHAR(500) NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("coupon_id")
);

CREATE TABLE "test_results" (
  "test_result_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "coupon_id" UUID NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "method_key" VARCHAR(120) NOT NULL,
  "evidence_type" VARCHAR(40) NOT NULL,
  "pin_kind" VARCHAR(40) NOT NULL,
  "validity" VARCHAR(40) NOT NULL,
  "approval_event_id" UUID,
  "response" VARCHAR(500) NOT NULL,
  "measured_value" VARCHAR(160),
  "unit" VARCHAR(40),
  "source" VARCHAR(500),
  "inferred" BOOLEAN NOT NULL DEFAULT FALSE,
  "content_sha256" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "test_results_pkey" PRIMARY KEY ("test_result_id")
);

CREATE TABLE "doe_plans" (
  "doe_plan_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "authority" "process_setting_authority" NOT NULL DEFAULT 'NOT_RUN_AUTHORITY',
  "literature_or_model_only" BOOLEAN NOT NULL,
  "notes" VARCHAR(1000) NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "doe_plans_pkey" PRIMARY KEY ("doe_plan_id")
);

CREATE TABLE "transfer_assessments" (
  "transfer_assessment_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "reference_material_identity_id" UUID NOT NULL,
  "reference_material_identity_key" VARCHAR(120) NOT NULL,
  "reference_identity_revision" INTEGER NOT NULL,
  "candidate_material_identity_id" UUID NOT NULL,
  "candidate_material_identity_key" VARCHAR(120) NOT NULL,
  "candidate_identity_revision" INTEGER NOT NULL,
  "domain_comparisons" JSONB NOT NULL,
  "assumptions" JSONB NOT NULL,
  "evidence" JSONB NOT NULL,
  "conclusion" "transfer_conclusion" NOT NULL,
  "generated_narrative" VARCHAR(4000) NOT NULL,
  "quoted_evidence_titles" JSONB NOT NULL,
  "snapshot_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "invalidation_reason" VARCHAR(500),
  "invalidated_at" TIMESTAMPTZ(6),
  "approval_event_id" UUID,
  "evaluation_result" JSONB,
  "evaluated_by_person_id" UUID,
  "evaluated_session_id" UUID,
  "evaluated_at" TIMESTAMPTZ(6),
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transfer_assessments_pkey" PRIMARY KEY ("transfer_assessment_id")
);

CREATE TABLE "process_envelopes" (
  "process_envelope_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "equipment_configuration_id" UUID NOT NULL,
  "process_configuration_id" UUID NOT NULL,
  "run_id" UUID NOT NULL,
  "state" "process_envelope_state" NOT NULL,
  "test_result_ids" JSONB NOT NULL,
  "scope" VARCHAR(1000) NOT NULL,
  "empirical_bounds" JSONB NOT NULL,
  "responses" JSONB NOT NULL,
  "identified_gaps" JSONB NOT NULL,
  "allowed_use" VARCHAR(1000) NOT NULL,
  "snapshot_sha256" CHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "invalidation_reason" VARCHAR(500),
  "invalidated_at" TIMESTAMPTZ(6),
  "gate_evaluation_id" UUID,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "process_envelopes_pkey" PRIMARY KEY ("process_envelope_id")
);

CREATE TABLE "process_envelope_coupons" (
  "process_envelope_coupon_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "envelope_id" UUID NOT NULL,
  "coupon_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "process_envelope_coupons_pkey" PRIMARY KEY ("process_envelope_coupon_id")
);

CREATE UNIQUE INDEX "equipment_configs_org_id_key" ON "equipment_configurations"("organization_id", "equipment_configuration_id");
CREATE UNIQUE INDEX "equipment_configs_org_pilot_key_key" ON "equipment_configurations"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "process_configs_org_id_key" ON "process_configurations"("organization_id", "process_configuration_id");
CREATE UNIQUE INDEX "process_configs_org_pilot_key_key" ON "process_configurations"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "run_records_org_id_key" ON "run_records"("organization_id", "run_record_id");
CREATE UNIQUE INDEX "run_records_org_pilot_key_key" ON "run_records"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "coupons_org_id_key" ON "coupons"("organization_id", "coupon_id");
CREATE UNIQUE INDEX "coupons_org_run_key_key" ON "coupons"("organization_id", "run_id", "display_key");
CREATE UNIQUE INDEX "test_results_org_id_key" ON "test_results"("organization_id", "test_result_id");
CREATE UNIQUE INDEX "test_results_org_coupon_key_key" ON "test_results"("organization_id", "coupon_id", "display_key");
CREATE UNIQUE INDEX "doe_plans_org_id_key" ON "doe_plans"("organization_id", "doe_plan_id");
CREATE UNIQUE INDEX "doe_plans_org_pilot_key_key" ON "doe_plans"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "transfer_assessments_org_id_key" ON "transfer_assessments"("organization_id", "transfer_assessment_id");
CREATE UNIQUE INDEX "transfer_assessments_org_pilot_key_key" ON "transfer_assessments"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "process_envelopes_org_id_key" ON "process_envelopes"("organization_id", "process_envelope_id");
CREATE UNIQUE INDEX "process_envelopes_org_pilot_key_key" ON "process_envelopes"("organization_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "process_envelope_coupons_org_id_key" ON "process_envelope_coupons"("organization_id", "process_envelope_coupon_id");
CREATE UNIQUE INDEX "process_envelope_coupons_link_key" ON "process_envelope_coupons"("organization_id", "envelope_id", "coupon_id");

ALTER TABLE "equipment_configurations"
  ADD CONSTRAINT "equipment_configs_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_configurations"
  ADD CONSTRAINT "process_configs_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_configurations"
  ADD CONSTRAINT "process_configs_org_equipment_fkey"
  FOREIGN KEY ("organization_id", "equipment_configuration_id")
  REFERENCES "equipment_configurations"("organization_id", "equipment_configuration_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_configurations"
  ADD CONSTRAINT "process_configs_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_equipment_fkey"
  FOREIGN KEY ("organization_id", "equipment_configuration_id")
  REFERENCES "equipment_configurations"("organization_id", "equipment_configuration_id")
  ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_process_fkey"
  FOREIGN KEY ("organization_id", "process_configuration_id")
  REFERENCES "process_configurations"("organization_id", "process_configuration_id")
  ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_container_fkey"
  FOREIGN KEY ("organization_id", "container_id")
  REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id")
  ON DELETE RESTRICT;
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_org_run_fkey"
  FOREIGN KEY ("organization_id", "run_id")
  REFERENCES "run_records"("organization_id", "run_record_id")
  ON DELETE RESTRICT;
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "test_results"
  ADD CONSTRAINT "test_results_org_coupon_fkey"
  FOREIGN KEY ("organization_id", "coupon_id")
  REFERENCES "coupons"("organization_id", "coupon_id")
  ON DELETE RESTRICT;
ALTER TABLE "test_results"
  ADD CONSTRAINT "test_results_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "doe_plans"
  ADD CONSTRAINT "doe_plans_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "transfer_assessments"
  ADD CONSTRAINT "transfer_assessments_org_reference_fkey"
  FOREIGN KEY ("organization_id", "reference_material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "transfer_assessments"
  ADD CONSTRAINT "transfer_assessments_org_candidate_fkey"
  FOREIGN KEY ("organization_id", "candidate_material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_org_identity_fkey"
  FOREIGN KEY ("organization_id", "material_identity_id")
  REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_org_equipment_fkey"
  FOREIGN KEY ("organization_id", "equipment_configuration_id")
  REFERENCES "equipment_configurations"("organization_id", "equipment_configuration_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_org_process_fkey"
  FOREIGN KEY ("organization_id", "process_configuration_id")
  REFERENCES "process_configurations"("organization_id", "process_configuration_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_org_run_fkey"
  FOREIGN KEY ("organization_id", "run_id")
  REFERENCES "run_records"("organization_id", "run_record_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelope_coupons"
  ADD CONSTRAINT "process_envelope_coupons_org_envelope_fkey"
  FOREIGN KEY ("organization_id", "envelope_id")
  REFERENCES "process_envelopes"("organization_id", "process_envelope_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_envelope_coupons"
  ADD CONSTRAINT "process_envelope_coupons_org_coupon_fkey"
  FOREIGN KEY ("organization_id", "coupon_id")
  REFERENCES "coupons"("organization_id", "coupon_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_envelope_fkey"
  FOREIGN KEY ("organization_id", "envelope_id")
  REFERENCES "process_envelopes"("organization_id", "process_envelope_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_run_fkey"
  FOREIGN KEY ("organization_id", "run_id")
  REFERENCES "run_records"("organization_id", "run_record_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_transfer_fkey"
  FOREIGN KEY ("organization_id", "transfer_assessment_id")
  REFERENCES "transfer_assessments"("organization_id", "transfer_assessment_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_envelope_fkey"
  FOREIGN KEY ("organization_id", "envelope_id")
  REFERENCES "process_envelopes"("organization_id", "process_envelope_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_run_fkey"
  FOREIGN KEY ("organization_id", "run_id")
  REFERENCES "run_records"("organization_id", "run_record_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_transfer_fkey"
  FOREIGN KEY ("organization_id", "transfer_assessment_id")
  REFERENCES "transfer_assessments"("organization_id", "transfer_assessment_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_envelope_fkey"
  FOREIGN KEY ("organization_id", "envelope_id")
  REFERENCES "process_envelopes"("organization_id", "process_envelope_id")
  ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_run_fkey"
  FOREIGN KEY ("organization_id", "run_id")
  REFERENCES "run_records"("organization_id", "run_record_id")
  ON DELETE RESTRICT;

-- CS2 treated every gap without a feasibility case as a feedstock gap. CS3
-- introduces transfer- and envelope-bound gaps, so route each shape to its
-- own deterministic binding guard instead of allowing the CS2 trigger to
-- reject (or accidentally accept) the new object types.
DROP TRIGGER IF EXISTS pa_gaps_feedstock_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_feedstock_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW
  WHEN (
    NEW."case_id" IS NULL
    AND NEW."transfer_assessment_id" IS NULL
    AND NEW."envelope_id" IS NULL
  )
  EXECUTE FUNCTION forgeops_pa_feedstock_gaps_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs3_gaps_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NOT NULL OR NEW."container_id" IS NOT NULL
     OR NEW."passport_id" IS NOT NULL
     OR (NEW."transfer_assessment_id" IS NULL) = (NEW."envelope_id" IS NULL)
     OR (NEW."transfer_assessment_id" IS NOT NULL AND NEW."run_id" IS NOT NULL)
     OR (NEW."envelope_id" IS NOT NULL AND NEW."run_id" IS NULL) THEN
    RAISE EXCEPTION 'CS3 gap has an invalid object binding';
  END IF;

  PERFORM 1
    FROM "auth_sessions" session
   WHERE session."organization_id" = NEW."organization_id"
     AND session."person_id" = NEW."created_by_person_id"
     AND session."auth_session_id" = NEW."created_session_id"
     AND session."revoked_at" IS NULL
     AND session."expires_at" > CURRENT_TIMESTAMP;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CS3 gap requires a current authenticated creator session';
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
      RAISE EXCEPTION 'CS3 gap owner must hold its named authority seat';
    END IF;
  END IF;

  IF NEW."origin" = 'GATE_EVALUATION' THEN
    IF NEW."transfer_assessment_id" IS NOT NULL THEN
      PERFORM 1
        FROM "transfer_assessments" transfer
       WHERE transfer."organization_id" = NEW."organization_id"
         AND transfer."pilot_id" = NEW."pilot_id"
         AND transfer."transfer_assessment_id" = NEW."transfer_assessment_id"
         AND transfer."evaluated_at" IS NOT NULL
         AND NEW."gate_evaluation_id" IS NULL
         AND EXISTS (
           SELECT 1
             FROM jsonb_array_elements(transfer."evaluation_result" -> 'gaps') gap
            WHERE gap ->> 'code' = NEW."code"
              AND gap ->> 'message' = NEW."message"
         )
       FOR KEY SHARE;
    ELSE
      PERFORM 1
        FROM "process_assurance_gate_evaluations" evaluation
       WHERE evaluation."organization_id" = NEW."organization_id"
         AND evaluation."pilot_id" = NEW."pilot_id"
         AND evaluation."envelope_id" = NEW."envelope_id"
         AND evaluation."run_id" = NEW."run_id"
         AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
         AND EXISTS (
           SELECT 1
             FROM jsonb_array_elements(evaluation."result" -> 'gaps') gap
            WHERE gap ->> 'code' = NEW."code"
              AND gap ->> 'message' = NEW."message"
         )
       FOR KEY SHARE;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CS3 gate gap must be emitted by its deterministic evaluation';
    END IF;
  ELSE
    RAISE EXCEPTION 'CS3 object-bound gaps must originate from a gate evaluation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_cs3_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW
  WHEN (NEW."transfer_assessment_id" IS NOT NULL OR NEW."envelope_id" IS NOT NULL)
  EXECUTE FUNCTION forgeops_pa_cs3_gaps_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs3_gap_refs_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."transfer_assessment_id" IS DISTINCT FROM OLD."transfer_assessment_id"
     OR NEW."envelope_id" IS DISTINCT FROM OLD."envelope_id"
     OR NEW."run_id" IS DISTINCT FROM OLD."run_id" THEN
    RAISE EXCEPTION 'CS3 gap lineage is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_cs3_refs_immutable
  BEFORE UPDATE ON "process_assurance_gaps"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_gap_refs_immutable();

-- Every CS3 row carries the same organization/project/pilot and authenticated
-- creator boundaries declared by the Prisma model. These FKs are deliberately
-- explicit so a direct SQL write cannot bypass application scoping.
ALTER TABLE "equipment_configurations"
  ADD CONSTRAINT "equipment_configs_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "equipment_configs_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "equipment_configs_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "equipment_configs_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "process_configurations"
  ADD CONSTRAINT "process_configs_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_configs_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_configs_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_configs_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "run_records_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "run_records_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "run_records_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "coupons_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "coupons_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "coupons_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "coupons_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "test_results"
  ADD CONSTRAINT "test_results_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "test_results_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "test_results_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "test_results_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "test_results_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "test_results_org_approval_fkey" FOREIGN KEY ("organization_id", "approval_event_id") REFERENCES "approval_events"("organization_id", "approval_event_id") ON DELETE RESTRICT;
ALTER TABLE "doe_plans"
  ADD CONSTRAINT "doe_plans_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "doe_plans_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "doe_plans_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "doe_plans_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "doe_plans_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "transfer_assessments"
  ADD CONSTRAINT "transfer_assessments_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_org_evaluator_fkey" FOREIGN KEY ("organization_id", "evaluated_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_evaluator_session_fkey" FOREIGN KEY ("organization_id", "evaluated_by_person_id", "evaluated_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "transfer_assessments_org_approval_fkey" FOREIGN KEY ("organization_id", "approval_event_id") REFERENCES "approval_events"("organization_id", "approval_event_id") ON DELETE RESTRICT;
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelopes_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelopes_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelopes_org_eval_fkey" FOREIGN KEY ("organization_id", "gate_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelopes_org_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelopes_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "process_envelope_coupons"
  ADD CONSTRAINT "process_envelope_coupons_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelope_coupons_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "process_envelope_coupons_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT;

ALTER TABLE "equipment_configurations"
  ADD CONSTRAINT "equipment_configs_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "process_configurations"
  ADD CONSTRAINT "process_configs_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "run_records"
  ADD CONSTRAINT "run_records_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "doe_plans"
  ADD CONSTRAINT "doe_plans_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "doe_plans"
  ADD CONSTRAINT "doe_plans_not_run_authority"
  CHECK ("authority" = 'NOT_RUN_AUTHORITY');
ALTER TABLE "transfer_assessments"
  ADD CONSTRAINT "transfer_assessments_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "transfer_assessments"
  ADD CONSTRAINT "transfer_assessments_distinct_identities"
  CHECK ("reference_material_identity_id" <> "candidate_material_identity_id");
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_release_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "test_results"
  ADD CONSTRAINT "test_results_not_inferred"
  CHECK ("inferred" = FALSE);

CREATE OR REPLACE FUNCTION forgeops_pa_cs3_immutable()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'CS3 authoritative process-evidence history is immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER coupons_immutable
  BEFORE UPDATE OR DELETE ON "coupons"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();
CREATE TRIGGER test_results_immutable
  BEFORE UPDATE OR DELETE ON "test_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();
CREATE TRIGGER doe_plans_immutable
  BEFORE UPDATE OR DELETE ON "doe_plans"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();
CREATE TRIGGER run_records_immutable
  BEFORE UPDATE OR DELETE ON "run_records"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();
CREATE TRIGGER process_envelope_coupons_immutable
  BEFORE UPDATE OR DELETE ON "process_envelope_coupons"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_cs3_validity_only()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CS3 authoritative process-evidence history is immutable';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256 THEN
    RAISE EXCEPTION 'CS3 configuration hashes are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER equipment_configs_hash_immutable
  BEFORE UPDATE OR DELETE ON "equipment_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_validity_only();
CREATE TRIGGER process_configs_hash_immutable
  BEFORE UPDATE OR DELETE ON "process_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_validity_only();

CREATE OR REPLACE FUNCTION forgeops_pa_envelope_coupon_count()
RETURNS trigger AS $$
DECLARE
  coupon_count INTEGER;
  envelope_state "process_envelope_state";
BEGIN
  SELECT e."state" INTO envelope_state
  FROM "process_envelopes" e
  WHERE e."process_envelope_id" = NEW."envelope_id";
  SELECT COUNT(*) INTO coupon_count
  FROM "process_envelope_coupons" c
  WHERE c."envelope_id" = NEW."envelope_id";
  IF envelope_state IS DISTINCT FROM 'OBSERVED_POINT'
     AND envelope_state IS DISTINCT FROM 'INVALIDATED'
     AND coupon_count < 2 THEN
    RAISE EXCEPTION 'A single coupon may create only OBSERVED_POINT';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER process_envelope_single_coupon_guard
  AFTER INSERT ON "process_envelope_coupons"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_envelope_coupon_count();

CREATE OR REPLACE FUNCTION forgeops_pa_envelope_state_guard()
RETURNS trigger AS $$
DECLARE
  coupon_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO coupon_count
  FROM "process_envelope_coupons" c
  WHERE c."envelope_id" = NEW."process_envelope_id";
  IF NEW."state" IN ('DEVELOPMENT_REGION', 'QUALIFICATION_CANDIDATE', 'APPROVED_PROCESS_REGION')
     AND coupon_count < 2 THEN
    RAISE EXCEPTION 'A single coupon may create only OBSERVED_POINT';
  END IF;
  IF NEW."state" IN ('QUALIFICATION_CANDIDATE', 'APPROVED_PROCESS_REGION') THEN
    RAISE EXCEPTION 'Higher envelope claims are not authorized in CS3';
  END IF;
  IF NEW."production_release_state" IS DISTINCT FROM 'NOT_AUTHORIZED' THEN
    RAISE EXCEPTION 'production_release_state remains NOT_AUTHORIZED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER process_envelope_state_guard
  BEFORE INSERT OR UPDATE ON "process_envelopes"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_envelope_state_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_g2_pass_insert_requires_valid()
RETURNS trigger AS $$
BEGIN
  IF NEW.gate = 'G2' AND NEW.status IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
    IF NEW.envelope_id IS NULL THEN
      RAISE EXCEPTION 'direct database fabrication of G2 PASS is rejected';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "process_envelopes" e
      WHERE e."process_envelope_id" = NEW.envelope_id
        AND e."organization_id" = NEW.organization_id
        AND e."validity" = 'VALID'
    ) THEN
      RAISE EXCEPTION 'direct database fabrication of G2 PASS is rejected';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER pa_g2_pass_insert_requires_valid
  BEFORE INSERT ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_g2_pass_insert_requires_valid();

CREATE OR REPLACE FUNCTION forgeops_pa_process_change_invalidates()
RETURNS trigger AS $$
BEGIN
  UPDATE "process_envelopes"
    SET "validity" = 'INVALIDATED',
        "invalidation_reason" = 'Late process-evidence change',
        "invalidated_at" = CURRENT_TIMESTAMP
  WHERE "organization_id" = NEW.organization_id
    AND (
      "equipment_configuration_id" = NEW.equipment_configuration_id
      OR "process_configuration_id" = NEW.process_configuration_id
      OR "run_id" = NEW.run_record_id
    )
    AND "validity" = 'VALID';
  UPDATE "process_assurance_gate_evaluations"
    SET "validity" = 'INVALIDATED'
  WHERE "organization_id" = NEW.organization_id
    AND "gate" = 'G2'
    AND "run_id" = NEW.run_record_id
    AND "validity" = 'VALID';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- The provisional-development contract still requires structurally grounded
-- values. NULL/TBD is allowed, but it never counts as empirical evidence.
ALTER TABLE "test_results"
  ADD CONSTRAINT "test_results_evidence_type_check"
    CHECK ("evidence_type" IN ('MEASURED', 'SUPPLIER_DECLARED', 'LITERATURE', 'MODELED', 'ASSUMED', 'HUMAN_APPROVED')),
  ADD CONSTRAINT "test_results_pin_kind_check"
    CHECK ("pin_kind" IN ('PUBLIC_MATERIAL', 'PUBLIC_SPEC', 'FIXTURE_ASSUMPTION', 'SYNTHETIC_IDENTITY', 'POLICY')),
  ADD CONSTRAINT "test_results_validity_check"
    CHECK ("validity" IN ('DRAFT', 'PENDING_REVIEW', 'VERIFIED', 'NON_COMPARABLE', 'INVALID', 'EXPIRED', 'SUPERSEDED')),
  ADD CONSTRAINT "test_results_value_unit_pair_check"
    CHECK (("measured_value" IS NULL) = ("unit" IS NULL)),
  ADD CONSTRAINT "test_results_measured_source_check"
    CHECK ("measured_value" IS NULL OR NULLIF(BTRIM("source"), '') IS NOT NULL);
ALTER TABLE "process_envelopes"
  ADD CONSTRAINT "process_envelopes_json_arrays_check"
    CHECK (
      jsonb_typeof("test_result_ids") = 'array'
      AND jsonb_typeof("empirical_bounds") = 'array'
      AND jsonb_typeof("responses") = 'array'
      AND jsonb_typeof("identified_gaps") = 'array'
    );

CREATE OR REPLACE FUNCTION forgeops_pa_envelope_test_bindings_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  listed_count INTEGER;
  distinct_count INTEGER;
  backed_count INTEGER;
BEGIN
  IF jsonb_typeof(NEW."test_result_ids") <> 'array' THEN
    RAISE EXCEPTION 'process envelope test_result_ids must be an array';
  END IF;
  SELECT COUNT(*), COUNT(DISTINCT value)
    INTO listed_count, distinct_count
    FROM jsonb_array_elements_text(NEW."test_result_ids");
  IF listed_count <> distinct_count THEN
    RAISE EXCEPTION 'process envelope test_result_ids cannot contain duplicates';
  END IF;
  SELECT COUNT(*) INTO backed_count
    FROM jsonb_array_elements_text(NEW."test_result_ids") listed(result_id)
    JOIN "test_results" result
      ON result."organization_id" = NEW."organization_id"
     AND result."test_result_id" = listed.result_id::UUID
     AND result."project_id" = NEW."project_id"
     AND result."pilot_id" = NEW."pilot_id"
     AND result."material_identity_id" = NEW."material_identity_id"
     AND result."material_identity_key" = NEW."material_identity_key"
    JOIN "coupons" coupon
      ON coupon."organization_id" = result."organization_id"
     AND coupon."coupon_id" = result."coupon_id"
     AND coupon."run_id" = NEW."run_id"
    JOIN "process_envelope_coupons" link
      ON link."organization_id" = NEW."organization_id"
     AND link."envelope_id" = NEW."process_envelope_id"
     AND link."coupon_id" = coupon."coupon_id";
  IF backed_count <> listed_count THEN
    RAISE EXCEPTION 'process envelope test results must resolve to its exact linked coupons, run, pilot, and material identity';
  END IF;
  RETURN NEW;
EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'process envelope test_result_ids must contain UUID strings';
END;
$$;
CREATE CONSTRAINT TRIGGER process_envelope_test_bindings_guard
  AFTER INSERT OR UPDATE ON "process_envelopes"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_envelope_test_bindings_guard();

DROP FUNCTION forgeops_pa_process_change_invalidates();

-- Identity master data remains revisioned because CS1 freezes snapshots while
-- later live corrections must be observable. The stable id/key never change;
-- any content update advances the revision and invalidates dependent authority.
CREATE OR REPLACE FUNCTION forgeops_pa_identity_revision_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."process_assurance_material_identity_id" IS DISTINCT FROM OLD."process_assurance_material_identity_id"
     OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."identity_key" IS DISTINCT FROM OLD."identity_key"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'material identity id, tenant, key, and creation time are immutable';
  END IF;
  IF NEW."revision" = OLD."revision" THEN
    NEW."revision" := OLD."revision" + 1;
  ELSIF NEW."revision" <> OLD."revision" + 1 THEN
    RAISE EXCEPTION 'material identity revision must advance exactly once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_material_identities_cs3_revision
  BEFORE UPDATE ON "process_assurance_material_identities"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_identity_revision_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_identity_revision_invalidates_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  envelope_id UUID;
BEGIN
  UPDATE "transfer_assessments"
     SET "validity" = 'INVALIDATED',
         "invalidation_reason" = 'A bound MaterialIdentity revision changed.',
         "invalidated_at" = CURRENT_TIMESTAMP,
         "approval_event_id" = NULL
   WHERE "organization_id" = NEW."organization_id"
     AND "validity" = 'VALID'
     AND ("reference_material_identity_id" = NEW."process_assurance_material_identity_id"
       OR "candidate_material_identity_id" = NEW."process_assurance_material_identity_id");

  UPDATE "process_assurance_gate_evaluations" evaluation
     SET "validity" = 'INVALIDATED'
    FROM "feedstock_lots" lot
   WHERE lot."organization_id" = NEW."organization_id"
     AND lot."material_identity_id" = NEW."process_assurance_material_identity_id"
     AND evaluation."organization_id" = lot."organization_id"
     AND evaluation."lot_id" = lot."feedstock_lot_id"
     AND evaluation."validity" = 'VALID';
  UPDATE "feedstock_passports" passport
     SET "validity" = 'INVALIDATED',
         "invalidation_reason" = 'The bound MaterialIdentity revision changed.',
         "invalidated_at" = CURRENT_TIMESTAMP
    FROM "feedstock_lots" lot
   WHERE lot."organization_id" = NEW."organization_id"
     AND lot."material_identity_id" = NEW."process_assurance_material_identity_id"
     AND passport."organization_id" = lot."organization_id"
     AND passport."lot_id" = lot."feedstock_lot_id"
     AND passport."validity" = 'VALID';

  FOR envelope_id IN
    SELECT envelope."process_envelope_id"
      FROM "process_envelopes" envelope
     WHERE envelope."organization_id" = NEW."organization_id"
       AND envelope."material_identity_id" = NEW."process_assurance_material_identity_id"
       AND envelope."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_envelope(
      NEW."organization_id", envelope_id, 'The bound MaterialIdentity revision changed.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_material_identities_cs3_invalidate
  AFTER UPDATE ON "process_assurance_material_identities"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_identity_revision_invalidates_authority();

DROP TRIGGER IF EXISTS equipment_configs_hash_immutable ON "equipment_configurations";
DROP TRIGGER IF EXISTS process_configs_hash_immutable ON "process_configurations";
CREATE TRIGGER equipment_configs_immutable
  BEFORE UPDATE OR DELETE ON "equipment_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();
CREATE TRIGGER process_configs_immutable
  BEFORE UPDATE OR DELETE ON "process_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_transfer_evidence_backed(
  p_organization_id UUID,
  p_project_id UUID,
  p_pilot_id UUID,
  p_reference_identity_id UUID,
  p_candidate_identity_id UUID,
  p_evidence JSONB,
  p_conclusion "transfer_conclusion"
) RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  item JSONB;
  expected_identity_id UUID;
  required_domain TEXT;
BEGIN
  IF jsonb_typeof(p_evidence) <> 'array' THEN
    RETURN FALSE;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_evidence)
  LOOP
    IF item ->> 'side' = 'REFERENCE' THEN
      expected_identity_id := p_reference_identity_id;
    ELSIF item ->> 'side' = 'CANDIDATE' THEN
      expected_identity_id := p_candidate_identity_id;
    ELSE
      RETURN FALSE;
    END IF;

    IF (item ->> 'sourceRecordType' IS NULL) <> (item ->> 'sourceRecordId' IS NULL) THEN
      RETURN FALSE;
    END IF;
    IF item ->> 'validity' = 'VERIFIED' AND item ->> 'sourceRecordId' IS NULL THEN
      RETURN FALSE;
    END IF;

    IF item ->> 'sourceRecordType' = 'CHARACTERIZATION_RESULT' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "characterization_results" result
         WHERE result."organization_id" = p_organization_id
           AND result."project_id" = p_project_id
           AND result."pilot_id" = p_pilot_id
           AND result."characterization_result_id" = (item ->> 'sourceRecordId')::UUID
           AND result."material_identity_id" = expected_identity_id
           AND result."domain" = CASE WHEN item ->> 'domain' = 'PSD' THEN 'PSD_RAW' ELSE item ->> 'domain' END
           AND result."evidence_type" = item ->> 'evidenceType'
           AND result."pin_kind" = item ->> 'pinKind'
           AND result."validity" = item ->> 'validity'
           AND result."method_family"::TEXT = item ->> 'methodFamily'
           AND (result."validity" <> 'VERIFIED'
             OR (result."reviewer_person_id" IS NOT NULL AND result."reviewed_at" IS NOT NULL))
      ) THEN
        RETURN FALSE;
      END IF;
    ELSIF item ->> 'sourceRecordType' = 'TEST_RESULT' THEN
      IF item ->> 'domain' <> 'PROCESS_RESPONSE' OR NOT EXISTS (
        SELECT 1 FROM "test_results" result
         WHERE result."organization_id" = p_organization_id
           AND result."project_id" = p_project_id
           AND result."pilot_id" = p_pilot_id
           AND result."test_result_id" = (item ->> 'sourceRecordId')::UUID
           AND result."material_identity_id" = expected_identity_id
           AND result."evidence_type" = item ->> 'evidenceType'
           AND result."pin_kind" = item ->> 'pinKind'
           AND result."validity" = item ->> 'validity'
           AND result."method_key" = item ->> 'methodFamily'
           AND (result."validity" <> 'VERIFIED' OR result."approval_event_id" IS NOT NULL)
      ) THEN
        RETURN FALSE;
      END IF;
    ELSIF item ->> 'sourceRecordType' IS NOT NULL THEN
      RETURN FALSE;
    END IF;
  END LOOP;

  IF p_conclusion = 'TRANSFER_SCREENABLE' THEN
    FOREACH required_domain IN ARRAY ARRAY['CHEMISTRY','PSD','MORPHOLOGY','PROCESS_RESPONSE','EQUIPMENT','SAFETY']
    LOOP
      IF NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_evidence) reference_item
          JOIN jsonb_array_elements(p_evidence) candidate_item
            ON candidate_item ->> 'domain' = reference_item ->> 'domain'
           AND candidate_item ->> 'methodFamily' = reference_item ->> 'methodFamily'
         WHERE reference_item ->> 'domain' = required_domain
           AND reference_item ->> 'side' = 'REFERENCE'
           AND candidate_item ->> 'side' = 'CANDIDATE'
           AND reference_item ->> 'validity' = 'VERIFIED'
           AND candidate_item ->> 'validity' = 'VERIFIED'
           AND reference_item ->> 'sourceRecordId' IS NOT NULL
           AND candidate_item ->> 'sourceRecordId' IS NOT NULL
      ) THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END IF;
  RETURN TRUE;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN FALSE;
END;
$$;

-- Exact cross-object binding guard. Composite FKs establish tenant ownership;
-- this trigger also verifies project, pilot, identity, and current validity.
CREATE OR REPLACE FUNCTION forgeops_pa_cs3_binding_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'process_configurations' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "equipment_configurations" equipment
        JOIN "process_assurance_material_identities" identity
          ON identity."organization_id" = NEW."organization_id"
         AND identity."process_assurance_material_identity_id" = NEW."material_identity_id"
       WHERE equipment."organization_id" = NEW."organization_id"
         AND equipment."equipment_configuration_id" = NEW."equipment_configuration_id"
         AND equipment."project_id" = NEW."project_id"
         AND equipment."pilot_id" = NEW."pilot_id"
         AND equipment."validity" = 'VALID'
         AND identity."identity_key" = NEW."material_identity_key"
    ) THEN
      RAISE EXCEPTION 'process configuration bindings are inconsistent';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW."parameters") parameter
       WHERE parameter ->> 'value' IS NOT NULL
         AND UPPER(BTRIM(parameter ->> 'value')) NOT IN
           ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED')
    ) AND NEW."copied_from_material_identity_key" IS DISTINCT FROM NEW."material_identity_key" THEN
      RAISE EXCEPTION 'grounded process parameters require explicit same-identity provenance';
    END IF;
    IF NEW."copied_from_material_identity_key" IS NOT NULL
       AND NEW."copied_from_material_identity_key" <> NEW."material_identity_key" THEN
      RAISE EXCEPTION 'process parameters cannot be copied across material identities';
    END IF;
  ELSIF TG_TABLE_NAME = 'run_records' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "process_configurations" process
        JOIN "equipment_configurations" equipment
          ON equipment."organization_id" = process."organization_id"
         AND equipment."equipment_configuration_id" = process."equipment_configuration_id"
        JOIN "process_assurance_material_identities" identity
          ON identity."organization_id" = process."organization_id"
         AND identity."process_assurance_material_identity_id" = process."material_identity_id"
       WHERE process."organization_id" = NEW."organization_id"
         AND process."process_configuration_id" = NEW."process_configuration_id"
         AND process."project_id" = NEW."project_id"
         AND process."pilot_id" = NEW."pilot_id"
         AND process."material_identity_id" = NEW."material_identity_id"
         AND process."material_identity_key" = NEW."material_identity_key"
         AND process."validity" = 'VALID'
         AND equipment."equipment_configuration_id" = NEW."equipment_configuration_id"
         AND equipment."project_id" = NEW."project_id"
         AND equipment."pilot_id" = NEW."pilot_id"
         AND equipment."validity" = 'VALID'
         AND identity."identity_key" = NEW."material_identity_key"
    ) OR (NEW."container_id" IS NOT NULL AND NOT EXISTS (
      SELECT 1
        FROM "feedstock_containers" container
        JOIN "feedstock_lots" lot
          ON lot."organization_id" = container."organization_id"
         AND lot."feedstock_lot_id" = container."lot_id"
       WHERE container."organization_id" = NEW."organization_id"
         AND container."feedstock_container_id" = NEW."container_id"
         AND container."project_id" = NEW."project_id"
         AND container."pilot_id" = NEW."pilot_id"
         AND lot."material_identity_id" = NEW."material_identity_id"
         AND lot."material_identity_key" = NEW."material_identity_key"
    )) THEN
      RAISE EXCEPTION 'run bindings are inconsistent';
    END IF;
  ELSIF TG_TABLE_NAME = 'coupons' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "run_records" run
       WHERE run."organization_id" = NEW."organization_id"
         AND run."run_record_id" = NEW."run_id"
         AND run."project_id" = NEW."project_id"
         AND run."pilot_id" = NEW."pilot_id"
         AND run."material_identity_id" = NEW."material_identity_id"
         AND run."material_identity_key" = NEW."material_identity_key"
         AND run."validity" = 'VALID'
    ) THEN
      RAISE EXCEPTION 'coupon bindings are inconsistent';
    END IF;
  ELSIF TG_TABLE_NAME = 'test_results' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "coupons" coupon
       WHERE coupon."organization_id" = NEW."organization_id"
         AND coupon."coupon_id" = NEW."coupon_id"
         AND coupon."project_id" = NEW."project_id"
         AND coupon."pilot_id" = NEW."pilot_id"
         AND coupon."material_identity_id" = NEW."material_identity_id"
         AND coupon."material_identity_key" = NEW."material_identity_key"
    ) THEN
      RAISE EXCEPTION 'test-result bindings are inconsistent';
    END IF;
  ELSIF TG_TABLE_NAME = 'transfer_assessments' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "process_assurance_material_identities" reference
        JOIN "process_assurance_material_identities" candidate
          ON candidate."organization_id" = reference."organization_id"
       WHERE reference."organization_id" = NEW."organization_id"
         AND reference."process_assurance_material_identity_id" = NEW."reference_material_identity_id"
         AND reference."identity_key" = NEW."reference_material_identity_key"
         AND reference."revision" = NEW."reference_identity_revision"
         AND candidate."process_assurance_material_identity_id" = NEW."candidate_material_identity_id"
         AND candidate."identity_key" = NEW."candidate_material_identity_key"
         AND candidate."revision" = NEW."candidate_identity_revision"
    ) OR NOT forgeops_pa_transfer_evidence_backed(
      NEW."organization_id", NEW."project_id", NEW."pilot_id",
      NEW."reference_material_identity_id", NEW."candidate_material_identity_id",
      NEW."evidence", NEW."conclusion"
    ) THEN
      RAISE EXCEPTION 'transfer identity revisions are inconsistent';
    END IF;
  ELSIF TG_TABLE_NAME = 'process_envelopes' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "process_configurations" process
        JOIN "equipment_configurations" equipment
          ON equipment."organization_id" = process."organization_id"
         AND equipment."equipment_configuration_id" = process."equipment_configuration_id"
       WHERE process."organization_id" = NEW."organization_id"
         AND process."process_configuration_id" = NEW."process_configuration_id"
         AND process."project_id" = NEW."project_id"
         AND process."pilot_id" = NEW."pilot_id"
         AND process."material_identity_id" = NEW."material_identity_id"
         AND process."material_identity_key" = NEW."material_identity_key"
         AND process."validity" = 'VALID'
         AND equipment."equipment_configuration_id" = NEW."equipment_configuration_id"
         AND equipment."validity" = 'VALID'
    ) OR NOT EXISTS (
      SELECT 1 FROM "run_records" run
       WHERE run."organization_id" = NEW."organization_id"
         AND run."run_record_id" = NEW."run_id"
         AND run."project_id" = NEW."project_id"
         AND run."pilot_id" = NEW."pilot_id"
         AND run."material_identity_id" = NEW."material_identity_id"
         AND run."material_identity_key" = NEW."material_identity_key"
         AND run."equipment_configuration_id" = NEW."equipment_configuration_id"
         AND run."process_configuration_id" = NEW."process_configuration_id"
         AND run."validity" = 'VALID'
    ) THEN
      RAISE EXCEPTION 'process-envelope bindings are inconsistent';
    END IF;
  ELSIF TG_TABLE_NAME = 'process_envelope_coupons' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "process_envelopes" envelope
        JOIN "coupons" coupon
          ON coupon."organization_id" = envelope."organization_id"
         AND coupon."coupon_id" = NEW."coupon_id"
       WHERE envelope."organization_id" = NEW."organization_id"
         AND envelope."process_envelope_id" = NEW."envelope_id"
         AND envelope."project_id" = NEW."project_id"
         AND envelope."pilot_id" = NEW."pilot_id"
         AND coupon."project_id" = envelope."project_id"
         AND coupon."pilot_id" = envelope."pilot_id"
         AND coupon."material_identity_id" = envelope."material_identity_id"
         AND coupon."material_identity_key" = envelope."material_identity_key"
         AND coupon."run_id" = envelope."run_id"
    ) THEN
      RAISE EXCEPTION 'process-envelope coupon bindings are inconsistent';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER process_configs_binding_guard BEFORE INSERT ON "process_configurations" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER run_records_binding_guard BEFORE INSERT ON "run_records" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER coupons_binding_guard BEFORE INSERT ON "coupons" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER test_results_binding_guard BEFORE INSERT ON "test_results" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER transfer_assessments_binding_guard BEFORE INSERT ON "transfer_assessments" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER process_envelopes_binding_guard BEFORE INSERT ON "process_envelopes" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();
CREATE TRIGGER process_envelope_coupons_binding_guard BEFORE INSERT ON "process_envelope_coupons" FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs3_binding_guard();

-- Test evidence begins PENDING_REVIEW. Only an authenticated, independent
-- TECHNICAL approval may promote it to VERIFIED.
DROP TRIGGER IF EXISTS test_results_immutable ON "test_results";
CREATE OR REPLACE FUNCTION forgeops_pa_test_result_review_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  approval RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'test results cannot be deleted';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."validity" IS DISTINCT FROM 'PENDING_REVIEW' OR NEW."approval_event_id" IS NOT NULL THEN
      RAISE EXCEPTION 'new test evidence must begin PENDING_REVIEW without approval';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'validity' - 'approval_event_id')
       IS DISTINCT FROM (to_jsonb(OLD) - 'validity' - 'approval_event_id')
     OR OLD."validity" IS DISTINCT FROM 'PENDING_REVIEW'
     OR NEW."validity" NOT IN ('VERIFIED', 'INVALID')
     OR NEW."approval_event_id" IS NULL THEN
    RAISE EXCEPTION 'test-result content is immutable and review transitions are bounded';
  END IF;
  SELECT approval_event.* INTO approval
    FROM "approval_events" approval_event
   WHERE approval_event."organization_id" = NEW."organization_id"
     AND approval_event."approval_event_id" = NEW."approval_event_id"
     AND approval_event."target_type" = 'TestResult'
     AND approval_event."target_id" = NEW."test_result_id"
     AND approval_event."target_revision" = 1
     AND approval_event."seat" = 'TECHNICAL'
     AND approval_event."actor_session_id" IS NOT NULL;
  IF NOT FOUND
     OR approval."actor_person_id" = NEW."created_by_person_id"
     OR (NEW."validity" = 'VERIFIED' AND approval."decision" <> 'APPROVE')
     OR (NEW."validity" = 'INVALID' AND approval."decision" = 'APPROVE') THEN
    RAISE EXCEPTION 'test-result promotion requires an independent authenticated TECHNICAL decision';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER test_results_review_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "test_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_test_result_review_guard();

-- Evaluation rows are frozen in full, including the CS3 object bindings added
-- after the original CS2 immutability trigger was defined.
CREATE OR REPLACE FUNCTION forgeops_pa_evaluation_validity_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'process-assurance evaluations cannot be deleted';
  END IF;
  IF (to_jsonb(NEW) - 'validity') IS DISTINCT FROM (to_jsonb(OLD) - 'validity') THEN
    RAISE EXCEPTION 'process-assurance evaluation snapshots and bindings are immutable';
  END IF;
  IF OLD."validity" <> 'VALID' AND NEW."validity" = 'VALID' THEN
    RAISE EXCEPTION 'invalidated evaluations cannot return to VALID';
  END IF;
  RETURN NEW;
END;
$$;

-- A database-level G2 PASS must be derivable from current persisted records.
CREATE OR REPLACE FUNCTION forgeops_pa_g2_pass_backed_by_records(
  p_organization_id UUID,
  p_pilot_id UUID,
  p_envelope_id UUID,
  p_run_id UUID,
  p_snapshot JSONB,
  p_result JSONB,
  p_gate TEXT,
  p_status TEXT,
  p_validity "process_assurance_record_validity"
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  envelope_record RECORD;
  run_record RECORD;
  g1_record RECORD;
  coupon_count INTEGER;
  test_count INTEGER;
  physical_settings BOOLEAN;
  safety_seat BOOLEAN;
BEGIN
  IF p_gate <> 'G2' OR p_status NOT IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
    RETURN TRUE;
  END IF;
  -- Historical PASS rows must remain invalidatable after their backing records
  -- change. Only a currently VALID PASS asserts authority and therefore needs
  -- to remain derivable from the live record graph.
  IF p_validity <> 'VALID' THEN
    RETURN TRUE;
  END IF;
  IF p_envelope_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_snapshot -> 'evidence') <> 'array'
     OR jsonb_typeof(p_result) <> 'object'
     OR p_snapshot ->> 'gate' <> 'G2'
     OR p_result ->> 'gate' <> 'G2'
     OR p_result ->> 'status' IS DISTINCT FROM p_status
     OR p_result ->> 'productionReleaseState' <> 'NOT_AUTHORIZED'
     OR p_result -> 'ruleIds' IS DISTINCT FROM '["g2-envelope"]'::JSONB THEN
    RETURN FALSE;
  END IF;

  SELECT envelope.*, pilot."data_classification"
    INTO envelope_record
    FROM "process_envelopes" envelope
    JOIN "process_assurance_pilots" pilot
      ON pilot."organization_id" = envelope."organization_id"
     AND pilot."process_assurance_pilot_id" = envelope."pilot_id"
   WHERE envelope."organization_id" = p_organization_id
     AND envelope."pilot_id" = p_pilot_id
     AND envelope."process_envelope_id" = p_envelope_id
     AND envelope."validity" = 'VALID';
  IF NOT FOUND OR envelope_record."run_id" IS DISTINCT FROM p_run_id THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(*) INTO coupon_count
    FROM "process_envelope_coupons" link
   WHERE link."organization_id" = p_organization_id
     AND link."envelope_id" = p_envelope_id;
  SELECT COUNT(DISTINCT test_id) INTO test_count
    FROM jsonb_array_elements_text(envelope_record."test_result_ids") ids(test_id);

  IF coupon_count < 1
     OR test_count < 1
     OR test_count <> jsonb_array_length(envelope_record."test_result_ids")
     OR (p_snapshot ->> 'couponCount')::INTEGER <> coupon_count
     OR (p_snapshot ->> 'testResultCount')::INTEGER <> test_count
     OR p_snapshot ->> 'targetMaterialIdentityKey' <> envelope_record."material_identity_key"
     OR p_snapshot ->> 'evidenceMaterialIdentityKey' <> envelope_record."material_identity_key"
     OR p_snapshot ->> 'dataClassification' <> envelope_record."data_classification"::TEXT
     OR (p_snapshot ->> 'hasApprovedReferenceOrDevelopmentEvidence')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'empiricalOrCouponAnchorsPresent')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'scopeIdentified')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'empiricalBoundsPresent')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'responsesPresent')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'gapsIdentified')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'allowedUseIdentified')::BOOLEAN IS NOT TRUE
     OR (p_snapshot ->> 'g1Stale')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'g2InputsStale')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'copiesParametersAcrossIdentities')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'treatsFixtureAssumptionAsMeasured')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'productionReleaseRequested')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'literatureOrModelOnly')::BOOLEAN IS NOT FALSE
     OR (p_snapshot ->> 'doePlanOnly')::BOOLEAN IS NOT FALSE
     OR NULLIF(BTRIM(envelope_record."scope"), '') IS NULL
     OR NULLIF(BTRIM(envelope_record."allowed_use"), '') IS NULL
     OR jsonb_array_length(envelope_record."responses") = 0
     OR jsonb_typeof(envelope_record."identified_gaps") <> 'array'
     OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(envelope_record."empirical_bounds") bound
        WHERE NULLIF(BTRIM(bound ->> 'value'), '') IS NOT NULL
          AND UPPER(BTRIM(bound ->> 'value')) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED')
          AND NULLIF(BTRIM(bound ->> 'unit'), '') IS NOT NULL
          AND NULLIF(BTRIM(bound ->> 'source'), '') IS NOT NULL
          AND (bound ->> 'inferred')::BOOLEAN IS FALSE
     ) THEN
    RETURN FALSE;
  END IF;

  IF p_snapshot ->> 'claimedEnvelopeState' NOT IN (envelope_record."state"::TEXT,
       CASE WHEN envelope_record."state" = 'OBSERVED_POINT' THEN 'DEVELOPMENT_REGION' ELSE envelope_record."state"::TEXT END)
     OR ((p_snapshot ->> 'claimedEnvelopeState') <> 'OBSERVED_POINT' AND coupon_count < 2) THEN
    RETURN FALSE;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements_text(envelope_record."test_result_ids") ids(test_id)
     WHERE NOT EXISTS (
       SELECT 1
         FROM "test_results" test
         JOIN "process_envelope_coupons" link
           ON link."organization_id" = test."organization_id"
          AND link."envelope_id" = p_envelope_id
          AND link."coupon_id" = test."coupon_id"
         JOIN "approval_events" approval
           ON approval."organization_id" = test."organization_id"
          AND approval."approval_event_id" = test."approval_event_id"
        WHERE test."organization_id" = p_organization_id
          AND test."test_result_id"::TEXT = ids.test_id
          AND test."project_id" = envelope_record."project_id"
          AND test."pilot_id" = envelope_record."pilot_id"
          AND test."material_identity_id" = envelope_record."material_identity_id"
          AND test."material_identity_key" = envelope_record."material_identity_key"
          AND test."validity" = 'VERIFIED'
          AND test."evidence_type" IN ('MEASURED', 'HUMAN_APPROVED')
          AND test."pin_kind" <> 'FIXTURE_ASSUMPTION'
          AND approval."target_type" = 'TestResult'
          AND approval."target_id" = test."test_result_id"
          AND approval."target_revision" = 1
          AND approval."decision" = 'APPROVE'
          AND approval."seat" = 'TECHNICAL'
          AND approval."actor_session_id" IS NOT NULL
     )
  ) OR jsonb_array_length(p_snapshot -> 'evidence') <> test_count OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_snapshot -> 'evidence') evidence
     WHERE evidence ->> 'kind' <> 'TEST'
        OR evidence ->> 'materialIdentityKey' <> envelope_record."material_identity_key"
        OR evidence ->> 'validity' <> 'VERIFIED'
        OR evidence ->> 'evidenceType' NOT IN ('MEASURED', 'HUMAN_APPROVED')
        OR evidence ->> 'pinKind' = 'FIXTURE_ASSUMPTION'
        OR (evidence ->> 'approved')::BOOLEAN IS NOT TRUE
  ) THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM "process_configurations" process,
           LATERAL jsonb_array_elements(process."parameters") parameter
     WHERE process."organization_id" = p_organization_id
       AND process."process_configuration_id" = envelope_record."process_configuration_id"
       AND process."validity" = 'VALID'
       AND NULLIF(BTRIM(parameter ->> 'value'), '') IS NOT NULL
       AND UPPER(BTRIM(parameter ->> 'value')) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED')
  ) INTO physical_settings;
  SELECT EXISTS (
    SELECT 1 FROM "process_assurance_authority_seats" seat
     WHERE seat."organization_id" = p_organization_id
       AND seat."pilot_id" = p_pilot_id
       AND seat."seat" = 'SAFETY'
  ) INTO safety_seat;
  IF (p_snapshot ->> 'physicalSettingsPresent')::BOOLEAN IS DISTINCT FROM physical_settings
     OR (p_snapshot ->> 'safetySeatOccupied')::BOOLEAN IS DISTINCT FROM safety_seat
     OR (physical_settings AND NOT safety_seat)
     OR (physical_settings AND NOT EXISTS (
       SELECT 1 FROM "process_configurations" process
        WHERE process."organization_id" = p_organization_id
          AND process."process_configuration_id" = envelope_record."process_configuration_id"
          AND process."copied_from_material_identity_key" = envelope_record."material_identity_key"
     )) THEN
    RETURN FALSE;
  END IF;

  IF p_run_id IS NULL THEN
    RETURN FALSE;
  END IF;
  SELECT * INTO run_record
    FROM "run_records" run
   WHERE run."organization_id" = p_organization_id
     AND run."run_record_id" = p_run_id
     AND run."validity" = 'VALID'
     AND run."material_identity_id" = envelope_record."material_identity_id"
     AND run."material_identity_key" = envelope_record."material_identity_key"
     AND run."equipment_configuration_id" = envelope_record."equipment_configuration_id"
     AND run."process_configuration_id" = envelope_record."process_configuration_id";
  IF NOT FOUND OR run_record."container_id" IS NULL THEN
    RETURN FALSE;
  END IF;
  SELECT evaluation.* INTO g1_record
    FROM "process_assurance_gate_evaluations" evaluation
   WHERE evaluation."organization_id" = p_organization_id
     AND evaluation."container_id" = run_record."container_id"
     AND evaluation."gate" = 'G1'
   ORDER BY evaluation."created_at" DESC, evaluation."process_assurance_gate_evaluation_id" DESC
   LIMIT 1;
  IF NOT FOUND OR g1_record."validity" <> 'VALID'
     OR g1_record."status" NOT IN ('PASS', 'PASS_WITH_CONSTRAINT')
     OR p_snapshot ->> 'g1Status' IS DISTINCT FROM g1_record."status"
     OR NOT EXISTS (
       SELECT 1 FROM "feedstock_passports" passport
        WHERE passport."organization_id" = p_organization_id
          AND passport."container_id" = run_record."container_id"
          AND passport."evaluation_id" = g1_record."process_assurance_gate_evaluation_id"
          AND passport."validity" = 'VALID'
     ) THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_g2_pass_insert_requires_valid()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."gate" = 'G2' AND NEW."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND (
       NEW."validity" <> 'VALID'
       OR NOT forgeops_pa_g2_pass_backed_by_records(
         NEW."organization_id", NEW."pilot_id", NEW."envelope_id", NEW."run_id",
         NEW."snapshot", NEW."result", NEW."gate", NEW."status", NEW."validity"
       )
     ) THEN
    RAISE EXCEPTION 'direct database fabrication of G2 PASS is rejected';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_g2_pass_backed_by_records"
  CHECK (forgeops_pa_g2_pass_backed_by_records(
    "organization_id", "pilot_id", "envelope_id", "run_id", "snapshot", "result", "gate", "status", "validity"
  )) NOT VALID;

-- Transfer screening is its own deterministic authority result. It is never
-- represented as a fabricated G2 row; G2 remains process-envelope-only.
CREATE OR REPLACE FUNCTION forgeops_pa_transfer_lifecycle_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  approval RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transfer assessments cannot be deleted';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."approval_event_id" IS NOT NULL OR NEW."evaluation_result" IS NOT NULL
       OR NEW."evaluated_by_person_id" IS NOT NULL OR NEW."evaluated_session_id" IS NOT NULL
       OR NEW."evaluated_at" IS NOT NULL
       OR NEW."validity" <> 'VALID' OR NEW."revision" <> 1 THEN
      RAISE EXCEPTION 'new transfer assessments must begin unapproved at revision 1';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."production_release_state" <> 'NOT_AUTHORIZED' THEN
    RAISE EXCEPTION 'production release remains NOT_AUTHORIZED';
  END IF;
  IF OLD."validity" = 'VALID' AND NEW."validity" = 'INVALIDATED' THEN
    IF (to_jsonb(NEW) - 'validity' - 'invalidation_reason' - 'invalidated_at' - 'approval_event_id' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'validity' - 'invalidation_reason' - 'invalidated_at' - 'approval_event_id' - 'updated_at')
       OR NEW."invalidation_reason" IS NULL OR NEW."invalidated_at" IS NULL THEN
      RAISE EXCEPTION 'transfer invalidation may not rewrite frozen content';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."approval_event_id" IS DISTINCT FROM OLD."approval_event_id" THEN
    IF (to_jsonb(NEW) - 'approval_event_id' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'approval_event_id' - 'updated_at')
       OR NEW."approval_event_id" IS NULL OR NEW."evaluated_at" IS NULL
       OR NEW."evaluation_result" IS NULL THEN
      RAISE EXCEPTION 'transfer approval may not rewrite frozen content';
    END IF;
    SELECT approval_event.* INTO approval FROM "approval_events" approval_event
     WHERE approval_event."organization_id" = NEW."organization_id"
       AND approval_event."approval_event_id" = NEW."approval_event_id"
       AND approval_event."target_type" = 'TransferAssessment'
       AND approval_event."target_id" = NEW."transfer_assessment_id"
       AND approval_event."target_revision" = NEW."revision"
       AND approval_event."seat" = 'TECHNICAL'
       AND approval_event."decision" = 'APPROVE'
       AND approval_event."actor_person_id" <> NEW."created_by_person_id"
       AND approval_event."actor_session_id" IS NOT NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'transfer approval requires an authenticated TECHNICAL approval event';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."evaluated_at" IS DISTINCT FROM OLD."evaluated_at" THEN
    IF NEW."revision" <> OLD."revision" + 1 OR NEW."approval_event_id" IS NOT NULL
       OR NEW."evaluation_result" IS NULL OR NEW."evaluated_by_person_id" IS NULL
       OR NEW."evaluated_session_id" IS NULL
       OR NEW."evaluation_result" ->> 'conclusion' <> NEW."conclusion"::TEXT
       OR NEW."evaluation_result" ->> 'generatedNarrative' <> NEW."generated_narrative"
       OR NEW."evaluation_result" ->> 'productionReleaseState' <> 'NOT_AUTHORIZED'
       OR NEW."evaluation_result" -> 'domainComparisons' IS DISTINCT FROM NEW."domain_comparisons"
       OR NOT forgeops_pa_transfer_evidence_backed(
         NEW."organization_id", NEW."project_id", NEW."pilot_id",
         NEW."reference_material_identity_id", NEW."candidate_material_identity_id",
         NEW."evidence", NEW."conclusion"
       )
       OR (to_jsonb(NEW) - 'conclusion' - 'domain_comparisons' - 'generated_narrative' - 'snapshot_sha256' - 'evaluation_result' - 'evaluated_by_person_id' - 'evaluated_session_id' - 'evaluated_at' - 'revision' - 'approval_event_id' - 'updated_at')
          IS DISTINCT FROM
          (to_jsonb(OLD) - 'conclusion' - 'domain_comparisons' - 'generated_narrative' - 'snapshot_sha256' - 'evaluation_result' - 'evaluated_by_person_id' - 'evaluated_session_id' - 'evaluated_at' - 'revision' - 'approval_event_id' - 'updated_at')
       OR NOT EXISTS (
         SELECT 1 FROM "auth_sessions" session
          WHERE session."organization_id" = NEW."organization_id"
            AND session."person_id" = NEW."evaluated_by_person_id"
            AND session."auth_session_id" = NEW."evaluated_session_id"
            AND session."revoked_at" IS NULL
            AND session."expires_at" > CURRENT_TIMESTAMP
       ) THEN
      RAISE EXCEPTION 'transfer evaluation transition is not backed by a deterministic result and authenticated evaluator';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'transfer assessment content is immutable';
END;
$$;
CREATE TRIGGER transfer_assessments_lifecycle_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "transfer_assessments"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_transfer_lifecycle_guard();

-- Envelopes start observed. Only a current target-state G2 PASS may promote an
-- observed point to a development region; higher claims remain unavailable.
CREATE OR REPLACE FUNCTION forgeops_pa_envelope_state_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  coupon_count INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'process envelopes cannot be deleted';
  END IF;
  IF NEW."production_release_state" <> 'NOT_AUTHORIZED' THEN
    RAISE EXCEPTION 'production release remains NOT_AUTHORIZED';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."state" <> 'OBSERVED_POINT' OR NEW."revision" <> 1
       OR NEW."validity" <> 'VALID' OR NEW."gate_evaluation_id" IS NOT NULL THEN
      RAISE EXCEPTION 'a new process envelope must begin as an unapproved OBSERVED_POINT';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."validity" = 'VALID' AND NEW."validity" = 'INVALIDATED' THEN
    IF NEW."state" <> 'INVALIDATED' OR NEW."revision" <> OLD."revision" + 1
       OR NEW."invalidation_reason" IS NULL OR NEW."invalidated_at" IS NULL
       OR (to_jsonb(NEW) - 'state' - 'revision' - 'validity' - 'invalidation_reason' - 'invalidated_at' - 'updated_at')
          IS DISTINCT FROM
          (to_jsonb(OLD) - 'state' - 'revision' - 'validity' - 'invalidation_reason' - 'invalidated_at' - 'updated_at') THEN
      RAISE EXCEPTION 'envelope invalidation may not rewrite frozen evidence';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."gate_evaluation_id" IS DISTINCT FROM OLD."gate_evaluation_id"
     AND NEW."state" = OLD."state" AND NEW."revision" = OLD."revision"
     AND (to_jsonb(NEW) - 'gate_evaluation_id' - 'updated_at')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'gate_evaluation_id' - 'updated_at')
     AND EXISTS (
       SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
        WHERE evaluation."organization_id" = NEW."organization_id"
          AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
          AND evaluation."envelope_id" = NEW."process_envelope_id"
          AND evaluation."run_id" IS NOT DISTINCT FROM NEW."run_id"
          AND evaluation."gate" = 'G2'
          AND evaluation."validity" = 'VALID'
     ) THEN
    RETURN NEW;
  END IF;
  SELECT COUNT(*) INTO coupon_count FROM "process_envelope_coupons" link
   WHERE link."organization_id" = NEW."organization_id"
     AND link."envelope_id" = NEW."process_envelope_id";
  IF OLD."state" = 'OBSERVED_POINT' AND NEW."state" = 'DEVELOPMENT_REGION'
     AND coupon_count >= 2 AND NEW."revision" = OLD."revision" + 1
     AND NEW."gate_evaluation_id" = OLD."gate_evaluation_id"
     AND (to_jsonb(NEW) - 'state' - 'revision' - 'snapshot_sha256' - 'updated_at')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'state' - 'revision' - 'snapshot_sha256' - 'updated_at')
     AND EXISTS (
       SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
        WHERE evaluation."organization_id" = NEW."organization_id"
          AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
          AND evaluation."envelope_id" = NEW."process_envelope_id"
          AND evaluation."run_id" IS NOT DISTINCT FROM NEW."run_id"
          AND evaluation."gate" = 'G2'
          AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
          AND evaluation."validity" = 'VALID'
          AND evaluation."snapshot" ->> 'claimedEnvelopeState' = 'DEVELOPMENT_REGION'
     ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'process-envelope transition is not authorized';
END;
$$;
DROP TRIGGER IF EXISTS process_envelope_state_guard ON "process_envelopes";
CREATE TRIGGER process_envelope_state_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "process_envelopes"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_envelope_state_guard();

-- Late coupon/test evidence and a later G1 invalidation fail closed by
-- invalidating every dependent envelope and G2 evaluation.
CREATE OR REPLACE FUNCTION forgeops_pa_invalidate_envelope(UUID, UUID, TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "process_envelopes"
     SET "state" = 'INVALIDATED', "validity" = 'INVALIDATED',
         "invalidation_reason" = $3, "invalidated_at" = CURRENT_TIMESTAMP,
         "revision" = "revision" + 1
   WHERE "organization_id" = $1 AND "process_envelope_id" = $2 AND "validity" = 'VALID';
  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = $1 AND "envelope_id" = $2
     AND "gate" = 'G2' AND "validity" = 'VALID';
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_test_change_invalidates_g2()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  envelope_id UUID;
BEGIN
  FOR envelope_id IN
    SELECT DISTINCT envelope."process_envelope_id"
      FROM "process_envelopes" envelope
      JOIN "process_envelope_coupons" link
        ON link."organization_id" = envelope."organization_id"
       AND link."envelope_id" = envelope."process_envelope_id"
     WHERE envelope."organization_id" = NEW."organization_id"
       AND envelope."validity" = 'VALID'
       AND (link."coupon_id" = NEW."coupon_id" OR envelope."test_result_ids" ? NEW."test_result_id"::TEXT)
  LOOP
    PERFORM forgeops_pa_invalidate_envelope(NEW."organization_id", envelope_id, 'Test evidence changed after G2 evaluation.');
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER test_results_invalidate_g2
  AFTER INSERT OR UPDATE ON "test_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_test_change_invalidates_g2();

CREATE OR REPLACE FUNCTION forgeops_pa_coupon_change_invalidates_g2()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  envelope_id UUID;
BEGIN
  FOR envelope_id IN
    SELECT envelope."process_envelope_id" FROM "process_envelopes" envelope
     WHERE envelope."organization_id" = NEW."organization_id"
       AND envelope."run_id" = NEW."run_id" AND envelope."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_envelope(NEW."organization_id", envelope_id, 'Coupon set changed after G2 evaluation.');
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER coupons_invalidate_g2
  AFTER INSERT ON "coupons"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_coupon_change_invalidates_g2();

CREATE OR REPLACE FUNCTION forgeops_pa_g1_invalidation_cascades_g2()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  envelope_id UUID;
BEGIN
  IF OLD."validity" = 'VALID' AND NEW."validity" <> 'VALID' AND NEW."gate" = 'G1' THEN
    FOR envelope_id IN
      SELECT envelope."process_envelope_id"
        FROM "process_envelopes" envelope
        JOIN "run_records" run
          ON run."organization_id" = envelope."organization_id"
         AND run."run_record_id" = envelope."run_id"
       WHERE envelope."organization_id" = NEW."organization_id"
         AND run."container_id" = NEW."container_id"
         AND envelope."validity" = 'VALID'
    LOOP
      PERFORM forgeops_pa_invalidate_envelope(NEW."organization_id", envelope_id, 'Bound G1 evaluation became stale.');
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER g1_invalidation_cascades_g2
  AFTER UPDATE OF "validity" ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_g1_invalidation_cascades_g2();

-- CS2 routed every non-passport artifact to the feasibility guard. Narrow that
-- trigger before installing CS3 kind-specific lineage checks.
DROP TRIGGER IF EXISTS pa_artifacts_feasibility_insert_guard ON "process_assurance_issued_artifacts";
CREATE TRIGGER pa_artifacts_feasibility_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW WHEN (NEW."kind" = 'FEASIBILITY_EXPORT')
  EXECUTE FUNCTION forgeops_pa_feasibility_artifacts_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs3_artifact_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  content_json JSONB;
  assessment RECORD;
  envelope RECORD;
  evaluation RECORD;
  run_record RECORD;
  g1_record RECORD;
BEGIN
  BEGIN
    content_json := convert_from(NEW."content", 'UTF8')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'CS3 artifact content must be UTF-8 JSON';
  END;
  IF content_json IS DISTINCT FROM NEW."input_snapshot"
     OR NEW."production_release_label" <> 'PILOT / NOT PRODUCTION RELEASE'
     OR NEW."production_release_state" <> 'NOT_AUTHORIZED'
     OR NEW."input_snapshot" ->> 'productionReleaseLabel' <> NEW."production_release_label"
     OR NEW."input_snapshot" ->> 'productionReleaseState' <> NEW."production_release_state"
     OR NEW."input_snapshot" ->> 'aiRole' <> 'NONE'
     OR NEW."input_snapshot" ->> 'generatorVersion' <> NEW."generator_version"
     OR NOT EXISTS (
       SELECT 1 FROM "process_assurance_pilots" pilot
        WHERE pilot."organization_id" = NEW."organization_id"
          AND pilot."project_id" = NEW."project_id"
          AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
          AND pilot."data_classification" = NEW."data_classification"
     ) THEN
    RAISE EXCEPTION 'CS3 artifact bytes or pilot lineage are inconsistent';
  END IF;

  IF NEW."kind" = 'TRANSFER_EXPORT' THEN
    SELECT transfer.*, approval."actor_person_id" AS approver_person_id
      INTO assessment
      FROM "transfer_assessments" transfer
      JOIN "approval_events" approval
        ON approval."organization_id" = transfer."organization_id"
       AND approval."approval_event_id" = transfer."approval_event_id"
     WHERE transfer."organization_id" = NEW."organization_id"
       AND transfer."transfer_assessment_id" = NEW."transfer_assessment_id"
       AND transfer."project_id" = NEW."project_id"
       AND transfer."pilot_id" = NEW."pilot_id"
       AND transfer."validity" = 'VALID'
       AND transfer."evaluation_result" IS NOT NULL
       AND transfer."evaluated_at" IS NOT NULL
       AND approval."target_type" = 'TransferAssessment'
       AND approval."target_id" = transfer."transfer_assessment_id"
       AND approval."target_revision" = transfer."revision"
       AND approval."seat" = 'TECHNICAL'
       AND approval."decision" = 'APPROVE'
       AND approval."actor_person_id" <> transfer."created_by_person_id"
       AND approval."actor_session_id" IS NOT NULL
       AND forgeops_pa_transfer_evidence_backed(
         transfer."organization_id", transfer."project_id", transfer."pilot_id",
         transfer."reference_material_identity_id", transfer."candidate_material_identity_id",
         transfer."evidence", transfer."conclusion"
       );
    IF NOT FOUND OR NEW."envelope_id" IS NOT NULL OR NEW."run_id" IS NOT NULL
       OR NEW."approval_state" <> assessment."conclusion"::TEXT
       OR NEW."input_snapshot" #>> '{assessment,id}' <> assessment."transfer_assessment_id"::TEXT
       OR (NEW."input_snapshot" #>> '{assessment,revision}')::INTEGER <> assessment."revision"
       OR NEW."input_snapshot" #>> '{assessment,snapshotSha256}' <> assessment."snapshot_sha256"
       OR NEW."input_snapshot" #> '{assessment,evaluationResult}' IS DISTINCT FROM assessment."evaluation_result" THEN
      RAISE EXCEPTION 'transfer export requires its current evaluated human-approved assessment';
    END IF;
  ELSIF NEW."kind" = 'PROCESS_DECISION_PACKET' THEN
    SELECT process_envelope.* INTO envelope
      FROM "process_envelopes" process_envelope
     WHERE process_envelope."organization_id" = NEW."organization_id"
       AND process_envelope."process_envelope_id" = NEW."envelope_id"
       AND process_envelope."project_id" = NEW."project_id"
       AND process_envelope."pilot_id" = NEW."pilot_id"
       AND process_envelope."run_id" IS NOT DISTINCT FROM NEW."run_id"
       AND process_envelope."validity" = 'VALID';
    IF NOT FOUND OR NEW."transfer_assessment_id" IS NOT NULL THEN
      RAISE EXCEPTION 'process decision packet has invalid envelope bindings';
    END IF;
    SELECT gate_evaluation.* INTO evaluation
      FROM "process_assurance_gate_evaluations" gate_evaluation
     WHERE gate_evaluation."organization_id" = NEW."organization_id"
       AND gate_evaluation."process_assurance_gate_evaluation_id" = envelope."gate_evaluation_id"
       AND gate_evaluation."envelope_id" = envelope."process_envelope_id"
       AND gate_evaluation."run_id" IS NOT DISTINCT FROM envelope."run_id"
       AND gate_evaluation."gate" = 'G2'
       AND gate_evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND gate_evaluation."validity" = 'VALID';
    IF NOT FOUND OR NEW."approval_state" <> evaluation."status"
       OR NEW."input_snapshot" #>> '{envelope,id}' <> envelope."process_envelope_id"::TEXT
       OR (NEW."input_snapshot" #>> '{envelope,revision}')::INTEGER <> envelope."revision"
       OR NEW."input_snapshot" #>> '{evaluation,id}' <> evaluation."process_assurance_gate_evaluation_id"::TEXT
       OR NEW."input_snapshot" #>> '{evaluation,snapshotSha256}' <> evaluation."snapshot_sha256"
       OR NEW."input_snapshot" #> '{evaluation,snapshot}' IS DISTINCT FROM evaluation."snapshot"
       OR NEW."input_snapshot" #> '{evaluation,result}' IS DISTINCT FROM evaluation."result" THEN
      RAISE EXCEPTION 'process decision packet requires its current exact G2 evaluation';
    END IF;
    SELECT * INTO run_record FROM "run_records" run
     WHERE run."organization_id" = NEW."organization_id"
       AND run."run_record_id" = envelope."run_id" AND run."validity" = 'VALID';
    IF NOT FOUND OR run_record."container_id" IS NULL THEN
      RAISE EXCEPTION 'process decision packet requires a current run container';
    END IF;
    SELECT gate_evaluation.* INTO g1_record
      FROM "process_assurance_gate_evaluations" gate_evaluation
     WHERE gate_evaluation."organization_id" = NEW."organization_id"
       AND gate_evaluation."container_id" = run_record."container_id"
       AND gate_evaluation."gate" = 'G1'
     ORDER BY gate_evaluation."created_at" DESC, gate_evaluation."process_assurance_gate_evaluation_id" DESC
     LIMIT 1;
    IF NOT FOUND OR g1_record."validity" <> 'VALID'
       OR g1_record."status" NOT IN ('PASS', 'PASS_WITH_CONSTRAINT')
       OR NOT EXISTS (
         SELECT 1 FROM "feedstock_passports" passport
          WHERE passport."organization_id" = NEW."organization_id"
            AND passport."container_id" = run_record."container_id"
            AND passport."evaluation_id" = g1_record."process_assurance_gate_evaluation_id"
            AND passport."validity" = 'VALID'
       ) THEN
      RAISE EXCEPTION 'process decision packet requires current G1 backing';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_artifacts_cs3_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW WHEN (NEW."kind" IN ('TRANSFER_EXPORT', 'PROCESS_DECISION_PACKET'))
  EXECUTE FUNCTION forgeops_pa_cs3_artifact_insert_guard();
