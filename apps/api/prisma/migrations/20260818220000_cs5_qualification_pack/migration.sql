-- Purpose: Adds qualification packages, G4 snapshots, claim artifacts, and fail-closed enforcement.
--
-- Spec Reference: Cold Spray Process Assurance Plan Rev 2.1, CS5; production release remains NOT_AUTHORIZED.

CREATE TYPE "qualification_package_state" AS ENUM (
  'DRAFT', 'IN_REVIEW', 'PASS', 'PASS_WITH_CONSTRAINT', 'FAIL', 'INVALIDATED', 'SUPERSEDED'
);
CREATE TYPE "qualification_domain" AS ENUM ('POWDER', 'PROCESS', 'APPLICATION');
CREATE TYPE "qualification_evidence_class" AS ENUM (
  'POWDER', 'PROCESS', 'COUPON', 'NDT', 'DESTRUCTIVE', 'APPLICATION'
);
CREATE TYPE "qualification_requirement_disposition" AS ENUM (
  'OPEN', 'SATISFIED', 'DEVIATED', 'NOT_APPLICABLE'
);

ALTER TYPE "process_assurance_issued_artifact_kind"
  ADD VALUE IF NOT EXISTS 'QUALIFICATION_CLAIM';

ALTER TABLE "process_assurance_gate_evaluations"
  ADD COLUMN "qualification_package_id" UUID;
ALTER TABLE "process_assurance_gaps"
  ADD COLUMN "qualification_package_id" UUID;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD COLUMN "qualification_package_id" UUID;

ALTER TABLE "process_assurance_gaps"
  DROP CONSTRAINT "pa_gaps_origin_shape",
  ADD CONSTRAINT "pa_gaps_origin_shape"
  CHECK (
    ("origin" = 'GATE_EVALUATION' AND
      ("gate_evaluation_id" IS NOT NULL OR "transfer_assessment_id" IS NOT NULL
        OR "readiness_review_id" IS NOT NULL OR "qualification_package_id" IS NOT NULL))
    OR ("origin" = 'HUMAN_COMMAND' AND "gate_evaluation_id" IS NULL)
  );

CREATE TABLE "qualification_packages" (
  "qualification_package_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "state" "qualification_package_state" NOT NULL DEFAULT 'DRAFT',
  "scope" VARCHAR(2000) NOT NULL,
  "limits" JSONB NOT NULL,
  "approval_method" VARCHAR(1000) NOT NULL,
  "binding" JSONB NOT NULL,
  "required_seats" JSONB NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "passport_id" UUID NOT NULL,
  "g0_evaluation_id" UUID NOT NULL,
  "g1_evaluation_id" UUID NOT NULL,
  "process_envelope_id" UUID NOT NULL,
  "g2_evaluation_id" UUID NOT NULL,
  "readiness_review_id" UUID NOT NULL,
  "g3_evaluation_id" UUID NOT NULL,
  "snapshot_sha256" CHAR(64) NOT NULL,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "invalidation_reason" VARCHAR(1000),
  "invalidated_at" TIMESTAMPTZ(6),
  "gate_evaluation_id" UUID,
  "powder_qualification_state" "qualification_package_state" NOT NULL DEFAULT 'DRAFT',
  "process_qualification_state" "qualification_package_state" NOT NULL DEFAULT 'DRAFT',
  "application_qualification_state" "qualification_package_state" NOT NULL DEFAULT 'DRAFT',
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "qualification_packages_pkey" PRIMARY KEY ("qualification_package_id"),
  CONSTRAINT "qualification_packages_hash_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "qualification_packages_release_check" CHECK ("production_release_state" = 'NOT_AUTHORIZED'),
  CONSTRAINT "qualification_packages_limits_check" CHECK (
    jsonb_typeof("limits") = 'array' AND jsonb_array_length("limits") > 0
  ),
  CONSTRAINT "qualification_packages_seats_check" CHECK (
    jsonb_typeof("required_seats") = 'array' AND jsonb_array_length("required_seats") > 0
  ),
  CONSTRAINT "qualification_packages_binding_check" CHECK (
    jsonb_typeof("binding") = 'object'
    AND "binding" ->> 'materialIdentityId' = "material_identity_id"::TEXT
    AND "binding" ->> 'materialIdentityKey' = "material_identity_key"
    AND "binding" ->> 'passportId' = "passport_id"::TEXT
    AND "binding" ->> 'g0EvaluationId' = "g0_evaluation_id"::TEXT
    AND "binding" ? 'g0SnapshotSha256'
    AND "binding" ->> 'g1EvaluationId' = "g1_evaluation_id"::TEXT
    AND "binding" ? 'g1SnapshotSha256'
    AND "binding" ->> 'processEnvelopeId' = "process_envelope_id"::TEXT
    AND "binding" ->> 'g2EvaluationId' = "g2_evaluation_id"::TEXT
    AND "binding" ? 'g2SnapshotSha256'
    AND "binding" ->> 'readinessReviewId' = "readiness_review_id"::TEXT
    AND "binding" ->> 'g3EvaluationId' = "g3_evaluation_id"::TEXT
    AND "binding" ? 'g3SnapshotSha256'
  )
);

CREATE TABLE "qualification_requirements" (
  "qualification_requirement_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  "requirement_key" VARCHAR(120) NOT NULL,
  "title" VARCHAR(240) NOT NULL,
  "domain" "qualification_domain" NOT NULL,
  "scoped" BOOLEAN NOT NULL,
  "scope" VARCHAR(1000) NOT NULL,
  "limits" JSONB NOT NULL,
  "required_evidence_classes" JSONB NOT NULL,
  "disposition" "qualification_requirement_disposition" NOT NULL DEFAULT 'OPEN',
  "owner_seat" "process_assurance_authority_seat_key" NOT NULL,
  "owner_person_id" UUID,
  "ordinal" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "qualification_requirements_pkey" PRIMARY KEY ("qualification_requirement_id"),
  CONSTRAINT "qualification_requirements_limits_check" CHECK (
    jsonb_typeof("limits") = 'array' AND jsonb_array_length("limits") > 0
  ),
  CONSTRAINT "qualification_requirements_classes_check" CHECK (
    jsonb_typeof("required_evidence_classes") = 'array'
    AND jsonb_array_length("required_evidence_classes") > 0
  ),
  CONSTRAINT "qualification_requirements_ordinal_check" CHECK ("ordinal" >= 0)
);

CREATE TABLE "qualification_evidence_links" (
  "qualification_evidence_link_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  "requirement_id" UUID NOT NULL,
  "evidence_class" "qualification_evidence_class" NOT NULL,
  "source_record_type" VARCHAR(80) NOT NULL,
  "source_record_id" UUID NOT NULL,
  "source_revision" INTEGER NOT NULL,
  "title" VARCHAR(240) NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "accepted" BOOLEAN NOT NULL,
  "current" BOOLEAN NOT NULL,
  "representative" BOOLEAN NOT NULL,
  "acceptance_rationale" VARCHAR(1000),
  "accepted_by_person_id" UUID,
  "accepted_at" TIMESTAMPTZ(6),
  "data_classification" "process_assurance_data_classification" NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "qualification_evidence_links_pkey" PRIMARY KEY ("qualification_evidence_link_id"),
  CONSTRAINT "qualification_evidence_links_hash_check" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "qualification_evidence_links_revision_check" CHECK ("source_revision" > 0)
);

