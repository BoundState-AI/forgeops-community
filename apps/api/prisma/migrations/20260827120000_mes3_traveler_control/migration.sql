-- MES3 traveler control (MEX-01, MEX-01A, MEX-02, MEX-03, MEX-04,
-- MEX-04A, MEX-05).
--
-- This migration deliberately composes the existing ConfigurationBaseline,
-- DocumentRevision, Relationship, Person/AuthSession, and ActivityEvent
-- authorities. It adds no parallel baseline, document, identity, relationship,
-- approval, evidence, or audit system.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "traveler_revision_state" AS ENUM ('DRAFT', 'RELEASED', 'SUPERSEDED');
CREATE TYPE "traveler_instance_state" AS ENUM ('PENDING_ASSOCIATION');
CREATE TYPE "traveler_instance_revision_binding_kind" AS ENUM ('INITIAL', 'MIGRATION');
CREATE TYPE "traveler_supersession_disposition_kind" AS ENUM (
  'COMPLETE_UNDER_OLD_REVISION',
  'MIGRATE_TO_NEW_REVISION'
);

CREATE FUNCTION mes3_visibility_is_synthetic(
  visibility JSONB,
  production_release_state TEXT
) RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT jsonb_typeof(visibility) = 'object'
     AND visibility->>'dataClassification' = 'SYNTHETIC'
     AND visibility->>'accessMode' = 'READ_ONLY'
     AND visibility->>'productionReleaseState' = 'NOT_AUTHORIZED'
     AND production_release_state = 'NOT_AUTHORIZED'
     AND visibility->'labels' @> '["SYNTHETIC","READ_ONLY"]'::jsonb
     AND visibility#>>'{marking,taxonomyVersion}' = 'synthetic-m4.3.1'
     AND visibility#>>'{marking,level}' IN (
       'SYNTHETIC_UNCONTROLLED',
       'SYNTHETIC_INTERNAL',
       'SYNTHETIC_RESTRICTED',
       'SYNTHETIC_HIGHLY_RESTRICTED'
     );
$$;

