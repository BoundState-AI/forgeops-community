-- MES5 genealogy, deterministic as-built, and acceptance (MEX-12..16,
-- MEX-12A). This migration adds a quality-traceability ledger. It never
-- calls an ERP adapter and has no inventory mutation path.

CREATE TYPE "mes5_identity_kind" AS ENUM ('SERIALIZED_UNIT', 'LOT_CONTROLLED');
CREATE TYPE "mes5_genealogy_edge_type" AS ENUM (
  'ISSUE', 'SPLIT', 'MERGE', 'CONSUME', 'ASSEMBLE', 'TRANSFORM', 'SCRAP', 'QUARANTINE'
);

CREATE TABLE "mes5_genealogy_identities" (
  "mes5_genealogy_identity_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "identity_kind" "mes5_identity_kind" NOT NULL,
  "display_id" VARCHAR(120) NOT NULL,
  "quantity_unit" VARCHAR(20) NOT NULL,
  "issued_quantity" NUMERIC(20,6) NOT NULL,
  "remaining_quantity" NUMERIC(20,6) NOT NULL,
  "consumed_quantity" NUMERIC(20,6) NOT NULL DEFAULT 0,
  "transferred_quantity" NUMERIC(20,6) NOT NULL DEFAULT 0,
  "scrapped_quantity" NUMERIC(20,6) NOT NULL DEFAULT 0,
  "quarantined_quantity" NUMERIC(20,6) NOT NULL DEFAULT 0,
  "serialized_unit_identity_id" UUID,
  "traveler_instance_id" UUID,
  "feedstock_lot_id" UUID,
  "marking_json" JSONB NOT NULL,
  "marking_known" BOOLEAN NOT NULL,
  "derived_from_genealogy" BOOLEAN NOT NULL DEFAULT FALSE,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes5_genealogy_identities_pkey" PRIMARY KEY ("mes5_genealogy_identity_id"),
  CONSTRAINT "mes5_genealogy_identities_quantities_check" CHECK (
    "issued_quantity" >= 0 AND "remaining_quantity" >= 0
    AND "consumed_quantity" >= 0 AND "transferred_quantity" >= 0
    AND "scrapped_quantity" >= 0 AND "quarantined_quantity" >= 0
    AND "issued_quantity" = "remaining_quantity" + "consumed_quantity"
      + "transferred_quantity" + "scrapped_quantity" + "quarantined_quantity"
  ),
  CONSTRAINT "mes5_genealogy_identities_source_check" CHECK (
    ("identity_kind" = 'SERIALIZED_UNIT'
      AND ("issued_quantity" = 0 OR "issued_quantity" = 1)
      AND ("remaining_quantity" = 0 OR "remaining_quantity" = 1)
      AND ("issued_quantity" = 0 OR "serialized_unit_identity_id" IS NOT NULL)
      AND "feedstock_lot_id" IS NULL)
    OR
    ("identity_kind" = 'LOT_CONTROLLED'
      AND "serialized_unit_identity_id" IS NULL
      AND ("feedstock_lot_id" IS NOT NULL OR "issued_quantity" = 0 OR "derived_from_genealogy"))
  ),
  CONSTRAINT "mes5_genealogy_identities_text_check" CHECK (
    length(trim("display_id")) > 0 AND length(trim("quantity_unit")) > 0
    AND "marking_json" IS NOT NULL AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "mes5_genealogy_identities_org_id_key"
  ON "mes5_genealogy_identities" ("organization_id", "mes5_genealogy_identity_id");
CREATE UNIQUE INDEX "mes5_genealogy_identities_display_key"
  ON "mes5_genealogy_identities" ("organization_id", "project_id", "display_id");
CREATE UNIQUE INDEX "mes5_genealogy_identities_serial_key"
  ON "mes5_genealogy_identities" ("organization_id", "serialized_unit_identity_id");
CREATE UNIQUE INDEX "mes5_genealogy_identities_lot_key"
  ON "mes5_genealogy_identities" ("organization_id", "feedstock_lot_id");
CREATE UNIQUE INDEX "mes5_genealogy_identities_idempotency_key"
  ON "mes5_genealogy_identities" ("organization_id", "idempotency_key");
CREATE INDEX "mes5_genealogy_identities_instance_idx"
  ON "mes5_genealogy_identities" ("organization_id", "project_id", "traveler_instance_id");

ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_instance_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_identities"
  ADD CONSTRAINT "mes5_genealogy_identities_lot_fkey"
  FOREIGN KEY ("organization_id", "feedstock_lot_id")
  REFERENCES "feedstock_lots" ("organization_id", "feedstock_lot_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes5_genealogy_operations" (
  "mes5_genealogy_operation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_type" "mes5_genealogy_edge_type" NOT NULL,
  "source_snapshot" JSONB NOT NULL,
  "source_snapshot_sha256" CHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes5_genealogy_operations_pkey" PRIMARY KEY ("mes5_genealogy_operation_id"),
  CONSTRAINT "mes5_genealogy_operations_digest_check" CHECK (
    "source_snapshot_sha256" ~ '^[0-9a-f]{64}$' AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
  )
);
CREATE UNIQUE INDEX "mes5_genealogy_operations_org_id_key"
  ON "mes5_genealogy_operations" ("organization_id", "mes5_genealogy_operation_id");
CREATE UNIQUE INDEX "mes5_genealogy_operations_idempotency_key"
  ON "mes5_genealogy_operations" ("organization_id", "idempotency_key");
CREATE INDEX "mes5_genealogy_operations_scope_idx"
  ON "mes5_genealogy_operations" ("organization_id", "project_id", "created_at");
ALTER TABLE "mes5_genealogy_operations"
  ADD CONSTRAINT "mes5_genealogy_operations_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_operations"
  ADD CONSTRAINT "mes5_genealogy_operations_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_operations"
  ADD CONSTRAINT "mes5_genealogy_operations_person_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_operations"
  ADD CONSTRAINT "mes5_genealogy_operations_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes5_genealogy_edges" (
  "mes5_genealogy_edge_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "operation_id" UUID NOT NULL,
  "edge_type" "mes5_genealogy_edge_type" NOT NULL,
  "ancestor_identity_id" UUID,
  "descendant_identity_id" UUID,
  "operation_instance_id" UUID,
  "quantity" NUMERIC(20,6) NOT NULL,
  "quantity_unit" VARCHAR(20) NOT NULL,
  "erp_inventory_decrement" BOOLEAN NOT NULL DEFAULT FALSE,
  "source_digest_sha256" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes5_genealogy_edges_pkey" PRIMARY KEY ("mes5_genealogy_edge_id"),
  CONSTRAINT "mes5_genealogy_edges_shape_check" CHECK (
    "quantity" > 0 AND length(trim("quantity_unit")) > 0
    AND "erp_inventory_decrement" = FALSE
    AND "source_digest_sha256" ~ '^[0-9a-f]{64}$'
    AND (("edge_type" = 'ISSUE' AND "ancestor_identity_id" IS NULL AND "descendant_identity_id" IS NOT NULL)
      OR ("edge_type" <> 'ISSUE' AND "ancestor_identity_id" IS NOT NULL))
    AND (("edge_type" IN ('SCRAP', 'QUARANTINE') AND "descendant_identity_id" IS NULL)
      OR ("edge_type" NOT IN ('SCRAP', 'QUARANTINE') AND "descendant_identity_id" IS NOT NULL))
    AND ("ancestor_identity_id" IS NULL OR "ancestor_identity_id" <> "descendant_identity_id")
  )
);
CREATE UNIQUE INDEX "mes5_genealogy_edges_org_id_key"
  ON "mes5_genealogy_edges" ("organization_id", "mes5_genealogy_edge_id");
CREATE UNIQUE INDEX "mes5_genealogy_edges_operation_key"
  ON "mes5_genealogy_edges" ("organization_id", "operation_id", "ancestor_identity_id", "descendant_identity_id", "edge_type");
CREATE INDEX "mes5_genealogy_edges_ancestor_idx"
  ON "mes5_genealogy_edges" ("organization_id", "project_id", "ancestor_identity_id", "created_at");
CREATE INDEX "mes5_genealogy_edges_descendant_idx"
  ON "mes5_genealogy_edges" ("organization_id", "project_id", "descendant_identity_id", "created_at");
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_operation_fkey"
  FOREIGN KEY ("organization_id", "operation_id")
  REFERENCES "mes5_genealogy_operations" ("organization_id", "mes5_genealogy_operation_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_ancestor_fkey"
  FOREIGN KEY ("organization_id", "ancestor_identity_id")
  REFERENCES "mes5_genealogy_identities" ("organization_id", "mes5_genealogy_identity_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_descendant_fkey"
  FOREIGN KEY ("organization_id", "descendant_identity_id")
  REFERENCES "mes5_genealogy_identities" ("organization_id", "mes5_genealogy_identity_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_operation_instance_fkey"
  FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
  REFERENCES "mes_operation_instances" ("organization_id", "project_id", "mes_operation_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_genealogy_edges"
  ADD CONSTRAINT "mes5_genealogy_edges_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes5_as_built_artifacts" (
  "mes5_as_built_artifact_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "cutoff" TIMESTAMPTZ(6) NOT NULL,
  "manifest" JSONB NOT NULL,
  "content" BYTEA NOT NULL,
  "content_sha256" CHAR(64) NOT NULL,
  "input_snapshot" JSONB NOT NULL,
  "input_snapshot_sha256" CHAR(64) NOT NULL,
  "marking_json" JSONB NOT NULL,
  "generator_version" VARCHAR(80) NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "issued_by_person_id" UUID NOT NULL,
  "issued_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes5_as_built_artifacts_pkey" PRIMARY KEY ("mes5_as_built_artifact_id"),
  CONSTRAINT "mes5_as_built_artifacts_content_digest_check" CHECK (encode(digest("content", 'sha256'), 'hex') = "content_sha256"),
  CONSTRAINT "mes5_as_built_artifacts_digest_format_check" CHECK ("content_sha256" ~ '^[0-9a-f]{64}$' AND "input_snapshot_sha256" ~ '^[0-9a-f]{64}$' AND "request_fingerprint" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "mes5_as_built_artifacts_org_id_key"
  ON "mes5_as_built_artifacts" ("organization_id", "mes5_as_built_artifact_id");
CREATE UNIQUE INDEX "mes5_as_built_artifacts_cutoff_key"
  ON "mes5_as_built_artifacts" ("organization_id", "project_id", "traveler_instance_id", "cutoff");
CREATE UNIQUE INDEX "mes5_as_built_artifacts_idempotency_key"
  ON "mes5_as_built_artifacts" ("organization_id", "idempotency_key");
CREATE INDEX "mes5_as_built_artifacts_instance_idx"
  ON "mes5_as_built_artifacts" ("organization_id", "project_id", "traveler_instance_id", "created_at");
ALTER TABLE "mes5_as_built_artifacts"
  ADD CONSTRAINT "mes5_as_built_artifacts_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_as_built_artifacts"
  ADD CONSTRAINT "mes5_as_built_artifacts_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_as_built_artifacts"
  ADD CONSTRAINT "mes5_as_built_artifacts_instance_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_as_built_artifacts"
  ADD CONSTRAINT "mes5_as_built_artifacts_person_fkey"
  FOREIGN KEY ("organization_id", "issued_by_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_as_built_artifacts"
  ADD CONSTRAINT "mes5_as_built_artifacts_session_fkey"
  FOREIGN KEY ("organization_id", "issued_by_person_id", "issued_by_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes5_acceptance_evaluations" (
  "mes5_acceptance_evaluation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_instance_id" UUID NOT NULL,
  "cutoff" TIMESTAMPTZ(6) NOT NULL,
  "evaluated_at" TIMESTAMPTZ(6) NOT NULL,
  "accepted" BOOLEAN NOT NULL,
  "reasons" JSONB NOT NULL,
  "source_digest_sha256" CHAR(64) NOT NULL,
  "issued_artifact_id" UUID,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes5_acceptance_evaluations_pkey" PRIMARY KEY ("mes5_acceptance_evaluation_id"),
  CONSTRAINT "mes5_acceptance_evaluations_digest_check" CHECK ("source_digest_sha256" ~ '^[0-9a-f]{64}$' AND "request_fingerprint" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "mes5_acceptance_evaluations_org_id_key"
  ON "mes5_acceptance_evaluations" ("organization_id", "mes5_acceptance_evaluation_id");
CREATE UNIQUE INDEX "mes5_acceptance_evaluations_idempotency_key"
  ON "mes5_acceptance_evaluations" ("organization_id", "idempotency_key");
CREATE INDEX "mes5_acceptance_evaluations_instance_idx"
  ON "mes5_acceptance_evaluations" ("organization_id", "project_id", "traveler_instance_id", "cutoff");
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_organization_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_project_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_instance_fkey"
  FOREIGN KEY ("organization_id", "project_id", "traveler_instance_id")
  REFERENCES "traveler_instances" ("organization_id", "project_id", "traveler_instance_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_person_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_session_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mes5_acceptance_evaluations"
  ADD CONSTRAINT "mes5_acceptance_evaluations_artifact_fkey"
  FOREIGN KEY ("organization_id", "issued_artifact_id")
  REFERENCES "mes5_as_built_artifacts" ("organization_id", "mes5_as_built_artifact_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION mes5_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes5_genealogy_identities', 'mes5_genealogy_operations',
    'mes5_genealogy_edges', 'mes5_acceptance_evaluations', 'mes5_as_built_artifacts'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mes5_capture_transaction_id()',
      'mes5_' || table_name || '_capture_tx', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes5_identity_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES5 identities cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes5_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES5 identity balances can only be changed by the controlled service';
  END IF;
  IF to_jsonb(NEW) - 'issued_quantity' - 'remaining_quantity' - 'consumed_quantity'
     - 'transferred_quantity' - 'scrapped_quantity' - 'quarantined_quantity'
     - 'transaction_id'
     <> to_jsonb(OLD) - 'issued_quantity' - 'remaining_quantity' - 'consumed_quantity'
     - 'transferred_quantity' - 'scrapped_quantity' - 'quarantined_quantity'
     - 'transaction_id' THEN
    RAISE EXCEPTION 'MES5 identity source and marking fields are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes5_identity_projection_guard
BEFORE UPDATE OR DELETE ON "mes5_genealogy_identities"
FOR EACH ROW EXECUTE FUNCTION mes5_identity_projection_guard();

CREATE FUNCTION mes5_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES5', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes5_genealogy_operations', 'mes5_genealogy_edges',
    'mes5_acceptance_evaluations', 'mes5_as_built_artifacts'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes5_reject_immutable_mutation()',
      'mes5_' || table_name || '_immutable', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes5_reject_immutable_mutation()',
      'mes5_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes5_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_action TEXT; expected_type TEXT; expected_id UUID;
        row_actor UUID; row_session UUID; projection BOOLEAN := FALSE;
BEGIN
  expected_action := CASE TG_TABLE_NAME
    WHEN 'mes5_genealogy_identities' THEN 'mes.genealogy.write'
    WHEN 'mes5_genealogy_operations' THEN 'mes.genealogy.write'
    WHEN 'mes5_genealogy_edges' THEN 'mes.genealogy.write'
    WHEN 'mes5_acceptance_evaluations' THEN 'mes.acceptance.evaluate'
    WHEN 'mes5_as_built_artifacts' THEN 'mes.as-built.export'
  END;
  expected_type := CASE TG_TABLE_NAME
    WHEN 'mes5_genealogy_identities' THEN 'Mes5GenealogyIdentity'
    WHEN 'mes5_genealogy_operations' THEN 'Mes5GenealogyOperation'
    WHEN 'mes5_genealogy_edges' THEN 'Mes5GenealogyEdge'
    WHEN 'mes5_acceptance_evaluations' THEN 'Mes5AcceptanceEvaluation'
    WHEN 'mes5_as_built_artifacts' THEN 'Mes5AsBuiltArtifact'
  END;
  expected_id := (
    to_jsonb(NEW) ->> CASE TG_TABLE_NAME
      WHEN 'mes5_genealogy_identities' THEN 'mes5_genealogy_identity_id'
      WHEN 'mes5_genealogy_operations' THEN 'mes5_genealogy_operation_id'
      WHEN 'mes5_genealogy_edges' THEN 'mes5_genealogy_edge_id'
      WHEN 'mes5_acceptance_evaluations' THEN 'mes5_acceptance_evaluation_id'
      WHEN 'mes5_as_built_artifacts' THEN 'mes5_as_built_artifact_id'
    END
  )::uuid;
  IF TG_TABLE_NAME IN ('mes5_genealogy_identities', 'mes5_genealogy_operations') THEN
    IF TG_OP = 'INSERT' THEN
      row_actor := (to_jsonb(NEW) ->> 'created_by_person_id')::uuid;
      row_session := (to_jsonb(NEW) ->> 'created_by_session_id')::uuid;
    ELSE
      projection := TRUE;
    END IF;
  ELSIF TG_TABLE_NAME IN ('mes5_genealogy_edges', 'mes5_acceptance_evaluations') THEN
    row_actor := (to_jsonb(NEW) ->> 'actor_person_id')::uuid;
    row_session := (to_jsonb(NEW) ->> 'actor_session_id')::uuid;
  ELSIF TG_TABLE_NAME = 'mes5_as_built_artifacts' THEN
    row_actor := (to_jsonb(NEW) ->> 'issued_by_person_id')::uuid;
    row_session := (to_jsonb(NEW) ->> 'issued_by_session_id')::uuid;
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

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes5_genealogy_identities', 'mes5_genealogy_operations',
    'mes5_genealogy_edges', 'mes5_acceptance_evaluations', 'mes5_as_built_artifacts'
  ] LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes5_require_activity_event()',
      'mes5_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;

-- No direct SQL path can delete or rewrite an issued MES5 artifact, ledger
-- identity, genealogy operation, edge, or acceptance evaluation.
CREATE TRIGGER mes5_identity_no_truncate
BEFORE TRUNCATE ON "mes5_genealogy_identities"
FOR EACH STATEMENT EXECUTE FUNCTION mes5_reject_immutable_mutation();
