-- Purpose: Adds frozen readiness policies, exact G3 snapshots, quorum, drift invalidation, and GO artifacts.
--
-- Spec Reference: Cold Spray Process Assurance Plan Rev 2.1, CS4; production release remains NOT_AUTHORIZED.

CREATE TYPE "readiness_category" AS ENUM (
  'MATERIAL', 'EQUIPMENT', 'PROCEDURE', 'PREPARATION', 'PERSONNEL', 'EVIDENCE', 'CONDITIONS'
);
CREATE TYPE "readiness_policy_state" AS ENUM ('DRAFT', 'FROZEN', 'SUPERSEDED');
CREATE TYPE "readiness_item_disposition" AS ENUM (
  'SATISFIED', 'SATISFIED_WITH_CONSTRAINT', 'NOT_SATISFIED', 'NOT_APPLICABLE'
);
CREATE TYPE "readiness_result" AS ENUM ('GO', 'GO_WITH_CONSTRAINT', 'NO_GO', 'INVALIDATED');

ALTER TYPE "process_assurance_issued_artifact_kind"
  ADD VALUE IF NOT EXISTS 'READINESS_GO';

ALTER TABLE "process_assurance_gate_evaluations"
  ADD COLUMN "readiness_review_id" UUID;
ALTER TABLE "process_assurance_gaps"
  ADD COLUMN "readiness_review_id" UUID;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD COLUMN "readiness_review_id" UUID;

ALTER TABLE "process_assurance_gaps"
  DROP CONSTRAINT "pa_gaps_origin_shape",
  ADD CONSTRAINT "pa_gaps_origin_shape"
  CHECK (
    ("origin" = 'GATE_EVALUATION' AND
      ("gate_evaluation_id" IS NOT NULL OR "transfer_assessment_id" IS NOT NULL OR "readiness_review_id" IS NOT NULL))
    OR ("origin" = 'HUMAN_COMMAND' AND "gate_evaluation_id" IS NULL)
  );

CREATE TABLE "readiness_policies" (
  "readiness_policy_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "state" "readiness_policy_state" NOT NULL DEFAULT 'DRAFT',
  "source_citation" VARCHAR(500) NOT NULL,
  "source_issue" VARCHAR(80),
  "source_issue_verified" BOOLEAN NOT NULL DEFAULT FALSE,
  "required_seats" JSONB NOT NULL,
  "snapshot_sha256" CHAR(64) NOT NULL,
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "invalidation_reason" VARCHAR(500),
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "readiness_policies_pkey" PRIMARY KEY ("readiness_policy_id"),
  CONSTRAINT "readiness_policies_hash_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "readiness_policies_seats_check" CHECK (
    jsonb_typeof("required_seats") = 'array' AND jsonb_array_length("required_seats") > 0
  )
);

CREATE TABLE "readiness_item_definitions" (
  "readiness_item_definition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "policy_id" UUID NOT NULL,
  "category" "readiness_category" NOT NULL,
  "item_key" VARCHAR(120) NOT NULL,
  "title" VARCHAR(240) NOT NULL,
  "description" VARCHAR(1000) NOT NULL,
  "requirement" "process_assurance_evidence_requirement" NOT NULL,
  "owner_seat" "process_assurance_authority_seat_key" NOT NULL,
  "allowed_evidence_types" JSONB NOT NULL,
  "constraint_allowed" BOOLEAN NOT NULL DEFAULT FALSE,
  "ordinal" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "readiness_item_definitions_pkey" PRIMARY KEY ("readiness_item_definition_id"),
  CONSTRAINT "readiness_definitions_evidence_types_check" CHECK (
    jsonb_typeof("allowed_evidence_types") = 'array' AND jsonb_array_length("allowed_evidence_types") > 0
  ),
  CONSTRAINT "readiness_definitions_ordinal_check" CHECK ("ordinal" >= 0)
);

CREATE TABLE "readiness_reviews" (
  "readiness_review_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "policy_id" UUID NOT NULL,
  "policy_revision" INTEGER NOT NULL,
  "display_key" VARCHAR(120) NOT NULL,
  "material_identity_id" UUID NOT NULL,
  "material_identity_key" VARCHAR(120) NOT NULL,
  "container_id" UUID NOT NULL,
  "passport_id" UUID NOT NULL,
  "g1_evaluation_id" UUID NOT NULL,
  "equipment_configuration_id" UUID NOT NULL,
  "process_configuration_id" UUID NOT NULL,
  "process_envelope_id" UUID NOT NULL,
  "g2_evaluation_id" UUID NOT NULL,
  "procedure_revision_id" UUID,
  "preparation_record_id" UUID,
  "personnel_roster_revision_id" UUID,
  "conditions_record_id" UUID,
  "binding" JSONB NOT NULL,
  "result" "readiness_result" NOT NULL DEFAULT 'NO_GO',
  "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
  "invalidation_reason" VARCHAR(500),
  "invalidated_at" TIMESTAMPTZ(6),
  "snapshot_sha256" CHAR(64) NOT NULL,
  "gate_evaluation_id" UUID,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "readiness_reviews_pkey" PRIMARY KEY ("readiness_review_id"),
  CONSTRAINT "readiness_reviews_hash_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "readiness_reviews_release_check" CHECK ("production_release_state" = 'NOT_AUTHORIZED'),
  CONSTRAINT "readiness_reviews_binding_check" CHECK (
    jsonb_typeof("binding") = 'object'
    AND "binding" ->> 'materialIdentityId' = "material_identity_id"::TEXT
    AND "binding" ->> 'materialIdentityKey' = "material_identity_key"
    AND "binding" ->> 'containerId' = "container_id"::TEXT
    AND "binding" ->> 'passportId' = "passport_id"::TEXT
    AND "binding" ->> 'g1EvaluationId' = "g1_evaluation_id"::TEXT
    AND "binding" ->> 'equipmentConfigurationId' = "equipment_configuration_id"::TEXT
    AND "binding" ->> 'processConfigurationId' = "process_configuration_id"::TEXT
    AND "binding" ->> 'processEnvelopeId' = "process_envelope_id"::TEXT
    AND "binding" ->> 'g2EvaluationId' = "g2_evaluation_id"::TEXT
    AND "binding" ->> 'procedureRevisionId' IS NOT DISTINCT FROM "procedure_revision_id"::TEXT
    AND "binding" ->> 'preparationRecordId' IS NOT DISTINCT FROM "preparation_record_id"::TEXT
    AND "binding" ->> 'personnelRosterRevisionId' IS NOT DISTINCT FROM "personnel_roster_revision_id"::TEXT
    AND "binding" ->> 'conditionsRecordId' IS NOT DISTINCT FROM "conditions_record_id"::TEXT
  )
);

