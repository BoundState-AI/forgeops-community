-- T2: Terra-high interactive adjudication helper.
--
-- The request, provider result and human disposition are separate immutable
-- records. A model call is deliberately outside every transaction: this schema
-- enforces the resulting provenance, not a long-lived database lock.

CREATE TYPE "AssistantRunFailureCode" AS ENUM (
    'MODEL_UNAVAILABLE',
    'MODEL_TIMEOUT',
    'MALFORMED_OUTPUT',
    'UNSUPPORTED_CODE'
);

CREATE TYPE "AssistantDispositionAction" AS ENUM (
    'ACCEPT',
    'EDIT_AND_ACCEPT',
    'REJECT'
);

-- Candidate keys used by the tenant-carrying keys below. They are explicit
-- because Prisma cannot express several of the corresponding composite FKs.
CREATE UNIQUE INDEX "programs_organization_id_program_id_key"
    ON "programs" ("organization_id", "program_id");
CREATE UNIQUE INDEX "projects_org_program_project_key"
    ON "projects" ("organization_id", "program_id", "project_id");
CREATE UNIQUE INDEX "requirement_sets_org_requirement_set_key"
    ON "requirement_sets" ("organization_id", "requirement_set_id");

CREATE TABLE "tailoring_schemes" (
    "tailoring_scheme_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tailoring_schemes_pkey" PRIMARY KEY ("tailoring_scheme_id")
);

CREATE TABLE "tailoring_codes" (
    "tailoring_code_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "tailoring_scheme_id" UUID NOT NULL,
    "code_id" VARCHAR(60) NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "definition" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tailoring_codes_pkey" PRIMARY KEY ("tailoring_code_id")
);

CREATE TABLE "project_scope_claims" (
    "project_scope_claim_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID,
    "statement" TEXT NOT NULL,
    "source_label" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_scope_claims_pkey" PRIMARY KEY ("project_scope_claim_id")
);

CREATE TABLE "tailoring_evidence_links" (
    "tailoring_evidence_link_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "summary" TEXT NOT NULL,
    "source_label" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tailoring_evidence_links_pkey" PRIMARY KEY ("tailoring_evidence_link_id")
);

