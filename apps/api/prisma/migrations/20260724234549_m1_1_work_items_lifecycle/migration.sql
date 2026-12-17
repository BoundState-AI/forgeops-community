-- CreateEnum
CREATE TYPE "work_item_type" AS ENUM ('TASK', 'ACTION', 'INVESTIGATION', 'ENGINEERING_CHANGE', 'REVIEW', 'APPROVAL', 'TEST_ACTIVITY', 'PROCUREMENT_REQUEST', 'DOCUMENT_REVISION', 'MAINTENANCE_ACTION', 'CORRECTIVE_ACTION', 'DECISION_REQUEST', 'RISK_REDUCTION_ACTIVITY');

-- CreateEnum
CREATE TYPE "work_item_state" AS ENUM ('DRAFT', 'SUBMITTED', 'TRIAGED', 'APPROVED', 'PLANNED', 'READY', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'COMPLETE', 'VERIFIED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "priority_class" AS ENUM ('P0', 'P1', 'P2', 'P3', 'P4', 'P5');

-- CreateEnum
CREATE TYPE "work_item_party_role" AS ENUM ('CONTRIBUTOR', 'REVIEWER');

-- CreateEnum
CREATE TYPE "blocker_escalation_state" AS ENUM ('NONE', 'NOTIFIED', 'ESCALATED', 'MANAGEMENT_REVIEW');

-- CreateEnum
CREATE TYPE "work_item_attachment_kind" AS ENUM ('LINK', 'OBJECT');

-- CreateEnum
CREATE TYPE "idempotency_status" AS ENUM ('IN_FLIGHT', 'COMPLETED');

-- CreateTable
CREATE TABLE "work_item_sequences" (
    "organization_id" UUID NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "work_item_sequences_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "work_items" (
    "work_item_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "display_id" VARCHAR(24) NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "type" "work_item_type" NOT NULL,
    "state" "work_item_state" NOT NULL DEFAULT 'DRAFT',
    "priority" "priority_class",
    "project_id" UUID NOT NULL,
    "requester_person_id" UUID NOT NULL,
    "approver_person_id" UUID,
    "accountable_owner_person_id" UUID,
    "executor_person_id" UUID,
    "requested_date" TIMESTAMPTZ(6) NOT NULL,
    "target_date" TIMESTAMPTZ(6),
    "next_action" VARCHAR(500),
    "acceptance_criteria" TEXT,
    "security_classification" VARCHAR(120) NOT NULL DEFAULT 'UNCONTROLLED',
    "estimated_effort_hours" DECIMAL(10,2),
    "remaining_effort_hours" DECIMAL(10,2),
    "planned_start" TIMESTAMPTZ(6),
    "planned_finish" TIMESTAMPTZ(6),
    "actual_start" TIMESTAMPTZ(6),
    "actual_finish" TIMESTAMPTZ(6),
    "risk_level" VARCHAR(60),
    "confidence" VARCHAR(60),
    "cost_estimate" DECIMAL(14,2),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "location" VARCHAR(200),
    "required_skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "external_reference" VARCHAR(200),
    "state_before_block" "work_item_state",
    "blocker_description" VARCHAR(2000),
    "blocker_owner_person_id" UUID,
    "date_blocked" TIMESTAMPTZ(6),
    "expected_resolution_date" TIMESTAMPTZ(6),
    "blocker_impact" VARCHAR(2000),
    "escalation_state" "blocker_escalation_state",
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "work_items_pkey" PRIMARY KEY ("work_item_id")
);

-- CreateTable
CREATE TABLE "work_item_parties" (
    "work_item_party_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "role" "work_item_party_role" NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by_person_id" UUID,

    CONSTRAINT "work_item_parties_pkey" PRIMARY KEY ("work_item_party_id")
);

-- CreateTable
CREATE TABLE "work_item_transitions" (
    "work_item_transition_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "from_state" "work_item_state" NOT NULL,
    "to_state" "work_item_state" NOT NULL,
    "actor_person_id" UUID NOT NULL,
    "contract_version" VARCHAR(20) NOT NULL,
    "rationale" VARCHAR(2000),
    "reason_code" VARCHAR(60),
    "state_before_block" "work_item_state",
    "correlation_id" VARCHAR(64) NOT NULL,
    "work_item_version" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_item_transitions_pkey" PRIMARY KEY ("work_item_transition_id")
);

-- CreateTable
CREATE TABLE "work_item_comments" (
    "work_item_comment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "author_person_id" UUID NOT NULL,
    "body" VARCHAR(10000) NOT NULL,
    "edited_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "work_item_comments_pkey" PRIMARY KEY ("work_item_comment_id")
);

-- CreateTable
CREATE TABLE "work_item_attachments" (
    "work_item_attachment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "kind" "work_item_attachment_kind" NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "uri" VARCHAR(2048),
    "storage_key" VARCHAR(512),
    "content_hash" CHAR(64),
    "content_type" VARCHAR(200),
    "byte_size" BIGINT,
    "uploaded_by_person_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_item_attachments_pkey" PRIMARY KEY ("work_item_attachment_id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "idempotency_record_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "scope" VARCHAR(120) NOT NULL,
    "key" VARCHAR(200) NOT NULL,
    "request_fingerprint" CHAR(64) NOT NULL,
    "status" "idempotency_status" NOT NULL DEFAULT 'IN_FLIGHT',
    "result_ref" UUID,
    "result_state" VARCHAR(60),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("idempotency_record_id")
);

-- CreateIndex
CREATE INDEX "work_items_organization_id_state_idx" ON "work_items"("organization_id", "state");

-- CreateIndex
CREATE INDEX "work_items_organization_id_project_id_state_idx" ON "work_items"("organization_id", "project_id", "state");

-- CreateIndex
CREATE INDEX "work_items_organization_id_accountable_owner_person_id_stat_idx" ON "work_items"("organization_id", "accountable_owner_person_id", "state");

-- CreateIndex
CREATE INDEX "work_items_organization_id_requester_person_id_idx" ON "work_items"("organization_id", "requester_person_id");

-- CreateIndex
CREATE INDEX "work_items_organization_id_target_date_idx" ON "work_items"("organization_id", "target_date");

-- CreateIndex
CREATE UNIQUE INDEX "work_items_organization_id_display_id_key" ON "work_items"("organization_id", "display_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_items_organization_id_sequence_number_key" ON "work_items"("organization_id", "sequence_number");

-- CreateIndex
CREATE INDEX "work_item_parties_organization_id_person_id_role_idx" ON "work_item_parties"("organization_id", "person_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "work_item_parties_organization_id_work_item_id_person_id_ro_key" ON "work_item_parties"("organization_id", "work_item_id", "person_id", "role");

-- CreateIndex
CREATE INDEX "work_item_transitions_organization_id_work_item_id_occurred_idx" ON "work_item_transitions"("organization_id", "work_item_id", "occurred_at");

-- CreateIndex
CREATE INDEX "work_item_comments_organization_id_work_item_id_created_at_idx" ON "work_item_comments"("organization_id", "work_item_id", "created_at");

-- CreateIndex
CREATE INDEX "work_item_attachments_organization_id_work_item_id_created__idx" ON "work_item_attachments"("organization_id", "work_item_id", "created_at");

-- CreateIndex
CREATE INDEX "idempotency_records_organization_id_created_at_idx" ON "idempotency_records"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_organization_id_scope_key_key" ON "idempotency_records"("organization_id", "scope", "key");

-- AddForeignKey
ALTER TABLE "work_item_sequences" ADD CONSTRAINT "work_item_sequences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("project_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_requester_person_id_fkey" FOREIGN KEY ("requester_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_approver_person_id_fkey" FOREIGN KEY ("approver_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_accountable_owner_person_id_fkey" FOREIGN KEY ("accountable_owner_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_executor_person_id_fkey" FOREIGN KEY ("executor_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_blocker_owner_person_id_fkey" FOREIGN KEY ("blocker_owner_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_parties" ADD CONSTRAINT "work_item_parties_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("work_item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_parties" ADD CONSTRAINT "work_item_parties_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_transitions" ADD CONSTRAINT "work_item_transitions_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("work_item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_transitions" ADD CONSTRAINT "work_item_transitions_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_comments" ADD CONSTRAINT "work_item_comments_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("work_item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_comments" ADD CONSTRAINT "work_item_comments_author_person_id_fkey" FOREIGN KEY ("author_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_attachments" ADD CONSTRAINT "work_item_attachments_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("work_item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_attachments" ADD CONSTRAINT "work_item_attachments_uploaded_by_person_id_fkey" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- §7.13: "guards are enforced server-side at the command/API layer, not only
-- in the user interface, so that direct API calls, integrations, and generic
-- record edits cannot bypass core lifecycle semantics". These CHECK
-- constraints are the storage-level backstop behind the transition contract:
-- even a direct SQL edit cannot produce a blocked work item without the six
-- §7.8 fields, nor a non-blocked item still carrying blocker state.
ALTER TABLE "work_items"
    ADD CONSTRAINT "work_items_blocked_fields_present" CHECK (
        ("state" <> 'BLOCKED')
        OR (
            "state_before_block" IS NOT NULL
            AND "blocker_description" IS NOT NULL
            AND "blocker_owner_person_id" IS NOT NULL
            AND "date_blocked" IS NOT NULL
            AND "expected_resolution_date" IS NOT NULL
            AND "blocker_impact" IS NOT NULL
            AND "escalation_state" IS NOT NULL
        )
    );

ALTER TABLE "work_items"
    ADD CONSTRAINT "work_items_unblocked_fields_absent" CHECK (
        ("state" = 'BLOCKED')
        OR (
            "state_before_block" IS NULL
            AND "blocker_description" IS NULL
            AND "blocker_owner_person_id" IS NULL
            AND "date_blocked" IS NULL
            AND "expected_resolution_date" IS NULL
            AND "blocker_impact" IS NULL
            AND "escalation_state" IS NULL
        )
    );

-- §23.2 optimistic concurrency: the version is monotonic and never resets.
ALTER TABLE "work_items"
    ADD CONSTRAINT "work_items_version_positive" CHECK ("version" >= 1);

-- A blocked item may never name itself as the state it was blocked in.
ALTER TABLE "work_items"
    ADD CONSTRAINT "work_items_state_before_block_distinct" CHECK (
        "state_before_block" IS NULL OR "state_before_block" <> 'BLOCKED'
    );

-- §8 attachment integrity: a link carries a uri, an object carries a key.
ALTER TABLE "work_item_attachments"
    ADD CONSTRAINT "work_item_attachments_target_present" CHECK (
        ("kind" = 'LINK' AND "uri" IS NOT NULL)
        OR ("kind" = 'OBJECT' AND "storage_key" IS NOT NULL)
    );

-- A transition never records a no-op.
ALTER TABLE "work_item_transitions"
    ADD CONSTRAINT "work_item_transitions_state_changes" CHECK ("from_state" <> "to_state");
