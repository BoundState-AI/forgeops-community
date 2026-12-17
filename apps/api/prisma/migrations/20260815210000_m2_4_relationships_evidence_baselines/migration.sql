-- M2.4 Relationships + Evidence + Baselines (bounded slice per D-0016 / plan).
-- Implements §6.7 relationships (22-type registry, pinning, canonical+inverse projection),
-- §6.19 evidence records + versioned bundles with deterministic SHA-256 manifests,
-- §6.22 immutable configuration baselines with stored canonical snapshot + reproducibility.
-- All six Plan §2 invariants, tenant scoping, append-only ★, same-tx ActivityEvent,
-- and server-side DB enforcement via triggers apply. No edits to prior migrations.
--
-- REPAIR (2026-08-15): authoritative txid + DEFERRABLE same-tx audit, full immutability,
-- bundle linearity with (org, prev) unique, ACTIVE-only cardinality, hardened cycles,
-- exact revision ownership, evidence verification shape checks, authoritative work gates.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

CREATE TYPE "relationship_state_event_action" AS ENUM ('ACTIVATE','RETIRE','SUSPEND');

-- ---------------------------------------------------------------------------
-- Core tables (tenant-carrying candidate keys, append-only semantics)
-- transaction_id stamped for same-tx ActivityEvent correlation (DEFERRABLE).
-- actor/captured/owner session columns for provenance.
-- ---------------------------------------------------------------------------

CREATE TABLE "relationships" (
    "relationship_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "source_object_type" VARCHAR(64) NOT NULL,
    "source_object_id" UUID NOT NULL,
    "source_revision_kind" VARCHAR(32),
    "source_revision_ref" JSONB,
    "target_object_type" VARCHAR(64) NOT NULL,
    "target_object_id" UUID NOT NULL,
    "target_revision_kind" VARCHAR(32),
    "target_revision_ref" JSONB,
    "created_by_person_id" UUID NOT NULL,
    "created_by_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_to" TIMESTAMPTZ(6),
    "confidence" DECIMAL(3,2),
    "source_rationale" VARCHAR(4000),
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "relationships_pkey" PRIMARY KEY ("relationship_id"),
    CONSTRAINT "relationships_valid_window_check" CHECK ("valid_to" IS NULL OR "valid_to" > "valid_from"),
    CONSTRAINT "relationships_confidence_check" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
    CONSTRAINT "relationships_source_revision_pair_check" CHECK (("source_revision_kind" IS NULL) = ("source_revision_ref" IS NULL)),
    CONSTRAINT "relationships_target_revision_pair_check" CHECK (("target_revision_kind" IS NULL) = ("target_revision_ref" IS NULL))
);

CREATE UNIQUE INDEX "relationships_org_id_key" ON "relationships" ("organization_id", "relationship_id");
CREATE UNIQUE INDEX "rel_canonical_unique"
  ON "relationships" ("organization_id", "source_object_id", "source_object_type", "target_object_id", "target_object_type", "type");

CREATE TABLE "relationship_state_events" (
    "relationship_state_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "relationship_id" UUID NOT NULL,
    "action" "relationship_state_event_action" NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "rationale" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "relationship_state_events_pkey" PRIMARY KEY ("relationship_state_event_id")
);

CREATE UNIQUE INDEX "relationship_state_events_org_id_key"
  ON "relationship_state_events" ("organization_id", "relationship_state_event_id");
CREATE INDEX "relationship_state_events_rel_idx"
  ON "relationship_state_events" ("organization_id", "relationship_id", "effective_at");