CREATE TABLE "traveler_definitions" (
  "traveler_definition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "process_family" VARCHAR(160) NOT NULL,
  "current_released_revision_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_definitions_pkey" PRIMARY KEY ("traveler_definition_id"),
  CONSTRAINT "traveler_definitions_display_check" CHECK (length(trim("display_id")) > 0),
  CONSTRAINT "traveler_definitions_family_check" CHECK (length(trim("process_family")) > 0),
  CONSTRAINT "traveler_definitions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_definitions_org_id_key"
  ON "traveler_definitions" ("organization_id", "traveler_definition_id");
CREATE UNIQUE INDEX "traveler_definitions_org_project_id_key"
  ON "traveler_definitions" ("organization_id", "project_id", "traveler_definition_id");
CREATE UNIQUE INDEX "traveler_definitions_org_project_display_key"
  ON "traveler_definitions" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "traveler_definitions_current_revision_key"
  ON "traveler_definitions" ("organization_id", "current_released_revision_id");
CREATE INDEX "traveler_definitions_org_project_idx"
  ON "traveler_definitions" ("organization_id", "project_id");

CREATE TABLE "traveler_revisions" (
  "traveler_revision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "definition_id" UUID NOT NULL,
  "previous_revision_id" UUID,
  "revision_number" INTEGER NOT NULL,
  "state" "traveler_revision_state" NOT NULL DEFAULT 'DRAFT',
  "process_family" VARCHAR(160) NOT NULL,
  "process_baseline_id" UUID NOT NULL,
  "derivation_relationship_id" UUID,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "released_at" TIMESTAMPTZ(6),
  "released_by_person_id" UUID,
  "released_by_session_id" UUID,
  "superseded_at" TIMESTAMPTZ(6),
  "superseded_by_revision_id" UUID,
  "superseded_by_person_id" UUID,
  "superseded_by_session_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_revisions_pkey" PRIMARY KEY ("traveler_revision_id"),
  CONSTRAINT "traveler_revisions_number_check" CHECK ("revision_number" > 0),
  CONSTRAINT "traveler_revisions_family_check" CHECK (length(trim("process_family")) > 0),
  CONSTRAINT "traveler_revisions_digest_check" CHECK (
    "content_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "traveler_revisions_lifecycle_shape_check" CHECK (
    (
      "state" = 'DRAFT'
      AND "derivation_relationship_id" IS NULL
      AND "released_at" IS NULL
      AND "released_by_person_id" IS NULL
      AND "released_by_session_id" IS NULL
      AND "superseded_at" IS NULL
      AND "superseded_by_revision_id" IS NULL
      AND "superseded_by_person_id" IS NULL
      AND "superseded_by_session_id" IS NULL
    ) OR (
      "state" = 'RELEASED'
      AND "derivation_relationship_id" IS NOT NULL
      AND "released_at" IS NOT NULL
      AND "released_by_person_id" IS NOT NULL
      AND "released_by_session_id" IS NOT NULL
      AND "superseded_at" IS NULL
      AND "superseded_by_revision_id" IS NULL
      AND "superseded_by_person_id" IS NULL
      AND "superseded_by_session_id" IS NULL
    ) OR (
      "state" = 'SUPERSEDED'
      AND "derivation_relationship_id" IS NOT NULL
      AND "released_at" IS NOT NULL
      AND "released_by_person_id" IS NOT NULL
      AND "released_by_session_id" IS NOT NULL
      AND "superseded_at" IS NOT NULL
      AND "superseded_by_revision_id" IS NOT NULL
      AND "superseded_by_person_id" IS NOT NULL
      AND "superseded_by_session_id" IS NOT NULL
    )
  ),
  CONSTRAINT "traveler_revisions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_revisions_org_id_key"
  ON "traveler_revisions" ("organization_id", "traveler_revision_id");
CREATE UNIQUE INDEX "traveler_revisions_org_project_id_key"
  ON "traveler_revisions" ("organization_id", "project_id", "traveler_revision_id");
CREATE UNIQUE INDEX "traveler_revisions_definition_number_key"
  ON "traveler_revisions" ("organization_id", "definition_id", "revision_number");
CREATE UNIQUE INDEX "traveler_revisions_previous_key"
  ON "traveler_revisions" ("organization_id", "previous_revision_id");
CREATE UNIQUE INDEX "traveler_revisions_one_released_key"
  ON "traveler_revisions" ("organization_id", "definition_id")
  WHERE "state" = 'RELEASED';
CREATE INDEX "traveler_revisions_org_project_state_idx"
  ON "traveler_revisions" ("organization_id", "project_id", "state");

CREATE TABLE "traveler_revision_operations" (
  "traveler_revision_operation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "revision_id" UUID NOT NULL,
  "sequence" INTEGER NOT NULL,
  "operation_kind" VARCHAR(40) NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "instruction_document_id" UUID NOT NULL,
  "instruction_revision_id" UUID NOT NULL,
  "mandatory" BOOLEAN NOT NULL,
  "predecessor_sequences" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "process_baseline_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_revision_operations_pkey" PRIMARY KEY ("traveler_revision_operation_id"),
  CONSTRAINT "traveler_revision_operations_sequence_check" CHECK ("sequence" > 0),
  CONSTRAINT "traveler_revision_operations_kind_check" CHECK (length(trim("operation_kind")) > 0),
  CONSTRAINT "traveler_revision_operations_display_check" CHECK (length(trim("display_id")) > 0),
  CONSTRAINT "traveler_revision_operations_predecessors_check" CHECK (
    jsonb_typeof("predecessor_sequences") = 'array'
  )
);

CREATE UNIQUE INDEX "traveler_revision_operations_org_id_key"
  ON "traveler_revision_operations" ("organization_id", "traveler_revision_operation_id");
CREATE UNIQUE INDEX "traveler_revision_operations_revision_sequence_key"
  ON "traveler_revision_operations" ("organization_id", "revision_id", "sequence");
CREATE UNIQUE INDEX "traveler_revision_operations_revision_display_key"
  ON "traveler_revision_operations" ("organization_id", "revision_id", "display_id");
CREATE INDEX "traveler_revision_operations_revision_idx"
  ON "traveler_revision_operations" ("organization_id", "project_id", "revision_id");

CREATE TABLE "traveler_instances" (
  "traveler_instance_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "definition_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "cardinality" VARCHAR(32) NOT NULL DEFAULT 'SERIALIZED_UNIT',
  "serialized_unit_identity_id" UUID NOT NULL,
  "serialized_unit_display_id" VARCHAR(80) NOT NULL,
  "state" "traveler_instance_state" NOT NULL DEFAULT 'PENDING_ASSOCIATION',
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_instances_pkey" PRIMARY KEY ("traveler_instance_id"),
  CONSTRAINT "traveler_instances_cardinality_check" CHECK ("cardinality" = 'SERIALIZED_UNIT'),
  CONSTRAINT "traveler_instances_state_check" CHECK ("state" = 'PENDING_ASSOCIATION'),
  CONSTRAINT "traveler_instances_display_check" CHECK (length(trim("display_id")) > 0),
  CONSTRAINT "traveler_instances_serial_display_check" CHECK (
    length(trim("serialized_unit_display_id")) > 0
  ),
  CONSTRAINT "traveler_instances_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_instances_org_id_key"
  ON "traveler_instances" ("organization_id", "traveler_instance_id");
CREATE UNIQUE INDEX "traveler_instances_org_project_id_key"
  ON "traveler_instances" ("organization_id", "project_id", "traveler_instance_id");
CREATE UNIQUE INDEX "traveler_instances_org_project_display_key"
  ON "traveler_instances" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "traveler_instances_org_project_serial_display_key"
  ON "traveler_instances" ("organization_id", "project_id", "serialized_unit_display_id");
-- UUID identities are globally scoped in ForgeOps. This is intentionally
-- unconditional: a serialized unit may never be silently reused in any tenant.
CREATE UNIQUE INDEX "traveler_instances_serialized_unit_identity_id_key"
  ON "traveler_instances" ("serialized_unit_identity_id");
CREATE INDEX "traveler_instances_definition_idx"
  ON "traveler_instances" ("organization_id", "project_id", "definition_id");

CREATE TABLE "traveler_erp_work_order_observations" (
  "traveler_erp_observation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "adapter_kind" VARCHAR(40) NOT NULL,
  "adapter_contract_version" VARCHAR(80) NOT NULL,
  "source_shape" VARCHAR(40) NOT NULL,
  "source_system" VARCHAR(80) NOT NULL,
  "mode" VARCHAR(20) NOT NULL DEFAULT 'READ_ONLY',
  "external_work_order_id" VARCHAR(80) NOT NULL,
  "expected_observed_revision" VARCHAR(40),
  "observed_revision" VARCHAR(40),
  "observed_status" VARCHAR(40),
  "observed_part_display_id" VARCHAR(80),
  "observed_quantity" DECIMAL(20,6),
  "observed_quantity_unit" VARCHAR(20),
  "observation_time" TIMESTAMPTZ(6) NOT NULL,
  "observation_time_source" VARCHAR(40) NOT NULL,
  "forgeops_committed_at" TIMESTAMPTZ(6) NOT NULL,
  "synchronization_status" VARCHAR(40) NOT NULL,
  "adapter_status" VARCHAR(40) NOT NULL,
  "snapshot_digest_sha256" CHAR(64) NOT NULL,
  "correlation_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_erp_work_order_observations_pkey" PRIMARY KEY ("traveler_erp_observation_id"),
  CONSTRAINT "traveler_erp_observations_adapter_check" CHECK ("adapter_kind" = 'ERP_WORK_ORDER'),
  CONSTRAINT "traveler_erp_observations_mode_check" CHECK ("mode" = 'READ_ONLY'),
  CONSTRAINT "traveler_erp_observations_source_check" CHECK (
    length(trim("source_system")) > 0 AND length(trim("external_work_order_id")) > 0
  ),
  CONSTRAINT "traveler_erp_observations_digest_check" CHECK (
    "snapshot_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "traveler_erp_observations_quantity_shape_check" CHECK (
    ("observed_quantity" IS NULL) = ("observed_quantity_unit" IS NULL)
  ),
  CONSTRAINT "traveler_erp_observations_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_erp_observations_org_id_key"
  ON "traveler_erp_work_order_observations" ("organization_id", "traveler_erp_observation_id");
CREATE UNIQUE INDEX "traveler_erp_observations_org_project_id_key"
  ON "traveler_erp_work_order_observations" (
    "organization_id", "project_id", "traveler_erp_observation_id"
  );
CREATE UNIQUE INDEX "traveler_erp_observations_idempotency_key"
  ON "traveler_erp_work_order_observations" ("organization_id", "idempotency_key");
CREATE INDEX "traveler_erp_observations_instance_idx"
  ON "traveler_erp_work_order_observations" (
    "organization_id", "project_id", "traveler_instance_id", "created_at"
  );

CREATE TABLE "traveler_erp_work_order_associations" (
  "traveler_erp_association_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "observation_id" UUID NOT NULL,
  "expected_external_work_order_id" VARCHAR(80) NOT NULL,
  "expected_observed_revision" VARCHAR(40),
  "observation_snapshot_digest_sha256" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "associated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_erp_work_order_associations_pkey" PRIMARY KEY ("traveler_erp_association_id"),
  CONSTRAINT "traveler_erp_associations_expectation_check" CHECK (
    length(trim("expected_external_work_order_id")) > 0
    AND "observation_snapshot_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "traveler_erp_associations_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_erp_associations_org_id_key"
  ON "traveler_erp_work_order_associations" ("organization_id", "traveler_erp_association_id");
CREATE UNIQUE INDEX "traveler_erp_associations_instance_key"
  ON "traveler_erp_work_order_associations" ("organization_id", "traveler_instance_id");
CREATE UNIQUE INDEX "traveler_erp_associations_observation_key"
  ON "traveler_erp_work_order_associations" ("organization_id", "observation_id");
CREATE INDEX "traveler_erp_associations_scope_idx"
  ON "traveler_erp_work_order_associations" (
    "organization_id", "project_id", "traveler_instance_id"
  );

CREATE TABLE "traveler_supersession_dispositions" (
  "traveler_supersession_disposition_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "disposition" "traveler_supersession_disposition_kind" NOT NULL,
  "from_revision_id" UUID NOT NULL,
  "target_revision_id" UUID,
  "rationale" VARCHAR(2000) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "authority_seat" VARCHAR(32) NOT NULL,
  "authority_role_keys" TEXT[] NOT NULL,
  "committed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "input_digest_sha256" CHAR(64) NOT NULL,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_supersession_dispositions_pkey" PRIMARY KEY (
    "traveler_supersession_disposition_id"
  ),
  CONSTRAINT "traveler_supersession_dispositions_rationale_check" CHECK (
    length(trim("rationale")) > 0
  ),
  CONSTRAINT "traveler_supersession_dispositions_authority_check" CHECK (
    "authority_seat" IN ('PROCESS', 'QUALITY') AND cardinality("authority_role_keys") > 0
  ),
  CONSTRAINT "traveler_supersession_dispositions_digest_check" CHECK (
    "input_digest_sha256" ~ '^[0-9a-f]{64}$'
    AND "content_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "traveler_supersession_dispositions_target_check" CHECK (
    ("disposition" = 'COMPLETE_UNDER_OLD_REVISION' AND "target_revision_id" IS NULL)
    OR ("disposition" = 'MIGRATE_TO_NEW_REVISION' AND "target_revision_id" IS NOT NULL)
  ),
  CONSTRAINT "traveler_supersession_dispositions_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_supersession_dispositions_org_id_key"
  ON "traveler_supersession_dispositions" (
    "organization_id", "traveler_supersession_disposition_id"
  );
CREATE UNIQUE INDEX "traveler_supersession_dispositions_instance_from_key"
  ON "traveler_supersession_dispositions" (
    "organization_id", "traveler_instance_id", "from_revision_id"
  );
CREATE INDEX "traveler_supersession_dispositions_instance_idx"
  ON "traveler_supersession_dispositions" (
    "organization_id", "project_id", "traveler_instance_id", "created_at"
  );

CREATE TABLE "traveler_instance_revision_bindings" (
  "traveler_instance_revision_binding_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "revision_id" UUID NOT NULL,
  "binding_kind" "traveler_instance_revision_binding_kind" NOT NULL,
  "supersedes_binding_id" UUID,
  "disposition_id" UUID,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "production_release_state" VARCHAR(32) NOT NULL DEFAULT 'NOT_AUTHORIZED',
  "bound_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "traveler_instance_revision_bindings_pkey" PRIMARY KEY (
    "traveler_instance_revision_binding_id"
  ),
  CONSTRAINT "traveler_instance_revision_bindings_shape_check" CHECK (
    (
      "binding_kind" = 'INITIAL'
      AND "supersedes_binding_id" IS NULL
      AND "disposition_id" IS NULL
    ) OR (
      "binding_kind" = 'MIGRATION'
      AND "supersedes_binding_id" IS NOT NULL
      AND "disposition_id" IS NOT NULL
    )
  ),
  CONSTRAINT "traveler_instance_revision_bindings_digest_check" CHECK (
    "content_digest_sha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "traveler_instance_revision_bindings_visibility_check" CHECK (
    mes3_visibility_is_synthetic("visibility_json", "production_release_state")
  )
);

CREATE UNIQUE INDEX "traveler_instance_revision_bindings_org_id_key"
  ON "traveler_instance_revision_bindings" (
    "organization_id", "traveler_instance_revision_binding_id"
  );
CREATE UNIQUE INDEX "traveler_instance_revision_bindings_disposition_key"
  ON "traveler_instance_revision_bindings" ("disposition_id");
CREATE UNIQUE INDEX "traveler_instance_revision_bindings_supersedes_key"
  ON "traveler_instance_revision_bindings" ("organization_id", "supersedes_binding_id");
CREATE UNIQUE INDEX "traveler_instance_revision_bindings_initial_key"
  ON "traveler_instance_revision_bindings" ("organization_id", "traveler_instance_id")
  WHERE "binding_kind" = 'INITIAL';
CREATE INDEX "traveler_instance_revision_bindings_instance_idx"
  ON "traveler_instance_revision_bindings" (
    "organization_id", "project_id", "traveler_instance_id", "binding_kind", "bound_at"
  );

-- Candidate key needed by exact organization/project process-baseline FKs.
CREATE UNIQUE INDEX "configuration_baselines_org_project_id_key"
  ON "configuration_baselines" ("organization_id", "project_id", "configuration_baseline_id");

-- Tenant/project and authenticated-person/session integrity.
ALTER TABLE "traveler_definitions"
  ADD CONSTRAINT "traveler_definitions_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_definitions_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_definitions_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_definitions_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_revisions"
  ADD CONSTRAINT "traveler_revisions_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_definition_fkey"
    FOREIGN KEY ("organization_id", "project_id", "definition_id")
    REFERENCES "traveler_definitions" (
      "organization_id", "project_id", "traveler_definition_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_previous_fkey"
    FOREIGN KEY ("organization_id", "project_id", "previous_revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_baseline_fkey"
    FOREIGN KEY ("organization_id", "project_id", "process_baseline_id")
    REFERENCES "configuration_baselines" (
      "organization_id", "project_id", "configuration_baseline_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_derivation_fkey"
    FOREIGN KEY ("organization_id", "derivation_relationship_id")
    REFERENCES "relationships" ("organization_id", "relationship_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_releaser_fkey"
    FOREIGN KEY ("organization_id", "released_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_releaser_session_fkey"
    FOREIGN KEY ("organization_id", "released_by_person_id", "released_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_superseder_fkey"
    FOREIGN KEY ("organization_id", "superseded_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_superseder_session_fkey"
    FOREIGN KEY ("organization_id", "superseded_by_person_id", "superseded_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revisions_superseded_by_revision_fkey"
    FOREIGN KEY ("organization_id", "project_id", "superseded_by_revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT;

ALTER TABLE "traveler_revision_operations"
  ADD CONSTRAINT "traveler_revision_operations_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revision_operations_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revision_operations_revision_fkey"
    FOREIGN KEY ("organization_id", "project_id", "revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_revision_operations_instruction_fkey"
    FOREIGN KEY ("organization_id", "instruction_document_id", "instruction_revision_id")
    REFERENCES "document_revisions" (
      "organization_id", "document_id", "document_revision_id"
    ) ON DELETE RESTRICT;

ALTER TABLE "traveler_instances"
  ADD CONSTRAINT "traveler_instances_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instances_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instances_definition_fkey"
    FOREIGN KEY ("organization_id", "project_id", "definition_id")
    REFERENCES "traveler_definitions" (
      "organization_id", "project_id", "traveler_definition_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instances_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instances_creator_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_erp_work_order_observations"
  ADD CONSTRAINT "traveler_erp_observations_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_observations_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_observations_instance_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
    REFERENCES "traveler_instances" (
      "organization_id", "project_id", "traveler_instance_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_observations_actor_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_observations_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_erp_work_order_associations"
  ADD CONSTRAINT "traveler_erp_associations_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_associations_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_associations_instance_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
    REFERENCES "traveler_instances" (
      "organization_id", "project_id", "traveler_instance_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_associations_observation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "observation_id")
    REFERENCES "traveler_erp_work_order_observations" (
      "organization_id", "project_id", "traveler_erp_observation_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_associations_actor_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_erp_associations_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_supersession_dispositions"
  ADD CONSTRAINT "traveler_supersession_dispositions_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_instance_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
    REFERENCES "traveler_instances" (
      "organization_id", "project_id", "traveler_instance_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_from_fkey"
    FOREIGN KEY ("organization_id", "project_id", "from_revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_target_fkey"
    FOREIGN KEY ("organization_id", "project_id", "target_revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_actor_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_supersession_dispositions_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_instance_revision_bindings"
  ADD CONSTRAINT "traveler_instance_revision_bindings_org_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_instance_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
    REFERENCES "traveler_instances" (
      "organization_id", "project_id", "traveler_instance_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_revision_fkey"
    FOREIGN KEY ("organization_id", "project_id", "revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_supersedes_fkey"
    FOREIGN KEY ("organization_id", "supersedes_binding_id")
    REFERENCES "traveler_instance_revision_bindings" (
      "organization_id", "traveler_instance_revision_binding_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_disposition_fkey"
    FOREIGN KEY ("organization_id", "disposition_id")
    REFERENCES "traveler_supersession_dispositions" (
      "organization_id", "traveler_supersession_disposition_id"
    ) ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_actor_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id")
    REFERENCES "people" ("organization_id", "person_id") ON DELETE RESTRICT,
  ADD CONSTRAINT "traveler_instance_revision_bindings_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT;

ALTER TABLE "traveler_definitions"
  ADD CONSTRAINT "traveler_definitions_current_revision_fkey"
    FOREIGN KEY ("organization_id", "project_id", "current_released_revision_id")
    REFERENCES "traveler_revisions" (
      "organization_id", "project_id", "traveler_revision_id"
    ) ON DELETE RESTRICT;

-- ---------------------------------------------------------------------------
-- Extend the existing Relationship authority. TravelerRevision is already an
-- exact immutable revision object; ConfigurationBaseline is pinned explicitly.
-- ---------------------------------------------------------------------------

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
  IF endpoint_object_type IN (
    'SourceRequirement','WorkItem','Document','EvidenceRecord','EvidenceBundle','Person','Project'
  ) THEN
    PERFORM m24_validate_endpoint(
      endpoint_organization_id,
      endpoint_object_type,
      endpoint_object_id,
      endpoint_revision_kind,
      endpoint_revision_ref,
      endpoint_pin_required,
      endpoint_label
    );
    RETURN;
  END IF;

  IF endpoint_object_type = 'Decision' THEN
    SELECT EXISTS (
      SELECT 1 FROM "decisions"
       WHERE "organization_id" = endpoint_organization_id
         AND "decision_id" = endpoint_object_id
    ) INTO object_exists;
  ELSIF endpoint_object_type = 'Risk' THEN
    SELECT EXISTS (
      SELECT 1 FROM "risks"
       WHERE "organization_id" = endpoint_organization_id
         AND "risk_id" = endpoint_object_id
    ) INTO object_exists;
  ELSIF endpoint_object_type = 'TravelerRevision' THEN
    SELECT EXISTS (
      SELECT 1 FROM "traveler_revisions"
       WHERE "organization_id" = endpoint_organization_id
         AND "traveler_revision_id" = endpoint_object_id
    ) INTO object_exists;
  ELSIF endpoint_object_type = 'ConfigurationBaseline' THEN
    SELECT EXISTS (
      SELECT 1 FROM "configuration_baselines"
       WHERE "organization_id" = endpoint_organization_id
         AND "configuration_baseline_id" = endpoint_object_id
    ) INTO object_exists;
  ELSE
    RAISE EXCEPTION 'unsupported % endpoint object type %', endpoint_label, endpoint_object_type;
  END IF;

  IF NOT object_exists THEN
    RAISE EXCEPTION '% endpoint % % does not exist in the tenant',
      endpoint_label, endpoint_object_type, endpoint_object_id;
  END IF;

  IF endpoint_object_type = 'TravelerRevision' THEN
    IF endpoint_revision_kind IS NOT NULL OR endpoint_revision_ref IS NOT NULL THEN
      RAISE EXCEPTION '% TravelerRevision endpoint cannot carry a second revision pin',
        endpoint_label;
    END IF;
    RETURN;
  END IF;

  IF endpoint_revision_kind IS NULL OR endpoint_revision_ref IS NULL THEN
    IF endpoint_pin_required THEN
      RAISE EXCEPTION '% endpoint type % requires a revision pin',
        endpoint_label, endpoint_object_type;
    END IF;
    RETURN;
  END IF;

  IF jsonb_typeof(endpoint_revision_ref) <> 'object' THEN
    RAISE EXCEPTION '% revision pin must be a JSON object', endpoint_label;
  END IF;
  SELECT count(*) INTO key_count FROM jsonb_object_keys(endpoint_revision_ref);

  IF endpoint_object_type = 'ConfigurationBaseline' THEN
    IF endpoint_revision_kind <> 'CONFIGURATION_BASELINE'
       OR endpoint_revision_ref->>'kind' <> 'CONFIGURATION_BASELINE'
       OR key_count <> 2
       OR NOT (endpoint_revision_ref ? 'baselineId') THEN
      RAISE EXCEPTION '% ConfigurationBaseline pin has an invalid shape', endpoint_label;
    END IF;
    BEGIN
      revision_uuid := (endpoint_revision_ref->>'baselineId')::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION '% ConfigurationBaseline baselineId is not a UUID', endpoint_label;
    END;
    IF revision_uuid <> endpoint_object_id THEN
      RAISE EXCEPTION '% ConfigurationBaseline pin does not match its endpoint', endpoint_label;
    END IF;
    RETURN;
  END IF;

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
       WHERE "organization_id" = endpoint_organization_id
         AND "decision_revision_id" = revision_uuid
         AND "decision_id" = endpoint_object_id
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
       WHERE "organization_id" = endpoint_organization_id
         AND "risk_revision_id" = revision_uuid
         AND "risk_id" = endpoint_object_id
    ) THEN
      RAISE EXCEPTION '% Risk revision pin does not match the risk or tenant', endpoint_label;
    END IF;
    RETURN;
  END IF;

  RAISE EXCEPTION 'unhandled % endpoint %', endpoint_label, endpoint_object_type;
END;
$$;

DROP TRIGGER relationship_type_rules_no_write ON "relationship_type_rules";
DROP TRIGGER relationship_type_rules_no_truncate ON "relationship_type_rules";

UPDATE "relationship_type_rules"
   SET "allowed_sources" = ARRAY['SourceRequirement','TravelerRevision'],
       "allowed_targets" = ARRAY['SourceRequirement','Document','ConfigurationBaseline'],
       "required_target_pin_types" = ARRAY['Document','ConfigurationBaseline']
 WHERE "type_key" = 'DERIVES_FROM';

CREATE TRIGGER relationship_type_rules_no_write
BEFORE INSERT OR UPDATE OR DELETE ON "relationship_type_rules"
FOR EACH ROW EXECUTE FUNCTION relationship_type_rules_immutable();
CREATE TRIGGER relationship_type_rules_no_truncate
BEFORE TRUNCATE ON "relationship_type_rules"
FOR EACH STATEMENT EXECUTE FUNCTION relationship_type_rules_immutable();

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
    NEW."source_object_type" = ANY(rule."allowed_sources")
    AND NEW."target_object_type" = ANY(rule."allowed_targets")
  ) THEN
    RAISE EXCEPTION 'disallowed endpoint pair for relationship type %', NEW."type";
  END IF;
  IF NEW."type" = 'DERIVES_FROM' AND NOT (
    (
      NEW."source_object_type" = 'TravelerRevision'
      AND NEW."target_object_type" = 'ConfigurationBaseline'
    ) OR (
      NEW."source_object_type" = 'SourceRequirement'
      AND NEW."target_object_type" IN ('Document', 'SourceRequirement')
    )
  ) THEN
    RAISE EXCEPTION 'disallowed endpoint pair for relationship type %', NEW."type";
  END IF;

  source_pin_required := NEW."source_object_type" IN (
    'Document','WorkItem','EvidenceBundle','Decision','Risk','ConfigurationBaseline'
  ) AND (
    rule."is_governance_traceability"
    OR rule."requires_pin_source"
    OR NEW."source_object_type" = ANY(rule."required_source_pin_types")
  );
  target_pin_required := NEW."target_object_type" IN (
    'Document','WorkItem','EvidenceBundle','Decision','Risk','ConfigurationBaseline'
  ) AND (
    rule."is_governance_traceability"
    OR rule."requires_pin_target"
    OR NEW."target_object_type" = ANY(rule."required_target_pin_types")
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

-- ---------------------------------------------------------------------------
-- Stable advisory-lock namespaces shared by every writer of the state read by
-- traveler release/association/disposition.
-- ---------------------------------------------------------------------------

CREATE FUNCTION mes3_lock_key(value TEXT)
RETURNS BIGINT LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT ('x' || substr(md5(value), 1, 16))::bit(64)::bigint;
$$;

CREATE FUNCTION mes3_lock_configuration_baseline_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-baseline-set|' || NEW."project_id"::text || '|'
      || NEW."requirement_set_id"::text
  ));
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_configuration_baselines_lock
BEFORE INSERT ON "configuration_baselines"
FOR EACH ROW EXECUTE FUNCTION mes3_lock_configuration_baseline_insert();

CREATE FUNCTION mes3_lock_baseline_impact_batch_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-baseline|' || NEW."baseline_id"::text
  ));
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_baseline_impact_batches_lock
BEFORE INSERT ON "baseline_impact_batches"
FOR EACH ROW EXECUTE FUNCTION mes3_lock_baseline_impact_batch_insert();

CREATE FUNCTION mes3_lock_baseline_impact_item_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  baseline_id UUID;
BEGIN
  SELECT batch."baseline_id" INTO baseline_id
    FROM "baseline_impact_batches" batch
   WHERE batch."organization_id" = NEW."organization_id"
     AND batch."baseline_impact_batch_id" = NEW."batch_id";
  IF baseline_id IS NULL THEN
    RAISE EXCEPTION 'Baseline impact item batch is missing from the tenant';
  END IF;
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-baseline|' || baseline_id::text
  ));
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_baseline_impact_items_lock
BEFORE INSERT ON "baseline_impact_items"
FOR EACH ROW EXECUTE FUNCTION mes3_lock_baseline_impact_item_insert();

CREATE FUNCTION mes3_lock_document_revision_write()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    OLD."organization_id"::text || '|mes3-document-revision|' || OLD."document_revision_id"::text
  ));
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER mes3_document_revisions_lock
BEFORE UPDATE OR DELETE ON "document_revisions"
FOR EACH ROW EXECUTE FUNCTION mes3_lock_document_revision_write();

CREATE FUNCTION mes3_guard_derivation_relationship_state_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  revision RECORD;
BEGIN
  SELECT traveler.* INTO revision
    FROM "relationships" relationship
    JOIN "traveler_revisions" traveler
      ON traveler."organization_id" = relationship."organization_id"
     AND traveler."traveler_revision_id" = relationship."source_object_id"
   WHERE relationship."organization_id" = NEW."organization_id"
     AND relationship."relationship_id" = NEW."relationship_id"
     AND relationship."type" = 'DERIVES_FROM'
     AND relationship."source_object_type" = 'TravelerRevision'
     AND relationship."target_object_type" = 'ConfigurationBaseline';
  IF revision."traveler_revision_id" IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || revision."definition_id"::text
  ));
  SELECT traveler.* INTO revision
    FROM "traveler_revisions" traveler
   WHERE traveler."organization_id" = NEW."organization_id"
     AND traveler."traveler_revision_id" = revision."traveler_revision_id";
  IF revision."state" <> 'DRAFT' THEN
    RAISE EXCEPTION 'Released traveler derivation relationship state is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_a_derivation_relationship_state_guard
BEFORE INSERT ON "relationship_state_events"
FOR EACH ROW EXECUTE FUNCTION mes3_guard_derivation_relationship_state_insert();

CREATE FUNCTION mes3_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_a_definitions_capture_txid
BEFORE INSERT OR UPDATE ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_revisions_capture_txid
BEFORE INSERT OR UPDATE ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_operations_capture_txid
BEFORE INSERT OR UPDATE ON "traveler_revision_operations"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_instances_capture_txid
BEFORE INSERT ON "traveler_instances"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_bindings_capture_txid
BEFORE INSERT ON "traveler_instance_revision_bindings"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_erp_observations_capture_txid
BEFORE INSERT ON "traveler_erp_work_order_observations"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_erp_associations_capture_txid
BEFORE INSERT ON "traveler_erp_work_order_associations"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();
CREATE TRIGGER mes3_a_dispositions_capture_txid
BEFORE INSERT ON "traveler_supersession_dispositions"
FOR EACH ROW EXECUTE FUNCTION mes3_capture_transaction_id();

CREATE FUNCTION mes3_validate_definition_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || NEW."traveler_definition_id"::text
  ));
  IF NEW."current_released_revision_id" IS NOT NULL THEN
    RAISE EXCEPTION 'A traveler definition release pointer is database-controlled';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_definitions_insert_validate
BEFORE INSERT ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_definition_insert();

CREATE FUNCTION mes3_validate_revision_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  definition_family TEXT;
  previous_definition UUID;
  previous_number INTEGER;
  previous_state "traveler_revision_state";
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || NEW."definition_id"::text
  ));

  IF NEW."state" <> 'DRAFT'
     OR NEW."derivation_relationship_id" IS NOT NULL
     OR NEW."released_at" IS NOT NULL
     OR NEW."released_by_person_id" IS NOT NULL
     OR NEW."released_by_session_id" IS NOT NULL
     OR NEW."superseded_at" IS NOT NULL
     OR NEW."superseded_by_revision_id" IS NOT NULL
     OR NEW."superseded_by_person_id" IS NOT NULL
     OR NEW."superseded_by_session_id" IS NOT NULL THEN
    RAISE EXCEPTION 'Traveler revisions are created only as unreleased DRAFT records';
  END IF;

  SELECT definition."process_family" INTO definition_family
    FROM "traveler_definitions" definition
   WHERE definition."organization_id" = NEW."organization_id"
     AND definition."project_id" = NEW."project_id"
     AND definition."traveler_definition_id" = NEW."definition_id";
  IF definition_family IS NULL OR definition_family <> NEW."process_family" THEN
    RAISE EXCEPTION 'Traveler revision definition/project/process-family binding is invalid';
  END IF;

  IF NEW."revision_number" = 1 THEN
    IF NEW."previous_revision_id" IS NOT NULL THEN
      RAISE EXCEPTION 'The first traveler revision cannot name a predecessor';
    END IF;
  ELSE
    IF NEW."previous_revision_id" IS NULL THEN
      RAISE EXCEPTION 'A successor traveler revision requires its exact predecessor';
    END IF;
    SELECT previous."definition_id", previous."revision_number", previous."state"
      INTO previous_definition, previous_number, previous_state
      FROM "traveler_revisions" previous
     WHERE previous."organization_id" = NEW."organization_id"
       AND previous."project_id" = NEW."project_id"
       AND previous."traveler_revision_id" = NEW."previous_revision_id";
    IF previous_definition IS NULL
       OR previous_definition <> NEW."definition_id"
       OR previous_number <> NEW."revision_number" - 1
       OR previous_state <> 'RELEASED' THEN
      RAISE EXCEPTION 'Traveler successor must follow the current released revision by one';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_revisions_insert_validate
BEFORE INSERT ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_revision_insert();

CREATE FUNCTION mes3_validate_operation_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_definition UUID;
  parent_state "traveler_revision_state";
  predecessor JSONB;
  predecessor_value INTEGER;
BEGIN
  SELECT revision."definition_id", revision."state"
    INTO parent_definition, parent_state
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."traveler_revision_id" = NEW."revision_id";
  IF parent_definition IS NULL THEN
    RAISE EXCEPTION 'Traveler operation parent revision is missing from the project';
  END IF;

  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || parent_definition::text
  ));
  SELECT revision."state" INTO parent_state
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."traveler_revision_id" = NEW."revision_id";
  IF parent_state <> 'DRAFT' THEN
    RAISE EXCEPTION 'Traveler operations cannot be appended after release';
  END IF;

  FOR predecessor IN SELECT value FROM jsonb_array_elements(NEW."predecessor_sequences")
  LOOP
    IF jsonb_typeof(predecessor) <> 'number'
       OR predecessor::text !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Traveler predecessor sequences must be positive integers';
    END IF;
    predecessor_value := predecessor::text::integer;
    IF predecessor_value >= NEW."sequence" THEN
      RAISE EXCEPTION 'Traveler predecessor sequences must precede their operation';
    END IF;
  END LOOP;
  IF (
    SELECT count(*) FROM jsonb_array_elements(NEW."predecessor_sequences")
  ) <> (
    SELECT count(DISTINCT value) FROM jsonb_array_elements(NEW."predecessor_sequences")
  ) THEN
    RAISE EXCEPTION 'Traveler predecessor sequences cannot contain duplicates';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_operations_insert_validate
BEFORE INSERT ON "traveler_revision_operations"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_operation_insert();

CREATE FUNCTION mes3_guard_operation_update_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  operation_row "traveler_revision_operations"%ROWTYPE;
  parent_definition UUID;
  parent_state "traveler_revision_state";
  predecessor JSONB;
  predecessor_value INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    operation_row := OLD;
  ELSE
    operation_row := NEW;
  END IF;
  SELECT revision."definition_id", revision."state"
    INTO parent_definition, parent_state
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = operation_row."organization_id"
     AND revision."project_id" = operation_row."project_id"
     AND revision."traveler_revision_id" = operation_row."revision_id";
  IF parent_definition IS NULL THEN
    RAISE EXCEPTION 'Traveler operation parent revision is missing from the project';
  END IF;
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    operation_row."organization_id"::text || '|mes3-definition|' || parent_definition::text
  ));
  SELECT revision."state" INTO parent_state
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = operation_row."organization_id"
     AND revision."project_id" = operation_row."project_id"
     AND revision."traveler_revision_id" = operation_row."revision_id";
  IF parent_state <> 'DRAFT' THEN
    RAISE EXCEPTION 'Released or superseded traveler operations are immutable';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF to_jsonb(NEW)
       - 'operation_kind' - 'display_id' - 'instruction_document_id'
       - 'instruction_revision_id' - 'mandatory' - 'predecessor_sequences'
       - 'process_baseline_json' - 'transaction_id'
     IS DISTINCT FROM
     to_jsonb(OLD)
       - 'operation_kind' - 'display_id' - 'instruction_document_id'
       - 'instruction_revision_id' - 'mandatory' - 'predecessor_sequences'
       - 'process_baseline_json' - 'transaction_id' THEN
    RAISE EXCEPTION 'Traveler operation identity and parent binding are immutable';
  END IF;
  FOR predecessor IN SELECT value FROM jsonb_array_elements(NEW."predecessor_sequences")
  LOOP
    IF jsonb_typeof(predecessor) <> 'number'
       OR predecessor::text !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Traveler predecessor sequences must be positive integers';
    END IF;
    predecessor_value := predecessor::text::integer;
    IF predecessor_value >= NEW."sequence" THEN
      RAISE EXCEPTION 'Traveler predecessor sequences must precede their operation';
    END IF;
  END LOOP;
  IF (
    SELECT count(*) FROM jsonb_array_elements(NEW."predecessor_sequences")
  ) <> (
    SELECT count(DISTINCT value) FROM jsonb_array_elements(NEW."predecessor_sequences")
  ) THEN
    RAISE EXCEPTION 'Traveler predecessor sequences cannot contain duplicates';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_operations_update_delete_guard
BEFORE UPDATE OR DELETE ON "traveler_revision_operations"
FOR EACH ROW EXECUTE FUNCTION mes3_guard_operation_update_delete();

CREATE FUNCTION mes3_revision_content_digest(
  revision_organization_id UUID,
  revision_row_id UUID,
  baseline_row_id UUID
) RETURNS TEXT LANGUAGE sql STABLE STRICT AS $$
  SELECT encode(
    digest(
      convert_to(
        forgeops_pa_canonical_json_text(
          jsonb_build_object(
            'processBaselineId', baseline_row_id,
            'operations', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'sequence', operation."sequence",
                  'operationKind', operation."operation_kind",
                  'displayId', operation."display_id",
                  'instructionDocumentId', operation."instruction_document_id",
                  'instructionRevisionId', operation."instruction_revision_id",
                  'mandatory', operation."mandatory",
                  'predecessorSequences', operation."predecessor_sequences",
                  'processBaseline', operation."process_baseline_json"
                ) ORDER BY operation."sequence"
              )
                FROM "traveler_revision_operations" operation
               WHERE operation."organization_id" = revision_organization_id
                 AND operation."revision_id" = revision_row_id
            ), '[]'::jsonb)
          )
        ),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

CREATE FUNCTION mes3_guard_definition_update()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  released RECORD;
  predecessor RECORD;
BEGIN
  IF to_jsonb(NEW) - 'current_released_revision_id' - 'updated_at' - 'transaction_id'
     IS DISTINCT FROM
     to_jsonb(OLD) - 'current_released_revision_id' - 'updated_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'Traveler definition identity/content is immutable';
  END IF;
  IF NEW."current_released_revision_id" IS NULL
     OR NEW."current_released_revision_id" IS NOT DISTINCT FROM OLD."current_released_revision_id" THEN
    RAISE EXCEPTION 'Traveler definition release pointer may only advance to a new release';
  END IF;

  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || NEW."traveler_definition_id"::text
  ));

  SELECT revision.*
    INTO released
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."traveler_revision_id" = NEW."current_released_revision_id";
  IF released."definition_id" IS NULL
     OR released."definition_id" <> NEW."traveler_definition_id"
     OR released."state" <> 'RELEASED'
     OR released."transaction_id" <> txid_current()
     OR released."previous_revision_id" IS DISTINCT FROM OLD."current_released_revision_id" THEN
    RAISE EXCEPTION 'Traveler definition current release pointer is inconsistent';
  END IF;

  IF OLD."current_released_revision_id" IS NOT NULL THEN
    SELECT revision.* INTO predecessor
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."project_id" = NEW."project_id"
       AND revision."traveler_revision_id" = OLD."current_released_revision_id";
    IF predecessor."traveler_revision_id" IS NULL
       OR predecessor."state" <> 'SUPERSEDED'
       OR predecessor."superseded_by_revision_id" <> released."traveler_revision_id"
       OR predecessor."superseded_by_person_id" <> released."released_by_person_id"
       OR predecessor."superseded_by_session_id" <> released."released_by_session_id"
       OR predecessor."transaction_id" <> released."transaction_id" THEN
      RAISE EXCEPTION 'Traveler definition pointer advance lacks its atomic predecessor supersession';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_definitions_update_guard
BEFORE UPDATE ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION mes3_guard_definition_update();

CREATE FUNCTION mes3_guard_revision_update()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  baseline RECORD;
  definition_current UUID;
  previous RECORD;
  operation_count INTEGER;
  operation_min INTEGER;
  operation_max INTEGER;
  operation_row RECORD;
  predecessor_value INTEGER;
  expected_digest TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-definition|' || NEW."definition_id"::text
  ));

  IF OLD."state" = 'DRAFT' AND NEW."state" = 'DRAFT' THEN
    IF to_jsonb(NEW) - 'process_baseline_id' - 'content_digest_sha256' - 'updated_at' - 'transaction_id'
       IS DISTINCT FROM
       to_jsonb(OLD) - 'process_baseline_id' - 'content_digest_sha256' - 'updated_at' - 'transaction_id' THEN
      RAISE EXCEPTION 'Only draft baseline/content may be revised before release';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."state" = 'RELEASED' AND NEW."state" = 'SUPERSEDED' THEN
    IF to_jsonb(NEW)
         - 'state' - 'superseded_at' - 'superseded_by_revision_id'
         - 'superseded_by_person_id' - 'superseded_by_session_id'
         - 'updated_at' - 'transaction_id'
       IS DISTINCT FROM
       to_jsonb(OLD)
         - 'state' - 'superseded_at' - 'superseded_by_revision_id'
         - 'superseded_by_person_id' - 'superseded_by_session_id'
         - 'updated_at' - 'transaction_id'
       OR NEW."superseded_at" IS NULL
       OR NEW."superseded_by_revision_id" IS NULL
       OR NEW."superseded_by_person_id" IS NULL
       OR NEW."superseded_by_session_id" IS NULL THEN
      RAISE EXCEPTION 'Controlled traveler predecessor supersession is malformed';
    END IF;

    SELECT definition."current_released_revision_id" INTO definition_current
      FROM "traveler_definitions" definition
     WHERE definition."organization_id" = NEW."organization_id"
       AND definition."project_id" = NEW."project_id"
       AND definition."traveler_definition_id" = NEW."definition_id";
    SELECT successor.* INTO previous
      FROM "traveler_revisions" successor
     WHERE successor."organization_id" = NEW."organization_id"
       AND successor."project_id" = NEW."project_id"
       AND successor."traveler_revision_id" = NEW."superseded_by_revision_id";
    IF definition_current IS DISTINCT FROM OLD."traveler_revision_id"
       OR previous."definition_id" IS NULL
       OR previous."definition_id" <> OLD."definition_id"
       OR previous."previous_revision_id" <> OLD."traveler_revision_id"
       OR previous."revision_number" <> OLD."revision_number" + 1
       OR previous."state" <> 'DRAFT' THEN
      RAISE EXCEPTION 'Traveler predecessor may only be superseded by its exact draft successor';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."state" <> 'DRAFT' OR NEW."state" <> 'RELEASED' THEN
    RAISE EXCEPTION 'Traveler revision content is immutable; only DRAFT to RELEASED is permitted';
  END IF;
  IF to_jsonb(NEW)
       - 'state' - 'derivation_relationship_id' - 'released_at'
       - 'released_by_person_id' - 'released_by_session_id'
       - 'updated_at' - 'transaction_id'
     IS DISTINCT FROM
     to_jsonb(OLD)
       - 'state' - 'derivation_relationship_id' - 'released_at'
       - 'released_by_person_id' - 'released_by_session_id'
       - 'updated_at' - 'transaction_id' THEN
    RAISE EXCEPTION 'Traveler revision content cannot change during release';
  END IF;
  IF NEW."derivation_relationship_id" IS NULL
     OR NEW."released_by_person_id" IS NULL
     OR NEW."released_by_session_id" IS NULL THEN
    RAISE EXCEPTION 'Traveler release requires derivation, actor, and authenticated session';
  END IF;

  SELECT baseline_row.* INTO baseline
    FROM "configuration_baselines" baseline_row
   WHERE baseline_row."organization_id" = NEW."organization_id"
     AND baseline_row."project_id" = NEW."project_id"
     AND baseline_row."configuration_baseline_id" = NEW."process_baseline_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Traveler release baseline is missing or outside organization/project';
  END IF;

  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-baseline-set|' || NEW."project_id"::text || '|'
      || baseline."requirement_set_id"::text
  ));
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-baseline|' || NEW."process_baseline_id"::text
  ));

  SELECT baseline_row.* INTO baseline
    FROM "configuration_baselines" baseline_row
   WHERE baseline_row."organization_id" = NEW."organization_id"
     AND baseline_row."project_id" = NEW."project_id"
     AND baseline_row."configuration_baseline_id" = NEW."process_baseline_id";
  IF baseline."purpose" <> 'RELEASE' THEN
    RAISE EXCEPTION 'Traveler release requires a RELEASE-purpose ConfigurationBaseline';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "configuration_baselines" newer
     WHERE newer."organization_id" = baseline."organization_id"
       AND newer."project_id" = baseline."project_id"
       AND newer."requirement_set_id" = baseline."requirement_set_id"
       AND newer."purpose" = 'RELEASE'
       AND (
         newer."captured_at" > baseline."captured_at"
         OR (
           newer."captured_at" = baseline."captured_at"
           AND newer."configuration_baseline_id" > baseline."configuration_baseline_id"
         )
       )
  ) THEN
    RAISE EXCEPTION 'Traveler release baseline has been superseded by a newer RELEASE baseline';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM "baseline_impact_batches" batch
     WHERE batch."organization_id" = NEW."organization_id"
       AND batch."baseline_id" = NEW."process_baseline_id"
       AND batch."status" IN ('PENDING', 'RUNNING', 'TRUNCATED')
  ) THEN
    RAISE EXCEPTION 'Traveler release baseline impact evaluation is incomplete or indeterminate';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM "baseline_impact_batches" batch
      JOIN "baseline_impact_items" item
        ON item."organization_id" = batch."organization_id"
       AND item."batch_id" = batch."baseline_impact_batch_id"
     WHERE batch."organization_id" = NEW."organization_id"
       AND batch."baseline_id" = NEW."process_baseline_id"
  ) THEN
    RAISE EXCEPTION 'Traveler release baseline has an open BaselineImpactItem';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM "relationships" relationship
      JOIN LATERAL (
        SELECT state_event."action",
               state_event."actor_person_id",
               state_event."actor_session_id",
               state_event."transaction_id"
          FROM "relationship_state_events" state_event
         WHERE state_event."organization_id" = relationship."organization_id"
           AND state_event."relationship_id" = relationship."relationship_id"
         ORDER BY state_event."effective_at" DESC,
                  state_event."created_at" DESC,
                  state_event."relationship_state_event_id" DESC
         LIMIT 1
      ) latest_state
        ON latest_state."action" = 'ACTIVATE'
       AND latest_state."actor_person_id" = NEW."released_by_person_id"
       AND latest_state."actor_session_id" = NEW."released_by_session_id"
       AND latest_state."transaction_id" = NEW."transaction_id"
     WHERE relationship."organization_id" = NEW."organization_id"
       AND relationship."relationship_id" = NEW."derivation_relationship_id"
       AND relationship."type" = 'DERIVES_FROM'
       AND relationship."created_by_person_id" = NEW."released_by_person_id"
       AND relationship."created_by_session_id" = NEW."released_by_session_id"
       AND relationship."transaction_id" = NEW."transaction_id"
       AND relationship."source_object_type" = 'TravelerRevision'
       AND relationship."source_object_id" = NEW."traveler_revision_id"
       AND relationship."source_revision_kind" IS NULL
       AND relationship."source_revision_ref" IS NULL
       AND relationship."target_object_type" = 'ConfigurationBaseline'
       AND relationship."target_object_id" = NEW."process_baseline_id"
       AND relationship."target_revision_kind" = 'CONFIGURATION_BASELINE'
       AND relationship."target_revision_ref" = jsonb_build_object(
         'kind', 'CONFIGURATION_BASELINE',
         'baselineId', NEW."process_baseline_id"
       )
  ) THEN
    RAISE EXCEPTION 'Traveler release derivation relationship/baseline pin is inconsistent';
  END IF;

  SELECT count(*), min(operation."sequence"), max(operation."sequence")
    INTO operation_count, operation_min, operation_max
    FROM "traveler_revision_operations" operation
   WHERE operation."organization_id" = NEW."organization_id"
     AND operation."revision_id" = NEW."traveler_revision_id";
  IF operation_count = 0 OR operation_min <> 1 OR operation_max <> operation_count THEN
    RAISE EXCEPTION 'Traveler release operations must be non-empty and contiguous from sequence 1';
  END IF;

  FOR operation_row IN
    SELECT operation.*
      FROM "traveler_revision_operations" operation
     WHERE operation."organization_id" = NEW."organization_id"
       AND operation."revision_id" = NEW."traveler_revision_id"
     ORDER BY operation."instruction_revision_id", operation."sequence"
  LOOP
    FOR predecessor_value IN
      SELECT value::text::integer
        FROM jsonb_array_elements(operation_row."predecessor_sequences")
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM "traveler_revision_operations" predecessor
         WHERE predecessor."organization_id" = NEW."organization_id"
           AND predecessor."revision_id" = NEW."traveler_revision_id"
           AND predecessor."sequence" = predecessor_value
           AND predecessor."sequence" < operation_row."sequence"
      ) THEN
        RAISE EXCEPTION 'Traveler operation predecessor is missing or not earlier';
      END IF;
    END LOOP;

    PERFORM pg_advisory_xact_lock(mes3_lock_key(
      NEW."organization_id"::text || '|mes3-document-revision|'
        || operation_row."instruction_revision_id"::text
    ));
    PERFORM 1
      FROM "document_revisions" instruction
     WHERE instruction."organization_id" = NEW."organization_id"
       AND instruction."document_id" = operation_row."instruction_document_id"
       AND instruction."document_revision_id" = operation_row."instruction_revision_id"
       AND instruction."state" = 'RELEASED'
       AND instruction."released_at" IS NOT NULL
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Traveler operation instruction revision is not exactly RELEASED';
    END IF;
  END LOOP;

  expected_digest := mes3_revision_content_digest(
    NEW."organization_id", NEW."traveler_revision_id", NEW."process_baseline_id"
  );
  IF NEW."content_digest_sha256" <> expected_digest THEN
    RAISE EXCEPTION 'Traveler revision content digest does not match authoritative content';
  END IF;

  SELECT definition."current_released_revision_id" INTO definition_current
    FROM "traveler_definitions" definition
   WHERE definition."organization_id" = NEW."organization_id"
     AND definition."project_id" = NEW."project_id"
     AND definition."traveler_definition_id" = NEW."definition_id"
   FOR UPDATE;

  IF NEW."previous_revision_id" IS NULL THEN
    IF NEW."revision_number" <> 1 OR definition_current IS NOT NULL THEN
      RAISE EXCEPTION 'Only the first traveler release may omit a predecessor';
    END IF;
  ELSE
    SELECT previous_revision.* INTO previous
      FROM "traveler_revisions" previous_revision
     WHERE previous_revision."organization_id" = NEW."organization_id"
       AND previous_revision."project_id" = NEW."project_id"
       AND previous_revision."traveler_revision_id" = NEW."previous_revision_id"
     FOR UPDATE;
    IF previous."definition_id" IS NULL
       OR previous."definition_id" <> NEW."definition_id"
       OR previous."revision_number" <> NEW."revision_number" - 1
       OR previous."state" <> 'SUPERSEDED'
       OR previous."superseded_by_revision_id" <> NEW."traveler_revision_id"
       OR previous."superseded_by_person_id" <> NEW."released_by_person_id"
       OR previous."superseded_by_session_id" <> NEW."released_by_session_id"
       OR previous."transaction_id" <> NEW."transaction_id"
       OR definition_current IS DISTINCT FROM previous."traveler_revision_id" THEN
      RAISE EXCEPTION 'Traveler successor release does not atomically follow the current predecessor';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_revisions_update_guard
