-- M3.4: relationship suggestion proposals + relationship AI provenance.

-- Allow relationship-suggestion runs alongside conversational/draft runs.
ALTER TABLE "ai_interaction_runs"
  DROP CONSTRAINT IF EXISTS "ai_interaction_runs_kind_check";
ALTER TABLE "ai_interaction_runs"
  ADD CONSTRAINT "ai_interaction_runs_kind_check"
  CHECK ("kind" IN ('CONVERSATIONAL_ANSWER', 'DECISION_DRAFT_PROPOSAL', 'RELATIONSHIP_SUGGESTION'));

ALTER TABLE "ai_interaction_runs"
  DROP CONSTRAINT IF EXISTS "ai_interaction_runs_query_class_check";
ALTER TABLE "ai_interaction_runs"
  ADD CONSTRAINT "ai_interaction_runs_query_class_check"
  CHECK ("query_class" IN (
    'GENERAL_RETRIEVAL',
    'WHAT_IS_WAITING_ON_ME',
    'DECISION_RECORD_DRAFT',
    'RELATIONSHIP_SUGGESTION'
  ));

-- Expand execution task allowlists for suggestion/analysis tasks.
ALTER TABLE "ai_execution_records"
  DROP CONSTRAINT IF EXISTS "ai_execution_records_task_check",
  DROP CONSTRAINT IF EXISTS "ai_execution_records_task_run_kind_check",
  DROP CONSTRAINT IF EXISTS "ai_execution_records_task_provider_check";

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
    'DECISION_DRAFT_PROPOSAL',
    'RELATIONSHIP_SUGGESTION'
  ));

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_task_run_kind_check" CHECK (
    (
      "task" IN (
        'TAILORING_PROPOSAL',
        'ADJUDICATION_FOCUSED_QUESTION',
        'ADJUDICATION_PROPOSAL'
      )
      AND "assistant_run_id" IS NOT NULL
      AND "extraction_run_id" IS NULL
      AND "ai_interaction_run_id" IS NULL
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
      AND "ai_interaction_run_id" IS NULL
    )
    OR
    (
      "task" IN (
        'CONVERSATIONAL_ANSWER',
        'DECISION_DRAFT_PROPOSAL',
        'RELATIONSHIP_SUGGESTION'
      )
      AND "assistant_run_id" IS NULL
      AND "extraction_run_id" IS NULL
      AND "ai_interaction_run_id" IS NOT NULL
    )
  );

