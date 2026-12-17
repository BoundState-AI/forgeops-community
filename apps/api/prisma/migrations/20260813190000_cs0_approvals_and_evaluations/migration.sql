-- Generic append-only ApprovalEvent and immutable G0/G1 evaluations.

CREATE TYPE "approval_decision" AS ENUM ('APPROVE', 'REJECT', 'REQUEST_CHANGES');

CREATE TABLE "approval_events" (
    "approval_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_person_id" UUID NOT NULL,
    "actor_session_id" UUID,
    "target_type" VARCHAR(120) NOT NULL,
    "target_id" UUID NOT NULL,
    "target_revision" INTEGER NOT NULL,
    "decision" "approval_decision" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_events_pkey" PRIMARY KEY ("approval_event_id")
);

CREATE UNIQUE INDEX "approval_events_org_id_key"
  ON "approval_events" ("organization_id", "approval_event_id");
CREATE UNIQUE INDEX "approval_events_actor_target_rev_key"
  ON "approval_events" ("organization_id", "actor_person_id", "target_type", "target_id", "target_revision");
CREATE INDEX "approval_events_target_idx"
  ON "approval_events" ("organization_id", "target_type", "target_id", "target_revision");

ALTER TABLE "approval_events"
  ADD CONSTRAINT "approval_events_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_events"
  ADD CONSTRAINT "approval_events_org_actor_fkey"
  FOREIGN KEY ("organization_id", "actor_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_approval_events_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'approval_events is append-only';
END;
$$;

CREATE TRIGGER approval_events_append_only
    BEFORE UPDATE OR DELETE ON "approval_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_approval_events_append_only();

CREATE TRIGGER approval_events_append_only_truncate
    BEFORE TRUNCATE ON "approval_events"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_approval_events_append_only();

CREATE TABLE "process_assurance_gate_evaluations" (
    "process_assurance_gate_evaluation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "gate" VARCHAR(8) NOT NULL,
    "status" VARCHAR(40) NOT NULL,
    "snapshot_sha256" CHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_gate_evaluations_pkey" PRIMARY KEY ("process_assurance_gate_evaluation_id")
);

CREATE UNIQUE INDEX "pa_evaluations_org_id_key"
  ON "process_assurance_gate_evaluations" ("organization_id", "process_assurance_gate_evaluation_id");
CREATE INDEX "pa_evaluations_pilot_gate_idx"
  ON "process_assurance_gate_evaluations" ("organization_id", "pilot_id", "gate", "created_at");

ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_gate_evaluations"
  ADD CONSTRAINT "pa_evaluations_org_pilot_fkey"
  FOREIGN KEY ("organization_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "process_assurance_pilot_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_gate_evaluations_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'process_assurance_gate_evaluations is append-only';
END;
$$;

CREATE TRIGGER gate_evaluations_append_only
    BEFORE UPDATE OR DELETE ON "process_assurance_gate_evaluations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gate_evaluations_append_only();

CREATE TRIGGER gate_evaluations_append_only_truncate
    BEFORE TRUNCATE ON "process_assurance_gate_evaluations"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_gate_evaluations_append_only();