CREATE TABLE "assistant_runs" (
    "assistant_run_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "tailoring_scheme_id" UUID NOT NULL,
    "input_assessment_id" UUID,
    "retry_of_assistant_run_id" UUID,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "model" VARCHAR(120) NOT NULL,
    "reasoning_level" VARCHAR(20) NOT NULL,
    "prompt_template_version" VARCHAR(120) NOT NULL,
    "input_snapshot" JSONB NOT NULL,
    "input_sha256" CHAR(64) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Assigned again by a BEFORE INSERT trigger. This records the actual
    -- database transaction that inserted the immutable row so deferred audit
    -- checks cannot be satisfied by an event committed earlier.
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "assistant_runs_pkey" PRIMARY KEY ("assistant_run_id"),
    CONSTRAINT "assistant_runs_model_is_terra" CHECK ("model" = 'gpt-5.6-terra'),
    CONSTRAINT "assistant_runs_reasoning_is_high" CHECK ("reasoning_level" = 'high'),
    CONSTRAINT "assistant_runs_template_nonempty" CHECK (btrim("prompt_template_version") <> ''),
    CONSTRAINT "assistant_runs_retry_is_not_self" CHECK (
        "retry_of_assistant_run_id" IS NULL
        OR "retry_of_assistant_run_id" <> "assistant_run_id"
    ),
    CONSTRAINT "assistant_runs_input_is_object" CHECK (jsonb_typeof("input_snapshot") = 'object'),
    CONSTRAINT "assistant_runs_input_sha256_format" CHECK ("input_sha256" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE "assistant_proposals" (
    "assistant_proposal_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assistant_run_id" UUID NOT NULL,
    "tailoring_scheme_id" UUID NOT NULL,
    "proposed_applicability" "Applicability" NOT NULL,
    "proposed_tailoring_code_id" VARCHAR(60),
    "proposed_rationale" TEXT,
    "identified_evidence_needs" JSONB NOT NULL,
    "possible_gap" TEXT,
    "proposed_closure_action" TEXT,
    "cited_supporting_source_text" JSONB NOT NULL,
    "assumptions" JSONB NOT NULL,
    "uncertainty" TEXT,
    -- Keep raw precision until the CHECK below can reject it. A typmod such as
    -- DECIMAL(4,3) rounds before CHECK evaluation and would silently turn an
    -- invalid model confidence into a different immutable proposal.
    "confidence" NUMERIC,
    "output_snapshot" JSONB NOT NULL,
    "output_sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "assistant_proposals_pkey" PRIMARY KEY ("assistant_proposal_id"),
    CONSTRAINT "assistant_proposals_evidence_needs_array" CHECK (jsonb_typeof("identified_evidence_needs") = 'array'),
    CONSTRAINT "assistant_proposals_citations_array" CHECK (jsonb_typeof("cited_supporting_source_text") = 'array'),
    CONSTRAINT "assistant_proposals_assumptions_array" CHECK (jsonb_typeof("assumptions") = 'array'),
    CONSTRAINT "assistant_proposals_output_is_object" CHECK (jsonb_typeof("output_snapshot") = 'object'),
    CONSTRAINT "assistant_proposals_output_sha256_format" CHECK ("output_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "assistant_proposals_confidence_range" CHECK (
        "confidence" IS NULL
        OR (
            "confidence" >= 0
            AND "confidence" <= 1
            AND "confidence" = trunc("confidence", 3)
        )
    ),
    CONSTRAINT "assistant_proposals_judgement_has_rationale" CHECK (
        ("proposed_applicability" <> 'NOT_APPLICABLE' AND "proposed_tailoring_code_id" IS NULL)
        OR ("proposed_rationale" IS NOT NULL AND btrim("proposed_rationale") <> '')
    )
);

CREATE TABLE "assistant_run_failures" (
    "assistant_run_failure_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assistant_run_id" UUID NOT NULL,
    "code" "AssistantRunFailureCode" NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "assistant_run_failures_pkey" PRIMARY KEY ("assistant_run_failure_id"),
    CONSTRAINT "assistant_run_failures_message_nonempty" CHECK (btrim("message") <> '')
);

CREATE TABLE "assistant_dispositions" (
    "assistant_disposition_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assistant_run_id" UUID NOT NULL,
    "assistant_proposal_id" UUID NOT NULL,
    "action" "AssistantDispositionAction" NOT NULL,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "tailoring_assessment_id" UUID,
    "rejection_reason" VARCHAR(2000),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "assistant_dispositions_pkey" PRIMARY KEY ("assistant_disposition_id"),
    CONSTRAINT "assistant_dispositions_action_assessment_shape" CHECK (
        ("action" = 'REJECT' AND "tailoring_assessment_id" IS NULL)
        OR ("action" IN ('ACCEPT', 'EDIT_AND_ACCEPT') AND "tailoring_assessment_id" IS NOT NULL)
    ),
    CONSTRAINT "assistant_dispositions_reason_only_on_reject" CHECK (
        "action" = 'REJECT' OR "rejection_reason" IS NULL
    )
);

-- One active scheme is an unambiguous prompt context. A new scheme replaces it
-- by changing only the administrative active flag; all run snapshots stay put.
CREATE UNIQUE INDEX "tailoring_schemes_one_active_per_project"
    ON "tailoring_schemes" ("organization_id", "project_id")
    WHERE "is_active";
CREATE UNIQUE INDEX "tailoring_schemes_organization_id_tailoring_scheme_id_key"
    ON "tailoring_schemes" ("organization_id", "tailoring_scheme_id");
CREATE UNIQUE INDEX "tailoring_schemes_org_project_scheme_key"
    ON "tailoring_schemes" ("organization_id", "project_id", "tailoring_scheme_id");
CREATE INDEX "tailoring_schemes_organization_id_project_id_is_active_idx"
    ON "tailoring_schemes" ("organization_id", "project_id", "is_active");

CREATE UNIQUE INDEX "tailoring_codes_organization_id_tailoring_code_id_key"
    ON "tailoring_codes" ("organization_id", "tailoring_code_id");
CREATE UNIQUE INDEX "tailoring_codes_org_scheme_code_key"
    ON "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id");
CREATE INDEX "tailoring_codes_organization_id_tailoring_scheme_id_idx"
    ON "tailoring_codes" ("organization_id", "tailoring_scheme_id");

CREATE UNIQUE INDEX "project_scope_claims_organization_id_project_scope_claim_id_key"
    ON "project_scope_claims" ("organization_id", "project_scope_claim_id");
CREATE INDEX "project_scope_claims_organization_id_project_id_source_requirement_id_idx"
    ON "project_scope_claims" ("organization_id", "project_id", "source_requirement_id");

CREATE UNIQUE INDEX "tailoring_evidence_links_organization_id_tailoring_evidence_link_id_key"
    ON "tailoring_evidence_links" ("organization_id", "tailoring_evidence_link_id");
CREATE INDEX "tailoring_evidence_links_organization_id_project_id_source_requirement_id_idx"
    ON "tailoring_evidence_links" ("organization_id", "project_id", "source_requirement_id");

CREATE UNIQUE INDEX "assistant_runs_organization_id_assistant_run_id_key"
    ON "assistant_runs" ("organization_id", "assistant_run_id");
CREATE UNIQUE INDEX "assistant_runs_org_run_scheme_key"
    ON "assistant_runs" ("organization_id", "assistant_run_id", "tailoring_scheme_id");
CREATE UNIQUE INDEX "assistant_runs_org_cell_run_key"
    ON "assistant_runs" (
        "organization_id", "project_id", "requirement_set_id", "source_requirement_id", "assistant_run_id"
    );
CREATE INDEX "assistant_runs_organization_id_project_id_requirement_set_id_source_requirement_id_requested_at_idx"
    ON "assistant_runs" (
        "organization_id", "project_id", "requirement_set_id", "source_requirement_id", "requested_at" DESC
    );

CREATE UNIQUE INDEX "assistant_proposals_organization_id_assistant_proposal_id_key"
    ON "assistant_proposals" ("organization_id", "assistant_proposal_id");
CREATE UNIQUE INDEX "assistant_proposals_organization_id_assistant_run_id_key"
    ON "assistant_proposals" ("organization_id", "assistant_run_id");
CREATE UNIQUE INDEX "assistant_proposals_org_run_proposal_key"
    ON "assistant_proposals" ("organization_id", "assistant_run_id", "assistant_proposal_id");
CREATE INDEX "assistant_proposals_organization_id_assistant_run_id_idx"
    ON "assistant_proposals" ("organization_id", "assistant_run_id");

CREATE UNIQUE INDEX "assistant_run_failures_organization_id_assistant_run_failure_id_key"
    ON "assistant_run_failures" ("organization_id", "assistant_run_failure_id");
CREATE UNIQUE INDEX "assistant_run_failures_organization_id_assistant_run_id_key"
    ON "assistant_run_failures" ("organization_id", "assistant_run_id");
CREATE INDEX "assistant_run_failures_organization_id_assistant_run_id_idx"
    ON "assistant_run_failures" ("organization_id", "assistant_run_id");

CREATE UNIQUE INDEX "assistant_dispositions_organization_id_assistant_disposition_id_key"
    ON "assistant_dispositions" ("organization_id", "assistant_disposition_id");
CREATE UNIQUE INDEX "assistant_dispositions_organization_id_assistant_run_id_key"
    ON "assistant_dispositions" ("organization_id", "assistant_run_id");
CREATE INDEX "assistant_dispositions_organization_id_assistant_proposal_id_idx"
    ON "assistant_dispositions" ("organization_id", "assistant_proposal_id");

-- Tenant-carrying foreign keys. Every lookup can therefore prove tenant and,
-- where relevant, project/program, source-set, or scheme agreement in storage.
ALTER TABLE "tailoring_schemes"
    ADD CONSTRAINT "tailoring_schemes_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_schemes"
    ADD CONSTRAINT "tailoring_schemes_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_codes"
    ADD CONSTRAINT "tailoring_codes_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_codes"
    ADD CONSTRAINT "tailoring_codes_scheme_id_fkey"
    FOREIGN KEY ("organization_id", "tailoring_scheme_id")
    REFERENCES "tailoring_schemes" ("organization_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_scope_claims"
    ADD CONSTRAINT "project_scope_claims_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_scope_claims"
    ADD CONSTRAINT "project_scope_claims_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_scope_claims"
    ADD CONSTRAINT "project_scope_claims_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_evidence_links"
    ADD CONSTRAINT "tailoring_evidence_links_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_evidence_links"
    ADD CONSTRAINT "tailoring_evidence_links_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_evidence_links"
    ADD CONSTRAINT "tailoring_evidence_links_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_program_id_fkey"
    FOREIGN KEY ("organization_id", "program_id") REFERENCES "programs" ("organization_id", "program_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_project_program_id_fkey"
    FOREIGN KEY ("organization_id", "program_id", "project_id")
    REFERENCES "projects" ("organization_id", "program_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_requirement_set_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_source_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id", "source_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "requirement_set_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_scheme_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "tailoring_scheme_id")
    REFERENCES "tailoring_schemes" ("organization_id", "project_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_input_assessment_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "input_assessment_id")
    REFERENCES "tailoring_assessments" ("organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_actor_person_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_retry_of_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "requirement_set_id", "source_requirement_id", "retry_of_assistant_run_id"
    ) REFERENCES "assistant_runs" (
        "organization_id", "project_id", "requirement_set_id", "source_requirement_id", "assistant_run_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assistant_proposals"
    ADD CONSTRAINT "assistant_proposals_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_proposals"
    ADD CONSTRAINT "assistant_proposals_run_scheme_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id", "tailoring_scheme_id")
    REFERENCES "assistant_runs" ("organization_id", "assistant_run_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_proposals"
    ADD CONSTRAINT "assistant_proposals_code_id_fkey"
    FOREIGN KEY ("organization_id", "tailoring_scheme_id", "proposed_tailoring_code_id")
    REFERENCES "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assistant_run_failures"
    ADD CONSTRAINT "assistant_run_failures_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_run_failures"
    ADD CONSTRAINT "assistant_run_failures_run_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id")
    REFERENCES "assistant_runs" ("organization_id", "assistant_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assistant_dispositions"
    ADD CONSTRAINT "assistant_dispositions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_dispositions"
    ADD CONSTRAINT "assistant_dispositions_run_proposal_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id", "assistant_proposal_id")
    REFERENCES "assistant_proposals" ("organization_id", "assistant_run_id", "assistant_proposal_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_dispositions"
    ADD CONSTRAINT "assistant_dispositions_actor_person_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assistant_dispositions"
    ADD CONSTRAINT "assistant_dispositions_assessment_id_fkey"
    FOREIGN KEY ("organization_id", "tailoring_assessment_id")
    REFERENCES "tailoring_assessments" ("organization_id", "tailoring_assessment_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "activity_events"
    ADD COLUMN "assistant_run_id" UUID,
    -- Prisma does not write this implementation detail. The insert trigger
    -- below stamps the actual transaction id for every new event.
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();
-- Activity events are now in the T2 governed surface. Replace the original
-- bare-person key with the tenant-carrying equivalent before assistant events
-- begin linking adjudicator activity to durable runs.
ALTER TABLE "activity_events"
    DROP CONSTRAINT "activity_events_actor_person_id_fkey";
ALTER TABLE "activity_events"
    ADD CONSTRAINT "activity_events_actor_person_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "activity_events_organization_id_assistant_run_id_idx"
    ON "activity_events" ("organization_id", "assistant_run_id");
ALTER TABLE "activity_events"
    ADD CONSTRAINT "activity_events_assistant_run_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id")
    REFERENCES "assistant_runs" ("organization_id", "assistant_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tailoring_assessments"
    ADD COLUMN "tailoring_scheme_id" UUID,
    ADD COLUMN "assistant_run_id" UUID,
    ADD COLUMN "assistant_proposal_id" UUID;
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_assistant_link_pair" CHECK (
        ("assistant_run_id" IS NULL AND "assistant_proposal_id" IS NULL)
        OR ("assistant_run_id" IS NOT NULL AND "assistant_proposal_id" IS NOT NULL)
    );
-- T1 permitted free-text codes. A normal NOT VALID CHECK would leave those
-- historical rows readable but re-check them on an unrelated supersession
-- update, which would make a legacy decision impossible to replace. The
-- targeted trigger below enforces the new invariant for inserts and for a
-- change to either relevant column, without blocking a historical row's
-- immutable lifecycle fields from being updated.
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_scheme_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "tailoring_scheme_id")
    REFERENCES "tailoring_schemes" ("organization_id", "project_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_code_id_fkey"
    FOREIGN KEY ("organization_id", "tailoring_scheme_id", "code")
    REFERENCES "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_assistant_run_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id")
    REFERENCES "assistant_runs" ("organization_id", "assistant_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_assistant_proposal_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id", "assistant_proposal_id")
    REFERENCES "assistant_proposals" ("organization_id", "assistant_run_id", "assistant_proposal_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "tailoring_assessments_organization_id_assistant_run_id_idx"
    ON "tailoring_assessments" ("organization_id", "assistant_run_id");

-- A generic ActivityEvent has no transaction identity in its public contract.
-- These private columns are stamped by the database, so an audit row committed
-- in an earlier transaction cannot satisfy a later assistant mutation merely
-- by guessing the future object UUID.
CREATE FUNCTION forgeops_assistant_capture_transaction_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER activity_events_capture_transaction_id
    BEFORE INSERT ON "activity_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER assistant_runs_capture_transaction_id
    BEFORE INSERT ON "assistant_runs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER assistant_proposals_capture_transaction_id
    BEFORE INSERT ON "assistant_proposals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER assistant_run_failures_capture_transaction_id
    BEFORE INSERT ON "assistant_run_failures"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER assistant_dispositions_capture_transaction_id
    BEFORE INSERT ON "assistant_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

-- New code-bearing assessments must name their defining scheme. This is a
-- column-targeted trigger rather than a table CHECK so legacy T1 rows with a
-- historic free-text code can still be superseded without rewriting history.
CREATE FUNCTION forgeops_tailoring_assessment_code_requires_scheme() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."code" IS NOT NULL AND NEW."tailoring_scheme_id" IS NULL THEN
        RAISE EXCEPTION 'A tailoring assessment code requires a tailoring scheme';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_assessments_code_requires_scheme
    BEFORE INSERT OR UPDATE OF "code", "tailoring_scheme_id" ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_code_requires_scheme();

-- The run cannot falsely claim what the model saw. Source requirements are
-- already whole-row immutable; this compares the stored snapshot exactly, even
-- for a direct SQL writer that bypasses every TypeScript guard.
CREATE FUNCTION forgeops_assistant_contains_transport_secret(value TEXT) RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    AS $$
    SELECT value ~* '\m(?:sk|rk|pk|sess|key)-[A-Za-z0-9_-]{12,}\M'
        OR value ~* 'https?://[^[:space:]"''<>]*(?:X-Amz-(?:Algorithm|Credential|Signature|Security-Token)|X-Goog-Signature|(?:[?&](?:Signature|sig|se)=))'
$$;

-- `z.string().trim().min(1).max(n)` is the normal form of assistant-owned
-- free text. Enforce the stored form too: otherwise raw SQL could commit a
-- proposal that later fails its shared contract on read, or could make the
-- database's exact-context reconstruction disagree with the service.
CREATE FUNCTION forgeops_assistant_js_trim(value TEXT) RETURNS TEXT
    LANGUAGE sql
    IMMUTABLE
    STRICT
    PARALLEL SAFE
    AS $$
    SELECT btrim(value, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
$$;

CREATE FUNCTION forgeops_assistant_optional_trimmed_text_is_valid(
    value TEXT,
    maximum_length INTEGER
) RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    AS $$
    SELECT value IS NULL
        OR (
            char_length(value) BETWEEN 1 AND maximum_length
            AND value = forgeops_assistant_js_trim(value)
        )
$$;

CREATE FUNCTION forgeops_assistant_text_array_is_valid(
    value JSONB,
    minimum_items INTEGER,
    maximum_items INTEGER,
    maximum_item_length INTEGER,
    require_trimmed_text BOOLEAN
) RETURNS boolean
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
BEGIN
    IF jsonb_typeof(value) <> 'array'
        OR jsonb_array_length(value) < minimum_items
        OR jsonb_array_length(value) > maximum_items
    THEN
        RETURN false;
    END IF;

    RETURN NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(value) AS item(value)
         WHERE jsonb_typeof(item.value) <> 'string'
            OR char_length(item.value #>> '{}') < 1
            OR char_length(item.value #>> '{}') > maximum_item_length
            OR (
                require_trimmed_text
                AND item.value #>> '{}' IS DISTINCT FROM forgeops_assistant_js_trim(item.value #>> '{}')
            )
    );
END;
$$;

CREATE FUNCTION forgeops_assistant_input_snapshot_shape_is_valid(value JSONB) RETURNS boolean
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
DECLARE
    permitted_keys TEXT[] := ARRAY[
        'organizationId', 'programId', 'projectId', 'requirementSetId',
        'sourceRequirementId', 'requirement', 'currentAssessment',
        'tailoringScheme', 'scopeClaims', 'evidenceSummaries',
        'humanQuestion', 'additionalContext'
    ];
BEGIN
    IF jsonb_typeof(value) <> 'object'
        OR NOT (value ?& permitted_keys)
        OR (value - permitted_keys) <> '{}'::jsonb
        OR jsonb_typeof(value -> 'requirement') <> 'object'
        OR jsonb_typeof(value -> 'tailoringScheme') <> 'object'
        OR jsonb_typeof(value -> 'scopeClaims') <> 'array'
        OR jsonb_typeof(value -> 'evidenceSummaries') <> 'array'
        OR COALESCE(jsonb_typeof(value -> 'currentAssessment'), 'missing') NOT IN ('object', 'null')
        OR COALESCE(jsonb_typeof(value -> 'humanQuestion'), 'missing') NOT IN ('string', 'null')
        OR COALESCE(jsonb_typeof(value -> 'additionalContext'), 'missing') NOT IN ('string', 'null')
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'humanQuestion', 8000)
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'additionalContext', 8000)
    THEN
        RETURN false;
    END IF;

    RETURN true;
END;
$$;

ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_input_snapshot_shape_is_valid"
    CHECK (forgeops_assistant_input_snapshot_shape_is_valid("input_snapshot"));

ALTER TABLE "assistant_proposals"
    ADD CONSTRAINT "assistant_proposals_structured_fields_are_valid" CHECK (
        forgeops_assistant_optional_trimmed_text_is_valid("proposed_tailoring_code_id", 60)
        AND forgeops_assistant_optional_trimmed_text_is_valid("proposed_rationale", 12000)
        AND forgeops_assistant_text_array_is_valid("identified_evidence_needs", 0, 50, 2000, true)
        AND forgeops_assistant_optional_trimmed_text_is_valid("possible_gap", 8000)
        AND forgeops_assistant_optional_trimmed_text_is_valid("proposed_closure_action", 8000)
        AND forgeops_assistant_text_array_is_valid("cited_supporting_source_text", 1, 20, 12000, false)
        AND forgeops_assistant_text_array_is_valid("assumptions", 0, 50, 2000, true)
        AND forgeops_assistant_optional_trimmed_text_is_valid("uncertainty", 4000)
    );

CREATE FUNCTION forgeops_assistant_context_text_is_safe(value TEXT) RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
    AS $$
    SELECT NOT COALESCE(forgeops_assistant_contains_transport_secret(value), false)
$$;

-- A redacted run snapshot must still be a faithful copy of the stored scheme,
-- scope and evidence context. Reject credentials and presigned URLs at the
-- mutable context boundary instead of allowing a redacted service snapshot to
-- diverge from those database rows.
CREATE FUNCTION forgeops_assistant_context_row_is_safe() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    valid BOOLEAN;
BEGIN
    IF TG_TABLE_NAME = 'tailoring_schemes' THEN
        valid := forgeops_assistant_optional_trimmed_text_is_valid(NEW."name", 160)
            AND forgeops_assistant_optional_trimmed_text_is_valid(NEW."description", 2000)
            AND forgeops_assistant_context_text_is_safe(NEW."name")
            AND forgeops_assistant_context_text_is_safe(NEW."description");
    ELSIF TG_TABLE_NAME = 'tailoring_codes' THEN
        valid := forgeops_assistant_optional_trimmed_text_is_valid(NEW."code_id", 60)
            AND forgeops_assistant_optional_trimmed_text_is_valid(NEW."label", 160)
            AND forgeops_assistant_optional_trimmed_text_is_valid(NEW."definition", 8000)
            AND forgeops_assistant_context_text_is_safe(NEW."code_id")
            AND forgeops_assistant_context_text_is_safe(NEW."label")
            AND forgeops_assistant_context_text_is_safe(NEW."definition");
    ELSIF TG_TABLE_NAME = 'project_scope_claims' THEN
        valid := forgeops_assistant_optional_trimmed_text_is_valid(NEW."statement", 8000)
            AND forgeops_assistant_optional_trimmed_text_is_valid(NEW."source_label", 300)
            AND forgeops_assistant_context_text_is_safe(NEW."statement")
            AND forgeops_assistant_context_text_is_safe(NEW."source_label");
    ELSE
        valid := forgeops_assistant_optional_trimmed_text_is_valid(NEW."summary", 8000)
            AND forgeops_assistant_optional_trimmed_text_is_valid(NEW."source_label", 300)
            AND forgeops_assistant_context_text_is_safe(NEW."summary")
            AND forgeops_assistant_context_text_is_safe(NEW."source_label");
    END IF;

    IF NOT valid THEN
        RAISE EXCEPTION 'Tailoring assistant context must be normalized and must not contain credentials or presigned URLs';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_schemes_context_is_safe
    BEFORE INSERT OR UPDATE OF "name", "description" ON "tailoring_schemes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_context_row_is_safe();
CREATE TRIGGER tailoring_codes_context_is_safe
    BEFORE INSERT ON "tailoring_codes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_context_row_is_safe();
CREATE TRIGGER project_scope_claims_context_is_safe
    BEFORE INSERT ON "project_scope_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_context_row_is_safe();
CREATE TRIGGER tailoring_evidence_links_context_is_safe
    BEFORE INSERT ON "tailoring_evidence_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_context_row_is_safe();

CREATE FUNCTION forgeops_assistant_run_input_matches_source() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    source_row "source_requirements"%ROWTYPE;
    source_snapshot JSONB;
    scheme_row "tailoring_schemes"%ROWTYPE;
    scheme_snapshot JSONB;
    scope_claims_snapshot JSONB;
    evidence_summaries_snapshot JSONB;
    assessment_row "tailoring_assessments"%ROWTYPE;
    assessment_snapshot JSONB;
BEGIN
    -- Immutable source text and historical assessment values must remain exact
    -- for reconstruction. The rest is assistant-controlled/context text and
    -- must never carry a credential or expiring signed URL into this new run.
    IF forgeops_assistant_contains_transport_secret(
        (NEW."input_snapshot" - 'requirement' - 'currentAssessment')::text
    ) THEN
        RAISE EXCEPTION 'AssistantRun input snapshot must not persist credentials or presigned URLs';
    END IF;

    SELECT * INTO source_row
      FROM "source_requirements"
     WHERE "organization_id" = NEW."organization_id"
       AND "requirement_set_id" = NEW."requirement_set_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AssistantRun source requirement is unavailable in its stated tenant and set';
    END IF;

    source_snapshot := jsonb_build_object(
        'id', source_row."source_requirement_id"::text,
        'organizationId', source_row."organization_id"::text,
        'documentRevisionId', source_row."document_revision_id"::text,
        'sourceTag', source_row."source_tag",
        'verbatimText', source_row."verbatim_text",
        'sourceModality', source_row."source_modality",
        'locator', jsonb_build_object(
            'page', source_row."locator_page",
            'section', source_row."locator_section",
            'additional', source_row."locator_additional"
        ),
        'parentId', source_row."parent_source_requirement_id"::text,
        'ordinal', source_row."ordinal",
        'provenance', source_row."provenance"::text,
        'createdAt', to_char(
            date_trunc('milliseconds', source_row."created_at" AT TIME ZONE 'UTC'),
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        )
    );

    IF NEW."input_snapshot" #>> '{organizationId}' IS DISTINCT FROM NEW."organization_id"::text
        OR NEW."input_snapshot" #>> '{programId}' IS DISTINCT FROM NEW."program_id"::text
        OR NEW."input_snapshot" #>> '{projectId}' IS DISTINCT FROM NEW."project_id"::text
        OR NEW."input_snapshot" #>> '{requirementSetId}' IS DISTINCT FROM NEW."requirement_set_id"::text
        OR NEW."input_snapshot" #>> '{sourceRequirementId}' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" #>> '{requirement,id}' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" #>> '{tailoringScheme,id}' IS DISTINCT FROM NEW."tailoring_scheme_id"::text
        OR NEW."input_snapshot" #>> '{currentAssessment,id}' IS DISTINCT FROM NEW."input_assessment_id"::text
    THEN
        RAISE EXCEPTION 'AssistantRun input snapshot identity does not match its persisted references';
    END IF;

    IF NEW."input_snapshot" -> 'requirement' IS DISTINCT FROM source_snapshot THEN
        RAISE EXCEPTION 'AssistantRun requirement snapshot must exactly match immutable SourceRequirement %', NEW."source_requirement_id";
    END IF;

    -- A run must capture the active scheme, every code definition, and every
    -- relevant stored scope/evidence item as they existed when it was
    -- requested. This prevents a raw writer from fabricating context the model
    -- never saw while preserving the exact, historic snapshot after later
    -- administration changes the active scheme.
    SELECT * INTO scheme_row
      FROM "tailoring_schemes"
     WHERE "organization_id" = NEW."organization_id"
       AND "project_id" = NEW."project_id"
       AND "tailoring_scheme_id" = NEW."tailoring_scheme_id";

    IF NOT FOUND OR NOT scheme_row."is_active" THEN
        RAISE EXCEPTION 'AssistantRun must use the active tailoring scheme for its project';
    END IF;

    SELECT jsonb_build_object(
        'id', scheme_row."tailoring_scheme_id"::text,
        'projectId', scheme_row."project_id"::text,
        'name', scheme_row."name",
        'description', scheme_row."description",
        'codes', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', code."code_id",
                    'label', code."label",
                    'definition', code."definition"
                ) ORDER BY code."code_id", code."tailoring_code_id"
            )
              FROM "tailoring_codes" code
             WHERE code."organization_id" = NEW."organization_id"
               AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
        ), '[]'::jsonb)
    ) INTO scheme_snapshot;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', claim."project_scope_claim_id"::text,
            'projectId', claim."project_id"::text,
            'sourceRequirementId', claim."source_requirement_id"::text,
            'statement', claim."statement",
            'sourceLabel', claim."source_label"
        ) ORDER BY claim."created_at", claim."project_scope_claim_id"
    ), '[]'::jsonb) INTO scope_claims_snapshot
      FROM "project_scope_claims" claim
     WHERE claim."organization_id" = NEW."organization_id"
       AND claim."project_id" = NEW."project_id"
       AND (
           claim."source_requirement_id" IS NULL
           OR claim."source_requirement_id" = NEW."source_requirement_id"
       );

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', evidence."tailoring_evidence_link_id"::text,
            'projectId', evidence."project_id"::text,
            'sourceRequirementId', evidence."source_requirement_id"::text,
            'summary', evidence."summary",
            'sourceLabel', evidence."source_label"
        ) ORDER BY evidence."created_at", evidence."tailoring_evidence_link_id"
    ), '[]'::jsonb) INTO evidence_summaries_snapshot
      FROM "tailoring_evidence_links" evidence
     WHERE evidence."organization_id" = NEW."organization_id"
       AND evidence."project_id" = NEW."project_id"
       AND evidence."source_requirement_id" = NEW."source_requirement_id";

    IF NEW."input_snapshot" -> 'tailoringScheme' IS DISTINCT FROM scheme_snapshot
        OR NEW."input_snapshot" -> 'scopeClaims' IS DISTINCT FROM scope_claims_snapshot
        OR NEW."input_snapshot" -> 'evidenceSummaries' IS DISTINCT FROM evidence_summaries_snapshot
    THEN
        RAISE EXCEPTION 'AssistantRun context snapshot must exactly match the selected scheme, scope claims, and evidence summaries';
    END IF;

    IF NEW."input_assessment_id" IS NULL THEN
        IF NEW."input_snapshot" -> 'currentAssessment' IS DISTINCT FROM 'null'::jsonb THEN
            RAISE EXCEPTION 'AssistantRun input snapshot falsely names a current assessment';
        END IF;

        IF EXISTS (
            SELECT 1 FROM "tailoring_assessments"
             WHERE "organization_id" = NEW."organization_id"
               AND "project_id" = NEW."project_id"
               AND "source_requirement_id" = NEW."source_requirement_id"
               AND "superseded_at" IS NULL
        ) THEN
            RAISE EXCEPTION 'AssistantRun input snapshot omitted the current matrix assessment';
        END IF;
    ELSE
        SELECT * INTO assessment_row
          FROM "tailoring_assessments"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "tailoring_assessment_id" = NEW."input_assessment_id"
           AND "superseded_at" IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'AssistantRun input assessment must be the current assessment for its matrix cell';
        END IF;

        assessment_snapshot := jsonb_build_object(
            'id', assessment_row."tailoring_assessment_id"::text,
            'organizationId', assessment_row."organization_id"::text,
            'projectId', assessment_row."project_id"::text,
            'sourceRequirementId', assessment_row."source_requirement_id"::text,
            'applicability', assessment_row."applicability"::text,
            'tailoringSchemeId', assessment_row."tailoring_scheme_id"::text,
            'code', assessment_row."code",
            'rationale', assessment_row."rationale",
            'adjudicatedByPersonId', assessment_row."adjudicated_by_person_id"::text,
            'adjudicatedAt', to_char(
                date_trunc('milliseconds', assessment_row."adjudicated_at" AT TIME ZONE 'UTC'),
                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
            ),
            'supersedesAssessmentId', assessment_row."supersedes_assessment_id"::text,
            'supersededAt', NULL,
            'assistantRunId', assessment_row."assistant_run_id"::text,
            'assistantProposalId', assessment_row."assistant_proposal_id"::text
        );

        IF NEW."input_snapshot" -> 'currentAssessment' IS DISTINCT FROM assessment_snapshot THEN
            RAISE EXCEPTION 'AssistantRun current-assessment snapshot must exactly match the current matrix assessment';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assistant_runs_input_matches_source
    BEFORE INSERT ON "assistant_runs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_run_input_matches_source();

