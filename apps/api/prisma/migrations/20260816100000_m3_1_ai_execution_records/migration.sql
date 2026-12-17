-- M3.1 Provider abstraction + execution records.
-- Adds the append-only platform AI ledger (AIExecutionRecord).
-- Records every consequential model/reasoning execution.
-- Inputs captured by immutable reference + hash only.
-- No credentials, raw diagnostics, presigned URLs, or uncontrolled corpora.
-- Installs BEFORE triggers rejecting UPDATE/DELETE/TRUNCATE.
-- Never edits any prior applied migration.

ALTER TABLE "assistant_runs"
  DROP CONSTRAINT "assistant_runs_model_is_terra";

ALTER TABLE "assistant_runs"
  ADD CONSTRAINT "assistant_runs_model_nonempty_check"
  CHECK (length(btrim("model")) > 0);

-- ---------------------------------------------------------------------------
-- Table (tenant-carrying, append-only ledger)
-- ---------------------------------------------------------------------------

CREATE TABLE "ai_execution_records" (
    "ai_execution_record_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_person_id" UUID,
    "actor_session_id" UUID,
    "correlation_id" VARCHAR(64),
    "task" VARCHAR(80) NOT NULL,
    "provider_kind" VARCHAR(40) NOT NULL,
    "model" VARCHAR(200),
    "engine" VARCHAR(120) NOT NULL,
    "prompt_template_version" VARCHAR(120) NOT NULL,
    "input_reference" JSONB NOT NULL,
    "retrieval_scope" JSONB NOT NULL,
    "policy_context" JSONB NOT NULL,
    "output_hash" CHAR(64),
    "citations" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "token_usage" JSONB,
    "cost" JSONB,
    "latency_ms" INTEGER,
    "limitations" VARCHAR(2000),
    "outcome" VARCHAR(40) NOT NULL,
    "failure_code" VARCHAR(80),
    "assistant_run_id" UUID,
    "extraction_run_id" UUID,

    CONSTRAINT "ai_execution_records_pkey" PRIMARY KEY ("ai_execution_record_id"),
    CONSTRAINT "ai_execution_records_task_check" CHECK ("task" IN (
      'TAILORING_PROPOSAL',
      'ADJUDICATION_FOCUSED_QUESTION',
      'ADJUDICATION_PROPOSAL',
      'ORACLE_EXTRACTION_SUBMIT',
      'ORACLE_EXTRACTION_STATUS',
      'ORACLE_EXTRACTION_RESULT',
      'ORACLE_EXTRACTION_CANCEL'
    )),
    CONSTRAINT "ai_execution_records_provider_kind_check" CHECK ("provider_kind" IN ('openai', 'oracle', 'fake')),
    CONSTRAINT "ai_execution_records_outcome_check" CHECK ("outcome" IN (
      'SUCCEEDED',
      'FAILED_PROVIDER',
      'FAILED_MALFORMED_OUTPUT',
      'FAILED_EMPTY_OUTPUT',
      'CANCELLED',
      'DENIED_BY_POLICY',
      'DENIED_BY_TENANT_ALLOWLIST'
    )),
    CONSTRAINT "ai_execution_records_engine_check" CHECK (length(btrim("engine")) > 0),
    CONSTRAINT "ai_execution_records_prompt_version_check" CHECK (length(btrim("prompt_template_version")) > 0),
    CONSTRAINT "ai_execution_records_input_reference_check" CHECK (
      jsonb_typeof("input_reference") = 'object'
      AND ("input_reference"->>'inputSha256') ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "ai_execution_records_exactly_one_run_check" CHECK (
      ("assistant_run_id" IS NOT NULL)::integer
      + ("extraction_run_id" IS NOT NULL)::integer = 1
    ),
    CONSTRAINT "ai_execution_records_task_run_kind_check" CHECK (
      (
        "task" IN (
          'TAILORING_PROPOSAL',
          'ADJUDICATION_FOCUSED_QUESTION',
          'ADJUDICATION_PROPOSAL'
        )
        AND "assistant_run_id" IS NOT NULL
        AND "extraction_run_id" IS NULL
      )
      OR
      (
        "task" IN (
          'ORACLE_EXTRACTION_SUBMIT',
          'ORACLE_EXTRACTION_STATUS',
          'ORACLE_EXTRACTION_RESULT',
          'ORACLE_EXTRACTION_CANCEL'
        )
        AND "assistant_run_id" IS NULL
        AND "extraction_run_id" IS NOT NULL
      )
    ),
    CONSTRAINT "ai_execution_records_task_provider_check" CHECK (
      (
        "task" IN (
          'TAILORING_PROPOSAL',
          'ADJUDICATION_FOCUSED_QUESTION',
          'ADJUDICATION_PROPOSAL'
        )
        AND "provider_kind" IN ('openai', 'fake')
        AND "model" IS NOT NULL
      )
      OR
      (
        "task" IN (
          'ORACLE_EXTRACTION_SUBMIT',
          'ORACLE_EXTRACTION_STATUS',
          'ORACLE_EXTRACTION_RESULT',
          'ORACLE_EXTRACTION_CANCEL'
        )
        AND "provider_kind" IN ('oracle', 'fake')
      )
    ),
    CONSTRAINT "ai_execution_records_input_run_match_check" CHECK (
      COALESCE((
        "assistant_run_id" IS NOT NULL
        AND jsonb_typeof("input_reference"->'assistantRunId') = 'string'
        AND "input_reference"->>'assistantRunId' = "assistant_run_id"::text
        AND NOT ("input_reference" ? 'extractionRunId')
      ), FALSE)
      OR
      COALESCE((
        "extraction_run_id" IS NOT NULL
        AND jsonb_typeof("input_reference"->'extractionRunId') = 'string'
        AND "input_reference"->>'extractionRunId' = "extraction_run_id"::text
        AND NOT ("input_reference" ? 'assistantRunId')
      ), FALSE)
    ),
    CONSTRAINT "ai_execution_records_retrieval_scope_check" CHECK (jsonb_typeof("retrieval_scope") = 'object'),
    CONSTRAINT "ai_execution_records_policy_context_check" CHECK (jsonb_typeof("policy_context") = 'object'),
    CONSTRAINT "ai_execution_records_citations_check" CHECK (jsonb_typeof("citations") = 'array'),
    CONSTRAINT "ai_execution_records_output_hash_check" CHECK (
      "output_hash" IS NULL OR "output_hash" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "ai_execution_records_outcome_metadata_check" CHECK (
      (
        "outcome" = 'SUCCEEDED'
        AND "output_hash" IS NOT NULL
        AND "failure_code" IS NULL
      )
      OR
      (
        "outcome" = 'CANCELLED'
        AND "failure_code" IS NULL
      )
      OR
      (
        "outcome" IN (
          'FAILED_PROVIDER',
          'FAILED_MALFORMED_OUTPUT',
          'FAILED_EMPTY_OUTPUT',
          'DENIED_BY_POLICY',
          'DENIED_BY_TENANT_ALLOWLIST'
        )
        AND "failure_code" IS NOT NULL
      )
    ),
    CONSTRAINT "ai_execution_records_latency_check" CHECK ("latency_ms" IS NULL OR "latency_ms" >= 0)
);

CREATE UNIQUE INDEX "ai_execution_records_org_id_key"
  ON "ai_execution_records" ("organization_id", "ai_execution_record_id");

CREATE INDEX "ai_execution_records_org_occurred_idx"
  ON "ai_execution_records" ("organization_id", "occurred_at");

CREATE INDEX "ai_execution_records_org_task_idx"
  ON "ai_execution_records" ("organization_id", "task");

CREATE INDEX "ai_execution_records_org_assistant_run_idx"
  ON "ai_execution_records" ("organization_id", "assistant_run_id");

CREATE UNIQUE INDEX "ai_execution_records_org_assistant_run_key"
  ON "ai_execution_records" ("organization_id", "assistant_run_id")
  WHERE "assistant_run_id" IS NOT NULL;

CREATE INDEX "ai_execution_records_org_extraction_run_idx"
  ON "ai_execution_records" ("organization_id", "extraction_run_id");

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_actor_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_actor_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_assistant_run_fkey"
  FOREIGN KEY ("organization_id", "assistant_run_id")
  REFERENCES "assistant_runs" ("organization_id", "assistant_run_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_extraction_run_fkey"
  FOREIGN KEY ("organization_id", "extraction_run_id")
  REFERENCES "extraction_runs" ("organization_id", "extraction_run_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_ai_execution_record_matches_run() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    run_model TEXT;
    run_prompt_template_version TEXT;
    run_input_sha256 TEXT;
    extraction_provider_kind TEXT;
BEGIN
    IF NEW."assistant_run_id" IS NOT NULL THEN
        SELECT "model", "prompt_template_version", "input_sha256"
          INTO run_model, run_prompt_template_version, run_input_sha256
          FROM "assistant_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id";

        IF run_model IS NULL
            OR NEW."model" IS DISTINCT FROM run_model
            OR NEW."prompt_template_version" IS DISTINCT FROM run_prompt_template_version
            OR NEW."input_reference"->>'inputSha256' IS DISTINCT FROM run_input_sha256
        THEN
            RAISE EXCEPTION 'AIExecutionRecord assistant provenance must match its immutable run';
        END IF;
    ELSE
        SELECT lower("provider_kind"::text)
          INTO extraction_provider_kind
          FROM "extraction_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "extraction_run_id" = NEW."extraction_run_id";

        IF extraction_provider_kind IS NULL
            OR NEW."provider_kind" IS DISTINCT FROM extraction_provider_kind
        THEN
            RAISE EXCEPTION 'AIExecutionRecord extraction provider must match its immutable run';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_execution_records_match_domain_run
    BEFORE INSERT ON "ai_execution_records"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ai_execution_record_matches_run();

-- ---------------------------------------------------------------------------
-- Append-only enforcement at storage layer (★ invariant).
-- Mirrors the ActivityEvent pattern.
-- ---------------------------------------------------------------------------

CREATE FUNCTION forgeops_ai_execution_records_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'AiExecutionRecord records are append-only';
END;
$$;

CREATE TRIGGER ai_execution_records_no_update_delete
    BEFORE UPDATE OR DELETE ON "ai_execution_records"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ai_execution_records_append_only();

CREATE TRIGGER ai_execution_records_no_truncate
    BEFORE TRUNCATE ON "ai_execution_records"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ai_execution_records_append_only();