BEFORE UPDATE ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION mes3_guard_revision_update();

-- The store writes predecessor, release, and definition pointer in a deliberate
-- order.  These deferred checks make the three writes one indivisible database
-- transition while allowing that order and rejecting partial direct SQL.
CREATE FUNCTION mes3_require_release_transaction_integrity()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  definition_pointer UUID;
  released RECORD;
  predecessor RECORD;
BEGIN
  IF TG_TABLE_NAME = 'traveler_definitions' THEN
    IF TG_OP <> 'UPDATE' THEN
      RETURN NEW;
    END IF;
    SELECT revision.* INTO released
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."project_id" = NEW."project_id"
       AND revision."traveler_revision_id" = NEW."current_released_revision_id";
    IF released."definition_id" IS NULL
       OR released."definition_id" <> NEW."traveler_definition_id"
       OR released."state" <> 'RELEASED'
       OR released."transaction_id" <> NEW."transaction_id"
       OR released."previous_revision_id" IS DISTINCT FROM OLD."current_released_revision_id" THEN
      RAISE EXCEPTION 'Traveler definition release pointer was not advanced by its release transaction';
    END IF;
    RETURN NEW;
  END IF;

  SELECT definition."current_released_revision_id" INTO definition_pointer
    FROM "traveler_definitions" definition
   WHERE definition."organization_id" = NEW."organization_id"
     AND definition."project_id" = NEW."project_id"
     AND definition."traveler_definition_id" = NEW."definition_id";

  IF OLD."state" = 'DRAFT' AND NEW."state" = 'RELEASED' THEN
    IF definition_pointer IS DISTINCT FROM NEW."traveler_revision_id" THEN
      RAISE EXCEPTION 'Traveler release transaction did not advance the definition pointer';
    END IF;
    IF NEW."previous_revision_id" IS NOT NULL THEN
      SELECT revision.* INTO predecessor
        FROM "traveler_revisions" revision
       WHERE revision."organization_id" = NEW."organization_id"
         AND revision."project_id" = NEW."project_id"
         AND revision."traveler_revision_id" = NEW."previous_revision_id";
      IF predecessor."traveler_revision_id" IS NULL
         OR predecessor."state" <> 'SUPERSEDED'
         OR predecessor."superseded_by_revision_id" <> NEW."traveler_revision_id"
         OR predecessor."superseded_by_person_id" <> NEW."released_by_person_id"
         OR predecessor."superseded_by_session_id" <> NEW."released_by_session_id"
         OR predecessor."transaction_id" <> NEW."transaction_id" THEN
        RAISE EXCEPTION 'Traveler release transaction did not atomically supersede its predecessor';
      END IF;
    END IF;
  ELSIF OLD."state" = 'RELEASED' AND NEW."state" = 'SUPERSEDED' THEN
    SELECT revision.* INTO released
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."project_id" = NEW."project_id"
       AND revision."traveler_revision_id" = NEW."superseded_by_revision_id";
    IF released."traveler_revision_id" IS NULL
       OR released."state" <> 'RELEASED'
       OR released."definition_id" <> NEW."definition_id"
       OR released."previous_revision_id" <> NEW."traveler_revision_id"
       OR released."released_by_person_id" <> NEW."superseded_by_person_id"
       OR released."released_by_session_id" <> NEW."superseded_by_session_id"
       OR released."transaction_id" <> NEW."transaction_id"
       OR definition_pointer IS DISTINCT FROM released."traveler_revision_id" THEN
      RAISE EXCEPTION 'Traveler predecessor supersession was not completed by its successor release';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes3_revisions_require_release_transaction
