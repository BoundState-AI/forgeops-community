-- TAIL-01: controlled project source intake backed by quarantined object storage.

CREATE TYPE "source_intake_status" AS ENUM (
  'PENDING_UPLOAD',
  'QUARANTINED',
  'ACCEPTED',
  'REJECTED',
  'FAILED'
);

CREATE TYPE "source_intake_scan_state" AS ENUM (
  'PENDING',
  'CLEAN',
  'INFECTED',
  'UNAVAILABLE',
  'FAILED'
);

CREATE TYPE "source_intake_retention_policy" AS ENUM (
  'PROJECT_LIFETIME',
  'DAYS_AFTER_UPLOAD'
);

CREATE TYPE "source_intake_upload_state" AS ENUM (
  'PENDING',
  'UPLOADING',
  'OBJECT_COMPLETE',
  'SCANNING',
  'COMPLETED',
  'ABORTED'
);

CREATE TABLE "source_intakes" (
  "source_intake_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "governance_classification" "project_governance_classification" NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "sanitized_file_name" VARCHAR(180) NOT NULL,
  "extension" VARCHAR(8) NOT NULL,
  "declared_media_type" VARCHAR(120) NOT NULL,
  "declared_byte_length" BIGINT NOT NULL,
  "client_sha256" CHAR(64),
  "media_type" VARCHAR(120),
  "byte_length" BIGINT,
  "page_count" INTEGER,
  "sha256" CHAR(64),
  "status" "source_intake_status" NOT NULL DEFAULT 'PENDING_UPLOAD',
  "upload_state" "source_intake_upload_state" NOT NULL DEFAULT 'PENDING',
  "scan_state" "source_intake_scan_state" NOT NULL DEFAULT 'PENDING',
  "quarantine_reason" VARCHAR(200),
  "duplicate_of_id" UUID,
  "retention_policy" "source_intake_retention_policy" NOT NULL,
  "retention_days" INTEGER,
  "retained_until" TIMESTAMPTZ(6),
  "storage_bucket" VARCHAR(255) NOT NULL,
  "storage_object_key" VARCHAR(1024) NOT NULL,
  "storage_object_version" VARCHAR(255),
  "storage_etag" VARCHAR(256),
  "upload_attempt_id" UUID,
  "multipart_upload_id" VARCHAR(512),
  "scan_engine" VARCHAR(120),
  "scan_signature_version" VARCHAR(120),
  "failure_code" VARCHAR(80),
  "failure_retryable" BOOLEAN NOT NULL DEFAULT false,
  "upload_started_at" TIMESTAMPTZ(6),
  "received_at" TIMESTAMPTZ(6),
  "scan_started_at" TIMESTAMPTZ(6),
  "scan_completed_at" TIMESTAMPTZ(6),
  "created_by_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

  CONSTRAINT "source_intakes_pkey" PRIMARY KEY ("source_intake_id"),
  CONSTRAINT "source_intakes_extension_check"
    CHECK ("extension" IN ('pdf', 'docx', 'txt', 'md', 'csv', 'json')),
  CONSTRAINT "source_intakes_byte_length_check"
    CHECK (
      "declared_byte_length" > 0
      AND ("byte_length" IS NULL OR "byte_length" > 0)
    ),
  CONSTRAINT "source_intakes_page_count_check"
    CHECK ("page_count" IS NULL OR "page_count" > 0),
  CONSTRAINT "source_intakes_sha256_check"
    CHECK (
      ("client_sha256" IS NULL OR "client_sha256" ~ '^[0-9a-f]{64}$')
      AND ("sha256" IS NULL OR "sha256" ~ '^[0-9a-f]{64}$')
    ),
  CONSTRAINT "source_intakes_retention_check"
    CHECK (
      ("retention_policy" = 'PROJECT_LIFETIME' AND "retention_days" IS NULL AND "retained_until" IS NULL)
      OR
      ("retention_policy" = 'DAYS_AFTER_UPLOAD' AND "retention_days" > 0 AND "retained_until" IS NOT NULL)
    ),
  CONSTRAINT "source_intakes_scan_evidence_check"
    CHECK (
      ("scan_state" = 'PENDING' AND "scan_engine" IS NULL AND "scan_signature_version" IS NULL)
      OR
      ("scan_state" <> 'PENDING' AND "scan_engine" IS NOT NULL)
    ),
  CONSTRAINT "source_intakes_acceptance_check"
    CHECK (
      (
        "status" = 'ACCEPTED'
        AND "upload_state" = 'COMPLETED'
        AND "scan_state" = 'CLEAN'
        AND "quarantine_reason" IS NULL
        AND "media_type" IS NOT NULL
        AND "byte_length" IS NOT NULL
        AND "sha256" IS NOT NULL
        AND "storage_object_version" IS NOT NULL
        AND "storage_etag" IS NOT NULL
        AND "received_at" IS NOT NULL
        AND "scan_completed_at" IS NOT NULL
      )
      OR "status" <> 'ACCEPTED'
    ),
  CONSTRAINT "source_intakes_upload_state_check"
    CHECK (
      ("upload_state" = 'PENDING'
        AND "status" = 'PENDING_UPLOAD'
        AND "upload_attempt_id" IS NULL
        AND "multipart_upload_id" IS NULL
        AND "upload_started_at" IS NULL
        AND "received_at" IS NULL
        AND "sha256" IS NULL)
      OR
      ("upload_state" = 'UPLOADING'
        AND "status" = 'PENDING_UPLOAD'
        AND "upload_attempt_id" IS NOT NULL
        AND "upload_started_at" IS NOT NULL
        AND "received_at" IS NULL)
      OR
      ("upload_state" IN ('OBJECT_COMPLETE', 'SCANNING')
        AND "status" = 'QUARANTINED'
        AND "upload_attempt_id" IS NOT NULL
        AND "multipart_upload_id" IS NULL
        AND "upload_started_at" IS NOT NULL
        AND "received_at" IS NOT NULL
        AND "media_type" IS NOT NULL
        AND "byte_length" IS NOT NULL
        AND "sha256" IS NOT NULL
        AND "storage_object_version" IS NOT NULL
        AND "storage_etag" IS NOT NULL)
      OR
      ("upload_state" = 'COMPLETED'
        AND "status" IN ('ACCEPTED', 'REJECTED', 'FAILED')
        AND "upload_attempt_id" IS NOT NULL
        AND "multipart_upload_id" IS NULL
        AND "upload_started_at" IS NOT NULL
        AND "received_at" IS NOT NULL
        AND "media_type" IS NOT NULL
        AND "byte_length" IS NOT NULL
        AND "sha256" IS NOT NULL
        AND "storage_object_version" IS NOT NULL
        AND "storage_etag" IS NOT NULL)
      OR
      ("upload_state" = 'ABORTED'
        AND "status" = 'FAILED'
        AND "multipart_upload_id" IS NULL
        AND "failure_code" IS NOT NULL)
    ),
  CONSTRAINT "source_intakes_failure_shape_check"
    CHECK (
      ("status" = 'FAILED' AND "failure_code" IS NOT NULL)
      OR
      ("status" <> 'FAILED' AND "failure_code" IS NULL AND "failure_retryable" = false)
    ),
  CONSTRAINT "source_intakes_rejection_shape_check"
    CHECK ("status" <> 'REJECTED' OR "scan_state" = 'INFECTED'),
  CONSTRAINT "source_intakes_object_key_scope_check"
    CHECK (
      "duplicate_of_id" IS NOT NULL
      OR "storage_object_key" = (
        'organizations/' || "organization_id"::text ||
        '/projects/' || "project_id"::text ||
        '/source-intakes/' || "source_intake_id"::text ||
        '/original'
      )
    ),
  CONSTRAINT "source_intakes_duplicate_not_self_check"
    CHECK ("duplicate_of_id" IS NULL OR "duplicate_of_id" <> "source_intake_id")
);

