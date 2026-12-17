-- M3.3 Conversational retrieval and non-authoritative drafting.
-- Adds immutable interaction runs/results/proposals/rejections, extends the
-- governed AI ledger, and makes proposal acceptance an atomic human action.

CREATE TABLE "ai_interaction_runs" (
    "ai_interaction_run_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "query_class" VARCHAR(60) NOT NULL,
    "retrieval_scope" JSONB NOT NULL,
    "input_sha256" CHAR(64) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_interaction_runs_pkey" PRIMARY KEY ("ai_interaction_run_id"),
    CONSTRAINT "ai_interaction_runs_kind_check" CHECK (
      "kind" IN ('CONVERSATIONAL_ANSWER', 'DECISION_DRAFT_PROPOSAL')
    ),
    CONSTRAINT "ai_interaction_runs_query_class_check" CHECK (
      "query_class" IN ('GENERAL_RETRIEVAL', 'DECISION_RECORD_DRAFT')
    ),
    CONSTRAINT "ai_interaction_runs_scope_check" CHECK (jsonb_typeof("retrieval_scope") = 'object'),
    CONSTRAINT "ai_interaction_runs_input_hash_check" CHECK ("input_sha256" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "ai_interaction_runs_org_id_key"
  ON "ai_interaction_runs" ("organization_id", "ai_interaction_run_id");
CREATE INDEX "ai_interaction_runs_org_actor_requested_idx"
  ON "ai_interaction_runs" ("organization_id", "actor_person_id", "requested_at");

ALTER TABLE "ai_interaction_runs"
  ADD CONSTRAINT "ai_interaction_runs_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_interaction_runs"
  ADD CONSTRAINT "ai_interaction_runs_actor_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_interaction_runs"
  ADD CONSTRAINT "ai_interaction_runs_actor_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_execution_records"
  ADD COLUMN "ai_interaction_run_id" UUID;

ALTER TABLE "ai_execution_records"
  DROP CONSTRAINT "ai_execution_records_task_check",
  DROP CONSTRAINT "ai_execution_records_exactly_one_run_check",
  DROP CONSTRAINT "ai_execution_records_task_run_kind_check",
  DROP CONSTRAINT "ai_execution_records_task_provider_check",
  DROP CONSTRAINT "ai_execution_records_input_run_match_check";

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_task_check" CHECK ("task" IN (
    'TAILORING_PROPOSAL',
    'ADJUDICATION_FOCUSED_QUESTION',
    'ADJUDICATION_PROPOSAL',
    'ORACLE_EXTRACTION_SUBMIT',
    'ORACLE_EXTRACTION_STATUS',
    'ORACLE_EXTRACTION_RESULT',
    'ORACLE_EXTRACTION_CANCEL',
    'CONVERSATIONAL_ANSWER',
    'DECISION_DRAFT_PROPOSAL'
  )),
  ADD CONSTRAINT "ai_execution_records_exactly_one_run_check" CHECK (
    ("assistant_run_id" IS NOT NULL)::integer
    + ("extraction_run_id" IS NOT NULL)::integer
    + ("ai_interaction_run_id" IS NOT NULL)::integer = 1
  ),
  ADD CONSTRAINT "ai_execution_records_task_run_kind_check" CHECK (
    (
      "task" IN ('TAILORING_PROPOSAL', 'ADJUDICATION_FOCUSED_QUESTION', 'ADJUDICATION_PROPOSAL')
      AND "assistant_run_id" IS NOT NULL
      AND "extraction_run_id" IS NULL
      AND "ai_interaction_run_id" IS NULL
    ) OR (
      "task" IN ('ORACLE_EXTRACTION_SUBMIT', 'ORACLE_EXTRACTION_STATUS', 'ORACLE_EXTRACTION_RESULT', 'ORACLE_EXTRACTION_CANCEL')
      AND "assistant_run_id" IS NULL
      AND "extraction_run_id" IS NOT NULL
      AND "ai_interaction_run_id" IS NULL
    ) OR (
      "task" IN ('CONVERSATIONAL_ANSWER', 'DECISION_DRAFT_PROPOSAL')
      AND "assistant_run_id" IS NULL
      AND "extraction_run_id" IS NULL
      AND "ai_interaction_run_id" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "ai_execution_records_task_provider_check" CHECK (
    (
      "task" IN (
        'TAILORING_PROPOSAL',
        'ADJUDICATION_FOCUSED_QUESTION',
        'ADJUDICATION_PROPOSAL',
        'CONVERSATIONAL_ANSWER',
        'DECISION_DRAFT_PROPOSAL'
      )
      AND "provider_kind" IN ('openai', 'fake')
      AND "model" IS NOT NULL
    ) OR (
      "task" IN ('ORACLE_EXTRACTION_SUBMIT', 'ORACLE_EXTRACTION_STATUS', 'ORACLE_EXTRACTION_RESULT', 'ORACLE_EXTRACTION_CANCEL')
      AND "provider_kind" IN ('oracle', 'fake')
    )
  ),
  ADD CONSTRAINT "ai_execution_records_input_run_match_check" CHECK (
    COALESCE((
      "assistant_run_id" IS NOT NULL
      AND jsonb_typeof("input_reference"->'assistantRunId') = 'string'
      AND "input_reference"->>'assistantRunId' = "assistant_run_id"::text
      AND NOT ("input_reference" ? 'extractionRunId')
      AND NOT ("input_reference" ? 'aiInteractionRunId')
    ), FALSE)
    OR COALESCE((
      "extraction_run_id" IS NOT NULL
      AND jsonb_typeof("input_reference"->'extractionRunId') = 'string'
      AND "input_reference"->>'extractionRunId' = "extraction_run_id"::text
      AND NOT ("input_reference" ? 'assistantRunId')
      AND NOT ("input_reference" ? 'aiInteractionRunId')
    ), FALSE)
    OR COALESCE((
      "ai_interaction_run_id" IS NOT NULL
      AND jsonb_typeof("input_reference"->'aiInteractionRunId') = 'string'
      AND "input_reference"->>'aiInteractionRunId' = "ai_interaction_run_id"::text
      AND NOT ("input_reference" ? 'assistantRunId')
      AND NOT ("input_reference" ? 'extractionRunId')
    ), FALSE)
  );

CREATE UNIQUE INDEX "ai_execution_records_org_interaction_run_key"
  ON "ai_execution_records" ("organization_id", "ai_interaction_run_id");
CREATE INDEX "ai_execution_records_org_interaction_run_idx"
  ON "ai_execution_records" ("organization_id", "ai_interaction_run_id");

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_interaction_run_fkey"
  FOREIGN KEY ("organization_id", "ai_interaction_run_id")
  REFERENCES "ai_interaction_runs" ("organization_id", "ai_interaction_run_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION forgeops_ai_execution_record_matches_run() RETURNS trigger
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
    ELSIF NEW."ai_interaction_run_id" IS NOT NULL THEN
        SELECT "input_sha256"
          INTO run_input_sha256
          FROM "ai_interaction_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "ai_interaction_run_id" = NEW."ai_interaction_run_id";

        IF run_input_sha256 IS NULL
            OR NEW."input_reference"->>'inputSha256' IS DISTINCT FROM run_input_sha256
        THEN
            RAISE EXCEPTION 'AIExecutionRecord interaction provenance must match its immutable run';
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

CREATE TABLE "ai_interaction_results" (
    "ai_interaction_result_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ai_interaction_run_id" UUID NOT NULL,
    "ai_execution_record_id" UUID NOT NULL,
    "output" JSONB NOT NULL,
    "output_sha256" CHAR(64) NOT NULL,
    "citations" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_interaction_results_pkey" PRIMARY KEY ("ai_interaction_result_id"),
    CONSTRAINT "ai_interaction_results_output_check" CHECK (jsonb_typeof("output") = 'object'),
    CONSTRAINT "ai_interaction_results_output_hash_check" CHECK ("output_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "ai_interaction_results_citations_check" CHECK (jsonb_typeof("citations") = 'array')
);

CREATE UNIQUE INDEX "ai_interaction_results_org_id_key"
  ON "ai_interaction_results" ("organization_id", "ai_interaction_result_id");
CREATE UNIQUE INDEX "ai_interaction_results_org_run_key"
  ON "ai_interaction_results" ("organization_id", "ai_interaction_run_id");
CREATE UNIQUE INDEX "ai_interaction_results_org_execution_key"
  ON "ai_interaction_results" ("organization_id", "ai_execution_record_id");

CREATE TABLE "ai_draft_proposals" (
    "ai_draft_proposal_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ai_interaction_run_id" UUID NOT NULL,
    "ai_execution_record_id" UUID NOT NULL,
    "kind" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_sha256" CHAR(64) NOT NULL,
    "provider_output_sha256" CHAR(64) NOT NULL,
    "citations" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_draft_proposals_pkey" PRIMARY KEY ("ai_draft_proposal_id"),
    CONSTRAINT "ai_draft_proposals_kind_check" CHECK ("kind" = 'DECISION_RECORD_DRAFT'),
    CONSTRAINT "ai_draft_proposals_payload_check" CHECK (jsonb_typeof("payload") = 'object'),
    CONSTRAINT "ai_draft_proposals_payload_hash_check" CHECK ("payload_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "ai_draft_proposals_provider_hash_check" CHECK ("provider_output_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "ai_draft_proposals_citations_check" CHECK (jsonb_typeof("citations") = 'array')
);

CREATE UNIQUE INDEX "ai_draft_proposals_org_id_key"
  ON "ai_draft_proposals" ("organization_id", "ai_draft_proposal_id");
CREATE UNIQUE INDEX "ai_draft_proposals_org_run_key"
  ON "ai_draft_proposals" ("organization_id", "ai_interaction_run_id");
CREATE UNIQUE INDEX "ai_draft_proposals_org_execution_key"
  ON "ai_draft_proposals" ("organization_id", "ai_execution_record_id");

ALTER TABLE "ai_interaction_results"
  ADD CONSTRAINT "ai_interaction_results_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_interaction_results_interaction_run_fkey"
  FOREIGN KEY ("organization_id", "ai_interaction_run_id")
  REFERENCES "ai_interaction_runs" ("organization_id", "ai_interaction_run_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_interaction_results_execution_record_fkey"
  FOREIGN KEY ("organization_id", "ai_execution_record_id")
  REFERENCES "ai_execution_records" ("organization_id", "ai_execution_record_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ai_draft_proposals"
  ADD CONSTRAINT "ai_draft_proposals_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_draft_proposals_interaction_run_fkey"
  FOREIGN KEY ("organization_id", "ai_interaction_run_id")
  REFERENCES "ai_interaction_runs" ("organization_id", "ai_interaction_run_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_draft_proposals_execution_record_fkey"
  FOREIGN KEY ("organization_id", "ai_execution_record_id")
  REFERENCES "ai_execution_records" ("organization_id", "ai_execution_record_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "decision_revisions"
  ADD COLUMN "originating_ai_execution_record_id" UUID,
  ADD COLUMN "originating_ai_proposal_id" UUID,
  ADD CONSTRAINT "decision_revisions_ai_provenance_pair_check" CHECK (
    ("originating_ai_execution_record_id" IS NULL) = ("originating_ai_proposal_id" IS NULL)
  );

CREATE UNIQUE INDEX "decision_revisions_org_ai_proposal_unique"
  ON "decision_revisions" ("organization_id", "originating_ai_proposal_id");

ALTER TABLE "decision_revisions"
  ADD CONSTRAINT "decision_revisions_ai_execution_fkey"
  FOREIGN KEY ("organization_id", "originating_ai_execution_record_id")
  REFERENCES "ai_execution_records" ("organization_id", "ai_execution_record_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "decision_revisions_ai_proposal_fkey"
  FOREIGN KEY ("organization_id", "originating_ai_proposal_id")
  REFERENCES "ai_draft_proposals" ("organization_id", "ai_draft_proposal_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ai_draft_proposal_rejections" (
    "ai_draft_proposal_rejection_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "ai_draft_proposal_id" UUID NOT NULL,
    "rejected_by_person_id" UUID NOT NULL,
    "rejected_by_session_id" UUID,
    "reason" VARCHAR(2000) NOT NULL,
    "rejected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_draft_proposal_rejections_pkey" PRIMARY KEY ("ai_draft_proposal_rejection_id"),
    CONSTRAINT "ai_draft_proposal_rejections_reason_check" CHECK (length(btrim("reason")) > 0)
);

CREATE UNIQUE INDEX "ai_draft_proposal_rejections_org_id_key"
  ON "ai_draft_proposal_rejections" ("organization_id", "ai_draft_proposal_rejection_id");
CREATE UNIQUE INDEX "ai_draft_proposal_rejections_org_proposal_unique"
  ON "ai_draft_proposal_rejections" ("organization_id", "ai_draft_proposal_id");
CREATE INDEX "ai_draft_proposal_rejections_org_rejected_idx"
  ON "ai_draft_proposal_rejections" ("organization_id", "rejected_at");

ALTER TABLE "ai_draft_proposal_rejections"
  ADD CONSTRAINT "ai_draft_proposal_rejections_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_draft_proposal_rejections_proposal_fkey"
  FOREIGN KEY ("organization_id", "ai_draft_proposal_id")
  REFERENCES "ai_draft_proposals" ("organization_id", "ai_draft_proposal_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_draft_proposal_rejections_person_fkey"
  FOREIGN KEY ("organization_id", "rejected_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ai_draft_proposal_rejections_session_fkey"
  FOREIGN KEY ("organization_id", "rejected_by_person_id", "rejected_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_validate_ai_interaction_result() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    execution_task TEXT;
    execution_outcome TEXT;
    execution_run_id UUID;
    execution_output_hash TEXT;
BEGIN
    SELECT "task", "outcome", "ai_interaction_run_id", "output_hash"
      INTO execution_task, execution_outcome, execution_run_id, execution_output_hash
      FROM "ai_execution_records"
     WHERE "organization_id" = NEW."organization_id"
       AND "ai_execution_record_id" = NEW."ai_execution_record_id";

    IF execution_task IS DISTINCT FROM 'CONVERSATIONAL_ANSWER'
       OR execution_outcome IS DISTINCT FROM 'SUCCEEDED'
       OR execution_run_id IS DISTINCT FROM NEW."ai_interaction_run_id"
       OR execution_output_hash IS DISTINCT FROM NEW."output_sha256"
    THEN
      RAISE EXCEPTION 'AIInteractionResult must match its successful conversational execution';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_interaction_results_validate_execution
  BEFORE INSERT ON "ai_interaction_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_validate_ai_interaction_result();

CREATE FUNCTION forgeops_validate_ai_draft_proposal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    execution_task TEXT;
    execution_outcome TEXT;
    execution_run_id UUID;
    execution_output_hash TEXT;
BEGIN
    SELECT "task", "outcome", "ai_interaction_run_id", "output_hash"
      INTO execution_task, execution_outcome, execution_run_id, execution_output_hash
      FROM "ai_execution_records"
     WHERE "organization_id" = NEW."organization_id"
       AND "ai_execution_record_id" = NEW."ai_execution_record_id";

    IF execution_task IS DISTINCT FROM 'DECISION_DRAFT_PROPOSAL'
       OR execution_outcome IS DISTINCT FROM 'SUCCEEDED'
       OR execution_run_id IS DISTINCT FROM NEW."ai_interaction_run_id"
       OR execution_output_hash IS DISTINCT FROM NEW."provider_output_sha256"
    THEN
      RAISE EXCEPTION 'AiDraftProposal must match its successful drafting execution';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_draft_proposals_validate_execution
  BEFORE INSERT ON "ai_draft_proposals"
  FOR EACH ROW EXECUTE FUNCTION forgeops_validate_ai_draft_proposal();

CREATE FUNCTION forgeops_validate_ai_proposal_acceptance() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    proposal_execution_id UUID;
    rejection_exists BOOLEAN;
    proposal_citations JSONB;
    citation JSONB;
    citation_kind TEXT;
    citation_is_fresh BOOLEAN;
BEGIN
    IF NEW."originating_ai_proposal_id" IS NULL THEN
      RETURN NEW;
    END IF;

    SELECT proposal."ai_execution_record_id",
           EXISTS (
             SELECT 1
               FROM "ai_draft_proposal_rejections" rejection
              WHERE rejection."organization_id" = proposal."organization_id"
                AND rejection."ai_draft_proposal_id" = proposal."ai_draft_proposal_id"
           ),
           proposal."citations"
      INTO proposal_execution_id, rejection_exists, proposal_citations
      FROM "ai_draft_proposals" proposal
     WHERE proposal."organization_id" = NEW."organization_id"
       AND proposal."ai_draft_proposal_id" = NEW."originating_ai_proposal_id"
     FOR UPDATE;

    IF proposal_execution_id IS NULL
       OR proposal_execution_id IS DISTINCT FROM NEW."originating_ai_execution_record_id"
       OR rejection_exists
    THEN
      RAISE EXCEPTION 'DecisionRevision AI provenance is invalid or already rejected';
    END IF;

    IF jsonb_typeof(proposal_citations) IS DISTINCT FROM 'array'
       OR jsonb_array_length(proposal_citations) = 0
    THEN
      RAISE EXCEPTION 'DecisionRevision AI proposal citations are invalid';
    END IF;

    FOR citation IN SELECT value FROM jsonb_array_elements(proposal_citations)
    LOOP
      citation_kind := citation->>'recordKind';
      citation_is_fresh := FALSE;

      IF citation_kind = 'WORK_ITEM' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "work_items" current_work
          JOIN "work_item_version_snapshots" cited_snapshot
            ON cited_snapshot."organization_id" = current_work."organization_id"
           AND cited_snapshot."work_item_id" = current_work."work_item_id"
         WHERE current_work."organization_id" = NEW."organization_id"
           AND current_work."work_item_id" = (citation->>'recordId')::UUID
           AND cited_snapshot."work_item_version_snapshot_id" = (citation->>'revisionId')::UUID
           AND current_work."version" = cited_snapshot."version"
         FOR SHARE OF current_work, cited_snapshot;
      ELSIF citation_kind = 'SOURCE_REQUIREMENT' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "source_requirements" cited_requirement
         WHERE cited_requirement."organization_id" = NEW."organization_id"
           AND cited_requirement."source_requirement_id" = (citation->>'recordId')::UUID
           AND cited_requirement."document_revision_id" = (citation->>'revisionId')::UUID
         FOR SHARE OF cited_requirement;
      ELSIF citation_kind = 'NARRATIVE_DOCUMENT' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "narrative_document_drafts" current_draft
          JOIN "narrative_document_artifacts" cited_artifact
            ON cited_artifact."organization_id" = current_draft."organization_id"
           AND cited_artifact."narrative_document_draft_id" = current_draft."narrative_document_draft_id"
         WHERE current_draft."organization_id" = NEW."organization_id"
           AND current_draft."narrative_document_draft_id" = (citation->>'recordId')::UUID
           AND cited_artifact."narrative_document_artifact_id" = (citation->>'revisionId')::UUID
           AND current_draft."version" = cited_artifact."version"
         FOR SHARE OF current_draft, cited_artifact;
      ELSE
        RAISE EXCEPTION 'DecisionRevision AI proposal citation kind is invalid';
      END IF;

      IF NOT COALESCE(citation_is_fresh, FALSE) THEN
        RAISE EXCEPTION 'DecisionRevision AI proposal citation is stale';
      END IF;
    END LOOP;

    RETURN NEW;
END;
$$;

CREATE TRIGGER decision_revisions_validate_ai_provenance
  BEFORE INSERT ON "decision_revisions"
  FOR EACH ROW EXECUTE FUNCTION forgeops_validate_ai_proposal_acceptance();

CREATE FUNCTION forgeops_validate_ai_proposal_rejection() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    proposal_exists BOOLEAN;
    acceptance_exists BOOLEAN;
BEGIN
    SELECT TRUE,
           EXISTS (
             SELECT 1
               FROM "decision_revisions" revision
              WHERE revision."organization_id" = proposal."organization_id"
                AND revision."originating_ai_proposal_id" = proposal."ai_draft_proposal_id"
           )
      INTO proposal_exists, acceptance_exists
      FROM "ai_draft_proposals" proposal
     WHERE proposal."organization_id" = NEW."organization_id"
       AND proposal."ai_draft_proposal_id" = NEW."ai_draft_proposal_id"
     FOR UPDATE;

    IF NOT COALESCE(proposal_exists, FALSE) OR acceptance_exists THEN
      RAISE EXCEPTION 'AiDraftProposal rejection is invalid or already accepted';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_draft_proposal_rejections_validate_disposition
  BEFORE INSERT ON "ai_draft_proposal_rejections"
  FOR EACH ROW EXECUTE FUNCTION forgeops_validate_ai_proposal_rejection();

CREATE FUNCTION forgeops_ai_interactions_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'AI interaction records are append-only';
END;
$$;

CREATE TRIGGER ai_interaction_runs_no_update_delete
  BEFORE UPDATE OR DELETE ON "ai_interaction_runs"
  FOR EACH ROW EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_interaction_runs_no_truncate
  BEFORE TRUNCATE ON "ai_interaction_runs"
  FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_interaction_results_no_update_delete
  BEFORE UPDATE OR DELETE ON "ai_interaction_results"
  FOR EACH ROW EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_interaction_results_no_truncate
  BEFORE TRUNCATE ON "ai_interaction_results"
  FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_draft_proposals_no_update_delete
  BEFORE UPDATE OR DELETE ON "ai_draft_proposals"
  FOR EACH ROW EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_draft_proposals_no_truncate
  BEFORE TRUNCATE ON "ai_draft_proposals"
  FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_draft_proposal_rejections_no_update_delete
  BEFORE UPDATE OR DELETE ON "ai_draft_proposal_rejections"
  FOR EACH ROW EXECUTE FUNCTION forgeops_ai_interactions_append_only();
CREATE TRIGGER ai_draft_proposal_rejections_no_truncate
  BEFORE TRUNCATE ON "ai_draft_proposal_rejections"
  FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ai_interactions_append_only();
