-- D-0054 Phase 1: generic adjudication-session synthetic vertical.
--
-- This migration is deliberately additive. It gives one previously
-- unassessed synthetic requirement a native, tenant-scoped adjudication
-- workspace without writing or reinterpreting any legacy tailoring assessment.

CREATE TYPE "assistant_run_kind" AS ENUM (
    'TAILORING_PROPOSAL',
    'ADJUDICATION_ADVISOR'
);
CREATE TYPE "adjudication_session_state" AS ENUM ('DRAFT', 'IN_REVIEW', 'FROZEN', 'SUPERSEDED');
CREATE TYPE "session_claim_kind" AS ENUM (
    'SCOPE_BASIS',
    'CONTEXT',
    'READINESS_BASIS',
    'AUTHORITY_BASIS',
    'OTHER'
);
CREATE TYPE "session_claim_confidence" AS ENUM ('CONFIRMED', 'ASSUMED', 'TBD');
CREATE TYPE "session_claim_approval_state" AS ENUM ('DRAFT', 'APPROVED', 'REJECTED', 'SUPERSEDED');
CREATE TYPE "advisor_turn_kind" AS ENUM (
    'ASSISTANT_QUESTION',
    'HUMAN_ANSWER',
    'ASSISTANT_PROPOSAL'
);
CREATE TYPE "requirement_judgment_dimension" AS ENUM (
    'CONTRACT_DISPOSITION',
    'EXECUTION_READINESS',
    'RESPONSIBILITY_AUTHORITY'
);
CREATE TYPE "work_package_state" AS ENUM (
    'PROPOSED', 'ACCEPTED', 'CONFIRMED', 'CLOSED', 'SUPERSEDED'
);
CREATE TYPE "action_record_state" AS ENUM (
    'PROPOSED', 'ACCEPTED', 'CONFIRMED', 'CLOSED', 'SUPERSEDED'
);

CREATE TABLE "engagement_packs" (
    "engagement_pack_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "engagement_packs_pkey" PRIMARY KEY ("engagement_pack_id"),
    CONSTRAINT "engagement_packs_name_nonempty" CHECK (btrim("name") <> '')
);

CREATE TABLE "engagement_pack_revisions" (
    "engagement_pack_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "engagement_pack_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_document_revision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "configuration" JSONB NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "supersedes_engagement_pack_revision_id" UUID,
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "engagement_pack_revisions_pkey" PRIMARY KEY ("engagement_pack_revision_id"),
    CONSTRAINT "engagement_pack_revisions_revision_positive" CHECK ("revision" > 0),
    CONSTRAINT "engagement_pack_revisions_configuration_object" CHECK (jsonb_typeof("configuration") = 'object'),
    CONSTRAINT "engagement_pack_revisions_content_sha256_format" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "engagement_pack_revisions_not_self_superseding" CHECK (
        "supersedes_engagement_pack_revision_id" IS NULL
        OR "supersedes_engagement_pack_revision_id" <> "engagement_pack_revision_id"
    )
);

CREATE TABLE "adjudication_sessions" (
    "adjudication_session_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "source_document_revision_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "engagement_pack_revision_id" UUID NOT NULL,
    "tailoring_scheme_id" UUID NOT NULL,
    "state" "adjudication_session_state" NOT NULL DEFAULT 'IN_REVIEW',
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frozen_by_person_id" UUID,
    "frozen_at" TIMESTAMPTZ(6),
    "superseded_at" TIMESTAMPTZ(6),
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "adjudication_sessions_pkey" PRIMARY KEY ("adjudication_session_id"),
    CONSTRAINT "adjudication_sessions_frozen_shape" CHECK (
        ("state" = 'FROZEN' AND "frozen_by_person_id" IS NOT NULL AND "frozen_at" IS NOT NULL)
        OR ("state" <> 'FROZEN' AND "frozen_by_person_id" IS NULL AND "frozen_at" IS NULL)
    ),
    CONSTRAINT "adjudication_sessions_superseded_shape" CHECK (
        ("state" = 'SUPERSEDED' AND "superseded_at" IS NOT NULL)
        OR ("state" <> 'SUPERSEDED' AND "superseded_at" IS NULL)
    )
);

CREATE TABLE "session_claims" (
    "session_claim_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID,
    "logical_id" UUID NOT NULL,
    "kind" "session_claim_kind" NOT NULL,
    "statement" TEXT NOT NULL,
    "structured_value" JSONB NOT NULL DEFAULT '{}'::JSONB,
    "source_label" VARCHAR(300),
    "source_document_revision_id" UUID,
    "evidence_document_revision_id" UUID,
    "confidence" "session_claim_confidence" NOT NULL,
    "approval_state" "session_claim_approval_state" NOT NULL,
    "owner_person_id" UUID,
    "effective_at" TIMESTAMPTZ(6),
    "approved_by_person_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_by_person_id" UUID NOT NULL,
    "created_session_id" UUID,
    "supersedes_claim_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "session_claims_pkey" PRIMARY KEY ("session_claim_id"),
    CONSTRAINT "session_claims_statement_nonempty" CHECK (btrim("statement") <> ''),
    CONSTRAINT "session_claims_structured_value_object" CHECK (jsonb_typeof("structured_value") = 'object'),
    CONSTRAINT "session_claims_not_self_superseding" CHECK (
        "supersedes_claim_id" IS NULL OR "supersedes_claim_id" <> "session_claim_id"
    )
);

CREATE TABLE "advisor_turns" (
    "advisor_turn_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "kind" "advisor_turn_kind" NOT NULL,
    "reply_to_advisor_turn_id" UUID,
    "assistant_run_id" UUID,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "rendered_message" TEXT NOT NULL,
    "message_sha256" CHAR(64) NOT NULL,
    "output_snapshot" JSONB,
    "output_sha256" CHAR(64),
    "proposed_applicability" "Applicability",
    "proposed_tailoring_scheme_id" UUID,
    "proposed_tailoring_code_id" VARCHAR(60),
    "proposed_rationale" TEXT,
    "identified_evidence_needs" JSONB,
    "possible_gap" TEXT,
    "proposed_closure_action" TEXT,
    "cited_supporting_source_text" JSONB,
    "assumptions" JSONB,
    "uncertainty" TEXT,
    "confidence" NUMERIC,
    "proposed_work_package_title" VARCHAR(200),
    "proposed_work_package_objective" TEXT,
    "proposed_action_title" VARCHAR(200),
    "proposed_action_description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "advisor_turns_pkey" PRIMARY KEY ("advisor_turn_id"),
    CONSTRAINT "advisor_turns_message_nonempty" CHECK ("rendered_message" <> ''),
    CONSTRAINT "advisor_turns_message_sha256_format" CHECK ("message_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "advisor_turns_output_sha256_format" CHECK (
        "output_sha256" IS NULL OR "output_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "advisor_turns_confidence_range" CHECK (
        "confidence" IS NULL OR (
            "confidence" >= 0 AND "confidence" <= 1 AND "confidence" = trunc("confidence", 3)
        )
    )
);

CREATE TABLE "work_packages" (
    "work_package_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "advisor_proposal_turn_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "objective" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}'::JSONB,
    "state" "work_package_state" NOT NULL DEFAULT 'PROPOSED',
    "created_by_person_id" UUID NOT NULL,
    "accepted_by_person_id" UUID,
    "accepted_at" TIMESTAMPTZ(6),
    "confirmed_by_person_id" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "work_packages_pkey" PRIMARY KEY ("work_package_id"),
    CONSTRAINT "work_packages_title_nonempty" CHECK (btrim("title") <> ''),
    CONSTRAINT "work_packages_objective_nonempty" CHECK (btrim("objective") <> '')
);

CREATE TABLE "action_records" (
    "action_record_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "work_package_id" UUID,
    "advisor_proposal_turn_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}'::JSONB,
    "state" "action_record_state" NOT NULL DEFAULT 'PROPOSED',
    "created_by_person_id" UUID NOT NULL,
    "accepted_by_person_id" UUID,
    "accepted_at" TIMESTAMPTZ(6),
    "confirmed_by_person_id" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "work_item_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "action_records_pkey" PRIMARY KEY ("action_record_id"),
    CONSTRAINT "action_records_title_nonempty" CHECK (btrim("title") <> ''),
    CONSTRAINT "action_records_description_nonempty" CHECK (btrim("description") <> '')
);

CREATE TABLE "action_record_confirmation_links" (
    "action_record_confirmation_link_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "action_record_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "confirmed_by_person_id" UUID NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "action_record_confirmation_links_pkey" PRIMARY KEY ("action_record_confirmation_link_id")
);

CREATE TABLE "requirement_judgments" (
    "requirement_judgment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "adjudication_session_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "dimension" "requirement_judgment_dimension" NOT NULL,
    "advisor_proposal_turn_id" UUID,
    "value" JSONB NOT NULL,
    "applicability" "Applicability",
    "tailoring_scheme_id" UUID,
    "tailoring_code_id" VARCHAR(60),
    "rationale" TEXT,
    "scope_basis_claim_id" UUID,
    "not_yet_due_trigger" TEXT,
    "action_record_id" UUID,
    "accountable_actor" VARCHAR(300),
    "responsibility_rationale" TEXT,
    "accepted_by_person_id" UUID NOT NULL,
    "accepted_session_id" UUID,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedes_judgment_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "requirement_judgments_pkey" PRIMARY KEY ("requirement_judgment_id"),
    CONSTRAINT "requirement_judgments_not_self_superseding" CHECK (
        "supersedes_judgment_id" IS NULL OR "supersedes_judgment_id" <> "requirement_judgment_id"
    )
);

-- Existing assistant provenance gets a discriminated generic-advisor path.
ALTER TABLE "assistant_runs"
    ADD COLUMN "kind" "assistant_run_kind" NOT NULL DEFAULT 'TAILORING_PROPOSAL',
    ADD COLUMN "adjudication_session_id" UUID;

ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_kind_session_shape" CHECK (
        ("kind" = 'TAILORING_PROPOSAL' AND "adjudication_session_id" IS NULL)
        OR ("kind" = 'ADJUDICATION_ADVISOR' AND "adjudication_session_id" IS NOT NULL)
    );

-- Candidate keys deliberately carry the tenant and cell fields across every
-- mutable relationship. UUID coincidence cannot turn into a cross-tenant link.
CREATE UNIQUE INDEX "engagement_packs_organization_id_engagement_pack_id_key"
    ON "engagement_packs" ("organization_id", "engagement_pack_id");
CREATE UNIQUE INDEX "engagement_packs_org_project_pack_key"
    ON "engagement_packs" ("organization_id", "project_id", "engagement_pack_id");
CREATE UNIQUE INDEX "engagement_packs_organization_id_project_id_name_key"
    ON "engagement_packs" ("organization_id", "project_id", "name");

CREATE UNIQUE INDEX "engagement_pack_revisions_organization_id_engagement_pack_revision_id_key"
    ON "engagement_pack_revisions" ("organization_id", "engagement_pack_revision_id");
CREATE UNIQUE INDEX "engagement_pack_revisions_organization_id_engagement_pack_id_revision_key"
    ON "engagement_pack_revisions" ("organization_id", "engagement_pack_id", "revision");
CREATE UNIQUE INDEX "engagement_pack_revisions_org_pack_revision_id_key"
    ON "engagement_pack_revisions" (
        "organization_id", "engagement_pack_id", "engagement_pack_revision_id"
    );
CREATE UNIQUE INDEX "engagement_pack_revisions_organization_id_supersedes_engagement_pack_revision_id_key"
    ON "engagement_pack_revisions" ("organization_id", "supersedes_engagement_pack_revision_id");
CREATE UNIQUE INDEX "engagement_pack_revisions_org_project_source_revision_key"
    ON "engagement_pack_revisions" (
        "organization_id", "project_id", "requirement_set_id", "source_document_revision_id", "engagement_pack_revision_id"
    );

CREATE UNIQUE INDEX "adjudication_sessions_organization_id_adjudication_session_id_key"
    ON "adjudication_sessions" ("organization_id", "adjudication_session_id");
CREATE UNIQUE INDEX "adjudication_sessions_org_session_requirement_key"
    ON "adjudication_sessions" (
        "organization_id", "adjudication_session_id", "source_requirement_id"
    );
CREATE UNIQUE INDEX "adjudication_sessions_org_project_requirement_session_key"
    ON "adjudication_sessions" (
        "organization_id", "project_id", "source_requirement_id", "adjudication_session_id"
    );
-- Phase 1 has one controlled current workbench per matrix cell. A later
-- superseded record may remain immutable history, but concurrent DRAFT,
-- IN_REVIEW, or FROZEN sessions would create competing advisor/action paths.
CREATE UNIQUE INDEX "adjudication_sessions_one_active_per_matrix_cell"
    ON "adjudication_sessions" ("organization_id", "project_id", "source_requirement_id")
    WHERE "state" IN ('DRAFT', 'IN_REVIEW', 'FROZEN');
CREATE INDEX "adjudication_sessions_organization_id_project_id_created_at_idx"
    ON "adjudication_sessions" ("organization_id", "project_id", "created_at" DESC);

CREATE UNIQUE INDEX "session_claims_organization_id_session_claim_id_key"
    ON "session_claims" ("organization_id", "session_claim_id");
CREATE UNIQUE INDEX "session_claims_org_logical_claim_key"
    ON "session_claims" ("organization_id", "logical_id", "session_claim_id");
CREATE UNIQUE INDEX "session_claims_org_session_claim_key"
    ON "session_claims" ("organization_id", "adjudication_session_id", "session_claim_id");
CREATE UNIQUE INDEX "session_claims_org_session_requirement_claim_key"
    ON "session_claims" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "session_claim_id"
    );
CREATE UNIQUE INDEX "session_claims_organization_id_supersedes_claim_id_key"
    ON "session_claims" ("organization_id", "supersedes_claim_id");
-- A logical claim identity is one append-only revision chain.  Retiring the
-- current row before inserting its successor keeps the supported Phase 1
-- workflow atomic while preventing raw SQL from creating competing roots.
CREATE UNIQUE INDEX "session_claims_one_current_logical_chain"
    ON "session_claims" ("organization_id", "logical_id")
    WHERE "superseded_at" IS NULL;
CREATE INDEX "session_claims_organization_id_session_requirement_idx"
    ON "session_claims" ("organization_id", "adjudication_session_id", "source_requirement_id");

CREATE UNIQUE INDEX "advisor_turns_organization_id_advisor_turn_id_key"
    ON "advisor_turns" ("organization_id", "advisor_turn_id");
CREATE UNIQUE INDEX "advisor_turns_org_session_requirement_turn_key"
    ON "advisor_turns" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "advisor_turn_id"
    );
CREATE UNIQUE INDEX "advisor_turns_assistant_run_id_key"
    ON "advisor_turns" ("assistant_run_id") WHERE "assistant_run_id" IS NOT NULL;
-- A failed proposal may be retried, but one exact human answer has at most
-- one successful assistant proposal.  This is a final raw-SQL backstop for
-- the serialized run-admission guard below.
CREATE UNIQUE INDEX "advisor_turns_one_proposal_per_answer"
    ON "advisor_turns" ("organization_id", "reply_to_advisor_turn_id")
    WHERE "kind" = 'ASSISTANT_PROPOSAL';
CREATE INDEX "advisor_turns_organization_id_session_created_at_idx"
    ON "advisor_turns" ("organization_id", "adjudication_session_id", "created_at");

CREATE UNIQUE INDEX "work_packages_organization_id_work_package_id_key"
    ON "work_packages" ("organization_id", "work_package_id");
CREATE UNIQUE INDEX "work_packages_organization_id_advisor_proposal_turn_id_key"
    ON "work_packages" ("organization_id", "advisor_proposal_turn_id");
CREATE UNIQUE INDEX "work_packages_org_session_requirement_package_key"
    ON "work_packages" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "work_package_id"
    );

CREATE UNIQUE INDEX "action_records_organization_id_action_record_id_key"
    ON "action_records" ("organization_id", "action_record_id");
CREATE UNIQUE INDEX "action_records_organization_id_advisor_proposal_turn_id_key"
    ON "action_records" ("organization_id", "advisor_proposal_turn_id");
CREATE UNIQUE INDEX "action_records_org_session_requirement_action_key"
    ON "action_records" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "action_record_id"
    );
CREATE UNIQUE INDEX "action_records_org_project_session_action_key"
    ON "action_records" (
        "organization_id", "project_id", "adjudication_session_id", "action_record_id"
    );
CREATE INDEX "action_records_organization_id_project_id_work_item_id_idx"
    ON "action_records" ("organization_id", "project_id", "work_item_id");

CREATE UNIQUE INDEX "action_confirm_links_org_id_key"
    ON "action_record_confirmation_links" ("organization_id", "action_record_confirmation_link_id");
CREATE UNIQUE INDEX "action_confirm_links_org_action_key"
    ON "action_record_confirmation_links" ("organization_id", "action_record_id");
CREATE INDEX "action_record_confirmation_links_organization_id_project_id_work_item_id_idx"
    ON "action_record_confirmation_links" ("organization_id", "project_id", "work_item_id");

CREATE UNIQUE INDEX "requirement_judgments_organization_id_requirement_judgment_id_key"
    ON "requirement_judgments" ("organization_id", "requirement_judgment_id");
CREATE UNIQUE INDEX "req_judgments_org_session_req_dim_id_key"
    ON "requirement_judgments" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "dimension", "requirement_judgment_id"
    );
CREATE UNIQUE INDEX "requirement_judgments_organization_id_supersedes_judgment_id_key"
    ON "requirement_judgments" ("organization_id", "supersedes_judgment_id");
CREATE UNIQUE INDEX "requirement_judgments_one_current_dimension"
    ON "requirement_judgments" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "dimension"
    ) WHERE "superseded_at" IS NULL;
CREATE INDEX "requirement_judgments_organization_id_session_requirement_dimension_idx"
    ON "requirement_judgments" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "dimension"
    );

CREATE INDEX "assistant_runs_organization_id_adjudication_session_id_requested_at_idx"
    ON "assistant_runs" ("organization_id", "adjudication_session_id", "requested_at" DESC);