AFTER UPDATE ON "traveler_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_release_transaction_integrity();

CREATE CONSTRAINT TRIGGER mes3_definitions_require_release_transaction
AFTER UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_release_transaction_integrity();

CREATE FUNCTION mes3_validate_instance_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-instance|' || NEW."traveler_instance_id"::text
  ));
  IF NEW."state" <> 'PENDING_ASSOCIATION' OR NEW."cardinality" <> 'SERIALIZED_UNIT' THEN
    RAISE EXCEPTION 'Traveler instances begin PENDING_ASSOCIATION with one serialized unit';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_instances_insert_validate
BEFORE INSERT ON "traveler_instances"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_instance_insert();

CREATE FUNCTION mes3_validate_revision_binding_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  instance_definition UUID;
  target RECORD;
  latest RECORD;
  disposition RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-instance|' || NEW."traveler_instance_id"::text
  ));

  SELECT instance."definition_id" INTO instance_definition
    FROM "traveler_instances" instance
   WHERE instance."organization_id" = NEW."organization_id"
     AND instance."project_id" = NEW."project_id"
     AND instance."traveler_instance_id" = NEW."traveler_instance_id";
  SELECT revision.* INTO target
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."traveler_revision_id" = NEW."revision_id";
  IF instance_definition IS NULL
     OR target."definition_id" IS NULL
     OR target."definition_id" <> instance_definition
     OR target."state" <> 'RELEASED'
     OR NEW."content_digest_sha256" <> target."content_digest_sha256" THEN
    RAISE EXCEPTION 'Traveler revision binding target is not the exact released instance definition';
  END IF;

  SELECT binding.* INTO latest
    FROM "traveler_instance_revision_bindings" binding
   WHERE binding."organization_id" = NEW."organization_id"
     AND binding."traveler_instance_id" = NEW."traveler_instance_id"
     AND NOT EXISTS (
       SELECT 1 FROM "traveler_instance_revision_bindings" successor
        WHERE successor."organization_id" = binding."organization_id"
          AND successor."traveler_instance_id" = binding."traveler_instance_id"
          AND successor."supersedes_binding_id" = binding."traveler_instance_revision_binding_id"
     )
   LIMIT 1;

  IF NEW."binding_kind" = 'INITIAL' THEN
    IF latest."traveler_instance_revision_binding_id" IS NOT NULL
       OR NEW."supersedes_binding_id" IS NOT NULL
       OR NEW."disposition_id" IS NOT NULL THEN
      RAISE EXCEPTION 'An INITIAL traveler revision binding must be the first and have no lineage';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "traveler_definitions" definition
       WHERE definition."organization_id" = NEW."organization_id"
         AND definition."project_id" = NEW."project_id"
         AND definition."traveler_definition_id" = instance_definition
         AND definition."current_released_revision_id" = NEW."revision_id"
    ) THEN
      RAISE EXCEPTION 'Initial traveler binding must use the definition current release';
    END IF;
  ELSE
    IF latest."traveler_instance_revision_binding_id" IS NULL
       OR NEW."supersedes_binding_id" <> latest."traveler_instance_revision_binding_id"
       OR NEW."disposition_id" IS NULL THEN
      RAISE EXCEPTION 'MIGRATION binding must supersede the exact current binding';
    END IF;
    SELECT disposition_row.* INTO disposition
      FROM "traveler_supersession_dispositions" disposition_row
     WHERE disposition_row."organization_id" = NEW."organization_id"
       AND disposition_row."project_id" = NEW."project_id"
       AND disposition_row."traveler_supersession_disposition_id" = NEW."disposition_id";
    IF disposition."traveler_instance_id" IS NULL
       OR disposition."traveler_instance_id" <> NEW."traveler_instance_id"
       OR disposition."disposition" <> 'MIGRATE_TO_NEW_REVISION'
       OR disposition."from_revision_id" <> latest."revision_id"
       OR disposition."target_revision_id" <> NEW."revision_id"
       OR disposition."actor_person_id" <> NEW."actor_person_id"
       OR disposition."actor_session_id" <> NEW."actor_session_id" THEN
      RAISE EXCEPTION 'MIGRATION binding does not match its authorized disposition';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_bindings_insert_validate