CREATE FUNCTION forgeops_assistant_run_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'AssistantRun % is immutable; retry creates a linked new run', OLD."assistant_run_id";
END;
$$;

CREATE TRIGGER assistant_runs_immutable
    BEFORE UPDATE OR DELETE ON "assistant_runs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_run_immutable();

-- Proposal and failure are mutually exclusive terminal records. Locking the
-- parent run serializes competing direct writers as well as normal service work.
CREATE FUNCTION forgeops_assistant_run_allows_terminal_result() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM 1 FROM "assistant_runs"
      WHERE "organization_id" = NEW."organization_id"
        AND "assistant_run_id" = NEW."assistant_run_id"
      FOR UPDATE;

    IF TG_TABLE_NAME = 'assistant_proposals' THEN
        IF EXISTS (
            SELECT 1 FROM "assistant_run_failures"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        ) THEN
            RAISE EXCEPTION 'AssistantRun % already has a terminal failure', NEW."assistant_run_id";
        END IF;
    ELSIF EXISTS (
        SELECT 1 FROM "assistant_proposals"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id"
    ) THEN
        RAISE EXCEPTION 'AssistantRun % already has a terminal proposal', NEW."assistant_run_id";
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assistant_proposals_one_terminal_result
    BEFORE INSERT ON "assistant_proposals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_run_allows_terminal_result();