-- Tenant-carrying foreign keys.
ALTER TABLE "engagement_packs"
    ADD CONSTRAINT "engagement_packs_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_packs"
    ADD CONSTRAINT "engagement_packs_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_packs"
    ADD CONSTRAINT "engagement_packs_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_packs"
    ADD CONSTRAINT "engagement_packs_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_pack_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "engagement_pack_id")
    REFERENCES "engagement_packs" ("organization_id", "project_id", "engagement_pack_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_requirement_set_id_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_source_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "source_document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagement_pack_revisions"
    ADD CONSTRAINT "engagement_pack_revisions_supersedes_revision_id_fkey"
    FOREIGN KEY (
        "organization_id", "engagement_pack_id", "supersedes_engagement_pack_revision_id"
    ) REFERENCES "engagement_pack_revisions" (
        "organization_id", "engagement_pack_id", "engagement_pack_revision_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_project_program_id_fkey"
    FOREIGN KEY ("organization_id", "program_id", "project_id")
    REFERENCES "projects" ("organization_id", "program_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_source_requirement_id_fkey"
    FOREIGN KEY (
        "organization_id", "requirement_set_id", "source_document_revision_id", "source_requirement_id"
    ) REFERENCES "source_requirements" (
        "organization_id", "requirement_set_id", "document_revision_id", "source_requirement_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_pack_revision_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "requirement_set_id", "source_document_revision_id", "engagement_pack_revision_id"
    ) REFERENCES "engagement_pack_revisions" (
        "organization_id", "project_id", "requirement_set_id", "source_document_revision_id", "engagement_pack_revision_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_scheme_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "tailoring_scheme_id")
    REFERENCES "tailoring_schemes" ("organization_id", "project_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adjudication_sessions"
    ADD CONSTRAINT "adjudication_sessions_frozen_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "frozen_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_session_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_created_session_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_owner_person_id_fkey"
    FOREIGN KEY ("organization_id", "owner_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_approved_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "approved_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_source_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "source_document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_evidence_document_revision_id_fkey"
    FOREIGN KEY ("organization_id", "evidence_document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_claims"
    ADD CONSTRAINT "session_claims_supersedes_claim_id_fkey"
    FOREIGN KEY ("organization_id", "supersedes_claim_id")
    REFERENCES "session_claims" ("organization_id", "session_claim_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_session_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_reply_to_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "reply_to_advisor_turn_id")
    REFERENCES "advisor_turns" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "advisor_turn_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_actor_person_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_actor_session_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_session_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_proposal_turn_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "advisor_proposal_turn_id")
    REFERENCES "advisor_turns" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "advisor_turn_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_session_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_work_package_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "work_package_id")
    REFERENCES "work_packages" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "work_package_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_proposal_turn_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "advisor_proposal_turn_id")
    REFERENCES "advisor_turns" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "advisor_turn_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_created_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_work_item_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "work_item_id")
    REFERENCES "work_items" ("organization_id", "project_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "action_record_confirmation_links"
    ADD CONSTRAINT "action_record_confirmation_links_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_record_confirmation_links"
    ADD CONSTRAINT "action_record_confirmation_links_action_record_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "adjudication_session_id", "action_record_id")
    REFERENCES "action_records" ("organization_id", "project_id", "adjudication_session_id", "action_record_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_record_confirmation_links"
    ADD CONSTRAINT "action_record_confirmation_links_work_item_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "work_item_id")
    REFERENCES "work_items" ("organization_id", "project_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_record_confirmation_links"
    ADD CONSTRAINT "action_record_confirmation_links_confirmed_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "confirmed_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_session_requirement_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    REFERENCES "adjudication_sessions" ("organization_id", "project_id", "source_requirement_id", "adjudication_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_proposal_turn_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "advisor_proposal_turn_id")
    REFERENCES "advisor_turns" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "advisor_turn_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_scope_basis_claim_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "scope_basis_claim_id")
    REFERENCES "session_claims" (
        "organization_id", "adjudication_session_id", "session_claim_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_action_record_id_fkey"
    FOREIGN KEY ("organization_id", "adjudication_session_id", "source_requirement_id", "action_record_id")
    REFERENCES "action_records" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "action_record_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_supersedes_judgment_id_fkey"
    FOREIGN KEY (
        "organization_id", "adjudication_session_id", "source_requirement_id", "dimension", "supersedes_judgment_id"
    ) REFERENCES "requirement_judgments" (
        "organization_id", "adjudication_session_id", "source_requirement_id", "dimension", "requirement_judgment_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_accepted_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "accepted_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_accepted_session_id_fkey"
    FOREIGN KEY ("organization_id", "accepted_by_person_id", "accepted_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requirement_judgments"
    ADD CONSTRAINT "requirement_judgments_code_id_fkey"
    FOREIGN KEY ("organization_id", "tailoring_scheme_id", "tailoring_code_id")
    REFERENCES "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_proposed_code_id_fkey"
    FOREIGN KEY ("organization_id", "proposed_tailoring_scheme_id", "proposed_tailoring_code_id")
    REFERENCES "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_adjudication_session_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "source_requirement_id", "adjudication_session_id"
    ) REFERENCES "adjudication_sessions" (
        "organization_id", "project_id", "source_requirement_id", "adjudication_session_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
-- Existing tailoring runs may legitimately omit a session.  Whenever one is
-- supplied, however, it is still an actor- and tenant-bound authentication
-- session; the nullable composite key preserves the legacy null behavior.
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_actor_session_id_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advisor_turns"
    ADD CONSTRAINT "advisor_turns_assistant_run_id_fkey"
    FOREIGN KEY ("organization_id", "assistant_run_id")
    REFERENCES "assistant_runs" ("organization_id", "assistant_run_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- -------------------------------------------------------------------------
-- Advisor run snapshots and terminal paths
-- -------------------------------------------------------------------------

-- Preserve the T2 trigger body exactly under a new name, then dispatch the
-- legacy and generic paths with separate BEFORE INSERT triggers. This is safer
-- than teaching the T2 snapshot validator about a second prompt format.
ALTER FUNCTION forgeops_assistant_run_input_matches_source()
    RENAME TO forgeops_tailoring_assistant_run_input_matches_source;
DROP TRIGGER assistant_runs_input_matches_source ON "assistant_runs";

CREATE TRIGGER tailoring_assistant_runs_input_matches_source
    BEFORE INSERT ON "assistant_runs"
    FOR EACH ROW
    WHEN (NEW."kind" = 'TAILORING_PROPOSAL')
    EXECUTE FUNCTION forgeops_tailoring_assistant_run_input_matches_source();

CREATE FUNCTION forgeops_adjudication_advisor_input_snapshot_shape_is_valid(value JSONB)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    permitted_keys TEXT[] := ARRAY[
        'phase', 'organizationId', 'programId', 'projectId', 'requirementSetId',
        'sourceRequirementId', 'sessionId', 'requirement', 'engagementPackRevision',
        'tailoringScheme', 'claims', 'evidenceSummaries', 'priorTurns', 'additionalContext'
    ];
BEGIN
    IF jsonb_typeof(value) <> 'object'
        OR NOT (value ?& permitted_keys)
        OR (value - permitted_keys) <> '{}'::jsonb
        OR COALESCE(value ->> 'phase', '') NOT IN ('FOCUSED_QUESTION', 'PROPOSAL')
        OR jsonb_typeof(value -> 'requirement') <> 'object'
        OR jsonb_typeof(value -> 'engagementPackRevision') <> 'object'
        OR jsonb_typeof(value -> 'tailoringScheme') <> 'object'
        OR jsonb_typeof(value -> 'claims') <> 'array'
        OR jsonb_typeof(value -> 'evidenceSummaries') <> 'array'
        OR jsonb_typeof(value -> 'priorTurns') <> 'array'
        OR COALESCE(jsonb_typeof(value -> 'additionalContext'), 'missing') NOT IN ('string', 'null')
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'additionalContext', 8000)
    THEN
        RETURN false;
    END IF;

    RETURN true;
END;
$$;

ALTER TABLE "assistant_runs"
    DROP CONSTRAINT "assistant_runs_input_snapshot_shape_is_valid";
ALTER TABLE "assistant_runs"
    ADD CONSTRAINT "assistant_runs_input_snapshot_shape_is_valid" CHECK (
        ("kind" = 'TAILORING_PROPOSAL'
            AND forgeops_assistant_input_snapshot_shape_is_valid("input_snapshot"))
        OR ("kind" = 'ADJUDICATION_ADVISOR'
            AND forgeops_adjudication_advisor_input_snapshot_shape_is_valid("input_snapshot"))
    );

CREATE FUNCTION forgeops_adjudication_advisor_run_input_matches_source()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    source_row "source_requirements"%ROWTYPE;
    source_snapshot JSONB;
    pack_row "engagement_pack_revisions"%ROWTYPE;
    pack_snapshot JSONB;
    scheme_row "tailoring_schemes"%ROWTYPE;
    scheme_snapshot JSONB;
    claims_snapshot JSONB;
    evidence_snapshot JSONB;
    turns_snapshot JSONB;
BEGIN
    IF forgeops_assistant_contains_transport_secret(NEW."input_snapshot"::text) THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot must not persist credentials or presigned URLs';
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor run must name an available tenant-scoped session';
    END IF;

    IF NEW."program_id" IS DISTINCT FROM session_row."program_id"
        OR NEW."project_id" IS DISTINCT FROM session_row."project_id"
        OR NEW."requirement_set_id" IS DISTINCT FROM session_row."requirement_set_id"
        OR NEW."source_requirement_id" IS DISTINCT FROM session_row."source_requirement_id"
        OR NEW."tailoring_scheme_id" IS DISTINCT FROM session_row."tailoring_scheme_id"
        OR NEW."input_assessment_id" IS NOT NULL
    THEN
        RAISE EXCEPTION 'Adjudication advisor run references must exactly match its session baseline';
    END IF;

    IF NEW."input_snapshot" #>> '{organizationId}' IS DISTINCT FROM NEW."organization_id"::text
        OR NEW."input_snapshot" #>> '{programId}' IS DISTINCT FROM NEW."program_id"::text
        OR NEW."input_snapshot" #>> '{projectId}' IS DISTINCT FROM NEW."project_id"::text
        OR NEW."input_snapshot" #>> '{requirementSetId}' IS DISTINCT FROM NEW."requirement_set_id"::text
        OR NEW."input_snapshot" #>> '{sourceRequirementId}' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" #>> '{sessionId}' IS DISTINCT FROM NEW."adjudication_session_id"::text
    THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot identity does not match its persisted session';
    END IF;

    SELECT * INTO source_row
      FROM "source_requirements"
     WHERE "organization_id" = NEW."organization_id"
       AND "requirement_set_id" = NEW."requirement_set_id"
       AND "document_revision_id" = session_row."source_document_revision_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor source requirement is unavailable in the session baseline';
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

    IF NEW."input_snapshot" -> 'requirement' IS DISTINCT FROM source_snapshot THEN
        RAISE EXCEPTION 'Adjudication advisor requirement snapshot must exactly match immutable SourceRequirement %', NEW."source_requirement_id";
    END IF;

    SELECT * INTO pack_row
      FROM "engagement_pack_revisions"
     WHERE "organization_id" = NEW."organization_id"
       AND "engagement_pack_revision_id" = session_row."engagement_pack_revision_id";

    pack_snapshot := jsonb_build_object(
        'id', pack_row."engagement_pack_revision_id"::text,
        'projectId', pack_row."project_id"::text,
        'requirementSetId', pack_row."requirement_set_id"::text,
        'sourceDocumentRevisionId', pack_row."source_document_revision_id"::text,
        'revisionLabel', pack_row."revision_label",
        'contents', pack_row."contents",
        'contentsSha256', pack_row."contents_sha256",
        'createdAt', to_char(
            date_trunc('milliseconds', pack_row."created_at" AT TIME ZONE 'UTC'),
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        )
    );

    IF NEW."input_snapshot" -> 'engagementPackRevision' IS DISTINCT FROM pack_snapshot THEN
        RAISE EXCEPTION 'Adjudication advisor input must retain the exact engagement-pack revision';
    END IF;

    SELECT * INTO scheme_row
      FROM "tailoring_schemes"
     WHERE "organization_id" = NEW."organization_id"
       AND "project_id" = NEW."project_id"
       AND "tailoring_scheme_id" = NEW."tailoring_scheme_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor tailoring scheme is unavailable';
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
                    'definition', code."definition",
                    'requiresRationale', code."requires_rationale",
                    'requiresEvidence', code."requires_evidence",
                    'countsAsGap', code."counts_as_gap",
                    'requiresExternalAcceptance', code."requires_external_acceptance",
                    'isTerminal', code."is_terminal"
                ) ORDER BY code."code_id", code."tailoring_code_id"
            )
              FROM "tailoring_codes" code
             WHERE code."organization_id" = NEW."organization_id"
               AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
        ), '[]'::jsonb)
    ) INTO scheme_snapshot;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', claim."session_claim_id"::text,
            'kind', claim."kind"::text,
            'statement', claim."statement",
            'sourceLabel', claim."source_label",
            'confidence', claim."confidence"::text,
            'approvalState', claim."approval_state"::text,
            'supersededAt', claim."superseded_at",
            'createdAt', to_char(
                date_trunc('milliseconds', claim."created_at" AT TIME ZONE 'UTC'),
                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
            )
        ) ORDER BY claim."created_at", claim."session_claim_id"
    ), '[]'::jsonb) INTO claims_snapshot
      FROM "session_claims" claim
     WHERE claim."organization_id" = NEW."organization_id"
       AND claim."adjudication_session_id" = NEW."adjudication_session_id"
       AND claim."source_requirement_id" = NEW."source_requirement_id"
       AND claim."superseded_at" IS NULL;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', evidence."tailoring_evidence_link_id"::text,
            'projectId', evidence."project_id"::text,
            'sourceRequirementId', evidence."source_requirement_id"::text,
            'summary', evidence."summary",
            'sourceLabel', evidence."source_label"
        ) ORDER BY evidence."created_at", evidence."tailoring_evidence_link_id"
    ), '[]'::jsonb) INTO evidence_snapshot
      FROM "tailoring_evidence_links" evidence
     WHERE evidence."organization_id" = NEW."organization_id"
       AND evidence."project_id" = NEW."project_id"
       AND evidence."source_requirement_id" = NEW."source_requirement_id";

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', turn."advisor_turn_id"::text,
            'kind', turn."kind"::text,
            'replyToAdvisorTurnId', turn."reply_to_advisor_turn_id"::text,
            'renderedMessage', turn."rendered_message",
            'messageSha256', turn."message_sha256",
            'outputSnapshot', turn."output_snapshot",
            'outputSha256', turn."output_sha256",
            'createdAt', to_char(
                date_trunc('milliseconds', turn."created_at" AT TIME ZONE 'UTC'),
                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
            )
        ) ORDER BY turn."created_at", turn."advisor_turn_id"
    ), '[]'::jsonb) INTO turns_snapshot
      FROM "advisor_turns" turn
     WHERE turn."organization_id" = NEW."organization_id"
       AND turn."adjudication_session_id" = NEW."adjudication_session_id"
       AND turn."source_requirement_id" = NEW."source_requirement_id";

    IF NEW."input_snapshot" -> 'tailoringScheme' IS DISTINCT FROM scheme_snapshot
        OR NEW."input_snapshot" -> 'claims' IS DISTINCT FROM claims_snapshot
        OR NEW."input_snapshot" -> 'evidenceSummaries' IS DISTINCT FROM evidence_snapshot
        OR NEW."input_snapshot" -> 'priorTurns' IS DISTINCT FROM turns_snapshot
    THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot must exactly match the session baseline and transcript';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_advisor_runs_input_matches_source
    BEFORE INSERT ON "assistant_runs"
    FOR EACH ROW
    WHEN (NEW."kind" = 'ADJUDICATION_ADVISOR')
    EXECUTE FUNCTION forgeops_adjudication_advisor_run_input_matches_source();

-- AssistantProposal remains a legacy-only terminal. Failures remain valid on
-- either path, and an advisor assistant turn is the generic path's terminal.
CREATE OR REPLACE FUNCTION forgeops_assistant_run_allows_terminal_result()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    run_kind "assistant_run_kind";
BEGIN
    SELECT "kind" INTO run_kind
      FROM "assistant_runs"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AssistantRun % is unavailable for its terminal result', NEW."assistant_run_id";
    END IF;

    IF TG_TABLE_NAME = 'assistant_proposals' THEN
        IF run_kind <> 'TAILORING_PROPOSAL' THEN
            RAISE EXCEPTION 'Only a legacy tailoring AssistantRun may receive an AssistantProposal';
        END IF;
        IF EXISTS (
            SELECT 1 FROM "assistant_run_failures"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        ) OR EXISTS (
            SELECT 1 FROM "advisor_turns"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        ) THEN
            RAISE EXCEPTION 'AssistantRun % already has a terminal result', NEW."assistant_run_id";
        END IF;
    ELSE
        IF EXISTS (
            SELECT 1 FROM "assistant_proposals"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        ) OR EXISTS (
            SELECT 1 FROM "advisor_turns"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        ) THEN
            RAISE EXCEPTION 'AssistantRun % already has a terminal result', NEW."assistant_run_id";
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_assistant_requires_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    expected_action TEXT;
    run_id UUID;
    expected_object_type TEXT;
    expected_object_id UUID;
    expected_actor_person_id UUID;
    expected_actor_session_id UUID := NULL;
    requires_actor_session_parity BOOLEAN := false;
    run_kind "assistant_run_kind";
BEGIN
    IF TG_TABLE_NAME = 'assistant_runs' THEN
        run_kind := NEW."kind";
        expected_action := CASE
            WHEN run_kind = 'ADJUDICATION_ADVISOR' THEN 'adjudication.advisor.requested'
            ELSE 'tailoring.assistant.requested'
        END;
        run_id := NEW."assistant_run_id";
        expected_object_type := 'AssistantRun';
        expected_object_id := NEW."assistant_run_id";
        expected_actor_person_id := NEW."actor_person_id";
        expected_actor_session_id := NEW."actor_session_id";
        requires_actor_session_parity := run_kind = 'ADJUDICATION_ADVISOR';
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
        SELECT "kind", "actor_person_id", "actor_session_id"
          INTO run_kind, expected_actor_person_id, expected_actor_session_id
          FROM "assistant_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."assistant_run_id";
        expected_action := CASE
            WHEN run_kind = 'ADJUDICATION_ADVISOR' THEN 'adjudication.advisor.failed'
            ELSE 'tailoring.assistant.failed'
        END;
        run_id := NEW."assistant_run_id";
        expected_object_type := 'AssistantRunFailure';
        expected_object_id := NEW."assistant_run_failure_id";
        requires_actor_session_parity := run_kind = 'ADJUDICATION_ADVISOR';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = run_id
           AND "action" = expected_action
           AND "object_type" = expected_object_type
           AND "object_id" = expected_object_id
           AND "actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND (
                NOT requires_actor_session_parity
                OR "actor_session_id" IS NOT DISTINCT FROM expected_actor_session_id
           )
           AND "transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION '% requires ActivityEvent % in the same transaction', TG_TABLE_NAME, expected_action;
    END IF;

    RETURN NEW;
END;
$$;

-- -------------------------------------------------------------------------
-- Exact transcript, proposed-action, and native-judgment integrity
-- -------------------------------------------------------------------------

CREATE FUNCTION forgeops_adjudication_advisor_turn_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    source_text TEXT;
    session_scheme_id UUID;
    expected_snapshot JSONB;
BEGIN
    IF encode(digest(convert_to(NEW."rendered_message", 'UTF8'), 'sha256'), 'hex')
        IS DISTINCT FROM NEW."message_sha256" THEN
        RAISE EXCEPTION 'AdvisorTurn messageSha256 must match exact rendered message bytes';
    END IF;

    IF forgeops_assistant_contains_transport_secret(NEW."rendered_message") THEN
        RAISE EXCEPTION 'AdvisorTurn must not persist credentials or presigned URLs';
    END IF;

    SELECT session."tailoring_scheme_id", requirement."verbatim_text"
      INTO session_scheme_id, source_text
      FROM "adjudication_sessions" session
      JOIN "source_requirements" requirement
        ON requirement."organization_id" = session."organization_id"
       AND requirement."requirement_set_id" = session."requirement_set_id"
       AND requirement."source_requirement_id" = session."source_requirement_id"
     WHERE session."organization_id" = NEW."organization_id"
       AND session."adjudication_session_id" = NEW."adjudication_session_id"
       AND session."source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AdvisorTurn must name an available session requirement';
    END IF;

    IF NEW."kind" = 'HUMAN_ANSWER' THEN
        IF NEW."assistant_run_id" IS NOT NULL
            OR NEW."output_snapshot" IS NOT NULL
            OR NEW."output_sha256" IS NOT NULL
            OR NEW."proposed_applicability" IS NOT NULL
            OR NEW."proposed_tailoring_scheme_id" IS NOT NULL
            OR NEW."proposed_tailoring_code_id" IS NOT NULL
            OR NEW."proposed_rationale" IS NOT NULL
            OR NEW."identified_evidence_needs" IS NOT NULL
            OR NEW."possible_gap" IS NOT NULL
            OR NEW."proposed_closure_action" IS NOT NULL
            OR NEW."cited_supporting_source_text" IS NOT NULL
            OR NEW."assumptions" IS NOT NULL
            OR NEW."uncertainty" IS NOT NULL
            OR NEW."confidence" IS NOT NULL
            OR NEW."proposed_work_package_title" IS NOT NULL
            OR NEW."proposed_work_package_objective" IS NOT NULL
            OR NEW."proposed_action_title" IS NOT NULL
            OR NEW."proposed_action_description" IS NOT NULL
            OR NEW."reply_to_advisor_turn_id" IS NULL
        THEN
            RAISE EXCEPTION 'A human advisor answer stores only its exact reply text and question link';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."assistant_run_id" IS NULL
        OR NEW."output_snapshot" IS NULL
        OR NEW."output_sha256" IS NULL
        OR jsonb_typeof(NEW."output_snapshot") <> 'object'
        OR forgeops_assistant_contains_transport_secret(
            (NEW."output_snapshot" - 'citedSupportingSourceText')::text
        )
    THEN
        RAISE EXCEPTION 'An assistant AdvisorTurn requires a safe exact output snapshot and AssistantRun';
    END IF;

    IF NEW."cited_supporting_source_text" IS NULL
        OR NEW."assumptions" IS NULL
        OR jsonb_typeof(NEW."cited_supporting_source_text") <> 'array'
        OR jsonb_typeof(NEW."assumptions") <> 'array'
        OR jsonb_array_length(NEW."cited_supporting_source_text") = 0
        OR EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(NEW."cited_supporting_source_text") citation(text)
             WHERE btrim(citation.text) = '' OR position(citation.text IN source_text) = 0
        )
    THEN
        RAISE EXCEPTION 'AdvisorTurn citations must be non-empty exact excerpts of the immutable requirement';
    END IF;

    IF NEW."kind" = 'ASSISTANT_QUESTION' THEN
        IF NEW."reply_to_advisor_turn_id" IS NOT NULL
            OR NEW."proposed_applicability" IS NOT NULL
            OR NEW."proposed_tailoring_scheme_id" IS NOT NULL
            OR NEW."proposed_tailoring_code_id" IS NOT NULL
            OR NEW."proposed_rationale" IS NOT NULL
            OR NEW."identified_evidence_needs" IS NOT NULL
            OR NEW."possible_gap" IS NOT NULL
            OR NEW."proposed_closure_action" IS NOT NULL
            OR NEW."proposed_work_package_title" IS NOT NULL
            OR NEW."proposed_work_package_objective" IS NOT NULL
            OR NEW."proposed_action_title" IS NOT NULL
            OR NEW."proposed_action_description" IS NOT NULL
        THEN
            RAISE EXCEPTION 'A focused advisor question may not contain a proposal';
        END IF;

        expected_snapshot := jsonb_build_object(
            'renderedMessage', NEW."rendered_message",
            'citedSupportingSourceText', NEW."cited_supporting_source_text",
            'assumptions', NEW."assumptions",
            'uncertainty', NEW."uncertainty",
            'confidence', NEW."confidence"
        );
    ELSIF NEW."kind" = 'ASSISTANT_PROPOSAL' THEN
        IF NEW."reply_to_advisor_turn_id" IS NULL
            OR NEW."proposed_applicability" IS NULL
            OR NEW."proposed_tailoring_scheme_id" IS DISTINCT FROM session_scheme_id
            OR NEW."identified_evidence_needs" IS NULL
            OR jsonb_typeof(NEW."identified_evidence_needs") <> 'array'
            OR NEW."proposed_work_package_title" IS NULL
            OR btrim(NEW."proposed_work_package_title") = ''
            OR NEW."proposed_work_package_objective" IS NULL
            OR btrim(NEW."proposed_work_package_objective") = ''
            OR NEW."proposed_action_title" IS NULL
            OR btrim(NEW."proposed_action_title") = ''
            OR NEW."proposed_action_description" IS NULL
            OR btrim(NEW."proposed_action_description") = ''
        THEN
            RAISE EXCEPTION 'An advisor proposal requires the session scheme, evidence needs, package, and action';
        END IF;

        expected_snapshot := jsonb_build_object(
            'renderedMessage', NEW."rendered_message",
            'proposedApplicability', NEW."proposed_applicability"::text,
            'proposedTailoringCodeId', NEW."proposed_tailoring_code_id",
            'proposedRationale', NEW."proposed_rationale",
            'identifiedEvidenceNeeds', NEW."identified_evidence_needs",
            'possibleGap', NEW."possible_gap",
            'proposedClosureAction', NEW."proposed_closure_action",
            'citedSupportingSourceText', NEW."cited_supporting_source_text",
            'assumptions', NEW."assumptions",
            'uncertainty', NEW."uncertainty",
            'confidence', NEW."confidence",
            'proposedWorkPackage', jsonb_build_object(
                'title', NEW."proposed_work_package_title",
                'objective', NEW."proposed_work_package_objective"
            ),
            'proposedAction', jsonb_build_object(
                'title', NEW."proposed_action_title",
                'description', NEW."proposed_action_description"
            )
        );
    ELSE
        RAISE EXCEPTION 'AdvisorTurn kind is not recognized';
    END IF;

    IF NEW."output_snapshot" IS DISTINCT FROM expected_snapshot THEN
        RAISE EXCEPTION 'AdvisorTurn output snapshot must exactly match its durable output fields';
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_adjudication_advisor_turn_topology()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    run_row "assistant_runs"%ROWTYPE;
    reply_row "advisor_turns"%ROWTYPE;
BEGIN
    IF NEW."kind" = 'HUMAN_ANSWER' THEN
        SELECT * INTO reply_row
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id" = NEW."reply_to_advisor_turn_id"
         FOR UPDATE;

        IF NOT FOUND OR reply_row."kind" <> 'ASSISTANT_QUESTION' THEN
            RAISE EXCEPTION 'A human answer must reply to a focused assistant question in the same session';
        END IF;

        IF EXISTS (
            SELECT 1 FROM "advisor_turns"
             WHERE "organization_id" = NEW."organization_id"
               AND "reply_to_advisor_turn_id" = NEW."reply_to_advisor_turn_id"
               AND "kind" = 'HUMAN_ANSWER'
        ) THEN
            RAISE EXCEPTION 'A focused assistant question may receive exactly one human answer';
        END IF;

        RETURN NEW;
    END IF;

    SELECT * INTO run_row
      FROM "assistant_runs"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id"
     FOR UPDATE;

    IF NOT FOUND
        OR run_row."kind" <> 'ADJUDICATION_ADVISOR'
        OR run_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
        OR run_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
        OR run_row."actor_person_id" IS DISTINCT FROM NEW."actor_person_id"
        OR run_row."actor_session_id" IS DISTINCT FROM NEW."actor_session_id"
        OR EXISTS (
            SELECT 1 FROM "assistant_run_failures"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        )
    THEN
        RAISE EXCEPTION 'An assistant AdvisorTurn must be the first terminal result of its matching advisor run';
    END IF;

    IF NEW."kind" = 'ASSISTANT_QUESTION' THEN
        IF run_row."input_snapshot" ->> 'phase' <> 'FOCUSED_QUESTION' THEN
            RAISE EXCEPTION 'Focused question turn does not match its advisor-run phase';
        END IF;

        -- Serialise question admission through the session row. A pending
        -- human answer, or an answered question awaiting its proposal, blocks
        -- the next question so the transcript stays a deterministic chain.
        PERFORM 1 FROM "adjudication_sessions"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
         FOR UPDATE;

        IF EXISTS (
            SELECT 1
              FROM "advisor_turns" question
             WHERE question."organization_id" = NEW."organization_id"
               AND question."adjudication_session_id" = NEW."adjudication_session_id"
               AND question."kind" = 'ASSISTANT_QUESTION'
               AND NOT EXISTS (
                   SELECT 1 FROM "advisor_turns" answer
                    WHERE answer."organization_id" = question."organization_id"
                      AND answer."reply_to_advisor_turn_id" = question."advisor_turn_id"
                      AND answer."kind" = 'HUMAN_ANSWER'
               )
        ) OR EXISTS (
            SELECT 1
              FROM "advisor_turns" answer
             WHERE answer."organization_id" = NEW."organization_id"
               AND answer."adjudication_session_id" = NEW."adjudication_session_id"
               AND answer."kind" = 'HUMAN_ANSWER'
               AND NOT EXISTS (
                   SELECT 1 FROM "advisor_turns" proposal
                    WHERE proposal."organization_id" = answer."organization_id"
                      AND proposal."reply_to_advisor_turn_id" = answer."advisor_turn_id"
                      AND proposal."kind" = 'ASSISTANT_PROPOSAL'
               )
        ) THEN
            RAISE EXCEPTION 'A session permits one focused question and must complete its answer/proposal before another question';
        END IF;
    ELSIF NEW."kind" = 'ASSISTANT_PROPOSAL' THEN
        IF run_row."input_snapshot" ->> 'phase' <> 'PROPOSAL' THEN
            RAISE EXCEPTION 'Advisor proposal turn does not match its advisor-run phase';
        END IF;

        SELECT * INTO reply_row
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id" = NEW."reply_to_advisor_turn_id"
         FOR UPDATE;

        IF NOT FOUND OR reply_row."kind" <> 'HUMAN_ANSWER' THEN
            RAISE EXCEPTION 'An advisor proposal must reply to one exact human answer';
        END IF;

        -- A failed proposal run is retried as a distinct AssistantRun that
        -- reuses the same immutable question/answer pair.  `assistant_run_id`
        -- remains unique, so each run still has one terminal result while an
        -- answer can retain its visible retry lineage.
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER advisor_turns_shape_is_valid
    BEFORE INSERT ON "advisor_turns"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_advisor_turn_shape();
