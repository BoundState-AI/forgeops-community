-- MES1 supplier quality admission (SUP-01..05 + quality receiving spine).
-- Quality-only; erp_inventory_mutation is always FALSE. Soft optional FKs for
-- feedstock/traveler/operation columns mirror MES5.

CREATE TYPE "mes1_supplier_state" AS ENUM (
  'CANDIDATE', 'APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'
);
CREATE TYPE "mes1_scope_state" AS ENUM (
  'DRAFT', 'ACTIVE', 'EXPIRED', 'REVOKED', 'SUPERSEDED'
);
CREATE TYPE "mes1_po_sync_status" AS ENUM (
  'CURRENT', 'STALE', 'CONTRADICTED', 'UNRESOLVED', 'RESOLVED'
);
CREATE TYPE "mes1_receipt_state" AS ENUM (
  'DRAFT', 'RECEIVED', 'UNDER_REVIEW', 'HOLD', 'QUARANTINED',
  'RELEASED', 'REJECTED', 'RETURNED'
);
CREATE TYPE "mes1_certificate_review_state" AS ENUM (
  'SUBMITTED', 'IN_REVIEW', 'ACCEPTED', 'REJECTED', 'WAIVED_WITH_AUTHORITY'
);
CREATE TYPE "mes1_inspection_disposition" AS ENUM (
  'PLANNED', 'IN_PROGRESS', 'PASS', 'FAIL', 'INCOMPLETE'
);
CREATE TYPE "mes1_hold_kind" AS ENUM ('RECORD_HOLD', 'PHYSICAL_QUARANTINE');
CREATE TYPE "mes1_hold_action" AS ENUM ('PLACE', 'RELEASE');
CREATE TYPE "mes1_hold_state" AS ENUM ('OPEN', 'RELEASED');
CREATE TYPE "mes1_release_disposition" AS ENUM (
  'AUTHORIZED_RELEASE', 'AUTHORIZED_REJECT', 'AUTHORIZED_RETURN'
);
CREATE TYPE "mes1_commodity" AS ENUM ('POWDER_FEEDSTOCK', 'WIRE_FEEDSTOCK', 'HARDWARE');
CREATE TYPE "mes1_process_family" AS ENUM ('COLD_SPRAY', 'MACHINING', 'INSPECTION', 'ASSEMBLY');
CREATE TYPE "mes1_certificate_type" AS ENUM ('COC', 'COA', 'OTHER');
CREATE TYPE "mes1_evidence_link_kind" AS ENUM (
  'EVIDENCE_RECORD', 'RELATIONSHIP', 'DOCUMENT_REVISION'
);

CREATE TABLE "mes1_suppliers" (
  "mes1_supplier_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "legal_name" VARCHAR(160) NOT NULL,
  "site_name" VARCHAR(160) NOT NULL,
  "state" "mes1_supplier_state" NOT NULL,
  "marking_json" JSONB NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_suppliers_pkey" PRIMARY KEY ("mes1_supplier_id"),
  CONSTRAINT "mes1_suppliers_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("legal_name")) > 0
    AND length(trim("site_name")) > 0
    AND "version" > 0
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "mes1_suppliers_marking_check" CHECK (jsonb_typeof("marking_json") = 'object')
);

CREATE UNIQUE INDEX "mes1_suppliers_org_id_key"
  ON "mes1_suppliers" ("organization_id", "mes1_supplier_id");
CREATE UNIQUE INDEX "mes1_suppliers_display_key"
  ON "mes1_suppliers" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_suppliers_idempotency_key"
  ON "mes1_suppliers" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_suppliers_state_idx"
  ON "mes1_suppliers" ("organization_id", "project_id", "state");