CREATE TRIGGER assistant_run_failures_one_terminal_result
    BEFORE INSERT ON "assistant_run_failures"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_run_allows_terminal_result();

-- A citation is evidence only if it is an exact excerpt from the immutable
-- requirement supplied to the model. The service checks too; this closes raw SQL.
CREATE FUNCTION forgeops_assistant_proposal_citations_match_source() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    source_text TEXT;
BEGIN
    -- The output snapshot is the reconstructable model proposal. Keep it in
    -- exact lockstep with the immutable columns rather than trusting a raw
    -- writer to supply two consistent representations.
    IF NEW."output_snapshot" IS DISTINCT FROM jsonb_build_object(
        'proposedApplicability', NEW."proposed_applicability"::text,
        'proposedTailoringCodeId', NEW."proposed_tailoring_code_id",
        'proposedRationale', NEW."proposed_rationale",
        'identifiedEvidenceNeeds', NEW."identified_evidence_needs",
        'possibleGap', NEW."possible_gap",
        'proposedClosureAction', NEW."proposed_closure_action",
        'citedSupportingSourceText', NEW."cited_supporting_source_text",
        'assumptions', NEW."assumptions",
        'uncertainty', NEW."uncertainty",
        'confidence', NEW."confidence"
    ) THEN
        RAISE EXCEPTION 'AssistantProposal output snapshot must exactly match its immutable proposal fields';
    END IF;

    IF forgeops_assistant_contains_transport_secret(
        (NEW."output_snapshot" - 'citedSupportingSourceText')::text
    ) THEN
        RAISE EXCEPTION 'AssistantProposal must not persist credentials or presigned URLs';
    END IF;

    SELECT requirement."verbatim_text" INTO source_text
      FROM "assistant_runs" run
      JOIN "source_requirements" requirement
        ON requirement."organization_id" = run."organization_id"
       AND requirement."requirement_set_id" = run."requirement_set_id"
       AND requirement."source_requirement_id" = run."source_requirement_id"
     WHERE run."organization_id" = NEW."organization_id"
       AND run."assistant_run_id" = NEW."assistant_run_id";

    IF jsonb_array_length(NEW."cited_supporting_source_text") = 0 THEN
        RAISE EXCEPTION 'AssistantProposal requires at least one supporting source citation';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements_text(NEW."cited_supporting_source_text") AS citation(text)
         WHERE btrim(citation.text) = '' OR position(citation.text IN source_text) = 0
    ) THEN
        RAISE EXCEPTION 'AssistantProposal citations must be exact excerpts of the immutable source requirement';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assistant_proposals_citations_match_source
    BEFORE INSERT ON "assistant_proposals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_proposal_citations_match_source();

