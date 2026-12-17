-- CS1 Application Feasibility (G0): ApplicationCase, FeasibilityDisposition,
-- ProcessAssuranceGap + WorkItem linkage, issued feasibility artifacts,
-- and the minimum ApprovalEvent / evaluation lineage extensions.

CREATE UNIQUE INDEX "pa_pilots_org_project_id_key"
  ON "process_assurance_pilots" ("organization_id", "project_id", "process_assurance_pilot_id");

ALTER TABLE "approval_events"
  ADD COLUMN "seat" "process_assurance_authority_seat_key",
  ADD COLUMN "role_context" VARCHAR(64),
  ADD COLUMN "authentication_context" JSONB;

CREATE UNIQUE INDEX "approval_events_org_target_rev_id_key"
  ON "approval_events" ("organization_id", "target_id", "target_revision", "approval_event_id");
CREATE UNIQUE INDEX "approval_events_cs1_case_revision_decision_key"
  ON "approval_events" ("organization_id", "target_id", "target_revision", "seat")
  WHERE "target_type" = 'ProcessAssuranceApplicationCase';

ALTER TABLE "process_assurance_gate_evaluations"
  ADD COLUMN "case_id" UUID,
  ADD COLUMN "case_revision" INTEGER;

CREATE TYPE "process_assurance_application_criticality" AS ENUM (
  'UNCLASSIFIED',
  'DEVELOPMENT',
  'PRODUCTION_INTENT'
);

CREATE TYPE "process_assurance_application_case_state" AS ENUM (
  'DRAFT',
  'FROZEN',
  'INVALIDATED',
  'SUPERSEDED'
);

CREATE TYPE "process_assurance_feasibility_outcome" AS ENUM (
  'FEASIBLE',
  'DEVELOPMENT_REQUIRED',
  'UNSUPPORTED'
);

CREATE TYPE "process_assurance_record_validity" AS ENUM (
  'VALID',
  'INVALIDATED',
  'SUPERSEDED'
);

CREATE TYPE "process_assurance_gap_origin" AS ENUM (
  'GATE_EVALUATION',
  'HUMAN_COMMAND'
);

CREATE TYPE "process_assurance_gap_state" AS ENUM (
  'OPEN',
  'SUPERSEDED'
);

CREATE TYPE "process_assurance_gap_work_item_link_type" AS ENUM (
  'CLOSURE_ACTION'
);

CREATE TYPE "process_assurance_issued_artifact_kind" AS ENUM (
  'FEASIBILITY_EXPORT'
);

-- The TypeScript boundary hashes recursively key-sorted JSON without
-- presentation whitespace. Reuse the already-installed canonical renderer so
-- PostgreSQL can independently verify every CS1 snapshot digest.
CREATE FUNCTION forgeops_pa_canonical_json_text(value JSONB)
  RETURNS TEXT
  LANGUAGE sql
  IMMUTABLE
  STRICT
  AS $$
    SELECT forgeops_adjudication_canonical_json_text(value);
  $$;

CREATE TABLE "process_assurance_application_cases" (
    "process_assurance_application_case_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "function" VARCHAR(2000) NOT NULL,
    "criticality" "process_assurance_application_criticality" NOT NULL,
    "substrate" VARCHAR(2000) NOT NULL,
    "substrate_condition" VARCHAR(2000) NOT NULL,
    "geometry_access" VARCHAR(2000) NOT NULL,
    "environment" VARCHAR(2000) NOT NULL,
    "required_properties" VARCHAR(2000) NOT NULL,
    "finishing_inspection" VARCHAR(2000) NOT NULL,
    "assumptions" JSONB NOT NULL,
    "analogues" JSONB NOT NULL,
    "requirements_baseline_revision_id" UUID NOT NULL,
    "state" "process_assurance_application_case_state" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "frozen_snapshot" JSONB,
    "frozen_snapshot_sha256" CHAR(64),
    "frozen_at" TIMESTAMPTZ(6),
    "frozen_by_person_id" UUID,
    "frozen_by_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_application_cases_pkey" PRIMARY KEY ("process_assurance_application_case_id")
);

CREATE UNIQUE INDEX "pa_cases_org_id_key"
  ON "process_assurance_application_cases" ("organization_id", "process_assurance_application_case_id");
CREATE UNIQUE INDEX "pa_cases_org_pilot_id_key"
  ON "process_assurance_application_cases" ("organization_id", "pilot_id", "process_assurance_application_case_id");
CREATE UNIQUE INDEX "pa_cases_org_project_pilot_key_key"
  ON "process_assurance_application_cases" ("organization_id", "project_id", "pilot_id", "display_key");
CREATE UNIQUE INDEX "pa_cases_org_project_id_key"
  ON "process_assurance_application_cases" ("organization_id", "project_id", "process_assurance_application_case_id");
CREATE UNIQUE INDEX "pa_cases_org_project_pilot_id_key"
  ON "process_assurance_application_cases" ("organization_id", "project_id", "pilot_id", "process_assurance_application_case_id");
CREATE INDEX "pa_cases_org_project_pilot_state_idx"
  ON "process_assurance_application_cases" ("organization_id", "project_id", "pilot_id", "state");

ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_org_baseline_fkey"
  FOREIGN KEY ("organization_id", "requirements_baseline_revision_id")
  REFERENCES "document_revisions"("organization_id", "document_revision_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_org_frozen_by_fkey"
  FOREIGN KEY ("organization_id", "frozen_by_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_frozen_by_session_fkey"
  FOREIGN KEY ("organization_id", "frozen_by_person_id", "frozen_by_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_revision_positive"
  CHECK ("revision" >= 1);
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_assumptions_array"
  CHECK (jsonb_typeof("assumptions") = 'array');
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_analogues_array"
  CHECK (jsonb_typeof("analogues") = 'array');
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_frozen_hash_format"
  CHECK (
    "frozen_snapshot_sha256" IS NULL
    OR "frozen_snapshot_sha256" ~ '^[0-9a-f]{64}$'
  );
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_frozen_hash_matches"
  CHECK (
    "frozen_snapshot" IS NULL
    OR encode(
      digest(convert_to(forgeops_pa_canonical_json_text("frozen_snapshot"), 'UTF8'), 'sha256'),
      'hex'
    ) = "frozen_snapshot_sha256"
  );
ALTER TABLE "process_assurance_application_cases"
  ADD CONSTRAINT "pa_cases_frozen_snapshot_pair"
  CHECK (
    (
      "state" = 'DRAFT'
      AND "frozen_snapshot" IS NULL
      AND "frozen_snapshot_sha256" IS NULL
      AND "frozen_at" IS NULL
      AND "frozen_by_person_id" IS NULL
      AND "frozen_by_session_id" IS NULL
    )
    OR (
      "state" IN ('FROZEN', 'INVALIDATED', 'SUPERSEDED')
      AND "frozen_snapshot" IS NOT NULL
      AND "frozen_snapshot_sha256" IS NOT NULL
      AND "frozen_at" IS NOT NULL
      AND "frozen_by_person_id" IS NOT NULL
      AND "frozen_by_session_id" IS NOT NULL
    )
  );

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_pilot_case_fkey"
  FOREIGN KEY ("organization_id", "pilot_id", "case_id")
  REFERENCES "process_assurance_application_cases"("organization_id", "pilot_id", "process_assurance_application_case_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "pa_evaluations_org_pilot_case_id_key"
  ON "process_assurance_gate_evaluations" ("organization_id", "pilot_id", "case_id", "process_assurance_gate_evaluation_id");
CREATE UNIQUE INDEX "pa_evaluations_org_pilot_case_rev_id_key"
  ON "process_assurance_gate_evaluations" ("organization_id", "pilot_id", "case_id", "case_revision", "process_assurance_gate_evaluation_id");

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_case_revision_pair"
  CHECK (
    ("case_id" IS NULL AND "case_revision" IS NULL)
    OR ("case_id" IS NOT NULL AND "case_revision" IS NOT NULL AND "case_revision" >= 1)
  );

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_snapshot_hash_matches"
  CHECK (
    encode(
      digest(convert_to(forgeops_pa_canonical_json_text("snapshot"), 'UTF8'), 'sha256'),
      'hex'
    ) = "snapshot_sha256"
  ) NOT VALID;

CREATE FUNCTION forgeops_pa_expected_g0_result(snapshot JSONB)
  RETURNS JSONB
  LANGUAGE plpgsql
  IMMUTABLE
  STRICT
  AS $$
DECLARE
  gaps JSONB := '[]'::JSONB;
BEGIN
  IF snapshot ->> 'criticality' = 'UNCLASSIFIED' THEN
    RETURN jsonb_build_object(
      'gate', 'G0',
      'status', 'PROHIBITED',
      'ruleIds', '[]'::JSONB,
      'gaps', jsonb_build_array(jsonb_build_object(
        'domain', NULL,
        'code', 'DEFAULT_DENY',
        'message', 'Unclassified criticality fails closed.'
      )),
      'productionReleaseState', 'NOT_AUTHORIZED'
    );
  END IF;

  IF snapshot -> 'intakeComplete' IS DISTINCT FROM 'true'::JSONB THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'INTAKE_INCOMPLETE',
      'message', 'Application intake is incomplete.'
    ));
  END IF;

  IF snapshot -> 'requirementsBaselinePresent' IS DISTINCT FROM 'true'::JSONB
     OR snapshot -> 'baselineFrozen' IS DISTINCT FROM 'true'::JSONB
     OR snapshot -> 'baselineReleased' IS DISTINCT FROM 'true'::JSONB THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'MISSING_BASELINE',
      'message', 'A frozen released requirements baseline is required before G0 can pass.'
    ));
  END IF;

  IF snapshot -> 'analoguesRecorded' IS DISTINCT FROM 'true'::JSONB THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'ANALOGUES_MISSING',
      'message', 'G0 requires explicit analogue records; analogue is not inferred.'
    ));
  END IF;

  IF snapshot ->> 'requestedDisposition' = 'FEASIBLE'
     AND snapshot -> 'technicalApproverPresent' IS DISTINCT FROM 'true'::JSONB THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'MISSING_APPROVER',
      'message', 'FEASIBLE requires a named technical approver.'
    ));
  END IF;

  IF snapshot ->> 'requestedDisposition' = 'FEASIBLE'
     AND snapshot ->> 'governingSpecRevision' = 'ISSUE_UNVERIFIED' THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'ISSUE_UNVERIFIED',
      'message', 'FEASIBLE cannot rest on an unverified governing specification issue.'
    ));
  END IF;

  IF snapshot ->> 'requestedDisposition' = 'FEASIBLE'
     AND EXISTS (
       SELECT 1
         FROM jsonb_array_elements(snapshot -> 'citedFixtureAssumptions') AS assumption
        WHERE assumption ->> 'verificationState' = 'UNVERIFIED'
     ) THEN
    gaps := gaps || jsonb_build_array(jsonb_build_object(
      'domain', NULL,
      'code', 'FIXTURE_ASSUMPTION_NOT_EVIDENCE',
      'message', 'FEASIBLE cannot rest on unverified fixture assumptions.'
    ));
  END IF;

  RETURN jsonb_build_object(
    'gate', 'G0',
    'status', CASE WHEN jsonb_array_length(gaps) = 0 THEN 'PASS' ELSE 'FAIL' END,
    'ruleIds', '[]'::JSONB,
    'gaps', gaps,
    'productionReleaseState', 'NOT_AUTHORIZED'
  );
