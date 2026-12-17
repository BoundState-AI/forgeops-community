-- MES4A execution control (MEX-06..11, excluding MEX-10E).
--
-- This migration composes the released MES3 traveler, existing Person/AuthSession,
-- generic ApprovalEvent, and ActivityEvent authorities. The records remain
-- synthetic/read-only and no ERP or process-controller write path is added.

CREATE TYPE "mes_operation_state" AS ENUM (
  'PLANNED', 'READY', 'IN_PROGRESS', 'HELD', 'STOPPED', 'SKIPPED', 'COMPLETE'
);
CREATE TYPE "mes_execution_capture_mode" AS ENUM ('ONLINE', 'OFFLINE');
CREATE TYPE "mes_execution_override_kind" AS ENUM ('NONE', 'BREAK_GLASS');
CREATE TYPE "mes_process_value_role" AS ENUM (
  'COMMANDED_SETPOINT', 'MEASURED_ACTUAL', 'CALCULATED', 'SIMULATED',
  'MODEL_FIT', 'CITED_SECONDARY'
);
CREATE TYPE "mes_process_capture_source" AS ENUM (
  'OPERATOR_ENTERED', 'PROCESS_CONTROLLER', 'CALCULATED', 'UNKNOWN'
);
CREATE TYPE "mes_process_capture_status" AS ENUM ('COMPLETE', 'INCOMPLETE', 'REFUSED');

ALTER TABLE "traveler_revision_operations"
  ADD COLUMN "execution_contract_json" JSONB;

ALTER TABLE "traveler_revision_operations"
  ADD CONSTRAINT "traveler_revision_operations_execution_contract_check"
  CHECK (
    "execution_contract_json" IS NULL
    OR jsonb_typeof("execution_contract_json") = 'object'
  );

CREATE OR REPLACE FUNCTION mes3_revision_content_digest(
  revision_organization_id UUID,
  revision_row_id UUID,
  baseline_row_id UUID
) RETURNS TEXT LANGUAGE sql STABLE STRICT AS $$
  SELECT encode(
    digest(
      convert_to(
        forgeops_pa_canonical_json_text(
          jsonb_build_object(
            'processBaselineId', baseline_row_id,
            'operations', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'sequence', operation."sequence",
                  'operationKind', operation."operation_kind",
                  'displayId', operation."display_id",
                  'instructionDocumentId', operation."instruction_document_id",
                  'instructionRevisionId', operation."instruction_revision_id",
                  'mandatory', operation."mandatory",
                  'predecessorSequences', operation."predecessor_sequences",
                  'processBaseline', operation."process_baseline_json"
                ) || CASE
                  WHEN operation."execution_contract_json" IS NULL THEN '{}'::jsonb
                  ELSE jsonb_build_object('executionContract', operation."execution_contract_json")
                END
                ORDER BY operation."sequence"
              )
                FROM "traveler_revision_operations" operation
               WHERE operation."organization_id" = revision_organization_id
                 AND operation."revision_id" = revision_row_id
            ), '[]'::jsonb)
          )
        ),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

CREATE UNIQUE INDEX "traveler_revision_operations_org_project_id_key"
  ON "traveler_revision_operations" ("organization_id", "project_id", "traveler_revision_operation_id");

