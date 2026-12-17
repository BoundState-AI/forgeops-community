-- TAIL-01: make scan-attempt claims fail closed even for direct SQL writers.
ALTER TABLE "source_intakes"
ADD CONSTRAINT "source_intakes_scan_attempt_state_check"
CHECK (
  "scan_attempt_id" IS NULL
  OR (
    "upload_state" = 'SCANNING'::source_intake_upload_state
    AND "scan_completed_at" IS NULL
  )
);

DROP TRIGGER "source_intakes_transition_requires_activity_event" ON "source_intakes";

CREATE CONSTRAINT TRIGGER "source_intakes_transition_requires_activity_event"
AFTER UPDATE OF
  "status",
  "upload_state",
  "scan_state",
  "media_type",
  "byte_length",
  "page_count",
  "sha256",
  "duplicate_of_id",
  "storage_object_version",
  "storage_etag",
  "scan_attempt_id",
  "scan_started_at",
  "scan_completed_at"
ON "source_intakes"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "forgeops_source_intake_requires_activity_event"();