CREATE UNIQUE INDEX "source_intakes_organization_id_project_id_source_intake_id_key"
  ON "source_intakes"("organization_id", "project_id", "source_intake_id");

CREATE UNIQUE INDEX "source_intakes_organization_id_upload_attempt_id_key"
  ON "source_intakes"("organization_id", "upload_attempt_id");

CREATE INDEX "source_intakes_organization_id_project_id_created_at_idx"
  ON "source_intakes"("organization_id", "project_id", "created_at");

CREATE INDEX "source_intakes_organization_id_project_id_sha256_idx"
  ON "source_intakes"("organization_id", "project_id", "sha256");

CREATE INDEX "source_intakes_organization_id_status_scan_state_idx"
  ON "source_intakes"("organization_id", "status", "scan_state");

-- Project-lifetime objects have one canonical lineage per project/digest.
-- Time-bounded retention may require a separate object when an older canonical
-- expires sooner than the new request; the digest advisory lock serializes the
-- compatibility decision without weakening either retention contract.
CREATE UNIQUE INDEX "source_intakes_project_lifetime_canonical_digest_key"
  ON "source_intakes"("organization_id", "project_id", "sha256")
  WHERE "duplicate_of_id" IS NULL
    AND "sha256" IS NOT NULL
    AND "retention_policy" = 'PROJECT_LIFETIME';

ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_organization_id_project_id_fkey"
  FOREIGN KEY ("organization_id", "project_id")
  REFERENCES "projects"("organization_id", "project_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_organization_id_created_by_person_id_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people"("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_creator_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "actor_session_id")
  REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_duplicate_of_fkey"
  FOREIGN KEY ("organization_id", "project_id", "duplicate_of_id")
  REFERENCES "source_intakes"("organization_id", "project_id", "source_intake_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "forgeops_guard_source_intake_lineage"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
    OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
    OR NEW."governance_classification" IS DISTINCT FROM OLD."governance_classification"
    OR NEW."file_name" IS DISTINCT FROM OLD."file_name"
    OR NEW."sanitized_file_name" IS DISTINCT FROM OLD."sanitized_file_name"
    OR NEW."extension" IS DISTINCT FROM OLD."extension"
    OR NEW."declared_media_type" IS DISTINCT FROM OLD."declared_media_type"
    OR NEW."declared_byte_length" IS DISTINCT FROM OLD."declared_byte_length"
    OR NEW."client_sha256" IS DISTINCT FROM OLD."client_sha256"
    OR (OLD."media_type" IS NOT NULL AND NEW."media_type" IS DISTINCT FROM OLD."media_type")
    OR (OLD."byte_length" IS NOT NULL AND NEW."byte_length" IS DISTINCT FROM OLD."byte_length")
    OR (OLD."page_count" IS NOT NULL AND NEW."page_count" IS DISTINCT FROM OLD."page_count")
    OR (OLD."sha256" IS NOT NULL AND NEW."sha256" IS DISTINCT FROM OLD."sha256")
    OR (OLD."duplicate_of_id" IS NOT NULL AND NEW."duplicate_of_id" IS DISTINCT FROM OLD."duplicate_of_id")
    OR NEW."retention_policy" IS DISTINCT FROM OLD."retention_policy"
    OR NEW."retention_days" IS DISTINCT FROM OLD."retention_days"
    OR NEW."retained_until" IS DISTINCT FROM OLD."retained_until"
    OR NEW."storage_bucket" IS DISTINCT FROM OLD."storage_bucket"
    OR (
      NEW."storage_object_key" IS DISTINCT FROM OLD."storage_object_key"
      AND NOT (OLD."duplicate_of_id" IS NULL AND NEW."duplicate_of_id" IS NOT NULL)
    )
    OR (OLD."storage_object_version" IS NOT NULL AND NEW."storage_object_version" IS DISTINCT FROM OLD."storage_object_version")
    OR (OLD."storage_etag" IS NOT NULL AND NEW."storage_etag" IS DISTINCT FROM OLD."storage_etag")
    OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
    OR NEW."actor_session_id" IS DISTINCT FROM OLD."actor_session_id"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
  THEN
    RAISE EXCEPTION 'source intake object lineage is immutable'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION "forgeops_enforce_source_intake_transition"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."upload_state" IS DISTINCT FROM OLD."upload_state" AND NOT (
    (OLD."upload_state" = 'PENDING' AND NEW."upload_state" IN ('UPLOADING', 'ABORTED'))
    OR (OLD."upload_state" = 'UPLOADING' AND NEW."upload_state" IN ('OBJECT_COMPLETE', 'ABORTED'))
    OR (
      OLD."upload_state" = 'UPLOADING'
      AND NEW."upload_state" = 'COMPLETED'
      AND OLD."duplicate_of_id" IS NULL
      AND NEW."duplicate_of_id" IS NOT NULL
    )
    OR (OLD."upload_state" = 'OBJECT_COMPLETE' AND NEW."upload_state" IN ('SCANNING', 'COMPLETED'))
    OR (OLD."upload_state" = 'SCANNING' AND NEW."upload_state" = 'COMPLETED')
    OR (
      OLD."upload_state" = 'COMPLETED'
      AND OLD."status" = 'FAILED'
      AND OLD."failure_retryable" = true
      AND NEW."upload_state" = 'SCANNING'
    )
    OR (
      OLD."upload_state" = 'ABORTED'
      AND OLD."status" = 'FAILED'
      AND OLD."failure_retryable" = true
      AND NEW."upload_state" = 'UPLOADING'
    )
  ) THEN
    RAISE EXCEPTION 'illegal source intake upload-state transition'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
    (OLD."status" = 'PENDING_UPLOAD' AND NEW."status" IN ('QUARANTINED', 'FAILED'))
    OR (
      OLD."status" = 'PENDING_UPLOAD'
      AND NEW."status" IN ('ACCEPTED', 'REJECTED')
      AND OLD."duplicate_of_id" IS NULL
      AND NEW."duplicate_of_id" IS NOT NULL
    )
    OR (OLD."status" = 'QUARANTINED' AND NEW."status" IN ('ACCEPTED', 'REJECTED', 'FAILED'))
    OR (
      OLD."status" = 'FAILED'
      AND OLD."failure_retryable" = true
      AND NEW."status" IN ('PENDING_UPLOAD', 'QUARANTINED')
    )
  ) THEN
    RAISE EXCEPTION 'illegal source intake status transition'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION "forgeops_enforce_source_intake_project_snapshot"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "projects" project
    WHERE project."organization_id" = NEW."organization_id"
      AND project."project_id" = NEW."project_id"
      AND project."governance_classification" = NEW."governance_classification"
  ) THEN
    RAISE EXCEPTION 'source intake governance snapshot must match its project'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "source_intakes_project_snapshot_check"
BEFORE INSERT ON "source_intakes"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_enforce_source_intake_project_snapshot"();

CREATE TRIGGER "source_intakes_lineage_immutable"
BEFORE UPDATE ON "source_intakes"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_guard_source_intake_lineage"();

CREATE TRIGGER "source_intakes_transition_check"
BEFORE UPDATE ON "source_intakes"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_enforce_source_intake_transition"();

CREATE FUNCTION "forgeops_enforce_source_intake_duplicate_lineage"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."duplicate_of_id" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "source_intakes" canonical
    WHERE canonical."organization_id" = NEW."organization_id"
      AND canonical."project_id" = NEW."project_id"
      AND canonical."source_intake_id" = NEW."duplicate_of_id"
      AND canonical."duplicate_of_id" IS NULL
      AND canonical."sha256" = NEW."sha256"
      AND canonical."byte_length" = NEW."byte_length"
      AND canonical."storage_bucket" = NEW."storage_bucket"
      AND canonical."storage_object_key" = NEW."storage_object_key"
      AND canonical."storage_object_version" IS NOT DISTINCT FROM NEW."storage_object_version"
      AND (
        (
          NEW."retention_policy" = 'PROJECT_LIFETIME'
          AND canonical."retention_policy" = 'PROJECT_LIFETIME'
        )
        OR
        (
          NEW."retention_policy" = 'DAYS_AFTER_UPLOAD'
          AND (
            canonical."retention_policy" = 'PROJECT_LIFETIME'
            OR (
              canonical."retention_policy" = 'DAYS_AFTER_UPLOAD'
              AND canonical."retained_until" >= NEW."retained_until"
            )
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'duplicate source intake must reuse canonical object lineage'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "source_intakes_duplicate_lineage_check"
AFTER INSERT OR UPDATE ON "source_intakes"
DEFERRABLE INITIALLY IMMEDIATE
FOR EACH ROW
EXECUTE FUNCTION "forgeops_enforce_source_intake_duplicate_lineage"();

-- Operational multipart attachment alone is reconciliable storage-saga state.
-- Every durable domain transition (identity, content receipt, object receipt,
-- public/scan state, duplicate lineage) must carry an ActivityEvent committed
-- by the same PostgreSQL transaction.
CREATE TRIGGER "source_intakes_capture_transaction_id"
BEFORE INSERT OR UPDATE ON "source_intakes"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();

CREATE FUNCTION "forgeops_source_intake_requires_activity_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "activity_events" event
    WHERE event."organization_id" = NEW."organization_id"
      AND starts_with(event."action", 'tailoring.source_intake.')
      AND event."object_type" = 'SourceIntake'
      AND event."object_id" = NEW."source_intake_id"
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'source intake transition requires an ActivityEvent in the same transaction'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "source_intakes_insert_requires_activity_event"
AFTER INSERT ON "source_intakes"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "forgeops_source_intake_requires_activity_event"();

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
  "storage_etag"
ON "source_intakes"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "forgeops_source_intake_requires_activity_event"();

CREATE FUNCTION "forgeops_source_intakes_no_delete"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'source intakes cannot be deleted or truncated'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "source_intakes_no_delete"
BEFORE DELETE ON "source_intakes"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_source_intakes_no_delete"();

CREATE TRIGGER "source_intakes_no_truncate"
BEFORE TRUNCATE ON "source_intakes"
FOR EACH STATEMENT
EXECUTE FUNCTION "forgeops_source_intakes_no_delete"();