ALTER TABLE "ai_execution_records"
  ADD CONSTRAINT "ai_execution_records_task_provider_check" CHECK (
    (
      "task" IN (
        'TAILORING_PROPOSAL',
        'ADJUDICATION_FOCUSED_QUESTION',
        'ADJUDICATION_PROPOSAL',
        'CONVERSATIONAL_ANSWER',
        'DECISION_DRAFT_PROPOSAL',
        'RELATIONSHIP_SUGGESTION'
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
  );

-- Allow decision drafts and relationship suggestions on ai_draft_proposals.
ALTER TABLE "ai_draft_proposals"
  DROP CONSTRAINT IF EXISTS "ai_draft_proposals_kind_check";
ALTER TABLE "ai_draft_proposals"
  ADD CONSTRAINT "ai_draft_proposals_kind_check"
  CHECK ("kind" IN ('DECISION_RECORD_DRAFT', 'RELATIONSHIP_SUGGESTION'));

-- Decision drafts remain one proposal per run/execution; relationship suggestions may batch.
DROP INDEX IF EXISTS "ai_draft_proposals_org_run_key";
DROP INDEX IF EXISTS "ai_draft_proposals_org_execution_key";

CREATE UNIQUE INDEX "ai_draft_proposals_decision_org_run_key"
  ON "ai_draft_proposals" ("organization_id", "ai_interaction_run_id")
  WHERE "kind" = 'DECISION_RECORD_DRAFT';

CREATE UNIQUE INDEX "ai_draft_proposals_decision_org_execution_key"
  ON "ai_draft_proposals" ("organization_id", "ai_execution_record_id")
  WHERE "kind" = 'DECISION_RECORD_DRAFT';

CREATE INDEX "ai_draft_proposals_org_run_idx"
  ON "ai_draft_proposals" ("organization_id", "ai_interaction_run_id");

CREATE INDEX "ai_draft_proposals_org_execution_idx"
  ON "ai_draft_proposals" ("organization_id", "ai_execution_record_id");

CREATE UNIQUE INDEX "ai_draft_proposals_relationship_payload_unique"
  ON "ai_draft_proposals" ("organization_id", "ai_execution_record_id", "payload_sha256")
  WHERE "kind" = 'RELATIONSHIP_SUGGESTION';

-- Replace draft-proposal execution validator to accept both proposal tasks.
CREATE OR REPLACE FUNCTION forgeops_validate_ai_draft_proposal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    execution_task TEXT;
    execution_outcome TEXT;
    execution_run_id UUID;
    execution_output_hash TEXT;
    expected_task TEXT;
BEGIN
    IF NEW."kind" = 'DECISION_RECORD_DRAFT' THEN
      expected_task := 'DECISION_DRAFT_PROPOSAL';
    ELSIF NEW."kind" = 'RELATIONSHIP_SUGGESTION' THEN
      expected_task := 'RELATIONSHIP_SUGGESTION';
    ELSE
      RAISE EXCEPTION 'AiDraftProposal kind is not supported';
    END IF;

    SELECT "task", "outcome", "ai_interaction_run_id", "output_hash"
      INTO execution_task, execution_outcome, execution_run_id, execution_output_hash
      FROM "ai_execution_records"
     WHERE "organization_id" = NEW."organization_id"
       AND "ai_execution_record_id" = NEW."ai_execution_record_id";

    IF execution_task IS DISTINCT FROM expected_task
       OR execution_outcome IS DISTINCT FROM 'SUCCEEDED'
       OR execution_run_id IS DISTINCT FROM NEW."ai_interaction_run_id"
       OR execution_output_hash IS DISTINCT FROM NEW."provider_output_sha256"
    THEN
      RAISE EXCEPTION 'AiDraftProposal must match its successful drafting execution';
    END IF;
    RETURN NEW;
END;
$$;

-- Relationship AI provenance columns.
ALTER TABLE "relationships"
  ADD COLUMN IF NOT EXISTS "originating_ai_execution_record_id" UUID,
  ADD COLUMN IF NOT EXISTS "originating_ai_proposal_id" UUID;

ALTER TABLE "relationships"
  DROP CONSTRAINT IF EXISTS "relationships_ai_provenance_pair_check";
ALTER TABLE "relationships"
  ADD CONSTRAINT "relationships_ai_provenance_pair_check"
  CHECK (
    ("originating_ai_execution_record_id" IS NULL) = ("originating_ai_proposal_id" IS NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS "relationships_org_ai_proposal_unique"
  ON "relationships" ("organization_id", "originating_ai_proposal_id")
  WHERE "originating_ai_proposal_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "relationships_org_ai_execution_idx"
  ON "relationships" ("organization_id", "originating_ai_execution_record_id");

ALTER TABLE "relationships"
  DROP CONSTRAINT IF EXISTS "relationships_ai_execution_fkey";
ALTER TABLE "relationships"
  ADD CONSTRAINT "relationships_ai_execution_fkey"
  FOREIGN KEY ("organization_id", "originating_ai_execution_record_id")
  REFERENCES "ai_execution_records" ("organization_id", "ai_execution_record_id")
  ON DELETE RESTRICT;

ALTER TABLE "relationships"
  DROP CONSTRAINT IF EXISTS "relationships_ai_proposal_fkey";
ALTER TABLE "relationships"
  ADD CONSTRAINT "relationships_ai_proposal_fkey"
  FOREIGN KEY ("organization_id", "originating_ai_proposal_id")
  REFERENCES "ai_draft_proposals" ("organization_id", "ai_draft_proposal_id")
  ON DELETE RESTRICT;

-- Acceptance validator: single-use proposal, matching execution, not rejected, fresh citations, correct kind.
CREATE OR REPLACE FUNCTION forgeops_validate_relationship_ai_acceptance() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    proposal_execution_id UUID;
    proposal_kind TEXT;
    rejection_exists BOOLEAN;
    proposal_payload JSONB;
    proposal_citations JSONB;
    citation JSONB;
    citation_kind TEXT;
    citation_is_fresh BOOLEAN;
    source_cited BOOLEAN;
    target_cited BOOLEAN;
BEGIN
    IF NEW."originating_ai_proposal_id" IS NULL THEN
      RETURN NEW;
    END IF;

    SELECT proposal."ai_execution_record_id",
           proposal."kind",
           EXISTS (
             SELECT 1
               FROM "ai_draft_proposal_rejections" rejection
              WHERE rejection."organization_id" = proposal."organization_id"
                AND rejection."ai_draft_proposal_id" = proposal."ai_draft_proposal_id"
           ),
           proposal."payload",
           proposal."citations"
      INTO proposal_execution_id,
           proposal_kind,
           rejection_exists,
           proposal_payload,
           proposal_citations
      FROM "ai_draft_proposals" proposal
     WHERE proposal."organization_id" = NEW."organization_id"
       AND proposal."ai_draft_proposal_id" = NEW."originating_ai_proposal_id"
     FOR UPDATE;

    IF proposal_execution_id IS NULL
       OR proposal_kind IS DISTINCT FROM 'RELATIONSHIP_SUGGESTION'
       OR proposal_execution_id IS DISTINCT FROM NEW."originating_ai_execution_record_id"
       OR rejection_exists
    THEN
      RAISE EXCEPTION 'Relationship AI provenance is invalid or already rejected';
    END IF;

    IF jsonb_typeof(proposal_payload) IS DISTINCT FROM 'object'
       OR NEW."type" IS DISTINCT FROM proposal_payload->>'relationshipType'
       OR NEW."source_object_type" IS DISTINCT FROM proposal_payload#>>'{source,objectType}'
       OR NEW."source_object_id"::TEXT IS DISTINCT FROM proposal_payload#>>'{source,objectId}'
       OR NEW."source_revision_kind" IS DISTINCT FROM proposal_payload#>>'{source,revision,kind}'
       OR NEW."source_revision_ref" IS DISTINCT FROM NULLIF(
         proposal_payload#>'{source,revision}',
         'null'::JSONB
       )
       OR NEW."target_object_type" IS DISTINCT FROM proposal_payload#>>'{target,objectType}'
       OR NEW."target_object_id"::TEXT IS DISTINCT FROM proposal_payload#>>'{target,objectId}'
       OR NEW."target_revision_kind" IS DISTINCT FROM proposal_payload#>>'{target,revision,kind}'
       OR NEW."target_revision_ref" IS DISTINCT FROM NULLIF(
         proposal_payload#>'{target,revision}',
         'null'::JSONB
       )
    THEN
      RAISE EXCEPTION 'Relationship does not match its immutable AI proposal';
    END IF;

    IF jsonb_typeof(proposal_citations) IS DISTINCT FROM 'array'
       OR jsonb_array_length(proposal_citations) = 0
    THEN
      RAISE EXCEPTION 'Relationship AI proposal citations are invalid';
    END IF;

    SELECT EXISTS (
             SELECT 1
               FROM jsonb_array_elements(proposal_citations) endpoint_citation
              WHERE endpoint_citation->>'recordId' = NEW."source_object_id"::TEXT
                AND endpoint_citation->>'recordKind' = CASE NEW."source_object_type"
                  WHEN 'WorkItem' THEN 'WORK_ITEM'
                  WHEN 'SourceRequirement' THEN 'SOURCE_REQUIREMENT'
                  WHEN 'Document' THEN 'DOCUMENT'
                  WHEN 'Person' THEN 'PERSON'
                  WHEN 'Decision' THEN 'DECISION'
                  ELSE NULL
                END
           ),
           EXISTS (
             SELECT 1
               FROM jsonb_array_elements(proposal_citations) endpoint_citation
              WHERE endpoint_citation->>'recordId' = NEW."target_object_id"::TEXT
                AND endpoint_citation->>'recordKind' = CASE NEW."target_object_type"
                  WHEN 'WorkItem' THEN 'WORK_ITEM'
                  WHEN 'SourceRequirement' THEN 'SOURCE_REQUIREMENT'
                  WHEN 'Document' THEN 'DOCUMENT'
                  WHEN 'Person' THEN 'PERSON'
                  WHEN 'Decision' THEN 'DECISION'
                  ELSE NULL
                END
           )
      INTO source_cited, target_cited;

    IF NOT source_cited OR NOT target_cited THEN
      RAISE EXCEPTION 'Relationship AI proposal must cite both typed endpoints';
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
      ELSIF citation_kind = 'DOCUMENT' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "documents" cited_document
          JOIN "document_revisions" cited_revision
            ON cited_revision."organization_id" = cited_document."organization_id"
           AND cited_revision."document_id" = cited_document."document_id"
         WHERE cited_document."organization_id" = NEW."organization_id"
           AND cited_document."document_id" = (citation->>'recordId')::UUID
           AND cited_revision."document_revision_id" = (citation->>'revisionId')::UUID
           AND NOT EXISTS (
             SELECT 1
               FROM "document_revisions" newer_revision
              WHERE newer_revision."organization_id" = cited_revision."organization_id"
                AND newer_revision."document_id" = cited_revision."document_id"
                AND (
                  newer_revision."created_at" > cited_revision."created_at"
                  OR (
                    newer_revision."created_at" = cited_revision."created_at"
                    AND newer_revision."document_revision_id" > cited_revision."document_revision_id"
                  )
                )
           )
         FOR SHARE OF cited_document, cited_revision;
      ELSIF citation_kind = 'PERSON' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "people" cited_person
         WHERE cited_person."organization_id" = NEW."organization_id"
           AND cited_person."person_id" = (citation->>'recordId')::UUID
           AND cited_person."status" = 'ACTIVE'
         FOR SHARE OF cited_person;
      ELSIF citation_kind = 'DECISION' THEN
        SELECT TRUE
          INTO citation_is_fresh
          FROM "decisions" cited_decision
          JOIN "decision_revisions" cited_revision
            ON cited_revision."organization_id" = cited_decision."organization_id"
           AND cited_revision."decision_id" = cited_decision."decision_id"
         WHERE cited_decision."organization_id" = NEW."organization_id"
           AND cited_decision."decision_id" = (citation->>'recordId')::UUID
           AND cited_revision."decision_revision_id" = (citation->>'revisionId')::UUID
           AND NOT EXISTS (
             SELECT 1
               FROM "decision_revisions" newer_revision
              WHERE newer_revision."organization_id" = cited_revision."organization_id"
                AND newer_revision."decision_id" = cited_revision."decision_id"
                AND newer_revision."revision_number" > cited_revision."revision_number"
           )
         FOR SHARE OF cited_decision, cited_revision;
      ELSE
        RAISE EXCEPTION 'Relationship AI proposal citation kind is invalid';
      END IF;

      IF NOT COALESCE(citation_is_fresh, FALSE) THEN
        RAISE EXCEPTION 'Relationship AI proposal citation is stale';
      END IF;
    END LOOP;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS relationships_validate_ai_provenance ON "relationships";
CREATE TRIGGER relationships_validate_ai_provenance
  BEFORE INSERT ON "relationships"
  FOR EACH ROW EXECUTE FUNCTION forgeops_validate_relationship_ai_acceptance();

-- Rejection path must also block relationship-accepted proposals (extend M3.3 disposition lock).
CREATE OR REPLACE FUNCTION forgeops_validate_ai_proposal_rejection() RETURNS trigger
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
           OR EXISTS (
             SELECT 1
               FROM "relationships" relationship
              WHERE relationship."organization_id" = proposal."organization_id"
                AND relationship."originating_ai_proposal_id" = proposal."ai_draft_proposal_id"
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