CREATE TRIGGER advisor_turns_topology_is_valid
    BEFORE INSERT ON "advisor_turns"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_advisor_turn_topology();

-- Every proposal retains a non-authoritative execution package and action.
-- The human may edit their wording only in the constrained PROPOSED->ACCEPTED
-- transition alongside the native readiness judgment.
CREATE FUNCTION forgeops_adjudication_proposal_action_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    proposal_row "advisor_turns"%ROWTYPE;
BEGIN
    SELECT * INTO proposal_row
      FROM "advisor_turns"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id"
       AND "advisor_turn_id" = NEW."advisor_proposal_turn_id";

    IF NOT FOUND OR proposal_row."kind" <> 'ASSISTANT_PROPOSAL' THEN
        RAISE EXCEPTION '% must be rooted in an assistant proposal for the same session requirement', TG_TABLE_NAME;
    END IF;

    IF TG_TABLE_NAME = 'work_packages' THEN
        IF NEW."state" <> 'PROPOSED'
            OR NEW."accepted_by_person_id" IS NOT NULL
            OR NEW."accepted_at" IS NOT NULL
            OR NEW."confirmed_by_person_id" IS NOT NULL
            OR NEW."confirmed_at" IS NOT NULL
            OR NEW."title" IS DISTINCT FROM proposal_row."proposed_work_package_title"
            OR NEW."objective" IS DISTINCT FROM proposal_row."proposed_work_package_objective"
        THEN
            RAISE EXCEPTION 'A new work package must be the exact non-authoritative advisor proposal';
        END IF;
    ELSE
        IF NEW."state" <> 'PROPOSED'
            OR NEW."accepted_by_person_id" IS NOT NULL
            OR NEW."accepted_at" IS NOT NULL
            OR NEW."confirmed_by_person_id" IS NOT NULL
            OR NEW."confirmed_at" IS NOT NULL
            OR NEW."work_item_id" IS NOT NULL
            OR NEW."title" IS DISTINCT FROM proposal_row."proposed_action_title"
            OR NEW."description" IS DISTINCT FROM proposal_row."proposed_action_description"
        THEN
            RAISE EXCEPTION 'A new action record must be the exact non-authoritative advisor proposal';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER work_packages_proposal_shape
    BEFORE INSERT ON "work_packages"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_proposal_action_shape();
CREATE TRIGGER action_records_proposal_shape
    BEFORE INSERT ON "action_records"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_proposal_action_shape();

CREATE FUNCTION forgeops_adjudication_judgment_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    proposal_row "advisor_turns"%ROWTYPE;
BEGIN
    IF NEW."superseded_at" IS NOT NULL THEN
        RAISE EXCEPTION 'A requirement judgment must begin current and be superseded only by a later judgment';
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND OR NEW."project_id" IS DISTINCT FROM session_row."project_id" THEN
        RAISE EXCEPTION 'RequirementJudgment must remain in its session tenant/project/requirement';
    END IF;

    SELECT * INTO proposal_row
      FROM "advisor_turns"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id"
       AND "advisor_turn_id" = NEW."advisor_proposal_turn_id";

    IF NOT FOUND OR proposal_row."kind" <> 'ASSISTANT_PROPOSAL' THEN
        RAISE EXCEPTION 'A native judgment requires one advisor proposal from the same session requirement';
    END IF;

    IF NEW."dimension" = 'CONTRACT_DISPOSITION' THEN
        IF NEW."applicability" IS NULL
            OR NEW."tailoring_scheme_id" IS DISTINCT FROM session_row."tailoring_scheme_id"
            OR NEW."not_yet_due_trigger" IS NOT NULL
            OR NEW."action_record_id" IS NOT NULL
            OR NEW."accountable_actor" IS NOT NULL
            OR NEW."responsibility_rationale" IS NOT NULL
            OR (NEW."applicability" = 'NOT_APPLICABLE'
                AND (COALESCE(btrim(NEW."rationale"), '') = '' OR NEW."scope_basis_claim_id" IS NULL))
            OR (NEW."applicability" <> 'NOT_APPLICABLE' AND NEW."scope_basis_claim_id" IS NOT NULL)
        THEN
            RAISE EXCEPTION 'Contract judgment facts are incomplete or include another dimension';
        END IF;
    ELSIF NEW."dimension" = 'EXECUTION_READINESS' THEN
        IF NEW."applicability" IS NOT NULL
            OR NEW."tailoring_scheme_id" IS NOT NULL
            OR NEW."tailoring_code_id" IS NOT NULL
            OR NEW."rationale" IS NOT NULL
            OR NEW."scope_basis_claim_id" IS NOT NULL
            OR NEW."accountable_actor" IS NOT NULL
            OR NEW."responsibility_rationale" IS NOT NULL
            OR (NEW."not_yet_due_trigger" IS NOT NULL AND NEW."action_record_id" IS NOT NULL)
            OR (NEW."not_yet_due_trigger" IS NOT NULL AND btrim(NEW."not_yet_due_trigger") = '')
        THEN
            RAISE EXCEPTION 'Execution-readiness judgment must persist either due-trigger facts, action facts, or neither';
        END IF;
    ELSIF NEW."dimension" = 'RESPONSIBILITY_AUTHORITY' THEN
        IF NEW."applicability" IS NOT NULL
            OR NEW."tailoring_scheme_id" IS NOT NULL
            OR NEW."tailoring_code_id" IS NOT NULL
            OR NEW."rationale" IS NOT NULL
            OR NEW."scope_basis_claim_id" IS NOT NULL
            OR NEW."not_yet_due_trigger" IS NOT NULL
            OR NEW."action_record_id" IS NOT NULL
            OR COALESCE(btrim(NEW."accountable_actor"), '') = ''
            OR COALESCE(btrim(NEW."responsibility_rationale"), '') = ''
        THEN
            RAISE EXCEPTION 'Responsibility judgment requires accountable authority facts only';
        END IF;
    ELSE
        RAISE EXCEPTION 'RequirementJudgment dimension is not recognized';
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_adjudication_judgment_semantics()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    claim_row "session_claims"%ROWTYPE;
    action_row "action_records"%ROWTYPE;
    current_dimension_count INTEGER;
    distinct_proposal_count INTEGER;
BEGIN
    IF NEW."superseded_at" IS NOT NULL THEN
        RETURN NEW;
    END IF;

    IF NEW."dimension" = 'CONTRACT_DISPOSITION'
        AND NEW."applicability" = 'NOT_APPLICABLE'
    THEN
        SELECT * INTO claim_row
         FROM "session_claims"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND (
                "source_requirement_id" IS NULL
                OR "source_requirement_id" = NEW."source_requirement_id"
           )
           AND "session_claim_id" = NEW."scope_basis_claim_id";

        IF NOT FOUND
            OR claim_row."kind" <> 'SCOPE_BASIS'
            OR claim_row."approval_state" <> 'APPROVED'
            OR claim_row."superseded_at" IS NOT NULL
        THEN
            RAISE EXCEPTION 'A native NOT_APPLICABLE judgment requires an approved current session or same-requirement scope-basis claim';
        END IF;
    END IF;

    IF NEW."dimension" = 'EXECUTION_READINESS'
        AND NEW."action_record_id" IS NOT NULL
    THEN
        SELECT * INTO action_row
          FROM "action_records"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "action_record_id" = NEW."action_record_id";

        IF NOT FOUND OR action_row."state" NOT IN ('ACCEPTED', 'CONFIRMED') THEN
            RAISE EXCEPTION 'A not-met readiness posture requires a human-accepted open structured action';
        END IF;
    END IF;

    SELECT count(*), count(DISTINCT "advisor_proposal_turn_id")
      INTO current_dimension_count, distinct_proposal_count
      FROM "requirement_judgments"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id"
       AND "superseded_at" IS NULL;

    IF current_dimension_count <> 3 OR distinct_proposal_count <> 1 THEN
        RAISE EXCEPTION 'A human disposition must atomically establish all three native judgment dimensions from one advisor proposal';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER requirement_judgments_shape_is_valid
    BEFORE INSERT ON "requirement_judgments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_judgment_shape();
CREATE CONSTRAINT TRIGGER requirement_judgments_semantics_at_commit
    AFTER INSERT OR UPDATE ON "requirement_judgments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_judgment_semantics();

-- Supersession is append-only. The old record gets only one reversible marker
-- change; a raw writer cannot rewrite its facts or retire it without a same-
-- cell successor at COMMIT.
CREATE FUNCTION forgeops_adjudication_revision_row_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '% is append-only and cannot be deleted', TG_TABLE_NAME;
    END IF;

    IF TG_TABLE_NAME = 'session_claims' THEN
        IF OLD."superseded_at" IS NOT NULL
            OR NEW."superseded_at" IS NULL
            OR OLD."approval_state" <> 'APPROVED'
            OR NEW."approval_state" <> 'SUPERSEDED'
            OR (to_jsonb(OLD) - 'superseded_at' - 'approval_state' - 'transaction_id')
                IS DISTINCT FROM (to_jsonb(NEW) - 'superseded_at' - 'approval_state' - 'transaction_id')
        THEN
            RAISE EXCEPTION 'SessionClaim facts are immutable; only a current approved claim may transition to SUPERSEDED';
        END IF;
    ELSE
        IF OLD."superseded_at" IS NOT NULL
            OR NEW."superseded_at" IS NULL
            OR (to_jsonb(OLD) - 'superseded_at' - 'transaction_id')
                IS DISTINCT FROM (to_jsonb(NEW) - 'superseded_at' - 'transaction_id')
        THEN
            RAISE EXCEPTION 'RequirementJudgment facts are immutable; only a current judgment may be superseded';
        END IF;
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_adjudication_revision_successor_graph()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_TABLE_NAME = 'session_claims' THEN
        IF NEW."superseded_at" IS NOT NULL
            AND (
                SELECT count(*)
                  FROM "session_claims" successor
                 WHERE successor."organization_id" = NEW."organization_id"
                   AND successor."adjudication_session_id" = NEW."adjudication_session_id"
                   AND successor."project_id" = NEW."project_id"
                   AND successor."source_requirement_id" IS NOT DISTINCT FROM NEW."source_requirement_id"
                   AND successor."logical_id" = NEW."logical_id"
                   AND successor."supersedes_claim_id" = NEW."session_claim_id"
                   AND successor."approval_state" = 'APPROVED'
                   AND successor."superseded_at" IS NULL
            ) <> 1
        THEN
            RAISE EXCEPTION 'A retired SessionClaim requires exactly one current same-logical-identity successor';
        END IF;

        IF NEW."superseded_at" IS NULL
            AND NEW."supersedes_claim_id" IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM "session_claims" predecessor
                 WHERE predecessor."organization_id" = NEW."organization_id"
                   AND predecessor."adjudication_session_id" = NEW."adjudication_session_id"
                   AND predecessor."project_id" = NEW."project_id"
                   AND predecessor."source_requirement_id" IS NOT DISTINCT FROM NEW."source_requirement_id"
                   AND predecessor."logical_id" = NEW."logical_id"
                   AND predecessor."session_claim_id" = NEW."supersedes_claim_id"
                   AND predecessor."approval_state" = 'SUPERSEDED'
                   AND predecessor."superseded_at" IS NOT NULL
            )
        THEN
            RAISE EXCEPTION 'A current SessionClaim successor must name one retired same-logical-identity predecessor';
        END IF;

        IF NEW."superseded_at" IS NULL
            AND NEW."supersedes_claim_id" IS NULL
            AND EXISTS (
                SELECT 1 FROM "session_claims" predecessor
                 WHERE predecessor."organization_id" = NEW."organization_id"
                   AND predecessor."adjudication_session_id" = NEW."adjudication_session_id"
                   AND predecessor."project_id" = NEW."project_id"
                   AND predecessor."source_requirement_id" IS NOT DISTINCT FROM NEW."source_requirement_id"
                   AND predecessor."logical_id" = NEW."logical_id"
                   AND predecessor."superseded_at" IS NOT NULL
            )
        THEN
            RAISE EXCEPTION 'A current SessionClaim in an existing logical chain must name its retired predecessor';
        END IF;
    ELSE
        IF NEW."superseded_at" IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM "requirement_judgments" successor
                 WHERE successor."organization_id" = NEW."organization_id"
                   AND successor."adjudication_session_id" = NEW."adjudication_session_id"
                   AND successor."source_requirement_id" = NEW."source_requirement_id"
                   AND successor."dimension" = NEW."dimension"
                   AND successor."supersedes_judgment_id" = NEW."requirement_judgment_id"
            ) THEN
            RAISE EXCEPTION 'A superseded RequirementJudgment requires exactly one same-dimension successor';
        END IF;

        IF NEW."superseded_at" IS NULL
            AND EXISTS (
                SELECT 1 FROM "requirement_judgments" predecessor
                 WHERE predecessor."organization_id" = NEW."organization_id"
                   AND predecessor."adjudication_session_id" = NEW."adjudication_session_id"
                   AND predecessor."source_requirement_id" = NEW."source_requirement_id"
                   AND predecessor."dimension" = NEW."dimension"
                   AND predecessor."superseded_at" IS NOT NULL
            )
            AND NEW."supersedes_judgment_id" IS NULL
        THEN
            RAISE EXCEPTION 'A successor RequirementJudgment must name the retired same-dimension judgment';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER session_claims_revision_guard
    BEFORE UPDATE OR DELETE ON "session_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_revision_row_guard();
CREATE CONSTRAINT TRIGGER session_claims_successor_graph
    AFTER INSERT OR UPDATE ON "session_claims"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_revision_successor_graph();
CREATE TRIGGER requirement_judgments_revision_guard
    BEFORE UPDATE OR DELETE ON "requirement_judgments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_revision_row_guard();
CREATE CONSTRAINT TRIGGER requirement_judgments_successor_graph
    AFTER INSERT OR UPDATE ON "requirement_judgments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_revision_successor_graph();

-- Packs, sessions and transcript lines are never edited in place.
CREATE FUNCTION forgeops_adjudication_immutable_record()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION '% is immutable and cannot be changed or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER engagement_packs_immutable
    BEFORE UPDATE OR DELETE ON "engagement_packs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER engagement_pack_revisions_immutable
    BEFORE UPDATE OR DELETE ON "engagement_pack_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER adjudication_sessions_immutable
    BEFORE UPDATE OR DELETE ON "adjudication_sessions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();
CREATE TRIGGER advisor_turns_immutable
    BEFORE UPDATE OR DELETE ON "advisor_turns"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();

-- A proposed package/action can move only through an attributable human
-- acceptance and then an attributable WorkItem-link confirmation. No generic
-- update can turn an assistant suggestion into operational authority.
CREATE FUNCTION forgeops_adjudication_proposal_state_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '% is state-transition constrained and cannot be deleted', TG_TABLE_NAME;
    END IF;

    IF TG_TABLE_NAME = 'work_packages' THEN
        IF OLD."state" = 'PROPOSED' AND NEW."state" = 'ACCEPTED' THEN
            IF NEW."accepted_by_person_id" IS NULL
                OR NEW."accepted_at" IS NULL
                OR NEW."confirmed_by_person_id" IS NOT NULL
                OR NEW."confirmed_at" IS NOT NULL
                OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
                OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
                OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
                OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
                OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            THEN
                RAISE EXCEPTION 'A work package acceptance must retain proposal identity and record its human actor';
            END IF;
        ELSIF OLD."state" = 'ACCEPTED' AND NEW."state" = 'CONFIRMED' THEN
            IF NEW."accepted_by_person_id" IS DISTINCT FROM OLD."accepted_by_person_id"
                OR NEW."accepted_at" IS DISTINCT FROM OLD."accepted_at"
                OR NEW."title" IS DISTINCT FROM OLD."title"
                OR NEW."objective" IS DISTINCT FROM OLD."objective"
                OR NEW."confirmed_by_person_id" IS NULL
                OR NEW."confirmed_at" IS NULL
                OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
                OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
                OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
                OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
                OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            THEN
                RAISE EXCEPTION 'A work package confirmation may only add its human confirmation facts';
            END IF;
        ELSE
            RAISE EXCEPTION 'WorkPackage state may move only PROPOSED -> ACCEPTED -> CONFIRMED';
        END IF;
    ELSE
        IF OLD."state" = 'PROPOSED' AND NEW."state" = 'ACCEPTED' THEN
            IF NEW."accepted_by_person_id" IS NULL
                OR NEW."accepted_at" IS NULL
                OR NEW."confirmed_by_person_id" IS NOT NULL
                OR NEW."confirmed_at" IS NOT NULL
                OR NEW."work_item_id" IS NOT NULL
                OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
                OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
                OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
                OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
                OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
                OR NEW."work_package_id" IS DISTINCT FROM OLD."work_package_id"
                OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            THEN
                RAISE EXCEPTION 'An action acceptance must retain proposal identity and record its human actor';
            END IF;
        ELSIF OLD."state" = 'ACCEPTED' AND NEW."state" = 'CONFIRMED' THEN
            IF NEW."accepted_by_person_id" IS DISTINCT FROM OLD."accepted_by_person_id"
                OR NEW."accepted_at" IS DISTINCT FROM OLD."accepted_at"
                OR NEW."title" IS DISTINCT FROM OLD."title"
                OR NEW."description" IS DISTINCT FROM OLD."description"
                OR NEW."confirmed_by_person_id" IS NULL
                OR NEW."confirmed_at" IS NULL
                OR NEW."work_item_id" IS NULL
                OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
                OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
                OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
                OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
                OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
                OR NEW."work_package_id" IS DISTINCT FROM OLD."work_package_id"
                OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            THEN
                RAISE EXCEPTION 'An action confirmation may only add a human-confirmed WorkItem link';
            END IF;
        ELSE
            RAISE EXCEPTION 'ActionRecord state may move only PROPOSED -> ACCEPTED -> CONFIRMED';
        END IF;
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER work_packages_state_transition
    BEFORE UPDATE OR DELETE ON "work_packages"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_proposal_state_transition();
CREATE TRIGGER action_records_state_transition
    BEFORE UPDATE OR DELETE ON "action_records"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_proposal_state_transition();

CREATE FUNCTION forgeops_adjudication_package_action_semantics()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    package_row "work_packages"%ROWTYPE;
    action_row "action_records"%ROWTYPE;
    session_project_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'action_records' THEN
        SELECT * INTO package_row
          FROM "work_packages"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "work_package_id" = NEW."work_package_id";
        SELECT "project_id" INTO session_project_id
          FROM "adjudication_sessions"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id";

        IF NOT FOUND
            OR NEW."project_id" IS DISTINCT FROM session_project_id
            OR package_row."advisor_proposal_turn_id" IS DISTINCT FROM NEW."advisor_proposal_turn_id"
            OR package_row."state" IS DISTINCT FROM NEW."state"
        THEN
            RAISE EXCEPTION 'ActionRecord must track its same-session package state and project';
        END IF;
    ELSE
        SELECT * INTO action_row
          FROM "action_records"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "work_package_id" = NEW."work_package_id";

        IF NOT FOUND OR action_row."state" IS DISTINCT FROM NEW."state" THEN
            RAISE EXCEPTION 'A work package may advance only with its same-state action record';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER action_records_package_semantics
    AFTER INSERT OR UPDATE ON "action_records"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_package_action_semantics();
CREATE CONSTRAINT TRIGGER work_packages_action_semantics
    AFTER INSERT OR UPDATE ON "work_packages"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_package_action_semantics();

ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_accepted_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "accepted_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_packages"
    ADD CONSTRAINT "work_packages_confirmed_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "confirmed_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_accepted_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "accepted_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "action_records"
    ADD CONSTRAINT "action_records_confirmed_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "confirmed_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Native contract disposition and legacy TailoringAssessment may never both
-- be current for one matrix cell. The paired deferred guards close both raw
-- SQL insertion orders; Phase 1 uses an initially-unassessed source row.
CREATE FUNCTION forgeops_adjudication_no_dual_contract_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    target_org UUID;
    target_project UUID;
    target_requirement UUID;
BEGIN
    IF TG_TABLE_NAME = 'requirement_judgments' THEN
        IF NEW."dimension" <> 'CONTRACT_DISPOSITION' OR NEW."superseded_at" IS NOT NULL THEN
            RETURN NEW;
        END IF;
        target_org := NEW."organization_id";
        target_project := NEW."project_id";
        target_requirement := NEW."source_requirement_id";
    ELSE
        IF NEW."superseded_at" IS NOT NULL THEN
            RETURN NEW;
        END IF;
        target_org := NEW."organization_id";
        target_project := NEW."project_id";
        target_requirement := NEW."source_requirement_id";
    END IF;

    IF EXISTS (
        SELECT 1 FROM "tailoring_assessments" assessment
         WHERE assessment."organization_id" = target_org
           AND assessment."project_id" = target_project
           AND assessment."source_requirement_id" = target_requirement
           AND assessment."superseded_at" IS NULL
    ) AND EXISTS (
        SELECT 1 FROM "requirement_judgments" judgment
         WHERE judgment."organization_id" = target_org
           AND judgment."project_id" = target_project
           AND judgment."source_requirement_id" = target_requirement
           AND judgment."dimension" = 'CONTRACT_DISPOSITION'
           AND judgment."superseded_at" IS NULL
    ) THEN
        RAISE EXCEPTION 'A matrix cell may not have both a current legacy TailoringAssessment and native contract judgment';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER requirement_judgments_no_dual_contract_authority
    AFTER INSERT OR UPDATE ON "requirement_judgments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_no_dual_contract_authority();
CREATE CONSTRAINT TRIGGER tailoring_assessments_no_dual_contract_authority
    AFTER INSERT OR UPDATE ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_no_dual_contract_authority();