CREATE TABLE "readiness_items" (
  "readiness_item_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "pilot_id" UUID NOT NULL,
  "review_id" UUID NOT NULL,
  "definition_id" UUID NOT NULL,
  "category" "readiness_category" NOT NULL,
  "item_key" VARCHAR(120) NOT NULL,
  "title" VARCHAR(240) NOT NULL,
  "requirement" "process_assurance_evidence_requirement" NOT NULL,
  "owner_seat" "process_assurance_authority_seat_key" NOT NULL,
  "disposition" "readiness_item_disposition" NOT NULL,
  "evidence" JSONB NOT NULL,
  "constraint_rationale" VARCHAR(1000),
  "owner_person_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "readiness_items_pkey" PRIMARY KEY ("readiness_item_id"),
  CONSTRAINT "readiness_items_evidence_check" CHECK (jsonb_typeof("evidence") = 'array'),
  CONSTRAINT "readiness_items_constraint_check" CHECK (
    ("disposition" = 'SATISFIED_WITH_CONSTRAINT' AND "constraint_rationale" IS NOT NULL AND "owner_person_id" IS NOT NULL)
    OR ("disposition" <> 'SATISFIED_WITH_CONSTRAINT' AND "constraint_rationale" IS NULL)
  )
);

CREATE UNIQUE INDEX "readiness_policies_org_id_key" ON "readiness_policies"("organization_id", "readiness_policy_id");
CREATE UNIQUE INDEX "readiness_policies_org_pilot_key_rev_key" ON "readiness_policies"("organization_id", "project_id", "pilot_id", "display_key", "revision");
CREATE INDEX "readiness_policies_org_pilot_state_idx" ON "readiness_policies"("organization_id", "pilot_id", "state");
CREATE UNIQUE INDEX "readiness_definitions_org_id_key" ON "readiness_item_definitions"("organization_id", "readiness_item_definition_id");
CREATE UNIQUE INDEX "readiness_definitions_org_policy_key_key" ON "readiness_item_definitions"("organization_id", "policy_id", "item_key");
CREATE INDEX "readiness_definitions_org_policy_order_idx" ON "readiness_item_definitions"("organization_id", "policy_id", "ordinal");
CREATE UNIQUE INDEX "readiness_reviews_org_id_key" ON "readiness_reviews"("organization_id", "readiness_review_id");
CREATE UNIQUE INDEX "readiness_reviews_org_project_pilot_id_key" ON "readiness_reviews"("organization_id", "project_id", "pilot_id", "readiness_review_id");
CREATE UNIQUE INDEX "readiness_reviews_org_pilot_key_key" ON "readiness_reviews"("organization_id", "pilot_id", "display_key");
CREATE INDEX "readiness_reviews_org_pilot_result_idx" ON "readiness_reviews"("organization_id", "pilot_id", "result", "validity");
CREATE UNIQUE INDEX "readiness_items_org_id_key" ON "readiness_items"("organization_id", "readiness_item_id");
CREATE UNIQUE INDEX "readiness_items_org_review_definition_key" ON "readiness_items"("organization_id", "review_id", "definition_id");
CREATE INDEX "readiness_items_org_review_category_idx" ON "readiness_items"("organization_id", "review_id", "category");
CREATE UNIQUE INDEX "pa_evaluations_one_g3_per_review_key"
  ON "process_assurance_gate_evaluations"("organization_id", "readiness_review_id")
  WHERE "gate" = 'G3' AND "readiness_review_id" IS NOT NULL;
CREATE UNIQUE INDEX "approval_events_one_readiness_seat_key"
  ON "approval_events"("organization_id", "target_id", "target_revision", "seat")
  WHERE "target_type" = 'ReadinessReview' AND "seat" IS NOT NULL;

ALTER TABLE "readiness_policies"
  ADD CONSTRAINT "readiness_policies_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_policies_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_policies_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_policies_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_policies_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "readiness_item_definitions"
  ADD CONSTRAINT "readiness_definitions_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_definitions_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_definitions_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_definitions_org_policy_fkey" FOREIGN KEY ("organization_id", "policy_id") REFERENCES "readiness_policies"("organization_id", "readiness_policy_id") ON DELETE RESTRICT;
