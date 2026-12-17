-- MES4B controlled NCR disposition (NCR-01..10; MEX-06B/C).
--
-- NCR projections are mutable only through an audited lifecycle command. All
-- evidence, scope, board, containment, escape, effectiveness, operation-link,
-- and package records are append-only. Every tenant/project relationship is
-- carried in the foreign key so a UUID alone can never cross the boundary.

CREATE TYPE "mes4b_ncr_state" AS ENUM (
  'OPEN', 'CONTAINED', 'INVESTIGATING', 'DISPOSITIONED',
  'VERIFIED', 'CLOSED', 'REOPENED', 'VOIDED'
);
CREATE TYPE "mes4b_ncr_disposition" AS ENUM (
  'USE_AS_IS', 'REWORK', 'REPAIR', 'SCRAP', 'RETURN'
);
CREATE TYPE "mes4b_ncr_board_type" AS ENUM ('MRB', 'FRB');
CREATE TYPE "mes4b_ncr_containment_kind" AS ENUM ('RECORD_HOLD', 'PHYSICAL_QUARANTINE');
CREATE TYPE "mes4b_ncr_containment_action" AS ENUM ('PLACE', 'RELEASE');
CREATE TYPE "mes4b_ncr_scope_decision" AS ENUM ('CONFIRM', 'EDIT', 'REJECT');
CREATE TYPE "mes4b_ncr_vote" AS ENUM ('APPROVE', 'REJECT');