-- -------------------------------------------------------------------------
-- Canonical Phase 1 snapshot reconciliation
--
-- The first draft of this migration deliberately introduced the generic
-- advisor behind a distinct run discriminator.  The public contract was then
-- tightened before merge: it calls the fields `operation`,
-- `adjudicationSessionId`, `relevantClaims`, and
-- `linkedEvidenceSummaries`, and carries the complete immutable pack revision
-- rather than a local rendering.  Replace the generic-only functions below;
-- the legacy T2 function remains separately named and untouched.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forgeops_adjudication_advisor_input_snapshot_shape_is_valid(value JSONB)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    context_keys TEXT[] := ARRAY[
        'organizationId', 'programId', 'projectId', 'adjudicationSessionId',
        'requirementSetId', 'sourceRequirementId', 'engagementPackRevision',
        'requirement', 'currentAssessment', 'tailoringScheme', 'relevantClaims',
        'linkedEvidenceSummaries', 'operation'
    ];
    question_keys TEXT[] := ARRAY[
        'organizationId', 'programId', 'projectId', 'adjudicationSessionId',
        'requirementSetId', 'sourceRequirementId', 'engagementPackRevision',
        'requirement', 'currentAssessment', 'tailoringScheme', 'relevantClaims',
        'linkedEvidenceSummaries', 'operation', 'humanQuestion', 'additionalContext'
    ];
    proposal_keys TEXT[] := ARRAY[
        'organizationId', 'programId', 'projectId', 'adjudicationSessionId',
        'requirementSetId', 'sourceRequirementId', 'engagementPackRevision',
        'requirement', 'currentAssessment', 'tailoringScheme', 'relevantClaims',
        'linkedEvidenceSummaries', 'operation', 'advisorQuestionTurnId', 'question',
        'advisorAnswerTurnId', 'answer', 'additionalContext'
    ];
BEGIN
    IF jsonb_typeof(value) <> 'object'
        OR NOT (value ?& context_keys)
        OR jsonb_typeof(value -> 'engagementPackRevision') <> 'object'
        OR jsonb_typeof(value -> 'requirement') <> 'object'
        OR jsonb_typeof(value -> 'tailoringScheme') <> 'object'
        OR jsonb_typeof(value -> 'relevantClaims') <> 'array'
        OR jsonb_typeof(value -> 'linkedEvidenceSummaries') <> 'array'
        OR COALESCE(jsonb_typeof(value -> 'currentAssessment'), 'missing') NOT IN ('object', 'null')
    THEN
        RETURN false;
    END IF;

    IF value ->> 'operation' = 'ASK_FOCUSED_QUESTION' THEN
        RETURN (value - question_keys) = '{}'::jsonb
            AND COALESCE(jsonb_typeof(value -> 'humanQuestion'), 'missing') IN ('string', 'null')
            AND COALESCE(jsonb_typeof(value -> 'additionalContext'), 'missing') IN ('string', 'null')
            AND forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'humanQuestion', 8000)
            AND forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'additionalContext', 8000);
    END IF;

    IF value ->> 'operation' = 'PROPOSE_AFTER_ANSWER' THEN
        RETURN (value - proposal_keys) = '{}'::jsonb
            AND jsonb_typeof(value -> 'question') = 'object'
            AND jsonb_typeof(value -> 'answer') = 'object'
            AND COALESCE(jsonb_typeof(value -> 'additionalContext'), 'missing') IN ('string', 'null')
            AND forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'additionalContext', 8000)
            AND value ? 'advisorQuestionTurnId'
            AND value ? 'advisorAnswerTurnId';
    END IF;

    RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_advisor_run_input_matches_source()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    source_row "source_requirements"%ROWTYPE;
    source_snapshot JSONB;
    pack_row "engagement_pack_revisions"%ROWTYPE;
    pack_snapshot JSONB;
    scheme_row "tailoring_schemes"%ROWTYPE;
    scheme_snapshot JSONB;
    claims_snapshot JSONB;
    evidence_snapshot JSONB;
    question_turn "advisor_turns"%ROWTYPE;
    answer_turn "advisor_turns"%ROWTYPE;
    retry_run "assistant_runs"%ROWTYPE;
    operation TEXT;
BEGIN
    -- The full immutable input is durable model provenance.  A source word is
    -- not a safe exception: it must fail closed rather than preserve a secret
    -- in a run snapshot merely because it arrived in `verbatimText`.
    IF forgeops_assistant_contains_transport_secret(NEW."input_snapshot"::text) THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot must not persist credentials or presigned URLs';
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
     -- This is the narrow admission lock for a model request.  It commits
     -- before provider I/O, but serializes every competing request/run insert
     -- long enough for the later writer to observe the first durable pending
     -- run.  A shared lock here would permit a lock-upgrade deadlock between
     -- concurrent raw writers.
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor run must name an available tenant-scoped session';
    END IF;

    IF session_row."state" <> 'IN_REVIEW'
        OR NEW."program_id" IS DISTINCT FROM session_row."program_id"
        OR NEW."project_id" IS DISTINCT FROM session_row."project_id"
        OR NEW."requirement_set_id" IS DISTINCT FROM session_row."requirement_set_id"
        OR NEW."source_requirement_id" IS DISTINCT FROM session_row."source_requirement_id"
        OR NEW."tailoring_scheme_id" IS DISTINCT FROM session_row."tailoring_scheme_id"
        OR NEW."input_assessment_id" IS NOT NULL
    THEN
        RAISE EXCEPTION 'Adjudication advisor run references must exactly match an in-review session baseline';
    END IF;

    -- A pending run is the durable pre-provider reservation.  It intentionally
    -- spans both operations: while one Terra call is in flight, no other call
    -- may race it for this session row.  A failure or AdvisorTurn is terminal,
    -- so a visible failed run remains explicitly retryable.
    IF EXISTS (
        SELECT 1
          FROM "assistant_runs" run
         WHERE run."organization_id" = NEW."organization_id"
           AND run."project_id" = NEW."project_id"
           AND run."adjudication_session_id" = NEW."adjudication_session_id"
           AND run."source_requirement_id" = NEW."source_requirement_id"
           AND run."kind" = 'ADJUDICATION_ADVISOR'
           AND NOT EXISTS (
               SELECT 1
                 FROM "assistant_run_failures" failure
                WHERE failure."organization_id" = run."organization_id"
                  AND failure."assistant_run_id" = run."assistant_run_id"
           )
           AND NOT EXISTS (
               SELECT 1
                 FROM "advisor_turns" terminal
                WHERE terminal."organization_id" = run."organization_id"
                  AND terminal."assistant_run_id" = run."assistant_run_id"
           )
    ) THEN
        RAISE EXCEPTION 'An adjudication session already has a pending advisor run';
    END IF;

    operation := NEW."input_snapshot" ->> 'operation';
    IF operation = 'ASK_FOCUSED_QUESTION' AND (
        EXISTS (
            SELECT 1
              FROM "advisor_turns" question
             WHERE question."organization_id" = NEW."organization_id"
               AND question."project_id" = NEW."project_id"
               AND question."adjudication_session_id" = NEW."adjudication_session_id"
               AND question."source_requirement_id" = NEW."source_requirement_id"
               AND question."kind" = 'ASSISTANT_QUESTION'
               AND NOT EXISTS (
                   SELECT 1
                     FROM "advisor_turns" answer
                    WHERE answer."organization_id" = question."organization_id"
                      AND answer."reply_to_advisor_turn_id" = question."advisor_turn_id"
                      AND answer."kind" = 'HUMAN_ANSWER'
               )
        ) OR EXISTS (
            SELECT 1
              FROM "advisor_turns" answer
             WHERE answer."organization_id" = NEW."organization_id"
               AND answer."project_id" = NEW."project_id"
               AND answer."adjudication_session_id" = NEW."adjudication_session_id"
               AND answer."source_requirement_id" = NEW."source_requirement_id"
               AND answer."kind" = 'HUMAN_ANSWER'
               AND NOT EXISTS (
                   SELECT 1
                     FROM "advisor_turns" proposal
                    WHERE proposal."organization_id" = answer."organization_id"
                      AND proposal."reply_to_advisor_turn_id" = answer."advisor_turn_id"
                      AND proposal."kind" = 'ASSISTANT_PROPOSAL'
               )
        )
    ) THEN
        RAISE EXCEPTION 'A focused advisor question cannot start until the active transcript cycle is complete';
    END IF;

    IF NEW."input_snapshot" ->> 'organizationId' IS DISTINCT FROM NEW."organization_id"::text
        OR NEW."input_snapshot" ->> 'programId' IS DISTINCT FROM NEW."program_id"::text
        OR NEW."input_snapshot" ->> 'projectId' IS DISTINCT FROM NEW."project_id"::text
        OR NEW."input_snapshot" ->> 'requirementSetId' IS DISTINCT FROM NEW."requirement_set_id"::text
        OR NEW."input_snapshot" ->> 'sourceRequirementId' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" ->> 'adjudicationSessionId' IS DISTINCT FROM NEW."adjudication_session_id"::text
        OR NEW."input_snapshot" -> 'currentAssessment' IS DISTINCT FROM 'null'::jsonb
    THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot identity does not match its persisted session';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "tailoring_assessments" assessment
         WHERE assessment."organization_id" = NEW."organization_id"
           AND assessment."project_id" = NEW."project_id"
           AND assessment."source_requirement_id" = NEW."source_requirement_id"
           AND assessment."superseded_at" IS NULL
    ) THEN
        RAISE EXCEPTION 'An adjudication session cannot snapshot a legacy authoritative assessment';
    END IF;

    SELECT * INTO source_row
      FROM "source_requirements"
     WHERE "organization_id" = NEW."organization_id"
       AND "requirement_set_id" = NEW."requirement_set_id"
       AND "document_revision_id" = session_row."source_document_revision_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor source requirement is unavailable in the session baseline';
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

    IF NEW."input_snapshot" -> 'requirement' IS DISTINCT FROM source_snapshot THEN
        RAISE EXCEPTION 'Adjudication advisor requirement snapshot must exactly match immutable SourceRequirement %', NEW."source_requirement_id";
    END IF;

    SELECT * INTO pack_row
      FROM "engagement_pack_revisions"
     WHERE "organization_id" = NEW."organization_id"
       AND "engagement_pack_revision_id" = session_row."engagement_pack_revision_id";

    IF NOT FOUND OR pack_row."configuration" ->> 'tailoringSchemeId'
        IS DISTINCT FROM session_row."tailoring_scheme_id"::text THEN
        RAISE EXCEPTION 'Adjudication session must retain a pack revision configured for its selected scheme';
    END IF;

    pack_snapshot := jsonb_build_object(
        'id', pack_row."engagement_pack_revision_id"::text,
        'organizationId', pack_row."organization_id"::text,
        'engagementPackId', pack_row."engagement_pack_id"::text,
        'revision', pack_row."revision",
        'configuration', pack_row."configuration",
        'contentSha256', pack_row."content_sha256",
        'supersedesEngagementPackRevisionId', pack_row."supersedes_engagement_pack_revision_id"::text,
        'createdByPersonId', pack_row."created_by_person_id"::text,
        'createdAt', to_char(
            date_trunc('milliseconds', pack_row."created_at" AT TIME ZONE 'UTC'),
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        )
    );

    IF NEW."input_snapshot" -> 'engagementPackRevision' IS DISTINCT FROM pack_snapshot THEN
        RAISE EXCEPTION 'Adjudication advisor input must retain the exact engagement-pack revision';
    END IF;

    SELECT * INTO scheme_row
      FROM "tailoring_schemes"
     WHERE "organization_id" = NEW."organization_id"
       AND "project_id" = NEW."project_id"
       AND "tailoring_scheme_id" = NEW."tailoring_scheme_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Adjudication advisor tailoring scheme is unavailable';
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
                    'definition', code."definition",
                    'requiresRationale', code."requires_rationale",
                    'requiresEvidence', code."requires_evidence",
                    'countsAsGap', code."counts_as_gap",
                    'requiresExternalAcceptance', code."requires_external_acceptance",
                    'isTerminal', code."is_terminal"
                ) ORDER BY code."code_id", code."tailoring_code_id"
            )
              FROM "tailoring_codes" code
             WHERE code."organization_id" = NEW."organization_id"
               AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
        ), '[]'::jsonb)
    ) INTO scheme_snapshot;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', claim."session_claim_id"::text,
            'organizationId', claim."organization_id"::text,
            'projectId', claim."project_id"::text,
            'adjudicationSessionId', claim."adjudication_session_id"::text,
            'logicalId', claim."logical_id"::text,
            'sourceRequirementId', claim."source_requirement_id"::text,
            'kind', claim."kind"::text,
            'statement', claim."statement",
            'structuredValue', claim."structured_value",
            'sourceLabel', claim."source_label",
            'sourceDocumentRevisionId', claim."source_document_revision_id"::text,
            'evidenceDocumentRevisionId', claim."evidence_document_revision_id"::text,
            'confidence', claim."confidence"::text,
            'approvalState', claim."approval_state"::text,
            'ownerPersonId', claim."owner_person_id"::text,
            'effectiveAt', CASE WHEN claim."effective_at" IS NULL THEN NULL ELSE to_char(date_trunc('milliseconds', claim."effective_at" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
            'approvedByPersonId', claim."approved_by_person_id"::text,
            'approvedAt', CASE WHEN claim."approved_at" IS NULL THEN NULL ELSE to_char(date_trunc('milliseconds', claim."approved_at" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
            'supersedesSessionClaimId', claim."supersedes_claim_id"::text,
            'supersededAt', NULL,
            'createdByPersonId', claim."created_by_person_id"::text,
            'createdBySessionId', claim."created_session_id"::text,
            'createdAt', to_char(date_trunc('milliseconds', claim."created_at" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        ) ORDER BY claim."created_at", claim."session_claim_id"
    ), '[]'::jsonb) INTO claims_snapshot
      FROM "session_claims" claim
     WHERE claim."organization_id" = NEW."organization_id"
       AND claim."adjudication_session_id" = NEW."adjudication_session_id"
       AND claim."superseded_at" IS NULL;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', evidence."tailoring_evidence_link_id"::text,
            'projectId', evidence."project_id"::text,
            'sourceRequirementId', evidence."source_requirement_id"::text,
            'tailoringAssessmentId', evidence."tailoring_assessment_id"::text,
            'artifactDocumentRevisionId', evidence."artifact_document_revision_id"::text,
            'summary', evidence."summary",
            'sourceLabel', evidence."source_label"
        ) ORDER BY evidence."created_at", evidence."tailoring_evidence_link_id"
    ), '[]'::jsonb) INTO evidence_snapshot
      FROM "tailoring_evidence_links" evidence
     WHERE evidence."organization_id" = NEW."organization_id"
       AND evidence."project_id" = NEW."project_id"
       AND evidence."source_requirement_id" = NEW."source_requirement_id";

    IF NEW."input_snapshot" -> 'tailoringScheme' IS DISTINCT FROM scheme_snapshot
        OR NEW."input_snapshot" -> 'relevantClaims' IS DISTINCT FROM claims_snapshot
        OR NEW."input_snapshot" -> 'linkedEvidenceSummaries' IS DISTINCT FROM evidence_snapshot
    THEN
        RAISE EXCEPTION 'Adjudication advisor input snapshot must exactly match the selected scheme, claims, and evidence summaries';
    END IF;

    IF NEW."input_snapshot" ->> 'operation' = 'PROPOSE_AFTER_ANSWER' THEN
        SELECT * INTO question_turn
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id"::text = NEW."input_snapshot" ->> 'advisorQuestionTurnId';
        SELECT * INTO answer_turn
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id"::text = NEW."input_snapshot" ->> 'advisorAnswerTurnId';

        IF question_turn."advisor_turn_id" IS NULL
            OR answer_turn."advisor_turn_id" IS NULL
            OR question_turn."kind" <> 'ASSISTANT_QUESTION'
            OR answer_turn."kind" <> 'HUMAN_ANSWER'
            OR answer_turn."reply_to_advisor_turn_id" IS DISTINCT FROM question_turn."advisor_turn_id"
            OR NEW."input_snapshot" -> 'question' IS DISTINCT FROM question_turn."output_snapshot"
            OR NEW."input_snapshot" -> 'answer' IS DISTINCT FROM jsonb_build_object('answer', answer_turn."rendered_message")
        THEN
            RAISE EXCEPTION 'Adjudication proposal input must retain the exact prior question and human answer';
        END IF;

        IF EXISTS (
            SELECT 1
              FROM "advisor_turns" proposal
             WHERE proposal."organization_id" = NEW."organization_id"
               AND proposal."project_id" = NEW."project_id"
               AND proposal."adjudication_session_id" = NEW."adjudication_session_id"
               AND proposal."source_requirement_id" = NEW."source_requirement_id"
               AND proposal."kind" = 'ASSISTANT_PROPOSAL'
               AND proposal."reply_to_advisor_turn_id" = answer_turn."advisor_turn_id"
        ) THEN
            RAISE EXCEPTION 'An exact human answer already has its advisor proposal';
        END IF;
    END IF;

    IF NEW."retry_of_assistant_run_id" IS NOT NULL THEN
        SELECT * INTO retry_run
          FROM "assistant_runs"
         WHERE "organization_id" = NEW."organization_id"
           AND "assistant_run_id" = NEW."retry_of_assistant_run_id";

        IF NOT FOUND
            OR retry_run."kind" <> 'ADJUDICATION_ADVISOR'
            OR retry_run."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
            OR retry_run."project_id" IS DISTINCT FROM NEW."project_id"
            OR retry_run."requirement_set_id" IS DISTINCT FROM NEW."requirement_set_id"
            OR retry_run."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
            OR retry_run."input_snapshot" ->> 'operation' IS DISTINCT FROM NEW."input_snapshot" ->> 'operation'
            OR NOT EXISTS (
                SELECT 1 FROM "assistant_run_failures" failure
                 WHERE failure."organization_id" = NEW."organization_id"
                   AND failure."assistant_run_id" = retry_run."assistant_run_id"
            )
        THEN
            RAISE EXCEPTION 'An adjudication advisor retry must link one failed same-session same-operation run';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_citations_are_valid(
    target_organization_id UUID,
    target_project_id UUID,
    target_session_id UUID,
    target_requirement_id UUID,
    citations JSONB
)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
    citation JSONB;
    source_text TEXT;
    source_tag TEXT;
    source_locator JSONB;
    quote_text TEXT;
    citation_source_id UUID;
    claim_statement TEXT;
    claim_label TEXT;
    evidence_summary TEXT;
    evidence_label TEXT;
BEGIN
    IF jsonb_typeof(citations) <> 'array'
        OR jsonb_array_length(citations) < 1
        OR jsonb_array_length(citations) > 20
    THEN
        RETURN false;
    END IF;

    SELECT requirement."verbatim_text", requirement."source_tag", jsonb_build_object(
        'page', requirement."locator_page",
        'section', requirement."locator_section",
        'additional', requirement."locator_additional"
    ) INTO source_text, source_tag, source_locator
      FROM "adjudication_sessions" session
      JOIN "source_requirements" requirement
        ON requirement."organization_id" = session."organization_id"
       AND requirement."requirement_set_id" = session."requirement_set_id"
       AND requirement."document_revision_id" = session."source_document_revision_id"
       AND requirement."source_requirement_id" = session."source_requirement_id"
     WHERE session."organization_id" = target_organization_id
       AND session."project_id" = target_project_id
       AND session."adjudication_session_id" = target_session_id
       AND session."source_requirement_id" = target_requirement_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    FOR citation IN SELECT value FROM jsonb_array_elements(citations)
    LOOP
        IF jsonb_typeof(citation) <> 'object'
            OR (citation - ARRAY['sourceKind', 'sourceId', 'sourceTag', 'locator', 'quotedText']) <> '{}'::jsonb
            OR COALESCE(citation ->> 'sourceKind', '') NOT IN ('REQUIREMENT', 'SESSION_CLAIM', 'EVIDENCE_SUMMARY')
            OR COALESCE(jsonb_typeof(citation -> 'sourceTag'), 'missing') NOT IN ('string', 'null')
            OR NOT COALESCE(
                forgeops_assistant_optional_trimmed_text_is_valid(citation ->> 'sourceTag', 200), false
            )
            OR COALESCE(jsonb_typeof(citation -> 'locator'), 'missing') NOT IN ('object', 'null')
            OR COALESCE(jsonb_typeof(citation -> 'quotedText'), 'missing') <> 'string'
        THEN
            RETURN false;
        END IF;

        BEGIN
            citation_source_id := (citation ->> 'sourceId')::UUID;
        EXCEPTION WHEN invalid_text_representation THEN
            RETURN false;
        END;
        quote_text := citation ->> 'quotedText';

        IF quote_text IS NULL OR char_length(quote_text) > 12000
            OR forgeops_assistant_js_trim(quote_text) = '' THEN
            RETURN false;
        END IF;

        IF citation ->> 'sourceKind' = 'REQUIREMENT' THEN
            IF citation_source_id IS DISTINCT FROM target_requirement_id
                OR position(quote_text IN source_text) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM source_tag)
                OR (citation -> 'locator' <> 'null'::jsonb AND citation -> 'locator' IS DISTINCT FROM source_locator)
            THEN
                RETURN false;
            END IF;
        ELSIF citation ->> 'sourceKind' = 'SESSION_CLAIM' THEN
            SELECT claim."statement", claim."source_label"
              INTO claim_statement, claim_label
              FROM "session_claims" claim
             WHERE claim."organization_id" = target_organization_id
               AND claim."project_id" = target_project_id
               AND claim."adjudication_session_id" = target_session_id
               AND claim."session_claim_id" = citation_source_id
               AND claim."superseded_at" IS NULL;

            IF NOT FOUND
                OR position(quote_text IN claim_statement) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM claim_label)
                OR citation -> 'locator' <> 'null'::jsonb
            THEN
                RETURN false;
            END IF;
        ELSE
            SELECT evidence."summary", evidence."source_label"
              INTO evidence_summary, evidence_label
              FROM "tailoring_evidence_links" evidence
             WHERE evidence."organization_id" = target_organization_id
               AND evidence."project_id" = target_project_id
               AND evidence."source_requirement_id" = target_requirement_id
               AND evidence."tailoring_evidence_link_id" = citation_source_id;

            IF NOT FOUND
                OR position(quote_text IN evidence_summary) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM evidence_label)
                OR citation -> 'locator' <> 'null'::jsonb
            THEN
                RETURN false;
            END IF;
        END IF;
    END LOOP;

    RETURN true;
END;
$$;

