-- M1.5b production hardening. Supported ActivityEvents enqueue durable
-- notification work in the same transaction as the source event. A worker
-- owns delivery; inbox reads never perform dispatch work.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "notification_dispatch_job_state" AS ENUM (
    'PENDING',
    'PROCESSING',
    'SUCCEEDED',
    'FAILED',
    'DEAD_LETTER'
);

CREATE TABLE "notification_dispatch_jobs" (
    "notification_dispatch_job_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "source_activity_event_id" UUID NOT NULL,
    "state" "notification_dispatch_job_state" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_dispatch_jobs_pkey" PRIMARY KEY ("notification_dispatch_job_id"),
    CONSTRAINT "notification_dispatch_jobs_attempts_check" CHECK ("attempts" >= 0)
);

CREATE UNIQUE INDEX "notification_dispatch_jobs_organization_id_source_activity_event_id_key"
    ON "notification_dispatch_jobs" ("organization_id", "source_activity_event_id");

CREATE INDEX "notification_dispatch_jobs_state_available_at_id_idx"
    ON "notification_dispatch_jobs" ("state", "available_at", "notification_dispatch_job_id");

CREATE INDEX "notification_dispatch_jobs_organization_id_state_available_at_idx"
    ON "notification_dispatch_jobs" ("organization_id", "state", "available_at");

ALTER TABLE "notification_dispatch_jobs"
    ADD CONSTRAINT "notification_dispatch_jobs_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notification_dispatch_jobs"
    ADD CONSTRAINT "notification_dispatch_jobs_source_activity_event_tenant_fkey"
    FOREIGN KEY ("organization_id", "source_activity_event_id")
    REFERENCES "activity_events"("organization_id", "activity_event_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION forgeops_notification_dispatch_enqueue() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."occurred_at" >= CURRENT_TIMESTAMP - INTERVAL '30 days'
       AND NEW."action" IN (
        'work.item.transition',
        'work.comment.create',
        'work.priority_conflict.detect',
        'work.priority_conflict.resolve',
        'work.priority_conflict.auto_clear'
    ) THEN
        INSERT INTO "notification_dispatch_jobs" (
            "notification_dispatch_job_id",
            "organization_id",
            "source_activity_event_id"
        )
        VALUES (gen_random_uuid(), NEW."organization_id", NEW."activity_event_id")
        ON CONFLICT ("organization_id", "source_activity_event_id") DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER activity_events_notification_dispatch_enqueue
    AFTER INSERT ON "activity_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_notification_dispatch_enqueue();

-- Preserve the existing M1.5b dispatch window for events that pre-date this
-- worker. New events are enqueued by the trigger above in their write
-- transaction, so no source event can be observed without durable work.
INSERT INTO "notification_dispatch_jobs" (
    "notification_dispatch_job_id",
    "organization_id",
    "source_activity_event_id"
)
SELECT
    gen_random_uuid(),
    event."organization_id",
    event."activity_event_id"
FROM "activity_events" AS event
WHERE event."occurred_at" >= CURRENT_TIMESTAMP - INTERVAL '30 days'
  AND event."action" IN (
      'work.item.transition',
      'work.comment.create',
      'work.priority_conflict.detect',
      'work.priority_conflict.resolve',
      'work.priority_conflict.auto_clear'
  )
ON CONFLICT ("organization_id", "source_activity_event_id") DO NOTHING;