CREATE TABLE "mes_operation_instances" (
  "mes_operation_instance_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "definition_id" UUID NOT NULL,
  "revision_id" UUID NOT NULL,
  "revision_operation_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "sequence" INTEGER NOT NULL,
  "operation_kind" VARCHAR(40) NOT NULL,
  "state" "mes_operation_state" NOT NULL DEFAULT 'PLANNED',
  "execution_cycle" INTEGER NOT NULL DEFAULT 1,
  "rework_of_operation_instance_id" UUID,
  "repair_of_operation_instance_id" UUID,
  "ncr_id" UUID,
  "execution_contract_json" JSONB NOT NULL,
  "equipment_json" JSONB,
  "fixture_json" JSONB,
  "metrology_json" JSONB,
  "process_baseline_json" JSONB,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "started_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_operation_instances_pkey" PRIMARY KEY ("mes_operation_instance_id"),
  CONSTRAINT "mes_operation_instances_scope_id_key" UNIQUE ("organization_id", "mes_operation_instance_id"),
  CONSTRAINT "mes_operation_instances_org_project_id_key" UNIQUE ("organization_id", "project_id", "mes_operation_instance_id"),
  CONSTRAINT "mes_operation_instances_instance_sequence_cycle_key"
    UNIQUE ("organization_id", "traveler_instance_id", "sequence", "execution_cycle"),
  CONSTRAINT "mes_operation_instances_sequence_check" CHECK ("sequence" > 0),
  CONSTRAINT "mes_operation_instances_cycle_check" CHECK ("execution_cycle" > 0),
  CONSTRAINT "mes_operation_instances_contract_check" CHECK (jsonb_typeof("execution_contract_json") = 'object'),
  CONSTRAINT "mes_operation_instances_visibility_check"
    CHECK (mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')),
  CONSTRAINT "mes_operation_instances_traveler_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
    REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
    ON DELETE RESTRICT,
  CONSTRAINT "mes_operation_instances_definition_fkey"
    FOREIGN KEY ("organization_id", "project_id", "definition_id")
    REFERENCES "traveler_definitions" ("organization_id", "project_id", "traveler_definition_id")
    ON DELETE RESTRICT,
  CONSTRAINT "mes_operation_instances_revision_fkey"
    FOREIGN KEY ("organization_id", "project_id", "revision_id")
    REFERENCES "traveler_revisions" ("organization_id", "project_id", "traveler_revision_id")
    ON DELETE RESTRICT,
  CONSTRAINT "mes_operation_instances_revision_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "revision_operation_id")
    REFERENCES "traveler_revision_operations" ("organization_id", "project_id", "traveler_revision_operation_id")
    ON DELETE RESTRICT
);
CREATE INDEX "mes_operation_instances_instance_idx"
  ON "mes_operation_instances" ("organization_id", "project_id", "traveler_instance_id", "sequence");

CREATE TABLE "mes_operation_start_checks" (
  "mes_operation_start_check_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_instance_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "terminal_id" VARCHAR(80) NOT NULL,
  "expected_revision_id" UUID NOT NULL,
  "traveler_revision_current" BOOLEAN NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "equipment_json" JSONB NOT NULL,
  "fixture_json" JSONB NOT NULL,
  "metrology_json" JSONB NOT NULL,
  "status" VARCHAR(16) NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_operation_start_checks_pkey" PRIMARY KEY ("mes_operation_start_check_id"),
  CONSTRAINT "mes_operation_start_checks_scope_id_key" UNIQUE ("organization_id", "mes_operation_start_check_id"),
  CONSTRAINT "mes_operation_start_checks_status_check" CHECK ("status" = 'PASS'),
  CONSTRAINT "mes_operation_start_checks_booleans_check" CHECK ("traveler_revision_current" AND "marking_known"),
  CONSTRAINT "mes_operation_start_checks_visibility_check"
    CHECK (mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')),
  CONSTRAINT "mes_operation_start_checks_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
    ON DELETE RESTRICT
);
CREATE INDEX "mes_operation_start_checks_operation_idx"
  ON "mes_operation_start_checks" ("organization_id", "project_id", "operation_instance_id", "commit_time");

CREATE TABLE "mes_operation_transitions" (
  "mes_operation_transition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_instance_id" UUID NOT NULL,
  "from_state" "mes_operation_state" NOT NULL,
  "to_state" "mes_operation_state" NOT NULL,
  "contract_version" VARCHAR(80) NOT NULL,
  "terminal_id" VARCHAR(80) NOT NULL,
  "session_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "capture_mode" "mes_execution_capture_mode" NOT NULL,
  "override_kind" "mes_execution_override_kind" NOT NULL,
  "skip_rationale" VARCHAR(500),
  "skip_authority_person_id" UUID,
  "baseline_impact_ref" VARCHAR(120),
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "supersedes_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_operation_transitions_pkey" PRIMARY KEY ("mes_operation_transition_id"),
  CONSTRAINT "mes_operation_transitions_scope_id_key" UNIQUE ("organization_id", "mes_operation_transition_id"),
  CONSTRAINT "mes_operation_transitions_visibility_check"
    CHECK (mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')),
  CONSTRAINT "mes_operation_transitions_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
    ON DELETE RESTRICT
);
CREATE INDEX "mes_operation_transitions_operation_idx"
  ON "mes_operation_transitions" ("organization_id", "project_id", "operation_instance_id", "commit_time");

CREATE TABLE "mes_process_values" (
  "mes_process_value_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_instance_id" UUID NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "numeric_value" VARCHAR(40) NOT NULL,
  "unit" VARCHAR(40) NOT NULL,
  "qualifier" VARCHAR(80) NOT NULL,
  "value_role" "mes_process_value_role" NOT NULL,
  "capture_source" "mes_process_capture_source" NOT NULL,
  "instrument_id" VARCHAR(80),
  "method" VARCHAR(160),
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "sample_time" TIMESTAMPTZ(6) NOT NULL,
  "sample_time_source" VARCHAR(40) NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "capture_status" "mes_process_capture_status" NOT NULL,
  "inferred" BOOLEAN NOT NULL DEFAULT FALSE,
  "external_run_id" VARCHAR(120),
  "external_session_id" VARCHAR(120),
  "adapter_contract_version" VARCHAR(120),
  "source_snapshot_digest_sha256" CHAR(64),
  "sampling_basis" VARCHAR(200),
  "supersedes_id" UUID,
  "correction_rationale" VARCHAR(500),
  "effective_time_json" JSONB,
  "visibility_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_process_values_pkey" PRIMARY KEY ("mes_process_value_id"),
  CONSTRAINT "mes_process_values_scope_id_key" UNIQUE ("organization_id", "mes_process_value_id"),
  CONSTRAINT "mes_process_values_operation_id_key" UNIQUE ("organization_id", "operation_instance_id", "mes_process_value_id"),
  CONSTRAINT "mes_process_values_inferred_check" CHECK (NOT "inferred"),
  CONSTRAINT "mes_process_values_digest_check" CHECK (
    "source_snapshot_digest_sha256" IS NULL
    OR "source_snapshot_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "mes_process_values_controller_metadata_check" CHECK (
    "capture_source" <> 'PROCESS_CONTROLLER'
    OR (
      "external_run_id" IS NOT NULL
      AND "external_session_id" IS NOT NULL
      AND "adapter_contract_version" = 'forgeops-mes0-process-controller/1.0.0'
      AND "source_snapshot_digest_sha256" IS NOT NULL
    )
  ),
  CONSTRAINT "mes_process_values_correction_check" CHECK (
    ("supersedes_id" IS NULL AND "correction_rationale" IS NULL)
    OR ("supersedes_id" IS NOT NULL AND "correction_rationale" IS NOT NULL AND length(trim("correction_rationale")) > 0)
  ),
  CONSTRAINT "mes_process_values_visibility_check"
    CHECK (mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')),
  CONSTRAINT "mes_process_values_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
    ON DELETE RESTRICT,
  CONSTRAINT "mes_process_values_supersedes_fkey"
    FOREIGN KEY ("organization_id", "operation_instance_id", "supersedes_id")
    REFERENCES "mes_process_values" ("organization_id", "operation_instance_id", "mes_process_value_id")
    ON DELETE RESTRICT
);
CREATE INDEX "mes_process_values_operation_name_idx"
  ON "mes_process_values" ("organization_id", "project_id", "operation_instance_id", "name", "commit_time");

CREATE TABLE "mes_operation_buyoffs" (
  "mes_operation_buyoff_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_instance_id" UUID NOT NULL,
  "role" VARCHAR(16) NOT NULL,
  "approval_event_id" UUID NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "terminal_id" VARCHAR(80) NOT NULL,
  "capture_mode" "mes_execution_capture_mode" NOT NULL,
  "override_kind" "mes_execution_override_kind" NOT NULL,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "commit_time" TIMESTAMPTZ(6) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_operation_buyoffs_pkey" PRIMARY KEY ("mes_operation_buyoff_id"),
  CONSTRAINT "mes_operation_buyoffs_scope_id_key" UNIQUE ("organization_id", "mes_operation_buyoff_id"),
  CONSTRAINT "mes_operation_buyoffs_operation_role_key" UNIQUE ("organization_id", "operation_instance_id", "role"),
  CONSTRAINT "mes_operation_buyoffs_approval_key" UNIQUE ("organization_id", "approval_event_id"),
  CONSTRAINT "mes_operation_buyoffs_role_check" CHECK ("role" IN ('OPERATOR', 'INSPECTOR', 'QUALITY')),
  CONSTRAINT "mes_operation_buyoffs_digest_check" CHECK ("content_digest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_operation_buyoffs_visibility_check"
    CHECK (mes3_visibility_is_synthetic("visibility_json", 'NOT_AUTHORIZED')),
  CONSTRAINT "mes_operation_buyoffs_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
    ON DELETE RESTRICT,
  CONSTRAINT "mes_operation_buyoffs_approval_fkey"
    FOREIGN KEY ("organization_id", "approval_event_id")
    REFERENCES "approval_events" ("organization_id", "approval_event_id")
    ON DELETE RESTRICT
);
CREATE INDEX "mes_operation_buyoffs_operation_idx"
  ON "mes_operation_buyoffs" ("organization_id", "project_id", "operation_instance_id", "commit_time");

CREATE FUNCTION mes4a_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes4a_operation_instances_capture_tx
BEFORE INSERT OR UPDATE ON "mes_operation_instances"
FOR EACH ROW EXECUTE FUNCTION mes4a_capture_transaction_id();
CREATE TRIGGER mes4a_start_checks_capture_tx
BEFORE INSERT ON "mes_operation_start_checks"
FOR EACH ROW EXECUTE FUNCTION mes4a_capture_transaction_id();
CREATE TRIGGER mes4a_transitions_capture_tx
BEFORE INSERT ON "mes_operation_transitions"
FOR EACH ROW EXECUTE FUNCTION mes4a_capture_transaction_id();
CREATE TRIGGER mes4a_values_capture_tx
BEFORE INSERT ON "mes_process_values"
FOR EACH ROW EXECUTE FUNCTION mes4a_capture_transaction_id();
CREATE TRIGGER mes4a_buyoffs_capture_tx
BEFORE INSERT ON "mes_operation_buyoffs"
FOR EACH ROW EXECUTE FUNCTION mes4a_capture_transaction_id();

CREATE FUNCTION mes4a_operation_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'state' - 'started_at' - 'completed_at' - 'updated_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'state' - 'started_at' - 'completed_at' - 'updated_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'MES4A operation projections may change only state and lifecycle timestamps';
  END IF;
  IF NOT (
    (OLD."state" = 'PLANNED' AND NEW."state" IN ('READY', 'SKIPPED')) OR
    (OLD."state" = 'READY' AND NEW."state" IN ('IN_PROGRESS', 'SKIPPED', 'HELD')) OR
    (OLD."state" = 'IN_PROGRESS' AND NEW."state" IN ('COMPLETE', 'HELD', 'STOPPED')) OR
    (OLD."state" = 'HELD' AND NEW."state" IN ('IN_PROGRESS', 'STOPPED')) OR
    (OLD."state" = 'STOPPED' AND NEW."state" = 'IN_PROGRESS') OR
    (OLD."state" = NEW."state")
  ) THEN
    RAISE EXCEPTION 'MES4A operation transition % -> % is not allowed', OLD."state", NEW."state";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4a_operation_projection_guard
BEFORE UPDATE ON "mes_operation_instances"
FOR EACH ROW EXECUTE FUNCTION mes4a_operation_projection_guard();

CREATE FUNCTION mes4a_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_organization_id UUID;
  row_actor UUID;
  row_session UUID;
  expected_action TEXT;
  expected_object_type TEXT;
  expected_object_id UUID;
  actor_from_event BOOLEAN := FALSE;
BEGIN
  row_organization_id := NEW."organization_id";
  IF TG_TABLE_NAME = 'mes_operation_instances' THEN
    expected_object_type := 'MesOperationInstance';
    expected_object_id := NEW."mes_operation_instance_id";
    IF TG_OP = 'INSERT' THEN
      expected_action := 'mes.execution.start';
      row_actor := NEW."created_by_person_id";
      row_session := NEW."created_by_session_id";
    ELSE
      expected_action := 'mes.execution.transition';
      actor_from_event := TRUE;
    END IF;
  ELSIF TG_TABLE_NAME = 'mes_operation_start_checks' THEN
    expected_action := 'mes.execution.start';
    expected_object_type := 'MesOperationStartCheck';
    expected_object_id := NEW."mes_operation_start_check_id";
    row_actor := NEW."person_id";
    row_session := NEW."session_id";
  ELSIF TG_TABLE_NAME = 'mes_operation_transitions' THEN
    expected_action := 'mes.execution.transition';
    expected_object_type := 'MesOperationTransition';
    expected_object_id := NEW."mes_operation_transition_id";
    row_actor := NEW."person_id";
    row_session := NEW."session_id";
  ELSIF TG_TABLE_NAME = 'mes_process_values' THEN
    expected_action := 'mes.execution.actual';
    expected_object_type := 'MesProcessValue';
    expected_object_id := NEW."mes_process_value_id";
    row_actor := NEW."actor_person_id";
    row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_operation_buyoffs' THEN
    expected_action := 'mes.execution.buyoff';
    expected_object_type := 'MesOperationBuyoff';
    expected_object_id := NEW."mes_operation_buyoff_id";
    row_actor := NEW."actor_person_id";
    row_session := NEW."actor_session_id";
  ELSE
    RETURN NEW;
  END IF;

  IF actor_from_event THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "activity_events" event
      JOIN "auth_sessions" session
        ON session."organization_id" = event."organization_id"
       AND session."person_id" = event."actor_person_id"
       AND session."auth_session_id" = event."actor_session_id"
      WHERE event."organization_id" = row_organization_id
        AND event."action" = expected_action
        AND event."object_type" = expected_object_type
        AND event."object_id" = expected_object_id
        AND event."actor_person_id" IS NOT NULL
        AND event."actor_session_id" IS NOT NULL
        AND event."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION '% requires an authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
    END IF;
  ELSIF row_actor IS NULL OR row_session IS NULL OR NOT EXISTS (
    SELECT 1
    FROM "activity_events" event
    JOIN "auth_sessions" session
      ON session."organization_id" = event."organization_id"
     AND session."person_id" = event."actor_person_id"
     AND session."auth_session_id" = event."actor_session_id"
    WHERE event."organization_id" = row_organization_id
      AND event."action" = expected_action
      AND event."object_type" = expected_object_type
      AND event."object_id" = expected_object_id
      AND event."actor_person_id" = row_actor
      AND event."actor_session_id" = row_session
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires the exact authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes4a_operation_instances_require_activity
AFTER INSERT OR UPDATE ON "mes_operation_instances"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4a_require_activity_event();
CREATE CONSTRAINT TRIGGER mes4a_start_checks_require_activity
AFTER INSERT ON "mes_operation_start_checks"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4a_require_activity_event();
CREATE CONSTRAINT TRIGGER mes4a_transitions_require_activity
AFTER INSERT ON "mes_operation_transitions"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4a_require_activity_event();
CREATE CONSTRAINT TRIGGER mes4a_values_require_activity
AFTER INSERT ON "mes_process_values"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4a_require_activity_event();
CREATE CONSTRAINT TRIGGER mes4a_buyoffs_require_activity
AFTER INSERT ON "mes_operation_buyoffs"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4a_require_activity_event();

CREATE FUNCTION mes4a_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES4A', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER mes4a_start_checks_no_update_delete
BEFORE UPDATE OR DELETE ON "mes_operation_start_checks"
FOR EACH ROW EXECUTE FUNCTION mes4a_reject_immutable_mutation();
CREATE TRIGGER mes4a_transitions_no_update_delete
BEFORE UPDATE OR DELETE ON "mes_operation_transitions"
FOR EACH ROW EXECUTE FUNCTION mes4a_reject_immutable_mutation();
CREATE TRIGGER mes4a_values_no_update_delete
BEFORE UPDATE OR DELETE ON "mes_process_values"
FOR EACH ROW EXECUTE FUNCTION mes4a_reject_immutable_mutation();
CREATE TRIGGER mes4a_buyoffs_no_update_delete
BEFORE UPDATE OR DELETE ON "mes_operation_buyoffs"
FOR EACH ROW EXECUTE FUNCTION mes4a_reject_immutable_mutation();

DO $$
DECLARE
  immutable_table TEXT;
BEGIN
  FOREACH immutable_table IN ARRAY ARRAY[
    'mes_operation_start_checks',
    'mes_operation_transitions',
    'mes_process_values',
    'mes_operation_buyoffs'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes4a_reject_immutable_mutation()',
      'mes4a_' || immutable_table || '_no_truncate', immutable_table
    );
  END LOOP;
END;
$$;