CREATE FUNCTION forgeops_assistant_failure_message_is_safe() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF forgeops_assistant_contains_transport_secret(NEW."message") THEN
        RAISE EXCEPTION 'AssistantRunFailure must not persist credentials or presigned URLs';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assistant_run_failures_safe_message
    BEFORE INSERT ON "assistant_run_failures"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_failure_message_is_safe();

CREATE FUNCTION forgeops_assistant_immutable_record() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% is immutable and cannot be changed or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER tailoring_codes_immutable
    BEFORE UPDATE OR DELETE ON "tailoring_codes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();
CREATE TRIGGER project_scope_claims_immutable
    BEFORE UPDATE OR DELETE ON "project_scope_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();
CREATE TRIGGER tailoring_evidence_links_immutable
    BEFORE UPDATE OR DELETE ON "tailoring_evidence_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();
CREATE TRIGGER assistant_proposals_immutable
    BEFORE UPDATE OR DELETE ON "assistant_proposals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();
CREATE TRIGGER assistant_run_failures_immutable
    BEFORE UPDATE OR DELETE ON "assistant_run_failures"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();
CREATE TRIGGER assistant_dispositions_immutable
    BEFORE UPDATE OR DELETE ON "assistant_dispositions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_immutable_record();

CREATE TRIGGER tailoring_codes_no_truncate
    BEFORE TRUNCATE ON "tailoring_codes"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER project_scope_claims_no_truncate
    BEFORE TRUNCATE ON "project_scope_claims"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER tailoring_evidence_links_no_truncate
    BEFORE TRUNCATE ON "tailoring_evidence_links"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER assistant_runs_no_truncate
    BEFORE TRUNCATE ON "assistant_runs"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER assistant_proposals_no_truncate
    BEFORE TRUNCATE ON "assistant_proposals"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER assistant_run_failures_no_truncate
    BEFORE TRUNCATE ON "assistant_run_failures"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER assistant_dispositions_no_truncate
    BEFORE TRUNCATE ON "assistant_dispositions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();