CREATE TABLE "qualification_deviations" (
  "qualification_deviation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  "requirement_id" UUID NOT NULL,
  "reason" VARCHAR(2000) NOT NULL,
  "limits" JSONB NOT NULL,
  "approved" BOOLEAN NOT NULL,
  "approved_by_person_id" UUID,
  "approval_event_id" UUID,
  "bound_package_revision" INTEGER NOT NULL,
  "bound_snapshot_sha256" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "qualification_deviations_pkey" PRIMARY KEY ("qualification_deviation_id"),
  CONSTRAINT "qualification_deviations_limits_check" CHECK (
    jsonb_typeof("limits") = 'array' AND jsonb_array_length("limits") > 0
  ),
  CONSTRAINT "qualification_deviations_hash_check" CHECK ("bound_snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "qualification_deviations_revision_check" CHECK ("bound_package_revision" > 0)
);

CREATE TABLE "requalification_triggers" (
  "requalification_trigger_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  "trigger_key" VARCHAR(120) NOT NULL,
  "description" VARCHAR(1000) NOT NULL,
  "monitored_record_type" VARCHAR(80) NOT NULL,
  "monitored_record_id" UUID NOT NULL,
  "baseline_revision" INTEGER NOT NULL,
  "baseline_sha256" CHAR(64) NOT NULL,
  "active" BOOLEAN NOT NULL,
  "owner_seat" "process_assurance_authority_seat_key" NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requalification_triggers_pkey" PRIMARY KEY ("requalification_trigger_id"),
  CONSTRAINT "requalification_triggers_hash_check" CHECK ("baseline_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "requalification_triggers_revision_check" CHECK ("baseline_revision" > 0)
);

CREATE UNIQUE INDEX "qualification_packages_org_id_key"
  ON "qualification_packages"("organization_id", "qualification_package_id");
CREATE UNIQUE INDEX "qualification_packages_org_pilot_key_key"
  ON "qualification_packages"("organization_id", "pilot_id", "display_key");
CREATE INDEX "qualification_packages_org_pilot_state_idx"
  ON "qualification_packages"("organization_id", "pilot_id", "state");
CREATE UNIQUE INDEX "qualification_requirements_org_id_key"
  ON "qualification_requirements"("organization_id", "qualification_requirement_id");
CREATE UNIQUE INDEX "qualification_requirements_org_package_key_key"
  ON "qualification_requirements"("organization_id", "package_id", "requirement_key");
CREATE INDEX "qualification_requirements_org_package_order_idx"
  ON "qualification_requirements"("organization_id", "package_id", "ordinal");
CREATE UNIQUE INDEX "qualification_evidence_links_org_id_key"
  ON "qualification_evidence_links"("organization_id", "qualification_evidence_link_id");
CREATE INDEX "qualification_evidence_links_org_requirement_idx"
  ON "qualification_evidence_links"("organization_id", "requirement_id");
CREATE UNIQUE INDEX "qualification_deviations_org_id_key"
  ON "qualification_deviations"("organization_id", "qualification_deviation_id");
CREATE UNIQUE INDEX "qualification_deviations_org_requirement_key"
  ON "qualification_deviations"("organization_id", "requirement_id");
CREATE UNIQUE INDEX "requalification_triggers_org_id_key"
  ON "requalification_triggers"("organization_id", "requalification_trigger_id");
CREATE UNIQUE INDEX "requalification_triggers_org_package_key_key"
  ON "requalification_triggers"("organization_id", "package_id", "trigger_key");
CREATE UNIQUE INDEX "pa_evaluations_one_g4_per_package_key"
  ON "process_assurance_gate_evaluations"("organization_id", "qualification_package_id")
  WHERE "gate" = 'G4' AND "qualification_package_id" IS NOT NULL;
CREATE UNIQUE INDEX "approval_events_one_qualification_seat_key"
  ON "approval_events"("organization_id", "target_id", "target_revision", "seat")
  WHERE "target_type" = 'QualificationPackage' AND "seat" IS NOT NULL;
CREATE UNIQUE INDEX "pa_artifacts_one_qualification_kind_key"
  ON "process_assurance_issued_artifacts"("organization_id", "qualification_package_id", "kind")
  WHERE "qualification_package_id" IS NOT NULL;

ALTER TABLE "qualification_packages"
  ADD CONSTRAINT "qualification_packages_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_identity_fkey" FOREIGN KEY ("organization_id", "material_identity_id") REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_passport_fkey" FOREIGN KEY ("organization_id", "passport_id") REFERENCES "feedstock_passports"("organization_id", "feedstock_passport_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_g0_fkey" FOREIGN KEY ("organization_id", "g0_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_g1_fkey" FOREIGN KEY ("organization_id", "g1_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_envelope_fkey" FOREIGN KEY ("organization_id", "process_envelope_id") REFERENCES "process_envelopes"("organization_id", "process_envelope_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_g2_fkey" FOREIGN KEY ("organization_id", "g2_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_readiness_fkey" FOREIGN KEY ("organization_id", "readiness_review_id") REFERENCES "readiness_reviews"("organization_id", "readiness_review_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_org_g3_fkey" FOREIGN KEY ("organization_id", "g3_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_packages_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "qualification_requirements"
  ADD CONSTRAINT "qualification_requirements_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_requirements_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_requirements_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_requirements_org_package_fkey" FOREIGN KEY ("organization_id", "package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_requirements_owner_fkey" FOREIGN KEY ("organization_id", "owner_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "qualification_evidence_links"
  ADD CONSTRAINT "qualification_evidence_links_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_evidence_links_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_evidence_links_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_evidence_links_org_package_fkey" FOREIGN KEY ("organization_id", "package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_evidence_links_org_requirement_fkey" FOREIGN KEY ("organization_id", "requirement_id") REFERENCES "qualification_requirements"("organization_id", "qualification_requirement_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_evidence_links_acceptor_fkey" FOREIGN KEY ("organization_id", "accepted_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "qualification_deviations"
  ADD CONSTRAINT "qualification_deviations_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_org_package_fkey" FOREIGN KEY ("organization_id", "package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_org_requirement_fkey" FOREIGN KEY ("organization_id", "requirement_id") REFERENCES "qualification_requirements"("organization_id", "qualification_requirement_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_approver_fkey" FOREIGN KEY ("organization_id", "approved_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "qualification_deviations_approval_event_fkey" FOREIGN KEY ("organization_id", "approval_event_id") REFERENCES "approval_events"("organization_id", "approval_event_id") ON DELETE RESTRICT;
ALTER TABLE "requalification_triggers"
  ADD CONSTRAINT "requalification_triggers_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "requalification_triggers_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "requalification_triggers_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "requalification_triggers_org_package_fkey" FOREIGN KEY ("organization_id", "package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_qualification_fkey" FOREIGN KEY ("organization_id", "qualification_package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT;
ALTER TABLE "qualification_packages"
  ADD CONSTRAINT "qualification_packages_org_eval_fkey" FOREIGN KEY ("organization_id", "gate_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_qualification_fkey" FOREIGN KEY ("organization_id", "qualification_package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_qualification_fkey" FOREIGN KEY ("organization_id", "qualification_package_id") REFERENCES "qualification_packages"("organization_id", "qualification_package_id") ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION forgeops_pa_qualification_child_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'qualification child rows are immutable';
  END IF;
  PERFORM 1 FROM "qualification_packages" package
   WHERE package."organization_id" = NEW."organization_id"
     AND package."qualification_package_id" = NEW."package_id"
     AND package."project_id" = NEW."project_id"
     AND package."pilot_id" = NEW."pilot_id"
     AND package."gate_evaluation_id" IS NULL
     AND package."validity" = 'VALID'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'qualification children require a current unevaluated package';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER qualification_requirement_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "qualification_requirements"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_qualification_child_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_requalification_trigger_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'requalification triggers are immutable';
  END IF;
  PERFORM 1 FROM "qualification_packages" package
   WHERE package."organization_id" = NEW."organization_id"
     AND package."qualification_package_id" = NEW."package_id"
     AND package."project_id" = NEW."project_id"
     AND package."pilot_id" = NEW."pilot_id"
     AND package."gate_evaluation_id" IS NULL
     AND package."validity" = 'VALID'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'requalification triggers require a current unevaluated package';
  END IF;
  IF NEW."monitored_record_type" <> 'ProcessEnvelope'
     OR NOT NEW."active"
     OR NOT EXISTS (
       SELECT 1 FROM "process_envelopes" envelope
        WHERE envelope."organization_id" = NEW."organization_id"
          AND envelope."process_envelope_id" = NEW."monitored_record_id"
          AND envelope."pilot_id" = NEW."pilot_id"
          AND envelope."revision" = NEW."baseline_revision"
          AND envelope."snapshot_sha256" = NEW."baseline_sha256"
          AND envelope."validity" = 'VALID'
     ) THEN
    RAISE EXCEPTION 'requalification trigger must bind a current exact process envelope baseline';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER requalification_trigger_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "requalification_triggers"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_requalification_trigger_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_qualification_evidence_link_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'qualification evidence links are immutable';
  END IF;
  PERFORM 1 FROM "qualification_packages" package
   WHERE package."organization_id" = NEW."organization_id"
     AND package."qualification_package_id" = NEW."package_id"
     AND package."project_id" = NEW."project_id"
     AND package."pilot_id" = NEW."pilot_id"
     AND package."gate_evaluation_id" IS NULL
     AND package."validity" = 'VALID'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'qualification evidence requires a current unevaluated package';
  END IF;
  IF NEW."source_record_type" <> 'EvidenceRecord'
     OR NEW."source_revision" <> 1
     OR NOT NEW."accepted"
     OR NOT NEW."current"
     OR NEW."accepted_by_person_id" IS NULL
     OR NEW."accepted_at" IS NULL
     OR NOT EXISTS (
       SELECT 1
         FROM "evidence_records" record
         JOIN "process_assurance_pilots" pilot
           ON pilot."organization_id" = NEW."organization_id"
          AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
        WHERE record."organization_id" = NEW."organization_id"
          AND record."evidence_record_id" = NEW."source_record_id"
          AND record."content_hash" = NEW."content_sha256"
          AND record."kind" = CASE NEW."evidence_class"::TEXT
            WHEN 'POWDER' THEN 'CS5_POWDER_EVIDENCE'
            WHEN 'PROCESS' THEN 'CS5_PROCESS_EVIDENCE'
            WHEN 'COUPON' THEN 'CS5_COUPON_EVIDENCE'
            WHEN 'NDT' THEN 'CS5_NDT_EVIDENCE'
            WHEN 'DESTRUCTIVE' THEN 'CS5_DESTRUCTIVE_EVIDENCE'
            WHEN 'APPLICATION' THEN 'CS5_APPLICATION_EVIDENCE'
          END
          AND record."data_reference"::JSONB ->> 'evidenceClass' = NEW."evidence_class"::TEXT
          AND record."data_reference"::JSONB ->> 'representative' = NEW."representative"::TEXT
          AND record."data_reference"::JSONB ->> 'dataClassification' = NEW."data_classification"::TEXT
          AND pilot."data_classification"::TEXT = NEW."data_classification"::TEXT
          AND EXISTS (
            SELECT 1
              FROM "evidence_verification_events" verification
             WHERE verification."organization_id" = NEW."organization_id"
               AND verification."evidence_object_type" = 'EvidenceRecord'
               AND verification."evidence_object_id" = NEW."source_record_id"
               AND verification."outcome" = 'VERIFIED'
               AND verification."verified_by_person_id" = NEW."accepted_by_person_id"
               AND verification."verified_at" = NEW."accepted_at"
               AND verification."evidence_verification_event_id" = (
                 SELECT latest."evidence_verification_event_id"
                   FROM "evidence_verification_events" latest
                  WHERE latest."organization_id" = NEW."organization_id"
                    AND latest."evidence_object_type" = 'EvidenceRecord'
                    AND latest."evidence_object_id" = NEW."source_record_id"
                  ORDER BY latest."verified_at" DESC, latest."created_at" DESC,
                           latest."evidence_verification_event_id" DESC
                  LIMIT 1
               )
          )
     ) THEN
    RAISE EXCEPTION 'qualification evidence must be backed by the latest verified classified source record';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER qualification_evidence_link_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "qualification_evidence_links"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_qualification_evidence_link_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_qualification_deviation_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_record RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'qualification deviations cannot be deleted';
  END IF;
  SELECT package.* INTO package_record
    FROM "qualification_packages" package
   WHERE package."organization_id" = NEW."organization_id"
     AND package."qualification_package_id" = NEW."package_id"
     AND package."project_id" = NEW."project_id"
     AND package."pilot_id" = NEW."pilot_id"
     AND package."revision" = NEW."bound_package_revision"
     AND package."snapshot_sha256" = NEW."bound_snapshot_sha256"
     AND package."gate_evaluation_id" IS NULL
     AND package."validity" = 'VALID'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'qualification deviation must bind the current unevaluated package snapshot';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."approved" OR NEW."approved_by_person_id" IS NOT NULL
       OR NEW."approval_event_id" IS NOT NULL THEN
      RAISE EXCEPTION 'qualification deviations must begin unapproved';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."approved" OR NOT NEW."approved"
     OR OLD."approved_by_person_id" IS NOT NULL OR OLD."approval_event_id" IS NOT NULL
     OR NEW."approved_by_person_id" IS NULL OR NEW."approval_event_id" IS NULL
     OR (to_jsonb(NEW) - 'approved' - 'approved_by_person_id' - 'approval_event_id')
        IS DISTINCT FROM
        (to_jsonb(OLD) - 'approved' - 'approved_by_person_id' - 'approval_event_id')
     OR NOT EXISTS (
       SELECT 1
         FROM "approval_events" approval
         JOIN "process_assurance_authority_seats" seat
           ON seat."organization_id" = approval."organization_id"
          AND seat."pilot_id" = package_record."pilot_id"
          AND seat."seat" = approval."seat"
        WHERE approval."organization_id" = NEW."organization_id"
          AND approval."approval_event_id" = NEW."approval_event_id"
          AND approval."target_type" = 'QualificationDeviation'
          AND approval."target_id" = NEW."qualification_deviation_id"
          AND approval."target_revision" = NEW."bound_package_revision"
          AND approval."decision" = 'APPROVE'
          AND approval."actor_person_id" = NEW."approved_by_person_id"
          AND approval."actor_person_id" <> package_record."created_by_person_id"
          AND approval."actor_session_id" IS NOT NULL
          AND package_record."required_seats" ? approval."seat"::TEXT
          AND approval."actor_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
     ) THEN
    RAISE EXCEPTION 'qualification deviation approval must be backed by exact independent authority';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER qualification_deviation_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "qualification_deviations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_qualification_deviation_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_g4_pass_backed_by_records(
  p_organization_id UUID,
  p_pilot_id UUID,
  p_package_id UUID,
  p_snapshot JSONB,
  p_result JSONB,
  p_gate TEXT,
  p_status TEXT,
  p_validity "process_assurance_record_validity"
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  package_record RECORD;
  required_seat_count INTEGER;
  approver_count INTEGER;
  requirement_count INTEGER;
  trigger_count INTEGER;
BEGIN
  IF p_gate <> 'G4' OR p_status NOT IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
    RETURN TRUE;
  END IF;
  IF p_validity <> 'VALID' THEN
    RETURN TRUE;
  END IF;
  IF p_package_id IS NULL OR jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_result) <> 'object'
     OR jsonb_typeof(p_snapshot -> 'binding') <> 'object'
     OR jsonb_typeof(p_snapshot -> 'requirements') <> 'array'
     OR jsonb_typeof(p_snapshot -> 'triggers') <> 'array'
     OR jsonb_typeof(p_snapshot -> 'requiredSeats') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot -> 'occupiedSeats') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot -> 'approvals') IS DISTINCT FROM 'array'
     OR p_snapshot ->> 'gate' IS DISTINCT FROM 'G4'
     OR p_snapshot ->> 'packageId' IS DISTINCT FROM p_package_id::TEXT
     OR p_result ->> 'gate' IS DISTINCT FROM 'G4'
     OR p_result ->> 'status' IS DISTINCT FROM p_status
     OR p_result ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
     OR p_result -> 'gaps' IS DISTINCT FROM '[]'::JSONB
     OR p_snapshot ->> 'productionReleaseRequested' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'packageCurrent' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'configurationDriftDetected' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'bindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'evidenceBindingMatches' IS DISTINCT FROM 'true'
     OR NULLIF(p_snapshot ->> 'evaluatedAt', '') IS NULL
     OR p_snapshot ->> 'g0Stale' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'g1Stale' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'g2Stale' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'g3Stale' IS DISTINCT FROM 'false' THEN
    RETURN FALSE;
  END IF;

  SELECT package.* INTO package_record
    FROM "qualification_packages" package
   WHERE package."organization_id" = p_organization_id
     AND package."pilot_id" = p_pilot_id
     AND package."qualification_package_id" = p_package_id
     AND package."validity" = 'VALID'
     AND package."gate_evaluation_id" IS NULL
     AND package."state" IN ('DRAFT', 'IN_REVIEW')
     AND package."production_release_state" = 'NOT_AUTHORIZED'
     AND package."binding" IS NOT DISTINCT FROM p_snapshot -> 'binding'
     AND package."revision" = (p_snapshot ->> 'packageRevision')::INTEGER
     AND package."snapshot_sha256" = p_snapshot ->> 'packageSnapshotSha256'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = package_record."g0_evaluation_id"
       AND evaluation."gate" = 'G0' AND evaluation."status" = 'PASS'
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = package_record."binding" ->> 'g0SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g0Status'
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = package_record."g1_evaluation_id"
       AND evaluation."gate" = 'G1' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = package_record."binding" ->> 'g1SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g1Status'
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = package_record."g2_evaluation_id"
       AND evaluation."envelope_id" = package_record."process_envelope_id"
       AND evaluation."gate" = 'G2' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = package_record."binding" ->> 'g2SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g2Status'
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = package_record."g3_evaluation_id"
       AND evaluation."readiness_review_id" = package_record."readiness_review_id"
       AND evaluation."gate" = 'G3' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = package_record."binding" ->> 'g3SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g3Status'
  ) OR NOT EXISTS (
    SELECT 1 FROM "readiness_reviews" review
     WHERE review."organization_id" = p_organization_id
       AND review."readiness_review_id" = package_record."readiness_review_id"
       AND review."passport_id" = package_record."passport_id"
       AND review."process_envelope_id" = package_record."process_envelope_id"
       AND review."gate_evaluation_id" = package_record."g3_evaluation_id"
       AND review."validity" = 'VALID'
       AND review."result" IN ('GO', 'GO_WITH_CONSTRAINT')
  ) OR NOT EXISTS (
    SELECT 1 FROM "feedstock_passports" passport
      JOIN "feedstock_products" product
        ON product."organization_id" = passport."organization_id"
       AND product."feedstock_product_id" = passport."product_id"
     WHERE passport."organization_id" = p_organization_id
       AND passport."feedstock_passport_id" = package_record."passport_id"
       AND passport."evaluation_id" = package_record."g1_evaluation_id"
       AND passport."validity" = 'VALID'
       AND product."material_identity_id" = package_record."material_identity_id"
       AND product."material_identity_key" = package_record."material_identity_key"
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_envelopes" envelope
     WHERE envelope."organization_id" = p_organization_id
       AND envelope."process_envelope_id" = package_record."process_envelope_id"
       AND envelope."material_identity_id" = package_record."material_identity_id"
       AND envelope."validity" = 'VALID'
  ) THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(*) INTO requirement_count FROM "qualification_requirements" requirement
   WHERE requirement."organization_id" = p_organization_id AND requirement."package_id" = p_package_id;
  SELECT COUNT(*) INTO trigger_count FROM "requalification_triggers" trigger_row
   WHERE trigger_row."organization_id" = p_organization_id AND trigger_row."package_id" = p_package_id;
  IF requirement_count = 0 OR trigger_count = 0
     OR requirement_count <> jsonb_array_length(p_snapshot -> 'requirements')
     OR trigger_count <> jsonb_array_length(p_snapshot -> 'triggers')
     OR (p_status = 'PASS_WITH_CONSTRAINT') <> EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement)
        WHERE requirement ->> 'scoped' = 'true' AND requirement ->> 'disposition' = 'DEVIATED'
     )
     OR EXISTS (
       SELECT 1 FROM "requalification_triggers" trigger_row
        WHERE trigger_row."organization_id" = p_organization_id
          AND trigger_row."package_id" = p_package_id
          AND (
            NOT trigger_row."active"
            OR trigger_row."monitored_record_type" <> 'ProcessEnvelope'
            OR NOT EXISTS (
              SELECT 1 FROM "process_envelopes" envelope
               WHERE envelope."organization_id" = trigger_row."organization_id"
                 AND envelope."process_envelope_id" = trigger_row."monitored_record_id"
                 AND envelope."pilot_id" = p_pilot_id
                 AND envelope."revision" = trigger_row."baseline_revision"
                 AND envelope."snapshot_sha256" = trigger_row."baseline_sha256"
                 AND envelope."validity" = 'VALID'
            )
            OR NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(p_snapshot -> 'triggers') AS triggers(trigger_item)
               WHERE trigger_item ->> 'id' = trigger_row."requalification_trigger_id"::TEXT
                 AND trigger_item ->> 'triggerKey' = trigger_row."trigger_key"
                 AND trigger_item ->> 'organizationId' = trigger_row."organization_id"::TEXT
                 AND trigger_item ->> 'packageId' = trigger_row."package_id"::TEXT
                 AND trigger_item ->> 'description' = trigger_row."description"
                 AND trigger_item ->> 'monitoredRecordType' = trigger_row."monitored_record_type"
                 AND trigger_item ->> 'monitoredRecordId' = trigger_row."monitored_record_id"::TEXT
                 AND (trigger_item ->> 'baselineRevision')::INTEGER = trigger_row."baseline_revision"
                 AND trigger_item ->> 'active' = 'true'
                 AND trigger_item ->> 'baselineSha256' = trigger_row."baseline_sha256"
                 AND trigger_item ->> 'ownerSeat' = trigger_row."owner_seat"::TEXT
            )
          )
     )
     OR EXISTS (
       SELECT 1 FROM "qualification_requirements" requirement
        WHERE requirement."organization_id" = p_organization_id
          AND requirement."package_id" = p_package_id
          AND NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement_item)
             WHERE requirement_item ->> 'id' = requirement."qualification_requirement_id"::TEXT
               AND requirement_item ->> 'organizationId' = requirement."organization_id"::TEXT
               AND requirement_item ->> 'packageId' = requirement."package_id"::TEXT
               AND (requirement_item ->> 'ordinal')::INTEGER = requirement."ordinal"
               AND requirement_item ->> 'requirementKey' = requirement."requirement_key"
               AND requirement_item ->> 'title' = requirement."title"
               AND requirement_item ->> 'domain' = requirement."domain"::TEXT
               AND (requirement_item ->> 'scoped')::BOOLEAN = requirement."scoped"
               AND requirement_item ->> 'scope' = requirement."scope"
               AND requirement_item -> 'limits' IS NOT DISTINCT FROM requirement."limits"
               AND requirement_item -> 'requiredEvidenceClasses'
                   IS NOT DISTINCT FROM requirement."required_evidence_classes"
               AND requirement_item ->> 'disposition' = requirement."disposition"::TEXT
               AND requirement_item ->> 'ownerSeat' = requirement."owner_seat"::TEXT
               AND requirement_item ->> 'ownerPersonId'
                   IS NOT DISTINCT FROM requirement."owner_person_id"::TEXT
          )
     )
     OR EXISTS (
       SELECT 1 FROM "qualification_requirements" requirement
        WHERE requirement."organization_id" = p_organization_id
          AND requirement."package_id" = p_package_id
          AND requirement."scoped"
          AND requirement."disposition" NOT IN ('SATISFIED', 'DEVIATED')
     )
     OR EXISTS (
       SELECT 1
         FROM "qualification_requirements" requirement,
              LATERAL jsonb_array_elements_text(requirement."required_evidence_classes")
                AS required_classes(required_class)
        WHERE requirement."organization_id" = p_organization_id
          AND requirement."package_id" = p_package_id
          AND requirement."scoped"
          AND requirement."disposition" = 'SATISFIED'
          AND NOT EXISTS (
            SELECT 1 FROM "qualification_evidence_links" evidence
             WHERE evidence."organization_id" = requirement."organization_id"
               AND evidence."requirement_id" = requirement."qualification_requirement_id"
               AND evidence."evidence_class"::TEXT = required_class
               AND evidence."accepted" AND evidence."current" AND evidence."representative"
               AND evidence."accepted_by_person_id" IS NOT NULL
               AND evidence."accepted_at" IS NOT NULL
          )
     )
     OR (
       SELECT COUNT(*) FROM "qualification_evidence_links" evidence
        WHERE evidence."organization_id" = p_organization_id
          AND evidence."package_id" = p_package_id
     ) <> (
       SELECT COALESCE(SUM(jsonb_array_length(requirement_item -> 'evidenceLinks')), 0)
         FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement_item)
     )
     OR EXISTS (
       SELECT 1 FROM "qualification_evidence_links" evidence
        WHERE evidence."organization_id" = p_organization_id
          AND evidence."package_id" = p_package_id
          AND (
            NOT EXISTS (
              SELECT 1
                FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement_item),
                     LATERAL jsonb_array_elements(requirement_item -> 'evidenceLinks') AS links(link_item)
               WHERE requirement_item ->> 'id' = evidence."requirement_id"::TEXT
                 AND link_item ->> 'id' = evidence."qualification_evidence_link_id"::TEXT
                 AND link_item ->> 'organizationId' = evidence."organization_id"::TEXT
                 AND link_item ->> 'packageId' = evidence."package_id"::TEXT
                 AND link_item ->> 'requirementId' = evidence."requirement_id"::TEXT
                 AND link_item ->> 'evidenceClass' = evidence."evidence_class"::TEXT
                 AND link_item ->> 'sourceRecordType' = evidence."source_record_type"
                 AND link_item ->> 'sourceRecordId' = evidence."source_record_id"::TEXT
                 AND (link_item ->> 'sourceRevision')::INTEGER = evidence."source_revision"
                 AND link_item ->> 'title' = evidence."title"
                 AND link_item ->> 'contentSha256' = evidence."content_sha256"
                 AND (link_item ->> 'accepted')::BOOLEAN = evidence."accepted"
                 AND (link_item ->> 'current')::BOOLEAN = evidence."current"
                 AND (link_item ->> 'representative')::BOOLEAN = evidence."representative"
                 AND link_item ->> 'acceptanceRationale'
                     IS NOT DISTINCT FROM evidence."acceptance_rationale"
                 AND link_item ->> 'acceptedByPersonId'
                     IS NOT DISTINCT FROM evidence."accepted_by_person_id"::TEXT
                 AND (link_item ->> 'acceptedAt')::TIMESTAMPTZ = evidence."accepted_at"
                 AND link_item ->> 'dataClassification' = evidence."data_classification"::TEXT
            )
            OR NOT EXISTS (
              SELECT 1
                FROM "evidence_records" record
               WHERE record."organization_id" = evidence."organization_id"
                 AND record."evidence_record_id" = evidence."source_record_id"
                 AND evidence."source_record_type" = 'EvidenceRecord'
                 AND evidence."source_revision" = 1
                 AND record."content_hash" = evidence."content_sha256"
                 AND record."kind" = CASE evidence."evidence_class"::TEXT
                   WHEN 'POWDER' THEN 'CS5_POWDER_EVIDENCE'
                   WHEN 'PROCESS' THEN 'CS5_PROCESS_EVIDENCE'
                   WHEN 'COUPON' THEN 'CS5_COUPON_EVIDENCE'
                   WHEN 'NDT' THEN 'CS5_NDT_EVIDENCE'
                   WHEN 'DESTRUCTIVE' THEN 'CS5_DESTRUCTIVE_EVIDENCE'
                   WHEN 'APPLICATION' THEN 'CS5_APPLICATION_EVIDENCE'
                 END
                 AND record."data_reference"::JSONB ->> 'evidenceClass' = evidence."evidence_class"::TEXT
                 AND record."data_reference"::JSONB ->> 'representative' = evidence."representative"::TEXT
                 AND record."data_reference"::JSONB ->> 'dataClassification' = evidence."data_classification"::TEXT
                 AND EXISTS (
                   SELECT 1 FROM "evidence_verification_events" verification
                    WHERE verification."organization_id" = evidence."organization_id"
                      AND verification."evidence_object_type" = 'EvidenceRecord'
                      AND verification."evidence_object_id" = evidence."source_record_id"
                      AND verification."outcome" = 'VERIFIED'
                      AND verification."verified_by_person_id" = evidence."accepted_by_person_id"
                      AND verification."verified_at" = evidence."accepted_at"
                      AND verification."evidence_verification_event_id" = (
                        SELECT latest."evidence_verification_event_id"
                          FROM "evidence_verification_events" latest
                         WHERE latest."organization_id" = evidence."organization_id"
                           AND latest."evidence_object_type" = 'EvidenceRecord'
                           AND latest."evidence_object_id" = evidence."source_record_id"
                         ORDER BY latest."verified_at" DESC, latest."created_at" DESC,
                                  latest."evidence_verification_event_id" DESC
                         LIMIT 1
                      )
                 )
            )
          )
     )
     OR (
       SELECT COUNT(*) FROM "qualification_deviations" deviation
        WHERE deviation."organization_id" = p_organization_id
          AND deviation."package_id" = p_package_id
     ) <> (
       SELECT COUNT(*)
         FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement_item)
        WHERE requirement_item -> 'deviation' <> 'null'::JSONB
     )
     OR EXISTS (
       SELECT 1 FROM "qualification_deviations" deviation
        WHERE deviation."organization_id" = p_organization_id
          AND deviation."package_id" = p_package_id
          AND (
            NOT deviation."approved"
            OR deviation."approved_by_person_id" IS NULL
            OR deviation."approval_event_id" IS NULL
            OR deviation."bound_package_revision" <> package_record."revision"
            OR deviation."bound_snapshot_sha256" <> package_record."snapshot_sha256"
            OR (deviation."expires_at" IS NOT NULL
                AND deviation."expires_at" <= (p_snapshot ->> 'evaluatedAt')::TIMESTAMPTZ)
            OR NOT EXISTS (
              SELECT 1
                FROM jsonb_array_elements(p_snapshot -> 'requirements') AS reqs(requirement_item)
               WHERE requirement_item ->> 'id' = deviation."requirement_id"::TEXT
                 AND requirement_item -> 'deviation' ->> 'id' = deviation."qualification_deviation_id"::TEXT
                 AND requirement_item -> 'deviation' ->> 'reason' = deviation."reason"
                 AND requirement_item -> 'deviation' -> 'limits' IS NOT DISTINCT FROM deviation."limits"
                 AND (requirement_item -> 'deviation' ->> 'approved')::BOOLEAN = deviation."approved"
                 AND requirement_item -> 'deviation' ->> 'approvedByPersonId'
                     = deviation."approved_by_person_id"::TEXT
                 AND requirement_item -> 'deviation' ->> 'approvalEventId'
                     = deviation."approval_event_id"::TEXT
                 AND (requirement_item -> 'deviation' ->> 'boundPackageRevision')::INTEGER
                     = deviation."bound_package_revision"
                 AND requirement_item -> 'deviation' ->> 'boundSnapshotSha256'
                     = deviation."bound_snapshot_sha256"
            )
            OR NOT EXISTS (
              SELECT 1 FROM "approval_events" approval
               WHERE approval."organization_id" = deviation."organization_id"
                 AND approval."approval_event_id" = deviation."approval_event_id"
                 AND approval."target_type" = 'QualificationDeviation'
                 AND approval."target_id" = deviation."qualification_deviation_id"
                 AND approval."target_revision" = deviation."bound_package_revision"
                 AND approval."decision" = 'APPROVE'
                 AND approval."actor_person_id" = deviation."approved_by_person_id"
                 AND approval."actor_session_id" IS NOT NULL
            )
          )
     ) THEN
    RETURN FALSE;
  END IF;

  required_seat_count := jsonb_array_length(package_record."required_seats");
  IF p_snapshot -> 'requiredSeats' IS DISTINCT FROM package_record."required_seats"
     OR EXISTS (
       SELECT seat_value
         FROM jsonb_array_elements_text(package_record."required_seats") AS required_seats(seat_value)
        WHERE NOT (p_snapshot -> 'occupiedSeats' ? seat_value)
     )
     OR EXISTS (
       SELECT occupied_seat
         FROM jsonb_array_elements_text(p_snapshot -> 'occupiedSeats') AS occupied_seats(occupied_seat)
        WHERE NOT EXISTS (
          SELECT 1 FROM "process_assurance_authority_seats" seat
           WHERE seat."organization_id" = p_organization_id
             AND seat."pilot_id" = p_pilot_id
             AND seat."seat"::TEXT = occupied_seat
        )
     )
     OR p_snapshot ->> 'packageCreatorPersonId' IS DISTINCT FROM package_record."created_by_person_id"::TEXT
     OR jsonb_array_length(p_snapshot -> 'approvals') <> required_seat_count
     OR (
       SELECT COUNT(DISTINCT approval_item ->> 'seat')
         FROM jsonb_array_elements(p_snapshot -> 'approvals') AS approval_items(approval_item)
     ) <> required_seat_count
     OR (
       SELECT COUNT(DISTINCT approval_item ->> 'personId')
         FROM jsonb_array_elements(p_snapshot -> 'approvals') AS approval_items(approval_item)
     ) <> required_seat_count
     OR EXISTS (
       SELECT 1
         FROM jsonb_array_elements(p_snapshot -> 'approvals') AS approval_items(approval_item)
        WHERE approval_item ->> 'decision' IS DISTINCT FROM 'APPROVE'
           OR NOT (package_record."required_seats" ? (approval_item ->> 'seat'))
           OR NOT EXISTS (
             SELECT 1 FROM "approval_events" approval
              WHERE approval."organization_id" = p_organization_id
                AND approval."target_type" = 'QualificationPackage'
                AND approval."target_id" = p_package_id
                AND approval."target_revision" = package_record."revision"
                AND approval."approval_event_id"::TEXT = approval_item ->> 'approvalEventId'
                AND approval_item ->> 'targetRevision' = package_record."revision"::TEXT
                AND approval."seat"::TEXT = approval_item ->> 'seat'
                AND approval."actor_person_id"::TEXT = approval_item ->> 'personId'
                AND approval."decision" = 'APPROVE'
                AND approval."actor_session_id" IS NOT NULL
           )
     ) THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(DISTINCT approval."actor_person_id") INTO approver_count
    FROM "approval_events" approval
   WHERE approval."organization_id" = p_organization_id
     AND approval."target_type" = 'QualificationPackage'
     AND approval."target_id" = p_package_id
     AND approval."target_revision" = package_record."revision"
     AND approval."decision" = 'APPROVE'
     AND approval."actor_person_id" <> package_record."created_by_person_id"
     AND approval."actor_session_id" IS NOT NULL
     AND approval."seat"::TEXT IN (SELECT jsonb_array_elements_text(package_record."required_seats"));
  IF approver_count <> required_seat_count OR EXISTS (
    SELECT seat_value
      FROM jsonb_array_elements_text(package_record."required_seats") AS required_seats(seat_value)
     WHERE NOT EXISTS (
       SELECT 1 FROM "process_assurance_authority_seats" seat
        JOIN "approval_events" approval
          ON approval."organization_id" = seat."organization_id"
         AND approval."target_type" = 'QualificationPackage'
         AND approval."target_id" = p_package_id
         AND approval."target_revision" = package_record."revision"
         AND approval."seat" = seat."seat"
         AND approval."decision" = 'APPROVE'
         AND approval."actor_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
         AND approval."actor_person_id" <> package_record."created_by_person_id"
        WHERE seat."organization_id" = p_organization_id AND seat."pilot_id" = p_pilot_id
          AND seat."seat"::TEXT = seat_value
     )
  ) THEN
    RETURN FALSE;
  END IF;
  RETURN TRUE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_g4_pass_backed_by_records"
  CHECK (forgeops_pa_g4_pass_backed_by_records(
    "organization_id", "pilot_id", "qualification_package_id", "snapshot", "result", "gate", "status", "validity"
  )) NOT VALID;

