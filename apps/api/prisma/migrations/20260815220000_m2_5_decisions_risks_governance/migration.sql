-- M2.5 Decisions + Risks + Traceability governance (bounded tranche per locked plan).
-- Adds DecisionSequence/Decision/DecisionRevision/DecisionAlternative/DecisionConsultedParticipant,
-- RiskSequence/Risk/RiskRevision, TraceabilityReport/TraceabilityReportArtifact.
-- Tenant-carrying composite FKs, append-only triggers, score CHECKs, same-tx audit assertions,
-- and updated relationship endpoint/revision-pin trigger support for DECISION_REVISION and RISK_REVISION.
-- Never edits any applied migration. M2.4 contract and behavior preserved.
-- Synthetic data only; no UI or traceability service implemented in this tranche.

-- ---------------------------------------------------------------------------
-- Enums (idempotent create)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'risk_state') THEN
    CREATE TYPE "risk_state" AS ENUM ('OPEN','MITIGATING','ACCEPTED','CLOSED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'traceability_report_artifact_format') THEN
    CREATE TYPE "traceability_report_artifact_format" AS ENUM ('CSV','XLSX');
  END IF;
END$$;

-- ---------------------------------------------------------------------------
-- Sequences (per-org counters for human display IDs)
-- ---------------------------------------------------------------------------

CREATE TABLE "decision_sequences" (
    "organization_id" UUID NOT NULL PRIMARY KEY,
    "next_value" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "decision_sequences_org_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "risk_sequences" (
    "organization_id" UUID NOT NULL PRIMARY KEY,
    "next_value" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "risk_sequences_org_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

-- ---------------------------------------------------------------------------
-- Core Decision tables (append-only except sequence; tenant-carrying)
-- ---------------------------------------------------------------------------

CREATE TABLE "decisions" (
    "decision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "display_id" VARCHAR(24) NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_by_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("decision_id"),
    CONSTRAINT "decisions_org_id_key" UNIQUE ("organization_id", "decision_id"),
    CONSTRAINT "decisions_org_display_unique" UNIQUE ("organization_id", "display_id"),
    CONSTRAINT "decisions_org_seq_unique" UNIQUE ("organization_id", "sequence_number"),
    CONSTRAINT "decisions_sequence_positive" CHECK ("sequence_number" > 0),
    CONSTRAINT "decisions_display_id_shape" CHECK ("display_id" ~ '^DEC-[0-9]{6,}$')
);

CREATE TABLE "decision_revisions" (
    "decision_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "decision_id" UUID NOT NULL,
    "revision_number" INTEGER NOT NULL,
    "question" VARCHAR(4000) NOT NULL,
    "context" VARCHAR(20000),
    "constraints" VARCHAR(20000),
    "selected_option" VARCHAR(2000) NOT NULL,
    "rationale" VARCHAR(20000) NOT NULL,
    "evidence_summary" VARCHAR(20000),
    "dissent_or_uncertainty" VARCHAR(20000),
    "decision_owner_person_id" UUID NOT NULL,
    "decision_authority_person_id" UUID NOT NULL,
    "decision_date" TIMESTAMPTZ(6) NOT NULL,
    "reconsideration_trigger" VARCHAR(4000),
    "review_date" TIMESTAMPTZ(6),
    "recorded_by_person_id" UUID NOT NULL,
    "recorded_by_session_id" UUID,
    "predecessor_revision_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "decision_revisions_pkey" PRIMARY KEY ("decision_revision_id"),
    CONSTRAINT "decision_revisions_org_id_key" UNIQUE ("organization_id", "decision_revision_id"),
    CONSTRAINT "decision_revisions_org_decision_rev_unique" UNIQUE ("organization_id", "decision_id", "revision_number"),
    CONSTRAINT "decision_revisions_predecessor_unique" UNIQUE ("organization_id", "predecessor_revision_id"),
    CONSTRAINT "decision_revisions_number_positive" CHECK ("revision_number" > 0)
);

CREATE TABLE "decision_alternatives" (
    "decision_alternative_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "decision_revision_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "description" VARCHAR(8000),
    "selected" BOOLEAN NOT NULL,

    CONSTRAINT "decision_alternatives_pkey" PRIMARY KEY ("decision_alternative_id"),
    CONSTRAINT "decision_alternatives_org_id_key" UNIQUE ("organization_id", "decision_alternative_id"),
    CONSTRAINT "decision_alternatives_org_rev_ord_unique" UNIQUE ("organization_id", "decision_revision_id", "ordinal"),
    CONSTRAINT "decision_alternatives_ordinal_nonnegative" CHECK ("ordinal" >= 0)
);

CREATE TABLE "decision_consulted_participants" (
    "decision_consulted_participant_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "decision_revision_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,

    CONSTRAINT "decision_consulted_participants_pkey" PRIMARY KEY ("decision_consulted_participant_id"),
    CONSTRAINT "decision_consulted_participants_org_id_key" UNIQUE ("organization_id", "decision_consulted_participant_id"),
    CONSTRAINT "decision_consulted_participants_org_rev_person_unique" UNIQUE ("organization_id", "decision_revision_id", "person_id")
);

-- ---------------------------------------------------------------------------
-- Core Risk tables (append-only revisions)
-- ---------------------------------------------------------------------------

CREATE TABLE "risks" (
    "risk_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "display_id" VARCHAR(24) NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "created_by_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "risks_pkey" PRIMARY KEY ("risk_id"),
    CONSTRAINT "risks_org_id_key" UNIQUE ("organization_id", "risk_id"),
    CONSTRAINT "risks_org_display_unique" UNIQUE ("organization_id", "display_id"),
    CONSTRAINT "risks_org_seq_unique" UNIQUE ("organization_id", "sequence_number"),
    CONSTRAINT "risks_sequence_positive" CHECK ("sequence_number" > 0),
    CONSTRAINT "risks_display_id_shape" CHECK ("display_id" ~ '^RISK-[0-9]{6,}$')
);

CREATE TABLE "risk_revisions" (
    "risk_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "risk_id" UUID NOT NULL,
    "revision_number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(8000) NOT NULL,
    "cause" VARCHAR(4000) NOT NULL,
    "event" VARCHAR(4000) NOT NULL,
    "consequence" VARCHAR(4000) NOT NULL,
    "likelihood" INTEGER NOT NULL,
    "severity" INTEGER NOT NULL,
    "detectability" INTEGER,
    "risk_score" INTEGER NOT NULL,
    "mitigation_owner_person_id" UUID NOT NULL,
    "mitigation_plan" VARCHAR(8000) NOT NULL,
    "residual_likelihood" INTEGER,
    "residual_severity" INTEGER,
    "residual_score" INTEGER,
    "review_date" TIMESTAMPTZ(6) NOT NULL,
    "state" "risk_state" NOT NULL,
    "rationale" VARCHAR(20000) NOT NULL,
    "recorded_by_person_id" UUID NOT NULL,
    "recorded_by_session_id" UUID,
    "predecessor_revision_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "risk_revisions_pkey" PRIMARY KEY ("risk_revision_id"),
    CONSTRAINT "risk_revisions_org_id_key" UNIQUE ("organization_id", "risk_revision_id"),
    CONSTRAINT "risk_revisions_org_risk_rev_unique" UNIQUE ("organization_id", "risk_id", "revision_number"),
    CONSTRAINT "risk_revisions_predecessor_unique" UNIQUE ("organization_id", "predecessor_revision_id"),
    CONSTRAINT "risk_revisions_number_positive" CHECK ("revision_number" > 0),
    CONSTRAINT "risk_revisions_likelihood_check" CHECK ("likelihood" BETWEEN 1 AND 5),
    CONSTRAINT "risk_revisions_severity_check" CHECK ("severity" BETWEEN 1 AND 5),
    CONSTRAINT "risk_revisions_detectability_check" CHECK ("detectability" IS NULL OR ("detectability" BETWEEN 1 AND 5)),
    CONSTRAINT "risk_revisions_residual_likelihood_check" CHECK ("residual_likelihood" IS NULL OR ("residual_likelihood" BETWEEN 1 AND 5)),
    CONSTRAINT "risk_revisions_residual_severity_check" CHECK ("residual_severity" IS NULL OR ("residual_severity" BETWEEN 1 AND 5)),
    CONSTRAINT "risk_revisions_score_check" CHECK ("risk_score" = "likelihood" * "severity"),
    CONSTRAINT "risk_revisions_residual_pair_check" CHECK (
      ("residual_likelihood" IS NULL) = ("residual_severity" IS NULL)
    ),
    CONSTRAINT "risk_revisions_residual_score_check" CHECK (
      (("residual_likelihood" IS NULL) AND ("residual_score" IS NULL)) OR
      (("residual_likelihood" IS NOT NULL) AND ("residual_score" = "residual_likelihood" * "residual_severity"))
    )
);

-- ---------------------------------------------------------------------------
-- Traceability report (report-only; snapshot + exact artifacts)
-- ---------------------------------------------------------------------------

CREATE TABLE "traceability_reports" (
    "traceability_report_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "captured_by_person_id" UUID NOT NULL,
    "captured_by_session_id" UUID,
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "schema_version" VARCHAR(40) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "traceability_reports_pkey" PRIMARY KEY ("traceability_report_id"),
    CONSTRAINT "traceability_reports_org_id_key" UNIQUE ("organization_id", "traceability_report_id"),
    CONSTRAINT "traceability_reports_hash_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "traceability_reports_schema_version_check" CHECK ("schema_version" = '1')
);

CREATE TABLE "traceability_report_artifacts" (
    "traceability_report_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "traceability_report_id" UUID NOT NULL,
    "format" "traceability_report_artifact_format" NOT NULL,
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "traceability_report_artifacts_pkey" PRIMARY KEY ("traceability_report_artifact_id"),
    CONSTRAINT "traceability_report_artifacts_org_id_key" UNIQUE ("organization_id", "traceability_report_artifact_id"),
    CONSTRAINT "traceability_report_artifacts_unique_per_report_format" UNIQUE ("organization_id", "traceability_report_id", "format"),
    CONSTRAINT "traceability_report_artifacts_hash_check" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX "decision_revisions_organization_id_decision_id_revision_num_idx"
  ON "decision_revisions" ("organization_id", "decision_id", "revision_number");
CREATE INDEX "risk_revisions_organization_id_risk_id_revision_number_idx"
  ON "risk_revisions" ("organization_id", "risk_id", "revision_number");
CREATE INDEX "traceability_reports_organization_id_project_id_requirement_idx"
  ON "traceability_reports" ("organization_id", "project_id", "requirement_set_id", "captured_at");

-- ---------------------------------------------------------------------------
-- Foreign keys (tenant-carrying composites for project/person/predecessor)
-- ---------------------------------------------------------------------------

ALTER TABLE "decisions"
  ADD CONSTRAINT "dec_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dec_proj_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dec_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dec_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "decision_revisions"
  ADD CONSTRAINT "drev_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_dec_fkey"
    FOREIGN KEY ("organization_id", "decision_id")
    REFERENCES "decisions" ("organization_id", "decision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_owner_fkey"
    FOREIGN KEY ("organization_id", "decision_owner_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_auth_fkey"
    FOREIGN KEY ("organization_id", "decision_authority_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_recorder_fkey"
    FOREIGN KEY ("organization_id", "recorded_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_recorder_session_fkey"
    FOREIGN KEY ("organization_id", "recorded_by_person_id", "recorded_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "drev_pred_fkey"
    FOREIGN KEY ("organization_id", "predecessor_revision_id")
    REFERENCES "decision_revisions" ("organization_id", "decision_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "decision_alternatives"
  ADD CONSTRAINT "dalt_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dalt_rev_fkey"
    FOREIGN KEY ("organization_id", "decision_revision_id")
    REFERENCES "decision_revisions" ("organization_id", "decision_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "decision_consulted_participants"
  ADD CONSTRAINT "dcp_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dcp_rev_fkey"
    FOREIGN KEY ("organization_id", "decision_revision_id")
    REFERENCES "decision_revisions" ("organization_id", "decision_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "dcp_person_fkey"
    FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "risks"
  ADD CONSTRAINT "risk_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "risk_proj_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "risk_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "risk_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "risk_revisions"
  ADD CONSTRAINT "rrev_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rrev_risk_fkey"
    FOREIGN KEY ("organization_id", "risk_id")
    REFERENCES "risks" ("organization_id", "risk_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rrev_owner_fkey"
    FOREIGN KEY ("organization_id", "mitigation_owner_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rrev_recorder_fkey"
    FOREIGN KEY ("organization_id", "recorded_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rrev_recorder_session_fkey"
    FOREIGN KEY ("organization_id", "recorded_by_person_id", "recorded_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rrev_pred_fkey"
    FOREIGN KEY ("organization_id", "predecessor_revision_id")
    REFERENCES "risk_revisions" ("organization_id", "risk_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "traceability_reports"
  ADD CONSTRAINT "tr_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "tr_capturer_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "tr_capturer_session_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id", "captured_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "tr_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "tr_requirement_set_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "traceability_report_artifacts"
  ADD CONSTRAINT "tra_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "tra_report_fkey"
    FOREIGN KEY ("organization_id", "traceability_report_id")
    REFERENCES "traceability_reports" ("organization_id", "traceability_report_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Append-only enforcement for M2.5 ★ tables (Decision*, Risk*, Traceability*)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m25_forbid_core_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Direct mutation of append-only M2.5 core row is forbidden';
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'decisions','decision_revisions','decision_alternatives','decision_consulted_participants',
    'risks','risk_revisions',
    'traceability_reports','traceability_report_artifacts'
  ]
  LOOP
    EXECUTE format('CREATE TRIGGER %I_no_update_delete BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION m25_forbid_core_mutation()', t, t);
    EXECUTE format('CREATE TRIGGER %I_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION m25_forbid_core_mutation()', t, t);
  END LOOP;
END$$;

-- ---------------------------------------------------------------------------
-- Revision-chain and decision-content integrity
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m25_validate_revision_chain()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  predecessor_number INTEGER;
  predecessor_root UUID;
  predecessor_state "risk_state";
BEGIN
  IF NEW."revision_number" = 1 THEN
    IF NEW."predecessor_revision_id" IS NOT NULL THEN
      RAISE EXCEPTION 'revision 1 cannot name a predecessor';
    END IF;
    IF TG_TABLE_NAME = 'risk_revisions' THEN
      IF NEW."state" <> 'OPEN' THEN
        RAISE EXCEPTION 'risk revision 1 must start OPEN';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."predecessor_revision_id" IS NULL THEN
    RAISE EXCEPTION 'revision % requires an exact predecessor', NEW."revision_number";
  END IF;

  IF TG_TABLE_NAME = 'decision_revisions' THEN
    SELECT "revision_number", "decision_id"
      INTO predecessor_number, predecessor_root
      FROM "decision_revisions"
     WHERE "organization_id" = NEW."organization_id"
       AND "decision_revision_id" = NEW."predecessor_revision_id";
    IF NOT FOUND OR predecessor_root <> NEW."decision_id"
       OR predecessor_number + 1 <> NEW."revision_number" THEN
      RAISE EXCEPTION 'decision predecessor must be the prior revision of the same decision';
    END IF;
  ELSE
    SELECT "revision_number", "risk_id", "state"
      INTO predecessor_number, predecessor_root, predecessor_state
      FROM "risk_revisions"
     WHERE "organization_id" = NEW."organization_id"
       AND "risk_revision_id" = NEW."predecessor_revision_id";
    IF NOT FOUND OR predecessor_root <> NEW."risk_id"
       OR predecessor_number + 1 <> NEW."revision_number" THEN
      RAISE EXCEPTION 'risk predecessor must be the prior revision of the same risk';
    END IF;
    IF NOT (
      predecessor_state = NEW."state" OR
      (predecessor_state = 'OPEN' AND NEW."state" IN ('MITIGATING','ACCEPTED','CLOSED')) OR
      (predecessor_state = 'MITIGATING' AND NEW."state" IN ('OPEN','ACCEPTED','CLOSED')) OR
      (predecessor_state = 'ACCEPTED' AND NEW."state" IN ('OPEN','CLOSED')) OR
      (predecessor_state = 'CLOSED' AND NEW."state" = 'OPEN')
    ) THEN
      RAISE EXCEPTION 'illegal risk state transition from % to %', predecessor_state, NEW."state";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m25_decision_revision_chain
BEFORE INSERT ON "decision_revisions"
FOR EACH ROW EXECUTE FUNCTION m25_validate_revision_chain();
CREATE TRIGGER m25_risk_revision_chain
BEFORE INSERT ON "risk_revisions"
FOR EACH ROW EXECUTE FUNCTION m25_validate_revision_chain();

CREATE OR REPLACE FUNCTION m25_require_selected_alternative()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  selected_count INTEGER;
  matching_count INTEGER;
BEGIN
  SELECT count(*) FILTER (WHERE "selected"),
         count(*) FILTER (WHERE "selected" AND "label" = NEW."selected_option")
    INTO selected_count, matching_count
    FROM "decision_alternatives"
   WHERE "organization_id" = NEW."organization_id"
     AND "decision_revision_id" = NEW."decision_revision_id";
  IF selected_count <> 1 OR matching_count <> 1 THEN
    RAISE EXCEPTION 'decision revision requires exactly one matching selected alternative';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER m25_decision_selected_alternative
AFTER INSERT ON "decision_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_selected_alternative();

CREATE TRIGGER m25_decision_capture_txid
BEFORE INSERT ON "decisions"
FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m25_decision_revision_capture_txid
BEFORE INSERT ON "decision_revisions"
FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m25_risk_capture_txid
BEFORE INSERT ON "risks"
FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m25_risk_revision_capture_txid
BEFORE INSERT ON "risk_revisions"
FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m25_traceability_report_capture_txid
BEFORE INSERT ON "traceability_reports"
FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();

-- ---------------------------------------------------------------------------
-- Same-transaction ActivityEvent assertions (deferred) for M2.5 cores
-- Mirrors M2.4 pattern using txid_current() correlation.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m25_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_object_type TEXT;
  expected_object_id UUID;
  expected_actor UUID;
  expected_session UUID;
BEGIN
  IF TG_TABLE_NAME = 'decisions' THEN
    expected_action := 'decision.create';
    expected_object_type := 'Decision';
    expected_object_id := NEW."decision_id";
    expected_actor := NEW."created_by_person_id";
    expected_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'decision_revisions' THEN
    expected_action := 'decision.revise';
    expected_object_type := 'DecisionRevision';
    expected_object_id := NEW."decision_revision_id";
    expected_actor := NEW."recorded_by_person_id";
    expected_session := NEW."recorded_by_session_id";
  ELSIF TG_TABLE_NAME = 'risks' THEN
    expected_action := 'risk.create';
    expected_object_type := 'Risk';
    expected_object_id := NEW."risk_id";
    expected_actor := NEW."created_by_person_id";
    expected_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'risk_revisions' THEN
    expected_action := 'risk.revise';
    expected_object_type := 'RiskRevision';
    expected_object_id := NEW."risk_revision_id";
    expected_actor := NEW."recorded_by_person_id";
    expected_session := NEW."recorded_by_session_id";
  ELSIF TG_TABLE_NAME = 'traceability_reports' THEN
    expected_action := 'traceability.report.capture';
    expected_object_type := 'TraceabilityReport';
    expected_object_id := NEW."traceability_report_id";
    expected_actor := NEW."captured_by_person_id";
    expected_session := NEW."captured_by_session_id";
  ELSE
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "activity_events"
     WHERE "organization_id" = NEW."organization_id"
       AND "action" = expected_action
       AND "object_type" = expected_object_type
       AND "object_id" = expected_object_id
       AND "actor_person_id" IS NOT DISTINCT FROM expected_actor
       AND "actor_session_id" IS NOT DISTINCT FROM expected_session
       AND "transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires ActivityEvent % in the same transaction', TG_TABLE_NAME, expected_action;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER m25_dec_require_activity
AFTER INSERT ON "decisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_activity_event();
CREATE CONSTRAINT TRIGGER m25_drev_require_activity
AFTER INSERT ON "decision_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_activity_event();
CREATE CONSTRAINT TRIGGER m25_risk_require_activity
AFTER INSERT ON "risks" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_activity_event();
CREATE CONSTRAINT TRIGGER m25_rrev_require_activity
AFTER INSERT ON "risk_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_activity_event();
CREATE CONSTRAINT TRIGGER m25_tr_require_activity
AFTER INSERT ON "traceability_reports" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m25_require_activity_event();

-- ---------------------------------------------------------------------------
-- Extend relationship endpoint/pin validation for Decision and Risk
-- (additive; M2.4 behavior and prior registry rows are untouched)
-- ---------------------------------------------------------------------------

-- Extend the existing endpoint validator to recognize Decision/Risk and their revision pins.
-- We reuse/chain from the M2.4 function by providing an m25 wrapper that delegates for legacy types.

CREATE OR REPLACE FUNCTION m25_validate_endpoint(
  endpoint_organization_id UUID,
  endpoint_object_type TEXT,
  endpoint_object_id UUID,
  endpoint_revision_kind TEXT,
  endpoint_revision_ref JSONB,
  endpoint_pin_required BOOLEAN,
  endpoint_label TEXT
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  revision_uuid UUID;
  key_count INTEGER;
  object_exists BOOLEAN := false;
BEGIN
  -- Delegate legacy types to prior validator when present
  IF endpoint_object_type IN ('SourceRequirement','WorkItem','Document','EvidenceRecord','EvidenceBundle','Person','Project') THEN
    PERFORM m24_validate_endpoint(endpoint_organization_id, endpoint_object_type, endpoint_object_id, endpoint_revision_kind, endpoint_revision_ref, endpoint_pin_required, endpoint_label);
    RETURN;
  END IF;

  IF endpoint_object_type = 'Decision' THEN
    SELECT EXISTS(SELECT 1 FROM "decisions" WHERE "organization_id"=endpoint_organization_id AND "decision_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'Risk' THEN
    SELECT EXISTS(SELECT 1 FROM "risks" WHERE "organization_id"=endpoint_organization_id AND "risk_id"=endpoint_object_id) INTO object_exists;
  ELSE
    RAISE EXCEPTION 'unsupported % endpoint object type %', endpoint_label, endpoint_object_type;
  END IF;

  IF NOT object_exists THEN
    RAISE EXCEPTION '% endpoint % % does not exist in the tenant', endpoint_label, endpoint_object_type, endpoint_object_id;
  END IF;

  -- Decision and Risk require pins for governance links (AFFECTS source, EVIDENCE_FOR target, MITIGATES target, etc.)
  IF endpoint_revision_kind IS NULL OR endpoint_revision_ref IS NULL THEN
    IF endpoint_pin_required THEN
      RAISE EXCEPTION '% endpoint type % requires a revision pin', endpoint_label, endpoint_object_type;
    END IF;
    RETURN;
  END IF;

  IF jsonb_typeof(endpoint_revision_ref) <> 'object' THEN
    RAISE EXCEPTION '% revision pin must be a JSON object', endpoint_label;
  END IF;
  SELECT count(*) INTO key_count FROM jsonb_object_keys(endpoint_revision_ref);

  IF endpoint_object_type = 'Decision' THEN
    IF endpoint_revision_kind <> 'DECISION_REVISION'
       OR endpoint_revision_ref->>'kind' <> 'DECISION_REVISION'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'revisionId') THEN
      RAISE EXCEPTION '% Decision pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      revision_uuid := (endpoint_revision_ref->>'revisionId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION '% Decision revisionId is not a UUID', endpoint_label;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM "decision_revisions"
       WHERE "organization_id"=endpoint_organization_id
         AND "decision_revision_id"=revision_uuid
         AND "decision_id"=endpoint_object_id
    ) THEN
      RAISE EXCEPTION '% Decision revision pin does not match the decision or tenant', endpoint_label;
    END IF;
    RETURN;
  END IF;

  IF endpoint_object_type = 'Risk' THEN
    IF endpoint_revision_kind <> 'RISK_REVISION'
       OR endpoint_revision_ref->>'kind' <> 'RISK_REVISION'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'revisionId') THEN
      RAISE EXCEPTION '% Risk pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      revision_uuid := (endpoint_revision_ref->>'revisionId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION '% Risk revisionId is not a UUID', endpoint_label;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM "risk_revisions"
       WHERE "organization_id"=endpoint_organization_id
         AND "risk_revision_id"=revision_uuid
         AND "risk_id"=endpoint_object_id
    ) THEN
      RAISE EXCEPTION '% Risk revision pin does not match the risk or tenant', endpoint_label;
    END IF;
    RETURN;
  END IF;

  RAISE EXCEPTION 'unhandled % endpoint %', endpoint_label, endpoint_object_type;
END;
$$;

-- Evolve the registry only inside this migration, then restore immutability.
DROP TRIGGER relationship_type_rules_no_write ON "relationship_type_rules";
DROP TRIGGER relationship_type_rules_no_truncate ON "relationship_type_rules";

ALTER TABLE "relationship_type_rules"
  ADD COLUMN "required_source_pin_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "required_target_pin_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "relationship_type_rules"
   SET "allowed_targets" = ARRAY['SourceRequirement','WorkItem','Decision','Risk']
 WHERE "type_key" = 'EVIDENCE_FOR';
UPDATE "relationship_type_rules"
   SET "allowed_sources" = ARRAY['WorkItem','SourceRequirement','Decision','Risk'],
       "allowed_targets" = ARRAY['WorkItem','SourceRequirement','Project','Document','Decision','Risk'],
       "required_source_pin_types" = ARRAY['Decision','Risk'],
       "required_target_pin_types" = ARRAY['Document','WorkItem']
 WHERE "type_key" = 'AFFECTS';
UPDATE "relationship_type_rules"
   SET "allowed_targets" = ARRAY['WorkItem','SourceRequirement','Risk'],
       "required_target_pin_types" = ARRAY['Risk']
 WHERE "type_key" = 'MITIGATES';
UPDATE "relationship_type_rules"
   SET "allowed_sources" = ARRAY['WorkItem','SourceRequirement','Document','EvidenceRecord','EvidenceBundle','Decision','Risk'],
       "allowed_targets" = ARRAY['WorkItem','SourceRequirement','Document','EvidenceRecord','EvidenceBundle','Decision','Risk']
 WHERE "type_key" = 'RELATES_TO';

CREATE TRIGGER relationship_type_rules_no_write
BEFORE INSERT OR UPDATE OR DELETE ON "relationship_type_rules"
FOR EACH ROW EXECUTE FUNCTION relationship_type_rules_immutable();
CREATE TRIGGER relationship_type_rules_no_truncate
BEFORE TRUNCATE ON "relationship_type_rules"
FOR EACH STATEMENT EXECUTE FUNCTION relationship_type_rules_immutable();

-- Preserve the full M2.4 relationship validator while extending its endpoint
-- and selected pin rules. Cardinality and cycle triggers remain unchanged.
CREATE OR REPLACE FUNCTION m25_validate_relationship_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rule RECORD;
  temporary_text TEXT;
  temporary_uuid UUID;
  temporary_json JSONB;
  source_pin_required BOOLEAN;
  target_pin_required BOOLEAN;
BEGIN
  IF NEW."type" = 'BLOCKED_BY' THEN
    NEW."type" := 'BLOCKS';
    temporary_text := NEW."source_object_type";
    NEW."source_object_type" := NEW."target_object_type";
    NEW."target_object_type" := temporary_text;
    temporary_uuid := NEW."source_object_id";
    NEW."source_object_id" := NEW."target_object_id";
    NEW."target_object_id" := temporary_uuid;
    temporary_text := NEW."source_revision_kind";
    NEW."source_revision_kind" := NEW."target_revision_kind";
    NEW."target_revision_kind" := temporary_text;
    temporary_json := NEW."source_revision_ref";
    NEW."source_revision_ref" := NEW."target_revision_ref";
    NEW."target_revision_ref" := temporary_json;
  END IF;

  SELECT * INTO rule FROM "relationship_type_rules" WHERE "type_key" = NEW."type";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown relationship type %', NEW."type";
  END IF;
  IF NOT (
    NEW."source_object_type" = ANY(rule."allowed_sources") AND
    NEW."target_object_type" = ANY(rule."allowed_targets")
  ) THEN
    RAISE EXCEPTION 'disallowed endpoint pair for relationship type %', NEW."type";
  END IF;

  source_pin_required := NEW."source_object_type" IN ('Document','WorkItem','EvidenceBundle','Decision','Risk')
    AND (
      rule."is_governance_traceability" OR
      rule."requires_pin_source" OR
      NEW."source_object_type" = ANY(rule."required_source_pin_types")
    );
  target_pin_required := NEW."target_object_type" IN ('Document','WorkItem','EvidenceBundle','Decision','Risk')
    AND (
      rule."is_governance_traceability" OR
      rule."requires_pin_target" OR
      NEW."target_object_type" = ANY(rule."required_target_pin_types")
    );

  PERFORM m25_validate_endpoint(
    NEW."organization_id", NEW."source_object_type", NEW."source_object_id",
    NEW."source_revision_kind", NEW."source_revision_ref", source_pin_required, 'source'
  );
  PERFORM m25_validate_endpoint(
    NEW."organization_id", NEW."target_object_type", NEW."target_object_id",
    NEW."target_revision_kind", NEW."target_revision_ref", target_pin_required, 'target'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER m24_a_rel_insert_validate ON "relationships";
CREATE TRIGGER m24_a_rel_insert_validate
BEFORE INSERT ON "relationships"
FOR EACH ROW EXECUTE FUNCTION m25_validate_relationship_insert();

-- ---------------------------------------------------------------------------
-- Rollback note (for humans only; production is forward-fix):
-- Drop tables in reverse dependency order, then drop triggers/functions added here.
-- No production rollback path edits prior migrations.