-- Same-transaction audit is a database contract, not merely a store convention.
CREATE FUNCTION forgeops_assistant_requires_activity_event() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_action TEXT;
    run_id UUID;
    expected_object_type TEXT;
    expected_object_id UUID;
    expected_actor_person_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'assistant_runs' THEN
        expected_action := 'tailoring.assistant.requested';
        run_id := NEW."assistant_run_id";
        expected_object_type := 'AssistantRun';
        expected_object_id := NEW."assistant_run_id";
        expected_actor_person_id := NEW."actor_person_id";
    ELSIF TG_TABLE_NAME = 'assistant_proposals' THEN
        expected_action := 'tailoring.assistant.proposed';
        run_id := NEW."assistant_run_id";
        expected_object_type := 'AssistantProposal';
        expected_object_id := NEW."assistant_proposal_id";
        SELECT "actor_person_id" INTO expected_actor_person_id
          FROM "assistant_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id";
    ELSE
        expected_action := 'tailoring.assistant.failed';
        run_id := NEW."assistant_run_id";
        expected_object_type := 'AssistantRunFailure';
        expected_object_id := NEW."assistant_run_failure_id";
        SELECT "actor_person_id" INTO expected_actor_person_id
          FROM "assistant_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id";
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = run_id
           AND "action" = expected_action
           AND "object_type" = expected_object_type
           AND "object_id" = expected_object_id
           AND "actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND "transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION '% requires ActivityEvent % in the same transaction', TG_TABLE_NAME, expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER assistant_runs_require_activity_event
    AFTER INSERT ON "assistant_runs"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_requires_activity_event();