CREATE TABLE "evidence_records" (
    "evidence_record_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" VARCHAR(200) NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "originating_system" VARCHAR(200) NOT NULL,
    "data_reference" VARCHAR(1000) NOT NULL,
    "validity_conditions" VARCHAR(4000),
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "captured_by_person_id" UUID NOT NULL,
    "captured_by_session_id" UUID,
    "linked_requirement_id" UUID,
    "linked_work_item_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "evidence_records_pkey" PRIMARY KEY ("evidence_record_id"),
    CONSTRAINT "evidence_records_hash_check" CHECK ("content_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "evidence_records_kind_check" CHECK (length(trim("kind")) > 0),
    CONSTRAINT "evidence_records_origin_check" CHECK (length(trim("originating_system")) > 0),
    CONSTRAINT "evidence_records_reference_check" CHECK (length(trim("data_reference")) > 0)
);
CREATE UNIQUE INDEX "evidence_records_org_id_key" ON "evidence_records" ("organization_id", "evidence_record_id");

CREATE TABLE "evidence_bundles" (
    "evidence_bundle_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "linked_requirement_id" UUID,
    "linked_work_item_id" UUID,
    "created_by_person_id" UUID NOT NULL,
    "created_by_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "evidence_bundles_pkey" PRIMARY KEY ("evidence_bundle_id")
);
CREATE UNIQUE INDEX "evidence_bundles_org_id_key" ON "evidence_bundles" ("organization_id", "evidence_bundle_id");

CREATE TABLE "evidence_bundle_revisions" (
    "evidence_bundle_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "bundle_id" UUID NOT NULL,
    "revision_number" INTEGER NOT NULL,
    "manifest_sha256" CHAR(64) NOT NULL,
    "completeness" VARCHAR(16) NOT NULL,
    "validity_conditions" VARCHAR(4000),
    "originating_system" VARCHAR(200) NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "captured_by_person_id" UUID NOT NULL,
    "captured_by_session_id" UUID,
    "previous_revision_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "evidence_bundle_revisions_pkey" PRIMARY KEY ("evidence_bundle_revision_id"),
    CONSTRAINT "evidence_bundle_revisions_number_check" CHECK ("revision_number" > 0),
    CONSTRAINT "evidence_bundle_revisions_hash_check" CHECK ("manifest_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "evidence_bundle_revisions_completeness_check" CHECK ("completeness" IN ('COMPLETE','PARTIAL','UNKNOWN')),
    CONSTRAINT "evidence_bundle_revisions_origin_check" CHECK (length(trim("originating_system")) > 0)
);
CREATE UNIQUE INDEX "evidence_bundle_revisions_org_id_key"
  ON "evidence_bundle_revisions" ("organization_id", "evidence_bundle_revision_id");
CREATE UNIQUE INDEX "evidence_bundle_revisions_bundle_rev_key"
  ON "evidence_bundle_revisions" ("organization_id", "bundle_id", "revision_number");
CREATE UNIQUE INDEX "evidence_bundle_revisions_one_successor_key"
  ON "evidence_bundle_revisions" ("organization_id", "previous_revision_id")
  WHERE "previous_revision_id" IS NOT NULL;

CREATE TABLE "evidence_bundle_members" (
    "bundle_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "member_object_type" VARCHAR(64) NOT NULL,
    "member_object_id" UUID NOT NULL,
    "pinned_revision_kind" VARCHAR(32),
    "pinned_revision_ref" JSONB,
    "member_content_hash" CHAR(64),
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "evidence_bundle_members_pkey"
      PRIMARY KEY ("organization_id", "bundle_revision_id", "member_object_type", "member_object_id"),
    CONSTRAINT "evidence_bundle_members_hash_check" CHECK ("member_content_hash" IS NULL OR "member_content_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "evidence_bundle_members_revision_pair_check" CHECK (("pinned_revision_kind" IS NULL) = ("pinned_revision_ref" IS NULL))
);

CREATE TABLE "evidence_verification_events" (
    "evidence_verification_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "evidence_object_type" VARCHAR(32) NOT NULL,
    "evidence_object_id" UUID NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "verified_by_person_id" UUID NOT NULL,
    "verified_by_session_id" UUID,
    "verified_at" TIMESTAMPTZ(6) NOT NULL,
    "rationale" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "evidence_verification_events_pkey" PRIMARY KEY ("evidence_verification_event_id"),
    CONSTRAINT "evidence_verification_events_type_check" CHECK ("evidence_object_type" IN ('EvidenceRecord','EvidenceBundleRevision')),
    CONSTRAINT "evidence_verification_events_outcome_check" CHECK ("outcome" IN ('VERIFIED','FAILED','RETRACTED')),
    CONSTRAINT "evidence_verification_events_rationale_check" CHECK (length(trim("rationale")) > 0)
);
CREATE UNIQUE INDEX "evidence_verification_events_org_id_key"
  ON "evidence_verification_events" ("organization_id", "evidence_verification_event_id");
CREATE INDEX "evidence_verification_events_obj_idx"
  ON "evidence_verification_events" ("organization_id", "evidence_object_type", "evidence_object_id", "verified_at");

CREATE TABLE "configuration_baselines" (
    "configuration_baseline_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "purpose" VARCHAR(32) NOT NULL,
    "schema_version" VARCHAR(8) NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "captured_by_person_id" UUID NOT NULL,
    "captured_by_session_id" UUID,
    "project_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "snapshot_canonical_json" TEXT NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "configuration_baselines_pkey" PRIMARY KEY ("configuration_baseline_id"),
    CONSTRAINT "configuration_baselines_purpose_check" CHECK ("purpose" IN ('RELEASE','QUALIFICATION','APPROVAL','VERIFICATION','AUDIT_SNAPSHOT')),
    CONSTRAINT "configuration_baselines_schema_check" CHECK ("schema_version" = '1'),
    CONSTRAINT "configuration_baselines_hash_check" CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "configuration_baselines_org_id_key"
  ON "configuration_baselines" ("organization_id", "configuration_baseline_id");

CREATE TABLE "baseline_impact_batches" (
    "baseline_impact_batch_id" UUID NOT NULL,
    "baseline_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "owner_person_id" UUID NOT NULL,
    "owner_session_id" UUID,
    "max_depth" INTEGER NOT NULL,
    "scoped_object_types" TEXT[] NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "truncated_at_depth" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evaluated_at" TIMESTAMPTZ(6),
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "baseline_impact_batches_pkey" PRIMARY KEY ("baseline_impact_batch_id"),
    CONSTRAINT "baseline_impact_batches_depth_check" CHECK ("max_depth" BETWEEN 1 AND 5),
    CONSTRAINT "baseline_impact_batches_status_check" CHECK ("status" IN ('PENDING','RUNNING','COMPLETE','TRUNCATED')),
    CONSTRAINT "baseline_impact_batches_count_check" CHECK ("item_count" >= 0),
    CONSTRAINT "baseline_impact_batches_truncation_check" CHECK (("status" = 'TRUNCATED') = ("truncated_at_depth" IS NOT NULL)),
    CONSTRAINT "baseline_impact_batches_evaluated_check" CHECK (("status" IN ('COMPLETE','TRUNCATED')) = ("evaluated_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "baseline_impact_batches_org_id_key"
  ON "baseline_impact_batches" ("organization_id", "baseline_impact_batch_id");

CREATE TABLE "baseline_impact_items" (
    "baseline_impact_item_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "affected_object_type" VARCHAR(64) NOT NULL,
    "affected_object_id" UUID NOT NULL,
    "delta_kind" VARCHAR(32) NOT NULL,
    "depth" INTEGER NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "baseline_impact_items_pkey" PRIMARY KEY ("baseline_impact_item_id"),
    CONSTRAINT "baseline_impact_items_kind_check" CHECK ("delta_kind" IN ('PIN_MOVED','SUPERSEDED','REVISION_RELEASED','EVIDENCE_SUPERSEDED')),
    CONSTRAINT "baseline_impact_items_depth_check" CHECK ("depth" >= 0),
    CONSTRAINT "baseline_impact_items_reason_check" CHECK (length(trim("reason")) > 0)
);
CREATE UNIQUE INDEX "baseline_impact_items_org_id_key"
  ON "baseline_impact_items" ("organization_id", "baseline_impact_item_id");

-- ---------------------------------------------------------------------------
-- Foreign keys (tenant-carrying where applicable)
-- ---------------------------------------------------------------------------

ALTER TABLE "relationships"
  ADD CONSTRAINT "rel_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rel_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rel_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "relationship_state_events"
  ADD CONSTRAINT "rse_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rse_rel_fkey"
    FOREIGN KEY ("organization_id", "relationship_id")
    REFERENCES "relationships" ("organization_id", "relationship_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rse_actor_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "rse_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_records"
  ADD CONSTRAINT "er_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "er_capturer_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "er_capturer_session_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id", "captured_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "er_req_fkey"
    FOREIGN KEY ("organization_id", "linked_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "er_wi_fkey"
    FOREIGN KEY ("organization_id", "linked_work_item_id")
    REFERENCES "work_items" ("organization_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_bundles"
  ADD CONSTRAINT "eb_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eb_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eb_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eb_req_fkey"
    FOREIGN KEY ("organization_id", "linked_requirement_id")
    REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eb_wi_fkey"
    FOREIGN KEY ("organization_id", "linked_work_item_id")
    REFERENCES "work_items" ("organization_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_bundle_revisions"
  ADD CONSTRAINT "ebr_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ebr_bundle_fkey"
    FOREIGN KEY ("organization_id", "bundle_id")
    REFERENCES "evidence_bundles" ("organization_id", "evidence_bundle_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ebr_capturer_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ebr_capturer_session_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id", "captured_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ebr_prev_fkey"
    FOREIGN KEY ("organization_id", "previous_revision_id")
    REFERENCES "evidence_bundle_revisions" ("organization_id", "evidence_bundle_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_bundle_members"
  ADD CONSTRAINT "ebm_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ebm_rev_fkey"
    FOREIGN KEY ("organization_id", "bundle_revision_id")
    REFERENCES "evidence_bundle_revisions" ("organization_id", "evidence_bundle_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evidence_verification_events"
  ADD CONSTRAINT "eve_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eve_verifier_fkey"
    FOREIGN KEY ("organization_id", "verified_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "eve_verifier_session_fkey"
    FOREIGN KEY ("organization_id", "verified_by_person_id", "verified_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "configuration_baselines"
  ADD CONSTRAINT "cb_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cb_capturer_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cb_capturer_session_fkey"
    FOREIGN KEY ("organization_id", "captured_by_person_id", "captured_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cb_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cb_reqset_fkey"
    FOREIGN KEY ("organization_id", "requirement_set_id")
    REFERENCES "requirement_sets" ("organization_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "baseline_impact_batches"
  ADD CONSTRAINT "bib_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "bib_baseline_fkey"
    FOREIGN KEY ("organization_id", "baseline_id")
    REFERENCES "configuration_baselines" ("organization_id", "configuration_baseline_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "bib_owner_fkey"
    FOREIGN KEY ("organization_id", "owner_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "bib_owner_session_fkey"
    FOREIGN KEY ("organization_id", "owner_person_id", "owner_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "baseline_impact_items"
  ADD CONSTRAINT "bii_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "bii_batch_fkey"
    FOREIGN KEY ("organization_id", "batch_id")
    REFERENCES "baseline_impact_batches" ("organization_id", "baseline_impact_batch_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Immutable registry table + contract data (drift detection)
-- ---------------------------------------------------------------------------

CREATE TABLE "relationship_type_rules" (
    "type_key" VARCHAR(32) NOT NULL PRIMARY KEY,
    "label" VARCHAR(64) NOT NULL,
    "canonical_key" VARCHAR(32) NOT NULL,
    "inverse_key" VARCHAR(32),
    "allowed_sources" TEXT[] NOT NULL,
    "allowed_targets" TEXT[] NOT NULL,
    "cardinality" VARCHAR(16) NOT NULL,
    "cycle_constrained" BOOLEAN NOT NULL DEFAULT false,
    "is_governance_traceability" BOOLEAN NOT NULL DEFAULT false,
    "requires_pin_source" BOOLEAN NOT NULL DEFAULT false,
    "requires_pin_target" BOOLEAN NOT NULL DEFAULT false
);

-- Seed the exact 22-type contract (must match packages/shared/src/relationships.ts)
INSERT INTO "relationship_type_rules"
(type_key, label, canonical_key, inverse_key, allowed_sources, allowed_targets, cardinality, cycle_constrained, is_governance_traceability, requires_pin_source, requires_pin_target)
VALUES
('IMPLEMENTS','implements','IMPLEMENTS',NULL,ARRAY['SourceRequirement'],ARRAY['WorkItem'],'MANY_TO_MANY',false,true,false,true),
('VERIFIES','verifies','VERIFIES',NULL,ARRAY['WorkItem'],ARRAY['SourceRequirement'],'MANY_TO_MANY',false,true,true,false),
('EVIDENCE_FOR','evidence for','EVIDENCE_FOR',NULL,ARRAY['EvidenceRecord','EvidenceBundle'],ARRAY['SourceRequirement','WorkItem'],'MANY_TO_MANY',false,true,false,false),
('DERIVES_FROM','derived from','DERIVES_FROM',NULL,ARRAY['SourceRequirement'],ARRAY['SourceRequirement','Document'],'MANY_TO_ONE',false,true,false,true),
('SUPERSEDES','supersedes','SUPERSEDES',NULL,ARRAY['SourceRequirement','Document','EvidenceBundle'],ARRAY['SourceRequirement','Document','EvidenceBundle'],'MANY_TO_MANY',false,true,false,true),
('APPROVED_BY','approved by','APPROVED_BY',NULL,ARRAY['WorkItem','SourceRequirement','Document'],ARRAY['Person'],'MANY_TO_MANY',false,true,false,false),
('REVIEWED_BY','reviewed by','REVIEWED_BY',NULL,ARRAY['WorkItem','Document'],ARRAY['Person'],'MANY_TO_MANY',false,true,false,false),
('BLOCKS','blocks','BLOCKS','BLOCKED_BY',ARRAY['WorkItem','SourceRequirement'],ARRAY['WorkItem','SourceRequirement'],'MANY_TO_MANY',true,false,false,false),
('BLOCKED_BY','blocked by','BLOCKS','BLOCKS',ARRAY['WorkItem','SourceRequirement'],ARRAY['WorkItem','SourceRequirement'],'MANY_TO_MANY',true,false,false,false),
('DEPENDS_ON','depends on','DEPENDS_ON',NULL,ARRAY['WorkItem'],ARRAY['WorkItem'],'MANY_TO_MANY',true,false,false,false),
('AFFECTS','affects','AFFECTS',NULL,ARRAY['WorkItem','SourceRequirement'],ARRAY['WorkItem','SourceRequirement','Project'],'MANY_TO_MANY',false,false,false,false),
('PRODUCES','produces','PRODUCES',NULL,ARRAY['WorkItem'],ARRAY['Document','EvidenceRecord','EvidenceBundle'],'MANY_TO_MANY',false,false,false,true),
('CONSUMES','consumes','CONSUMES',NULL,ARRAY['WorkItem'],ARRAY['Document','EvidenceRecord'],'MANY_TO_MANY',false,false,false,true),
('CONFLICTS_WITH','conflicts with','CONFLICTS_WITH',NULL,ARRAY['WorkItem','SourceRequirement'],ARRAY['WorkItem','SourceRequirement'],'MANY_TO_MANY',false,false,false,false),
('RELATES_TO','relates to','RELATES_TO',NULL,
  ARRAY['WorkItem','SourceRequirement','Document','EvidenceRecord','EvidenceBundle'],
  ARRAY['WorkItem','SourceRequirement','Document','EvidenceRecord','EvidenceBundle'],
  'MANY_TO_MANY',false,false,false,false),
('ASSIGNED_TO','assigned to','ASSIGNED_TO',NULL,ARRAY['WorkItem'],ARRAY['Person'],'MANY_TO_MANY',false,false,false,false),
('REQUESTED_BY','requested by','REQUESTED_BY',NULL,ARRAY['WorkItem'],ARRAY['Person'],'MANY_TO_ONE',false,false,false,false),
('CAUSED_BY','caused by','CAUSED_BY',NULL,ARRAY['WorkItem'],ARRAY['WorkItem','SourceRequirement'],'MANY_TO_MANY',false,false,false,false),
('MITIGATES','mitigates','MITIGATES',NULL,ARRAY['WorkItem'],ARRAY['WorkItem','SourceRequirement'],'MANY_TO_MANY',false,false,false,false),
('SCHEDULED_ON','scheduled on','SCHEDULED_ON',NULL,ARRAY['WorkItem'],ARRAY['Project'],'MANY_TO_ONE',false,false,false,false),
('USES_MATERIAL','uses material','USES_MATERIAL',NULL,ARRAY['WorkItem','EvidenceRecord'],ARRAY['EvidenceRecord'],'MANY_TO_MANY',false,false,false,false),
('USES_EQUIPMENT','uses equipment','USES_EQUIPMENT',NULL,ARRAY['WorkItem','EvidenceRecord'],ARRAY['EvidenceRecord'],'MANY_TO_MANY',false,false,false,false);

-- Reject any runtime modification of the registry table
CREATE OR REPLACE FUNCTION relationship_type_rules_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'relationship_type_rules is immutable for M2.4';
END;
$$;

CREATE TRIGGER relationship_type_rules_no_write
BEFORE INSERT OR UPDATE OR DELETE ON "relationship_type_rules"
FOR EACH ROW EXECUTE FUNCTION relationship_type_rules_immutable();

CREATE TRIGGER relationship_type_rules_no_truncate
BEFORE TRUNCATE ON "relationship_type_rules"
FOR EACH STATEMENT EXECUTE FUNCTION relationship_type_rules_immutable();

-- ---------------------------------------------------------------------------
-- Append-only enforcement on ★ core rows (Relationship, Evidence*, Baseline)
-- Only state/revision/impact/audit tables are allowed to grow.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forbid_core_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Direct mutation of append-only core row is forbidden (M2.4)';
END;
$$;

DO $$
DECLARE
  immutable_table TEXT;
BEGIN
  FOREACH immutable_table IN ARRAY ARRAY[
    'relationships',
    'relationship_state_events',
    'evidence_records',
    'evidence_bundles',
    'evidence_bundle_revisions',
    'evidence_bundle_members',
    'evidence_verification_events',
    'configuration_baselines',
    'baseline_impact_batches',
    'baseline_impact_items'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_core_mutation()',
      immutable_table || '_no_update_delete',
      immutable_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_core_mutation()',
      immutable_table || '_no_truncate',
      immutable_table
    );
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Tenant + revision ownership + registry pair/pin validation on INSERT
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m24_validate_endpoint(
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
  pinned_version BIGINT;
  current_version INTEGER;
  key_count INTEGER;
  object_exists BOOLEAN := false;
BEGIN
  IF endpoint_object_type = 'SourceRequirement' THEN
    SELECT EXISTS(SELECT 1 FROM "source_requirements" WHERE "organization_id"=endpoint_organization_id AND "source_requirement_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'WorkItem' THEN
    SELECT EXISTS(SELECT 1 FROM "work_items" WHERE "organization_id"=endpoint_organization_id AND "work_item_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'Document' THEN
    SELECT EXISTS(SELECT 1 FROM "documents" WHERE "organization_id"=endpoint_organization_id AND "document_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'EvidenceRecord' THEN
    SELECT EXISTS(SELECT 1 FROM "evidence_records" WHERE "organization_id"=endpoint_organization_id AND "evidence_record_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'EvidenceBundle' THEN
    SELECT EXISTS(SELECT 1 FROM "evidence_bundles" WHERE "organization_id"=endpoint_organization_id AND "evidence_bundle_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'Person' THEN
    SELECT EXISTS(SELECT 1 FROM "people" WHERE "organization_id"=endpoint_organization_id AND "person_id"=endpoint_object_id) INTO object_exists;
  ELSIF endpoint_object_type = 'Project' THEN
    SELECT EXISTS(SELECT 1 FROM "projects" WHERE "organization_id"=endpoint_organization_id AND "project_id"=endpoint_object_id) INTO object_exists;
  ELSE
    RAISE EXCEPTION 'unsupported % endpoint object type %', endpoint_label, endpoint_object_type;
  END IF;

  IF NOT object_exists THEN
    RAISE EXCEPTION '% endpoint % % does not exist in the tenant', endpoint_label, endpoint_object_type, endpoint_object_id;
  END IF;

  IF endpoint_object_type NOT IN ('Document','WorkItem','EvidenceBundle') THEN
    IF endpoint_revision_kind IS NOT NULL OR endpoint_revision_ref IS NOT NULL THEN
      RAISE EXCEPTION '% endpoint type % cannot carry a revision pin', endpoint_label, endpoint_object_type;
    END IF;
    RETURN;
  END IF;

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

  IF endpoint_object_type = 'Document' THEN
    IF endpoint_revision_kind <> 'DOCUMENT_REVISION'
       OR endpoint_revision_ref->>'kind' <> 'DOCUMENT_REVISION'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'revisionId') THEN
      RAISE EXCEPTION '% Document pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      revision_uuid := (endpoint_revision_ref->>'revisionId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION '% Document revisionId is not a UUID', endpoint_label;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM "document_revisions"
       WHERE "organization_id"=endpoint_organization_id
         AND "document_id"=endpoint_object_id
         AND "document_revision_id"=revision_uuid
    ) THEN
      RAISE EXCEPTION '% Document revision does not belong to the endpoint', endpoint_label;
    END IF;
  ELSIF endpoint_object_type = 'WorkItem' THEN
    IF endpoint_revision_kind <> 'WORK_ITEM_VERSION'
       OR endpoint_revision_ref->>'kind' <> 'WORK_ITEM_VERSION'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'version')
       OR jsonb_typeof(endpoint_revision_ref->'version') <> 'number'
       OR endpoint_revision_ref->>'version' !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION '% WorkItem pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      pinned_version := (endpoint_revision_ref->>'version')::BIGINT;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      RAISE EXCEPTION '% WorkItem version is out of range', endpoint_label;
    END;
    SELECT "version" INTO current_version FROM "work_items"
     WHERE "organization_id"=endpoint_organization_id AND "work_item_id"=endpoint_object_id;
    IF pinned_version <> current_version THEN
      RAISE EXCEPTION '% WorkItem pin must equal the current version', endpoint_label;
    END IF;
  ELSE
    IF endpoint_revision_kind <> 'EVIDENCE_BUNDLE_REV'
       OR endpoint_revision_ref->>'kind' <> 'EVIDENCE_BUNDLE_REV'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'bundleRevisionId') THEN
      RAISE EXCEPTION '% EvidenceBundle pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      revision_uuid := (endpoint_revision_ref->>'bundleRevisionId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION '% bundleRevisionId is not a UUID', endpoint_label;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM "evidence_bundle_revisions"
       WHERE "organization_id"=endpoint_organization_id
         AND "bundle_id"=endpoint_object_id
         AND "evidence_bundle_revision_id"=revision_uuid
    ) THEN
      RAISE EXCEPTION '% EvidenceBundle revision does not belong to the endpoint', endpoint_label;
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION m24_validate_relationship_insert()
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

  SELECT * INTO rule FROM "relationship_type_rules" WHERE "type_key"=NEW."type";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown relationship type %', NEW."type";
  END IF;
  IF NOT (NEW."source_object_type"=ANY(rule."allowed_sources") AND NEW."target_object_type"=ANY(rule."allowed_targets")) THEN
    RAISE EXCEPTION 'disallowed endpoint pair for relationship type %', NEW."type";
  END IF;

  source_pin_required := NEW."source_object_type" IN ('Document','WorkItem','EvidenceBundle')
    AND (rule."is_governance_traceability" OR rule."requires_pin_source");
  target_pin_required := NEW."target_object_type" IN ('Document','WorkItem','EvidenceBundle')
    AND (rule."is_governance_traceability" OR rule."requires_pin_target");

  PERFORM m24_validate_endpoint(
    NEW."organization_id", NEW."source_object_type", NEW."source_object_id",
    NEW."source_revision_kind", NEW."source_revision_ref", source_pin_required, 'source'
  );
  PERFORM m24_validate_endpoint(
    NEW."organization_id", NEW."target_object_type", NEW."target_object_id",
    NEW."target_revision_kind", NEW."target_revision_ref", target_pin_required, 'target'
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_a_rel_insert_validate
BEFORE INSERT ON "relationships"
FOR EACH ROW EXECUTE FUNCTION m24_validate_relationship_insert();

CREATE OR REPLACE FUNCTION m24_validate_relationship_cardinality()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rule_cardinality TEXT;
  lock_key BIGINT;
BEGIN
  SELECT "cardinality" INTO rule_cardinality FROM "relationship_type_rules" WHERE "type_key"=NEW."type";
  IF rule_cardinality <> 'MANY_TO_ONE' THEN
    RETURN NEW;
  END IF;
  lock_key := ('x'||substr(md5(NEW."organization_id"::TEXT || '|' || NEW."type" || '|' || NEW."source_object_type" || '|' || NEW."source_object_id"::TEXT),1,16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(lock_key);
  IF EXISTS (
    SELECT 1
      FROM "relationships" existing
      JOIN LATERAL (
        SELECT state_event."action"
          FROM "relationship_state_events" state_event
         WHERE state_event."organization_id"=existing."organization_id"
           AND state_event."relationship_id"=existing."relationship_id"
         ORDER BY state_event."effective_at" DESC, state_event."created_at" DESC, state_event."relationship_state_event_id" DESC
         LIMIT 1
      ) current_state ON current_state."action"='ACTIVATE'
     WHERE existing."organization_id"=NEW."organization_id"
       AND existing."type"=NEW."type"
       AND existing."source_object_type"=NEW."source_object_type"
       AND existing."source_object_id"=NEW."source_object_id"
  ) THEN
    RAISE EXCEPTION 'relationship type % permits only one active target per source', NEW."type";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_b_rel_cardinality_validate
BEFORE INSERT ON "relationships"
FOR EACH ROW EXECUTE FUNCTION m24_validate_relationship_cardinality();

CREATE OR REPLACE FUNCTION m24_validate_relationship_state_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior_action "relationship_state_event_action";
  lock_key BIGINT;
BEGIN
  lock_key := ('x'||substr(md5(NEW."organization_id"::TEXT || '|relationship-state|' || NEW."relationship_id"::TEXT),1,16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(lock_key);
  SELECT state_event."action" INTO prior_action
    FROM "relationship_state_events" state_event
   WHERE state_event."organization_id"=NEW."organization_id"
     AND state_event."relationship_id"=NEW."relationship_id"
   ORDER BY state_event."effective_at" DESC, state_event."created_at" DESC, state_event."relationship_state_event_id" DESC
   LIMIT 1;

  IF prior_action IS NULL AND NEW."action" <> 'ACTIVATE' THEN
    RAISE EXCEPTION 'the first relationship state event must be ACTIVATE';
  ELSIF prior_action = 'RETIRE' THEN
    RAISE EXCEPTION 'a retired relationship cannot transition again';
  ELSIF prior_action = NEW."action" THEN
    RAISE EXCEPTION 'duplicate relationship state event %', NEW."action";
  ELSIF NEW."action" = 'RETIRE' AND (NEW."rationale" IS NULL OR length(trim(NEW."rationale"))=0) THEN
    RAISE EXCEPTION 'retiring a relationship requires a rationale';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_rse_state_validate
BEFORE INSERT ON "relationship_state_events"
FOR EACH ROW EXECUTE FUNCTION m24_validate_relationship_state_event();

CREATE OR REPLACE FUNCTION m24_validate_bundle_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_number INTEGER;
  previous_bundle_id UUID;
  revision_count INTEGER;
  lock_key BIGINT;
BEGIN
  lock_key := ('x'||substr(md5(NEW."organization_id"::TEXT || '|evidence-bundle|' || NEW."bundle_id"::TEXT),1,16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(lock_key);
  SELECT count(*) INTO revision_count FROM "evidence_bundle_revisions"
   WHERE "organization_id"=NEW."organization_id" AND "bundle_id"=NEW."bundle_id";
  IF NEW."previous_revision_id" IS NULL THEN
    IF revision_count <> 0 OR NEW."revision_number" <> 1 THEN
      RAISE EXCEPTION 'only the first bundle revision may omit previous_revision_id and it must be revision 1';
    END IF;
  ELSE
    SELECT "bundle_id", "revision_number" INTO previous_bundle_id, previous_number
      FROM "evidence_bundle_revisions"
     WHERE "organization_id"=NEW."organization_id"
       AND "evidence_bundle_revision_id"=NEW."previous_revision_id";
    IF previous_number IS NULL OR previous_bundle_id <> NEW."bundle_id" THEN
      RAISE EXCEPTION 'previous bundle revision must belong to the same bundle and tenant';
    END IF;
    IF NEW."revision_number" <> previous_number + 1 THEN
      RAISE EXCEPTION 'bundle revision_number must equal previous revision_number + 1';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_ebr_insert_validate
BEFORE INSERT ON "evidence_bundle_revisions"
FOR EACH ROW EXECUTE FUNCTION m24_validate_bundle_revision();

CREATE OR REPLACE FUNCTION m24_validate_bundle_member()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_hash TEXT;
  pinned_revision UUID;
BEGIN
  IF NEW."member_object_type" NOT IN ('EvidenceRecord','SourceRequirement','WorkItem','Document') THEN
    RAISE EXCEPTION 'unsupported evidence bundle member type %', NEW."member_object_type";
  END IF;
  PERFORM m24_validate_endpoint(
    NEW."organization_id", NEW."member_object_type", NEW."member_object_id",
    NEW."pinned_revision_kind", NEW."pinned_revision_ref",
    NEW."member_object_type" IN ('WorkItem','Document'), 'bundle member'
  );

  IF NEW."member_object_type" = 'EvidenceRecord' THEN
    SELECT "content_hash" INTO expected_hash FROM "evidence_records"
     WHERE "organization_id"=NEW."organization_id" AND "evidence_record_id"=NEW."member_object_id";
    IF NEW."member_content_hash" IS NULL OR NEW."member_content_hash" <> expected_hash THEN
      RAISE EXCEPTION 'EvidenceRecord bundle members must carry the record content hash';
    END IF;
  ELSIF NEW."member_object_type" = 'Document' AND NEW."member_content_hash" IS NOT NULL THEN
    pinned_revision := (NEW."pinned_revision_ref"->>'revisionId')::UUID;
    SELECT "content_hash_digest" INTO expected_hash FROM "document_revisions"
     WHERE "organization_id"=NEW."organization_id" AND "document_revision_id"=pinned_revision;
    IF NEW."member_content_hash" <> expected_hash THEN
      RAISE EXCEPTION 'Document bundle member hash does not match the pinned revision';
    END IF;
  ELSIF NEW."member_content_hash" IS NOT NULL THEN
    RAISE EXCEPTION 'member_content_hash is supported only for EvidenceRecord and Document members';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_ebm_insert_validate
BEFORE INSERT ON "evidence_bundle_members"
FOR EACH ROW EXECUTE FUNCTION m24_validate_bundle_member();

CREATE OR REPLACE FUNCTION m24_validate_verification_event()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."evidence_object_type" = 'EvidenceRecord' THEN
    IF NOT EXISTS (SELECT 1 FROM "evidence_records" WHERE "organization_id"=NEW."organization_id" AND "evidence_record_id"=NEW."evidence_object_id") THEN
      RAISE EXCEPTION 'verification EvidenceRecord does not exist in the tenant';
    END IF;
  ELSIF NEW."evidence_object_type" = 'EvidenceBundleRevision' THEN
    IF NOT EXISTS (SELECT 1 FROM "evidence_bundle_revisions" WHERE "organization_id"=NEW."organization_id" AND "evidence_bundle_revision_id"=NEW."evidence_object_id") THEN
      RAISE EXCEPTION 'verification EvidenceBundleRevision does not exist in the tenant';
    END IF;
  ELSE
    RAISE EXCEPTION 'unsupported evidence verification object type %', NEW."evidence_object_type";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_eve_insert_validate
BEFORE INSERT ON "evidence_verification_events"
FOR EACH ROW EXECUTE FUNCTION m24_validate_verification_event();

CREATE OR REPLACE FUNCTION m24_validate_baseline()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  snapshot JSONB;
BEGIN
  BEGIN
    snapshot := NEW."snapshot_canonical_json"::JSONB;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'baseline snapshot must be valid JSON';
  END;
  IF jsonb_typeof(snapshot) <> 'object'
     OR snapshot->>'schemaVersion' <> NEW."schema_version"
     OR snapshot->>'projectId' <> NEW."project_id"::TEXT
     OR snapshot->>'requirementSetId' <> NEW."requirement_set_id"::TEXT THEN
    RAISE EXCEPTION 'baseline snapshot scope does not match its stored columns';
  END IF;
  IF encode(digest(convert_to(NEW."snapshot_canonical_json", 'UTF8'), 'sha256'), 'hex') <> NEW."snapshot_sha256" THEN
    RAISE EXCEPTION 'baseline snapshot hash does not match the exact stored UTF-8 JSON';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_cb_insert_validate
BEFORE INSERT ON "configuration_baselines"
FOR EACH ROW EXECUTE FUNCTION m24_validate_baseline();

CREATE OR REPLACE FUNCTION m24_validate_impact_item()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  batch_depth INTEGER;
  batch_scoped_types TEXT[];
BEGIN
  SELECT "max_depth", "scoped_object_types" INTO batch_depth, batch_scoped_types
    FROM "baseline_impact_batches"
   WHERE "organization_id"=NEW."organization_id" AND "baseline_impact_batch_id"=NEW."batch_id";
  IF batch_depth IS NULL THEN
    RAISE EXCEPTION 'baseline impact batch does not exist in the tenant';
  END IF;
  IF NEW."depth" > batch_depth THEN
    RAISE EXCEPTION 'baseline impact item depth exceeds the batch bound';
  END IF;
  IF array_length(batch_scoped_types, 1) IS NOT NULL AND NOT (NEW."affected_object_type"=ANY(batch_scoped_types)) THEN
    RAISE EXCEPTION 'baseline impact item type is outside the batch scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_bii_insert_validate
BEFORE INSERT ON "baseline_impact_items"
FOR EACH ROW EXECUTE FUNCTION m24_validate_impact_item();

CREATE OR REPLACE FUNCTION m24_validate_impact_batch_complete()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual_count INTEGER;
BEGIN
  SELECT count(*) INTO actual_count FROM "baseline_impact_items"
   WHERE "organization_id"=NEW."organization_id" AND "batch_id"=NEW."baseline_impact_batch_id";
  IF actual_count <> NEW."item_count" OR actual_count > 500 THEN
    RAISE EXCEPTION 'baseline impact batch item_count does not match its bounded item rows';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER m24_bib_complete_validate
AFTER INSERT ON "baseline_impact_batches"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_validate_impact_batch_complete();

CREATE OR REPLACE FUNCTION m24_validate_bundle_manifest()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  canonical_manifest TEXT;
  member_lines TEXT;
  member_count INTEGER;
BEGIN
  SELECT count(*), string_agg(
    member."member_object_type" || '|' || member."member_object_id"::TEXT || '|' ||
    CASE member."pinned_revision_kind"
      WHEN 'DOCUMENT_REVISION' THEN 'DOCUMENT_REVISION:' || (member."pinned_revision_ref"->>'revisionId')
      WHEN 'WORK_ITEM_VERSION' THEN 'WORK_ITEM_VERSION:' || (member."pinned_revision_ref"->>'version')
      WHEN 'EVIDENCE_BUNDLE_REV' THEN 'EVIDENCE_BUNDLE_REV:' || (member."pinned_revision_ref"->>'bundleRevisionId')
      ELSE ''
    END || '|' || COALESCE(member."member_content_hash", ''),
    E'\n' ORDER BY (
      member."member_object_type" || '|' || member."member_object_id"::TEXT || '|' ||
      CASE member."pinned_revision_kind"
        WHEN 'DOCUMENT_REVISION' THEN 'DOCUMENT_REVISION:' || (member."pinned_revision_ref"->>'revisionId')
        WHEN 'WORK_ITEM_VERSION' THEN 'WORK_ITEM_VERSION:' || (member."pinned_revision_ref"->>'version')
        WHEN 'EVIDENCE_BUNDLE_REV' THEN 'EVIDENCE_BUNDLE_REV:' || (member."pinned_revision_ref"->>'bundleRevisionId')
        ELSE ''
      END || '|' || COALESCE(member."member_content_hash", '')
    ) COLLATE "C"
  ) INTO member_count, member_lines
    FROM "evidence_bundle_members" member
   WHERE member."organization_id"=NEW."organization_id"
     AND member."bundle_revision_id"=NEW."evidence_bundle_revision_id";
  IF member_count = 0 THEN
    RAISE EXCEPTION 'an evidence bundle revision must contain at least one member';
  END IF;
  canonical_manifest := NEW."completeness" || '|' || COALESCE(NEW."validity_conditions", '') || '|' || NEW."originating_system" || E'\n' || member_lines;
  IF encode(digest(convert_to(canonical_manifest, 'UTF8'), 'sha256'), 'hex') <> NEW."manifest_sha256" THEN
    RAISE EXCEPTION 'evidence bundle manifest hash does not match its stored members';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER m24_ebr_manifest_validate
AFTER INSERT ON "evidence_bundle_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_validate_bundle_manifest();

-- ---------------------------------------------------------------------------
-- Cycle detection (advisory lock + recursive reachability) for cycleConstrained types
-- Serializes competing inserts for BLOCKS/DEPENDS_ON families.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m24_check_cycle_on_relationship()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  lock_key BIGINT;
  has_cycle BOOLEAN := false;
BEGIN
  IF NEW."type" NOT IN ('BLOCKS','DEPENDS_ON') THEN
    RETURN NEW;
  END IF;
  IF NEW."source_object_type"=NEW."target_object_type" AND NEW."source_object_id"=NEW."target_object_id" THEN
    RAISE EXCEPTION 'self-loop rejected for cycle-constrained relationship type %', NEW."type";
  END IF;

  lock_key := ('x'||substr(md5(NEW."organization_id"::TEXT || '|relationship-cycle|' || NEW."type"),1,16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(lock_key);

  WITH RECURSIVE active_edges AS (
    SELECT relationship."source_object_type", relationship."source_object_id",
           relationship."target_object_type", relationship."target_object_id"
      FROM "relationships" relationship
      JOIN LATERAL (
        SELECT state_event."action"
          FROM "relationship_state_events" state_event
         WHERE state_event."organization_id"=relationship."organization_id"
           AND state_event."relationship_id"=relationship."relationship_id"
         ORDER BY state_event."effective_at" DESC, state_event."created_at" DESC, state_event."relationship_state_event_id" DESC
         LIMIT 1
      ) current_state ON current_state."action"='ACTIVATE'
     WHERE relationship."organization_id"=NEW."organization_id"
       AND relationship."type"=NEW."type"
  ), reach(object_type, object_id) AS (
    SELECT edge."target_object_type", edge."target_object_id"
      FROM active_edges edge
     WHERE edge."source_object_type"=NEW."target_object_type"
       AND edge."source_object_id"=NEW."target_object_id"
    UNION
    SELECT edge."target_object_type", edge."target_object_id"
      FROM active_edges edge
      JOIN reach
        ON reach.object_type=edge."source_object_type"
       AND reach.object_id=edge."source_object_id"
  )
  SELECT EXISTS(
    SELECT 1 FROM reach
     WHERE object_type=NEW."source_object_type" AND object_id=NEW."source_object_id"
  ) INTO has_cycle;

  IF has_cycle THEN
    RAISE EXCEPTION 'cycle detected for cycle-constrained relationship type %', NEW."type";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_rel_cycle_check
BEFORE INSERT ON "relationships"
FOR EACH ROW EXECUTE FUNCTION m24_check_cycle_on_relationship();

-- ---------------------------------------------------------------------------
-- Same-transaction ActivityEvent correlation (final enforcement for ★ mutations)
-- transaction_id stamped on ★ rows and on activity_events; DEFERRABLE checks.
-- Covers: Relationship create/retire, EvidenceRecord, EvidenceBundle, EvidenceBundleRevision,
-- EvidenceVerificationEvent, ConfigurationBaseline, BaselineImpactBatch.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION forgeops_m24_capture_txid()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

-- Stamp txid on core tables at insert (idempotent if column already present)
CREATE TRIGGER m24_rel_capture_txid
BEFORE INSERT ON "relationships" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_rse_capture_txid
BEFORE INSERT ON "relationship_state_events" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_er_capture_txid
BEFORE INSERT ON "evidence_records" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_eb_capture_txid
BEFORE INSERT ON "evidence_bundles" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_ebr_capture_txid
BEFORE INSERT ON "evidence_bundle_revisions" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_ebm_capture_txid
BEFORE INSERT ON "evidence_bundle_members" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_eve_capture_txid
BEFORE INSERT ON "evidence_verification_events" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_cb_capture_txid
BEFORE INSERT ON "configuration_baselines" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_bib_capture_txid
BEFORE INSERT ON "baseline_impact_batches" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();
CREATE TRIGGER m24_bii_capture_txid
BEFORE INSERT ON "baseline_impact_items" FOR EACH ROW EXECUTE FUNCTION forgeops_m24_capture_txid();

-- Deferred same-tx audit guard. Matches action/object and txid exactly.
CREATE OR REPLACE FUNCTION m24_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_object_type TEXT;
  expected_object_id UUID;
  expected_actor UUID;
  expected_session UUID;
BEGIN
  IF TG_TABLE_NAME = 'relationships' THEN
    expected_action := 'relationship.create';
    expected_object_type := 'Relationship';
    expected_object_id := NEW."relationship_id";
    expected_actor := NEW."created_by_person_id";
    expected_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'relationship_state_events' THEN
    expected_action := CASE NEW."action"
      WHEN 'ACTIVATE' THEN 'relationship.create'
      WHEN 'RETIRE' THEN 'relationship.retire'
      ELSE 'relationship.suspend'
    END;
    expected_object_type := 'Relationship';
    expected_object_id := NEW."relationship_id";
    expected_actor := NEW."actor_person_id";
    expected_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'evidence_records' THEN
    expected_action := 'evidence.record.create';
    expected_object_type := 'EvidenceRecord';
    expected_object_id := NEW."evidence_record_id";
    expected_actor := NEW."captured_by_person_id";
    expected_session := NEW."captured_by_session_id";
  ELSIF TG_TABLE_NAME = 'evidence_bundles' THEN
    expected_action := 'evidence.bundle.create';
    expected_object_type := 'EvidenceBundle';
    expected_object_id := NEW."evidence_bundle_id";
    expected_actor := NEW."created_by_person_id";
    expected_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'evidence_bundle_revisions' THEN
    expected_action := 'evidence.bundle.revision.create';
    expected_object_type := 'EvidenceBundleRevision';
    expected_object_id := NEW."evidence_bundle_revision_id";
    expected_actor := NEW."captured_by_person_id";
    expected_session := NEW."captured_by_session_id";
  ELSIF TG_TABLE_NAME = 'evidence_bundle_members' THEN
    expected_action := 'evidence.bundle.revision.create';
    expected_object_type := 'EvidenceBundleRevision';
    expected_object_id := NEW."bundle_revision_id";
    SELECT revision."captured_by_person_id", revision."captured_by_session_id"
      INTO expected_actor, expected_session
      FROM "evidence_bundle_revisions" revision
     WHERE revision."organization_id"=NEW."organization_id"
       AND revision."evidence_bundle_revision_id"=NEW."bundle_revision_id";
  ELSIF TG_TABLE_NAME = 'evidence_verification_events' THEN
    expected_action := 'evidence.verify';
    expected_object_type := 'EvidenceVerificationEvent';
    expected_object_id := NEW."evidence_verification_event_id";
    expected_actor := NEW."verified_by_person_id";
    expected_session := NEW."verified_by_session_id";
  ELSIF TG_TABLE_NAME = 'configuration_baselines' THEN
    expected_action := 'baseline.capture';
    expected_object_type := 'ConfigurationBaseline';
    expected_object_id := NEW."configuration_baseline_id";
    expected_actor := NEW."captured_by_person_id";
    expected_session := NEW."captured_by_session_id";
  ELSIF TG_TABLE_NAME = 'baseline_impact_batches' THEN
    expected_action := 'baseline.impact.evaluate';
    expected_object_type := 'ConfigurationBaseline';
    expected_object_id := NEW."baseline_id";
    expected_actor := NEW."owner_person_id";
    expected_session := NEW."owner_session_id";
  ELSIF TG_TABLE_NAME = 'baseline_impact_items' THEN
    expected_action := 'baseline.impact.evaluate';
    expected_object_type := 'ConfigurationBaseline';
    SELECT batch."baseline_id", batch."owner_person_id", batch."owner_session_id"
      INTO expected_object_id, expected_actor, expected_session
      FROM "baseline_impact_batches" batch
     WHERE batch."organization_id"=NEW."organization_id"
       AND batch."baseline_impact_batch_id"=NEW."batch_id";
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

CREATE CONSTRAINT TRIGGER m24_rel_require_activity
AFTER INSERT ON "relationships" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_rse_require_activity
AFTER INSERT ON "relationship_state_events" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_er_require_activity
AFTER INSERT ON "evidence_records" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_eb_require_activity
AFTER INSERT ON "evidence_bundles" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_ebr_require_activity
AFTER INSERT ON "evidence_bundle_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_ebm_require_activity
AFTER INSERT ON "evidence_bundle_members" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_eve_require_activity
AFTER INSERT ON "evidence_verification_events" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_cb_require_activity
AFTER INSERT ON "configuration_baselines" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_bib_require_activity
AFTER INSERT ON "baseline_impact_batches" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();
CREATE CONSTRAINT TRIGGER m24_bii_require_activity
AFTER INSERT ON "baseline_impact_items" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_activity_event();

CREATE OR REPLACE FUNCTION m24_require_initial_relationship_state()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "relationship_state_events" state_event
     WHERE state_event."organization_id"=NEW."organization_id"
       AND state_event."relationship_id"=NEW."relationship_id"
       AND state_event."action"='ACTIVATE'
       AND state_event."actor_person_id"=NEW."created_by_person_id"
       AND state_event."actor_session_id" IS NOT DISTINCT FROM NEW."created_by_session_id"
       AND state_event."transaction_id"=NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'relationship creation requires an ACTIVATE state event in the same transaction';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER m24_rel_require_initial_state
AFTER INSERT ON "relationships"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION m24_require_initial_relationship_state();

-- ---------------------------------------------------------------------------
-- Work transition evidence gate triggers (same-tx authority for the two guards)
-- These run in the WorkItemTransition insert tx and reject when the projection fails.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION m24_bundle_revision_pins_current(
  target_organization_id UUID,
  target_bundle_revision_id UUID,
  transitioning_work_item_id UUID,
  transitioning_work_item_version INTEGER
) RETURNS BOOLEAN LANGUAGE SQL STABLE AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM "evidence_bundle_members" member
     WHERE member."organization_id"=target_organization_id
       AND member."bundle_revision_id"=target_bundle_revision_id
       AND NOT COALESCE(CASE member."member_object_type"
         WHEN 'EvidenceRecord' THEN EXISTS (
           SELECT 1 FROM "evidence_records" record
            WHERE record."organization_id"=member."organization_id"
              AND record."evidence_record_id"=member."member_object_id"
              AND record."content_hash"=member."member_content_hash"
              AND member."pinned_revision_ref" IS NULL
         )
         WHEN 'SourceRequirement' THEN EXISTS (
           SELECT 1 FROM "source_requirements" requirement
            WHERE requirement."organization_id"=member."organization_id"
              AND requirement."source_requirement_id"=member."member_object_id"
              AND member."pinned_revision_ref" IS NULL
         )
         WHEN 'WorkItem' THEN EXISTS (
           SELECT 1 FROM "work_items" work_item
            WHERE work_item."organization_id"=member."organization_id"
              AND work_item."work_item_id"=member."member_object_id"
              AND member."pinned_revision_kind"='WORK_ITEM_VERSION'
              AND (member."pinned_revision_ref"->>'version')::INTEGER = CASE
                WHEN work_item."work_item_id"=transitioning_work_item_id THEN transitioning_work_item_version
                ELSE work_item."version"
              END
         )
         WHEN 'Document' THEN (
           member."pinned_revision_kind"='DOCUMENT_REVISION'
           AND (member."pinned_revision_ref"->>'revisionId')::UUID = (
             SELECT revision."document_revision_id"
               FROM "document_revisions" revision
              WHERE revision."organization_id"=member."organization_id"
                AND revision."document_id"=member."member_object_id"
                AND revision."state"='RELEASED'
              ORDER BY revision."released_at" DESC NULLS LAST, revision."created_at" DESC, revision."document_revision_id" DESC
              LIMIT 1
           )
         )
         ELSE false
       END, false)
  );
$$;

CREATE OR REPLACE FUNCTION m24_work_item_evidence_gate_satisfied(
  target_organization_id UUID,
  target_work_item_id UUID,
  transitioning_work_item_version INTEGER
) RETURNS BOOLEAN LANGUAGE SQL STABLE AS $$
  SELECT EXISTS (
    SELECT 1
      FROM "evidence_records" record
      JOIN LATERAL (
        SELECT verification."outcome"
          FROM "evidence_verification_events" verification
         WHERE verification."organization_id"=record."organization_id"
           AND verification."evidence_object_type"='EvidenceRecord'
           AND verification."evidence_object_id"=record."evidence_record_id"
         ORDER BY verification."verified_at" DESC, verification."created_at" DESC, verification."evidence_verification_event_id" DESC
         LIMIT 1
      ) latest_verification ON latest_verification."outcome"='VERIFIED'
     WHERE record."organization_id"=target_organization_id
       AND record."linked_work_item_id"=target_work_item_id
  ) OR EXISTS (
    SELECT 1
      FROM "evidence_bundles" bundle
      JOIN LATERAL (
        SELECT revision."evidence_bundle_revision_id", revision."completeness"
          FROM "evidence_bundle_revisions" revision
         WHERE revision."organization_id"=bundle."organization_id"
           AND revision."bundle_id"=bundle."evidence_bundle_id"
         ORDER BY revision."revision_number" DESC
         LIMIT 1
      ) latest_revision ON latest_revision."completeness"='COMPLETE'
      JOIN LATERAL (
        SELECT verification."outcome"
          FROM "evidence_verification_events" verification
         WHERE verification."organization_id"=bundle."organization_id"
           AND verification."evidence_object_type"='EvidenceBundleRevision'
           AND verification."evidence_object_id"=latest_revision."evidence_bundle_revision_id"
         ORDER BY verification."verified_at" DESC, verification."created_at" DESC, verification."evidence_verification_event_id" DESC
         LIMIT 1
      ) latest_verification ON latest_verification."outcome"='VERIFIED'
     WHERE bundle."organization_id"=target_organization_id
       AND bundle."linked_work_item_id"=target_work_item_id
       AND m24_bundle_revision_pins_current(
         target_organization_id,
         latest_revision."evidence_bundle_revision_id",
         target_work_item_id,
         transitioning_work_item_version
       )
  );
$$;

CREATE OR REPLACE FUNCTION m24_evidence_gate_required_for_verification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."to_state"='VERIFIED' AND NOT m24_work_item_evidence_gate_satisfied(
    NEW."organization_id", NEW."work_item_id", NEW."work_item_version" - 1
  ) THEN
    RAISE EXCEPTION 'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION failed for work item %', NEW."work_item_id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_wit_evidence_required
BEFORE INSERT ON "work_item_transitions"
FOR EACH ROW EXECUTE FUNCTION m24_evidence_gate_required_for_verification();

-- VERIFICATION_RETRACTABLE on VERIFIED -> IN_REVIEW
CREATE OR REPLACE FUNCTION m24_evidence_gate_retractable()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  verification_transition_version INTEGER;
  reference_work_item_version INTEGER;
BEGIN
  IF NEW."from_state"='VERIFIED' AND NEW."to_state"='IN_REVIEW' THEN
    SELECT transition."work_item_version"
      INTO verification_transition_version
      FROM "work_item_transitions" transition
     WHERE transition."organization_id"=NEW."organization_id"
       AND transition."work_item_id"=NEW."work_item_id"
       AND transition."to_state"='VERIFIED'
     ORDER BY transition."occurred_at" DESC, transition."work_item_transition_id" DESC
     LIMIT 1;

    reference_work_item_version := CASE
      WHEN verification_transition_version = NEW."work_item_version" - 1
        THEN verification_transition_version - 1
      ELSE NEW."work_item_version" - 1
    END;

    IF m24_work_item_evidence_gate_satisfied(
      NEW."organization_id", NEW."work_item_id", reference_work_item_version
    ) THEN
      RAISE EXCEPTION 'VERIFICATION_RETRACTABLE failed for work item % because its evidence gate is still satisfied', NEW."work_item_id";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER m24_wit_retractable
BEFORE INSERT ON "work_item_transitions"
FOR EACH ROW EXECUTE FUNCTION m24_evidence_gate_retractable();

-- End of M2.4 migration.