BEFORE INSERT ON "traveler_instance_revision_bindings"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_revision_binding_insert();

CREATE FUNCTION mes3_validate_observation_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-instance|' || NEW."traveler_instance_id"::text
  ));
  IF NEW."adapter_kind" <> 'ERP_WORK_ORDER' OR NEW."mode" <> 'READ_ONLY' THEN
    RAISE EXCEPTION 'MES3 ERP observations are read-only ERP_WORK_ORDER records';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_erp_observations_insert_validate
BEFORE INSERT ON "traveler_erp_work_order_observations"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_observation_insert();

CREATE FUNCTION mes3_validate_erp_association_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  instance_serial TEXT;
  observation RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-instance|' || NEW."traveler_instance_id"::text
  ));
  SELECT instance."serialized_unit_display_id" INTO instance_serial
    FROM "traveler_instances" instance
   WHERE instance."organization_id" = NEW."organization_id"
     AND instance."project_id" = NEW."project_id"
     AND instance."traveler_instance_id" = NEW."traveler_instance_id";
  SELECT observation_row.* INTO observation
    FROM "traveler_erp_work_order_observations" observation_row
   WHERE observation_row."organization_id" = NEW."organization_id"
     AND observation_row."project_id" = NEW."project_id"
     AND observation_row."traveler_erp_observation_id" = NEW."observation_id";

  IF instance_serial IS NULL
     OR observation."traveler_instance_id" IS NULL
     OR observation."traveler_instance_id" <> NEW."traveler_instance_id" THEN
    RAISE EXCEPTION 'ERP association observation is outside the instance scope';
  END IF;
  IF NEW."expected_external_work_order_id" <> observation."external_work_order_id"
     OR (
       NEW."expected_observed_revision" IS NOT NULL
       AND NEW."expected_observed_revision" <> observation."observed_revision"
     )
     OR NEW."observation_snapshot_digest_sha256" <> observation."snapshot_digest_sha256" THEN
    RAISE EXCEPTION 'ERP association immutable expectation/snapshot binding is contradictory';
  END IF;
  IF observation."adapter_kind" <> 'ERP_WORK_ORDER'
     OR observation."adapter_contract_version" <> 'forgeops-mes0-erp/1.0.0'
     OR observation."mode" <> 'READ_ONLY'
     OR observation."adapter_status" <> 'OK'
     OR observation."synchronization_status" <> 'CURRENT'
     OR observation."observed_revision" IS NULL
     OR length(trim(observation."observed_revision")) = 0
     OR observation."observed_status" IS NULL
     OR length(trim(observation."observed_status")) = 0
     OR observation."observation_time_source" = 'UNKNOWN'
     OR observation."observed_part_display_id" IS DISTINCT FROM instance_serial
     OR observation."observed_quantity" IS DISTINCT FROM 1::decimal
     OR upper(observation."observed_quantity_unit") <> 'EA'
     OR abs(extract(epoch FROM (
       observation."forgeops_committed_at" - observation."observation_time"
     ))) > 300
     OR (
       observation."expected_observed_revision" IS NOT NULL
       AND observation."expected_observed_revision" <> observation."observed_revision"
     ) THEN
    RAISE EXCEPTION 'ERP observation is unresolved, stale, malformed, unbound, or contradictory';
  END IF;
  NEW."associated_at" := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_erp_associations_insert_validate