CREATE CONSTRAINT TRIGGER assistant_proposals_require_activity_event
    AFTER INSERT ON "assistant_proposals"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_requires_activity_event();
CREATE CONSTRAINT TRIGGER assistant_run_failures_require_activity_event
    AFTER INSERT ON "assistant_run_failures"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_requires_activity_event();

-- Accepted assessments and dispositions are a single provenance unit. The
-- deferred checks allow the store to insert the assessment, disposition and
-- audit event in a natural order, but reject a raw partial write at COMMIT.
CREATE FUNCTION forgeops_assistant_disposition_integrity() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    assessment_row "tailoring_assessments"%ROWTYPE;
    proposal_row "assistant_proposals"%ROWTYPE;
    run_project_id UUID;
    run_requirement_id UUID;
    run_input_assessment_id UUID;
    expected_action TEXT;
BEGIN
    SELECT * INTO proposal_row
      FROM "assistant_proposals"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id"
       AND "assistant_proposal_id" = NEW."assistant_proposal_id";
    SELECT "project_id", "source_requirement_id", "input_assessment_id"
      INTO run_project_id, run_requirement_id, run_input_assessment_id
      FROM "assistant_runs"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id";

    IF NEW."action" = 'REJECT' THEN
        expected_action := 'tailoring.assistant.rejected';
    ELSE
        SELECT * INTO assessment_row
          FROM "tailoring_assessments"
         WHERE "organization_id" = NEW."organization_id"
           AND "tailoring_assessment_id" = NEW."tailoring_assessment_id";

        IF NOT FOUND
            OR assessment_row."assistant_run_id" IS DISTINCT FROM NEW."assistant_run_id"
            OR assessment_row."assistant_proposal_id" IS DISTINCT FROM NEW."assistant_proposal_id"
            OR assessment_row."project_id" IS DISTINCT FROM run_project_id
            OR assessment_row."source_requirement_id" IS DISTINCT FROM run_requirement_id
            OR assessment_row."adjudicated_by_person_id" IS DISTINCT FROM NEW."actor_person_id"
            OR assessment_row."tailoring_scheme_id" IS DISTINCT FROM proposal_row."tailoring_scheme_id"
            OR assessment_row."superseded_at" IS NOT NULL
        THEN
            RAISE EXCEPTION 'AssistantDisposition assessment must be the assistant-linked decision for the same matrix cell';
        END IF;

        IF assessment_row."supersedes_assessment_id" IS DISTINCT FROM run_input_assessment_id THEN
            RAISE EXCEPTION 'AssistantDisposition assessment must supersede the assessment captured by AssistantRun';
        END IF;

        IF NEW."action" = 'ACCEPT'
            AND (
                assessment_row."applicability" IS DISTINCT FROM proposal_row."proposed_applicability"
                OR assessment_row."code" IS DISTINCT FROM proposal_row."proposed_tailoring_code_id"
                OR assessment_row."rationale" IS DISTINCT FROM proposal_row."proposed_rationale"
            )
        THEN
            RAISE EXCEPTION 'ACCEPT must apply the immutable proposal unchanged; use EDIT_AND_ACCEPT for human changes';
        END IF;

        expected_action := CASE
            WHEN NEW."action" = 'ACCEPT' THEN 'tailoring.assistant.accepted'
            ELSE 'tailoring.assistant.edited_and_accepted'
        END;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id"
           AND "action" = expected_action
           AND "object_type" = 'AssistantDisposition'
           AND "object_id" = NEW."assistant_disposition_id"
           AND "actor_person_id" IS NOT DISTINCT FROM NEW."actor_person_id"
           AND "transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION 'AssistantDisposition requires ActivityEvent % in the same transaction', expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_assistant_assessment_requires_disposition() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."assistant_run_id" IS NOT NULL
        AND NOT EXISTS (
            SELECT 1 FROM "assistant_dispositions"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
               AND "assistant_proposal_id" = NEW."assistant_proposal_id"
               AND "tailoring_assessment_id" = NEW."tailoring_assessment_id"
        )
    THEN
        RAISE EXCEPTION 'An assistant-linked assessment requires a matching human AssistantDisposition';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER assistant_dispositions_validate_at_commit
    AFTER INSERT ON "assistant_dispositions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_disposition_integrity();
CREATE CONSTRAINT TRIGGER assistant_assessments_require_disposition_at_commit
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_assessment_requires_disposition();