CREATE OR REPLACE FUNCTION forgeops_pa_g4_pass_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."gate" = 'G4' AND NEW."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND (
       NEW."validity" <> 'VALID'
       OR NOT forgeops_pa_g4_pass_backed_by_records(
         NEW."organization_id", NEW."pilot_id", NEW."qualification_package_id",
         NEW."snapshot", NEW."result", NEW."gate", NEW."status", NEW."validity"
       )
     ) THEN
    RAISE EXCEPTION 'direct database fabrication of G4 PASS is rejected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_g4_pass_insert_guard
  BEFORE INSERT ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_g4_pass_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_qualification_package_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  evaluation RECORD;
  expected_state "qualification_package_state";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'qualification packages cannot be deleted';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."state" <> 'DRAFT' OR NEW."validity" <> 'VALID' OR NEW."revision" <> 1
       OR NEW."gate_evaluation_id" IS NOT NULL OR NEW."production_release_state" <> 'NOT_AUTHORIZED' THEN
      RAISE EXCEPTION 'qualification package must begin as an unevaluated DRAFT snapshot';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."validity" = 'VALID' AND NEW."validity" = 'INVALIDATED'
     AND NEW."state" = 'INVALIDATED' AND NEW."revision" = OLD."revision" + 1
     AND NEW."invalidation_reason" IS NOT NULL AND NEW."invalidated_at" IS NOT NULL
     AND (to_jsonb(NEW) - 'state' - 'validity' - 'revision' - 'invalidation_reason' - 'invalidated_at' - 'updated_at'
          - 'powder_qualification_state' - 'process_qualification_state' - 'application_qualification_state')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'state' - 'validity' - 'revision' - 'invalidation_reason' - 'invalidated_at' - 'updated_at'
          - 'powder_qualification_state' - 'process_qualification_state' - 'application_qualification_state') THEN
    RETURN NEW;
  END IF;
  IF OLD."gate_evaluation_id" IS NULL AND NEW."gate_evaluation_id" IS NOT NULL
     AND NEW."revision" = OLD."revision" + 1 AND NEW."validity" = 'VALID' THEN
    SELECT * INTO evaluation FROM "process_assurance_gate_evaluations"
     WHERE "organization_id" = NEW."organization_id"
       AND "process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
       AND "qualification_package_id" = NEW."qualification_package_id"
       AND "gate" = 'G4' AND "validity" = 'VALID';
    expected_state := CASE evaluation."status"
      WHEN 'PASS' THEN 'PASS'::"qualification_package_state"
      WHEN 'PASS_WITH_CONSTRAINT' THEN 'PASS_WITH_CONSTRAINT'::"qualification_package_state"
      ELSE 'FAIL'::"qualification_package_state"
    END;
    IF NOT FOUND OR NEW."state" <> expected_state
       OR NEW."snapshot_sha256" <> OLD."snapshot_sha256"
       OR NEW."snapshot_sha256" <> evaluation."snapshot" ->> 'packageSnapshotSha256'
       OR (to_jsonb(NEW) - 'state' - 'gate_evaluation_id' - 'revision' - 'updated_at'
            - 'powder_qualification_state' - 'process_qualification_state' - 'application_qualification_state')
          IS DISTINCT FROM (to_jsonb(OLD) - 'state' - 'gate_evaluation_id' - 'revision' - 'updated_at'
            - 'powder_qualification_state' - 'process_qualification_state' - 'application_qualification_state') THEN
      RAISE EXCEPTION 'qualification result must replay its exact G4 evaluation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'qualification package snapshot and result are immutable';