-- Citation validation is against the immutable run input, not whichever claim
-- or evidence row happens to be current when the provider returns.  A claim
-- can legitimately be superseded while an out-of-transaction model call is in
-- flight; rejecting its exact historical quotation would destroy the very
-- reconstruction trail the run exists to preserve.
CREATE OR REPLACE FUNCTION forgeops_adjudication_snapshot_citations_are_valid(
    input_snapshot JSONB,
    citations JSONB
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    citation JSONB;
    source_value JSONB;
    claim_value JSONB;
    evidence_value JSONB;
    quote_text TEXT;
BEGIN
    IF jsonb_typeof(input_snapshot) <> 'object'
        OR jsonb_typeof(citations) <> 'array'
        OR jsonb_array_length(citations) < 1
        OR jsonb_array_length(citations) > 20
        OR jsonb_typeof(input_snapshot -> 'requirement') <> 'object'
        OR jsonb_typeof(input_snapshot -> 'relevantClaims') <> 'array'
        OR jsonb_typeof(input_snapshot -> 'linkedEvidenceSummaries') <> 'array'
    THEN
        RETURN false;
    END IF;

    source_value := input_snapshot -> 'requirement';
    FOR citation IN SELECT value FROM jsonb_array_elements(citations)
    LOOP
        IF jsonb_typeof(citation) <> 'object'
            OR (citation - ARRAY['sourceKind', 'sourceId', 'sourceTag', 'locator', 'quotedText']) <> '{}'::jsonb
            OR COALESCE(citation ->> 'sourceKind', '') NOT IN ('REQUIREMENT', 'SESSION_CLAIM', 'EVIDENCE_SUMMARY')
            OR COALESCE(jsonb_typeof(citation -> 'sourceTag'), 'missing') NOT IN ('string', 'null')
            OR NOT COALESCE(
                forgeops_assistant_optional_trimmed_text_is_valid(citation ->> 'sourceTag', 200), false
            )
            OR COALESCE(jsonb_typeof(citation -> 'locator'), 'missing') NOT IN ('object', 'null')
            OR COALESCE(jsonb_typeof(citation -> 'quotedText'), 'missing') <> 'string'
        THEN
            RETURN false;
        END IF;
        quote_text := citation ->> 'quotedText';
        IF quote_text IS NULL
            OR char_length(quote_text) > 12000
            OR forgeops_assistant_js_trim(quote_text) = '' THEN
            RETURN false;
        END IF;

        IF citation ->> 'sourceKind' = 'REQUIREMENT' THEN
            IF citation ->> 'sourceId' IS DISTINCT FROM source_value ->> 'id'
                OR position(quote_text IN COALESCE(source_value ->> 'verbatimText', '')) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM source_value ->> 'sourceTag')
                OR (citation -> 'locator' <> 'null'::jsonb AND citation -> 'locator' IS DISTINCT FROM source_value -> 'locator')
            THEN
                RETURN false;
            END IF;
        ELSIF citation ->> 'sourceKind' = 'SESSION_CLAIM' THEN
            SELECT value INTO claim_value
              FROM jsonb_array_elements(input_snapshot -> 'relevantClaims')
             WHERE value ->> 'id' = citation ->> 'sourceId'
             LIMIT 1;
            IF claim_value IS NULL
                OR position(quote_text IN COALESCE(claim_value ->> 'statement', '')) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM claim_value ->> 'sourceLabel')
                OR citation -> 'locator' <> 'null'::jsonb
            THEN
                RETURN false;
            END IF;
        ELSE
            SELECT value INTO evidence_value
              FROM jsonb_array_elements(input_snapshot -> 'linkedEvidenceSummaries')
             WHERE value ->> 'id' = citation ->> 'sourceId'
             LIMIT 1;
            IF evidence_value IS NULL
                OR position(quote_text IN COALESCE(evidence_value ->> 'summary', '')) = 0
                OR (citation -> 'sourceTag' <> 'null'::jsonb AND citation ->> 'sourceTag' IS DISTINCT FROM evidence_value ->> 'sourceLabel')
                OR citation -> 'locator' <> 'null'::jsonb
            THEN
                RETURN false;
            END IF;
        END IF;
    END LOOP;

    RETURN true;
END;
$$;

-- These helpers make the stored advisor snapshot as readable as the shared
-- Zod contract.  The advisory output itself is immutable evidence, so a raw
-- writer must not be able to commit a value that will later fail `mapTurn`.
CREATE OR REPLACE FUNCTION forgeops_adjudication_json_uuid_is_valid(value JSONB)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT jsonb_typeof(value) = 'string'
        AND value #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_optional_json_uuid_is_valid(value JSONB)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT value = 'null'::jsonb
        OR forgeops_adjudication_json_uuid_is_valid(value)
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_optional_iso_datetime_is_valid(value JSONB)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    candidate TEXT;
BEGIN
    IF value = 'null'::jsonb THEN
        RETURN true;
    END IF;

    IF jsonb_typeof(value) <> 'string' THEN
        RETURN false;
    END IF;

    candidate := value #>> '{}';
    -- `z.iso.datetime()` in the shared contract uses a UTC ISO wire value.
    -- Check both its lexical form and PostgreSQL's calendar/time parser so a
    -- value such as 2026-99-99T99:99:99Z cannot survive a raw insert.
    IF candidate !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$' THEN
        RETURN false;
    END IF;

    BEGIN
        PERFORM candidate::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
        RETURN false;
    END;

    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_lifecycle_trigger_shape_is_valid(value JSONB)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    required_keys TEXT[] := ARRAY['description', 'expectedAt', 'sourceSessionClaimId'];
BEGIN
    IF value = 'null'::jsonb THEN
        RETURN true;
    END IF;

    RETURN jsonb_typeof(value) = 'object'
        AND value ?& required_keys
        AND (value - required_keys) = '{}'::jsonb
        AND jsonb_typeof(value -> 'description') = 'string'
        AND forgeops_assistant_optional_trimmed_text_is_valid(value ->> 'description', 2000)
        AND btrim(value ->> 'description') <> ''
        AND forgeops_adjudication_optional_iso_datetime_is_valid(value -> 'expectedAt')
        AND forgeops_adjudication_optional_json_uuid_is_valid(value -> 'sourceSessionClaimId');
END;
$$;

-- The service hashes `JSON.stringify` of a recursively key-sorted value. JSONB
-- text is intentionally *not* used here: PostgreSQL adds presentation spaces
-- and applies its own object-key ordering. Render the small JSON vocabulary
-- used by an advisor output without whitespace, preserving array order and
-- ordering keys by their UTF-8 bytes. The matching TypeScript helper uses the
-- same byte ordering, so a stored output hash is independently verifiable.
CREATE OR REPLACE FUNCTION forgeops_adjudication_canonical_json_text(value JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
    rendered TEXT;
    number_text TEXT;
BEGIN
    CASE jsonb_typeof(value)
        WHEN 'null' THEN
            RETURN 'null';
        WHEN 'boolean' THEN
            RETURN value #>> '{}';
        WHEN 'number' THEN
            -- Advisor output permits only the bounded confidence decimal. JSON
            -- numbers such as 0.500 must hash as JavaScript's `0.5`.
            number_text := value #>> '{}';
            number_text := regexp_replace(number_text, '(\.[0-9]*[1-9])0+$', '\1');
            RETURN regexp_replace(number_text, '\.0+$', '');
        WHEN 'string' THEN
            -- to_jsonb(text)::text supplies JSON's exact string escaping with
            -- no object/array presentation whitespace.
            RETURN to_jsonb(value #>> '{}')::TEXT;
        WHEN 'array' THEN
            SELECT COALESCE(
                string_agg(
                    forgeops_adjudication_canonical_json_text(item.value),
                    ',' ORDER BY item.position
                ),
                ''
            )
              INTO rendered
              FROM jsonb_array_elements(value) WITH ORDINALITY AS item(value, position);
            RETURN '[' || rendered || ']';
        WHEN 'object' THEN
            SELECT COALESCE(
                string_agg(
                    to_jsonb(item.key)::TEXT || ':' ||
                        forgeops_adjudication_canonical_json_text(item.value),
                    ',' ORDER BY convert_to(item.key, 'UTF8')
                ),
                ''
            )
              INTO rendered
              FROM jsonb_each(value) AS item(key, value);
            RETURN '{' || rendered || '}';
        ELSE
            RAISE EXCEPTION 'A canonical advisor JSON value has an unsupported type';
    END CASE;
END;
$$;

-- Input hashes are provenance, not decoration. The service calculates this
-- before an external model call, and raw writers must not be able to claim a
-- different immutable input than the one they actually persisted.
CREATE OR REPLACE FUNCTION forgeops_adjudication_advisor_run_input_sha256_is_exact()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."kind" = 'ADJUDICATION_ADVISOR'
        AND encode(
            digest(
                convert_to(
                    forgeops_adjudication_canonical_json_text(NEW."input_snapshot"),
                    'UTF8'
                ),
                'sha256'
            ),
            'hex'
        ) IS DISTINCT FROM NEW."input_sha256"
    THEN
        RAISE EXCEPTION 'Adjudication advisor inputSha256 must match its canonical input snapshot';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_advisor_runs_input_sha256_is_exact
    BEFORE INSERT ON "assistant_runs"
    FOR EACH ROW
    WHEN (NEW."kind" = 'ADJUDICATION_ADVISOR')
    EXECUTE FUNCTION forgeops_adjudication_advisor_run_input_sha256_is_exact();

CREATE OR REPLACE FUNCTION forgeops_adjudication_advisor_turn_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_scheme_id UUID;
    snapshot JSONB;
    proposal_contract JSONB;
    proposal_readiness JSONB;
    proposal_responsibility JSONB;
    proposal_package JSONB;
    proposal_actions JSONB;
    expected_action JSONB;
    run_snapshot JSONB;
BEGIN
    IF encode(digest(convert_to(NEW."rendered_message", 'UTF8'), 'sha256'), 'hex')
        IS DISTINCT FROM NEW."message_sha256" THEN
        RAISE EXCEPTION 'AdvisorTurn messageSha256 must match exact rendered message bytes';
    END IF;

    IF forgeops_assistant_contains_transport_secret(NEW."rendered_message") THEN
        RAISE EXCEPTION 'AdvisorTurn must not persist credentials or presigned URLs';
    END IF;

    SELECT session."tailoring_scheme_id"
      INTO session_scheme_id
      FROM "adjudication_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."project_id" = NEW."project_id"
       AND session."adjudication_session_id" = NEW."adjudication_session_id"
       AND session."source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AdvisorTurn must name an available tenant-scoped session requirement';
    END IF;

    IF NEW."kind" = 'HUMAN_ANSWER' THEN
        IF NEW."assistant_run_id" IS NOT NULL
            OR NEW."output_snapshot" IS NOT NULL
            OR NEW."output_sha256" IS NOT NULL
            OR NEW."proposed_applicability" IS NOT NULL
            OR NEW."proposed_tailoring_scheme_id" IS NOT NULL
            OR NEW."proposed_tailoring_code_id" IS NOT NULL
            OR NEW."proposed_rationale" IS NOT NULL
            OR NEW."identified_evidence_needs" IS NOT NULL
            OR NEW."possible_gap" IS NOT NULL
            OR NEW."proposed_closure_action" IS NOT NULL
            OR NEW."cited_supporting_source_text" IS NOT NULL
            OR NEW."assumptions" IS NOT NULL
            OR NEW."uncertainty" IS NOT NULL
            OR NEW."confidence" IS NOT NULL
            OR NEW."proposed_work_package_title" IS NOT NULL
            OR NEW."proposed_work_package_objective" IS NOT NULL
            OR NEW."proposed_action_title" IS NOT NULL
            OR NEW."proposed_action_description" IS NOT NULL
            OR NEW."reply_to_advisor_turn_id" IS NULL
            OR char_length(NEW."rendered_message") > 12000
            OR forgeops_assistant_js_trim(NEW."rendered_message") = ''
        THEN
            RAISE EXCEPTION 'A human advisor answer stores only its exact reply text and question link';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."assistant_run_id" IS NULL
        OR NEW."output_snapshot" IS NULL
        OR NEW."output_sha256" IS NULL
        OR jsonb_typeof(NEW."output_snapshot") <> 'object'
        OR forgeops_assistant_contains_transport_secret(
            (NEW."output_snapshot" - 'citedSupportingSourceText')::text
        )
    THEN
        RAISE EXCEPTION 'An assistant AdvisorTurn requires a safe exact output snapshot and AssistantRun';
    END IF;

    snapshot := NEW."output_snapshot";
    IF encode(
        digest(
            convert_to(forgeops_adjudication_canonical_json_text(snapshot), 'UTF8'),
            'sha256'
        ),
        'hex'
    ) IS DISTINCT FROM NEW."output_sha256" THEN
        RAISE EXCEPTION 'AdvisorTurn outputSha256 must match its canonical output snapshot';
    END IF;

    SELECT "input_snapshot" INTO run_snapshot
      FROM "assistant_runs"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id";
    IF run_snapshot IS NULL THEN
        RAISE EXCEPTION 'An assistant AdvisorTurn requires its immutable run input snapshot';
    END IF;

    IF NEW."kind" = 'ASSISTANT_QUESTION' THEN
        IF NEW."reply_to_advisor_turn_id" IS NOT NULL
            OR NOT (snapshot ?& ARRAY[
                'renderedMessage', 'focusedQuestion', 'citedSupportingSourceText', 'assumptions',
                'uncertainty'
            ])
            OR (snapshot - ARRAY['renderedMessage', 'focusedQuestion', 'citedSupportingSourceText', 'assumptions', 'uncertainty']) <> '{}'::jsonb
            OR COALESCE(jsonb_typeof(snapshot -> 'renderedMessage'), 'missing') <> 'string'
            OR char_length(snapshot ->> 'renderedMessage') > 12000
            OR forgeops_assistant_js_trim(snapshot ->> 'renderedMessage') = ''
            OR snapshot ->> 'renderedMessage' IS DISTINCT FROM NEW."rendered_message"
            OR COALESCE(jsonb_typeof(snapshot -> 'focusedQuestion'), 'missing') <> 'string'
            OR char_length(snapshot ->> 'focusedQuestion') > 4000
            OR forgeops_assistant_js_trim(snapshot ->> 'focusedQuestion') = ''
            OR NEW."cited_supporting_source_text" IS DISTINCT FROM snapshot -> 'citedSupportingSourceText'
            OR NEW."assumptions" IS DISTINCT FROM snapshot -> 'assumptions'
            OR NEW."uncertainty" IS DISTINCT FROM snapshot ->> 'uncertainty'
            OR NEW."confidence" IS NOT NULL
            OR NEW."proposed_applicability" IS NOT NULL
            OR NEW."proposed_tailoring_scheme_id" IS NOT NULL
            OR NEW."proposed_tailoring_code_id" IS NOT NULL
            OR NEW."proposed_rationale" IS NOT NULL
            OR NEW."identified_evidence_needs" IS NOT NULL
            OR NEW."possible_gap" IS NOT NULL
            OR NEW."proposed_closure_action" IS NOT NULL
            OR NEW."proposed_work_package_title" IS NOT NULL
            OR NEW."proposed_work_package_objective" IS NOT NULL
            OR NEW."proposed_action_title" IS NOT NULL
            OR NEW."proposed_action_description" IS NOT NULL
            OR NOT forgeops_assistant_text_array_is_valid(snapshot -> 'assumptions', 0, 50, 2000, true)
            OR COALESCE(jsonb_typeof(snapshot -> 'uncertainty'), 'missing') NOT IN ('string', 'null')
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(snapshot ->> 'uncertainty', 4000)
            OR NOT forgeops_adjudication_snapshot_citations_are_valid(
                run_snapshot, snapshot -> 'citedSupportingSourceText'
            )
        THEN
            RAISE EXCEPTION 'A focused advisor question must match the canonical non-authoritative question shape';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."kind" <> 'ASSISTANT_PROPOSAL'
        OR NEW."reply_to_advisor_turn_id" IS NULL
        OR NOT (snapshot ?& ARRAY[
            'authoritative', 'renderedMessage', 'proposedContractDisposition',
            'proposedExecutionReadiness', 'proposedResponsibilityAuthority',
            'proposedWorkPackage', 'proposedActions', 'identifiedEvidenceNeeds',
            'possibleGap', 'proposedClosureAction', 'citedSupportingSourceText',
            'assumptions', 'uncertainty', 'confidence'
        ])
        OR (snapshot - ARRAY[
            'authoritative', 'renderedMessage', 'proposedContractDisposition',
            'proposedExecutionReadiness', 'proposedResponsibilityAuthority',
            'proposedWorkPackage', 'proposedActions', 'identifiedEvidenceNeeds',
            'possibleGap', 'proposedClosureAction', 'citedSupportingSourceText',
            'assumptions', 'uncertainty', 'confidence'
        ]) <> '{}'::jsonb
        OR snapshot -> 'authoritative' IS DISTINCT FROM 'false'::jsonb
        OR jsonb_typeof(snapshot -> 'renderedMessage') <> 'string'
        OR char_length(snapshot ->> 'renderedMessage') > 16000
        OR forgeops_assistant_js_trim(snapshot ->> 'renderedMessage') = ''
        OR snapshot ->> 'renderedMessage' IS DISTINCT FROM NEW."rendered_message"
        OR jsonb_typeof(snapshot -> 'proposedContractDisposition') <> 'object'
        OR jsonb_typeof(snapshot -> 'proposedExecutionReadiness') <> 'object'
        OR jsonb_typeof(snapshot -> 'proposedResponsibilityAuthority') <> 'object'
        OR jsonb_typeof(snapshot -> 'proposedWorkPackage') <> 'object'
        OR jsonb_typeof(snapshot -> 'proposedActions') <> 'array'
        OR COALESCE(jsonb_typeof(snapshot -> 'confidence'), 'missing') NOT IN ('number', 'null')
        OR COALESCE(jsonb_typeof(snapshot -> 'uncertainty'), 'missing') NOT IN ('string', 'null')
        OR NEW."identified_evidence_needs" IS DISTINCT FROM snapshot -> 'identifiedEvidenceNeeds'
        OR NEW."possible_gap" IS DISTINCT FROM snapshot ->> 'possibleGap'
        OR NEW."proposed_closure_action" IS DISTINCT FROM snapshot ->> 'proposedClosureAction'
        OR NEW."cited_supporting_source_text" IS DISTINCT FROM snapshot -> 'citedSupportingSourceText'
        OR NEW."assumptions" IS DISTINCT FROM snapshot -> 'assumptions'
        OR NEW."uncertainty" IS DISTINCT FROM snapshot ->> 'uncertainty'
        OR NOT forgeops_assistant_text_array_is_valid(snapshot -> 'identifiedEvidenceNeeds', 0, 50, 2000, true)
        OR COALESCE(jsonb_typeof(snapshot -> 'possibleGap'), 'missing') NOT IN ('string', 'null')
        OR COALESCE(jsonb_typeof(snapshot -> 'proposedClosureAction'), 'missing') NOT IN ('string', 'null')
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(snapshot ->> 'possibleGap', 4000)
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(snapshot ->> 'proposedClosureAction', 4000)
        OR NOT forgeops_assistant_text_array_is_valid(snapshot -> 'assumptions', 0, 50, 2000, true)
        OR NOT forgeops_assistant_optional_trimmed_text_is_valid(snapshot ->> 'uncertainty', 4000)
        OR NOT forgeops_adjudication_snapshot_citations_are_valid(
            run_snapshot, snapshot -> 'citedSupportingSourceText'
        )
    THEN
        RAISE EXCEPTION 'An advisor proposal must match the canonical non-authoritative proposal shape';
    END IF;

    -- Only after the JSON types are proven may the database safely inspect
    -- numeric contents or array length.  This avoids malformed raw JSON
    -- producing a later mapper failure (or a cast exception) instead of a
    -- visible proposal-shape rejection.
    IF jsonb_array_length(snapshot -> 'proposedActions') <> 1
        OR (
            snapshot -> 'confidence' <> 'null'::jsonb
            AND (
                (snapshot ->> 'confidence')::NUMERIC < 0
                OR (snapshot ->> 'confidence')::NUMERIC > 1
                OR (snapshot ->> 'confidence')::NUMERIC <> trunc((snapshot ->> 'confidence')::NUMERIC, 3)
            )
        )
        OR NEW."confidence" IS DISTINCT FROM (
            CASE
                WHEN snapshot -> 'confidence' = 'null'::jsonb THEN NULL::NUMERIC
                ELSE (snapshot ->> 'confidence')::NUMERIC
            END
        )
    THEN
        RAISE EXCEPTION 'An advisor proposal must preserve one valid informational confidence value and one proposed action';
    END IF;

    proposal_contract := snapshot -> 'proposedContractDisposition';
    proposal_readiness := snapshot -> 'proposedExecutionReadiness';
    proposal_responsibility := snapshot -> 'proposedResponsibilityAuthority';
    proposal_package := snapshot -> 'proposedWorkPackage';
    proposal_actions := snapshot -> 'proposedActions';
    expected_action := proposal_actions -> 0;

    -- Every nested proposal object is strict and complete.  The API's mapper
    -- reads this immutable snapshot directly, so checking only title/objective
    -- would leave raw-SQL callers able to persist an unreadable proposal.
    IF NOT (proposal_contract ?& ARRAY[
            'applicability', 'tailoringSchemeId', 'tailoringCodeId', 'rationale',
            'scopeBasisSessionClaimId', 'evidenceDocumentRevisionIds'
        ])
        OR (proposal_contract - ARRAY[
            'applicability', 'tailoringSchemeId', 'tailoringCodeId', 'rationale',
            'scopeBasisSessionClaimId', 'evidenceDocumentRevisionIds'
        ]) <> '{}'::jsonb
        OR COALESCE(proposal_contract ->> 'applicability', '') NOT IN (
            'APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED'
        )
        OR NOT COALESCE(
            forgeops_adjudication_json_uuid_is_valid(proposal_contract -> 'tailoringSchemeId'), false
        )
        OR COALESCE(jsonb_typeof(proposal_contract -> 'tailoringCodeId'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(proposal_contract ->> 'tailoringCodeId', 60), false
        )
        OR COALESCE(jsonb_typeof(proposal_contract -> 'rationale'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(proposal_contract ->> 'rationale', 12000), false
        )
        OR NOT COALESCE(
            forgeops_adjudication_optional_json_uuid_is_valid(proposal_contract -> 'scopeBasisSessionClaimId'), false
        )
        OR NOT COALESCE(
            forgeops_adjudication_uuid_array_is_valid(
                proposal_contract -> 'evidenceDocumentRevisionIds', 100
            ), false
        )
    THEN
        RAISE EXCEPTION 'Advisor proposal contract disposition is not a complete canonical input';
    END IF;

    IF NOT (proposal_readiness ?& ARRAY[
            'implementationFact', 'verificationFact', 'evidenceFact', 'lifecycleTrigger',
            'openActionRecordIds', 'externalDependency', 'basisSessionClaimIds'
        ])
        OR (proposal_readiness - ARRAY[
            'implementationFact', 'verificationFact', 'evidenceFact', 'lifecycleTrigger',
            'openActionRecordIds', 'externalDependency', 'basisSessionClaimIds'
        ]) <> '{}'::jsonb
        OR COALESCE(proposal_readiness ->> 'implementationFact', '') NOT IN (
            'NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NOT_REQUIRED'
        )
        OR COALESCE(proposal_readiness ->> 'verificationFact', '') NOT IN (
            'NOT_STARTED', 'PLANNED', 'VERIFIED', 'NOT_REQUIRED'
        )
        OR COALESCE(proposal_readiness ->> 'evidenceFact', '') NOT IN (
            'NOT_COLLECTED', 'COLLECTED', 'ACCEPTED', 'NOT_REQUIRED'
        )
        OR NOT COALESCE(
            forgeops_adjudication_lifecycle_trigger_shape_is_valid(
                proposal_readiness -> 'lifecycleTrigger'
            ), false
        )
        OR NOT COALESCE(
            forgeops_adjudication_uuid_array_is_valid(proposal_readiness -> 'openActionRecordIds', 100), false
        )
        OR COALESCE(jsonb_typeof(proposal_readiness -> 'externalDependency'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_readiness ->> 'externalDependency', 2000
            ), false
        )
        OR NOT COALESCE(
            forgeops_adjudication_uuid_array_is_valid(proposal_readiness -> 'basisSessionClaimIds', 100), false
        )
    THEN
        RAISE EXCEPTION 'Advisor proposal execution readiness is not a complete canonical input';
    END IF;

    IF NOT (proposal_responsibility ?& ARRAY[
            'obligatedActor', 'performingOrganization', 'decisionAuthority',
            'supportingOrganization', 'externalDependency', 'confidence', 'basisSessionClaimIds'
        ])
        OR (proposal_responsibility - ARRAY[
            'obligatedActor', 'performingOrganization', 'decisionAuthority',
            'supportingOrganization', 'externalDependency', 'confidence', 'basisSessionClaimIds'
        ]) <> '{}'::jsonb
        OR COALESCE(jsonb_typeof(proposal_responsibility -> 'obligatedActor'), 'missing') <> 'string'
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_responsibility ->> 'obligatedActor', 300
            ), false
        )
        OR COALESCE(jsonb_typeof(proposal_responsibility -> 'performingOrganization'), 'missing') <> 'string'
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_responsibility ->> 'performingOrganization', 300
            ), false
        )
        OR COALESCE(jsonb_typeof(proposal_responsibility -> 'decisionAuthority'), 'missing') <> 'string'
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_responsibility ->> 'decisionAuthority', 300
            ), false
        )
        OR COALESCE(jsonb_typeof(proposal_responsibility -> 'supportingOrganization'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_responsibility ->> 'supportingOrganization', 300
            ), false
        )
        OR COALESCE(jsonb_typeof(proposal_responsibility -> 'externalDependency'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(
            forgeops_assistant_optional_trimmed_text_is_valid(
                proposal_responsibility ->> 'externalDependency', 2000
            ), false
        )
        OR COALESCE(proposal_responsibility ->> 'confidence', '') NOT IN ('CONFIRMED', 'ASSUMED', 'TBD')
        OR NOT COALESCE(
            forgeops_adjudication_uuid_array_is_valid(
                proposal_responsibility -> 'basisSessionClaimIds', 100
            ), false
        )
    THEN
        RAISE EXCEPTION 'Advisor proposal responsibility authority is not a complete canonical input';
    END IF;

    IF jsonb_typeof(expected_action) <> 'object' THEN
        RAISE EXCEPTION 'Advisor proposal action must be an object';
    END IF;

    IF NOT (proposal_package ?& ARRAY[
            'title', 'objective', 'ownerOrganization', 'responsibleRole',
            'affectedSourceRequirementIds', 'dependencyDescription', 'deliverable',
            'evidenceExpectation', 'exitCriteria', 'gateOrApprovalPoint', 'authoritative'
        ])
        OR (proposal_package - ARRAY[
            'title', 'objective', 'ownerOrganization', 'responsibleRole',
            'affectedSourceRequirementIds', 'dependencyDescription', 'deliverable',
            'evidenceExpectation', 'exitCriteria', 'gateOrApprovalPoint', 'authoritative'
        ]) <> '{}'::jsonb
        OR COALESCE(jsonb_typeof(proposal_package -> 'title'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'title', 200), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'objective'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'objective', 8000), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'ownerOrganization'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'ownerOrganization', 300), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'responsibleRole'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'responsibleRole', 300), false)
        OR NOT COALESCE(
            forgeops_adjudication_uuid_array_is_valid(proposal_package -> 'affectedSourceRequirementIds', 100), false
        )
        OR jsonb_array_length(proposal_package -> 'affectedSourceRequirementIds') < 1
        OR COALESCE(jsonb_typeof(proposal_package -> 'dependencyDescription'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'dependencyDescription', 2000), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'deliverable'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'deliverable', 2000), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'evidenceExpectation'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'evidenceExpectation', 4000), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'exitCriteria'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'exitCriteria', 8000), false)
        OR COALESCE(jsonb_typeof(proposal_package -> 'gateOrApprovalPoint'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(proposal_package ->> 'gateOrApprovalPoint', 2000), false)
        OR proposal_package -> 'authoritative' IS DISTINCT FROM 'false'::jsonb
    THEN
        RAISE EXCEPTION 'Advisor proposal work package is not a complete canonical input';
    END IF;

    IF NOT (expected_action ?& ARRAY[
            'workPackageId', 'sourceRequirementId', 'title', 'description', 'ownerOrganization',
            'responsibleRole', 'responsiblePersonId', 'priority', 'dueAt', 'lifecycleTrigger',
            'deliverable', 'objectiveExitCriteria', 'evidenceExpectation', 'approvalAuthority',
            'dependencyDescription', 'authoritative'
        ])
        OR (expected_action - ARRAY[
            'workPackageId', 'sourceRequirementId', 'title', 'description', 'ownerOrganization',
            'responsibleRole', 'responsiblePersonId', 'priority', 'dueAt', 'lifecycleTrigger',
            'deliverable', 'objectiveExitCriteria', 'evidenceExpectation', 'approvalAuthority',
            'dependencyDescription', 'authoritative'
        ]) <> '{}'::jsonb
        OR expected_action -> 'workPackageId' IS DISTINCT FROM 'null'::jsonb
        OR NOT COALESCE(forgeops_adjudication_json_uuid_is_valid(expected_action -> 'sourceRequirementId'), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'title'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'title', 200), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'description'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'description', 8000), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'ownerOrganization'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'ownerOrganization', 300), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'responsibleRole'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'responsibleRole', 300), false)
        OR NOT COALESCE(
            forgeops_adjudication_optional_json_uuid_is_valid(expected_action -> 'responsiblePersonId'), false
        )
        OR COALESCE(jsonb_typeof(expected_action -> 'priority'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'priority', 60), false)
        OR NOT COALESCE(forgeops_adjudication_optional_iso_datetime_is_valid(expected_action -> 'dueAt'), false)
        OR NOT COALESCE(
            forgeops_adjudication_lifecycle_trigger_shape_is_valid(expected_action -> 'lifecycleTrigger'), false
        )
        OR COALESCE(jsonb_typeof(expected_action -> 'deliverable'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'deliverable', 2000), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'objectiveExitCriteria'), 'missing') <> 'string'
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'objectiveExitCriteria', 8000), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'evidenceExpectation'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'evidenceExpectation', 4000), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'approvalAuthority'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'approvalAuthority', 300), false)
        OR COALESCE(jsonb_typeof(expected_action -> 'dependencyDescription'), 'missing') NOT IN ('string', 'null')
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(expected_action ->> 'dependencyDescription', 2000), false)
        OR expected_action -> 'authoritative' IS DISTINCT FROM 'false'::jsonb
    THEN
        RAISE EXCEPTION 'Advisor proposal action is not a complete canonical input';
    END IF;

    IF NEW."proposed_applicability"::text IS DISTINCT FROM proposal_contract ->> 'applicability'
        OR NEW."proposed_tailoring_scheme_id"::text IS DISTINCT FROM proposal_contract ->> 'tailoringSchemeId'
        OR NEW."proposed_tailoring_scheme_id" IS DISTINCT FROM session_scheme_id
        OR NEW."proposed_tailoring_code_id" IS DISTINCT FROM NULLIF(proposal_contract ->> 'tailoringCodeId', '')
        OR NEW."proposed_rationale" IS DISTINCT FROM NULLIF(proposal_contract ->> 'rationale', '')
        OR (
            NEW."proposed_applicability" = 'NOT_APPLICABLE'
            AND (
                COALESCE(btrim(NEW."proposed_rationale"), '') = ''
                OR proposal_contract -> 'scopeBasisSessionClaimId' = 'null'::jsonb
            )
        )
        OR NEW."proposed_work_package_title" IS DISTINCT FROM proposal_package ->> 'title'
        OR NEW."proposed_work_package_objective" IS DISTINCT FROM proposal_package ->> 'objective'
        OR NEW."proposed_action_title" IS DISTINCT FROM expected_action ->> 'title'
        OR NEW."proposed_action_description" IS DISTINCT FROM expected_action ->> 'description'
        OR jsonb_array_length(proposal_package -> 'affectedSourceRequirementIds') <> 1
        OR proposal_package -> 'affectedSourceRequirementIds' ->> 0
            IS DISTINCT FROM NEW."source_requirement_id"::text
        OR expected_action ->> 'sourceRequirementId' IS DISTINCT FROM NEW."source_requirement_id"::text
    THEN
        RAISE EXCEPTION 'Advisor proposal durable fields must exactly match its canonical output';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_advisor_turn_topology()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    run_row "assistant_runs"%ROWTYPE;
    reply_row "advisor_turns"%ROWTYPE;