CREATE TABLE "mes_ncrs" (
  "mes_ncr_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "state" "mes4b_ncr_state" NOT NULL DEFAULT 'OPEN',
  "source_operation_instance_id" UUID NOT NULL,
  "source_traveler_instance_id" UUID NOT NULL,
  "source_identity_id" UUID NOT NULL,
  "source_revision_id" UUID NOT NULL,
  "trigger_kind" VARCHAR(40) NOT NULL,
  "exception_code" VARCHAR(120) NOT NULL,
  "board_type" "mes4b_ncr_board_type" NOT NULL DEFAULT 'MRB',
  "source_actual_ids" JSONB NOT NULL,
  "snapshot" JSONB NOT NULL,
  "snapshot_sha256" CHAR(64) NOT NULL,
  "marking_json" JSONB NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "record_hold_state" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  "physical_quarantine_state" VARCHAR(16) NOT NULL DEFAULT 'RELEASED',
  "disposition" "mes4b_ncr_disposition",
  "acceptance_blocked" BOOLEAN NOT NULL DEFAULT TRUE,
  "genealogy_revision" INTEGER NOT NULL DEFAULT 1,
  "accepted_affected_items" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "closure_work_item_id" UUID,
  "closure_waiver" JSONB,
  "escaped" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMPTZ(6),
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncrs_pkey" PRIMARY KEY ("mes_ncr_id"),
  CONSTRAINT "mes_ncrs_org_id_key" UNIQUE ("organization_id", "mes_ncr_id"),
  CONSTRAINT "mes_ncrs_org_project_id_key" UNIQUE ("organization_id", "project_id", "mes_ncr_id"),
  CONSTRAINT "mes_ncrs_org_project_display_key" UNIQUE ("organization_id", "project_id", "display_id"),
  CONSTRAINT "mes_ncrs_source_actual_ids_check" CHECK (jsonb_typeof("source_actual_ids") = 'array'),
  CONSTRAINT "mes_ncrs_snapshot_check" CHECK (jsonb_typeof("snapshot") = 'object'),
  CONSTRAINT "mes_ncrs_snapshot_digest_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_ncrs_marking_check" CHECK (jsonb_typeof("marking_json") = 'object'),
  CONSTRAINT "mes_ncrs_hold_state_check" CHECK ("record_hold_state" IN ('OPEN', 'RELEASED')),
  CONSTRAINT "mes_ncrs_quarantine_state_check" CHECK ("physical_quarantine_state" IN ('OPEN', 'RELEASED')),
  CONSTRAINT "mes_ncrs_genealogy_revision_check" CHECK ("genealogy_revision" > 0),
  CONSTRAINT "mes_ncrs_affected_items_check" CHECK (jsonb_typeof("accepted_affected_items") = 'array'),
  CONSTRAINT "mes_ncrs_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_project_fkey" FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_source_operation_fkey" FOREIGN KEY ("organization_id", "project_id", "source_operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_source_traveler_fkey" FOREIGN KEY ("organization_id", "project_id", "source_traveler_instance_id")
    REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_source_revision_fkey" FOREIGN KEY ("organization_id", "project_id", "source_revision_id")
    REFERENCES "traveler_revisions" ("organization_id", "project_id", "traveler_revision_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncrs_creator_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncrs_instance_state_idx"
  ON "mes_ncrs" ("organization_id", "project_id", "source_traveler_instance_id", "state");

CREATE TABLE "mes_ncr_transitions" (
  "mes_ncr_transition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "from_state" "mes4b_ncr_state",
  "to_state" "mes4b_ncr_state" NOT NULL,
  "authority" VARCHAR(500),
  "rationale" VARCHAR(2000),
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_transitions_pkey" PRIMARY KEY ("mes_ncr_transition_id"),
  CONSTRAINT "mes_ncr_transitions_org_id_key" UNIQUE ("organization_id", "mes_ncr_transition_id"),
  CONSTRAINT "mes_ncr_transitions_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_transitions_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_transitions_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_transitions_ncr_idx"
  ON "mes_ncr_transitions" ("organization_id", "project_id", "ncr_id", "observed_at");

CREATE TABLE "mes_ncr_containments" (
  "mes_ncr_containment_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "kind" "mes4b_ncr_containment_kind" NOT NULL,
  "action" "mes4b_ncr_containment_action" NOT NULL,
  "location" VARCHAR(200) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_containments_pkey" PRIMARY KEY ("mes_ncr_containment_id"),
  CONSTRAINT "mes_ncr_containments_org_id_key" UNIQUE ("organization_id", "mes_ncr_containment_id"),
  CONSTRAINT "mes_ncr_containments_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_containments_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_containments_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_containments_ncr_idx"
  ON "mes_ncr_containments" ("organization_id", "project_id", "ncr_id", "kind", "observed_at");

CREATE TABLE "mes_ncr_genealogy_proposals" (
  "mes_ncr_genealogy_proposal_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "genealogy_revision" INTEGER NOT NULL,
  "proposed_items" JSONB NOT NULL,
  "source_digest" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_genealogy_proposals_pkey" PRIMARY KEY ("mes_ncr_genealogy_proposal_id"),
  CONSTRAINT "mes_ncr_genealogy_proposals_org_id_key" UNIQUE ("organization_id", "mes_ncr_genealogy_proposal_id"),
  CONSTRAINT "mes_ncr_genealogy_proposals_items_check" CHECK (jsonb_typeof("proposed_items") = 'array'),
  CONSTRAINT "mes_ncr_genealogy_proposals_digest_check" CHECK ("source_digest" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_ncr_genealogy_proposals_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_genealogy_proposals_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_genealogy_proposals_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_genealogy_proposals_ncr_idx"
  ON "mes_ncr_genealogy_proposals" ("organization_id", "project_id", "ncr_id", "genealogy_revision");

CREATE TABLE "mes_ncr_affected_scopes" (
  "mes_ncr_affected_scope_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "genealogy_revision" INTEGER NOT NULL,
  "decision" "mes4b_ncr_scope_decision" NOT NULL,
  "accepted_items" JSONB NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_affected_scopes_pkey" PRIMARY KEY ("mes_ncr_affected_scope_id"),
  CONSTRAINT "mes_ncr_affected_scopes_org_id_key" UNIQUE ("organization_id", "mes_ncr_affected_scope_id"),
  CONSTRAINT "mes_ncr_affected_scopes_items_check" CHECK (jsonb_typeof("accepted_items") = 'array'),
  CONSTRAINT "mes_ncr_affected_scopes_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_affected_scopes_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_affected_scopes_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_affected_scopes_ncr_idx"
  ON "mes_ncr_affected_scopes" ("organization_id", "project_id", "ncr_id", "genealogy_revision");

CREATE TABLE "mes_ncr_board_decisions" (
  "mes_ncr_board_decision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "board_type" "mes4b_ncr_board_type" NOT NULL,
  "disposition" "mes4b_ncr_disposition" NOT NULL,
  "board_members" JSONB NOT NULL,
  "authority" JSONB NOT NULL,
  "quorum" INTEGER NOT NULL,
  "voting_rule" VARCHAR(240) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "evidence" JSONB NOT NULL,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "approved" BOOLEAN NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_board_decisions_pkey" PRIMARY KEY ("mes_ncr_board_decision_id"),
  CONSTRAINT "mes_ncr_board_decisions_org_id_key" UNIQUE ("organization_id", "mes_ncr_board_decision_id"),
  CONSTRAINT "mes_ncr_board_decisions_org_project_id_key" UNIQUE ("organization_id", "project_id", "mes_ncr_board_decision_id"),
  CONSTRAINT "mes_ncr_board_decisions_ncr_revision_key" UNIQUE ("organization_id", "ncr_id", "revision"),
  CONSTRAINT "mes_ncr_board_decisions_members_check" CHECK (jsonb_typeof("board_members") = 'array'),
  CONSTRAINT "mes_ncr_board_decisions_authority_check" CHECK (jsonb_typeof("authority") = 'object'),
  CONSTRAINT "mes_ncr_board_decisions_evidence_check" CHECK (jsonb_typeof("evidence") = 'array'),
  CONSTRAINT "mes_ncr_board_decisions_quorum_check" CHECK ("quorum" > 0),
  CONSTRAINT "mes_ncr_board_decisions_digest_check" CHECK ("content_digest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_ncr_board_decisions_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_decisions_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_decisions_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_board_decisions_ncr_idx"
  ON "mes_ncr_board_decisions" ("organization_id", "project_id", "ncr_id", "created_at");

CREATE TABLE "mes_ncr_board_votes" (
  "mes_ncr_board_vote_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "decision_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "session_id" UUID,
  "vote" "mes4b_ncr_vote" NOT NULL,
  "authority" VARCHAR(500) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "evidence" JSONB NOT NULL,
  "approval_event_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_board_votes_pkey" PRIMARY KEY ("mes_ncr_board_vote_id"),
  CONSTRAINT "mes_ncr_board_votes_org_id_key" UNIQUE ("organization_id", "mes_ncr_board_vote_id"),
  CONSTRAINT "mes_ncr_board_votes_decision_person_key" UNIQUE ("organization_id", "decision_id", "person_id"),
  CONSTRAINT "mes_ncr_board_votes_approval_key" UNIQUE ("organization_id", "approval_event_id"),
  CONSTRAINT "mes_ncr_board_votes_evidence_check" CHECK (jsonb_typeof("evidence") = 'array'),
  CONSTRAINT "mes_ncr_board_votes_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_votes_decision_fkey" FOREIGN KEY ("organization_id", "project_id", "decision_id")
    REFERENCES "mes_ncr_board_decisions" ("organization_id", "project_id", "mes_ncr_board_decision_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_votes_person_fkey" FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_votes_session_fkey" FOREIGN KEY ("organization_id", "person_id", "session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_board_votes_approval_fkey" FOREIGN KEY ("organization_id", "approval_event_id")
    REFERENCES "approval_events" ("organization_id", "approval_event_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_board_votes_ncr_idx"
  ON "mes_ncr_board_votes" ("organization_id", "project_id", "ncr_id", "decision_id");

CREATE TABLE "mes_ncr_disposition_operations" (
  "mes_ncr_disposition_operation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "operation_instance_id" UUID NOT NULL,
  "source_operation_id" UUID NOT NULL,
  "disposition_kind" VARCHAR(16) NOT NULL,
  "required_rebuyoff" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_disposition_operations_pkey" PRIMARY KEY ("mes_ncr_disposition_operation_id"),
  CONSTRAINT "mes_ncr_disposition_operations_org_id_key" UNIQUE ("organization_id", "mes_ncr_disposition_operation_id"),
  CONSTRAINT "mes_ncr_disposition_operations_ncr_operation_key" UNIQUE ("organization_id", "ncr_id", "operation_instance_id"),
  CONSTRAINT "mes_ncr_disposition_operations_kind_check" CHECK ("disposition_kind" IN ('REWORK', 'REPAIR')),
  CONSTRAINT "mes_ncr_disposition_operations_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_operations_operation_fkey" FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_operations_source_fkey" FOREIGN KEY ("organization_id", "project_id", "source_operation_id")
    REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_operations_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_operations_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_disposition_operations_ncr_idx"
  ON "mes_ncr_disposition_operations" ("organization_id", "project_id", "ncr_id");

CREATE TABLE "mes_ncr_escape_records" (
  "mes_ncr_escape_record_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "identity_id" UUID NOT NULL,
  "notified_scope" JSONB NOT NULL,
  "authority_record" VARCHAR(2000) NOT NULL,
  "owned_work_item_id" UUID NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_escape_records_pkey" PRIMARY KEY ("mes_ncr_escape_record_id"),
  CONSTRAINT "mes_ncr_escape_records_org_id_key" UNIQUE ("organization_id", "mes_ncr_escape_record_id"),
  CONSTRAINT "mes_ncr_escape_records_scope_check" CHECK (jsonb_typeof("notified_scope") = 'array'),
  CONSTRAINT "mes_ncr_escape_records_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_escape_records_work_fkey" FOREIGN KEY ("organization_id", "project_id", "owned_work_item_id")
    REFERENCES "work_items" ("organization_id", "project_id", "work_item_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_escape_records_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_escape_records_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_escape_records_ncr_idx"
  ON "mes_ncr_escape_records" ("organization_id", "project_id", "ncr_id");

CREATE TABLE "mes_ncr_effectiveness_events" (
  "mes_ncr_effectiveness_event_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "work_item_id" UUID,
  "verified_at" TIMESTAMPTZ(6) NOT NULL,
  "evidence" JSONB NOT NULL,
  "waiver" JSONB,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_effectiveness_events_pkey" PRIMARY KEY ("mes_ncr_effectiveness_event_id"),
  CONSTRAINT "mes_ncr_effectiveness_events_org_id_key" UNIQUE ("organization_id", "mes_ncr_effectiveness_event_id"),
  CONSTRAINT "mes_ncr_effectiveness_events_evidence_check" CHECK (jsonb_typeof("evidence") = 'array'),
  CONSTRAINT "mes_ncr_effectiveness_events_digest_check" CHECK ("content_digest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_ncr_effectiveness_events_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_effectiveness_events_work_fkey" FOREIGN KEY ("organization_id", "project_id", "work_item_id")
    REFERENCES "work_items" ("organization_id", "project_id", "work_item_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_effectiveness_events_actor_fkey" FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_effectiveness_events_session_fkey" FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);
CREATE INDEX "mes_ncr_effectiveness_events_ncr_idx"
  ON "mes_ncr_effectiveness_events" ("organization_id", "project_id", "ncr_id", "verified_at");

CREATE TABLE "mes_ncr_disposition_packages" (
  "mes_ncr_disposition_package_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "ncr_id" UUID NOT NULL,
  "generator_version" VARCHAR(80) NOT NULL,
  "content" BYTEA NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "input_snapshot" JSONB NOT NULL,
  "input_snapshot_sha256" CHAR(64) NOT NULL,
  "approval_state" VARCHAR(80) NOT NULL,
  "data_classification" VARCHAR(80) NOT NULL,
  "production_release_label" VARCHAR(80) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes_ncr_disposition_packages_pkey" PRIMARY KEY ("mes_ncr_disposition_package_id"),
  CONSTRAINT "mes_ncr_disposition_packages_org_id_key" UNIQUE ("organization_id", "mes_ncr_disposition_package_id"),
  CONSTRAINT "mes_ncr_disposition_packages_ncr_key" UNIQUE ("organization_id", "ncr_id"),
  CONSTRAINT "mes_ncr_disposition_packages_content_digest_check" CHECK (encode(digest("content", 'sha256'), 'hex') = "content_sha256"),
  CONSTRAINT "mes_ncr_disposition_packages_input_digest_check" CHECK ("input_snapshot_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes_ncr_disposition_packages_ncr_fkey" FOREIGN KEY ("organization_id", "project_id", "ncr_id")
    REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_packages_creator_fkey" FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  CONSTRAINT "mes_ncr_disposition_packages_session_fkey" FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT
);

-- An execution can only be attributed to an NCR in the same tenant and
-- project. Existing MES4A rows have NULL ncr_id, so this is safe to add here.
ALTER TABLE "mes_operation_instances"
  ADD CONSTRAINT "mes_operation_instances_ncr_fkey"
  FOREIGN KEY ("organization_id", "project_id", "ncr_id")
  REFERENCES "mes_ncrs" ("organization_id", "project_id", "mes_ncr_id") ON DELETE RESTRICT;

CREATE FUNCTION mes4b_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes4b_ncrs_capture_tx
BEFORE INSERT OR UPDATE ON "mes_ncrs"
FOR EACH ROW EXECUTE FUNCTION mes4b_capture_transaction_id();

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes_ncr_transitions', 'mes_ncr_containments',
    'mes_ncr_genealogy_proposals', 'mes_ncr_affected_scopes',
    'mes_ncr_board_decisions', 'mes_ncr_board_votes',
    'mes_ncr_disposition_operations', 'mes_ncr_escape_records',
    'mes_ncr_effectiveness_events', 'mes_ncr_disposition_packages'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION mes4b_capture_transaction_id()',
      'mes4b_' || table_name || '_capture_tx', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes4b_ncr_integrity_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  operation_traveler_id UUID;
  operation_revision_id UUID;
  operation_project_id UUID;
  traveler_identity_id UUID;
  actual_id TEXT;
BEGIN
  SELECT operation."traveler_instance_id", operation."revision_id", operation."project_id"
    INTO operation_traveler_id, operation_revision_id, operation_project_id
    FROM "mes_operation_instances" operation
   WHERE operation."organization_id" = NEW."organization_id"
     AND operation."project_id" = NEW."project_id"
     AND operation."mes_operation_instance_id" = NEW."source_operation_instance_id";
  IF operation_traveler_id IS NULL
     OR operation_traveler_id <> NEW."source_traveler_instance_id"
     OR operation_revision_id <> NEW."source_revision_id"
     OR operation_project_id <> NEW."project_id" THEN
    RAISE EXCEPTION 'MES4B NCR source operation, traveler, revision, and project must agree';
  END IF;

  SELECT instance."serialized_unit_identity_id"
    INTO traveler_identity_id
    FROM "traveler_instances" instance
   WHERE instance."organization_id" = NEW."organization_id"
     AND instance."project_id" = NEW."project_id"
     AND instance."traveler_instance_id" = NEW."source_traveler_instance_id";
  IF traveler_identity_id IS NULL OR traveler_identity_id <> NEW."source_identity_id" THEN
    RAISE EXCEPTION 'MES4B NCR source identity is not the serialized traveler identity';
  END IF;

  FOR actual_id IN SELECT jsonb_array_elements_text(NEW."source_actual_ids")
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM "mes_process_values" value
       WHERE value."organization_id" = NEW."organization_id"
         AND value."project_id" = NEW."project_id"
         AND value."operation_instance_id" = NEW."source_operation_instance_id"
         AND value."mes_process_value_id" = actual_id::uuid
    ) THEN
      RAISE EXCEPTION 'MES4B NCR source actual is not bound to the trigger operation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_ncr_integrity_guard
BEFORE INSERT ON "mes_ncrs"
FOR EACH ROW EXECUTE FUNCTION mes4b_ncr_integrity_guard();

CREATE FUNCTION mes4b_ncr_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
     - 'disposition' - 'acceptance_blocked' - 'genealogy_revision'
     - 'accepted_affected_items' - 'closure_work_item_id' - 'closure_waiver'
     - 'escaped' - 'updated_at' - 'closed_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
     - 'disposition' - 'acceptance_blocked' - 'genealogy_revision'
     - 'accepted_affected_items' - 'closure_work_item_id' - 'closure_waiver'
     - 'escaped' - 'updated_at' - 'closed_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'MES4B NCR source and snapshot fields are immutable';
  END IF;
  IF NOT (
    (OLD."state" = 'OPEN' AND NEW."state" IN ('CONTAINED', 'VOIDED')) OR
    (OLD."state" = 'CONTAINED' AND NEW."state" IN ('INVESTIGATING', 'VOIDED')) OR
    (OLD."state" = 'INVESTIGATING' AND NEW."state" IN ('DISPOSITIONED', 'VOIDED')) OR
    (OLD."state" = 'DISPOSITIONED' AND NEW."state" IN ('VERIFIED', 'VOIDED')) OR
    (OLD."state" = 'VERIFIED' AND NEW."state" IN ('CLOSED', 'VOIDED')) OR
    (OLD."state" = 'CLOSED' AND NEW."state" = 'REOPENED') OR
    (OLD."state" = 'REOPENED' AND NEW."state" IN ('CONTAINED', 'INVESTIGATING', 'VOIDED')) OR
    (OLD."state" = NEW."state")
  ) THEN
    RAISE EXCEPTION 'MES4B NCR transition % -> % is not allowed', OLD."state", NEW."state";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_ncr_projection_guard
BEFORE UPDATE ON "mes_ncrs"
FOR EACH ROW EXECUTE FUNCTION mes4b_ncr_projection_guard();

CREATE FUNCTION mes4b_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_object_type TEXT;
  expected_object_id UUID;
  row_actor UUID;
  row_session UUID;
  actor_from_event BOOLEAN := FALSE;
BEGIN
  IF TG_TABLE_NAME = 'mes_ncrs' THEN
    expected_object_type := 'MesNcr';
    expected_object_id := NEW."mes_ncr_id";
    IF TG_OP = 'INSERT' THEN
      expected_action := 'mes.ncr.raise';
      row_actor := NEW."created_by_person_id";
      row_session := NEW."created_by_session_id";
    ELSE
      expected_action := 'mes.ncr.transition';
      actor_from_event := TRUE;
    END IF;
  ELSIF TG_TABLE_NAME = 'mes_ncr_transitions' THEN
    expected_action := 'mes.ncr.transition'; expected_object_type := 'MesNcrTransition'; expected_object_id := NEW."mes_ncr_transition_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_containments' THEN
    expected_action := 'mes.ncr.containment'; expected_object_type := 'MesNcrContainment'; expected_object_id := NEW."mes_ncr_containment_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_genealogy_proposals' THEN
    expected_action := 'mes.ncr.scope'; expected_object_type := 'MesNcrGenealogyProposal'; expected_object_id := NEW."mes_ncr_genealogy_proposal_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_affected_scopes' THEN
    expected_action := 'mes.ncr.scope'; expected_object_type := 'MesNcrAffectedScope'; expected_object_id := NEW."mes_ncr_affected_scope_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_board_decisions' THEN
    expected_action := 'mes.ncr.decision'; expected_object_type := 'MesNcrBoardDecision'; expected_object_id := NEW."mes_ncr_board_decision_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_board_votes' THEN
    expected_action := 'mes.ncr.decision'; expected_object_type := 'MesNcrBoardVote'; expected_object_id := NEW."mes_ncr_board_vote_id"; row_actor := NEW."person_id"; row_session := NEW."session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_disposition_operations' THEN
    expected_action := 'mes.ncr.disposition_operation'; expected_object_type := 'MesNcrDispositionOperation'; expected_object_id := NEW."mes_ncr_disposition_operation_id"; row_actor := NEW."created_by_person_id"; row_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_escape_records' THEN
    expected_action := 'mes.ncr.escape'; expected_object_type := 'MesNcrEscapeRecord'; expected_object_id := NEW."mes_ncr_escape_record_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_effectiveness_events' THEN
    expected_action := 'mes.ncr.closure'; expected_object_type := 'MesNcrEffectivenessEvent'; expected_object_id := NEW."mes_ncr_effectiveness_event_id"; row_actor := NEW."actor_person_id"; row_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'mes_ncr_disposition_packages' THEN
    expected_action := 'mes.ncr.package.export'; expected_object_type := 'MesNcrDispositionPackage'; expected_object_id := NEW."mes_ncr_disposition_package_id"; row_actor := NEW."created_by_person_id"; row_session := NEW."created_by_session_id";
  ELSE
    RETURN NEW;
  END IF;

  IF actor_from_event THEN
    IF NOT EXISTS (
      SELECT 1 FROM "activity_events" event
       JOIN "auth_sessions" session
         ON session."organization_id" = event."organization_id"
        AND session."person_id" = event."actor_person_id"
        AND session."auth_session_id" = event."actor_session_id"
      WHERE event."organization_id" = NEW."organization_id"
        AND event."action" = expected_action
        AND event."object_type" = expected_object_type
        AND event."object_id" = expected_object_id
        AND event."actor_person_id" IS NOT NULL
        AND event."actor_session_id" IS NOT NULL
        AND event."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION 'MES4B NCR projection requires an authenticated ActivityEvent in the same transaction';
    END IF;
  ELSIF row_actor IS NULL OR row_session IS NULL OR NOT EXISTS (
    SELECT 1 FROM "activity_events" event
     JOIN "auth_sessions" session
       ON session."organization_id" = event."organization_id"
      AND session."person_id" = event."actor_person_id"
      AND session."auth_session_id" = event."actor_session_id"
    WHERE event."organization_id" = NEW."organization_id"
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

CREATE CONSTRAINT TRIGGER mes4b_ncrs_require_activity
AFTER INSERT OR UPDATE ON "mes_ncrs"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4b_require_activity_event();

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes_ncr_transitions', 'mes_ncr_containments',
    'mes_ncr_genealogy_proposals', 'mes_ncr_affected_scopes',
    'mes_ncr_board_decisions', 'mes_ncr_board_votes',
    'mes_ncr_disposition_operations', 'mes_ncr_escape_records',
    'mes_ncr_effectiveness_events', 'mes_ncr_disposition_packages'
  ]
  LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4b_require_activity_event()',
      'mes4b_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes4b_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES4B', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes_ncrs', 'mes_ncr_transitions', 'mes_ncr_containments',
    'mes_ncr_genealogy_proposals', 'mes_ncr_affected_scopes',
    'mes_ncr_board_decisions', 'mes_ncr_board_votes',
    'mes_ncr_disposition_operations', 'mes_ncr_escape_records',
    'mes_ncr_effectiveness_events', 'mes_ncr_disposition_packages'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes4b_reject_immutable_mutation()',
      'mes4b_' || table_name || '_no_delete', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes4b_reject_immutable_mutation()',
      'mes4b_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes_ncr_transitions', 'mes_ncr_containments',
    'mes_ncr_genealogy_proposals', 'mes_ncr_affected_scopes',
    'mes_ncr_board_decisions', 'mes_ncr_board_votes',
    'mes_ncr_disposition_operations', 'mes_ncr_escape_records',
    'mes_ncr_effectiveness_events', 'mes_ncr_disposition_packages'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mes4b_reject_immutable_mutation()',
      'mes4b_' || table_name || '_no_update', table_name
    );
  END LOOP;
END;
$$;