END;
$$;
CREATE TRIGGER qualification_package_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "qualification_packages"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_qualification_package_guard();

DROP TRIGGER IF EXISTS pa_gaps_feedstock_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_feedstock_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (
    NEW."case_id" IS NULL AND NEW."transfer_assessment_id" IS NULL
    AND NEW."envelope_id" IS NULL AND NEW."readiness_review_id" IS NULL
    AND NEW."qualification_package_id" IS NULL
  ) EXECUTE FUNCTION forgeops_pa_feedstock_gaps_insert_guard();
DROP TRIGGER IF EXISTS pa_gaps_cs3_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_cs3_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (
    (NEW."transfer_assessment_id" IS NOT NULL OR NEW."envelope_id" IS NOT NULL)
    AND NEW."readiness_review_id" IS NULL
    AND NEW."qualification_package_id" IS NULL
  ) EXECUTE FUNCTION forgeops_pa_cs3_gaps_insert_guard();
DROP TRIGGER IF EXISTS pa_gaps_cs4_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_cs4_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (
    NEW."readiness_review_id" IS NOT NULL AND NEW."qualification_package_id" IS NULL
  ) EXECUTE FUNCTION forgeops_pa_cs4_gap_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs5_gap_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."qualification_package_id" IS NULL OR NEW."gate_evaluation_id" IS NULL
     OR NEW."origin" <> 'GATE_EVALUATION'
     OR NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NOT NULL OR NEW."container_id" IS NOT NULL
     OR NEW."passport_id" IS NOT NULL OR NEW."transfer_assessment_id" IS NOT NULL
     OR NEW."envelope_id" IS NOT NULL OR NEW."run_id" IS NOT NULL
     OR NEW."readiness_review_id" IS NOT NULL THEN
    RAISE EXCEPTION 'CS5 gap has an invalid qualification binding';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = NEW."organization_id"
       AND evaluation."pilot_id" = NEW."pilot_id"
       AND evaluation."qualification_package_id" = NEW."qualification_package_id"
       AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
       AND evaluation."gate" = 'G4'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(evaluation."result" -> 'gaps') result_gap
          WHERE result_gap ->> 'code' = NEW."code" AND result_gap ->> 'message' = NEW."message"
       )
  ) OR NOT EXISTS (
    SELECT 1 FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."created_by_person_id"
       AND session."auth_session_id" = NEW."created_session_id"
       AND session."revoked_at" IS NULL AND session."expires_at" > CURRENT_TIMESTAMP
  ) THEN
    RAISE EXCEPTION 'CS5 gap must be emitted by its exact G4 evaluation and authenticated actor';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_gaps_cs5_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (NEW."qualification_package_id" IS NOT NULL)
  EXECUTE FUNCTION forgeops_pa_cs5_gap_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs5_gap_ref_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."qualification_package_id" IS DISTINCT FROM OLD."qualification_package_id" THEN
    RAISE EXCEPTION 'CS5 gap lineage is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_gaps_cs5_ref_immutable
  BEFORE UPDATE ON "process_assurance_gaps"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs5_gap_ref_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_cs5_artifact_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  content_json JSONB;
  package_record RECORD;
  evaluation_record RECORD;