BEGIN
    IF NEW."kind" = 'HUMAN_ANSWER' THEN
        SELECT * INTO reply_row
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id" = NEW."reply_to_advisor_turn_id"
         FOR UPDATE;

        IF NOT FOUND OR reply_row."kind" <> 'ASSISTANT_QUESTION' THEN
            RAISE EXCEPTION 'A human answer must reply to a focused assistant question in the same session';
        END IF;
        IF EXISTS (
            SELECT 1 FROM "advisor_turns"
             WHERE "organization_id" = NEW."organization_id"
               AND "reply_to_advisor_turn_id" = NEW."reply_to_advisor_turn_id"
               AND "kind" = 'HUMAN_ANSWER'
        ) THEN
            RAISE EXCEPTION 'A focused assistant question may receive exactly one human answer';
        END IF;
        RETURN NEW;
    END IF;

    SELECT * INTO run_row
      FROM "assistant_runs"
     WHERE "organization_id" = NEW."organization_id"
       AND "assistant_run_id" = NEW."assistant_run_id"
     FOR UPDATE;

    IF NOT FOUND
        OR run_row."kind" <> 'ADJUDICATION_ADVISOR'
        OR run_row."project_id" IS DISTINCT FROM NEW."project_id"
        OR run_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
        OR run_row."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
        OR run_row."actor_person_id" IS DISTINCT FROM NEW."actor_person_id"
        OR run_row."actor_session_id" IS DISTINCT FROM NEW."actor_session_id"
        OR EXISTS (
            SELECT 1 FROM "assistant_run_failures"
             WHERE "organization_id" = NEW."organization_id"
               AND "assistant_run_id" = NEW."assistant_run_id"
        )
    THEN
        RAISE EXCEPTION 'An assistant AdvisorTurn must be the first terminal result of its matching advisor run';
    END IF;

    IF NEW."kind" = 'ASSISTANT_QUESTION' THEN
        IF run_row."input_snapshot" ->> 'operation' <> 'ASK_FOCUSED_QUESTION' THEN
            RAISE EXCEPTION 'Focused question turn does not match its advisor-run operation';
        END IF;

        PERFORM 1 FROM "adjudication_sessions"
         WHERE "organization_id" = NEW."organization_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
         FOR UPDATE;

        IF EXISTS (
            SELECT 1 FROM "advisor_turns" question
             WHERE question."organization_id" = NEW."organization_id"
               AND question."adjudication_session_id" = NEW."adjudication_session_id"
               AND question."kind" = 'ASSISTANT_QUESTION'
               AND NOT EXISTS (
                   SELECT 1 FROM "advisor_turns" answer
                    WHERE answer."organization_id" = question."organization_id"
                      AND answer."reply_to_advisor_turn_id" = question."advisor_turn_id"
                      AND answer."kind" = 'HUMAN_ANSWER'
               )
        ) OR EXISTS (
            SELECT 1 FROM "advisor_turns" answer
             WHERE answer."organization_id" = NEW."organization_id"
               AND answer."adjudication_session_id" = NEW."adjudication_session_id"
               AND answer."kind" = 'HUMAN_ANSWER'
               AND NOT EXISTS (
                   SELECT 1 FROM "advisor_turns" proposal
                    WHERE proposal."organization_id" = answer."organization_id"
                      AND proposal."reply_to_advisor_turn_id" = answer."advisor_turn_id"
                      AND proposal."kind" = 'ASSISTANT_PROPOSAL'
               )
        ) THEN
            RAISE EXCEPTION 'A session permits one focused question and must complete its answer/proposal before another question';
        END IF;
    ELSIF NEW."kind" = 'ASSISTANT_PROPOSAL' THEN
        IF run_row."input_snapshot" ->> 'operation' <> 'PROPOSE_AFTER_ANSWER' THEN
            RAISE EXCEPTION 'Advisor proposal turn does not match its advisor-run operation';
        END IF;

        SELECT * INTO reply_row
          FROM "advisor_turns"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "advisor_turn_id" = NEW."reply_to_advisor_turn_id"
         FOR UPDATE;

        IF NOT FOUND OR reply_row."kind" <> 'HUMAN_ANSWER' THEN
            RAISE EXCEPTION 'An advisor proposal must reply to one exact human answer';
        END IF;
        -- Failed proposal runs may be retried against this exact immutable
        -- question/answer pair.  The admission trigger and partial unique key
        -- ensure only the first successful retry can complete that answer.
    ELSE
        RAISE EXCEPTION 'AdvisorTurn kind is not recognized';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_proposal_action_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    proposal_row "advisor_turns"%ROWTYPE;
    expected_details JSONB;
BEGIN
    SELECT * INTO proposal_row
      FROM "advisor_turns"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id"
       AND "advisor_turn_id" = NEW."advisor_proposal_turn_id";

    IF NOT FOUND OR proposal_row."kind" <> 'ASSISTANT_PROPOSAL'
        OR NEW."created_by_person_id" IS DISTINCT FROM proposal_row."actor_person_id"
    THEN
        RAISE EXCEPTION '% must be rooted in a same-session assistant proposal and request actor', TG_TABLE_NAME;
    END IF;

    IF TG_TABLE_NAME = 'work_packages' THEN
        expected_details := proposal_row."output_snapshot" -> 'proposedWorkPackage';
        IF expected_details IS NULL OR expected_details = 'null'::jsonb
            OR NEW."state" <> 'PROPOSED'
            OR NEW."accepted_by_person_id" IS NOT NULL
            OR NEW."accepted_at" IS NOT NULL
            OR NEW."confirmed_by_person_id" IS NOT NULL
            OR NEW."confirmed_at" IS NOT NULL
            OR NEW."title" IS DISTINCT FROM expected_details ->> 'title'
            OR NEW."objective" IS DISTINCT FROM expected_details ->> 'objective'
            -- `authoritative: false` belongs to the immutable AssistantTurn
            -- snapshot.  The queryable package row stores the corresponding
            -- WorkPackageInput, whose strict shared schema intentionally
            -- omits that constant marker.
            OR NEW."details" IS DISTINCT FROM (expected_details - 'authoritative')
        THEN
            RAISE EXCEPTION 'A new work package must be the exact non-authoritative advisor proposal';
        END IF;
    ELSE
        expected_details := proposal_row."output_snapshot" -> 'proposedActions' -> 0;
        IF expected_details IS NULL
            OR NEW."state" <> 'PROPOSED'
            OR NEW."work_package_id" IS NULL
            OR NEW."accepted_by_person_id" IS NOT NULL
            OR NEW."accepted_at" IS NOT NULL
            OR NEW."confirmed_by_person_id" IS NOT NULL
            OR NEW."confirmed_at" IS NOT NULL
            OR NEW."work_item_id" IS NOT NULL
            OR NEW."superseded_at" IS NOT NULL
            OR NEW."title" IS DISTINCT FROM expected_details ->> 'title'
            OR NEW."description" IS DISTINCT FROM expected_details ->> 'description'
            -- See the package branch above: preserve the full proposal on
            -- AdvisorTurn, and persist the strict ActionRecordInput here.
            OR NEW."details" IS DISTINCT FROM (expected_details - 'authoritative')
            OR NEW."source_requirement_id"::text IS DISTINCT FROM expected_details ->> 'sourceRequirementId'
        THEN
            RAISE EXCEPTION 'A new action record must be the exact non-authoritative advisor proposal';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_proposal_state_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '% is state-transition constrained and cannot be deleted', TG_TABLE_NAME;
    END IF;

    IF TG_TABLE_NAME = 'work_packages' THEN
        IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
            OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
            OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
            OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
            OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
            OR NEW."title" IS DISTINCT FROM OLD."title"
            OR NEW."objective" IS DISTINCT FROM OLD."objective"
            OR NEW."details" IS DISTINCT FROM OLD."details"
            OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
            OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
        THEN
            RAISE EXCEPTION 'A work package retains its proposal identity and original proposed details';
        END IF;

        IF OLD."state" = 'PROPOSED' AND NEW."state" = 'ACCEPTED' THEN
            IF NEW."accepted_by_person_id" IS NULL OR NEW."accepted_at" IS NULL
                OR NEW."confirmed_by_person_id" IS NOT NULL OR NEW."confirmed_at" IS NOT NULL
            THEN
                RAISE EXCEPTION 'A work package acceptance requires human attribution';
            END IF;
        ELSIF OLD."state" = 'ACCEPTED' AND NEW."state" = 'CONFIRMED' THEN
            IF NEW."accepted_by_person_id" IS DISTINCT FROM OLD."accepted_by_person_id"
                OR NEW."accepted_at" IS DISTINCT FROM OLD."accepted_at"
                OR NEW."confirmed_by_person_id" IS NULL OR NEW."confirmed_at" IS NULL
            THEN
                RAISE EXCEPTION 'A work package confirmation may only add human confirmation facts';
            END IF;
        ELSE
            RAISE EXCEPTION 'Phase 1 WorkPackage state may move only PROPOSED -> ACCEPTED -> CONFIRMED';
        END IF;
    ELSE
        IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
            OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
            OR NEW."adjudication_session_id" IS DISTINCT FROM OLD."adjudication_session_id"
            OR NEW."source_requirement_id" IS DISTINCT FROM OLD."source_requirement_id"
            OR NEW."work_package_id" IS DISTINCT FROM OLD."work_package_id"
            OR NEW."advisor_proposal_turn_id" IS DISTINCT FROM OLD."advisor_proposal_turn_id"
            OR NEW."title" IS DISTINCT FROM OLD."title"
            OR NEW."description" IS DISTINCT FROM OLD."description"
            OR NEW."details" IS DISTINCT FROM OLD."details"
            OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
            OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
            OR NEW."superseded_at" IS DISTINCT FROM OLD."superseded_at"
        THEN
            RAISE EXCEPTION 'An action record retains its proposal identity and original proposed details';
        END IF;

        IF OLD."state" = 'PROPOSED' AND NEW."state" = 'ACCEPTED' THEN
            IF NEW."accepted_by_person_id" IS NULL OR NEW."accepted_at" IS NULL
                OR NEW."confirmed_by_person_id" IS NOT NULL OR NEW."confirmed_at" IS NOT NULL
                OR NEW."work_item_id" IS NOT NULL OR NEW."superseded_at" IS NOT NULL
            THEN
                RAISE EXCEPTION 'An action acceptance requires human attribution';
            END IF;
        ELSIF OLD."state" = 'ACCEPTED' AND NEW."state" = 'CONFIRMED' THEN
            IF NEW."accepted_by_person_id" IS DISTINCT FROM OLD."accepted_by_person_id"
                OR NEW."accepted_at" IS DISTINCT FROM OLD."accepted_at"
                OR NEW."confirmed_by_person_id" IS NULL OR NEW."confirmed_at" IS NULL
                OR NEW."work_item_id" IS NULL OR NEW."superseded_at" IS NOT NULL
            THEN
                RAISE EXCEPTION 'An action confirmation may only add its WorkItem confirmation facts';
            END IF;
        ELSE
            RAISE EXCEPTION 'Phase 1 ActionRecord state may move only PROPOSED -> ACCEPTED -> CONFIRMED';
        END IF;
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_package_action_semantics()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    package_row "work_packages"%ROWTYPE;
    action_row "action_records"%ROWTYPE;
BEGIN
    IF TG_TABLE_NAME = 'action_records' THEN
        IF NEW."work_package_id" IS NULL THEN
            RETURN NEW;
        END IF;

        SELECT * INTO package_row
          FROM "work_packages"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "work_package_id" = NEW."work_package_id";

        IF NOT FOUND
            OR package_row."advisor_proposal_turn_id" IS DISTINCT FROM NEW."advisor_proposal_turn_id"
            OR package_row."state"::text IS DISTINCT FROM NEW."state"::text
        THEN
            RAISE EXCEPTION 'A linked ActionRecord must track its same-session package state and proposal';
        END IF;
    ELSE
        IF EXISTS (
            SELECT 1 FROM "action_records" action
             WHERE action."organization_id" = NEW."organization_id"
               AND action."work_package_id" = NEW."work_package_id"
               AND action."state"::text IS DISTINCT FROM NEW."state"::text
        ) THEN
            RAISE EXCEPTION 'A work package may advance only with all linked action records in the same state';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_session_claim_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    predecessor "session_claims"%ROWTYPE;