ALTER TABLE "mes1_suppliers"
  ADD CONSTRAINT "mes1_suppliers_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_suppliers"
  ADD CONSTRAINT "mes1_suppliers_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_suppliers"
  ADD CONSTRAINT "mes1_suppliers_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_suppliers"
  ADD CONSTRAINT "mes1_suppliers_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_supplier_scopes" (
  "mes1_supplier_scope_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "commodity" "mes1_commodity" NOT NULL,
  "process_family" "mes1_process_family" NOT NULL,
  "state" "mes1_scope_state" NOT NULL,
  "conditions" VARCHAR(2000),
  "effective_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "authority" VARCHAR(500) NOT NULL,
  "evidence_record_id" UUID,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_supplier_scopes_pkey" PRIMARY KEY ("mes1_supplier_scope_id"),
  CONSTRAINT "mes1_supplier_scopes_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("authority")) > 0
    AND ("conditions" IS NULL OR length(trim("conditions")) > 0)
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes1_supplier_scopes_org_id_key"
  ON "mes1_supplier_scopes" ("organization_id", "mes1_supplier_scope_id");
CREATE UNIQUE INDEX "mes1_supplier_scopes_display_key"
  ON "mes1_supplier_scopes" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_supplier_scopes_idempotency_key"
  ON "mes1_supplier_scopes" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_supplier_scopes_lookup_idx"
  ON "mes1_supplier_scopes" ("organization_id", "project_id", "supplier_id", "commodity", "process_family");

ALTER TABLE "mes1_supplier_scopes"
  ADD CONSTRAINT "mes1_supplier_scopes_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_scopes"
  ADD CONSTRAINT "mes1_supplier_scopes_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_scopes"
  ADD CONSTRAINT "mes1_supplier_scopes_supplier_fkey"
  FOREIGN KEY ("organization_id", "supplier_id")
  REFERENCES "mes1_suppliers" ("organization_id", "mes1_supplier_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_scopes"
  ADD CONSTRAINT "mes1_supplier_scopes_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_scopes"
  ADD CONSTRAINT "mes1_supplier_scopes_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_supplier_transitions" (
  "mes1_supplier_transition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "from_state" "mes1_supplier_state" NOT NULL,
  "to_state" "mes1_supplier_state" NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "authority" VARCHAR(500) NOT NULL,
  "evidence_digest_sha256" CHAR(64),
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_supplier_transitions_pkey" PRIMARY KEY ("mes1_supplier_transition_id"),
  CONSTRAINT "mes1_supplier_transitions_text_check" CHECK (
    length(trim("rationale")) > 0
    AND length(trim("authority")) > 0
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
    AND ("evidence_digest_sha256" IS NULL OR "evidence_digest_sha256" ~ '^[0-9a-f]{64}$')
  )
);

CREATE UNIQUE INDEX "mes1_supplier_transitions_org_id_key"
  ON "mes1_supplier_transitions" ("organization_id", "mes1_supplier_transition_id");
CREATE UNIQUE INDEX "mes1_supplier_transitions_idempotency_key"
  ON "mes1_supplier_transitions" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_supplier_transitions_supplier_idx"
  ON "mes1_supplier_transitions" ("organization_id", "project_id", "supplier_id", "created_at");

ALTER TABLE "mes1_supplier_transitions"
  ADD CONSTRAINT "mes1_supplier_transitions_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_transitions"
  ADD CONSTRAINT "mes1_supplier_transitions_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_transitions"
  ADD CONSTRAINT "mes1_supplier_transitions_supplier_fkey"
  FOREIGN KEY ("organization_id", "supplier_id")
  REFERENCES "mes1_suppliers" ("organization_id", "mes1_supplier_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_transitions"
  ADD CONSTRAINT "mes1_supplier_transitions_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_supplier_transitions"
  ADD CONSTRAINT "mes1_supplier_transitions_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_quality_po_refs" (
  "mes1_quality_po_ref_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "source_system" VARCHAR(80) NOT NULL,
  "external_po_id" VARCHAR(120) NOT NULL,
  "external_revision" VARCHAR(40) NOT NULL,
  "supplier_id" UUID NOT NULL,
  "commodity" "mes1_commodity" NOT NULL,
  "process_family" "mes1_process_family" NOT NULL,
  "sync_status" "mes1_po_sync_status" NOT NULL,
  "observed_at" TIMESTAMPTZ(6) NOT NULL,
  "observation_digest_sha256" CHAR(64) NOT NULL,
  "adapter_contract_version" VARCHAR(80) NOT NULL,
  "marking_json" JSONB NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "erp_inventory_mutation" BOOLEAN NOT NULL DEFAULT FALSE,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_quality_po_refs_pkey" PRIMARY KEY ("mes1_quality_po_ref_id"),
  CONSTRAINT "mes1_quality_po_refs_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("source_system")) > 0
    AND length(trim("external_po_id")) > 0
    AND length(trim("external_revision")) > 0
    AND length(trim("adapter_contract_version")) > 0
    AND "observation_digest_sha256" ~ '^[0-9a-f]{64}$'
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
    AND "erp_inventory_mutation" = FALSE
  )
);

CREATE UNIQUE INDEX "mes1_quality_po_refs_org_id_key"
  ON "mes1_quality_po_refs" ("organization_id", "mes1_quality_po_ref_id");
CREATE UNIQUE INDEX "mes1_quality_po_refs_display_key"
  ON "mes1_quality_po_refs" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_quality_po_refs_idempotency_key"
  ON "mes1_quality_po_refs" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_quality_po_refs_supplier_idx"
  ON "mes1_quality_po_refs" ("organization_id", "project_id", "supplier_id", "observed_at");

ALTER TABLE "mes1_quality_po_refs"
  ADD CONSTRAINT "mes1_quality_po_refs_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_po_refs"
  ADD CONSTRAINT "mes1_quality_po_refs_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_po_refs"
  ADD CONSTRAINT "mes1_quality_po_refs_supplier_fkey"
  FOREIGN KEY ("organization_id", "supplier_id")
  REFERENCES "mes1_suppliers" ("organization_id", "mes1_supplier_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_po_refs"
  ADD CONSTRAINT "mes1_quality_po_refs_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_po_refs"
  ADD CONSTRAINT "mes1_quality_po_refs_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_quality_receipts" (
  "mes1_quality_receipt_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "supplier_id" UUID NOT NULL,
  "scope_id" UUID NOT NULL,
  "purchase_order_ref_id" UUID,
  "feedstock_lot_id" UUID,
  "feedstock_container_id" UUID,
  "traveler_instance_id" UUID,
  "operation_instance_id" UUID,
  "commodity" "mes1_commodity" NOT NULL,
  "process_family" "mes1_process_family" NOT NULL,
  "state" "mes1_receipt_state" NOT NULL,
  "received_quantity" NUMERIC(20,6) NOT NULL,
  "quantity_unit" VARCHAR(20) NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL,
  "record_hold_state" "mes1_hold_state" NOT NULL DEFAULT 'RELEASED',
  "physical_quarantine_state" "mes1_hold_state" NOT NULL DEFAULT 'RELEASED',
  "certificate_review_state" "mes1_certificate_review_state",
  "inspection_disposition" "mes1_inspection_disposition",
  "marking_json" JSONB NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "erp_inventory_mutation" BOOLEAN NOT NULL DEFAULT FALSE,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_quality_receipts_pkey" PRIMARY KEY ("mes1_quality_receipt_id"),
  CONSTRAINT "mes1_quality_receipts_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("quantity_unit")) > 0
    AND "received_quantity" > 0
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
    AND "erp_inventory_mutation" = FALSE
  )
);

CREATE UNIQUE INDEX "mes1_quality_receipts_org_id_key"
  ON "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id");
CREATE UNIQUE INDEX "mes1_quality_receipts_display_key"
  ON "mes1_quality_receipts" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_quality_receipts_idempotency_key"
  ON "mes1_quality_receipts" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_quality_receipts_state_idx"
  ON "mes1_quality_receipts" ("organization_id", "project_id", "state");
CREATE INDEX "mes1_quality_receipts_lot_idx"
  ON "mes1_quality_receipts" ("organization_id", "feedstock_lot_id");

ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_supplier_fkey"
  FOREIGN KEY ("organization_id", "supplier_id")
  REFERENCES "mes1_suppliers" ("organization_id", "mes1_supplier_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_scope_fkey"
  FOREIGN KEY ("organization_id", "scope_id")
  REFERENCES "mes1_supplier_scopes" ("organization_id", "mes1_supplier_scope_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_po_fkey"
  FOREIGN KEY ("organization_id", "purchase_order_ref_id")
  REFERENCES "mes1_quality_po_refs" ("organization_id", "mes1_quality_po_ref_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_lot_fkey"
  FOREIGN KEY ("organization_id", "feedstock_lot_id")
  REFERENCES "feedstock_lots" ("organization_id", "feedstock_lot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_container_fkey"
  FOREIGN KEY ("organization_id", "feedstock_container_id")
  REFERENCES "feedstock_containers" ("organization_id", "feedstock_container_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_instance_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_operation_fkey"
  FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
  REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_quality_receipts"
  ADD CONSTRAINT "mes1_quality_receipts_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_certificate_reviews" (
  "mes1_certificate_review_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "certificate_type" "mes1_certificate_type" NOT NULL,
  "state" "mes1_certificate_review_state" NOT NULL,
  "evidence_record_id" UUID,
  "document_revision_id" UUID,
  "evidence_digest_sha256" CHAR(64) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "authority" VARCHAR(500),
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_certificate_reviews_pkey" PRIMARY KEY ("mes1_certificate_review_id"),
  CONSTRAINT "mes1_certificate_reviews_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("rationale")) > 0
    AND ("authority" IS NULL OR length(trim("authority")) > 0)
    AND "evidence_digest_sha256" ~ '^[0-9a-f]{64}$'
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes1_certificate_reviews_org_id_key"
  ON "mes1_certificate_reviews" ("organization_id", "mes1_certificate_review_id");
CREATE UNIQUE INDEX "mes1_certificate_reviews_display_key"
  ON "mes1_certificate_reviews" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_certificate_reviews_idempotency_key"
  ON "mes1_certificate_reviews" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_certificate_reviews_receipt_idx"
  ON "mes1_certificate_reviews" ("organization_id", "project_id", "receipt_id", "created_at");

ALTER TABLE "mes1_certificate_reviews"
  ADD CONSTRAINT "mes1_certificate_reviews_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_certificate_reviews"
  ADD CONSTRAINT "mes1_certificate_reviews_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_certificate_reviews"
  ADD CONSTRAINT "mes1_certificate_reviews_receipt_fkey"
  FOREIGN KEY ("organization_id", "receipt_id")
  REFERENCES "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_certificate_reviews"
  ADD CONSTRAINT "mes1_certificate_reviews_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_certificate_reviews"
  ADD CONSTRAINT "mes1_certificate_reviews_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_incoming_inspections" (
  "mes1_incoming_inspection_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "disposition" "mes1_inspection_disposition" NOT NULL,
  "method_id" VARCHAR(120),
  "instrument_id" VARCHAR(120),
  "evidence_record_id" UUID,
  "evidence_digest_sha256" CHAR(64),
  "results_summary" VARCHAR(2000) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_incoming_inspections_pkey" PRIMARY KEY ("mes1_incoming_inspection_id"),
  CONSTRAINT "mes1_incoming_inspections_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("results_summary")) > 0
    AND ("method_id" IS NULL OR length(trim("method_id")) > 0)
    AND ("instrument_id" IS NULL OR length(trim("instrument_id")) > 0)
    AND ("evidence_digest_sha256" IS NULL OR "evidence_digest_sha256" ~ '^[0-9a-f]{64}$')
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes1_incoming_inspections_org_id_key"
  ON "mes1_incoming_inspections" ("organization_id", "mes1_incoming_inspection_id");
CREATE UNIQUE INDEX "mes1_incoming_inspections_display_key"
  ON "mes1_incoming_inspections" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_incoming_inspections_idempotency_key"
  ON "mes1_incoming_inspections" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_incoming_inspections_receipt_idx"
  ON "mes1_incoming_inspections" ("organization_id", "project_id", "receipt_id", "created_at");

ALTER TABLE "mes1_incoming_inspections"
  ADD CONSTRAINT "mes1_incoming_inspections_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_incoming_inspections"
  ADD CONSTRAINT "mes1_incoming_inspections_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_incoming_inspections"
  ADD CONSTRAINT "mes1_incoming_inspections_receipt_fkey"
  FOREIGN KEY ("organization_id", "receipt_id")
  REFERENCES "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_incoming_inspections"
  ADD CONSTRAINT "mes1_incoming_inspections_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_incoming_inspections"
  ADD CONSTRAINT "mes1_incoming_inspections_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_receipt_holds" (
  "mes1_receipt_hold_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "hold_kind" "mes1_hold_kind" NOT NULL,
  "action" "mes1_hold_action" NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_receipt_holds_pkey" PRIMARY KEY ("mes1_receipt_hold_id"),
  CONSTRAINT "mes1_receipt_holds_text_check" CHECK (
    length(trim("rationale")) > 0
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes1_receipt_holds_org_id_key"
  ON "mes1_receipt_holds" ("organization_id", "mes1_receipt_hold_id");
CREATE UNIQUE INDEX "mes1_receipt_holds_idempotency_key"
  ON "mes1_receipt_holds" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_receipt_holds_receipt_idx"
  ON "mes1_receipt_holds" ("organization_id", "project_id", "receipt_id", "hold_kind", "created_at");

ALTER TABLE "mes1_receipt_holds"
  ADD CONSTRAINT "mes1_receipt_holds_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_holds"
  ADD CONSTRAINT "mes1_receipt_holds_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_holds"
  ADD CONSTRAINT "mes1_receipt_holds_receipt_fkey"
  FOREIGN KEY ("organization_id", "receipt_id")
  REFERENCES "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_holds"
  ADD CONSTRAINT "mes1_receipt_holds_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_holds"
  ADD CONSTRAINT "mes1_receipt_holds_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_material_releases" (
  "mes1_material_release_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "disposition" "mes1_release_disposition" NOT NULL,
  "approval_snapshot" JSONB NOT NULL,
  "approval_snapshot_sha256" CHAR(64) NOT NULL,
  "authority" VARCHAR(500) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_material_releases_pkey" PRIMARY KEY ("mes1_material_release_id"),
  CONSTRAINT "mes1_material_releases_text_check" CHECK (
    length(trim("display_id")) > 0
    AND length(trim("authority")) > 0
    AND length(trim("rationale")) > 0
    AND jsonb_typeof("approval_snapshot") = 'object'
    AND "approval_snapshot_sha256" ~ '^[0-9a-f]{64}$'
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes1_material_releases_org_id_key"
  ON "mes1_material_releases" ("organization_id", "mes1_material_release_id");
CREATE UNIQUE INDEX "mes1_material_releases_receipt_key"
  ON "mes1_material_releases" ("organization_id", "receipt_id");
CREATE UNIQUE INDEX "mes1_material_releases_display_key"
  ON "mes1_material_releases" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes1_material_releases_idempotency_key"
  ON "mes1_material_releases" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_material_releases_scope_idx"
  ON "mes1_material_releases" ("organization_id", "project_id", "created_at");

ALTER TABLE "mes1_material_releases"
  ADD CONSTRAINT "mes1_material_releases_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_material_releases"
  ADD CONSTRAINT "mes1_material_releases_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_material_releases"
  ADD CONSTRAINT "mes1_material_releases_receipt_fkey"
  FOREIGN KEY ("organization_id", "receipt_id")
  REFERENCES "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_material_releases"
  ADD CONSTRAINT "mes1_material_releases_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_material_releases"
  ADD CONSTRAINT "mes1_material_releases_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes1_receipt_evidence_links" (
  "mes1_receipt_evidence_link_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "link_kind" "mes1_evidence_link_kind" NOT NULL,
  "evidence_record_id" UUID,
  "relationship_id" UUID,
  "document_revision_id" UUID,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes1_receipt_evidence_links_pkey" PRIMARY KEY ("mes1_receipt_evidence_link_id"),
  CONSTRAINT "mes1_receipt_evidence_links_shape_check" CHECK (
    "request_fingerprint" ~ '^[0-9a-f]{64}$'
    AND (
      ("link_kind" = 'EVIDENCE_RECORD' AND "evidence_record_id" IS NOT NULL
        AND "relationship_id" IS NULL AND "document_revision_id" IS NULL)
      OR ("link_kind" = 'RELATIONSHIP' AND "relationship_id" IS NOT NULL
        AND "evidence_record_id" IS NULL AND "document_revision_id" IS NULL)
      OR ("link_kind" = 'DOCUMENT_REVISION' AND "document_revision_id" IS NOT NULL
        AND "evidence_record_id" IS NULL AND "relationship_id" IS NULL)
    )
  )
);

CREATE UNIQUE INDEX "mes1_receipt_evidence_links_org_id_key"
  ON "mes1_receipt_evidence_links" ("organization_id", "mes1_receipt_evidence_link_id");
CREATE UNIQUE INDEX "mes1_receipt_evidence_links_idempotency_key"
  ON "mes1_receipt_evidence_links" ("organization_id", "idempotency_key");
CREATE INDEX "mes1_receipt_evidence_links_receipt_idx"
  ON "mes1_receipt_evidence_links" ("organization_id", "project_id", "receipt_id", "created_at");

ALTER TABLE "mes1_receipt_evidence_links"
  ADD CONSTRAINT "mes1_receipt_evidence_links_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_evidence_links"
  ADD CONSTRAINT "mes1_receipt_evidence_links_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_evidence_links"
  ADD CONSTRAINT "mes1_receipt_evidence_links_receipt_fkey"
  FOREIGN KEY ("organization_id", "receipt_id")
  REFERENCES "mes1_quality_receipts" ("organization_id", "mes1_quality_receipt_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_evidence_links"
  ADD CONSTRAINT "mes1_receipt_evidence_links_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes1_receipt_evidence_links"
  ADD CONSTRAINT "mes1_receipt_evidence_links_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION mes1_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

-- A feedstock lot becomes MES1-controlled as soon as it has a quality receipt.
-- MES5 registration of that lot must then fail closed until an immutable,
-- authorized release exists. This trigger protects the same boundary from
-- direct SQL, while legacy lots without a MES1 receipt remain compatible.
CREATE FUNCTION mes1_guard_mes5_lot_registration()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."feedstock_lot_id" IS NOT NULL
     AND NEW."issued_quantity" > 0
     AND EXISTS (
       SELECT 1
       FROM "mes1_quality_receipts" receipt
       WHERE receipt."organization_id" = NEW."organization_id"
         AND receipt."feedstock_lot_id" = NEW."feedstock_lot_id"
     )
     AND NOT EXISTS (
       SELECT 1
       FROM "mes1_quality_receipts" receipt
       JOIN "mes1_material_releases" release
         ON release."organization_id" = receipt."organization_id"
        AND release."receipt_id" = receipt."mes1_quality_receipt_id"
       WHERE receipt."organization_id" = NEW."organization_id"
         AND receipt."feedstock_lot_id" = NEW."feedstock_lot_id"
         AND receipt."state" = 'RELEASED'
         AND receipt."marking_known" = TRUE
         AND release."disposition" = 'AUTHORIZED_RELEASE'
     ) THEN
    RAISE EXCEPTION 'MES1-controlled feedstock lot requires authorized release before MES5 registration';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes1_mes5_lot_registration_guard
BEFORE INSERT OR UPDATE OF "feedstock_lot_id", "issued_quantity"
ON "mes5_genealogy_identities"
FOR EACH ROW EXECUTE FUNCTION mes1_guard_mes5_lot_registration();

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes1_suppliers', 'mes1_supplier_scopes', 'mes1_supplier_transitions',
    'mes1_quality_po_refs', 'mes1_quality_receipts', 'mes1_certificate_reviews',
    'mes1_incoming_inspections', 'mes1_receipt_holds', 'mes1_material_releases',
    'mes1_receipt_evidence_links'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mes1_capture_transaction_id()',
      'mes1_' || table_name || '_capture_tx', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes1_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% cannot be deleted', TG_TABLE_NAME;
  END IF;
  IF current_setting('forgeops.mes1_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION '% projection can only be changed by the controlled MES1 service', TG_TABLE_NAME;
  END IF;
  IF TG_TABLE_NAME = 'mes1_suppliers' THEN
    IF to_jsonb(NEW) - 'state' - 'version' - 'updated_at' - 'transaction_id'
       <> to_jsonb(OLD) - 'state' - 'version' - 'updated_at' - 'transaction_id' THEN
      RAISE EXCEPTION 'MES1 supplier source fields are immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'mes1_quality_receipts' THEN
    IF to_jsonb(NEW) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
       - 'certificate_review_state' - 'inspection_disposition'
       - 'feedstock_lot_id' - 'feedstock_container_id'
       - 'traveler_instance_id' - 'operation_instance_id'
       - 'updated_at' - 'transaction_id'
       <> to_jsonb(OLD) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
       - 'certificate_review_state' - 'inspection_disposition'
       - 'feedstock_lot_id' - 'feedstock_container_id'
       - 'traveler_instance_id' - 'operation_instance_id'
       - 'updated_at' - 'transaction_id' THEN
      RAISE EXCEPTION 'MES1 receipt source fields are immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes1_suppliers_projection_guard
BEFORE UPDATE OR DELETE ON "mes1_suppliers"
FOR EACH ROW EXECUTE FUNCTION mes1_projection_guard();

CREATE TRIGGER mes1_quality_receipts_projection_guard
BEFORE UPDATE OR DELETE ON "mes1_quality_receipts"
FOR EACH ROW EXECUTE FUNCTION mes1_projection_guard();

CREATE FUNCTION mes1_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES1', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes1_supplier_scopes', 'mes1_supplier_transitions',
    'mes1_quality_po_refs', 'mes1_certificate_reviews',
    'mes1_incoming_inspections', 'mes1_receipt_holds',
    'mes1_material_releases', 'mes1_receipt_evidence_links'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes1_reject_immutable_mutation()',
      'mes1_' || table_name || '_immutable', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes1_reject_immutable_mutation()',
      'mes1_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

CREATE TRIGGER mes1_suppliers_no_truncate
BEFORE TRUNCATE ON "mes1_suppliers"
FOR EACH STATEMENT EXECUTE FUNCTION mes1_reject_immutable_mutation();

CREATE TRIGGER mes1_quality_receipts_no_truncate
BEFORE TRUNCATE ON "mes1_quality_receipts"
FOR EACH STATEMENT EXECUTE FUNCTION mes1_reject_immutable_mutation();

CREATE FUNCTION mes1_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_type TEXT;
  expected_id UUID;
  row_actor UUID;
  row_session UUID;
  projection BOOLEAN := FALSE;
BEGIN
  expected_action := CASE TG_TABLE_NAME
    WHEN 'mes1_suppliers' THEN
      CASE WHEN TG_OP = 'INSERT' THEN 'mes.supplier.manage' ELSE 'mes.supplier.transition' END
    WHEN 'mes1_supplier_scopes' THEN 'mes.supplier.scope'
    WHEN 'mes1_supplier_transitions' THEN 'mes.supplier.transition'
    WHEN 'mes1_quality_po_refs' THEN 'mes.receiving.observe_po'
    WHEN 'mes1_quality_receipts' THEN 'mes.receiving.receipt'
    WHEN 'mes1_certificate_reviews' THEN 'mes.receiving.certificate'
    WHEN 'mes1_incoming_inspections' THEN 'mes.receiving.inspect'
    WHEN 'mes1_receipt_holds' THEN 'mes.receiving.hold'
    WHEN 'mes1_material_releases' THEN 'mes.receiving.release'
    WHEN 'mes1_receipt_evidence_links' THEN 'mes.receiving.certificate'
  END;
  expected_type := CASE TG_TABLE_NAME
    WHEN 'mes1_suppliers' THEN 'Mes1Supplier'
    WHEN 'mes1_supplier_scopes' THEN 'Mes1SupplierScope'
    WHEN 'mes1_supplier_transitions' THEN 'Mes1SupplierTransition'
    WHEN 'mes1_quality_po_refs' THEN 'Mes1QualityPoRef'
    WHEN 'mes1_quality_receipts' THEN 'Mes1QualityReceipt'
    WHEN 'mes1_certificate_reviews' THEN 'Mes1CertificateReview'
    WHEN 'mes1_incoming_inspections' THEN 'Mes1IncomingInspection'
    WHEN 'mes1_receipt_holds' THEN 'Mes1ReceiptHold'
    WHEN 'mes1_material_releases' THEN 'Mes1MaterialRelease'
    WHEN 'mes1_receipt_evidence_links' THEN 'Mes1ReceiptEvidenceLink'
  END;
  expected_id := (
    to_jsonb(NEW) ->> CASE TG_TABLE_NAME
      WHEN 'mes1_suppliers' THEN 'mes1_supplier_id'
      WHEN 'mes1_supplier_scopes' THEN 'mes1_supplier_scope_id'
      WHEN 'mes1_supplier_transitions' THEN 'mes1_supplier_transition_id'
      WHEN 'mes1_quality_po_refs' THEN 'mes1_quality_po_ref_id'
      WHEN 'mes1_quality_receipts' THEN 'mes1_quality_receipt_id'
      WHEN 'mes1_certificate_reviews' THEN 'mes1_certificate_review_id'
      WHEN 'mes1_incoming_inspections' THEN 'mes1_incoming_inspection_id'
      WHEN 'mes1_receipt_holds' THEN 'mes1_receipt_hold_id'
      WHEN 'mes1_material_releases' THEN 'mes1_material_release_id'
      WHEN 'mes1_receipt_evidence_links' THEN 'mes1_receipt_evidence_link_id'
    END
  )::uuid;

  IF TG_TABLE_NAME IN ('mes1_suppliers', 'mes1_quality_receipts', 'mes1_quality_po_refs', 'mes1_supplier_scopes') THEN
    IF TG_OP = 'INSERT' THEN
      row_actor := (to_jsonb(NEW) ->> 'created_by_person_id')::uuid;
      row_session := (to_jsonb(NEW) ->> 'created_by_session_id')::uuid;
    ELSE
      projection := TRUE;
    END IF;
  ELSIF TG_TABLE_NAME IN (
    'mes1_supplier_transitions', 'mes1_certificate_reviews', 'mes1_incoming_inspections',
    'mes1_receipt_holds', 'mes1_material_releases', 'mes1_receipt_evidence_links'
  ) THEN
    row_actor := (to_jsonb(NEW) ->> 'actor_person_id')::uuid;
    row_session := (to_jsonb(NEW) ->> 'actor_session_id')::uuid;
  ELSE
    projection := TRUE;
  END IF;

  IF projection THEN
    IF NOT EXISTS (
      SELECT 1 FROM "activity_events" event
      JOIN "auth_sessions" session ON session."organization_id" = event."organization_id"
        AND session."person_id" = event."actor_person_id"
        AND session."auth_session_id" = event."actor_session_id"
      WHERE event."organization_id" = NEW."organization_id"
        AND event."action" = expected_action AND event."object_type" = expected_type
        AND event."object_id" = expected_id AND event."actor_person_id" IS NOT NULL
        AND event."actor_session_id" IS NOT NULL AND event."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION '% projection requires an authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    JOIN "auth_sessions" session ON session."organization_id" = event."organization_id"
      AND session."person_id" = event."actor_person_id"
      AND session."auth_session_id" = event."actor_session_id"
    WHERE event."organization_id" = NEW."organization_id"
      AND event."action" = expected_action AND event."object_type" = expected_type
      AND event."object_id" = expected_id AND event."actor_person_id" = row_actor
      AND event."actor_session_id" = row_session AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires the exact authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes1_suppliers_require_activity
AFTER INSERT OR UPDATE ON "mes1_suppliers"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes1_require_activity_event();

CREATE CONSTRAINT TRIGGER mes1_quality_receipts_require_activity
AFTER INSERT OR UPDATE ON "mes1_quality_receipts"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes1_require_activity_event();

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes1_supplier_scopes', 'mes1_supplier_transitions',
    'mes1_quality_po_refs', 'mes1_certificate_reviews',
    'mes1_incoming_inspections', 'mes1_receipt_holds',
    'mes1_material_releases', 'mes1_receipt_evidence_links'
  ] LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes1_require_activity_event()',
      'mes1_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;