END;
$$;

CREATE FUNCTION forgeops_pa_g0_pass_payload_is_well_formed(
  snapshot JSONB,
  result JSONB,
  gate_value TEXT,
  status_value TEXT,
  case_id UUID,
  case_revision INTEGER
)
  RETURNS BOOLEAN
  LANGUAGE plpgsql
  IMMUTABLE
  AS $$
BEGIN
  IF gate_value <> 'G0' THEN
    RETURN TRUE;
  END IF;

  IF case_id IS NULL OR case_revision IS NULL OR case_revision < 1
     OR jsonb_typeof(snapshot) IS DISTINCT FROM 'object'
     OR snapshot ->> 'gate' IS DISTINCT FROM 'G0'
     OR COALESCE(snapshot ->> 'criticality', '') NOT IN ('UNCLASSIFIED', 'DEVELOPMENT', 'PRODUCTION_INTENT')
     OR COALESCE(snapshot ->> 'requestedDisposition', '') NOT IN ('NONE', 'FEASIBLE', 'DEVELOPMENT_REQUIRED', 'UNSUPPORTED')
     OR jsonb_typeof(snapshot -> 'citedFixtureAssumptions') IS DISTINCT FROM 'array'
     OR jsonb_typeof(result) IS DISTINCT FROM 'object'
     OR result ->> 'gate' IS DISTINCT FROM 'G0'
     OR result ->> 'status' IS DISTINCT FROM status_value
     OR result ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
     OR jsonb_typeof(result -> 'ruleIds') IS DISTINCT FROM 'array'
     OR jsonb_typeof(result -> 'gaps') IS DISTINCT FROM 'array'
     OR result IS DISTINCT FROM forgeops_pa_expected_g0_result(snapshot) THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$$;

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_g0_payload_well_formed"
  CHECK (
    forgeops_pa_g0_pass_payload_is_well_formed(
      "snapshot", "result", "gate", "status", "case_id", "case_revision"
    )
  ) NOT VALID;

CREATE FUNCTION forgeops_pa_g0_evaluation_insert_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  application_case RECORD;
  expected_identity_key TEXT;
  expected_designation TEXT;
  expected_spec_revision TEXT;
  expected_intake_complete BOOLEAN;
  expected_analogues_recorded BOOLEAN;
  expected_technical_approver BOOLEAN;
  expected_baseline_released BOOLEAN;
  expected_assumptions JSONB;