BEFORE INSERT ON "traveler_erp_work_order_associations"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_erp_association_insert();

CREATE FUNCTION mes3_validate_disposition_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  instance_definition UUID;
  latest RECORD;
  source RECORD;
  target RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(mes3_lock_key(
    NEW."organization_id"::text || '|mes3-instance|' || NEW."traveler_instance_id"::text
  ));
  SELECT instance."definition_id" INTO instance_definition
    FROM "traveler_instances" instance
   WHERE instance."organization_id" = NEW."organization_id"
     AND instance."project_id" = NEW."project_id"
     AND instance."traveler_instance_id" = NEW."traveler_instance_id";
  SELECT binding.* INTO latest
    FROM "traveler_instance_revision_bindings" binding
   WHERE binding."organization_id" = NEW."organization_id"
     AND binding."traveler_instance_id" = NEW."traveler_instance_id"
     AND NOT EXISTS (
       SELECT 1 FROM "traveler_instance_revision_bindings" successor
        WHERE successor."organization_id" = binding."organization_id"
          AND successor."traveler_instance_id" = binding."traveler_instance_id"
          AND successor."supersedes_binding_id" = binding."traveler_instance_revision_binding_id"
     )
   LIMIT 1;
  SELECT revision.* INTO source
    FROM "traveler_revisions" revision
   WHERE revision."organization_id" = NEW."organization_id"
     AND revision."project_id" = NEW."project_id"
     AND revision."traveler_revision_id" = NEW."from_revision_id";

  IF instance_definition IS NULL
     OR latest."revision_id" IS NULL
     OR latest."revision_id" <> NEW."from_revision_id"
     OR source."definition_id" IS NULL
     OR source."definition_id" <> instance_definition
     OR source."state" <> 'SUPERSEDED' THEN
    RAISE EXCEPTION 'Supersession disposition must address the instance current superseded revision';
  END IF;

  IF NEW."disposition" = 'MIGRATE_TO_NEW_REVISION' THEN
    SELECT revision.* INTO target
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."project_id" = NEW."project_id"
       AND revision."traveler_revision_id" = NEW."target_revision_id";
    IF target."definition_id" IS NULL
       OR target."definition_id" <> instance_definition
       OR target."state" <> 'RELEASED'
       OR target."revision_number" <= source."revision_number"
       OR NOT EXISTS (
         SELECT 1 FROM "traveler_definitions" definition
          WHERE definition."organization_id" = NEW."organization_id"
            AND definition."project_id" = NEW."project_id"
            AND definition."traveler_definition_id" = instance_definition
            AND definition."current_released_revision_id" = NEW."target_revision_id"
       ) THEN
      RAISE EXCEPTION 'Migration disposition target must be the newer current released revision';
    END IF;
  END IF;
  NEW."committed_at" := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes3_b_dispositions_insert_validate