ALTER TABLE "readiness_reviews"
  ADD CONSTRAINT "readiness_reviews_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_policy_fkey" FOREIGN KEY ("organization_id", "policy_id") REFERENCES "readiness_policies"("organization_id", "readiness_policy_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_identity_fkey" FOREIGN KEY ("organization_id", "material_identity_id") REFERENCES "process_assurance_material_identities"("organization_id", "process_assurance_material_identity_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_container_fkey" FOREIGN KEY ("organization_id", "container_id") REFERENCES "feedstock_containers"("organization_id", "feedstock_container_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_passport_fkey" FOREIGN KEY ("organization_id", "passport_id") REFERENCES "feedstock_passports"("organization_id", "feedstock_passport_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_g1_fkey" FOREIGN KEY ("organization_id", "g1_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_equipment_fkey" FOREIGN KEY ("organization_id", "equipment_configuration_id") REFERENCES "equipment_configurations"("organization_id", "equipment_configuration_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_process_fkey" FOREIGN KEY ("organization_id", "process_configuration_id") REFERENCES "process_configurations"("organization_id", "process_configuration_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_envelope_fkey" FOREIGN KEY ("organization_id", "process_envelope_id") REFERENCES "process_envelopes"("organization_id", "process_envelope_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_org_g2_fkey" FOREIGN KEY ("organization_id", "g2_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_reviews_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id") REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;
ALTER TABLE "readiness_items"
  ADD CONSTRAINT "readiness_items_org_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_items_org_project_fkey" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_items_org_project_pilot_fkey" FOREIGN KEY ("organization_id", "project_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_items_org_review_fkey" FOREIGN KEY ("organization_id", "review_id") REFERENCES "readiness_reviews"("organization_id", "readiness_review_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_items_org_definition_fkey" FOREIGN KEY ("organization_id", "definition_id") REFERENCES "readiness_item_definitions"("organization_id", "readiness_item_definition_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "readiness_items_owner_fkey" FOREIGN KEY ("organization_id", "owner_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_readiness_fkey" FOREIGN KEY ("organization_id", "readiness_review_id") REFERENCES "readiness_reviews"("organization_id", "readiness_review_id") ON DELETE RESTRICT;
ALTER TABLE "readiness_reviews"
  ADD CONSTRAINT "readiness_reviews_org_eval_fkey" FOREIGN KEY ("organization_id", "gate_evaluation_id") REFERENCES "process_assurance_gate_evaluations"("organization_id", "process_assurance_gate_evaluation_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_readiness_fkey" FOREIGN KEY ("organization_id", "readiness_review_id") REFERENCES "readiness_reviews"("organization_id", "readiness_review_id") ON DELETE RESTRICT;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_readiness_fkey" FOREIGN KEY ("organization_id", "readiness_review_id") REFERENCES "readiness_reviews"("organization_id", "readiness_review_id") ON DELETE RESTRICT;
CREATE UNIQUE INDEX "pa_artifacts_one_readiness_kind_key"
  ON "process_assurance_issued_artifacts"("organization_id", "readiness_review_id", "kind")
  WHERE "readiness_review_id" IS NOT NULL;

CREATE OR REPLACE FUNCTION forgeops_pa_readiness_policy_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'readiness policies cannot be deleted';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."state" <> 'DRAFT' OR NEW."revision" <> 1 OR NEW."validity" <> 'VALID' THEN
      RAISE EXCEPTION 'readiness policy must begin as revision-one DRAFT';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."state" = 'DRAFT' AND NEW."state" = 'FROZEN'
     AND NEW."revision" = OLD."revision" + 1
     AND (to_jsonb(NEW) - 'state' - 'revision' - 'snapshot_sha256' - 'updated_at')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'state' - 'revision' - 'snapshot_sha256' - 'updated_at') THEN
    IF (SELECT COUNT(DISTINCT definition."category")
          FROM "readiness_item_definitions" definition
         WHERE definition."organization_id" = NEW."organization_id"
           AND definition."policy_id" = NEW."readiness_policy_id") <> 7 THEN
      RAISE EXCEPTION 'frozen readiness policy must cover all seven Kirk categories';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."state" = 'FROZEN' AND NEW."state" = 'SUPERSEDED'
     AND NEW."revision" = OLD."revision" + 1
     AND NEW."validity" = 'SUPERSEDED' AND NEW."invalidation_reason" IS NOT NULL
     AND (to_jsonb(NEW) - 'state' - 'revision' - 'validity' - 'invalidation_reason' - 'updated_at')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'state' - 'revision' - 'validity' - 'invalidation_reason' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'frozen readiness policy content is immutable';
END;
$$;
CREATE TRIGGER readiness_policy_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "readiness_policies"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_readiness_policy_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_readiness_definition_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'readiness item definitions are immutable';
  END IF;
  PERFORM 1 FROM "readiness_policies" policy
   WHERE policy."organization_id" = NEW."organization_id"
     AND policy."readiness_policy_id" = NEW."policy_id"
     AND policy."project_id" = NEW."project_id"
     AND policy."pilot_id" = NEW."pilot_id"
     AND policy."state" = 'DRAFT' AND policy."validity" = 'VALID'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'readiness definitions require a current DRAFT policy';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER readiness_definition_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "readiness_item_definitions"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_readiness_definition_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_readiness_item_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  definition RECORD;
  review RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'readiness review items are immutable';
  END IF;
  SELECT * INTO review FROM "readiness_reviews"
   WHERE "organization_id" = NEW."organization_id" AND "readiness_review_id" = NEW."review_id"
     AND "project_id" = NEW."project_id" AND "pilot_id" = NEW."pilot_id"
     AND "gate_evaluation_id" IS NULL AND "validity" = 'VALID'
   FOR KEY SHARE;
  SELECT * INTO definition FROM "readiness_item_definitions"
   WHERE "organization_id" = NEW."organization_id" AND "readiness_item_definition_id" = NEW."definition_id"
     AND "policy_id" = review."policy_id";
  IF NOT FOUND OR definition."category" <> NEW."category"
     OR definition."item_key" <> NEW."item_key"
     OR definition."requirement" <> NEW."requirement"
     OR definition."owner_seat" <> NEW."owner_seat"
     OR (NEW."disposition" = 'SATISFIED_WITH_CONSTRAINT' AND NOT definition."constraint_allowed") THEN
    RAISE EXCEPTION 'readiness item does not match its frozen definition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER readiness_item_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "readiness_items"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_readiness_item_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_verified_readiness_evidence_record(
  p_organization_id UUID,
  p_record_id UUID,
  p_content_sha256 TEXT,
  p_expected_kind TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT p_record_id IS NOT NULL
     AND p_content_sha256 ~ '^[0-9a-f]{64}$'
     AND EXISTS (
       SELECT 1 FROM "evidence_records" record
        WHERE record."organization_id" = p_organization_id
          AND record."evidence_record_id" = p_record_id
          AND record."kind" = p_expected_kind
          AND record."content_hash" = p_content_sha256
     )
     AND COALESCE((
       SELECT verification."outcome" = 'VERIFIED'
         FROM "evidence_verification_events" verification
        WHERE verification."organization_id" = p_organization_id
          AND verification."evidence_object_type" = 'EvidenceRecord'
          AND verification."evidence_object_id" = p_record_id
        ORDER BY verification."verified_at" DESC,
                 verification."created_at" DESC,
                 verification."evidence_verification_event_id" DESC
        LIMIT 1
     ), FALSE);
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_g3_evidence_ref_backed_by_record(
  p_organization_id UUID,
  p_pilot_id UUID,
  p_evidence JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  source_type TEXT;
  source_id UUID;
  source_revision INTEGER;
  content_sha256 TEXT;
BEGIN
  IF jsonb_typeof(p_evidence) <> 'object'
     OR p_evidence ->> 'validity' <> 'VERIFIED'
     OR p_evidence ->> 'evidenceType' = 'ASSUMED'
     OR p_evidence ->> 'pinKind' = 'FIXTURE_ASSUMPTION' THEN
    RETURN FALSE;
  END IF;
  source_type := p_evidence ->> 'sourceRecordType';
  source_id := (p_evidence ->> 'sourceRecordId')::UUID;
  source_revision := (p_evidence ->> 'sourceRevision')::INTEGER;
  content_sha256 := p_evidence ->> 'contentSha256';
  IF source_revision IS NULL OR content_sha256 !~ '^[0-9a-f]{64}$' THEN
    RETURN FALSE;
  END IF;

  CASE source_type
    WHEN 'EvidenceRecord' THEN
      RETURN source_revision = 1 AND forgeops_pa_verified_readiness_evidence_record(
        p_organization_id, source_id, content_sha256, 'CS4_READINESS_ITEM_EVIDENCE'
      );
    WHEN 'FeedstockPassport' THEN
      RETURN EXISTS (
        SELECT 1 FROM "feedstock_passports" record
         WHERE record."organization_id" = p_organization_id
           AND record."pilot_id" = p_pilot_id
           AND record."feedstock_passport_id" = source_id
           AND record."revision" = source_revision
           AND record."snapshot_sha256" = content_sha256
           AND record."validity" = 'VALID'
      );
    WHEN 'EquipmentConfiguration' THEN
      RETURN EXISTS (
        SELECT 1 FROM "equipment_configurations" record
         WHERE record."organization_id" = p_organization_id
           AND record."pilot_id" = p_pilot_id
           AND record."equipment_configuration_id" = source_id
           AND record."revision" = source_revision
           AND record."content_sha256" = content_sha256
           AND record."validity" = 'VALID'
      );
    WHEN 'ProcessConfiguration' THEN
      RETURN EXISTS (
        SELECT 1 FROM "process_configurations" record
         WHERE record."organization_id" = p_organization_id
           AND record."pilot_id" = p_pilot_id
           AND record."process_configuration_id" = source_id
           AND record."revision" = source_revision
           AND record."content_sha256" = content_sha256
           AND record."validity" = 'VALID'
      );
    WHEN 'ProcessEnvelope' THEN
      RETURN EXISTS (
        SELECT 1 FROM "process_envelopes" record
         WHERE record."organization_id" = p_organization_id
           AND record."pilot_id" = p_pilot_id
           AND record."process_envelope_id" = source_id
           AND record."revision" = source_revision
           AND record."snapshot_sha256" = content_sha256
           AND record."validity" = 'VALID'
      );
    WHEN 'GateEvaluation' THEN
      RETURN source_revision = 1 AND EXISTS (
        SELECT 1 FROM "process_assurance_gate_evaluations" record
         WHERE record."organization_id" = p_organization_id
           AND record."pilot_id" = p_pilot_id
           AND record."process_assurance_gate_evaluation_id" = source_id
           AND record."snapshot_sha256" = content_sha256
           AND record."validity" = 'VALID'
      );
    ELSE
      RETURN FALSE;
  END CASE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_g3_pass_backed_by_records(
  p_organization_id UUID,
  p_pilot_id UUID,
  p_review_id UUID,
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
  review_record RECORD;
  policy_record RECORD;
  required_seat_count INTEGER;
  approver_count INTEGER;
  item_count INTEGER;
BEGIN
  IF p_gate <> 'G3' OR p_status NOT IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
    RETURN TRUE;
  END IF;
  IF p_validity <> 'VALID' THEN
    RETURN TRUE;
  END IF;
  IF p_review_id IS NULL OR jsonb_typeof(p_snapshot) <> 'object'
     OR jsonb_typeof(p_result) <> 'object'
     OR jsonb_typeof(p_snapshot -> 'binding') <> 'object'
     OR jsonb_typeof(p_snapshot -> 'items') <> 'array'
     OR jsonb_typeof(p_snapshot -> 'requiredSeats') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot -> 'occupiedSeats') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_snapshot -> 'approvals') IS DISTINCT FROM 'array'
     OR p_snapshot ->> 'gate' IS DISTINCT FROM 'G3'
     OR p_snapshot ->> 'reviewId' IS DISTINCT FROM p_review_id::TEXT
     OR p_result ->> 'gate' IS DISTINCT FROM 'G3'
     OR p_result ->> 'status' IS DISTINCT FROM p_status
     OR p_result ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
     OR p_result -> 'gaps' IS DISTINCT FROM '[]'::JSONB
     OR p_snapshot ->> 'productionReleaseRequested' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'policyCurrent' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'configurationDriftDetected' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'materialBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'equipmentBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'processBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'procedureBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'preparationBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'personnelBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'evidenceBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'conditionsBindingMatches' IS DISTINCT FROM 'true'
     OR p_snapshot ->> 'g1Stale' IS DISTINCT FROM 'false'
     OR p_snapshot ->> 'g2Stale' IS DISTINCT FROM 'false' THEN
    RETURN FALSE;
  END IF;

  SELECT review.* INTO review_record
    FROM "readiness_reviews" review
   WHERE review."organization_id" = p_organization_id
     AND review."pilot_id" = p_pilot_id
     AND review."readiness_review_id" = p_review_id
     AND review."validity" = 'VALID'
     AND review."gate_evaluation_id" IS NULL
     AND review."result" = 'NO_GO'
     AND review."production_release_state" = 'NOT_AUTHORIZED'
     AND review."binding" IS NOT DISTINCT FROM p_snapshot -> 'binding'
     AND review."revision" = (p_snapshot ->> 'reviewRevision')::INTEGER
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  SELECT policy.* INTO policy_record
    FROM "readiness_policies" policy
   WHERE policy."organization_id" = p_organization_id
     AND policy."readiness_policy_id" = review_record."policy_id"
     AND policy."pilot_id" = p_pilot_id
     AND policy."state" = 'FROZEN'
     AND policy."validity" = 'VALID'
     AND policy."source_issue_verified"
     AND policy."revision" = review_record."policy_revision"
     AND policy."readiness_policy_id"::TEXT = p_snapshot ->> 'policyId'
     AND policy."revision" = (p_snapshot ->> 'policyRevision')::INTEGER
     AND policy."snapshot_sha256" = p_snapshot ->> 'policySnapshotSha256'
     AND p_snapshot ->> 'policyState' IS NOT DISTINCT FROM 'FROZEN'
     AND p_snapshot ->> 'policySourceIssueVerified' IS NOT DISTINCT FROM 'true'
   FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = review_record."g1_evaluation_id"
       AND evaluation."container_id" = review_record."container_id"
       AND evaluation."gate" = 'G1' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = review_record."binding" ->> 'g1SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g1Status'
  ) THEN
    RETURN FALSE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = p_organization_id
       AND evaluation."process_assurance_gate_evaluation_id" = review_record."g2_evaluation_id"
       AND evaluation."envelope_id" = review_record."process_envelope_id"
       AND evaluation."gate" = 'G2' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
       AND evaluation."validity" = 'VALID'
       AND evaluation."snapshot_sha256" = review_record."binding" ->> 'g2SnapshotSha256'
       AND evaluation."status" = p_snapshot ->> 'g2Status'
  ) THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "feedstock_passports" passport
      JOIN "feedstock_products" product
        ON product."organization_id" = passport."organization_id"
       AND product."feedstock_product_id" = passport."product_id"
     WHERE passport."organization_id" = p_organization_id
       AND passport."feedstock_passport_id" = review_record."passport_id"
       AND passport."container_id" = review_record."container_id"
       AND product."material_identity_id" = review_record."material_identity_id"
       AND product."material_identity_key" = review_record."material_identity_key"
       AND passport."evaluation_id" = review_record."g1_evaluation_id"
       AND passport."validity" = 'VALID'
  ) OR NOT EXISTS (
    SELECT 1 FROM "equipment_configurations" equipment
     WHERE equipment."organization_id" = p_organization_id
       AND equipment."equipment_configuration_id" = review_record."equipment_configuration_id"
       AND equipment."revision" = (review_record."binding" ->> 'equipmentConfigurationRevision')::INTEGER
       AND equipment."content_sha256" = review_record."binding" ->> 'equipmentConfigurationSha256'
       AND equipment."validity" = 'VALID'
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_configurations" process
     WHERE process."organization_id" = p_organization_id
       AND process."process_configuration_id" = review_record."process_configuration_id"
       AND process."material_identity_id" = review_record."material_identity_id"
       AND process."equipment_configuration_id" = review_record."equipment_configuration_id"
       AND process."revision" = (review_record."binding" ->> 'processConfigurationRevision')::INTEGER
       AND process."content_sha256" = review_record."binding" ->> 'processConfigurationSha256'
       AND process."validity" = 'VALID'
  ) OR NOT EXISTS (
    SELECT 1 FROM "process_envelopes" envelope
     WHERE envelope."organization_id" = p_organization_id
       AND envelope."process_envelope_id" = review_record."process_envelope_id"
       AND envelope."material_identity_id" = review_record."material_identity_id"
       AND envelope."equipment_configuration_id" = review_record."equipment_configuration_id"
       AND envelope."process_configuration_id" = review_record."process_configuration_id"
       AND envelope."revision" = (review_record."binding" ->> 'processEnvelopeRevision')::INTEGER
       AND envelope."snapshot_sha256" = review_record."binding" ->> 'processEnvelopeSha256'
       AND envelope."validity" = 'VALID'
  ) THEN
    RETURN FALSE;
  END IF;

  IF NOT forgeops_pa_verified_readiness_evidence_record(
       p_organization_id,
       review_record."procedure_revision_id",
       review_record."binding" ->> 'procedureSha256',
       'CS4_PROCEDURE_REVISION'
     )
     OR NOT forgeops_pa_verified_readiness_evidence_record(
       p_organization_id,
       review_record."preparation_record_id",
       review_record."binding" ->> 'preparationSha256',
       'CS4_PREPARATION_RECORD'
     )
     OR NOT forgeops_pa_verified_readiness_evidence_record(
       p_organization_id,
       review_record."personnel_roster_revision_id",
       review_record."binding" ->> 'personnelRosterSha256',
       'CS4_PERSONNEL_ROSTER_REVISION'
     )
     OR NOT forgeops_pa_verified_readiness_evidence_record(
       p_organization_id,
       review_record."conditions_record_id",
       review_record."binding" ->> 'conditionsSha256',
       'CS4_CONDITIONS_RECORD'
     ) THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(*) INTO item_count FROM "readiness_items" item
   WHERE item."organization_id" = p_organization_id AND item."review_id" = p_review_id;
  IF item_count = 0
     OR item_count <> jsonb_array_length(p_snapshot -> 'items')
     OR item_count <> (
       SELECT COUNT(DISTINCT snapshot_item ->> 'definitionId')
         FROM jsonb_array_elements(p_snapshot -> 'items') AS snapshot_items(snapshot_item)
     )
     OR (p_status = 'PASS_WITH_CONSTRAINT') <> EXISTS (
       SELECT 1
         FROM jsonb_array_elements(p_snapshot -> 'items') AS snapshot_items(snapshot_item)
        WHERE snapshot_item ->> 'disposition' = 'SATISFIED_WITH_CONSTRAINT'
     )
     OR EXISTS (
       SELECT 1
         FROM "readiness_items" item
         JOIN "readiness_item_definitions" definition
           ON definition."organization_id" = item."organization_id"
          AND definition."readiness_item_definition_id" = item."definition_id"
        WHERE item."organization_id" = p_organization_id
          AND item."review_id" = p_review_id
          AND definition."policy_id" = review_record."policy_id"
          AND NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(p_snapshot -> 'items') AS snapshot_items(snapshot_item)
             WHERE item."definition_id"::TEXT = snapshot_item ->> 'definitionId'
               AND item."category"::TEXT = snapshot_item ->> 'category'
               AND item."item_key" = snapshot_item ->> 'itemKey'
               AND item."requirement"::TEXT = snapshot_item ->> 'requirement'
               AND item."owner_seat"::TEXT = snapshot_item ->> 'ownerSeat'
               AND item."disposition"::TEXT = snapshot_item ->> 'disposition'
               AND item."evidence" IS NOT DISTINCT FROM snapshot_item -> 'evidence'
               AND item."constraint_rationale" IS NOT DISTINCT FROM snapshot_item ->> 'constraintRationale'
               AND item."owner_person_id"::TEXT IS NOT DISTINCT FROM snapshot_item ->> 'ownerPersonId'
               AND definition."allowed_evidence_types" IS NOT DISTINCT FROM snapshot_item -> 'allowedEvidenceTypes'
               AND definition."constraint_allowed" = (snapshot_item ->> 'constraintAllowed')::BOOLEAN
               AND NOT (
                 snapshot_item ->> 'disposition' = 'NOT_SATISFIED'
                 AND snapshot_item ->> 'requirement' = 'REQUIRED'
               )
               AND NOT (
                 snapshot_item ->> 'disposition' = 'NOT_APPLICABLE'
                 AND snapshot_item ->> 'requirement' = 'REQUIRED'
               )
               AND jsonb_typeof(snapshot_item -> 'evidence') = 'array'
               AND NOT (
                 snapshot_item ->> 'disposition' IN ('SATISFIED', 'SATISFIED_WITH_CONSTRAINT')
                 AND jsonb_array_length(snapshot_item -> 'evidence') = 0
               )
               AND NOT EXISTS (
                 SELECT 1
                   FROM jsonb_array_elements(snapshot_item -> 'evidence') AS evidence_items(evidence)
                  WHERE evidence_items.evidence ->> 'validity' <> 'VERIFIED'
                     OR evidence_items.evidence ->> 'evidenceType' = 'ASSUMED'
                     OR evidence_items.evidence ->> 'pinKind' = 'FIXTURE_ASSUMPTION'
                     OR NOT (definition."allowed_evidence_types" ? (evidence_items.evidence ->> 'evidenceType'))
                     OR NOT forgeops_pa_g3_evidence_ref_backed_by_record(
                       p_organization_id, p_pilot_id, evidence_items.evidence
                     )
               )
               AND NOT (
                 snapshot_item ->> 'disposition' = 'SATISFIED_WITH_CONSTRAINT'
                 AND (
                   NOT definition."constraint_allowed"
                   OR snapshot_item ->> 'constraintRationale' IS NULL
                   OR snapshot_item ->> 'ownerPersonId' IS NULL
                 )
               )
          )
     ) THEN
    RETURN FALSE;
  END IF;

  required_seat_count := jsonb_array_length(policy_record."required_seats");
  IF p_snapshot -> 'requiredSeats' IS DISTINCT FROM policy_record."required_seats"
     OR p_snapshot -> 'occupiedSeats' IS DISTINCT FROM policy_record."required_seats"
     OR p_snapshot ->> 'reviewCreatorPersonId' IS DISTINCT FROM review_record."created_by_person_id"::TEXT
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
           OR NOT (policy_record."required_seats" ? (approval_item ->> 'seat'))
           OR NOT EXISTS (
             SELECT 1 FROM "approval_events" approval
              WHERE approval."organization_id" = p_organization_id
                AND approval."target_type" = 'ReadinessReview'
                AND approval."target_id" = p_review_id
                AND approval."target_revision" = review_record."revision"
                AND approval."seat"::TEXT = approval_item ->> 'seat'
                AND approval."actor_person_id"::TEXT = approval_item ->> 'personId'
                AND approval."decision" = 'APPROVE'
                AND approval."actor_session_id" IS NOT NULL
           )
     ) OR EXISTS (
       SELECT 1 FROM "approval_events" approval
        WHERE approval."organization_id" = p_organization_id
          AND approval."target_type" = 'ReadinessReview'
          AND approval."target_id" = p_review_id
          AND approval."target_revision" = review_record."revision"
          AND approval."decision" = 'APPROVE'
          AND approval."seat"::TEXT IN (
            SELECT jsonb_array_elements_text(policy_record."required_seats")
          )
          AND NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(p_snapshot -> 'approvals') AS approval_items(approval_item)
             WHERE approval_item ->> 'seat' = approval."seat"::TEXT
               AND approval_item ->> 'personId' = approval."actor_person_id"::TEXT
               AND approval_item ->> 'decision' = 'APPROVE'
          )
     ) THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(DISTINCT approval."actor_person_id") INTO approver_count
    FROM "approval_events" approval
   WHERE approval."organization_id" = p_organization_id
     AND approval."target_type" = 'ReadinessReview'
     AND approval."target_id" = p_review_id
     AND approval."target_revision" = review_record."revision"
     AND approval."decision" = 'APPROVE'
     AND approval."actor_person_id" <> review_record."created_by_person_id"
     AND approval."actor_session_id" IS NOT NULL
     AND approval."seat"::TEXT IN (SELECT jsonb_array_elements_text(policy_record."required_seats"));
  IF approver_count <> required_seat_count OR EXISTS (
    SELECT seat_value
      FROM jsonb_array_elements_text(policy_record."required_seats") AS required_seats(seat_value)
     WHERE NOT EXISTS (
       SELECT 1 FROM "process_assurance_authority_seats" seat
        JOIN "approval_events" approval
          ON approval."organization_id" = seat."organization_id"
         AND approval."target_type" = 'ReadinessReview'
         AND approval."target_id" = p_review_id
         AND approval."target_revision" = review_record."revision"
         AND approval."seat" = seat."seat"
         AND approval."decision" = 'APPROVE'
         AND approval."actor_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
         AND approval."actor_person_id" <> review_record."created_by_person_id"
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
  ADD CONSTRAINT "pa_evaluations_g3_pass_backed_by_records"
  CHECK (forgeops_pa_g3_pass_backed_by_records(
    "organization_id", "pilot_id", "readiness_review_id", "snapshot", "result", "gate", "status", "validity"
  )) NOT VALID;

CREATE OR REPLACE FUNCTION forgeops_pa_g3_pass_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."gate" = 'G3' AND NEW."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND (
       NEW."validity" <> 'VALID'
       OR NOT forgeops_pa_g3_pass_backed_by_records(
         NEW."organization_id", NEW."pilot_id", NEW."readiness_review_id",
         NEW."snapshot", NEW."result", NEW."gate", NEW."status", NEW."validity"
       )
     ) THEN
    RAISE EXCEPTION 'direct database fabrication of G3 PASS is rejected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_g3_pass_insert_guard
  BEFORE INSERT ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_g3_pass_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_readiness_review_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  evaluation RECORD;
  expected_result "readiness_result";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'readiness reviews cannot be deleted';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."result" <> 'NO_GO' OR NEW."validity" <> 'VALID' OR NEW."revision" <> 1
       OR NEW."gate_evaluation_id" IS NOT NULL OR NEW."production_release_state" <> 'NOT_AUTHORIZED' THEN
      RAISE EXCEPTION 'readiness review must begin as an unevaluated NO_GO snapshot';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."validity" = 'VALID' AND NEW."validity" = 'INVALIDATED'
     AND NEW."result" = 'INVALIDATED' AND NEW."revision" = OLD."revision" + 1
     AND NEW."invalidation_reason" IS NOT NULL AND NEW."invalidated_at" IS NOT NULL
     AND (to_jsonb(NEW) - 'result' - 'validity' - 'revision' - 'invalidation_reason' - 'invalidated_at' - 'updated_at')
         IS NOT DISTINCT FROM (to_jsonb(OLD) - 'result' - 'validity' - 'revision' - 'invalidation_reason' - 'invalidated_at' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  IF OLD."gate_evaluation_id" IS NULL AND NEW."gate_evaluation_id" IS NOT NULL
     AND NEW."revision" = OLD."revision" + 1 AND NEW."validity" = 'VALID' THEN
    SELECT * INTO evaluation FROM "process_assurance_gate_evaluations"
     WHERE "organization_id" = NEW."organization_id"
       AND "process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
       AND "readiness_review_id" = NEW."readiness_review_id"
       AND "gate" = 'G3' AND "validity" = 'VALID';
    expected_result := CASE evaluation."status"
      WHEN 'PASS' THEN 'GO'::"readiness_result"
      WHEN 'PASS_WITH_CONSTRAINT' THEN 'GO_WITH_CONSTRAINT'::"readiness_result"
      ELSE 'NO_GO'::"readiness_result"
    END;
    IF NOT FOUND OR NEW."result" <> expected_result
       OR NEW."snapshot_sha256" <> evaluation."snapshot_sha256"
       OR (to_jsonb(NEW) - 'result' - 'gate_evaluation_id' - 'snapshot_sha256' - 'revision' - 'updated_at')
          IS DISTINCT FROM (to_jsonb(OLD) - 'result' - 'gate_evaluation_id' - 'snapshot_sha256' - 'revision' - 'updated_at') THEN
      RAISE EXCEPTION 'readiness result must replay its exact G3 evaluation';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'readiness review snapshot and result are immutable';
END;
$$;
CREATE TRIGGER readiness_review_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "readiness_reviews"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_readiness_review_guard();

-- Route readiness gaps around the earlier feedstock/CS3 object guards and
-- require every persisted gap to exist in the exact deterministic G3 result.
DROP TRIGGER IF EXISTS pa_gaps_feedstock_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_feedstock_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (
    NEW."case_id" IS NULL AND NEW."transfer_assessment_id" IS NULL
    AND NEW."envelope_id" IS NULL AND NEW."readiness_review_id" IS NULL
  ) EXECUTE FUNCTION forgeops_pa_feedstock_gaps_insert_guard();
DROP TRIGGER IF EXISTS pa_gaps_cs3_insert_guard ON "process_assurance_gaps";
CREATE TRIGGER pa_gaps_cs3_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (
    (NEW."transfer_assessment_id" IS NOT NULL OR NEW."envelope_id" IS NOT NULL)
    AND NEW."readiness_review_id" IS NULL
  ) EXECUTE FUNCTION forgeops_pa_cs3_gaps_insert_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs4_gap_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."readiness_review_id" IS NULL OR NEW."gate_evaluation_id" IS NULL
     OR NEW."origin" <> 'GATE_EVALUATION'
     OR NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NOT NULL OR NEW."container_id" IS NOT NULL
     OR NEW."passport_id" IS NOT NULL OR NEW."transfer_assessment_id" IS NOT NULL
     OR NEW."envelope_id" IS NOT NULL OR NEW."run_id" IS NOT NULL THEN
    RAISE EXCEPTION 'CS4 gap has an invalid readiness binding';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "process_assurance_gate_evaluations" evaluation
     WHERE evaluation."organization_id" = NEW."organization_id"
       AND evaluation."pilot_id" = NEW."pilot_id"
       AND evaluation."readiness_review_id" = NEW."readiness_review_id"
       AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
       AND evaluation."gate" = 'G3'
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
    RAISE EXCEPTION 'CS4 gap must be emitted by its exact G3 evaluation and authenticated actor';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_gaps_cs4_insert_guard
  BEFORE INSERT ON "process_assurance_gaps"
  FOR EACH ROW WHEN (NEW."readiness_review_id" IS NOT NULL)
  EXECUTE FUNCTION forgeops_pa_cs4_gap_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_cs4_gap_ref_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."readiness_review_id" IS DISTINCT FROM OLD."readiness_review_id" THEN
    RAISE EXCEPTION 'CS4 gap lineage is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_gaps_cs4_ref_immutable
  BEFORE UPDATE ON "process_assurance_gaps"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cs4_gap_ref_immutable();

CREATE OR REPLACE FUNCTION forgeops_pa_cs4_artifact_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  content_json JSONB;
  review_record RECORD;
  evaluation_record RECORD;
  envelope_record RECORD;
BEGIN
  BEGIN
    content_json := convert_from(NEW."content", 'UTF8')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'readiness GO artifact content must be UTF-8 JSON';
  END;
  IF content_json IS DISTINCT FROM NEW."input_snapshot"
     OR encode(digest(NEW."content", 'sha256'), 'hex') <> NEW."content_sha256"
     OR encode(digest(convert_to(forgeops_pa_canonical_json_text(NEW."input_snapshot"), 'UTF8'), 'sha256'), 'hex') <> NEW."input_snapshot_sha256"
     OR NEW."generator_version" <> 'forgeops-cs4-readiness-go/1.0.0'
     OR NEW."production_release_label" <> 'PILOT / NOT PRODUCTION RELEASE'
     OR NEW."production_release_state" <> 'NOT_AUTHORIZED'
     OR NEW."input_snapshot" ->> 'generatorVersion' <> NEW."generator_version"
     OR NEW."input_snapshot" ->> 'productionReleaseLabel' <> NEW."production_release_label"
     OR NEW."input_snapshot" ->> 'productionReleaseState' <> NEW."production_release_state"
     OR NEW."input_snapshot" ->> 'aiRole' <> 'NONE'
     OR NEW."readiness_review_id" IS NULL
     OR NEW."case_id" IS NOT NULL OR NEW."disposition_id" IS NOT NULL
     OR NEW."lot_id" IS NOT NULL OR NEW."transfer_assessment_id" IS NOT NULL THEN
    RAISE EXCEPTION 'readiness GO artifact bytes or object shape are invalid';
  END IF;

  SELECT review.* INTO review_record FROM "readiness_reviews" review
   WHERE review."organization_id" = NEW."organization_id"
     AND review."project_id" = NEW."project_id" AND review."pilot_id" = NEW."pilot_id"
     AND review."readiness_review_id" = NEW."readiness_review_id"
     AND review."passport_id" = NEW."passport_id" AND review."container_id" = NEW."container_id"
     AND review."process_envelope_id" = NEW."envelope_id"
     AND review."validity" = 'VALID' AND review."result" IN ('GO', 'GO_WITH_CONSTRAINT')
     AND review."gate_evaluation_id" IS NOT NULL;
  IF NOT FOUND OR NEW."approval_state" <> review_record."result"::TEXT
     OR NEW."input_snapshot" #>> '{review,id}' <> review_record."readiness_review_id"::TEXT
     OR (NEW."input_snapshot" #>> '{review,revision}')::INTEGER <> review_record."revision"
     OR NEW."input_snapshot" #>> '{review,snapshotSha256}' <> review_record."snapshot_sha256"
     OR NEW."input_snapshot" #> '{review,binding}' IS DISTINCT FROM review_record."binding" THEN
    RAISE EXCEPTION 'readiness GO artifact requires the current exact review snapshot';
  END IF;
  SELECT evaluation.* INTO evaluation_record FROM "process_assurance_gate_evaluations" evaluation
   WHERE evaluation."organization_id" = NEW."organization_id"
     AND evaluation."process_assurance_gate_evaluation_id" = review_record."gate_evaluation_id"
     AND evaluation."readiness_review_id" = review_record."readiness_review_id"
     AND evaluation."gate" = 'G3' AND evaluation."status" IN ('PASS', 'PASS_WITH_CONSTRAINT')
     AND evaluation."validity" = 'VALID';
  IF NOT FOUND OR NEW."input_snapshot" #>> '{evaluation,id}' <> evaluation_record."process_assurance_gate_evaluation_id"::TEXT
     OR NEW."input_snapshot" #>> '{evaluation,snapshotSha256}' <> evaluation_record."snapshot_sha256"
     OR NEW."input_snapshot" #> '{evaluation,snapshot}' IS DISTINCT FROM evaluation_record."snapshot"
     OR NEW."input_snapshot" #> '{evaluation,result}' IS DISTINCT FROM evaluation_record."result" THEN
    RAISE EXCEPTION 'readiness GO artifact requires the exact current G3 evaluation';
  END IF;
  SELECT * INTO envelope_record FROM "process_envelopes" envelope
   WHERE envelope."organization_id" = NEW."organization_id"
     AND envelope."process_envelope_id" = review_record."process_envelope_id"
     AND envelope."run_id" IS NOT DISTINCT FROM NEW."run_id" AND envelope."validity" = 'VALID';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'readiness GO artifact requires the current bound process envelope and run';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pa_artifacts_cs4_insert_guard
  BEFORE INSERT ON "process_assurance_issued_artifacts"
  FOR EACH ROW WHEN (NEW."kind" = 'READINESS_GO')
  EXECUTE FUNCTION forgeops_pa_cs4_artifact_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_invalidate_readiness(UUID, UUID, TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "readiness_reviews"
     SET "result" = 'INVALIDATED', "validity" = 'INVALIDATED',
         "invalidation_reason" = $3, "invalidated_at" = CURRENT_TIMESTAMP,
         "revision" = "revision" + 1
   WHERE "organization_id" = $1 AND "readiness_review_id" = $2 AND "validity" = 'VALID';
  UPDATE "process_assurance_gate_evaluations"
     SET "validity" = 'INVALIDATED'
   WHERE "organization_id" = $1 AND "readiness_review_id" = $2
     AND "gate" = 'G3' AND "validity" = 'VALID';
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_evidence_verification_invalidates_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  IF NEW."evidence_object_type" <> 'EvidenceRecord' THEN
    RETURN NEW;
  END IF;
  FOR review_id IN
    SELECT DISTINCT review."readiness_review_id"
      FROM "readiness_reviews" review
     WHERE review."organization_id" = NEW."organization_id"
       AND review."validity" = 'VALID'
       AND (
         review."procedure_revision_id" = NEW."evidence_object_id"
         OR review."preparation_record_id" = NEW."evidence_object_id"
         OR review."personnel_roster_revision_id" = NEW."evidence_object_id"
         OR review."conditions_record_id" = NEW."evidence_object_id"
         OR EXISTS (
           SELECT 1 FROM "readiness_items" item,
             LATERAL jsonb_array_elements(item."evidence") AS evidence_items(evidence)
            WHERE item."organization_id" = review."organization_id"
              AND item."review_id" = review."readiness_review_id"
              AND evidence_items.evidence ->> 'sourceRecordType' = 'EvidenceRecord'
              AND evidence_items.evidence ->> 'sourceRecordId' = NEW."evidence_object_id"::TEXT
         )
       )
  LOOP
    PERFORM forgeops_pa_invalidate_readiness(
      NEW."organization_id",
      review_id,
      'Bound readiness evidence verification changed after G3 evaluation.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER evidence_verification_invalidates_g3
  AFTER INSERT ON "evidence_verification_events"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_evidence_verification_invalidates_g3();

CREATE OR REPLACE FUNCTION forgeops_pa_authority_seat_change_invalidates_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  IF NEW."holder_person_id" IS NOT DISTINCT FROM OLD."holder_person_id"
     AND NEW."deputy_person_id" IS NOT DISTINCT FROM OLD."deputy_person_id" THEN
    RETURN NEW;
  END IF;
  FOR review_id IN
    SELECT review."readiness_review_id"
      FROM "readiness_reviews" review
      JOIN "readiness_policies" policy
        ON policy."organization_id" = review."organization_id"
       AND policy."readiness_policy_id" = review."policy_id"
     WHERE review."organization_id" = NEW."organization_id"
       AND review."pilot_id" = NEW."pilot_id"
       AND review."validity" = 'VALID'
       AND policy."required_seats" ? NEW."seat"::TEXT
  LOOP
    PERFORM forgeops_pa_invalidate_readiness(
      NEW."organization_id",
      review_id,
      'A bound readiness authority-seat assignment changed.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER authority_seat_change_invalidates_g3
  AFTER UPDATE OF "holder_person_id", "deputy_person_id"
  ON "process_assurance_authority_seats"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_authority_seat_change_invalidates_g3();

CREATE OR REPLACE FUNCTION forgeops_pa_policy_change_invalidates_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  IF NEW."revision" IS DISTINCT FROM OLD."revision" OR NEW."snapshot_sha256" IS DISTINCT FROM OLD."snapshot_sha256"
     OR NEW."state" IS DISTINCT FROM OLD."state" OR NEW."validity" IS DISTINCT FROM OLD."validity" THEN
    FOR review_id IN SELECT "readiness_review_id" FROM "readiness_reviews"
      WHERE "organization_id" = NEW."organization_id" AND "policy_id" = NEW."readiness_policy_id" AND "validity" = 'VALID'
    LOOP PERFORM forgeops_pa_invalidate_readiness(NEW."organization_id", review_id, 'Readiness policy revision drifted after G3 evaluation.'); END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER readiness_policy_change_invalidates_g3
  AFTER UPDATE ON "readiness_policies"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_policy_change_invalidates_g3();

CREATE OR REPLACE FUNCTION forgeops_pa_configuration_change_invalidates_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  FOR review_id IN
    SELECT review."readiness_review_id" FROM "readiness_reviews" review
     WHERE review."organization_id" = NEW."organization_id" AND review."validity" = 'VALID'
       AND ((TG_TABLE_NAME = 'equipment_configurations' AND review."equipment_configuration_id" = NEW."equipment_configuration_id")
         OR (TG_TABLE_NAME = 'process_configurations' AND review."process_configuration_id" = NEW."process_configuration_id")
         OR (TG_TABLE_NAME = 'process_envelopes' AND review."process_envelope_id" = NEW."process_envelope_id"))
  LOOP
    PERFORM forgeops_pa_invalidate_readiness(NEW."organization_id", review_id, 'Bound readiness configuration changed after G3 evaluation.');
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER equipment_change_invalidates_g3
  AFTER UPDATE OF "revision", "content_sha256", "validity" ON "equipment_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_configuration_change_invalidates_g3();
CREATE TRIGGER process_change_invalidates_g3
  AFTER UPDATE OF "revision", "content_sha256", "validity" ON "process_configurations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_configuration_change_invalidates_g3();
CREATE TRIGGER envelope_change_invalidates_g3
  AFTER UPDATE OF "revision", "snapshot_sha256", "validity" ON "process_envelopes"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_configuration_change_invalidates_g3();

CREATE OR REPLACE FUNCTION forgeops_pa_passport_change_invalidates_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  IF NEW."validity" IS NOT DISTINCT FROM OLD."validity" THEN
    RETURN NEW;
  END IF;
  FOR review_id IN
    SELECT review."readiness_review_id" FROM "readiness_reviews" review
     WHERE review."organization_id" = NEW."organization_id"
       AND review."passport_id" = NEW."feedstock_passport_id"
       AND review."validity" = 'VALID'
  LOOP
    PERFORM forgeops_pa_invalidate_readiness(
      NEW."organization_id", review_id, 'Bound feedstock passport validity changed after G3 evaluation.'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER passport_change_invalidates_g3
  AFTER UPDATE OF "validity" ON "feedstock_passports"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_passport_change_invalidates_g3();

CREATE OR REPLACE FUNCTION forgeops_pa_upstream_invalidation_cascades_g3()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE review_id UUID;
BEGIN
  IF OLD."validity" = 'VALID' AND NEW."validity" <> 'VALID' AND NEW."gate" IN ('G1', 'G2') THEN
    FOR review_id IN
      SELECT review."readiness_review_id" FROM "readiness_reviews" review
       WHERE review."organization_id" = NEW."organization_id" AND review."validity" = 'VALID'
         AND (review."g1_evaluation_id" = NEW."process_assurance_gate_evaluation_id"
           OR review."g2_evaluation_id" = NEW."process_assurance_gate_evaluation_id")
    LOOP
      PERFORM forgeops_pa_invalidate_readiness(NEW."organization_id", review_id, 'Bound upstream gate became stale.');
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER upstream_invalidation_cascades_g3
  AFTER UPDATE OF "validity" ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_upstream_invalidation_cascades_g3();