BEGIN
  IF NEW."gate" <> 'G0' THEN
    RETURN NEW;
  END IF;

  SELECT c.*, pilot."data_classification", baseline."document_id",
         baseline."released_at" AS baseline_released_at
    INTO application_case
    FROM "process_assurance_application_cases" c
    JOIN "process_assurance_pilots" pilot
      ON pilot."organization_id" = c."organization_id"
     AND pilot."process_assurance_pilot_id" = c."pilot_id"
    JOIN "document_revisions" baseline
      ON baseline."organization_id" = c."organization_id"
     AND baseline."document_revision_id" = c."requirements_baseline_revision_id"
   WHERE c."organization_id" = NEW."organization_id"
     AND c."pilot_id" = NEW."pilot_id"
     AND c."process_assurance_application_case_id" = NEW."case_id"
     AND c."revision" = NEW."case_revision"
     AND c."state" = 'FROZEN'
     AND baseline."state" = 'RELEASED'
   FOR KEY SHARE OF c, pilot, baseline;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'G0 evaluation requires the current frozen case and released baseline';
  END IF;

  SELECT identity_snapshot.value ->> 'materialIdentityKey',
         identity_snapshot.value ->> 'designation',
         identity_snapshot.value ->> 'governingSpecRevision'
    INTO expected_identity_key, expected_designation, expected_spec_revision
    FROM jsonb_array_elements(
           application_case."frozen_snapshot" -> 'analogueIdentitySnapshots'
         ) WITH ORDINALITY AS identity_snapshot(value, position)
   WHERE identity_snapshot.value ->> 'role' = 'REFERENCE'
   ORDER BY identity_snapshot.position
   LIMIT 1;

  expected_identity_key := COALESCE(expected_identity_key, 'unspecified-identity');
  expected_designation := COALESCE(expected_designation, 'TBD');
  expected_spec_revision := COALESCE(expected_spec_revision, 'ISSUE_UNVERIFIED');

  expected_intake_complete :=
    BTRIM(application_case."function") <> ''
    AND UPPER(BTRIM(application_case."function")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."substrate") <> ''
    AND UPPER(BTRIM(application_case."substrate")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."substrate_condition") <> ''
    AND UPPER(BTRIM(application_case."substrate_condition")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."geometry_access") <> ''
    AND UPPER(BTRIM(application_case."geometry_access")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."environment") <> ''
    AND UPPER(BTRIM(application_case."environment")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."required_properties") <> ''
    AND UPPER(BTRIM(application_case."required_properties")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED')
    AND BTRIM(application_case."finishing_inspection") <> ''
    AND UPPER(BTRIM(application_case."finishing_inspection")) NOT IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED');

  expected_analogues_recorded :=
    jsonb_typeof(application_case."frozen_snapshot" -> 'analogueIdentitySnapshots') = 'array'
    AND jsonb_array_length(application_case."frozen_snapshot" -> 'analogueIdentitySnapshots') =
        jsonb_array_length(application_case."analogues")
    AND EXISTS (
      SELECT 1
        FROM jsonb_array_elements(
               application_case."frozen_snapshot" -> 'analogueIdentitySnapshots'
             ) AS identity_snapshot(value)
       WHERE identity_snapshot.value ->> 'role' = 'REFERENCE'
    )
    AND NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(
               application_case."frozen_snapshot" -> 'analogueIdentitySnapshots'
             ) AS identity_snapshot(value)
       WHERE NULLIF(BTRIM(identity_snapshot.value ->> 'materialIdentityKey'), '') IS NULL
          OR UPPER(COALESCE(NULLIF(BTRIM(identity_snapshot.value ->> 'designation'), ''), 'UNKNOWN'))
             IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED')
          OR UPPER(COALESCE(NULLIF(BTRIM(identity_snapshot.value ->> 'governingSpecRevision'), ''), 'UNKNOWN'))
             IN ('TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED')
    );

  SELECT EXISTS (
    SELECT 1
      FROM "process_assurance_authority_seats" seat
     WHERE seat."organization_id" = NEW."organization_id"
       AND seat."pilot_id" = NEW."pilot_id"
       AND seat."seat" = 'TECHNICAL'
       AND NEW."evaluator_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
  ) INTO expected_technical_approver;

  SELECT NOT EXISTS (
    SELECT 1
      FROM "document_revisions" newer
     WHERE newer."organization_id" = NEW."organization_id"
       AND newer."document_id" = application_case."document_id"
       AND newer."state" = 'RELEASED'
       AND newer."document_revision_id" <> application_case."requirements_baseline_revision_id"
       AND (
         application_case."baseline_released_at" IS NULL
         OR newer."released_at" > application_case."baseline_released_at"
       )
  ) INTO expected_baseline_released;

  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object(
               'key', assumption.value ->> 'key',
               'verificationState', assumption.value ->> 'verificationState'
             ) ORDER BY assumption.position
           ),
           '[]'::JSONB
         )
    INTO expected_assumptions
    FROM jsonb_array_elements(application_case."assumptions") WITH ORDINALITY AS assumption(value, position);

  IF NEW."snapshot" ->> 'targetMaterialIdentityKey' IS DISTINCT FROM expected_identity_key
     OR NEW."snapshot" ->> 'evidenceMaterialIdentityKey' IS DISTINCT FROM expected_identity_key
     OR NEW."snapshot" ->> 'designation' IS DISTINCT FROM expected_designation
     OR NEW."snapshot" ->> 'governingSpecRevision' IS DISTINCT FROM expected_spec_revision
     OR NEW."snapshot" ->> 'criticality' IS DISTINCT FROM application_case."criticality"::TEXT
     OR NEW."snapshot" ->> 'dataClassification' IS DISTINCT FROM application_case."data_classification"::TEXT
     OR NEW."snapshot" -> 'isCandidate' IS DISTINCT FROM 'null'::JSONB
     OR NEW."snapshot" -> 'isNewProduct' IS DISTINCT FROM 'null'::JSONB
     OR NEW."snapshot" -> 'intendedEvidenceUse' IS DISTINCT FROM 'null'::JSONB
     OR NEW."snapshot" -> 'supplierManufacturingChange' IS DISTINCT FROM 'null'::JSONB
     OR NEW."snapshot" -> 'invokedRequirements' IS DISTINCT FROM '[]'::JSONB
     OR NEW."snapshot" -> 'evidence' IS DISTINCT FROM '[]'::JSONB
     OR NEW."snapshot" -> 'requirementsBaselinePresent' IS DISTINCT FROM 'true'::JSONB
     OR NEW."snapshot" -> 'baselineFrozen' IS DISTINCT FROM 'true'::JSONB
     OR NEW."snapshot" -> 'baselineReleased' IS DISTINCT FROM to_jsonb(expected_baseline_released)
     OR NEW."snapshot" -> 'technicalApproverPresent' IS DISTINCT FROM to_jsonb(expected_technical_approver)
     OR NEW."snapshot" -> 'intakeComplete' IS DISTINCT FROM to_jsonb(expected_intake_complete)
     OR NEW."snapshot" -> 'analoguesRecorded' IS DISTINCT FROM to_jsonb(expected_analogues_recorded)
     OR NEW."snapshot" -> 'citedFixtureAssumptions' IS DISTINCT FROM expected_assumptions THEN
    RAISE EXCEPTION 'G0 snapshot does not match the current frozen application case';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER pa_g0_evaluation_insert_guard
  BEFORE INSERT ON "process_assurance_gate_evaluations"
  FOR EACH ROW EXECUTE FUNCTION forgeops_pa_g0_evaluation_insert_guard();

CREATE INDEX "pa_evaluations_case_idx"
  ON "process_assurance_gate_evaluations" ("organization_id", "case_id", "created_at");

CREATE TABLE "process_assurance_feasibility_dispositions" (
    "process_assurance_feasibility_disposition_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "case_revision" INTEGER NOT NULL,
    "outcome" "process_assurance_feasibility_outcome" NOT NULL,
    "analogue_links" JSONB NOT NULL,
    "claims" JSONB NOT NULL,
    "limits" JSONB NOT NULL,
    "validity" "process_assurance_record_validity" NOT NULL DEFAULT 'VALID',
    "invalidation_triggers" JSONB NOT NULL,
    "invalidation_reason" VARCHAR(500),
    "invalidated_at" TIMESTAMPTZ(6),
    "gate_evaluation_id" UUID NOT NULL,
    "technical_approval_event_id" UUID,
    "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_feasibility_dispositions_pkey" PRIMARY KEY ("process_assurance_feasibility_disposition_id")
);

CREATE UNIQUE INDEX "pa_dispositions_org_id_key"
  ON "process_assurance_feasibility_dispositions" ("organization_id", "process_assurance_feasibility_disposition_id");
CREATE UNIQUE INDEX "pa_dispositions_org_project_pilot_case_id_key"
  ON "process_assurance_feasibility_dispositions" ("organization_id", "project_id", "pilot_id", "case_id", "process_assurance_feasibility_disposition_id");
CREATE UNIQUE INDEX "pa_dispositions_one_case_revision_key"
  ON "process_assurance_feasibility_dispositions" ("organization_id", "case_id", "case_revision");