BEGIN
    IF forgeops_assistant_contains_transport_secret(NEW."statement")
        OR forgeops_assistant_contains_transport_secret(NEW."structured_value"::text)
        OR forgeops_assistant_contains_transport_secret(COALESCE(NEW."source_label", ''))
    THEN
        RAISE EXCEPTION 'SessionClaim must not persist credentials or presigned URLs';
    END IF;

    -- Keep raw SQL writers within the same bounded, mapper-readable claim
    -- contract as the shared Zod schema.  Claims are advisor input, so a
    -- malformed value would otherwise become durable context that no API can
    -- safely reconstruct.
    IF NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(NEW."statement", 8000), false)
        OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(NEW."source_label", 300), false)
        OR (CASE
            WHEN jsonb_typeof(NEW."structured_value") <> 'object' THEN true
            ELSE (
                SELECT count(*) > 100
                  FROM jsonb_object_keys(NEW."structured_value")
            ) OR EXISTS (
                SELECT 1
                  FROM jsonb_object_keys(NEW."structured_value") AS structured_key(value)
                 WHERE char_length(structured_key.value) NOT BETWEEN 1 AND 120
            )
        END)
    THEN
        RAISE EXCEPTION 'SessionClaim must match the bounded shared claim shape';
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id";

    IF NOT FOUND
        OR NEW."project_id" IS DISTINCT FROM session_row."project_id"
        OR (
            NEW."source_requirement_id" IS NOT NULL
            AND NEW."source_requirement_id" IS DISTINCT FROM session_row."source_requirement_id"
        )
    THEN
        RAISE EXCEPTION 'SessionClaim must remain tenant-, project-, and session-scoped';
    END IF;

    -- Phase 1 records only approved, current claims.  Draft/rejected and
    -- direct retirement lifecycles are intentionally deferred so advisor
    -- context cannot accidentally include a raw inactive claim.
    IF NEW."approval_state" <> 'APPROVED'
        OR NEW."superseded_at" IS NOT NULL
        OR (NEW."approval_state" = 'APPROVED'
            AND (NEW."approved_by_person_id" IS NULL OR NEW."approved_at" IS NULL))
        OR (NEW."approval_state" <> 'APPROVED'
            AND (NEW."approved_by_person_id" IS NOT NULL OR NEW."approved_at" IS NOT NULL))
        OR (NEW."supersedes_claim_id" IS NOT NULL AND NEW."superseded_at" IS NOT NULL)
    THEN
        RAISE EXCEPTION 'SessionClaim approval and supersession facts are incomplete';
    END IF;

    IF NEW."supersedes_claim_id" IS NOT NULL THEN
        SELECT * INTO predecessor
          FROM "session_claims"
         WHERE "organization_id" = NEW."organization_id"
           AND "session_claim_id" = NEW."supersedes_claim_id";

        IF NOT FOUND
            OR predecessor."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
            OR predecessor."project_id" IS DISTINCT FROM NEW."project_id"
            OR predecessor."source_requirement_id" IS DISTINCT FROM NEW."source_requirement_id"
            OR predecessor."logical_id" IS DISTINCT FROM NEW."logical_id"
            OR predecessor."approval_state" <> 'SUPERSEDED'
            OR predecessor."superseded_at" IS NULL
        THEN
            RAISE EXCEPTION 'A replacement SessionClaim must name one retired same-logical-identity predecessor';
        END IF;
    ELSIF EXISTS (
        SELECT 1
          FROM "session_claims" previous_claim
         WHERE previous_claim."organization_id" = NEW."organization_id"
           AND previous_claim."adjudication_session_id" = NEW."adjudication_session_id"
           AND previous_claim."project_id" = NEW."project_id"
           AND previous_claim."source_requirement_id" IS NOT DISTINCT FROM NEW."source_requirement_id"
           AND previous_claim."logical_id" = NEW."logical_id"
           AND previous_claim."superseded_at" IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'A successor SessionClaim must name its retired same-logical-identity predecessor';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER session_claims_shape_is_valid
    BEFORE INSERT ON "session_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_session_claim_shape();

CREATE OR REPLACE FUNCTION forgeops_adjudication_confirmation_link_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    action_row "action_records"%ROWTYPE;
    link_row "action_record_confirmation_links"%ROWTYPE;
BEGIN
    IF TG_TABLE_NAME = 'action_record_confirmation_links' THEN
        SELECT * INTO action_row
          FROM "action_records"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "adjudication_session_id" = NEW."adjudication_session_id"
           AND "action_record_id" = NEW."action_record_id";

        IF NOT FOUND
            OR action_row."state" <> 'CONFIRMED'
            OR action_row."work_item_id" IS DISTINCT FROM NEW."work_item_id"
            OR action_row."confirmed_by_person_id" IS DISTINCT FROM NEW."confirmed_by_person_id"
            OR action_row."confirmed_at" IS DISTINCT FROM NEW."confirmed_at"
        THEN
            RAISE EXCEPTION 'An ActionRecordConfirmationLink must exactly mirror a confirmed action record';
        END IF;
    ELSE
        IF NEW."state" = 'CONFIRMED' THEN
            SELECT * INTO link_row
              FROM "action_record_confirmation_links"
             WHERE "organization_id" = NEW."organization_id"
               AND "action_record_id" = NEW."action_record_id";

            IF NOT FOUND
                OR link_row."project_id" IS DISTINCT FROM NEW."project_id"
                OR link_row."adjudication_session_id" IS DISTINCT FROM NEW."adjudication_session_id"
                OR link_row."work_item_id" IS DISTINCT FROM NEW."work_item_id"
                OR link_row."confirmed_by_person_id" IS DISTINCT FROM NEW."confirmed_by_person_id"
                OR link_row."confirmed_at" IS DISTINCT FROM NEW."confirmed_at"
            THEN
                RAISE EXCEPTION 'A confirmed ActionRecord requires one exact immutable confirmation link';
            END IF;
        ELSIF EXISTS (
            SELECT 1 FROM "action_record_confirmation_links"
             WHERE "organization_id" = NEW."organization_id"
               AND "action_record_id" = NEW."action_record_id"
        ) THEN
            RAISE EXCEPTION 'Only a confirmed ActionRecord may retain a confirmation link';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER action_record_confirmation_links_integrity
    AFTER INSERT ON "action_record_confirmation_links"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_confirmation_link_integrity();
CREATE CONSTRAINT TRIGGER action_records_confirmation_link_integrity
    AFTER INSERT OR UPDATE ON "action_records"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_confirmation_link_integrity();

CREATE TRIGGER action_record_confirmation_links_immutable
    BEFORE UPDATE OR DELETE ON "action_record_confirmation_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_immutable_record();

-- The existing T2 capture helper is intentionally reused so all deferred audit
-- checks compare the transaction that actually wrote the protected row.
CREATE TRIGGER engagement_packs_capture_transaction_id
    BEFORE INSERT ON "engagement_packs"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER engagement_pack_revisions_capture_transaction_id
    BEFORE INSERT ON "engagement_pack_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER adjudication_sessions_capture_transaction_id
    BEFORE INSERT ON "adjudication_sessions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER session_claims_capture_transaction_id
    BEFORE INSERT OR UPDATE ON "session_claims"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER advisor_turns_capture_transaction_id
    BEFORE INSERT ON "advisor_turns"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER work_packages_capture_transaction_id
    BEFORE INSERT OR UPDATE ON "work_packages"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER action_records_capture_transaction_id
    BEFORE INSERT OR UPDATE ON "action_records"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER action_record_confirmation_links_capture_transaction_id
    BEFORE INSERT ON "action_record_confirmation_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();
CREATE TRIGGER requirement_judgments_capture_transaction_id
    BEFORE INSERT OR UPDATE ON "requirement_judgments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_capture_transaction_id();

-- Phase 1 ActivityEvents are durable adjudication provenance.  Their human
-- summary and structured detail payloads must obey the same transport-secret
-- exclusion as the row they attest; otherwise a raw writer could satisfy a
-- deferred audit guard while leaking a credential into the event itself.
CREATE OR REPLACE FUNCTION forgeops_adjudication_activity_event_no_transport_secret()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."action" LIKE 'adjudication.%'
        AND (
            forgeops_assistant_contains_transport_secret(NEW."summary")
            OR forgeops_assistant_contains_transport_secret(NEW."details"::text)
            OR forgeops_assistant_contains_transport_secret(NEW."correlation_id")
        )
    THEN
        RAISE EXCEPTION 'Adjudication ActivityEvent must not persist credentials or presigned URLs';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER activity_events_adjudication_no_transport_secret
    BEFORE INSERT ON "activity_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_activity_event_no_transport_secret();

CREATE OR REPLACE FUNCTION forgeops_adjudication_requires_activity_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    expected_action TEXT;
    expected_object_type TEXT;
    expected_object_id UUID;
    expected_actor_person_id UUID;
    expected_actor_session_id UUID := NULL;
    requires_actor_session_parity BOOLEAN := false;
    expected_assistant_run_id UUID := NULL;
    proposal_run_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'engagement_packs' THEN
        expected_action := 'adjudication.engagement_pack.created';
        expected_object_type := 'EngagementPack';
        expected_object_id := NEW."engagement_pack_id";
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
        requires_actor_session_parity := true;
    ELSIF TG_TABLE_NAME = 'engagement_pack_revisions' THEN
        expected_action := 'adjudication.engagement_pack_revision.created';
        expected_object_type := 'EngagementPackRevision';
        expected_object_id := NEW."engagement_pack_revision_id";
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
        requires_actor_session_parity := true;
    ELSIF TG_TABLE_NAME = 'adjudication_sessions' THEN
        expected_action := 'adjudication.session.created';
        expected_object_type := 'AdjudicationSession';
        expected_object_id := NEW."adjudication_session_id";
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
        requires_actor_session_parity := true;
    ELSIF TG_TABLE_NAME = 'session_claims' THEN
        expected_action := CASE
            WHEN NEW."supersedes_claim_id" IS NULL THEN 'adjudication.claim.created'
            ELSE 'adjudication.claim.superseded'
        END;
        expected_object_type := 'SessionClaim';
        expected_object_id := NEW."session_claim_id";
        expected_actor_person_id := NEW."created_by_person_id";
        expected_actor_session_id := NEW."created_session_id";
        requires_actor_session_parity := true;
    ELSIF TG_TABLE_NAME = 'advisor_turns' THEN
        expected_action := CASE NEW."kind"
            WHEN 'ASSISTANT_QUESTION' THEN 'adjudication.advisor.questioned'
            WHEN 'HUMAN_ANSWER' THEN 'adjudication.advisor.answered'
            WHEN 'ASSISTANT_PROPOSAL' THEN 'adjudication.advisor.proposed'
        END;
        expected_object_type := 'AdvisorTurn';
        expected_object_id := NEW."advisor_turn_id";
        expected_actor_person_id := NEW."actor_person_id";
        expected_actor_session_id := NEW."actor_session_id";
        requires_actor_session_parity := true;
        expected_assistant_run_id := NEW."assistant_run_id";
    ELSIF TG_TABLE_NAME = 'requirement_judgments' THEN
        expected_action := 'adjudication.judgment.accepted';
        expected_object_type := 'RequirementJudgment';
        expected_object_id := NEW."requirement_judgment_id";
        expected_actor_person_id := NEW."accepted_by_person_id";
        expected_actor_session_id := NEW."accepted_session_id";
        requires_actor_session_parity := true;
        SELECT turn."assistant_run_id" INTO proposal_run_id
          FROM "advisor_turns" turn
         WHERE turn."organization_id" = NEW."organization_id"
           AND turn."advisor_turn_id" = NEW."advisor_proposal_turn_id";
        expected_assistant_run_id := proposal_run_id;
    ELSIF TG_TABLE_NAME = 'work_packages' THEN
        expected_action := CASE NEW."state"
            WHEN 'PROPOSED' THEN 'adjudication.work_package.proposed'
            WHEN 'ACCEPTED' THEN 'adjudication.work_package.accepted'
            WHEN 'CONFIRMED' THEN 'adjudication.work_package.confirmed'
            WHEN 'CLOSED' THEN 'adjudication.work_package.closed'
            WHEN 'SUPERSEDED' THEN 'adjudication.work_package.superseded'
        END;
        expected_object_type := 'WorkPackage';
        expected_object_id := NEW."work_package_id";
        expected_actor_person_id := CASE NEW."state"
            WHEN 'PROPOSED' THEN NEW."created_by_person_id"
            WHEN 'ACCEPTED' THEN NEW."accepted_by_person_id"
            ELSE NEW."confirmed_by_person_id"
        END;
        SELECT turn."assistant_run_id" INTO expected_assistant_run_id
          FROM "advisor_turns" turn
         WHERE turn."organization_id" = NEW."organization_id"
           AND turn."advisor_turn_id" = NEW."advisor_proposal_turn_id";
    ELSIF TG_TABLE_NAME = 'action_records' THEN
        expected_action := CASE NEW."state"
            WHEN 'PROPOSED' THEN 'adjudication.action.proposed'
            WHEN 'ACCEPTED' THEN 'adjudication.action.accepted'
            WHEN 'CONFIRMED' THEN 'adjudication.action.confirmed'
            WHEN 'CLOSED' THEN 'adjudication.action.closed'
            WHEN 'SUPERSEDED' THEN 'adjudication.action.superseded'
        END;
        expected_object_type := 'ActionRecord';
        expected_object_id := NEW."action_record_id";
        expected_actor_person_id := CASE NEW."state"
            WHEN 'PROPOSED' THEN NEW."created_by_person_id"
            WHEN 'ACCEPTED' THEN NEW."accepted_by_person_id"
            ELSE NEW."confirmed_by_person_id"
        END;
        SELECT turn."assistant_run_id" INTO expected_assistant_run_id
          FROM "advisor_turns" turn
         WHERE turn."organization_id" = NEW."organization_id"
           AND turn."advisor_turn_id" = NEW."advisor_proposal_turn_id";
    ELSE
        RAISE EXCEPTION 'Unexpected audited adjudication table %', TG_TABLE_NAME;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "activity_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."action" = expected_action
           AND event."object_type" = expected_object_type
           AND event."object_id" = expected_object_id
           AND event."actor_person_id" IS NOT DISTINCT FROM expected_actor_person_id
           AND (
                NOT requires_actor_session_parity
                OR event."actor_session_id" IS NOT DISTINCT FROM expected_actor_session_id
           )
           AND event."assistant_run_id" IS NOT DISTINCT FROM expected_assistant_run_id
           AND event."transaction_id" = NEW."transaction_id"
    ) THEN
        RAISE EXCEPTION '% requires ActivityEvent % in the same transaction', TG_TABLE_NAME, expected_action;
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER engagement_packs_require_activity_event
    AFTER INSERT ON "engagement_packs"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER engagement_pack_revisions_require_activity_event
    AFTER INSERT ON "engagement_pack_revisions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER adjudication_sessions_require_activity_event
    AFTER INSERT ON "adjudication_sessions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER session_claims_require_activity_event
    AFTER INSERT ON "session_claims"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER advisor_turns_require_activity_event
    AFTER INSERT ON "advisor_turns"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER requirement_judgments_require_activity_event
    AFTER INSERT ON "requirement_judgments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER work_packages_require_activity_event
    AFTER INSERT OR UPDATE ON "work_packages"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();
CREATE CONSTRAINT TRIGGER action_records_require_activity_event
    AFTER INSERT OR UPDATE ON "action_records"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_requires_activity_event();

-- A Phase 1 proposal is not merely a transcript entry: it owns exactly one
-- non-authoritative package/action pair. The row-level shape checks prove
-- each child mirrors the model output, while this deferred check proves the
-- complete pair exists together at commit time. Deferral lets the normal
-- proposal -> package -> action write sequence remain one transaction.
CREATE OR REPLACE FUNCTION forgeops_adjudication_proposal_artifact_pair_is_complete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    package_count INTEGER;
    package_id UUID;
    matching_action_count INTEGER;
BEGIN
    IF NEW."kind" <> 'ASSISTANT_PROPOSAL' THEN
        RETURN NEW;
    END IF;

    SELECT count(*)
      INTO package_count
      FROM "work_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."project_id" = NEW."project_id"
       AND package."adjudication_session_id" = NEW."adjudication_session_id"
       AND package."source_requirement_id" = NEW."source_requirement_id"
       AND package."advisor_proposal_turn_id" = NEW."advisor_turn_id";

    IF package_count <> 1 THEN
        RAISE EXCEPTION 'An advisor proposal requires exactly one same-session WorkPackage';
    END IF;

    SELECT package."work_package_id"
      INTO package_id
      FROM "work_packages" package
     WHERE package."organization_id" = NEW."organization_id"
       AND package."project_id" = NEW."project_id"
       AND package."adjudication_session_id" = NEW."adjudication_session_id"
       AND package."source_requirement_id" = NEW."source_requirement_id"
       AND package."advisor_proposal_turn_id" = NEW."advisor_turn_id";

    SELECT count(*)
      INTO matching_action_count
      FROM "action_records" action
     WHERE action."organization_id" = NEW."organization_id"
       AND action."project_id" = NEW."project_id"
       AND action."adjudication_session_id" = NEW."adjudication_session_id"
       AND action."source_requirement_id" = NEW."source_requirement_id"
       AND action."advisor_proposal_turn_id" = NEW."advisor_turn_id"
       AND action."work_package_id" = package_id;

    IF matching_action_count <> 1
        OR EXISTS (
            SELECT 1
              FROM "action_records" action
             WHERE action."organization_id" = NEW."organization_id"
               AND action."project_id" = NEW."project_id"
               AND action."adjudication_session_id" = NEW."adjudication_session_id"
               AND action."source_requirement_id" = NEW."source_requirement_id"
               AND action."advisor_proposal_turn_id" = NEW."advisor_turn_id"
               AND action."work_package_id" IS DISTINCT FROM package_id
        )
    THEN
        RAISE EXCEPTION 'An advisor proposal requires exactly one ActionRecord linked to its WorkPackage';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER advisor_turns_proposal_artifact_pair_is_complete
    AFTER INSERT ON "advisor_turns"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_proposal_artifact_pair_is_complete();

CREATE TRIGGER engagement_packs_no_truncate
    BEFORE TRUNCATE ON "engagement_packs"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER engagement_pack_revisions_no_truncate
    BEFORE TRUNCATE ON "engagement_pack_revisions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER adjudication_sessions_no_truncate
    BEFORE TRUNCATE ON "adjudication_sessions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER session_claims_no_truncate
    BEFORE TRUNCATE ON "session_claims"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER advisor_turns_no_truncate
    BEFORE TRUNCATE ON "advisor_turns"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER work_packages_no_truncate
    BEFORE TRUNCATE ON "work_packages"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER action_records_no_truncate
    BEFORE TRUNCATE ON "action_records"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER action_record_confirmation_links_no_truncate
    BEFORE TRUNCATE ON "action_record_confirmation_links"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER requirement_judgments_no_truncate
    BEFORE TRUNCATE ON "requirement_judgments"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();