BEFORE INSERT ON "traveler_supersession_dispositions"
FOR EACH ROW EXECUTE FUNCTION mes3_validate_disposition_insert();

-- Deferred cross-row completeness lets stores insert parent/history rows in
-- either order while still rejecting incomplete direct-SQL transactions.
CREATE FUNCTION mes3_require_initial_binding()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (
    SELECT count(*)
      FROM "traveler_instance_revision_bindings" binding
     WHERE binding."organization_id" = NEW."organization_id"
       AND binding."traveler_instance_id" = NEW."traveler_instance_id"
       AND binding."binding_kind" = 'INITIAL'
  ) <> 1 THEN
    RAISE EXCEPTION 'Traveler instance requires exactly one INITIAL revision binding';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes3_instances_require_initial_binding
AFTER INSERT ON "traveler_instances"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_initial_binding();

CREATE FUNCTION mes3_require_migration_binding()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."disposition" = 'MIGRATE_TO_NEW_REVISION' AND NOT EXISTS (
    SELECT 1 FROM "traveler_instance_revision_bindings" binding
     WHERE binding."organization_id" = NEW."organization_id"
       AND binding."traveler_instance_id" = NEW."traveler_instance_id"
       AND binding."binding_kind" = 'MIGRATION'
       AND binding."disposition_id" = NEW."traveler_supersession_disposition_id"
       AND binding."revision_id" = NEW."target_revision_id"
  ) THEN
    RAISE EXCEPTION 'MIGRATE_TO_NEW_REVISION requires its append-only binding in the same transaction';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes3_dispositions_require_migration_binding