CREATE INDEX "pa_dispositions_case_idx"
  ON "process_assurance_feasibility_dispositions" ("organization_id", "case_id", "created_at");

ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_project_pilot_case_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id", "case_id")
  REFERENCES "process_assurance_application_cases"("organization_id", "project_id", "pilot_id", "process_assurance_application_case_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_pilot_case_rev_eval_fkey"
  FOREIGN KEY ("organization_id", "pilot_id", "case_id", "case_revision", "gate_evaluation_id")
  REFERENCES "process_assurance_gate_evaluations"("organization_id", "pilot_id", "case_id", "case_revision", "process_assurance_gate_evaluation_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_creator_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_creator_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_org_case_rev_approval_fkey"
  FOREIGN KEY ("organization_id", "case_id", "case_revision", "technical_approval_event_id")
  REFERENCES "approval_events"("organization_id", "target_id", "target_revision", "approval_event_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_claims_array"
  CHECK (jsonb_typeof("claims") = 'array');
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_limits_array"
  CHECK (jsonb_typeof("limits") = 'array');
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_analogues_array"
  CHECK (jsonb_typeof("analogue_links") = 'array');
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_triggers_array"
  CHECK (jsonb_typeof("invalidation_triggers") = 'array');
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_case_revision_positive"
  CHECK ("case_revision" >= 1);
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_approval_shape"
  CHECK (
    ("outcome" = 'FEASIBLE' AND "technical_approval_event_id" IS NOT NULL)
    OR ("outcome" <> 'FEASIBLE' AND "technical_approval_event_id" IS NULL)
  );
ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_invalidation_shape"
  CHECK (
    ("validity" = 'VALID' AND "invalidation_reason" IS NULL AND "invalidated_at" IS NULL)
    OR ("validity" <> 'VALID' AND "invalidation_reason" IS NOT NULL AND "invalidated_at" IS NOT NULL)
  );

CREATE FUNCTION forgeops_pa_disposition_claims_limits_well_formed(claims JSONB, limits JSONB)
  RETURNS BOOLEAN
  LANGUAGE sql
  IMMUTABLE
  STRICT
  AS $$
    SELECT
      jsonb_typeof(claims) = 'array'
      AND jsonb_typeof(limits) = 'array'
      AND NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(claims) AS claim
         WHERE jsonb_typeof(claim) IS DISTINCT FROM 'object'
            OR claim -> 'inferred' IS DISTINCT FROM 'false'::jsonb
            OR NULLIF(BTRIM(claim ->> 'statement'), '') IS NULL
            OR NULLIF(BTRIM(claim ->> 'basis'), '') IS NULL
      )
      AND NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(limits) AS item
         WHERE jsonb_typeof(item) IS DISTINCT FROM 'object'
            OR item -> 'inferred' IS DISTINCT FROM 'false'::jsonb
            OR NULLIF(BTRIM(item ->> 'name'), '') IS NULL
            OR ((item ->> 'value') IS NULL) <> ((item ->> 'unit') IS NULL)
            OR ((item ->> 'value') IS NOT NULL AND NULLIF(BTRIM(item ->> 'source'), '') IS NULL)
      );
  $$;

ALTER TABLE "process_assurance_feasibility_dispositions"
  ADD CONSTRAINT "pa_dispositions_claims_limits_well_formed"
  CHECK (forgeops_pa_disposition_claims_limits_well_formed("claims", "limits"));

CREATE TABLE "process_assurance_gaps" (
    "process_assurance_gap_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "disposition_id" UUID,
    "gate_evaluation_id" UUID,
    "origin" "process_assurance_gap_origin" NOT NULL,
    "domain" VARCHAR(80),
    "code" VARCHAR(80) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "owner_seat" "process_assurance_authority_seat_key" NOT NULL,
    "owner_person_id" UUID,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID NOT NULL,
    "state" "process_assurance_gap_state" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_gaps_pkey" PRIMARY KEY ("process_assurance_gap_id")
);

CREATE UNIQUE INDEX "pa_gaps_org_id_key"
  ON "process_assurance_gaps" ("organization_id", "process_assurance_gap_id");
CREATE UNIQUE INDEX "pa_gaps_org_project_id_key"
  ON "process_assurance_gaps" ("organization_id", "project_id", "process_assurance_gap_id");
CREATE INDEX "pa_gaps_case_state_idx"
  ON "process_assurance_gaps" ("organization_id", "case_id", "state");
CREATE UNIQUE INDEX "pa_gaps_one_open_gate_code_key"
  ON "process_assurance_gaps" ("organization_id", "case_id", "origin", "code")
  WHERE "state" = 'OPEN' AND "origin" = 'GATE_EVALUATION';

ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_project_pilot_case_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id", "case_id")
  REFERENCES "process_assurance_application_cases"("organization_id", "project_id", "pilot_id", "process_assurance_application_case_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_project_pilot_case_disposition_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id", "case_id", "disposition_id")
  REFERENCES "process_assurance_feasibility_dispositions"("organization_id", "project_id", "pilot_id", "case_id", "process_assurance_feasibility_disposition_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_pilot_case_eval_fkey"
  FOREIGN KEY ("organization_id", "pilot_id", "case_id", "gate_evaluation_id")
  REFERENCES "process_assurance_gate_evaluations"("organization_id", "pilot_id", "case_id", "process_assurance_gate_evaluation_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_owner_fkey"
  FOREIGN KEY ("organization_id", "owner_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_org_creator_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_creator_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_gaps"
  ADD CONSTRAINT "pa_gaps_origin_shape"
  CHECK (
    ("origin" = 'GATE_EVALUATION' AND "gate_evaluation_id" IS NOT NULL)
    OR ("origin" = 'HUMAN_COMMAND' AND "gate_evaluation_id" IS NULL)
  );

CREATE TABLE "process_assurance_gap_work_items" (
    "process_assurance_gap_work_item_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "gap_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "link_type" "process_assurance_gap_work_item_link_type" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_gap_work_items_pkey" PRIMARY KEY ("process_assurance_gap_work_item_id")
);

CREATE UNIQUE INDEX "pa_gap_work_items_link_key"
  ON "process_assurance_gap_work_items" ("organization_id", "gap_id", "work_item_id", "link_type");
CREATE UNIQUE INDEX "pa_gap_work_items_org_id_key"
  ON "process_assurance_gap_work_items" ("organization_id", "process_assurance_gap_work_item_id");
CREATE INDEX "pa_gap_work_items_work_item_idx"
  ON "process_assurance_gap_work_items" ("organization_id", "project_id", "work_item_id");

ALTER TABLE "process_assurance_gap_work_items"
  ADD CONSTRAINT "pa_gap_work_items_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gap_work_items"
  ADD CONSTRAINT "pa_gap_work_items_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gap_work_items"
  ADD CONSTRAINT "pa_gap_work_items_org_project_gap_fkey"
  FOREIGN KEY ("organization_id", "project_id", "gap_id")
  REFERENCES "process_assurance_gaps"("organization_id", "project_id", "process_assurance_gap_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gap_work_items"
  ADD CONSTRAINT "pa_gap_work_items_org_project_work_item_fkey"
  FOREIGN KEY ("organization_id", "project_id", "work_item_id")
  REFERENCES "work_items"("organization_id", "project_id", "work_item_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "process_assurance_issued_artifacts" (
    "process_assurance_issued_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "disposition_id" UUID NOT NULL,
    "kind" "process_assurance_issued_artifact_kind" NOT NULL,
    "generator_version" VARCHAR(80) NOT NULL,
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "input_snapshot" JSONB NOT NULL,
    "input_snapshot_sha256" CHAR(64) NOT NULL,
    "approval_state" VARCHAR(80) NOT NULL,
    "data_classification" "process_assurance_data_classification" NOT NULL,
    "production_release_label" VARCHAR(80) NOT NULL,
    "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_issued_artifacts_pkey" PRIMARY KEY ("process_assurance_issued_artifact_id")
);

CREATE UNIQUE INDEX "pa_artifacts_org_id_key"
  ON "process_assurance_issued_artifacts" ("organization_id", "process_assurance_issued_artifact_id");
CREATE INDEX "pa_artifacts_case_idx"
  ON "process_assurance_issued_artifacts" ("organization_id", "case_id", "created_at");

ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_project_pilot_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id")
  REFERENCES "process_assurance_pilots"("organization_id", "project_id", "process_assurance_pilot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_project_case_fkey"
  FOREIGN KEY ("organization_id", "project_id", "case_id")
  REFERENCES "process_assurance_application_cases"("organization_id", "project_id", "process_assurance_application_case_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_org_project_pilot_case_disposition_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id", "case_id", "disposition_id")
  REFERENCES "process_assurance_feasibility_dispositions"("organization_id", "project_id", "pilot_id", "case_id", "process_assurance_feasibility_disposition_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_sha256_format"
  CHECK (
    "content_sha256" ~ '^[0-9a-f]{64}$'
    AND "input_snapshot_sha256" ~ '^[0-9a-f]{64}$'
  );
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_content_hash_matches"
  CHECK (encode(digest("content", 'sha256'), 'hex') = "content_sha256");
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_snapshot_hash_matches"
  CHECK (
    encode(
      digest(convert_to(forgeops_pa_canonical_json_text("input_snapshot"), 'UTF8'), 'sha256'),
      'hex'
    ) = "input_snapshot_sha256"
  );
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_not_authorized"
  CHECK ("production_release_state" = 'NOT_AUTHORIZED');
ALTER TABLE "process_assurance_issued_artifacts"
  ADD CONSTRAINT "pa_artifacts_pilot_label"
  CHECK ("production_release_label" = 'PILOT / NOT PRODUCTION RELEASE');

CREATE OR REPLACE FUNCTION forgeops_pa_approval_event_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_owner UUID;
    matrix_state "process_assurance_matrix_state";
    matrix_review_revision INTEGER;
    case_state "process_assurance_application_case_state";
    case_revision INTEGER;
BEGIN
    IF NEW."target_type" NOT IN (
        'ProcessAssuranceApplicabilityMatrix',
        'ProcessAssuranceApplicationCase'
    ) THEN
        RETURN NEW;
    END IF;

    IF NEW."actor_session_id" IS NULL THEN
        RAISE EXCEPTION 'Process-assurance approval requires an authenticated actor session';
    END IF;

    PERFORM 1
      FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."actor_person_id"
       AND session."auth_session_id" = NEW."actor_session_id"
       AND session."revoked_at" IS NULL
       AND session."expires_at" > CURRENT_TIMESTAMP;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Process-assurance approval requires a current authenticated actor session';
    END IF;

    IF NEW."target_type" = 'ProcessAssuranceApplicabilityMatrix' THEN
        SELECT matrix."owner_person_id", matrix."state", matrix."review_revision"
          INTO matrix_owner, matrix_state, matrix_review_revision
          FROM "process_assurance_applicability_matrices" matrix
         WHERE matrix."organization_id" = NEW."organization_id"
           AND matrix."process_assurance_applicability_matrix_id" = NEW."target_id"
         FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'CS0 approval target matrix is unavailable';
        END IF;
        IF matrix_state NOT IN ('DRAFT', 'IN_REVIEW') THEN
            RAISE EXCEPTION 'CS0 approvals require a draft or in-review matrix';
        END IF;
        IF NEW."target_revision" <> matrix_review_revision THEN
            RAISE EXCEPTION 'CS0 approval must cite the matrix current review revision';
        END IF;
        IF NEW."actor_person_id" = matrix_owner THEN
            RAISE EXCEPTION 'CS0 matrix owner cannot approve their own matrix';
        END IF;
        RETURN NEW;
    END IF;

    SELECT application_case."state", application_case."revision"
      INTO case_state, case_revision
      FROM "process_assurance_application_cases" application_case
     WHERE application_case."organization_id" = NEW."organization_id"
       AND application_case."process_assurance_application_case_id" = NEW."target_id"
     FOR UPDATE;

    IF NOT FOUND OR case_state <> 'FROZEN' OR case_revision <> NEW."target_revision" THEN
        RAISE EXCEPTION 'CS1 approval must cite the current frozen application-case revision';
    END IF;
    IF NEW."seat" IS DISTINCT FROM 'TECHNICAL'::"process_assurance_authority_seat_key" THEN
        RAISE EXCEPTION 'CS1 application-case approval requires the TECHNICAL seat';
    END IF;
    IF NULLIF(BTRIM(NEW."role_context"), '') IS NULL
       OR jsonb_typeof(NEW."authentication_context") IS DISTINCT FROM 'object'
       OR NEW."authentication_context" -> 'authenticated' IS DISTINCT FROM 'true'::jsonb
       OR NEW."authentication_context" ->> 'sessionId' IS DISTINCT FROM NEW."actor_session_id"::TEXT
       OR COALESCE(NEW."authentication_context" ->> 'dispositionPayloadSha256', '')
          !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'CS1 application-case approval requires explicit role and authentication context';
    END IF;

    PERFORM 1
      FROM "role_assignments" assignment
      JOIN "roles" role
        ON role."organization_id" = assignment."organization_id"
       AND role."role_id" = assignment."role_id"
     WHERE assignment."organization_id" = NEW."organization_id"
       AND assignment."person_id" = NEW."actor_person_id"
       AND role."active" = TRUE
       AND role."key" = NEW."role_context"
       AND role."key" IN ('ENGINEER', 'QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER')
     FOR KEY SHARE OF assignment, role;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CS1 approval role context is not a current authorized assignment';
    END IF;

    PERFORM 1
      FROM "process_assurance_authority_seats" seat
     WHERE seat."organization_id" = NEW."organization_id"
       AND seat."pilot_id" = (
         SELECT application_case."pilot_id"
           FROM "process_assurance_application_cases" application_case
          WHERE application_case."organization_id" = NEW."organization_id"
            AND application_case."process_assurance_application_case_id" = NEW."target_id"
       )
       AND seat."seat" = 'TECHNICAL'
       AND NEW."actor_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
     FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CS1 approval requires the current named TECHNICAL holder or deputy';
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_pa_cases_insert_draft_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."state" <> 'DRAFT' THEN
        RAISE EXCEPTION 'Application case must be created as DRAFT';
    END IF;
    IF NEW."revision" <> 1 THEN
        RAISE EXCEPTION 'Application case must be created at revision 1';
    END IF;
    IF NEW."frozen_snapshot" IS NOT NULL OR NEW."frozen_snapshot_sha256" IS NOT NULL
       OR NEW."frozen_at" IS NOT NULL OR NEW."frozen_by_person_id" IS NOT NULL
       OR NEW."frozen_by_session_id" IS NOT NULL THEN
        RAISE EXCEPTION 'Application case cannot be created already frozen';
    END IF;
    PERFORM 1
      FROM "document_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."document_revision_id" = NEW."requirements_baseline_revision_id"
       AND revision."state" = 'RELEASED'
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application case requires a released requirements baseline';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_cases_insert_draft_only
    BEFORE INSERT ON "process_assurance_application_cases"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cases_insert_draft_only();

CREATE FUNCTION forgeops_pa_cases_frozen_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."process_assurance_application_case_id" IS DISTINCT FROM OLD."process_assurance_application_case_id"
       OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
       OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
        RAISE EXCEPTION 'Application case identity is immutable';
    END IF;

    IF OLD."state" = 'DRAFT' THEN
        IF NEW."state" NOT IN ('DRAFT', 'FROZEN') OR NEW."revision" <> OLD."revision" + 1 THEN
            RAISE EXCEPTION 'Draft application-case updates require one revision increment';
        END IF;
        PERFORM 1
          FROM "document_revisions" revision
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."document_revision_id" = NEW."requirements_baseline_revision_id"
           AND revision."state" = 'RELEASED'
         FOR KEY SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Application case requires a released requirements baseline';
        END IF;

        IF NEW."state" = 'FROZEN' THEN
            IF NEW."frozen_snapshot" ->> 'caseId' IS DISTINCT FROM NEW."process_assurance_application_case_id"::TEXT
               OR NEW."frozen_snapshot" ->> 'organizationId' IS DISTINCT FROM NEW."organization_id"::TEXT
               OR NEW."frozen_snapshot" ->> 'projectId' IS DISTINCT FROM NEW."project_id"::TEXT
               OR NEW."frozen_snapshot" ->> 'pilotId' IS DISTINCT FROM NEW."pilot_id"::TEXT
               OR (NEW."frozen_snapshot" ->> 'revision')::INTEGER IS DISTINCT FROM NEW."revision"
               OR NEW."frozen_snapshot" ->> 'displayKey' IS DISTINCT FROM NEW."display_key"
               OR NEW."frozen_snapshot" ->> 'function' IS DISTINCT FROM NEW."function"
               OR NEW."frozen_snapshot" ->> 'criticality' IS DISTINCT FROM NEW."criticality"::TEXT
               OR NEW."frozen_snapshot" ->> 'substrate' IS DISTINCT FROM NEW."substrate"
               OR NEW."frozen_snapshot" ->> 'substrateCondition' IS DISTINCT FROM NEW."substrate_condition"
               OR NEW."frozen_snapshot" ->> 'geometryAccess' IS DISTINCT FROM NEW."geometry_access"
               OR NEW."frozen_snapshot" ->> 'environment' IS DISTINCT FROM NEW."environment"
               OR NEW."frozen_snapshot" ->> 'requiredProperties' IS DISTINCT FROM NEW."required_properties"
               OR NEW."frozen_snapshot" ->> 'finishingInspection' IS DISTINCT FROM NEW."finishing_inspection"
               OR NEW."frozen_snapshot" -> 'assumptions' IS DISTINCT FROM NEW."assumptions"
               OR NEW."frozen_snapshot" -> 'analogues' IS DISTINCT FROM NEW."analogues"
               OR NEW."frozen_snapshot" -> 'analogueIdentitySnapshots' IS DISTINCT FROM (
                    SELECT COALESCE(
                      jsonb_agg(
                        jsonb_build_object(
                          'materialIdentityKey', analogue.value ->> 'materialIdentityKey',
                          'role', analogue.value ->> 'role',
                          'designation', identity."designation",
                          'governingSpecRevision', identity."governing_spec_revision"
                        ) ORDER BY analogue.position
                      ),
                      '[]'::JSONB
                    )
                      FROM jsonb_array_elements(NEW."analogues") WITH ORDINALITY AS analogue(value, position)
                      LEFT JOIN "process_assurance_material_identities" identity
                        ON identity."organization_id" = NEW."organization_id"
                       AND identity."identity_key" = analogue.value ->> 'materialIdentityKey'
               )
               OR NEW."frozen_snapshot" ->> 'requirementsBaselineRevisionId' IS DISTINCT FROM NEW."requirements_baseline_revision_id"::TEXT
               OR NEW."frozen_snapshot" ->> 'dataClassification' IS DISTINCT FROM (
                    SELECT pilot."data_classification"::TEXT
                      FROM "process_assurance_pilots" pilot
                     WHERE pilot."organization_id" = NEW."organization_id"
                       AND pilot."project_id" = NEW."project_id"
                       AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
               )
               OR (SELECT COUNT(*) FROM jsonb_object_keys(NEW."frozen_snapshot")) <> 19 THEN
                RAISE EXCEPTION 'Frozen application-case snapshot identity or revision is invalid';
            END IF;
            PERFORM 1
              FROM "auth_sessions" session
             WHERE session."organization_id" = NEW."organization_id"
               AND session."person_id" = NEW."frozen_by_person_id"
               AND session."auth_session_id" = NEW."frozen_by_session_id"
               AND session."revoked_at" IS NULL
               AND session."expires_at" > CURRENT_TIMESTAMP;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Freezing an application case requires a current authenticated session';
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    IF OLD."state" IN ('FROZEN', 'INVALIDATED', 'SUPERSEDED') THEN
        IF NEW."frozen_snapshot" IS DISTINCT FROM OLD."frozen_snapshot"
           OR NEW."frozen_snapshot_sha256" IS DISTINCT FROM OLD."frozen_snapshot_sha256"
           OR NEW."frozen_at" IS DISTINCT FROM OLD."frozen_at"
           OR NEW."frozen_by_person_id" IS DISTINCT FROM OLD."frozen_by_person_id"
           OR NEW."frozen_by_session_id" IS DISTINCT FROM OLD."frozen_by_session_id"
           OR NEW."revision" IS DISTINCT FROM OLD."revision"
           OR NEW."function" IS DISTINCT FROM OLD."function"
           OR NEW."criticality" IS DISTINCT FROM OLD."criticality"
           OR NEW."substrate" IS DISTINCT FROM OLD."substrate"
           OR NEW."substrate_condition" IS DISTINCT FROM OLD."substrate_condition"
           OR NEW."geometry_access" IS DISTINCT FROM OLD."geometry_access"
           OR NEW."environment" IS DISTINCT FROM OLD."environment"
           OR NEW."required_properties" IS DISTINCT FROM OLD."required_properties"
           OR NEW."finishing_inspection" IS DISTINCT FROM OLD."finishing_inspection"
           OR NEW."assumptions" IS DISTINCT FROM OLD."assumptions"
           OR NEW."analogues" IS DISTINCT FROM OLD."analogues"
           OR NEW."requirements_baseline_revision_id" IS DISTINCT FROM OLD."requirements_baseline_revision_id"
           OR NEW."display_key" IS DISTINCT FROM OLD."display_key"
           THEN
            RAISE EXCEPTION 'Frozen application case intake is immutable';
        END IF;
        IF (OLD."state" = 'FROZEN' AND NEW."state" NOT IN ('FROZEN', 'INVALIDATED', 'SUPERSEDED'))
           OR (OLD."state" <> 'FROZEN' AND NEW."state" IS DISTINCT FROM OLD."state") THEN
            RAISE EXCEPTION 'Application-case terminal state transition is invalid';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_cases_frozen_immutable
    BEFORE UPDATE ON "process_assurance_application_cases"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cases_frozen_immutable();

CREATE FUNCTION forgeops_pa_cases_no_delete()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'process_assurance_application_cases preserve decision lineage';
END;
$$;

CREATE TRIGGER pa_cases_no_delete
    BEFORE DELETE ON "process_assurance_application_cases"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_cases_no_delete();

CREATE TRIGGER pa_cases_no_truncate
    BEFORE TRUNCATE ON "process_assurance_application_cases"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_cases_no_delete();

CREATE FUNCTION forgeops_pa_dispositions_no_delete()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'process_assurance_feasibility_dispositions is append-only except validity';
END;
$$;

CREATE TRIGGER pa_dispositions_no_delete
    BEFORE DELETE ON "process_assurance_feasibility_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_dispositions_no_delete();

CREATE TRIGGER pa_dispositions_no_truncate
    BEFORE TRUNCATE ON "process_assurance_feasibility_dispositions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_dispositions_no_delete();

CREATE FUNCTION forgeops_pa_dispositions_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    application_case RECORD;
    evaluation RECORD;
    approval RECORD;
BEGIN
    SELECT c."state", c."revision", c."requirements_baseline_revision_id"
      INTO application_case
      FROM "process_assurance_application_cases" c
     WHERE c."organization_id" = NEW."organization_id"
       AND c."project_id" = NEW."project_id"
       AND c."pilot_id" = NEW."pilot_id"
       AND c."process_assurance_application_case_id" = NEW."case_id"
     FOR UPDATE;

    IF NOT FOUND OR application_case."state" <> 'FROZEN'
       OR application_case."revision" <> NEW."case_revision" THEN
        RAISE EXCEPTION 'Disposition requires the current frozen application-case revision';
    END IF;

    PERFORM 1
      FROM "process_assurance_feasibility_dispositions" existing
     WHERE existing."organization_id" = NEW."organization_id"
       AND existing."case_id" = NEW."case_id"
       AND existing."case_revision" = NEW."case_revision";
    IF FOUND THEN
        RAISE EXCEPTION 'Only one disposition is permitted per frozen application-case revision';
    END IF;

    PERFORM 1
      FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."created_by_person_id"
       AND session."auth_session_id" = NEW."created_session_id"
       AND session."revoked_at" IS NULL
       AND session."expires_at" > CURRENT_TIMESTAMP;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Disposition requires a current authenticated creator session';
    END IF;

    PERFORM 1
      FROM "document_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."document_revision_id" = application_case."requirements_baseline_revision_id"
       AND revision."state" = 'RELEASED'
       AND NOT EXISTS (
         SELECT 1
           FROM "document_revisions" newer
          WHERE newer."organization_id" = revision."organization_id"
            AND newer."document_id" = revision."document_id"
            AND newer."state" = 'RELEASED'
            AND newer."document_revision_id" <> revision."document_revision_id"
            AND (
              revision."released_at" IS NULL
              OR newer."released_at" > revision."released_at"
            )
       )
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Disposition requires the current released requirements baseline';
    END IF;

    SELECT e."gate", e."status", e."snapshot", e."snapshot_sha256", e."result"
      INTO evaluation
      FROM "process_assurance_gate_evaluations" e
     WHERE e."organization_id" = NEW."organization_id"
       AND e."pilot_id" = NEW."pilot_id"
       AND e."case_id" = NEW."case_id"
       AND e."case_revision" = NEW."case_revision"
       AND e."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
     FOR KEY SHARE;

    IF NOT FOUND OR evaluation."gate" <> 'G0'
       OR evaluation."snapshot" ->> 'requestedDisposition' IS DISTINCT FROM NEW."outcome"::TEXT THEN
        RAISE EXCEPTION 'Disposition requires a matching G0 evaluation for the requested outcome';
    END IF;

    IF NEW."outcome" = 'FEASIBLE' THEN
        IF evaluation."status" <> 'PASS' THEN
            RAISE EXCEPTION 'FEASIBLE requires a passing G0 evaluation';
        END IF;

        SELECT a."actor_person_id", a."actor_session_id", a."seat", a."decision",
               a."target_type", a."authentication_context"
          INTO approval
          FROM "approval_events" a
         WHERE a."organization_id" = NEW."organization_id"
           AND a."approval_event_id" = NEW."technical_approval_event_id"
           AND a."target_id" = NEW."case_id"
           AND a."target_revision" = NEW."case_revision"
         FOR KEY SHARE;

        IF NOT FOUND OR approval."target_type" <> 'ProcessAssuranceApplicationCase'
           OR approval."seat" IS DISTINCT FROM 'TECHNICAL'::"process_assurance_authority_seat_key"
           OR approval."decision" <> 'APPROVE'
           OR approval."actor_person_id" <> NEW."created_by_person_id"
           OR approval."actor_session_id" <> NEW."created_session_id"
           OR approval."authentication_context" -> 'authenticated' IS DISTINCT FROM 'true'::jsonb
           OR approval."authentication_context" ->> 'dispositionPayloadSha256' IS DISTINCT FROM encode(
                digest(
                  convert_to(
                    forgeops_pa_canonical_json_text(
                      jsonb_build_object(
                        'caseId', NEW."case_id"::TEXT,
                        'caseRevision', NEW."case_revision",
                        'outcome', NEW."outcome"::TEXT,
                        'analogueLinks', NEW."analogue_links",
                        'claims', NEW."claims",
                        'limits', NEW."limits",
                        'invalidationTriggers', NEW."invalidation_triggers",
                        'gateEvaluationId', NEW."gate_evaluation_id"::TEXT
                      )
                    ),
                    'UTF8'
                  ),
                  'sha256'
                ),
                'hex'
              ) THEN
            RAISE EXCEPTION 'FEASIBLE requires the creator current authenticated TECHNICAL approval';
        END IF;

        PERFORM 1
          FROM "process_assurance_authority_seats" seat
         WHERE seat."organization_id" = NEW."organization_id"
           AND seat."pilot_id" = NEW."pilot_id"
           AND seat."seat" = 'TECHNICAL'
           AND NEW."created_by_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
         FOR KEY SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'FEASIBLE requires the current named TECHNICAL holder or deputy';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_dispositions_insert_guard
    BEFORE INSERT ON "process_assurance_feasibility_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_dispositions_insert_guard();

CREATE FUNCTION forgeops_pa_dispositions_validity_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."process_assurance_feasibility_disposition_id" IS DISTINCT FROM OLD."process_assurance_feasibility_disposition_id"
       OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
       OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id"
       OR NEW."outcome" IS DISTINCT FROM OLD."outcome"
       OR NEW."analogue_links" IS DISTINCT FROM OLD."analogue_links"
       OR NEW."claims" IS DISTINCT FROM OLD."claims"
       OR NEW."limits" IS DISTINCT FROM OLD."limits"
       OR NEW."invalidation_triggers" IS DISTINCT FROM OLD."invalidation_triggers"
       OR NEW."case_id" IS DISTINCT FROM OLD."case_id"
       OR NEW."case_revision" IS DISTINCT FROM OLD."case_revision"
       OR NEW."gate_evaluation_id" IS DISTINCT FROM OLD."gate_evaluation_id"
       OR NEW."technical_approval_event_id" IS DISTINCT FROM OLD."technical_approval_event_id"
       OR NEW."production_release_state" IS DISTINCT FROM OLD."production_release_state"
       OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
       OR NEW."created_session_id" IS DISTINCT FROM OLD."created_session_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
        RAISE EXCEPTION 'Feasibility disposition content is immutable';
    END IF;
    IF OLD."validity" <> 'VALID' AND (
        NEW."validity" IS DISTINCT FROM OLD."validity"
        OR NEW."invalidation_reason" IS DISTINCT FROM OLD."invalidation_reason"
        OR NEW."invalidated_at" IS DISTINCT FROM OLD."invalidated_at"
    ) THEN
        RAISE EXCEPTION 'Invalidated or superseded dispositions cannot change validity';
    END IF;
    IF OLD."validity" = 'VALID' AND NEW."validity" = 'VALID'
       AND (
         NEW."invalidation_reason" IS DISTINCT FROM OLD."invalidation_reason"
         OR NEW."invalidated_at" IS DISTINCT FROM OLD."invalidated_at"
       ) THEN
        RAISE EXCEPTION 'A valid disposition cannot carry invalidation metadata';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_dispositions_validity_only
    BEFORE UPDATE ON "process_assurance_feasibility_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_dispositions_validity_only();

CREATE FUNCTION forgeops_pa_gaps_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM 1
      FROM "process_assurance_application_cases" application_case
     WHERE application_case."organization_id" = NEW."organization_id"
       AND application_case."project_id" = NEW."project_id"
       AND application_case."pilot_id" = NEW."pilot_id"
       AND application_case."process_assurance_application_case_id" = NEW."case_id"
       AND application_case."state" = 'FROZEN'
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Process-assurance gap requires a frozen application case';
    END IF;

    PERFORM 1
      FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."created_by_person_id"
       AND session."auth_session_id" = NEW."created_session_id"
       AND session."revoked_at" IS NULL
       AND session."expires_at" > CURRENT_TIMESTAMP;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Process-assurance gap requires a current authenticated creator session';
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
            RAISE EXCEPTION 'Process-assurance gap owner must hold its named authority seat';
        END IF;
    END IF;

    IF NEW."origin" = 'GATE_EVALUATION' THEN
        PERFORM 1
          FROM "process_assurance_gate_evaluations" evaluation
         WHERE evaluation."organization_id" = NEW."organization_id"
           AND evaluation."pilot_id" = NEW."pilot_id"
           AND evaluation."case_id" = NEW."case_id"
           AND evaluation."process_assurance_gate_evaluation_id" = NEW."gate_evaluation_id"
           AND EXISTS (
             SELECT 1
               FROM jsonb_array_elements(evaluation."result" -> 'gaps') AS gap
              WHERE gap ->> 'code' = NEW."code"
                AND gap ->> 'message' = NEW."message"
           )
         FOR KEY SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Gate-created gap must be emitted by its deterministic evaluation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_insert_guard
    BEFORE INSERT ON "process_assurance_gaps"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_gaps_insert_guard();

CREATE FUNCTION forgeops_pa_gaps_append_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'process_assurance_gaps is append-only';
    END IF;
    IF NEW."process_assurance_gap_id" IS DISTINCT FROM OLD."process_assurance_gap_id"
       OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
       OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id"
       OR NEW."code" IS DISTINCT FROM OLD."code"
       OR NEW."message" IS DISTINCT FROM OLD."message"
       OR NEW."origin" IS DISTINCT FROM OLD."origin"
       OR NEW."case_id" IS DISTINCT FROM OLD."case_id"
       OR NEW."disposition_id" IS DISTINCT FROM OLD."disposition_id"
       OR NEW."gate_evaluation_id" IS DISTINCT FROM OLD."gate_evaluation_id"
       OR NEW."domain" IS DISTINCT FROM OLD."domain"
       OR NEW."owner_seat" IS DISTINCT FROM OLD."owner_seat"
       OR NEW."owner_person_id" IS DISTINCT FROM OLD."owner_person_id"
       OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
       OR NEW."created_session_id" IS DISTINCT FROM OLD."created_session_id"
       OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
        RAISE EXCEPTION 'Process-assurance gap content is immutable';
    END IF;
    IF (OLD."state" = 'OPEN' AND NEW."state" NOT IN ('OPEN', 'SUPERSEDED'))
       OR (OLD."state" = 'SUPERSEDED' AND NEW."state" <> 'SUPERSEDED') THEN
        RAISE EXCEPTION 'Process-assurance gap state transition is invalid';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_gaps_append_only
    BEFORE UPDATE OR DELETE ON "process_assurance_gaps"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_gaps_append_only();

CREATE TRIGGER pa_gaps_append_only_truncate
    BEFORE TRUNCATE ON "process_assurance_gaps"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_gaps_append_only();

CREATE FUNCTION forgeops_pa_gap_work_items_append_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'process_assurance_gap_work_items is append-only';
END;
$$;

CREATE TRIGGER pa_gap_work_items_append_only
    BEFORE UPDATE OR DELETE ON "process_assurance_gap_work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_gap_work_items_append_only();

CREATE TRIGGER pa_gap_work_items_append_only_truncate
    BEFORE TRUNCATE ON "process_assurance_gap_work_items"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_gap_work_items_append_only();

CREATE FUNCTION forgeops_pa_artifacts_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    disposition RECORD;
    application_case RECORD;
    evaluation RECORD;
    content_json JSONB;
BEGIN
    SELECT d."outcome", d."validity", d."case_revision",
           d."technical_approval_event_id", d."gate_evaluation_id",
           d."analogue_links", d."claims", d."limits"
      INTO disposition
      FROM "process_assurance_feasibility_dispositions" d
     WHERE d."organization_id" = NEW."organization_id"
       AND d."project_id" = NEW."project_id"
       AND d."pilot_id" = NEW."pilot_id"
       AND d."case_id" = NEW."case_id"
       AND d."process_assurance_feasibility_disposition_id" = NEW."disposition_id"
     FOR KEY SHARE;

    IF NOT FOUND OR disposition."validity" <> 'VALID' THEN
        RAISE EXCEPTION 'Issued artifact requires a current valid disposition';
    END IF;

    SELECT c."state", c."revision", c."requirements_baseline_revision_id",
           c."frozen_snapshot_sha256"
      INTO application_case
      FROM "process_assurance_application_cases" c
     WHERE c."organization_id" = NEW."organization_id"
       AND c."project_id" = NEW."project_id"
       AND c."pilot_id" = NEW."pilot_id"
       AND c."process_assurance_application_case_id" = NEW."case_id"
     FOR KEY SHARE;

    IF NOT FOUND OR application_case."state" <> 'FROZEN'
       OR application_case."revision" <> disposition."case_revision" THEN
        RAISE EXCEPTION 'Issued artifact requires the current frozen application-case revision';
    END IF;

    SELECT e."snapshot_sha256", e."result"
      INTO evaluation
      FROM "process_assurance_gate_evaluations" e
     WHERE e."organization_id" = NEW."organization_id"
       AND e."pilot_id" = NEW."pilot_id"
       AND e."case_id" = NEW."case_id"
       AND e."case_revision" = disposition."case_revision"
       AND e."process_assurance_gate_evaluation_id" = disposition."gate_evaluation_id"
       AND e."gate" = 'G0'
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Issued artifact requires its immutable G0 evaluation';
    END IF;

    PERFORM 1
      FROM "document_revisions" baseline
     WHERE baseline."organization_id" = NEW."organization_id"
       AND baseline."document_revision_id" = application_case."requirements_baseline_revision_id"
       AND baseline."state" = 'RELEASED'
       AND NOT EXISTS (
         SELECT 1
           FROM "document_revisions" newer
          WHERE newer."organization_id" = baseline."organization_id"
            AND newer."document_id" = baseline."document_id"
            AND newer."state" = 'RELEASED'
            AND newer."document_revision_id" <> baseline."document_revision_id"
            AND (baseline."released_at" IS NULL OR newer."released_at" > baseline."released_at")
       )
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Issued artifact requires the current released requirements baseline';
    END IF;

    IF disposition."outcome" = 'FEASIBLE' THEN
        IF disposition."technical_approval_event_id" IS NULL
           OR NEW."approval_state" <> 'TECHNICAL_APPROVED' THEN
            RAISE EXCEPTION 'FEASIBLE artifact requires TECHNICAL approval';
        END IF;
        PERFORM 1
          FROM "approval_events" approval
          JOIN "process_assurance_authority_seats" seat
            ON seat."organization_id" = approval."organization_id"
           AND seat."pilot_id" = NEW."pilot_id"
           AND seat."seat" = 'TECHNICAL'
           AND approval."actor_person_id" IN (seat."holder_person_id", seat."deputy_person_id")
         WHERE approval."organization_id" = NEW."organization_id"
           AND approval."approval_event_id" = disposition."technical_approval_event_id"
           AND approval."target_type" = 'ProcessAssuranceApplicationCase'
           AND approval."target_id" = NEW."case_id"
           AND approval."target_revision" = disposition."case_revision"
           AND approval."decision" = 'APPROVE'
         FOR KEY SHARE OF approval, seat;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'FEASIBLE artifact requires a current named TECHNICAL approval';
        END IF;
    ELSIF NEW."approval_state" <> 'PRELIMINARY_NO_TECHNICAL_APPROVAL' THEN
        RAISE EXCEPTION 'Preliminary feasibility artifact cannot imply technical approval';
    END IF;

    BEGIN
        content_json := convert_from(NEW."content", 'UTF8')::JSONB;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Issued feasibility artifact content must be UTF-8 JSON';
    END;

    IF content_json ->> 'label' IS DISTINCT FROM 'PILOT / NOT PRODUCTION RELEASE'
       OR content_json ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
       OR content_json ->> 'generatorVersion' IS DISTINCT FROM NEW."generator_version"
       OR content_json ->> 'caseId' IS DISTINCT FROM NEW."case_id"::TEXT
       OR (content_json ->> 'caseRevision')::INTEGER IS DISTINCT FROM disposition."case_revision"
       OR content_json ->> 'frozenSnapshotSha256' IS DISTINCT FROM application_case."frozen_snapshot_sha256"
       OR content_json ->> 'dispositionId' IS DISTINCT FROM NEW."disposition_id"::TEXT
       OR content_json ->> 'outcome' IS DISTINCT FROM disposition."outcome"::TEXT
       OR content_json ->> 'validity' IS DISTINCT FROM disposition."validity"::TEXT
       OR content_json ->> 'requirementsBaselineRevisionId' IS DISTINCT FROM application_case."requirements_baseline_revision_id"::TEXT
       OR content_json -> 'analogues' IS DISTINCT FROM disposition."analogue_links"
       OR content_json -> 'claims' IS DISTINCT FROM disposition."claims"
       OR content_json -> 'limits' IS DISTINCT FROM disposition."limits"
       OR content_json ->> 'approvalState' IS DISTINCT FROM NEW."approval_state"
       OR content_json ->> 'dataClassification' IS DISTINCT FROM NEW."data_classification"::TEXT
       OR content_json ->> 'inputSnapshotSha256' IS DISTINCT FROM NEW."input_snapshot_sha256" THEN
        RAISE EXCEPTION 'Issued feasibility artifact content does not match its governed record';
    END IF;

    IF NEW."input_snapshot" ->> 'aiRole' IS DISTINCT FROM 'NONE'
       OR NEW."input_snapshot" ->> 'productionReleaseLabel' IS DISTINCT FROM 'PILOT / NOT PRODUCTION RELEASE'
       OR NEW."input_snapshot" #>> '{case,id}' IS DISTINCT FROM NEW."case_id"::TEXT
       OR NEW."input_snapshot" #>> '{case,projectId}' IS DISTINCT FROM NEW."project_id"::TEXT
       OR NEW."input_snapshot" #>> '{case,pilotId}' IS DISTINCT FROM NEW."pilot_id"::TEXT
       OR (NEW."input_snapshot" #>> '{case,revision}')::INTEGER IS DISTINCT FROM disposition."case_revision"
       OR NEW."input_snapshot" #>> '{case,frozenSnapshotSha256}' IS DISTINCT FROM application_case."frozen_snapshot_sha256"
       OR NEW."input_snapshot" #>> '{case,requirementsBaselineRevisionId}' IS DISTINCT FROM application_case."requirements_baseline_revision_id"::TEXT
       OR NEW."input_snapshot" #>> '{disposition,id}' IS DISTINCT FROM NEW."disposition_id"::TEXT
       OR NEW."input_snapshot" #>> '{disposition,outcome}' IS DISTINCT FROM disposition."outcome"::TEXT
       OR NEW."input_snapshot" #>> '{disposition,gateEvaluationId}' IS DISTINCT FROM disposition."gate_evaluation_id"::TEXT
       OR NEW."input_snapshot" #>> '{evaluation,id}' IS DISTINCT FROM disposition."gate_evaluation_id"::TEXT
       OR NEW."input_snapshot" #>> '{evaluation,snapshotSha256}' IS DISTINCT FROM evaluation."snapshot_sha256"
       OR NEW."input_snapshot" #> '{evaluation,result}' IS DISTINCT FROM evaluation."result" THEN
        RAISE EXCEPTION 'Issued feasibility artifact input snapshot does not match its decision lineage';
    END IF;

    PERFORM 1
      FROM "process_assurance_pilots" pilot
     WHERE pilot."organization_id" = NEW."organization_id"
       AND pilot."project_id" = NEW."project_id"
       AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
       AND pilot."data_classification" = NEW."data_classification"
     FOR KEY SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Issued feasibility artifact classification must match its pilot';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_artifacts_insert_guard
    BEFORE INSERT ON "process_assurance_issued_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_artifacts_insert_guard();

CREATE FUNCTION forgeops_pa_artifacts_append_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'process_assurance_issued_artifacts is append-only';
END;
$$;

CREATE TRIGGER pa_artifacts_append_only
    BEFORE UPDATE OR DELETE ON "process_assurance_issued_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_artifacts_append_only();

CREATE TRIGGER pa_artifacts_append_only_truncate
    BEFORE TRUNCATE ON "process_assurance_issued_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_artifacts_append_only();
