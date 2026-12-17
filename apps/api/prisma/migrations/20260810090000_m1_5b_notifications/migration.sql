-- M1.5b tenant-scoped in-app notification delivery. Notifications are
-- derived from append-only ActivityEvent rows and are idempotent per
-- organization/event/recipient/channel.

CREATE TYPE "notification_channel" AS ENUM ('IN_APP');

CREATE TYPE "notification_kind" AS ENUM (
    'WORK_TRANSITION',
    'WORK_COMMENT',
    'PRIORITY_CONFLICT',
    'PRIORITY_CONFLICT_RESOLVED'
);

-- The source event's primary key is globally unique, but the composite key is
-- required so the notification foreign key carries the tenant as well.
CREATE UNIQUE INDEX "activity_events_organization_id_activity_event_id_key"
    ON "activity_events" ("organization_id", "activity_event_id");

CREATE TABLE "notifications" (
    "notification_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_person_id" UUID NOT NULL,
    "source_activity_event_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL DEFAULT 'IN_APP',
    "kind" "notification_kind" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "resource_type" VARCHAR(120) NOT NULL,
    "resource_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "delivered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("notification_id")
);

CREATE UNIQUE INDEX "notifications_organization_id_source_activity_event_id_recipient_person_id_channel_key"
    ON "notifications" (
        "organization_id",
        "source_activity_event_id",
        "recipient_person_id",
        "channel"
    );

CREATE INDEX "notifications_organization_id_recipient_person_id_occurred_at_idx"
    ON "notifications" ("organization_id", "recipient_person_id", "occurred_at");

CREATE INDEX "notifications_organization_id_recipient_person_id_read_at_occurred_at_idx"
    ON "notifications" ("organization_id", "recipient_person_id", "read_at", "occurred_at");

CREATE INDEX "notifications_organization_id_source_activity_event_id_idx"
    ON "notifications" ("organization_id", "source_activity_event_id");

ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_recipient_tenant_fkey"
    FOREIGN KEY ("organization_id", "recipient_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_source_activity_event_tenant_fkey"
    FOREIGN KEY ("organization_id", "source_activity_event_id")
    REFERENCES "activity_events"("organization_id", "activity_event_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
