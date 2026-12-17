-- CreateTable
CREATE TABLE "activity_events" (
    "activity_event_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_person_id" UUID,
    "actor_session_id" UUID,
    "action" VARCHAR(120) NOT NULL,
    "object_type" VARCHAR(120) NOT NULL,
    "object_id" UUID NOT NULL,
    "correlation_id" VARCHAR(64) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("activity_event_id")
);

-- CreateIndex
CREATE INDEX "activity_events_organization_id_occurred_at_idx" ON "activity_events"("organization_id", "occurred_at");

-- CreateIndex
CREATE INDEX "activity_events_organization_id_object_type_object_id_idx" ON "activity_events"("organization_id", "object_type", "object_id");

-- CreateIndex
CREATE INDEX "activity_events_organization_id_correlation_id_idx" ON "activity_events"("organization_id", "correlation_id");

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ActivityEvent is append-only (invariant 2). These triggers are the
-- final, storage-level enforcement layer behind the source-scan and
-- Semgrep rules: any UPDATE, DELETE, or TRUNCATE fails regardless of the
-- application role issuing it.
CREATE FUNCTION forgeops_activity_events_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'ActivityEvent records are append-only';
END;
$$;

CREATE TRIGGER activity_events_no_update_delete
    BEFORE UPDATE OR DELETE ON "activity_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_activity_events_append_only();

CREATE TRIGGER activity_events_no_truncate
    BEFORE TRUNCATE ON "activity_events"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_activity_events_append_only();