CREATE OR REPLACE FUNCTION forgeops_adjudication_uuid_array_is_valid(
    value JSONB,
    maximum_items INTEGER
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF jsonb_typeof(value) <> 'array' THEN
        RETURN false;
    END IF;

    IF jsonb_array_length(value) > maximum_items
        OR EXISTS (
            SELECT 1
              FROM jsonb_array_elements(value) item(value)
             WHERE jsonb_typeof(item.value) <> 'string'
                OR item.value #>> '{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        )
        OR (
            SELECT count(*)
              FROM jsonb_array_elements_text(value)
        ) <> (
            SELECT count(DISTINCT item)
              FROM jsonb_array_elements_text(value) item
        )
    THEN
        RETURN false;
    END IF;
    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_claim_ids_are_valid(
    target_organization_id UUID,
    target_session_id UUID,
    claim_ids JSONB
)
RETURNS boolean
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT forgeops_adjudication_uuid_array_is_valid(claim_ids, 100) THEN
        RETURN false;
    END IF;

    RETURN NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements_text(claim_ids) id(value)
         WHERE NOT EXISTS (
            SELECT 1 FROM "session_claims" claim
             WHERE claim."organization_id" = target_organization_id
               AND claim."adjudication_session_id" = target_session_id
               AND claim."session_claim_id" = id.value::UUID
               AND claim."superseded_at" IS NULL
         )
    );
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_judgment_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    session_row "adjudication_sessions"%ROWTYPE;
    proposal_row "advisor_turns"%ROWTYPE;
    lifecycle_trigger JSONB;
    open_action_ids JSONB;
    basis_claim_ids JSONB;
    evidence_document_ids JSONB;
    source_claim_id TEXT;
    proposed_action_id TEXT;
    readiness_mapping JSONB;
    matching_readiness_mapping_count INTEGER;
    action_row "action_records"%ROWTYPE;
BEGIN
    IF NEW."superseded_at" IS NOT NULL OR jsonb_typeof(NEW."value") <> 'object' THEN
        RAISE EXCEPTION 'A requirement judgment must begin current with an object value';
    END IF;

    IF forgeops_assistant_contains_transport_secret(COALESCE(NEW."rationale", ''))
        OR forgeops_assistant_contains_transport_secret(COALESCE(NEW."not_yet_due_trigger", ''))
        OR forgeops_assistant_contains_transport_secret(COALESCE(NEW."accountable_actor", ''))
        OR forgeops_assistant_contains_transport_secret(COALESCE(NEW."responsibility_rationale", ''))
        OR forgeops_assistant_contains_transport_secret(NEW."value"::text)
    THEN
        RAISE EXCEPTION 'RequirementJudgment must not persist credentials or presigned URLs';
    END IF;

    SELECT * INTO session_row
      FROM "adjudication_sessions"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND OR NEW."project_id" IS DISTINCT FROM session_row."project_id"
        OR session_row."state" <> 'IN_REVIEW' THEN
        RAISE EXCEPTION 'RequirementJudgment must remain in its in-review session tenant/project/requirement';
    END IF;

    SELECT * INTO proposal_row
      FROM "advisor_turns"
     WHERE "organization_id" = NEW."organization_id"
       AND "adjudication_session_id" = NEW."adjudication_session_id"
       AND "source_requirement_id" = NEW."source_requirement_id"
       AND "advisor_turn_id" = NEW."advisor_proposal_turn_id";

    IF NOT FOUND OR proposal_row."kind" <> 'ASSISTANT_PROPOSAL' THEN
        RAISE EXCEPTION 'A native judgment requires one advisor proposal from the same session requirement';
    END IF;

    IF NEW."dimension" = 'CONTRACT_DISPOSITION' THEN
        evidence_document_ids := NEW."value" -> 'evidenceDocumentRevisionIds';
        IF NOT (NEW."value" ?& ARRAY[
                'applicability', 'tailoringSchemeId', 'tailoringCodeId', 'rationale',
                'scopeBasisSessionClaimId', 'evidenceDocumentRevisionIds'
            ])
            OR (NEW."value" - ARRAY[
                'applicability', 'tailoringSchemeId', 'tailoringCodeId', 'rationale',
                'scopeBasisSessionClaimId', 'evidenceDocumentRevisionIds'
            ]) <> '{}'::jsonb
            OR NEW."applicability" IS NULL
            OR COALESCE(jsonb_typeof(NEW."value" -> 'applicability'), 'missing') <> 'string'
            OR COALESCE(NEW."value" ->> 'applicability', '') NOT IN ('APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED')
            OR COALESCE(jsonb_typeof(NEW."value" -> 'tailoringSchemeId'), 'missing') <> 'string'
            OR NOT COALESCE(forgeops_adjudication_json_uuid_is_valid(NEW."value" -> 'tailoringSchemeId'), false)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'tailoringCodeId'), 'missing') NOT IN ('string', 'null')
            OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'tailoringCodeId', 60), false)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'rationale'), 'missing') NOT IN ('string', 'null')
            OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'rationale', 12000), false)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'scopeBasisSessionClaimId'), 'missing') NOT IN ('string', 'null')
            OR NOT COALESCE(forgeops_adjudication_optional_json_uuid_is_valid(NEW."value" -> 'scopeBasisSessionClaimId'), false)
            OR NEW."applicability"::text IS DISTINCT FROM NEW."value" ->> 'applicability'
            OR NEW."tailoring_scheme_id"::text IS DISTINCT FROM NEW."value" ->> 'tailoringSchemeId'
            OR NEW."tailoring_code_id" IS DISTINCT FROM NULLIF(NEW."value" ->> 'tailoringCodeId', '')
            OR NEW."rationale" IS DISTINCT FROM NULLIF(NEW."value" ->> 'rationale', '')
            OR NEW."scope_basis_claim_id"::text IS DISTINCT FROM NULLIF(NEW."value" ->> 'scopeBasisSessionClaimId', '')
            OR NEW."tailoring_scheme_id" IS DISTINCT FROM session_row."tailoring_scheme_id"
            OR NEW."not_yet_due_trigger" IS NOT NULL
            OR NEW."action_record_id" IS NOT NULL
            OR NEW."accountable_actor" IS NOT NULL
            OR NEW."responsibility_rationale" IS NOT NULL
            OR NOT forgeops_adjudication_uuid_array_is_valid(evidence_document_ids, 100)
            OR (
                NEW."applicability" = 'NOT_APPLICABLE'
                AND (COALESCE(btrim(NEW."rationale"), '') = '' OR NEW."scope_basis_claim_id" IS NULL)
            )
            OR (NEW."applicability" <> 'NOT_APPLICABLE' AND NEW."scope_basis_claim_id" IS NOT NULL)
        THEN
            RAISE EXCEPTION 'Contract judgment facts are incomplete or include another dimension';
        END IF;

        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(evidence_document_ids) id(value)
             WHERE NOT EXISTS (
                SELECT 1 FROM "document_revisions" document_revision
                 WHERE document_revision."organization_id" = NEW."organization_id"
                   AND document_revision."document_revision_id" = id.value::UUID
             )
        ) THEN
            RAISE EXCEPTION 'Contract judgment evidence document ids must be tenant-scoped document revisions';
        END IF;
    ELSIF NEW."dimension" = 'EXECUTION_READINESS' THEN
        lifecycle_trigger := NEW."value" -> 'lifecycleTrigger';
        open_action_ids := NEW."value" -> 'openActionRecordIds';
        basis_claim_ids := NEW."value" -> 'basisSessionClaimIds';

        IF NOT (NEW."value" ?& ARRAY[
                'implementationFact', 'verificationFact', 'evidenceFact', 'lifecycleTrigger',
                'openActionRecordIds', 'externalDependency', 'basisSessionClaimIds'
            ])
            OR (NEW."value" - ARRAY[
                'implementationFact', 'verificationFact', 'evidenceFact', 'lifecycleTrigger',
                'openActionRecordIds', 'externalDependency', 'basisSessionClaimIds'
            ]) <> '{}'::jsonb
            OR COALESCE(NEW."value" ->> 'implementationFact', '') NOT IN ('NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NOT_REQUIRED')
            OR COALESCE(NEW."value" ->> 'verificationFact', '') NOT IN ('NOT_STARTED', 'PLANNED', 'VERIFIED', 'NOT_REQUIRED')
            OR COALESCE(NEW."value" ->> 'evidenceFact', '') NOT IN ('NOT_COLLECTED', 'COLLECTED', 'ACCEPTED', 'NOT_REQUIRED')
            OR COALESCE(jsonb_typeof(lifecycle_trigger), 'missing') NOT IN ('object', 'null')
            OR COALESCE(jsonb_typeof(NEW."value" -> 'externalDependency'), 'missing') NOT IN ('string', 'null')
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'externalDependency', 2000)
            OR NOT forgeops_adjudication_uuid_array_is_valid(open_action_ids, 1)
            OR NOT forgeops_adjudication_claim_ids_are_valid(NEW."organization_id", NEW."adjudication_session_id", basis_claim_ids)
            OR NEW."applicability" IS NOT NULL
            OR NEW."tailoring_scheme_id" IS NOT NULL
            OR NEW."tailoring_code_id" IS NOT NULL
            OR NEW."rationale" IS NOT NULL
            OR NEW."scope_basis_claim_id" IS NOT NULL
            OR NEW."accountable_actor" IS NOT NULL
            OR NEW."responsibility_rationale" IS NOT NULL
        THEN
            RAISE EXCEPTION 'Execution-readiness judgment must persist canonical factual inputs only';
        END IF;

        IF lifecycle_trigger = 'null'::jsonb THEN
            IF NEW."not_yet_due_trigger" IS NOT NULL THEN
                RAISE EXCEPTION 'A null lifecycle trigger cannot produce a durable due-trigger summary';
            END IF;
        ELSIF NOT COALESCE(forgeops_adjudication_lifecycle_trigger_shape_is_valid(lifecycle_trigger), false)
            OR (lifecycle_trigger - ARRAY['description', 'expectedAt', 'sourceSessionClaimId']) <> '{}'::jsonb
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(lifecycle_trigger ->> 'description', 2000)
            OR COALESCE(btrim(lifecycle_trigger ->> 'description'), '') = ''
            OR NEW."not_yet_due_trigger" IS DISTINCT FROM lifecycle_trigger ->> 'description'
            OR COALESCE(jsonb_typeof(lifecycle_trigger -> 'expectedAt'), 'missing') NOT IN ('string', 'null')
            OR COALESCE(jsonb_typeof(lifecycle_trigger -> 'sourceSessionClaimId'), 'missing') NOT IN ('string', 'null')
        THEN
            RAISE EXCEPTION 'Execution-readiness lifecycle trigger is malformed or diverges from its durable summary';
        END IF;

        SELECT count(*)
          INTO matching_readiness_mapping_count
          FROM "engagement_pack_revisions" revision
          CROSS JOIN LATERAL jsonb_array_elements(revision."configuration" -> 'readinessMappings') mapping(value)
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."engagement_pack_revision_id" = session_row."engagement_pack_revision_id"
           AND mapping.value -> 'implementationFacts' ? (NEW."value" ->> 'implementationFact')
           AND mapping.value -> 'verificationFacts' ? (NEW."value" ->> 'verificationFact')
           AND mapping.value -> 'evidenceFacts' ? (NEW."value" ->> 'evidenceFact');

        IF matching_readiness_mapping_count <> 1 THEN
            RAISE EXCEPTION 'Execution-readiness facts must match exactly one engagement-pack readiness mapping';
        END IF;

        SELECT mapping.value
          INTO readiness_mapping
          FROM "engagement_pack_revisions" revision
          CROSS JOIN LATERAL jsonb_array_elements(revision."configuration" -> 'readinessMappings') mapping(value)
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."engagement_pack_revision_id" = session_row."engagement_pack_revision_id"
           AND mapping.value -> 'implementationFacts' ? (NEW."value" ->> 'implementationFact')
           AND mapping.value -> 'verificationFacts' ? (NEW."value" ->> 'verificationFact')
           AND mapping.value -> 'evidenceFacts' ? (NEW."value" ->> 'evidenceFact');

        IF (readiness_mapping ->> 'requiresLifecycleTrigger')::BOOLEAN
            AND lifecycle_trigger = 'null'::jsonb
        THEN
            RAISE EXCEPTION 'The selected engagement-pack readiness mapping requires a lifecycle trigger';
        END IF;

        IF (readiness_mapping ->> 'requiresOpenAction')::BOOLEAN
            AND jsonb_array_length(open_action_ids) = 0
        THEN
            RAISE EXCEPTION 'The selected engagement-pack readiness mapping requires an open action';
        END IF;

        -- The optional provenance link is a real current claim in this exact
        -- session, never an arbitrary UUID that merely looks well formed.
        IF lifecycle_trigger <> 'null'::jsonb
            AND lifecycle_trigger -> 'sourceSessionClaimId' <> 'null'::jsonb
        THEN
            source_claim_id := lifecycle_trigger ->> 'sourceSessionClaimId';
            IF source_claim_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                RAISE EXCEPTION 'Execution-readiness lifecycle trigger source claim id is not a UUID';
            END IF;

            IF NOT EXISTS (
                SELECT 1
                  FROM "session_claims" claim
                 WHERE claim."organization_id" = NEW."organization_id"
                   AND claim."adjudication_session_id" = NEW."adjudication_session_id"
                   AND claim."session_claim_id" = source_claim_id::UUID
                   AND claim."superseded_at" IS NULL
            ) THEN
                RAISE EXCEPTION 'Execution-readiness lifecycle trigger source claim must be current and session-scoped';
            END IF;
        END IF;

        IF jsonb_array_length(open_action_ids) = 0 THEN
            IF NEW."action_record_id" IS NOT NULL THEN
                RAISE EXCEPTION 'A readiness judgment without an open action list cannot name an action record';
            END IF;
        ELSE
            proposed_action_id := open_action_ids ->> 0;
            IF NEW."action_record_id"::text IS DISTINCT FROM proposed_action_id THEN
                RAISE EXCEPTION 'A readiness judgment action reference must exactly match its open action list';
            END IF;

            SELECT * INTO action_row
              FROM "action_records"
             WHERE "organization_id" = NEW."organization_id"
               AND "adjudication_session_id" = NEW."adjudication_session_id"
               AND "source_requirement_id" = NEW."source_requirement_id"
               AND "action_record_id" = NEW."action_record_id";

            IF NOT FOUND
                OR action_row."advisor_proposal_turn_id" IS DISTINCT FROM NEW."advisor_proposal_turn_id"
            THEN
                RAISE EXCEPTION 'A readiness judgment action must belong to its selected advisor proposal';
            END IF;
        END IF;

        -- A non-terminal factual posture needs either a future lifecycle fact
        -- or an accepted action.  This is the database expression of the
        -- Phase 1 `not met with plan` rule without persisting a derived label.
        IF lifecycle_trigger = 'null'::jsonb
            AND (
                NEW."value" ->> 'implementationFact' NOT IN ('IMPLEMENTED', 'NOT_REQUIRED')
                OR NEW."value" ->> 'verificationFact' NOT IN ('VERIFIED', 'NOT_REQUIRED')
                OR NEW."value" ->> 'evidenceFact' NOT IN ('ACCEPTED', 'NOT_REQUIRED')
            )
            AND jsonb_array_length(open_action_ids) = 0
        THEN
            RAISE EXCEPTION 'An incomplete readiness judgment requires an open accepted action or lifecycle trigger';
        END IF;
    ELSIF NEW."dimension" = 'RESPONSIBILITY_AUTHORITY' THEN
        basis_claim_ids := NEW."value" -> 'basisSessionClaimIds';
        IF NOT (NEW."value" ?& ARRAY[
                'obligatedActor', 'performingOrganization', 'decisionAuthority',
                'supportingOrganization', 'externalDependency', 'confidence', 'basisSessionClaimIds'
            ])
            OR (NEW."value" - ARRAY[
                'obligatedActor', 'performingOrganization', 'decisionAuthority',
                'supportingOrganization', 'externalDependency', 'confidence', 'basisSessionClaimIds'
            ]) <> '{}'::jsonb
            OR COALESCE(jsonb_typeof(NEW."value" -> 'obligatedActor'), 'missing') <> 'string'
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'obligatedActor', 300)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'performingOrganization'), 'missing') <> 'string'
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'performingOrganization', 300)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'decisionAuthority'), 'missing') <> 'string'
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'decisionAuthority', 300)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'supportingOrganization'), 'missing') NOT IN ('string', 'null')
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'supportingOrganization', 300)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'externalDependency'), 'missing') NOT IN ('string', 'null')
            OR NOT forgeops_assistant_optional_trimmed_text_is_valid(NEW."value" ->> 'externalDependency', 2000)
            OR COALESCE(jsonb_typeof(NEW."value" -> 'confidence'), 'missing') <> 'string'
            OR COALESCE(NEW."value" ->> 'confidence', '') NOT IN ('CONFIRMED', 'ASSUMED', 'TBD')
            OR NOT forgeops_adjudication_claim_ids_are_valid(NEW."organization_id", NEW."adjudication_session_id", basis_claim_ids)
            OR NEW."applicability" IS NOT NULL
            OR NEW."tailoring_scheme_id" IS NOT NULL
            OR NEW."tailoring_code_id" IS NOT NULL
            OR NEW."rationale" IS NOT NULL
            OR NEW."scope_basis_claim_id" IS NOT NULL
            OR NEW."not_yet_due_trigger" IS NOT NULL
            OR NEW."action_record_id" IS NOT NULL
            OR NEW."accountable_actor" IS DISTINCT FROM NEW."value" ->> 'obligatedActor'
            OR NEW."responsibility_rationale" IS DISTINCT FROM NEW."value" ->> 'decisionAuthority'
            OR COALESCE(btrim(NEW."value" ->> 'obligatedActor'), '') = ''
            OR COALESCE(btrim(NEW."value" ->> 'performingOrganization'), '') = ''
            OR COALESCE(btrim(NEW."value" ->> 'decisionAuthority'), '') = ''
        THEN
            RAISE EXCEPTION 'Responsibility judgment requires canonical accountable authority facts only';
        END IF;
    ELSE
        RAISE EXCEPTION 'RequirementJudgment dimension is not recognized';
    END IF;

    RETURN NEW;
END;
$$;

CREATE UNIQUE INDEX "requirement_judgments_one_current_contract_per_matrix_cell"
    ON "requirement_judgments" (
        "organization_id", "project_id", "source_requirement_id"
    ) WHERE "dimension" = 'CONTRACT_DISPOSITION' AND "superseded_at" IS NULL;

CREATE OR REPLACE FUNCTION forgeops_adjudication_readiness_fact_set_is_valid(
    value JSONB,
    allowed_values TEXT[]
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF jsonb_typeof(value) <> 'array' THEN
        RETURN false;
    END IF;

    IF jsonb_array_length(value) < 1
        OR jsonb_array_length(value) > cardinality(allowed_values)
    THEN
        RETURN false;
    END IF;

    RETURN NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(value) item(value)
         WHERE jsonb_typeof(item.value) <> 'string'
            OR NOT ((item.value #>> '{}') = ANY(allowed_values))
    )
    AND (
        SELECT count(*) FROM jsonb_array_elements_text(value)
    ) = (
        SELECT count(DISTINCT item) FROM jsonb_array_elements_text(value) item
    );
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_adjudication_pack_revision_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    mapping JSONB;
    mapping_ids INTEGER;
    scheme_id UUID;
BEGIN
    -- Preflight each JSON shape before asking PostgreSQL to calculate an
    -- array length or expand a JSON collection. SQL does not promise to
    -- short-circuit an OR expression, and raw malformed JSON should fail as
    -- a visible pack-shape error rather than a lower-level function error.
    IF jsonb_typeof(NEW."configuration") <> 'object' THEN
        RAISE EXCEPTION 'An engagement pack revision requires a safe canonical configuration';
    END IF;

    IF NEW."content_sha256" !~ '^[0-9a-f]{64}$'
        OR encode(
            digest(
                convert_to(forgeops_adjudication_canonical_json_text(NEW."configuration"), 'UTF8'),
                'sha256'
            ),
            'hex'
        ) IS DISTINCT FROM NEW."content_sha256"
        OR NOT (NEW."configuration" ?& ARRAY[
            'tailoringSchemeId', 'sourceRequirementIds', 'terminology', 'readinessMappings',
            'responsibilityRoleNames', 'outputTemplateId'
        ])
        OR (NEW."configuration" - ARRAY[
            'tailoringSchemeId', 'sourceRequirementIds', 'terminology', 'readinessMappings',
            'responsibilityRoleNames', 'outputTemplateId'
        ]) <> '{}'::jsonb
        OR jsonb_typeof(NEW."configuration" -> 'tailoringSchemeId') <> 'string'
        OR forgeops_assistant_contains_transport_secret(NEW."configuration"::text)
    THEN
        RAISE EXCEPTION 'An engagement pack revision requires a safe canonical configuration';
    END IF;

    IF jsonb_typeof(NEW."configuration" -> 'sourceRequirementIds') <> 'array'
        OR jsonb_typeof(NEW."configuration" -> 'readinessMappings') <> 'array'
        OR jsonb_typeof(NEW."configuration" -> 'responsibilityRoleNames') <> 'array'
        OR jsonb_typeof(NEW."configuration" -> 'terminology') <> 'object'
        OR jsonb_typeof(NEW."configuration" -> 'outputTemplateId') NOT IN ('string', 'null')
    THEN
        RAISE EXCEPTION 'An engagement pack revision requires a safe canonical configuration';
    END IF;

    IF jsonb_array_length(NEW."configuration" -> 'sourceRequirementIds') < 1
        OR NOT forgeops_adjudication_uuid_array_is_valid(
            NEW."configuration" -> 'sourceRequirementIds', 100
        )
        OR jsonb_array_length(NEW."configuration" -> 'readinessMappings') < 1
        OR jsonb_array_length(NEW."configuration" -> 'readinessMappings') > 50
        OR jsonb_array_length(NEW."configuration" -> 'responsibilityRoleNames') < 1
        OR jsonb_array_length(NEW."configuration" -> 'responsibilityRoleNames') > 100
        OR EXISTS (
            SELECT 1
              FROM jsonb_each(NEW."configuration" -> 'terminology') AS term(key, value)
             WHERE NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(term.key, 120), false)
                OR jsonb_typeof(term.value) <> 'string'
                OR NOT COALESCE(
                    forgeops_assistant_optional_trimmed_text_is_valid(term.value #>> '{}', 300),
                    false
                )
        )
        OR EXISTS (
            SELECT 1
              FROM jsonb_array_elements(NEW."configuration" -> 'responsibilityRoleNames') AS role(value)
             WHERE jsonb_typeof(role.value) <> 'string'
                OR NOT COALESCE(
                    forgeops_assistant_optional_trimmed_text_is_valid(role.value #>> '{}', 160),
                    false
                )
        )
        OR (
            jsonb_typeof(NEW."configuration" -> 'outputTemplateId') = 'string'
            AND NOT COALESCE(
                forgeops_assistant_optional_trimmed_text_is_valid(
                    NEW."configuration" ->> 'outputTemplateId',
                    120
                ),
                false
            )
        )
    THEN
        RAISE EXCEPTION 'An engagement pack revision requires a safe canonical configuration';
    END IF;

    BEGIN
        scheme_id := (NEW."configuration" ->> 'tailoringSchemeId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'An engagement pack revision must identify a UUID tailoring scheme';
    END;

    IF NOT EXISTS (
        SELECT 1 FROM "tailoring_schemes" scheme
         WHERE scheme."organization_id" = NEW."organization_id"
           AND scheme."project_id" = NEW."project_id"
           AND scheme."tailoring_scheme_id" = scheme_id
    ) THEN
        RAISE EXCEPTION 'An engagement pack revision must use a same-project tailoring scheme';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements_text(NEW."configuration" -> 'sourceRequirementIds') source_requirement(id)
         WHERE NOT EXISTS (
            SELECT 1 FROM "source_requirements" requirement
             WHERE requirement."organization_id" = NEW."organization_id"
               AND requirement."requirement_set_id" = NEW."requirement_set_id"
               AND requirement."document_revision_id" = NEW."source_document_revision_id"
               AND requirement."source_requirement_id" = source_requirement.id::UUID
         )
    ) THEN
        RAISE EXCEPTION 'An engagement pack revision must configure only same-tenant source requirements from its frozen baseline';
    END IF;

    SELECT count(DISTINCT value ->> 'id') INTO mapping_ids
      FROM jsonb_array_elements(NEW."configuration" -> 'readinessMappings');
    IF mapping_ids <> jsonb_array_length(NEW."configuration" -> 'readinessMappings') THEN
        RAISE EXCEPTION 'An engagement pack revision may not duplicate readiness mapping ids';
    END IF;

    FOR mapping IN SELECT value FROM jsonb_array_elements(NEW."configuration" -> 'readinessMappings')
    LOOP
        IF jsonb_typeof(mapping) <> 'object'
            OR NOT (mapping ?& ARRAY[
                'id', 'label', 'definition', 'implementationFacts',
                'verificationFacts', 'evidenceFacts', 'requiresLifecycleTrigger',
                'requiresOpenAction'
            ])
            OR (mapping - ARRAY[
                'id', 'label', 'definition', 'implementationFacts',
                'verificationFacts', 'evidenceFacts', 'requiresLifecycleTrigger',
                'requiresOpenAction'
            ]) <> '{}'::jsonb
            OR COALESCE(jsonb_typeof(mapping -> 'id'), 'missing') <> 'string'
            OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(mapping ->> 'id', 60), false)
            OR COALESCE(btrim(mapping ->> 'id'), '') = ''
            OR COALESCE(jsonb_typeof(mapping -> 'label'), 'missing') <> 'string'
            OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(mapping ->> 'label', 160), false)
            OR COALESCE(btrim(mapping ->> 'label'), '') = ''
            OR COALESCE(jsonb_typeof(mapping -> 'definition'), 'missing') <> 'string'
            OR NOT COALESCE(forgeops_assistant_optional_trimmed_text_is_valid(mapping ->> 'definition', 2000), false)
            OR COALESCE(btrim(mapping ->> 'definition'), '') = ''
            OR NOT COALESCE(forgeops_adjudication_readiness_fact_set_is_valid(
                mapping -> 'implementationFacts',
                ARRAY['NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NOT_REQUIRED']
            ), false)
            OR NOT COALESCE(forgeops_adjudication_readiness_fact_set_is_valid(
                mapping -> 'verificationFacts',
                ARRAY['NOT_STARTED', 'PLANNED', 'VERIFIED', 'NOT_REQUIRED']
            ), false)
            OR NOT COALESCE(forgeops_adjudication_readiness_fact_set_is_valid(
                mapping -> 'evidenceFacts',
                ARRAY['NOT_COLLECTED', 'COLLECTED', 'ACCEPTED', 'NOT_REQUIRED']
            ), false)
            OR jsonb_typeof(mapping -> 'requiresLifecycleTrigger') <> 'boolean'
            OR jsonb_typeof(mapping -> 'requiresOpenAction') <> 'boolean'
        THEN
            RAISE EXCEPTION 'An engagement pack readiness mapping is malformed';
        END IF;
    END LOOP;

    -- A fact tuple must resolve deterministically.  Each mapping describes a
    -- Cartesian product; any pair sharing one implementation, verification,
    -- and evidence fact would make the shared/UI label ambiguous.
    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(NEW."configuration" -> 'readinessMappings')
               WITH ORDINALITY AS first_mapping(value, position)
          JOIN jsonb_array_elements(NEW."configuration" -> 'readinessMappings')
               WITH ORDINALITY AS second_mapping(value, position)
            ON first_mapping.position < second_mapping.position
         WHERE EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(first_mapping.value -> 'implementationFacts') first_fact(value)
                  JOIN jsonb_array_elements_text(second_mapping.value -> 'implementationFacts') second_fact(value)
                    ON first_fact.value = second_fact.value
            )
           AND EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(first_mapping.value -> 'verificationFacts') first_fact(value)
                  JOIN jsonb_array_elements_text(second_mapping.value -> 'verificationFacts') second_fact(value)
                    ON first_fact.value = second_fact.value
            )
           AND EXISTS (
                SELECT 1
                  FROM jsonb_array_elements_text(first_mapping.value -> 'evidenceFacts') first_fact(value)
                  JOIN jsonb_array_elements_text(second_mapping.value -> 'evidenceFacts') second_fact(value)
                    ON first_fact.value = second_fact.value
            )
    ) THEN
        RAISE EXCEPTION 'An engagement pack revision may not contain overlapping readiness mappings';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER engagement_pack_revisions_shape_is_valid
    BEFORE INSERT ON "engagement_pack_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_pack_revision_shape();

CREATE OR REPLACE FUNCTION forgeops_adjudication_session_baseline_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    pack_configuration JSONB;
BEGIN
    -- Freeze/export/supersession are deliberately deferred beyond the Phase 1
    -- vertical.  A raw insert must not manufacture an inactive record that
    -- consumes the active-session matrix-cell key.
    IF NEW."state" <> 'IN_REVIEW'
        OR NEW."frozen_by_person_id" IS NOT NULL
        OR NEW."frozen_at" IS NOT NULL
        OR NEW."superseded_at" IS NOT NULL
    THEN
        RAISE EXCEPTION 'A Phase 1 adjudication session must begin IN_REVIEW without frozen or superseded facts';
    END IF;

    SELECT revision."configuration" INTO pack_configuration
      FROM "engagement_pack_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."engagement_pack_revision_id" = NEW."engagement_pack_revision_id";

    IF NOT FOUND
        OR pack_configuration ->> 'tailoringSchemeId' IS DISTINCT FROM NEW."tailoring_scheme_id"::text
        OR NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(pack_configuration -> 'sourceRequirementIds') source_requirement(id)
             WHERE source_requirement.id = NEW."source_requirement_id"::text
        )
    THEN
        RAISE EXCEPTION 'An adjudication session must bind a pack revision configured for its selected scheme and source requirement';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "tailoring_assessments" assessment
         WHERE assessment."organization_id" = NEW."organization_id"
           AND assessment."project_id" = NEW."project_id"
           AND assessment."source_requirement_id" = NEW."source_requirement_id"
           AND assessment."superseded_at" IS NULL
    ) THEN
        RAISE EXCEPTION 'A Phase 1 adjudication session requires a previously unassessed matrix cell';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "requirement_judgments" judgment
         WHERE judgment."organization_id" = NEW."organization_id"
           AND judgment."project_id" = NEW."project_id"
           AND judgment."source_requirement_id" = NEW."source_requirement_id"
           AND judgment."dimension" = 'CONTRACT_DISPOSITION'
           AND judgment."superseded_at" IS NULL
    ) THEN
        RAISE EXCEPTION 'A Phase 1 adjudication session requires a requirement without a current native contract judgment';
    END IF;

    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER adjudication_sessions_baseline_shape_is_valid
    BEFORE INSERT ON "adjudication_sessions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_adjudication_session_baseline_shape();