BEGIN
  BEGIN
    content_json := convert_from(NEW."content", 'UTF8')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'qualification claim artifact content must be UTF-8 JSON';
  END;
  IF content_json IS DISTINCT FROM NEW."input_snapshot"
     OR encode(digest(NEW."content", 'sha256'), 'hex') <> NEW."content_sha256"
     OR encode(digest(convert_to(forgeops_pa_canonical_json_text(NEW."input_snapshot"), 'UTF8'), 'sha256'), 'hex') <> NEW."input_snapshot_sha256"
     OR NEW."generator_version" <> 'forgeops-cs5-qualification/1.0.0'
     OR NEW."production_release_label" <> 'PILOT / NOT PRODUCTION RELEASE'
     OR NEW."production_release_state" <> 'NOT_AUTHORIZED'
     OR NEW."input_snapshot" ->> 'generatorVersion' <> NEW."generator_version"
     OR NEW."input_snapshot" ->> 'productionReleaseLabel' <> NEW."production_release_label"
     OR NEW."input_snapshot" ->> 'productionReleaseState' <> NEW."production_release_state"
     OR NEW."input_snapshot" ->> 'aiRole' <> 'NONE'
     OR NEW."qualification_package_id" IS NULL
     OR NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NOT NULL OR NEW."transfer_assessment_id" IS NOT NULL THEN
    RAISE EXCEPTION 'qualification claim artifact bytes or object shape are invalid';
  END IF;

  SELECT package.* INTO package_record FROM "qualification_packages" package
   WHERE package."organization_id" = NEW."organization_id"
     AND package."project_id" = NEW."project_id" AND package."pilot_id" = NEW."pilot_id"
     AND package."qualification_package_id" = NEW."qualification_package_id"
     AND package."passport_id" = NEW."passport_id"
     AND package."process_envelope_id" = NEW."envelope_id"
     AND package."readiness_review_id" = NEW."readiness_review_id"
     AND package."validity" = 'VALID'
     AND package."state" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND package."gate_evaluation_id" IS NOT NULL;
  IF NOT FOUND OR NEW."approval_state" <> package_record."state"::TEXT
     OR NEW."input_snapshot" #>> '{packageId}' <> package_record."qualification_package_id"::TEXT
     OR NEW."input_snapshot" #>> '{packageSnapshotSha256}' <> package_record."snapshot_sha256"
     OR EXISTS (
       SELECT 1 FROM "qualification_deviations" deviation
        WHERE deviation."organization_id" = package_record."organization_id"
          AND deviation."package_id" = package_record."qualification_package_id"
          AND deviation."expires_at" IS NOT NULL
          AND deviation."expires_at" <= CURRENT_TIMESTAMP
     ) THEN
    RAISE EXCEPTION 'qualification claim artifact requires the current exact package snapshot';
  END IF;
  SELECT evaluation.* INTO evaluation_record FROM "process_assurance_gate_evaluations" evaluation
   WHERE evaluation."organization_id" = NEW."organization_id"
     AND evaluation."process_assurance_gate_evaluation_id" = package_record."gate_evaluation_id"
     AND evaluation."qualification_package_id" = package_record."qualification_package_id"
     AND evaluation."gate" = 'G4' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND evaluation."validity" = 'VALID';
  IF NOT FOUND
     OR NEW."input_snapshot" #> '{evaluation}' IS DISTINCT FROM evaluation_record."result"
     OR (NEW."input_snapshot" #>> '{packageRevision}')::INTEGER
        <> (evaluation_record."snapshot" ->> 'packageRevision')::INTEGER
     OR NEW."input_snapshot" #>> '{packageSnapshotSha256}'
        <> evaluation_record."snapshot" ->> 'packageSnapshotSha256'
     OR NEW."input_snapshot" -> 'requirements'
        IS DISTINCT FROM evaluation_record."snapshot" -> 'requirements'
     OR NEW."input_snapshot" -> 'triggers'
        IS DISTINCT FROM evaluation_record."snapshot" -> 'triggers'
     OR NEW."input_snapshot" -> 'approvals'
        IS DISTINCT FROM evaluation_record."snapshot" -> 'approvals'
     OR NEW."input_snapshot" ->> 'dataClassification'
        <> evaluation_record."snapshot" ->> 'dataClassification' THEN
    RAISE EXCEPTION 'qualification claim artifact requires the exact current G4 evaluation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_artifacts_cs5_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW WHEN (NEW."kind" = 'QUALIFICATION_CLAIM')
  EXECUTE FUNCTION forgeops_pa_cs5_artifact_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_invalidate_qualification(UUID, UUID, TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "qualification_packages"
     SET "state" = 'INVALIDATED', "validity" = 'INVALIDATED',
         "powder_qualification_state" = 'INVALIDATED',
         "process_qualification_state" = 'INVALIDATED',
         "application_qualification_state" = 'INVALIDATED',
         "invalidation_reason" = $3, "invalidated_at" = CURRENT_TIMESTAMP,
         "revision" = "revision" + 1
   WHERE "organization_id" = $1 AND "qualification_package_id" = $2 AND "validity" = 'VALID';
  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = $1 AND "qualification_package_id" = $2
     AND "gate" = 'G4' AND "validity" = 'VALID';
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_upstream_invalidation_cascades_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  IF OLD."validity" = 'VALID' AND NEW."validity" <> 'VALID' AND NEW."gate" IN ('G0', 'G1', 'G2', 'G3') THEN
    FOR package_id IN
      SELECT package."qualification_package_id" FROM "qualification_packages" package
       WHERE package."organization_id" = NEW."organization_id" AND package."validity" = 'VALID'
         AND (package."g0_evaluation_id" = NEW."process_assurance_gate_evaluation_id"
           OR package."g1_evaluation_id" = NEW."process_assurance_gate_evaluation_id"
           OR package."g2_evaluation_id" = NEW."process_assurance_gate_evaluation_id"
           OR package."g3_evaluation_id" = NEW."process_assurance_gate_evaluation_id")
    LOOP
      PERFORM forgeops_pa_invalidate_qualification(NEW."organization_id", package_id, 'Bound upstream gate became stale.');
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER upstream_invalidation_cascades_g4
  AFTER UPDATE OF "validity" ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_upstream_invalidation_cascades_g4();

CREATE OR REPLACE FUNCTION forgeops_pa_evidence_verification_change_invalidates_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  IF NEW."evidence_object_type" <> 'EvidenceRecord' THEN
    RETURN NEW;
  END IF;
  FOR package_id IN
    SELECT DISTINCT package."qualification_package_id"
      FROM "qualification_packages" package
      JOIN "qualification_evidence_links" evidence
        ON evidence."organization_id" = package."organization_id"
       AND evidence."package_id" = package."qualification_package_id"
     WHERE package."organization_id" = NEW."organization_id"
       AND package."validity" = 'VALID'
       AND evidence."source_record_type" = 'EvidenceRecord'
       AND evidence."source_record_id" = NEW."evidence_object_id"
  LOOP
    PERFORM forgeops_pa_invalidate_qualification(
      NEW."organization_id",
      package_id,
      'Bound qualification evidence verification changed.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER evidence_verification_change_invalidates_g4
  AFTER INSERT ON "evidence_verification_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_evidence_verification_change_invalidates_g4();

CREATE OR REPLACE FUNCTION forgeops_pa_readiness_change_invalidates_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  IF NEW."validity" IS NOT DISTINCT FROM OLD."validity"
     AND NEW."result" IS NOT DISTINCT FROM OLD."result"
     AND NEW."snapshot_sha256" IS NOT DISTINCT FROM OLD."snapshot_sha256"
     AND NEW."revision" IS NOT DISTINCT FROM OLD."revision" THEN
    RETURN NEW;
  END IF;
  FOR package_id IN
    SELECT package."qualification_package_id" FROM "qualification_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."readiness_review_id" = NEW."readiness_review_id"
       AND package."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_qualification(
      NEW."organization_id", package_id, 'Bound readiness review drifted after G4 evaluation.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER readiness_change_invalidates_g4
  AFTER UPDATE OF "validity", "result", "snapshot_sha256", "revision" ON "readiness_reviews"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_readiness_change_invalidates_g4();

CREATE OR REPLACE FUNCTION forgeops_pa_passport_change_invalidates_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  IF NEW."validity" IS NOT DISTINCT FROM OLD."validity" THEN
    RETURN NEW;
  END IF;
  FOR package_id IN
    SELECT package."qualification_package_id" FROM "qualification_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."passport_id" = NEW."feedstock_passport_id"
       AND package."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_qualification(
      NEW."organization_id", package_id, 'Bound feedstock passport validity changed after G4 evaluation.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER passport_change_invalidates_g4
  AFTER UPDATE OF "validity" ON "feedstock_passports"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_passport_change_invalidates_g4();

CREATE OR REPLACE FUNCTION forgeops_pa_envelope_change_invalidates_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  FOR package_id IN
    SELECT package."qualification_package_id" FROM "qualification_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."process_envelope_id" = NEW."process_envelope_id"
       AND package."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_qualification(
      NEW."organization_id", package_id, 'Bound process envelope changed after G4 evaluation.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER envelope_change_invalidates_g4
  AFTER UPDATE OF "revision", "snapshot_sha256", "validity" ON "process_envelopes"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_envelope_change_invalidates_g4();

CREATE OR REPLACE FUNCTION forgeops_pa_authority_seat_change_invalidates_g4()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE package_id UUID;
BEGIN
  IF NEW."holder_person_id" IS NOT DISTINCT FROM OLD."holder_person_id"
     AND NEW."deputy_person_id" IS NOT DISTINCT FROM OLD."deputy_person_id" THEN
    RETURN NEW;
  END IF;
  FOR package_id IN
    SELECT package."qualification_package_id"
      FROM "qualification_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."pilot_id" = NEW."pilot_id"
       AND package."validity" = 'VALID'
       AND package."required_seats" ? NEW."seat"::TEXT
  LOOP
    PERFORM forgeops_pa_invalidate_qualification(
      NEW."organization_id", package_id, 'A bound qualification authority-seat assignment changed.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER authority_seat_change_invalidates_g4
  AFTER UPDATE OF "holder_person_id", "deputy_person_id"
  ON "process_assurance_authority_seats"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_authority_seat_change_invalidates_g4();