AFTER INSERT ON "traveler_supersession_dispositions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_migration_binding();

-- ---------------------------------------------------------------------------
-- Exact same-transaction ActivityEvent enforcement. Child/history rows reuse
-- the aggregate command's event, but actor/session/object/transaction must all
-- match exactly; no nullable-actor bypass and no time-window approximation.
-- ---------------------------------------------------------------------------

CREATE FUNCTION mes3_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_action TEXT;
  expected_object_type TEXT;
  expected_object_id UUID;
  expected_actor UUID;
  expected_session UUID;
  row_organization_id UUID;
  row_transaction_id BIGINT;
  actor_from_event BOOLEAN := false;
  revision_id UUID;
  parent RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    row_organization_id := OLD."organization_id";
    row_transaction_id := txid_current();
  ELSE
    row_organization_id := NEW."organization_id";
    row_transaction_id := NEW."transaction_id";
  END IF;

  IF TG_TABLE_NAME = 'traveler_definitions' THEN
    IF TG_OP = 'INSERT' THEN
      expected_action := 'mes.traveler.draft';
      expected_object_type := 'TravelerDefinition';
      expected_object_id := NEW."traveler_definition_id";
      expected_actor := NEW."created_by_person_id";
      expected_session := NEW."created_by_session_id";
    ELSE
      SELECT revision."released_by_person_id", revision."released_by_session_id"
        INTO expected_actor, expected_session
        FROM "traveler_revisions" revision
       WHERE revision."organization_id" = NEW."organization_id"
         AND revision."traveler_revision_id" = NEW."current_released_revision_id";
      expected_action := 'mes.traveler.release';
      expected_object_type := 'TravelerDefinition';
      expected_object_id := NEW."traveler_definition_id";
    END IF;
  ELSIF TG_TABLE_NAME = 'traveler_revisions' THEN
    expected_object_type := 'TravelerRevision';
    IF TG_OP = 'INSERT' THEN
      expected_action := CASE
        WHEN NEW."previous_revision_id" IS NULL THEN 'mes.traveler.draft'
        ELSE 'mes.traveler.successor.create'
      END;
      expected_object_id := NEW."traveler_revision_id";
      expected_actor := NEW."created_by_person_id";
      expected_session := NEW."created_by_session_id";
    ELSIF OLD."state" = 'DRAFT' AND NEW."state" = 'DRAFT' THEN
      expected_action := 'mes.traveler.draft.update';
      expected_object_id := NEW."traveler_revision_id";
      actor_from_event := true;
    ELSIF OLD."state" = 'DRAFT' AND NEW."state" = 'RELEASED' THEN
      expected_action := 'mes.traveler.release';
      expected_object_id := NEW."traveler_revision_id";
      expected_actor := NEW."released_by_person_id";
      expected_session := NEW."released_by_session_id";
    ELSE
      expected_action := 'mes.traveler.supersede';
      expected_object_id := NEW."traveler_revision_id";
      expected_actor := NEW."superseded_by_person_id";
      expected_session := NEW."superseded_by_session_id";
    END IF;
  ELSIF TG_TABLE_NAME = 'traveler_revision_operations' THEN
    revision_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."revision_id" ELSE NEW."revision_id" END;
    SELECT revision.* INTO parent
      FROM "traveler_revisions" revision
     WHERE revision."organization_id" = row_organization_id
       AND revision."traveler_revision_id" = revision_id;
    expected_object_type := 'TravelerRevision';
    expected_object_id := revision_id;
    IF TG_OP <> 'INSERT' OR EXISTS (
      SELECT 1 FROM "activity_events" event
       WHERE event."organization_id" = row_organization_id
         AND event."action" = 'mes.traveler.draft.update'
         AND event."object_type" = 'TravelerRevision'
         AND event."object_id" = revision_id
         AND event."transaction_id" = row_transaction_id
    ) THEN
      expected_action := 'mes.traveler.draft.update';
      actor_from_event := true;
    ELSE
      expected_action := CASE
        WHEN parent."previous_revision_id" IS NULL THEN 'mes.traveler.draft'
        ELSE 'mes.traveler.successor.create'
      END;
      expected_actor := parent."created_by_person_id";
      expected_session := parent."created_by_session_id";
    END IF;
  ELSIF TG_TABLE_NAME = 'traveler_instances' THEN
    expected_action := 'mes.traveler.instantiate';
    expected_object_type := 'TravelerInstance';
    expected_object_id := NEW."traveler_instance_id";
    expected_actor := NEW."created_by_person_id";
    expected_session := NEW."created_by_session_id";
  ELSIF TG_TABLE_NAME = 'traveler_instance_revision_bindings' THEN
    IF NEW."binding_kind" = 'INITIAL' THEN
      expected_action := 'mes.traveler.revision.bind';
    ELSE
      expected_action := 'mes.traveler.revision.migrate';
    END IF;
    expected_object_type := 'TravelerInstanceRevisionBinding';
    expected_object_id := NEW."traveler_instance_revision_binding_id";
    expected_actor := NEW."actor_person_id";
    expected_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'traveler_erp_work_order_observations' THEN
    expected_action := 'mes.traveler.observe_erp';
    expected_object_type := 'TravelerErpWorkOrderObservation';
    expected_object_id := NEW."traveler_erp_observation_id";
    expected_actor := NEW."actor_person_id";
    expected_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'traveler_erp_work_order_associations' THEN
    expected_action := 'mes.traveler.associate_erp';
    expected_object_type := 'TravelerErpWorkOrderAssociation';
    expected_object_id := NEW."traveler_erp_association_id";
    expected_actor := NEW."actor_person_id";
    expected_session := NEW."actor_session_id";
  ELSIF TG_TABLE_NAME = 'traveler_supersession_dispositions' THEN
    expected_action := 'mes.traveler.disposition';
    expected_object_type := 'TravelerSupersessionDisposition';
    expected_object_id := NEW."traveler_supersession_disposition_id";
    expected_actor := NEW."actor_person_id";
    expected_session := NEW."actor_session_id";
  ELSE
    RETURN NEW;
  END IF;

  IF actor_from_event THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "activity_events" event
        JOIN "auth_sessions" session
          ON session."organization_id" = event."organization_id"
         AND session."person_id" = event."actor_person_id"
         AND session."auth_session_id" = event."actor_session_id"
       WHERE event."organization_id" = row_organization_id
         AND event."action" = expected_action
         AND event."object_type" = expected_object_type
         AND event."object_id" = expected_object_id
         AND event."actor_person_id" IS NOT NULL
         AND event."actor_session_id" IS NOT NULL
         AND event."transaction_id" = row_transaction_id
    ) THEN
      RAISE EXCEPTION '% requires authenticated ActivityEvent % in the same transaction',
        TG_TABLE_NAME, expected_action;
    END IF;
  ELSIF expected_actor IS NULL OR expected_session IS NULL OR NOT EXISTS (
    SELECT 1
      FROM "activity_events" event
      JOIN "auth_sessions" session
        ON session."organization_id" = event."organization_id"
       AND session."person_id" = event."actor_person_id"
       AND session."auth_session_id" = event."actor_session_id"
     WHERE event."organization_id" = row_organization_id
       AND event."action" = expected_action
       AND event."object_type" = expected_object_type
       AND event."object_id" = expected_object_id
       AND event."actor_person_id" = expected_actor
       AND event."actor_session_id" = expected_session
       AND event."transaction_id" = row_transaction_id
  ) THEN
    RAISE EXCEPTION '% requires exact ActivityEvent % in the same transaction',
      TG_TABLE_NAME, expected_action;
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER mes3_definitions_require_activity
AFTER INSERT OR UPDATE ON "traveler_definitions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_revisions_require_activity
AFTER INSERT OR UPDATE ON "traveler_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_operations_require_activity
AFTER INSERT OR UPDATE OR DELETE ON "traveler_revision_operations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_instances_require_activity
AFTER INSERT ON "traveler_instances"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_bindings_require_activity
AFTER INSERT ON "traveler_instance_revision_bindings"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_erp_observations_require_activity
AFTER INSERT ON "traveler_erp_work_order_observations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_erp_associations_require_activity
AFTER INSERT ON "traveler_erp_work_order_associations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();
CREATE CONSTRAINT TRIGGER mes3_dispositions_require_activity
AFTER INSERT ON "traveler_supersession_dispositions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION mes3_require_activity_event();

-- Final direct-SQL immutability boundary, including statement-level TRUNCATE.
CREATE FUNCTION mes3_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES3', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER mes3_definitions_no_delete
BEFORE DELETE ON "traveler_definitions"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_revisions_no_delete
BEFORE DELETE ON "traveler_revisions"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_instances_no_update_delete
BEFORE UPDATE OR DELETE ON "traveler_instances"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_bindings_no_update_delete
BEFORE UPDATE OR DELETE ON "traveler_instance_revision_bindings"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_erp_observations_no_update_delete
BEFORE UPDATE OR DELETE ON "traveler_erp_work_order_observations"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_erp_associations_no_update_delete
BEFORE UPDATE OR DELETE ON "traveler_erp_work_order_associations"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();
CREATE TRIGGER mes3_dispositions_no_update_delete
BEFORE UPDATE OR DELETE ON "traveler_supersession_dispositions"
FOR EACH ROW EXECUTE FUNCTION mes3_reject_immutable_mutation();

DO $$
DECLARE
  immutable_table TEXT;
BEGIN
  FOREACH immutable_table IN ARRAY ARRAY[
    'traveler_definitions',
    'traveler_revisions',
    'traveler_revision_operations',
    'traveler_instances',
    'traveler_instance_revision_bindings',
    'traveler_erp_work_order_observations',
    'traveler_erp_work_order_associations',
    'traveler_supersession_dispositions'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes3_reject_immutable_mutation()',
      'mes3_' || immutable_table || '_no_truncate',
      immutable_table
    );
  END LOOP;
END;
$$;
