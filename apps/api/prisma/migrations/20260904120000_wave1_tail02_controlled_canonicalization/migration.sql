-- TAIL-02: controlled source-intake canonicalization.
--
-- Historical caller-text artifacts remain explicitly LEGACY_UNVERIFIED. They
-- are not rewritten or assigned synthetic intake lineage. Historical
-- D-0047 released-revision behavior remains separate from controlled provenance.
-- Controlled artifacts prove one accepted object, one controlled revision, a
-- pinned parser/profile, complete accounting, and same-transaction audit.

CREATE TYPE "canonical_source_provenance_state" AS ENUM (
  'LEGACY_UNVERIFIED',
  'CONTROLLED_SOURCE_INTAKE'
);
CREATE TYPE "source_canonicalization_state" AS ENUM ('SUCCEEDED', 'QUARANTINED', 'RETRYABLE', 'FAILED');
CREATE TYPE "source_canonicalization_failure_code" AS ENUM (
  'SOURCE_DIGEST_MISMATCH', 'SOURCE_SIZE_MISMATCH', 'SOURCE_OBJECT_MISMATCH',
  'SOURCE_OBJECT_UNAVAILABLE', 'CANONICALIZATION_UNAVAILABLE', 'UNSUPPORTED_MEDIA',
  'INVALID_UTF8', 'CORRUPT_SOURCE', 'ENCRYPTED_SOURCE', 'AMBIGUOUS_SOURCE',
  'LIMIT_EXCEEDED', 'OCR_REQUIRED', 'OCR_UNAVAILABLE', 'OCR_UNCERTAIN',
  'INCOMPLETE_ACCOUNTING', 'EMPTY_SOURCE', 'ENGINE_FAILURE'
);
CREATE TYPE "canonical_source_accounting_kind" AS ENUM (
  'LINE', 'ROW', 'VALUE', 'BLOCK', 'PAGE'
);
CREATE TYPE "canonical_source_unit_state" AS ENUM ('TEXT', 'EMPTY_CONFIRMED');
CREATE TYPE "canonical_source_locator_kind" AS ENUM (
  'TEXT', 'MARKDOWN', 'CSV', 'JSON', 'DOCX', 'PDF'
);

-- The pinned digest is SHA-256 over these exact UTF-8 bytes:
-- forgeops.tail02.canonicalization@1.0.0|forge-canonical-text/v1|UTF-8|NFC|LF

ALTER TABLE "source_intakes"
  ADD COLUMN "canonical_document_revision_id" UUID;

CREATE UNIQUE INDEX "source_intakes_org_canonical_revision_key"
  ON "source_intakes" ("organization_id", "canonical_document_revision_id");
CREATE UNIQUE INDEX "source_intakes_org_project_source_revision_key"
  ON "source_intakes" (
    "organization_id", "project_id", "source_intake_id", "canonical_document_revision_id"
  );
ALTER TABLE "source_intakes"
  ADD CONSTRAINT "source_intakes_canonical_document_revision_fkey"
  FOREIGN KEY ("organization_id", "canonical_document_revision_id")
  REFERENCES "document_revisions" ("organization_id", "document_revision_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "canonical_source_artifacts"
  ALTER COLUMN "extractor_id" TYPE VARCHAR(160),
  ALTER COLUMN "extractor_version" TYPE VARCHAR(160),
  ADD COLUMN "source_project_id" UUID,
  ADD COLUMN "source_intake_id" UUID,
  ADD COLUMN "provenance_state" "canonical_source_provenance_state"
    NOT NULL DEFAULT 'LEGACY_UNVERIFIED',
  ADD COLUMN "canonicalization_profile_id" VARCHAR(160),
  ADD COLUMN "canonicalization_profile_version" VARCHAR(40),
  ADD COLUMN "canonicalization_profile_digest" CHAR(64),
  ADD COLUMN "accounting_kind" "canonical_source_accounting_kind",
  ADD COLUMN "accounting_unit_count" INTEGER,
  ADD COLUMN "source_map_span_count" INTEGER,
  ADD COLUMN "transaction_id" BIGINT;

ALTER TABLE "canonical_source_artifacts"
  ADD CONSTRAINT "canonical_source_artifacts_profile_digest_format" CHECK (
    "canonicalization_profile_digest" IS NULL
    OR "canonicalization_profile_digest" ~ '^[0-9a-f]{64}$'
  ),
  ADD CONSTRAINT "canonical_source_artifacts_accounting_bounds_check" CHECK (
    ("accounting_unit_count" IS NULL AND "source_map_span_count" IS NULL)
    OR (
      "accounting_unit_count" BETWEEN 1 AND 1000000
      AND "source_map_span_count" BETWEEN 1 AND 2000000
    )
  ),
  ADD CONSTRAINT "canonical_source_artifacts_provenance_shape_check" CHECK (
    (
      "provenance_state" = 'LEGACY_UNVERIFIED'
      AND "source_project_id" IS NULL
      AND "source_intake_id" IS NULL
      AND "canonicalization_profile_id" IS NULL
      AND "canonicalization_profile_version" IS NULL
      AND "canonicalization_profile_digest" IS NULL
      AND "accounting_kind" IS NULL
      AND "accounting_unit_count" IS NULL
      AND "source_map_span_count" IS NULL
      AND "transaction_id" IS NULL
    )
    OR (
      "provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
      AND "source_project_id" IS NOT NULL
      AND "source_intake_id" IS NOT NULL
      AND "canonicalization_profile_id" IS NOT NULL
      AND btrim("canonicalization_profile_id") <> ''
      AND "canonicalization_profile_version" IS NOT NULL
      AND btrim("canonicalization_profile_version") <> ''
      AND "canonicalization_profile_digest" IS NOT NULL
      AND "accounting_kind" IS NOT NULL
      AND "accounting_unit_count" IS NOT NULL
      AND "source_map_span_count" IS NOT NULL
      AND "created_session_id" IS NOT NULL
      AND "transaction_id" IS NOT NULL
    )
  );

CREATE UNIQUE INDEX "canonical_source_artifacts_controlled_lineage_key"
  ON "canonical_source_artifacts" (
    "organization_id", "source_project_id", "source_intake_id",
    "document_revision_id", "canonical_source_artifact_id"
  );
CREATE UNIQUE INDEX "canonical_source_artifacts_org_revision_artifact_key"
  ON "canonical_source_artifacts" (
    "organization_id", "document_revision_id", "canonical_source_artifact_id"
  );
CREATE INDEX "canonical_source_artifacts_org_source_idx"
  ON "canonical_source_artifacts" (
    "organization_id", "source_project_id", "source_intake_id"
  );
CREATE UNIQUE INDEX "canonical_source_artifacts_controlled_derivation_key"
  ON "canonical_source_artifacts" (
    "organization_id", "source_project_id", "source_intake_id",
    "canonicalization_profile_digest", "extractor_id", "extractor_version",
    "ocr_disposition", COALESCE("ocr_provenance", ''), "content_sha256"
  ) WHERE "provenance_state" = 'CONTROLLED_SOURCE_INTAKE';

ALTER TABLE "canonical_source_artifacts"
  ADD CONSTRAINT "canonical_source_artifacts_controlled_source_fkey"
  FOREIGN KEY (
    "organization_id", "source_project_id", "source_intake_id", "document_revision_id"
  ) REFERENCES "source_intakes" (
    "organization_id", "project_id", "source_intake_id", "canonical_document_revision_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "extraction_runs" run
    JOIN "canonical_source_artifacts" artifact
      ON artifact."organization_id" = run."organization_id"
     AND artifact."canonical_source_artifact_id" = run."canonical_source_artifact_id"
    WHERE artifact."document_revision_id" <> run."document_revision_id"
  ) THEN
    RAISE EXCEPTION 'existing extraction run names a revision different from its artifact'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

ALTER TABLE "extraction_runs"
  DROP CONSTRAINT "extraction_runs_canonical_source_artifact_id_fkey",
  ADD CONSTRAINT "extraction_runs_artifact_revision_fkey"
  FOREIGN KEY (
    "organization_id", "document_revision_id", "canonical_source_artifact_id"
  ) REFERENCES "canonical_source_artifacts" (
    "organization_id", "document_revision_id", "canonical_source_artifact_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "canonical_source_accounting_units" (
  "canonical_source_accounting_unit_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "canonical_source_artifact_id" UUID NOT NULL,
  "ordinal" INTEGER NOT NULL,
  "label" VARCHAR(500) NOT NULL,
  "kind" "canonical_source_accounting_kind" NOT NULL,
  "state" "canonical_source_unit_state" NOT NULL,
  "part_count" INTEGER NOT NULL,
  "mapped_part_count" INTEGER NOT NULL,
  "confirmation" VARCHAR(512),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

  CONSTRAINT "canonical_source_accounting_units_pkey"
    PRIMARY KEY ("canonical_source_accounting_unit_id"),
  CONSTRAINT "canonical_source_accounting_units_shape_check" CHECK (
    "ordinal" >= 0
    AND btrim("label") <> ''
    AND "part_count" BETWEEN 0 AND 2000000
    AND "mapped_part_count" BETWEEN 0 AND "part_count"
    AND (
      (
        "state" = 'TEXT'
        AND "part_count" > 0
        AND "mapped_part_count" > 0
        AND "confirmation" IS NULL
      )
      OR (
        "state" = 'EMPTY_CONFIRMED'
        AND "mapped_part_count" = 0
        AND (
          "kind" <> 'PAGE'
          OR ("confirmation" IS NOT NULL AND btrim("confirmation") <> '')
        )
      )
    )
  )
);
CREATE UNIQUE INDEX "canonical_source_accounting_units_organization_id_id_key"
  ON "canonical_source_accounting_units" (
    "organization_id", "canonical_source_accounting_unit_id"
  );
CREATE UNIQUE INDEX "canonical_source_accounting_units_org_artifact_ordinal_key"
  ON "canonical_source_accounting_units" (
    "organization_id", "canonical_source_artifact_id", "ordinal"
  );
ALTER TABLE "canonical_source_accounting_units"
  ADD CONSTRAINT "canonical_source_accounting_units_artifact_fkey"
  FOREIGN KEY ("organization_id", "canonical_source_artifact_id")
  REFERENCES "canonical_source_artifacts" (
    "organization_id", "canonical_source_artifact_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "forgeops_tail02_locator_valid"(
  locator_kind "canonical_source_locator_kind", locator JSONB
) RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF jsonb_typeof(locator) <> 'object'
    OR locator->>'kind' IS DISTINCT FROM locator_kind::TEXT
  THEN
    RETURN FALSE;
  END IF;

  CASE locator_kind
    WHEN 'TEXT' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 2
        AND jsonb_typeof(locator->'line') = 'number'
        AND (locator->>'line')::INTEGER > 0;
    WHEN 'MARKDOWN' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 4
        AND jsonb_typeof(locator->'line') = 'number'
        AND (locator->>'line')::INTEGER > 0
        AND locator->>'block' IN ('BLANK', 'HEADING', 'LIST_ITEM', 'PARAGRAPH', 'TABLE')
        AND jsonb_typeof(locator->'headingPath') = 'array'
        AND jsonb_array_length(locator->'headingPath') <= 100
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(locator->'headingPath') heading
          WHERE jsonb_typeof(heading) <> 'string' OR length(heading #>> '{}') > 500
        );
    WHEN 'CSV' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 3
        AND jsonb_typeof(locator->'row') = 'number'
        AND jsonb_typeof(locator->'column') = 'number'
        AND (locator->>'row')::INTEGER > 0
        AND (locator->>'column')::INTEGER > 0;
    WHEN 'JSON' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 2
        AND jsonb_typeof(locator->'pointer') = 'string'
        AND length(locator->>'pointer') <= 4096;
    WHEN 'DOCX' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 9
        AND jsonb_typeof(locator->'block') = 'number'
        AND (locator->>'block')::INTEGER > 0
        AND locator->>'blockKind' IN ('HEADING', 'LIST_ITEM', 'PARAGRAPH', 'TABLE_CELL')
        AND locator->>'verticalMerge' IN ('NONE', 'RESTART', 'CONTINUE')
        AND (
          jsonb_typeof(locator->'section') = 'null'
          OR (jsonb_typeof(locator->'section') = 'string' AND length(locator->>'section') <= 1000)
        )
        AND (
          (
            locator->>'blockKind' = 'TABLE_CELL'
            AND jsonb_typeof(locator->'table') = 'number'
            AND (locator->>'table')::INTEGER > 0
            AND jsonb_typeof(locator->'row') = 'number'
            AND (locator->>'row')::INTEGER > 0
            AND jsonb_typeof(locator->'column') = 'number'
            AND (locator->>'column')::INTEGER > 0
            AND jsonb_typeof(locator->'columnSpan') = 'number'
            AND (locator->>'columnSpan')::INTEGER > 0
          )
          OR (
            locator->>'blockKind' <> 'TABLE_CELL'
            AND jsonb_typeof(locator->'table') = 'null'
            AND jsonb_typeof(locator->'row') = 'null'
            AND jsonb_typeof(locator->'column') = 'null'
            AND jsonb_typeof(locator->'columnSpan') = 'null'
            AND locator->>'verticalMerge' = 'NONE'
          )
        );
    WHEN 'PDF' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(locator)) = 4
        AND jsonb_typeof(locator->'page') = 'number'
        AND (locator->>'page')::INTEGER > 0
        AND locator->>'method' IN ('NATIVE', 'OCR')
        AND jsonb_typeof(locator->'boundingBox') = 'object'
        AND (SELECT count(*) FROM jsonb_object_keys(locator->'boundingBox')) = 4
        AND jsonb_typeof(locator->'boundingBox'->'x') = 'number'
        AND jsonb_typeof(locator->'boundingBox'->'y') = 'number'
        AND jsonb_typeof(locator->'boundingBox'->'width') = 'number'
        AND jsonb_typeof(locator->'boundingBox'->'height') = 'number'
        AND (locator->'boundingBox'->>'x')::NUMERIC BETWEEN 0 AND 1
        AND (locator->'boundingBox'->>'y')::NUMERIC BETWEEN 0 AND 1
        AND (locator->'boundingBox'->>'width')::NUMERIC > 0
        AND (locator->'boundingBox'->>'width')::NUMERIC <= 1
        AND (locator->'boundingBox'->>'height')::NUMERIC > 0
        AND (locator->'boundingBox'->>'height')::NUMERIC <= 1
        AND (locator->'boundingBox'->>'x')::NUMERIC
          + (locator->'boundingBox'->>'width')::NUMERIC <= 1
        AND (locator->'boundingBox'->>'y')::NUMERIC
          + (locator->'boundingBox'->>'height')::NUMERIC <= 1
        AND scale((locator->'boundingBox'->>'x')::NUMERIC) <= 6
        AND scale((locator->'boundingBox'->>'y')::NUMERIC) <= 6
        AND scale((locator->'boundingBox'->>'width')::NUMERIC) <= 6
        AND scale((locator->'boundingBox'->>'height')::NUMERIC) <= 6;
    ELSE
      RETURN FALSE;
  END CASE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

CREATE TABLE "canonical_source_map_spans" (
  "canonical_source_map_span_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "canonical_source_artifact_id" UUID NOT NULL,
  "ordinal" INTEGER NOT NULL,
  "unit_ordinal" INTEGER NOT NULL,
  "canonical_byte_start" INTEGER NOT NULL,
  "canonical_byte_end" INTEGER NOT NULL,
  "locator_kind" "canonical_source_locator_kind" NOT NULL,
  "locator" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

  CONSTRAINT "canonical_source_map_spans_pkey" PRIMARY KEY ("canonical_source_map_span_id"),
  CONSTRAINT "canonical_source_map_spans_range_check" CHECK (
    "ordinal" >= 0 AND "unit_ordinal" >= 0
    AND "canonical_byte_start" >= 0
    AND "canonical_byte_end" > "canonical_byte_start"
  ),
  CONSTRAINT "canonical_source_map_spans_locator_shape_check" CHECK (
    "forgeops_tail02_locator_valid"("locator_kind", "locator") IS TRUE
  )
);
CREATE UNIQUE INDEX "canonical_source_map_spans_organization_id_id_key"
  ON "canonical_source_map_spans" ("organization_id", "canonical_source_map_span_id");
CREATE UNIQUE INDEX "canonical_source_map_spans_org_artifact_ordinal_key"
  ON "canonical_source_map_spans" (
    "organization_id", "canonical_source_artifact_id", "ordinal"
  );
CREATE INDEX "canonical_source_map_spans_org_artifact_unit_idx"
  ON "canonical_source_map_spans" (
    "organization_id", "canonical_source_artifact_id", "unit_ordinal"
  );
ALTER TABLE "canonical_source_map_spans"
  ADD CONSTRAINT "canonical_source_map_spans_accounting_unit_fkey"
  FOREIGN KEY ("organization_id", "canonical_source_artifact_id", "unit_ordinal")
  REFERENCES "canonical_source_accounting_units" (
    "organization_id", "canonical_source_artifact_id", "ordinal"
  ) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "source_canonicalization_operations" (
  "source_canonicalization_operation_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "source_intake_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "source_object_version" VARCHAR(255) NOT NULL,
  "source_storage_etag" VARCHAR(256) NOT NULL,
  "source_extension" VARCHAR(16) NOT NULL,
  "source_media_type" VARCHAR(255) NOT NULL,
  "source_byte_length" BIGINT NOT NULL,
  "original_source_file_sha256" CHAR(64) NOT NULL,
  "canonicalization_profile_id" VARCHAR(160) NOT NULL,
  "canonicalization_profile_version" VARCHAR(40) NOT NULL,
  "canonicalization_profile_digest" CHAR(64) NOT NULL,
  "parser_id" VARCHAR(160),
  "parser_version" VARCHAR(160),
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "started_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "source_canonicalization_operations_shape_check" CHECK (
    "idempotency_key" ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'
    AND "request_fingerprint" ~ '^[0-9a-f]{64}$'
    AND "original_source_file_sha256" ~ '^[0-9a-f]{64}$'
    AND btrim("source_object_version") <> ''
    AND btrim("source_storage_etag") <> ''
    AND "source_byte_length" BETWEEN 1 AND 52428800
    AND "source_extension" IN ('pdf', 'docx', 'txt', 'md', 'csv', 'json')
    AND ("parser_id" IS NULL) = ("parser_version" IS NULL)
    AND "expires_at" > "started_at"
    AND "expires_at" <= "started_at" + INTERVAL '6 minutes'
    AND "created_at" >= "started_at"
    AND "canonicalization_profile_id" = 'forgeops.tail02.canonicalization'
    AND "canonicalization_profile_version" = '1.0.0'
    AND "canonicalization_profile_digest" = encode(digest(
      'forgeops.tail02.canonicalization@1.0.0|forge-canonical-text/v1|UTF-8|NFC|LF',
      'sha256'
    ), 'hex')
  ),
  CONSTRAINT "source_canonicalization_operations_source_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_intake_id")
    REFERENCES "source_intakes" ("organization_id", "project_id", "source_intake_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "source_canonicalization_operations_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "source_canonicalization_operations_org_id_key"
  ON "source_canonicalization_operations" ("organization_id", "source_canonicalization_operation_id");
CREATE UNIQUE INDEX "source_canonicalization_operations_org_idempotency_key"
  ON "source_canonicalization_operations" ("organization_id", "idempotency_key");
CREATE INDEX "source_canonicalization_operations_org_source_created_idx"
  ON "source_canonicalization_operations" (
    "organization_id", "project_id", "source_intake_id", "created_at" DESC
  );

CREATE TABLE "source_canonicalization_attempts" (
  "source_canonicalization_attempt_id" UUID NOT NULL,
  "operation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "source_intake_id" UUID NOT NULL,
  "document_revision_id" UUID,
  "state" "source_canonicalization_state" NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "source_object_version" VARCHAR(255) NOT NULL,
  "source_storage_etag" VARCHAR(256) NOT NULL,
  "source_extension" VARCHAR(16) NOT NULL,
  "source_media_type" VARCHAR(255) NOT NULL,
  "source_byte_length" BIGINT NOT NULL,
  "original_source_file_sha256" CHAR(64) NOT NULL,
  "canonicalization_profile_id" VARCHAR(160) NOT NULL,
  "canonicalization_profile_version" VARCHAR(40) NOT NULL,
  "canonicalization_profile_digest" CHAR(64) NOT NULL,
  "parser_id" VARCHAR(160),
  "parser_version" VARCHAR(160),
  "failure_code" "source_canonicalization_failure_code",
  "canonical_source_artifact_id" UUID,
  "created_by_person_id" UUID NOT NULL,
  "created_session_id" UUID NOT NULL,
  "started_at" TIMESTAMPTZ(6) NOT NULL,
  "completed_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

  CONSTRAINT "source_canonicalization_attempts_pkey"
    PRIMARY KEY ("source_canonicalization_attempt_id"),
  CONSTRAINT "source_canonicalization_attempts_idempotency_key_check" CHECK (
    "idempotency_key" ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'
  ),
  CONSTRAINT "source_canonicalization_attempts_request_fingerprint_format" CHECK (
    "request_fingerprint" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "source_canonicalization_attempts_profile_digest_format" CHECK (
    "canonicalization_profile_digest" ~ '^[0-9a-f]{64}$'
    AND "canonicalization_profile_id" = 'forgeops.tail02.canonicalization'
    AND "canonicalization_profile_version" = '1.0.0'
    AND "canonicalization_profile_digest" = encode(digest(
      'forgeops.tail02.canonicalization@1.0.0|forge-canonical-text/v1|UTF-8|NFC|LF',
      'sha256'
    ), 'hex')
  ),
  CONSTRAINT "source_canonicalization_attempts_source_shape_check" CHECK (
    "original_source_file_sha256" ~ '^[0-9a-f]{64}$'
    AND btrim("source_object_version") <> ''
    AND btrim("source_storage_etag") <> ''
    AND "source_byte_length" BETWEEN 1 AND 52428800
    AND "source_extension" IN ('pdf', 'docx', 'txt', 'md', 'csv', 'json')
  ),
  CONSTRAINT "source_canonicalization_attempts_time_order_check" CHECK (
    "completed_at" >= "started_at" AND "created_at" >= "started_at"
  ),
  CONSTRAINT "source_canonicalization_attempts_terminal_shape_check" CHECK (
    (("parser_id" IS NULL) = ("parser_version" IS NULL))
    AND (
      (
        "state" = 'SUCCEEDED'
        AND "document_revision_id" IS NOT NULL
        AND "parser_id" IS NOT NULL
        AND "failure_code" IS NULL
        AND "canonical_source_artifact_id" IS NOT NULL
      )
      OR (
        "state" IN ('QUARANTINED', 'RETRYABLE', 'FAILED')
        AND "failure_code" IS NOT NULL
        AND "canonical_source_artifact_id" IS NULL
      )
    )
  )
);
CREATE UNIQUE INDEX "source_canonicalization_attempts_organization_id_id_key"
  ON "source_canonicalization_attempts" (
    "organization_id", "source_canonicalization_attempt_id"
  );
CREATE UNIQUE INDEX "source_canonicalization_attempts_org_idempotency_key"
  ON "source_canonicalization_attempts" ("organization_id", "idempotency_key");
CREATE INDEX "source_canonicalization_attempts_org_source_created_idx"
  ON "source_canonicalization_attempts" (
    "organization_id", "project_id", "source_intake_id", "created_at" DESC
  );
CREATE INDEX "source_canonicalization_attempts_org_artifact_idx"
  ON "source_canonicalization_attempts" (
    "organization_id", "canonical_source_artifact_id"
  );
ALTER TABLE "source_canonicalization_attempts"
  ADD CONSTRAINT "source_canonicalization_attempts_source_intake_fkey"
  FOREIGN KEY ("organization_id", "project_id", "source_intake_id")
  REFERENCES "source_intakes" ("organization_id", "project_id", "source_intake_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "source_canonicalization_attempts_success_artifact_fkey"
  FOREIGN KEY (
    "organization_id", "project_id", "source_intake_id",
    "document_revision_id", "canonical_source_artifact_id"
  ) REFERENCES "canonical_source_artifacts" (
    "organization_id", "source_project_id", "source_intake_id",
    "document_revision_id", "canonical_source_artifact_id"
  ) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "source_canonicalization_attempts_created_by_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id")
  REFERENCES "people" ("organization_id", "person_id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "source_canonicalization_attempts_created_session_fkey"
  FOREIGN KEY ("organization_id", "created_by_person_id", "created_session_id")
  REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Database-owned transaction identities prevent callers from manufacturing a
-- graph or audit trail across commits.
CREATE FUNCTION "forgeops_tail02_capture_artifact_transaction_id"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."provenance_state" = 'CONTROLLED_SOURCE_INTAKE' THEN
    NEW."transaction_id" := txid_current();
  ELSIF NEW."transaction_id" IS NOT NULL THEN
    RAISE EXCEPTION 'legacy canonical artifacts cannot claim a transaction identity'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "canonical_source_artifacts_capture_controlled_transaction_id"
BEFORE INSERT ON "canonical_source_artifacts"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_capture_artifact_transaction_id"();
CREATE TRIGGER "canonical_source_accounting_units_capture_transaction_id"
BEFORE INSERT ON "canonical_source_accounting_units"
FOR EACH ROW EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();
CREATE TRIGGER "canonical_source_map_spans_capture_transaction_id"
BEFORE INSERT ON "canonical_source_map_spans"
FOR EACH ROW EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();
CREATE TRIGGER "source_canonicalization_attempts_capture_transaction_id"
BEFORE INSERT ON "source_canonicalization_attempts"
FOR EACH ROW EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();

CREATE FUNCTION "forgeops_tail02_guard_source_binding"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."canonical_document_revision_id" IS NOT DISTINCT FROM OLD."canonical_document_revision_id" THEN
    RETURN NEW;
  END IF;
  IF OLD."canonical_document_revision_id" IS NOT NULL
    OR NEW."canonical_document_revision_id" IS NULL
  THEN
    RAISE EXCEPTION 'source intake canonical revision binding is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW."status" <> 'ACCEPTED'
    OR NEW."upload_state" <> 'COMPLETED'
    OR NEW."scan_state" <> 'CLEAN'
    OR NEW."storage_object_version" IS NULL
    OR NEW."storage_etag" IS NULL
    OR NEW."media_type" IS NULL
    OR NEW."byte_length" IS NULL
    OR NEW."sha256" IS NULL
    OR NEW."received_at" IS NULL
    OR NEW."scan_completed_at" IS NULL
  THEN
    RAISE EXCEPTION 'only an exact accepted source object can bind a controlled revision'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "source_intakes_canonical_revision_binding_guard"
BEFORE UPDATE OF "canonical_document_revision_id" ON "source_intakes"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_guard_source_binding"();

CREATE FUNCTION "forgeops_tail02_guard_bound_source_evidence"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF (OLD."canonical_document_revision_id" IS NOT NULL
      OR NEW."canonical_document_revision_id" IS NOT NULL) AND (
    NEW."status" IS DISTINCT FROM OLD."status"
    OR NEW."upload_state" IS DISTINCT FROM OLD."upload_state"
    OR NEW."scan_state" IS DISTINCT FROM OLD."scan_state"
    OR NEW."quarantine_reason" IS DISTINCT FROM OLD."quarantine_reason"
    OR NEW."scan_engine" IS DISTINCT FROM OLD."scan_engine"
    OR NEW."scan_signature_version" IS DISTINCT FROM OLD."scan_signature_version"
    OR NEW."scan_attempt_id" IS DISTINCT FROM OLD."scan_attempt_id"
    OR NEW."failure_code" IS DISTINCT FROM OLD."failure_code"
    OR NEW."failure_retryable" IS DISTINCT FROM OLD."failure_retryable"
    OR NEW."received_at" IS DISTINCT FROM OLD."received_at"
    OR NEW."scan_started_at" IS DISTINCT FROM OLD."scan_started_at"
    OR NEW."scan_completed_at" IS DISTINCT FROM OLD."scan_completed_at"
  ) THEN
    RAISE EXCEPTION 'bound source admission evidence is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "source_intakes_bound_evidence_immutable"
BEFORE UPDATE ON "source_intakes"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_guard_bound_source_evidence"();

DROP TRIGGER "source_intakes_transition_requires_activity_event" ON "source_intakes";
CREATE CONSTRAINT TRIGGER "source_intakes_transition_requires_activity_event"
AFTER UPDATE OF
  "status", "upload_state", "scan_state", "media_type", "byte_length",
  "page_count", "sha256", "duplicate_of_id", "storage_object_version",
  "storage_etag", "scan_attempt_id", "scan_started_at", "scan_completed_at",
  "canonical_document_revision_id"
ON "source_intakes"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_source_intake_requires_activity_event"();

CREATE FUNCTION "forgeops_tail02_source_binding_integrity"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."canonical_document_revision_id" IS NOT DISTINCT FROM OLD."canonical_document_revision_id" THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM "canonical_source_artifacts" artifact
    JOIN "source_canonicalization_attempts" attempt
      ON attempt."organization_id" = artifact."organization_id"
     AND attempt."project_id" = artifact."source_project_id"
     AND attempt."source_intake_id" = artifact."source_intake_id"
     AND attempt."document_revision_id" = artifact."document_revision_id"
     AND attempt."canonical_source_artifact_id" = artifact."canonical_source_artifact_id"
     AND attempt."state" = 'SUCCEEDED'
     AND attempt."created_by_person_id" = artifact."created_by_person_id"
     AND attempt."created_session_id" = artifact."created_session_id"
     AND attempt."transaction_id" = artifact."transaction_id"
    WHERE artifact."organization_id" = NEW."organization_id"
      AND artifact."source_project_id" = NEW."project_id"
      AND artifact."source_intake_id" = NEW."source_intake_id"
      AND artifact."document_revision_id" = NEW."canonical_document_revision_id"
      AND artifact."provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
      AND artifact."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'source binding requires its successful canonical artifact graph in one transaction'
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM "source_canonicalization_attempts" attempt
    JOIN "activity_events" event
      ON event."organization_id" = attempt."organization_id"
     AND event."actor_person_id" = attempt."created_by_person_id"
     AND event."actor_session_id" = attempt."created_session_id"
     AND event."transaction_id" = attempt."transaction_id"
    WHERE attempt."organization_id" = NEW."organization_id"
      AND attempt."project_id" = NEW."project_id"
      AND attempt."source_intake_id" = NEW."source_intake_id"
      AND attempt."document_revision_id" = NEW."canonical_document_revision_id"
      AND attempt."state" = 'SUCCEEDED'
      AND attempt."transaction_id" = NEW."transaction_id"
      AND event."action" = 'tailoring.source_intake.canonical_document_bound'
      AND event."object_type" = 'SourceIntake'
      AND event."object_id" = NEW."source_intake_id"
      AND event."details"->>'documentRevisionId' = NEW."canonical_document_revision_id"::TEXT
      AND event."details"->>'canonicalSourceArtifactId' = attempt."canonical_source_artifact_id"::TEXT
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'source binding requires its exact ActivityEvent in one transaction'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "source_intakes_canonical_revision_integrity_check"
AFTER UPDATE OF "canonical_document_revision_id" ON "source_intakes"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_source_binding_integrity"();

CREATE FUNCTION "forgeops_tail02_guard_bound_revision_digest"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."content_hash_algorithm" IS DISTINCT FROM OLD."content_hash_algorithm"
    OR NEW."content_hash_digest" IS DISTINCT FROM OLD."content_hash_digest"
  THEN
    IF EXISTS (
      SELECT 1 FROM "source_intakes" source
      WHERE source."organization_id" = OLD."organization_id"
        AND source."canonical_document_revision_id" = OLD."document_revision_id"
    ) OR EXISTS (
      SELECT 1 FROM "canonical_source_artifacts" artifact
      WHERE artifact."organization_id" = OLD."organization_id"
        AND artifact."document_revision_id" = OLD."document_revision_id"
    ) THEN
      RAISE EXCEPTION 'a bound document revision digest is immutable'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "document_revisions_bound_digest_immutable"
BEFORE UPDATE OF "content_hash_algorithm", "content_hash_digest" ON "document_revisions"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_guard_bound_revision_digest"();

CREATE FUNCTION "forgeops_tail02_child_requires_artifact_transaction"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "canonical_source_artifacts" artifact
    WHERE artifact."organization_id" = NEW."organization_id"
      AND artifact."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
      AND artifact."provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
      AND artifact."transaction_id" = NEW."transaction_id"
      AND artifact."transaction_id" = txid_current()
  ) THEN
    RAISE EXCEPTION 'canonical accounting and maps must be inserted with their artifact'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "canonical_source_accounting_units_transaction_check"
AFTER INSERT ON "canonical_source_accounting_units"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_child_requires_artifact_transaction"();
CREATE CONSTRAINT TRIGGER "canonical_source_map_spans_transaction_check"
AFTER INSERT ON "canonical_source_map_spans"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_child_requires_artifact_transaction"();

CREATE FUNCTION "forgeops_tail02_controlled_artifact_graph_integrity"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  source_row "source_intakes"%ROWTYPE;
  unit_total INTEGER;
  unit_min INTEGER;
  unit_max INTEGER;
  mapped_total BIGINT;
  span_total INTEGER;
  span_min INTEGER;
  span_max INTEGER;
  canonical_text TEXT;
BEGIN
  IF NEW."provenance_state" <> 'CONTROLLED_SOURCE_INTAKE' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO source_row
  FROM "source_intakes" source
  WHERE source."organization_id" = NEW."organization_id"
    AND source."project_id" = NEW."source_project_id"
    AND source."source_intake_id" = NEW."source_intake_id"
    AND source."canonical_document_revision_id" = NEW."document_revision_id";

  IF NOT FOUND
    OR source_row."status" <> 'ACCEPTED'
    OR source_row."upload_state" <> 'COMPLETED'
    OR source_row."scan_state" <> 'CLEAN'
    OR source_row."storage_object_version" IS NULL
    OR source_row."storage_etag" IS NULL
    OR source_row."media_type" IS NULL
    OR source_row."byte_length" IS NULL
    OR source_row."sha256" IS NULL
    OR source_row."received_at" IS NULL
    OR source_row."scan_completed_at" IS NULL
    OR source_row."sha256" <> NEW."original_source_file_sha256"
    OR source_row."transaction_id" <> NEW."transaction_id"
  THEN
    RAISE EXCEPTION 'controlled artifact requires the exact accepted bound source object'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "document_revisions" revision
    WHERE revision."organization_id" = NEW."organization_id"
      AND revision."document_revision_id" = NEW."document_revision_id"
      AND revision."content_hash_algorithm" = 'SHA-256'
      AND revision."content_hash_digest" = NEW."original_source_file_sha256"
  ) THEN
    RAISE EXCEPTION 'controlled artifact digest must match its document revision'
      USING ERRCODE = '23514';
  END IF;

  BEGIN
    canonical_text := convert_from(NEW."content", 'UTF8');
  EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN
    RAISE EXCEPTION 'canonical bytes must be valid UTF-8' USING ERRCODE = '23514';
  END;
  IF translate(
       canonical_text,
       chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32)
         || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194)
         || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199)
         || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233)
         || chr(8239) || chr(8287) || chr(12288) || chr(65279),
       ''
     ) = ''
    OR canonical_text <> normalize(canonical_text, NFC)
    OR strpos(canonical_text, E'\r') > 0
    OR octet_length(NEW."content") > 104857600
    OR NEW."content_sha256" <> encode(digest(NEW."content", 'sha256'), 'hex')
    OR NEW."format_version" <> 'forge-canonical-text/v1'
    OR NEW."encoding" <> 'UTF-8'
    OR NEW."unicode_normalization" <> 'NFC'
    OR NEW."line_ending_rule" <> 'LF'
    OR NEW."canonicalization_profile_id" <> 'forgeops.tail02.canonicalization'
    OR NEW."canonicalization_profile_version" <> '1.0.0'
    OR NEW."canonicalization_profile_digest" <> encode(digest(
      'forgeops.tail02.canonicalization@1.0.0|forge-canonical-text/v1|UTF-8|NFC|LF',
      'sha256'
    ), 'hex')
  THEN
    RAISE EXCEPTION 'controlled artifact bytes violate the pinned canonical format'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*), min(unit."ordinal"), max(unit."ordinal"),
         COALESCE(sum(unit."mapped_part_count"), 0)
    INTO unit_total, unit_min, unit_max, mapped_total
  FROM "canonical_source_accounting_units" unit
  WHERE unit."organization_id" = NEW."organization_id"
    AND unit."canonical_source_artifact_id" = NEW."canonical_source_artifact_id";

  SELECT count(*), min(span."ordinal"), max(span."ordinal")
    INTO span_total, span_min, span_max
  FROM "canonical_source_map_spans" span
  WHERE span."organization_id" = NEW."organization_id"
    AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id";

  IF unit_total <> NEW."accounting_unit_count"
    OR unit_min <> 0 OR unit_max <> unit_total - 1
    OR span_total <> NEW."source_map_span_count"
    OR (span_total > 0 AND (span_min <> 0 OR span_max <> span_total - 1))
    OR mapped_total <> span_total
    OR EXISTS (
      SELECT 1 FROM "canonical_source_accounting_units" unit
      WHERE unit."organization_id" = NEW."organization_id"
        AND unit."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
        AND (
          unit."kind" <> NEW."accounting_kind"
          OR unit."mapped_part_count" <> (
            SELECT count(*)
            FROM "canonical_source_map_spans" span
            WHERE span."organization_id" = unit."organization_id"
              AND span."canonical_source_artifact_id" = unit."canonical_source_artifact_id"
              AND span."unit_ordinal" = unit."ordinal"
          )
        )
    )
  THEN
    RAISE EXCEPTION 'canonical accounting must be complete and gap-free'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT span.*,
             lag(span."canonical_byte_end") OVER (ORDER BY span."ordinal") AS prior_end
      FROM "canonical_source_map_spans" span
      WHERE span."organization_id" = NEW."organization_id"
        AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
    ) ordered
    WHERE ordered."canonical_byte_end" > octet_length(NEW."content")
      OR ordered."canonical_byte_start" < COALESCE(ordered.prior_end, 0)
  ) THEN
    RAISE EXCEPTION 'canonical source-map ranges are out of bounds or overlapping'
      USING ERRCODE = '23514';
  END IF;

  PERFORM convert_from(
    substring(
      NEW."content" FROM span."canonical_byte_start" + 1
      FOR span."canonical_byte_end" - span."canonical_byte_start"
    ), 'UTF8'
  )
  FROM "canonical_source_map_spans" span
  WHERE span."organization_id" = NEW."organization_id"
    AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id";

  IF EXISTS (
    SELECT 1 FROM "canonical_source_map_spans" span
    WHERE span."organization_id" = NEW."organization_id"
      AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
      AND (NOT (
        (source_row."extension" = 'txt' AND NEW."accounting_kind" = 'LINE' AND span."locator_kind" = 'TEXT')
        OR (source_row."extension" = 'md' AND NEW."accounting_kind" = 'LINE' AND span."locator_kind" = 'MARKDOWN')
        OR (source_row."extension" = 'csv' AND NEW."accounting_kind" = 'ROW' AND span."locator_kind" = 'CSV')
        OR (source_row."extension" = 'json' AND NEW."accounting_kind" = 'VALUE' AND span."locator_kind" = 'JSON')
        OR (source_row."extension" = 'docx' AND NEW."accounting_kind" = 'BLOCK' AND span."locator_kind" = 'DOCX')
        OR (source_row."extension" = 'pdf' AND NEW."accounting_kind" = 'PAGE' AND span."locator_kind" = 'PDF')
      )
      OR (
        span."locator_kind" IN ('TEXT', 'MARKDOWN')
        AND (span."locator"->>'line')::INTEGER <> span."unit_ordinal" + 1
      )
      OR (
        span."locator_kind" = 'CSV'
        AND (span."locator"->>'row')::INTEGER <> span."unit_ordinal" + 1
      ))
  ) THEN
    RAISE EXCEPTION 'canonical locator kind does not match the admitted source format'
      USING ERRCODE = '23514';
  END IF;

  IF source_row."extension" = 'pdf' AND (
    source_row."page_count" IS NULL
    OR source_row."page_count" <> unit_total
    OR EXISTS (
      SELECT 1 FROM "canonical_source_map_spans" span
      WHERE span."organization_id" = NEW."organization_id"
        AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
        AND (span."locator"->>'page')::INTEGER <> span."unit_ordinal" + 1
    )
  ) THEN
    RAISE EXCEPTION 'PDF canonicalization requires exact page accounting'
      USING ERRCODE = '23514';
  END IF;

  IF source_row."extension" <> 'pdf' AND (
    NEW."ocr_disposition" <> 'NOT_APPLICABLE'
    OR NEW."ocr_provenance" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'non-PDF canonicalization cannot claim OCR provenance'
      USING ERRCODE = '23514';
  END IF;

  IF source_row."extension" = 'pdf' AND (
    NEW."ocr_disposition" = 'NOT_APPLICABLE'
    OR (
      NEW."ocr_disposition" <> 'OCR_APPLIED'
      AND NEW."ocr_provenance" IS NOT NULL
    )
    OR (
      NEW."ocr_disposition" = 'NONE'
      AND EXISTS (
        SELECT 1 FROM "canonical_source_map_spans" span
        WHERE span."organization_id" = NEW."organization_id"
          AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
          AND span."locator"->>'method' = 'OCR'
      )
    )
    OR (
      NEW."ocr_disposition" = 'OCR_APPLIED'
      AND (
        NEW."ocr_provenance" IS NULL
        OR btrim(NEW."ocr_provenance") = ''
        OR NOT EXISTS (
          SELECT 1 FROM "canonical_source_map_spans" span
          WHERE span."organization_id" = NEW."organization_id"
            AND span."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
            AND span."locator"->>'method' = 'OCR'
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'PDF source maps and OCR disposition are inconsistent'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "source_canonicalization_attempts" attempt
    WHERE attempt."organization_id" = NEW."organization_id"
      AND attempt."project_id" = NEW."source_project_id"
      AND attempt."source_intake_id" = NEW."source_intake_id"
      AND attempt."document_revision_id" = NEW."document_revision_id"
      AND attempt."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
      AND attempt."state" = 'SUCCEEDED'
      AND attempt."created_by_person_id" = NEW."created_by_person_id"
      AND attempt."created_session_id" = NEW."created_session_id"
      AND attempt."transaction_id" = NEW."transaction_id"
  ) OR NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    WHERE event."organization_id" = NEW."organization_id"
      AND event."actor_person_id" = NEW."created_by_person_id"
      AND event."actor_session_id" = NEW."created_session_id"
      AND event."action" = 'tailoring.canonical_source_artifacts.created_from_source_intake'
      AND event."object_type" = 'CanonicalSourceArtifact'
      AND event."object_id" = NEW."canonical_source_artifact_id"
      AND event."details"->>'projectId' = NEW."source_project_id"::TEXT
      AND event."details"->>'sourceIntakeId' = NEW."source_intake_id"::TEXT
      AND event."details"->>'documentRevisionId' = NEW."document_revision_id"::TEXT
      AND event."details"->>'originalSourceFileSha256' = NEW."original_source_file_sha256"
      AND event."details"->>'canonicalContentSha256' = NEW."content_sha256"
      AND event."details"->>'canonicalizationProfileDigest' = NEW."canonicalization_profile_digest"
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'controlled artifact requires its success attempt and ActivityEvent'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN
  RAISE EXCEPTION 'canonical spans must address valid UTF-8 boundaries'
    USING ERRCODE = '23514';
END;
$$;

CREATE CONSTRAINT TRIGGER "canonical_source_artifacts_controlled_graph_check"
AFTER INSERT ON "canonical_source_artifacts"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_controlled_artifact_graph_integrity"();

CREATE FUNCTION "forgeops_tail02_attempt_integrity"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  source_row "source_intakes"%ROWTYPE;
BEGIN
  SELECT * INTO source_row
  FROM "source_intakes" source
  WHERE source."organization_id" = NEW."organization_id"
    AND source."project_id" = NEW."project_id"
    AND source."source_intake_id" = NEW."source_intake_id";

  IF NOT FOUND
    OR source_row."status" <> 'ACCEPTED'
    OR source_row."upload_state" <> 'COMPLETED'
    OR source_row."scan_state" <> 'CLEAN'
    OR source_row."storage_object_version" IS NULL
    OR source_row."storage_etag" IS NULL
    OR source_row."media_type" IS NULL
    OR source_row."byte_length" IS NULL
    OR source_row."sha256" IS NULL
    OR source_row."storage_object_version" <> NEW."source_object_version"
    OR source_row."storage_etag" <> NEW."source_storage_etag"
    OR source_row."extension" <> NEW."source_extension"
    OR source_row."media_type" <> NEW."source_media_type"
    OR source_row."byte_length" <> NEW."source_byte_length"
    OR source_row."sha256" <> NEW."original_source_file_sha256"
  THEN
    RAISE EXCEPTION 'canonicalization attempt requires the exact accepted source object'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."document_revision_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "document_revisions" revision
    WHERE revision."organization_id" = NEW."organization_id"
      AND revision."document_revision_id" = NEW."document_revision_id"
  ) THEN
    RAISE EXCEPTION 'canonicalization attempt names an unavailable document revision'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."state" = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "canonical_source_artifacts" artifact
      WHERE artifact."organization_id" = NEW."organization_id"
        AND artifact."source_project_id" = NEW."project_id"
        AND artifact."source_intake_id" = NEW."source_intake_id"
        AND artifact."document_revision_id" = NEW."document_revision_id"
        AND artifact."canonical_source_artifact_id" = NEW."canonical_source_artifact_id"
        AND artifact."provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
        AND artifact."original_source_file_sha256" = NEW."original_source_file_sha256"
        AND artifact."canonicalization_profile_id" = NEW."canonicalization_profile_id"
        AND artifact."canonicalization_profile_version" = NEW."canonicalization_profile_version"
        AND artifact."canonicalization_profile_digest" = NEW."canonicalization_profile_digest"
        AND artifact."extractor_id" = NEW."parser_id"
        AND artifact."extractor_version" = NEW."parser_version"
        AND artifact."created_by_person_id" = NEW."created_by_person_id"
        AND artifact."created_session_id" = NEW."created_session_id"
        AND artifact."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION 'successful canonicalization attempt must share its controlled artifact transaction'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    WHERE event."organization_id" = NEW."organization_id"
      AND event."actor_person_id" = NEW."created_by_person_id"
      AND event."actor_session_id" = NEW."created_session_id"
      AND event."action" = CASE NEW."state"
        WHEN 'SUCCEEDED' THEN 'tailoring.source_canonicalization.succeeded'
        WHEN 'QUARANTINED' THEN 'tailoring.source_canonicalization.quarantined'
        WHEN 'RETRYABLE' THEN 'tailoring.source_canonicalization.retryable'
        ELSE 'tailoring.source_canonicalization.failed'
      END
      AND event."object_type" = 'SourceCanonicalizationAttempt'
      AND event."object_id" = NEW."source_canonicalization_attempt_id"
      AND event."details"->>'projectId' = NEW."project_id"::TEXT
      AND event."details"->>'sourceIntakeId' = NEW."source_intake_id"::TEXT
      AND (event."details"->>'documentRevisionId') IS NOT DISTINCT FROM NEW."document_revision_id"::TEXT
      AND (event."details"->>'canonicalSourceArtifactId') IS NOT DISTINCT FROM NEW."canonical_source_artifact_id"::TEXT
      AND event."details"->>'state' = NEW."state"::TEXT
      AND (event."details"->>'failureCode') IS NOT DISTINCT FROM NEW."failure_code"::TEXT
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'canonicalization attempt requires its exact ActivityEvent in one transaction'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "source_canonicalization_attempts_integrity_check"
AFTER INSERT ON "source_canonicalization_attempts"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_attempt_integrity"();

CREATE TRIGGER "source_canonicalization_attempts_no_update"
BEFORE UPDATE ON "source_canonicalization_attempts"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "source_canonicalization_attempts_no_delete"
BEFORE DELETE ON "source_canonicalization_attempts"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "source_canonicalization_attempts_no_truncate"
BEFORE TRUNCATE ON "source_canonicalization_attempts"
FOR EACH STATEMENT EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_accounting_units_no_update"
BEFORE UPDATE ON "canonical_source_accounting_units"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_accounting_units_no_delete"
BEFORE DELETE ON "canonical_source_accounting_units"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_accounting_units_no_truncate"
BEFORE TRUNCATE ON "canonical_source_accounting_units"
FOR EACH STATEMENT EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_map_spans_no_update"
BEFORE UPDATE ON "canonical_source_map_spans"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_map_spans_no_delete"
BEFORE DELETE ON "canonical_source_map_spans"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "canonical_source_map_spans_no_truncate"
BEFORE TRUNCATE ON "canonical_source_map_spans"
FOR EACH STATEMENT EXECUTE FUNCTION "forgeops_reject_mutation"();

-- One eligibility predicate is shared by API reads and direct-SQL gates.
CREATE FUNCTION "forgeops_tail02_artifact_is_extraction_eligible"(
  requested_organization_id UUID,
  requested_artifact_id UUID,
  requested_revision_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM "canonical_source_artifacts" artifact
    JOIN "source_intakes" source
      ON source."organization_id" = artifact."organization_id"
     AND source."project_id" = artifact."source_project_id"
     AND source."source_intake_id" = artifact."source_intake_id"
     AND source."canonical_document_revision_id" = artifact."document_revision_id"
    JOIN "document_revisions" revision
      ON revision."organization_id" = artifact."organization_id"
     AND revision."document_revision_id" = artifact."document_revision_id"
    WHERE artifact."organization_id" = requested_organization_id
      AND artifact."canonical_source_artifact_id" = requested_artifact_id
      AND artifact."document_revision_id" = requested_revision_id
      AND artifact."provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
      AND artifact."source_project_id" IS NOT NULL
      AND artifact."source_intake_id" IS NOT NULL
      AND artifact."canonicalization_profile_id" IS NOT NULL
      AND artifact."canonicalization_profile_version" IS NOT NULL
      AND artifact."canonicalization_profile_digest" IS NOT NULL
      AND artifact."accounting_kind" IS NOT NULL
      AND artifact."accounting_unit_count" IS NOT NULL
      AND artifact."source_map_span_count" IS NOT NULL
      AND artifact."transaction_id" IS NOT NULL
      AND source."status" = 'ACCEPTED'
      AND source."upload_state" = 'COMPLETED'
      AND source."scan_state" = 'CLEAN'
      AND source."storage_object_version" IS NOT NULL
      AND source."storage_etag" IS NOT NULL
      AND source."sha256" = artifact."original_source_file_sha256"
      AND revision."content_hash_algorithm" = 'SHA-256'
      AND revision."content_hash_digest" = artifact."original_source_file_sha256"
      AND revision."state" IN ('RELEASED', 'OBSOLETE', 'ARCHIVED')
      AND revision."released_at" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "source_canonicalization_attempts" attempt
        WHERE attempt."organization_id" = artifact."organization_id"
          AND attempt."project_id" = artifact."source_project_id"
          AND attempt."source_intake_id" = artifact."source_intake_id"
          AND attempt."document_revision_id" = artifact."document_revision_id"
          AND attempt."canonical_source_artifact_id" = artifact."canonical_source_artifact_id"
          AND attempt."state" = 'SUCCEEDED'
      )
  );
$$;

CREATE FUNCTION "forgeops_tail02_guard_extraction_eligibility"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT "forgeops_tail02_artifact_is_extraction_eligible"(
      NEW."organization_id",
      NEW."canonical_source_artifact_id",
      NEW."document_revision_id"
    ) THEN
      RAISE EXCEPTION 'extraction requires an eligible controlled source artifact'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "extraction_runs_controlled_artifact_check"
BEFORE INSERT ON "extraction_runs"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_guard_extraction_eligibility"();

CREATE FUNCTION "forgeops_tail02_guard_promotion_eligibility"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  run_row "extraction_runs"%ROWTYPE;
BEGIN
  SELECT * INTO run_row
  FROM "extraction_runs" run
  WHERE run."organization_id" = NEW."organization_id"
    AND run."extraction_run_id" = NEW."extraction_run_id";
  IF NOT FOUND OR NOT "forgeops_tail02_artifact_is_extraction_eligible"(
    run_row."organization_id",
    run_row."canonical_source_artifact_id",
    run_row."document_revision_id"
  ) THEN
    RAISE EXCEPTION 'promotion requires an eligible controlled source artifact'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "extraction_promotions_controlled_artifact_check"
BEFORE INSERT ON "extraction_promotions"
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_guard_promotion_eligibility"();


-- Pending intent is immutable; terminal state is an additional audited record.
-- Expired pending operations are derived as RETRYABLE by the scoped read model.
ALTER TABLE "source_canonicalization_attempts"
  ADD CONSTRAINT "source_canonicalization_attempts_operation_fkey"
  FOREIGN KEY ("organization_id", "operation_id")
  REFERENCES "source_canonicalization_operations" ("organization_id", "source_canonicalization_operation_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "source_canonicalization_attempts_org_operation_key"
  ON "source_canonicalization_attempts" ("organization_id", "operation_id");

CREATE FUNCTION "forgeops_tail02_actor_authorized"(
  org_id UUID, project_id_value UUID, person_id_value UUID, session_id_value UUID
) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "auth_sessions" session
  JOIN "auth_identities" identity
    ON identity."organization_id" = session."organization_id"
   AND identity."auth_identity_id" = session."auth_identity_id"
   AND identity."person_id" = session."person_id" AND identity."active" = TRUE
  JOIN "people" person
    ON person."organization_id" = session."organization_id"
   AND person."person_id" = session."person_id" AND person."status" = 'ACTIVE'
  JOIN "project_memberships" membership
    ON membership."organization_id" = session."organization_id"
   AND membership."person_id" = session."person_id"
   AND membership."project_id" = project_id_value
  JOIN "projects" project
    ON project."organization_id" = membership."organization_id"
   AND project."project_id" = membership."project_id" AND project."status" = 'ACTIVE'
  JOIN "role_assignments" assignment
    ON assignment."organization_id" = membership."organization_id"
   AND assignment."person_id" = membership."person_id"
   AND assignment."role_id" = membership."role_id"
  JOIN "roles" role
    ON role."organization_id" = assignment."organization_id"
   AND role."role_id" = assignment."role_id" AND role."key" = 'DOCUMENT_CONTROLLER_ADMIN'
  WHERE session."organization_id" = org_id AND session."person_id" = person_id_value
    AND session."auth_session_id" = session_id_value
    AND session."revoked_at" IS NULL AND session."expires_at" > clock_timestamp()
  FOR SHARE OF session, identity, person, membership, project, assignment, role;
  RETURN FOUND;
END;
$$;

-- A controlled source cannot be released by a direct state update without the
-- same independently authorized, version-bound review and transaction audit.
CREATE FUNCTION "forgeops_tail02_controlled_release_integrity"()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  artifact_row "canonical_source_artifacts"%ROWTYPE;
  event_row "activity_events"%ROWTYPE;
  review_row "document_reviews"%ROWTYPE;
  required_count INTEGER;
  approved_count INTEGER;
  assignment_count INTEGER;
BEGIN
  IF NEW."state" <> 'RELEASED' OR OLD."state" = 'RELEASED' THEN RETURN NEW; END IF;
  SELECT * INTO artifact_row FROM "canonical_source_artifacts"
  WHERE "organization_id" = NEW."organization_id"
    AND "document_revision_id" = NEW."document_revision_id"
    AND "provenance_state" = 'CONTROLLED_SOURCE_INTAKE' LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF OLD."state" <> 'APPROVED' OR NEW."version" <> OLD."version"
    OR NEW."released_at" IS NULL THEN
    RAISE EXCEPTION 'Controlled canonical source release requires the approved document version';
  END IF;
  SELECT * INTO event_row FROM "activity_events" event
  WHERE event."organization_id" = NEW."organization_id"
    AND event."object_id" = NEW."document_revision_id"
    AND event."object_type" = 'DocumentRevision'
    AND event."action" = 'document.revision.released'
    AND event."transaction_id" = txid_current()
    AND event."actor_person_id" <> NEW."authored_by_person_id"
    AND event."details"->>'canonicalSourceArtifactId' = artifact_row."canonical_source_artifact_id"::text
    AND event."details"->>'documentVersion' = NEW."version"::text
  LIMIT 1;
  IF NOT FOUND OR NOT "forgeops_tail02_actor_authorized"(
    NEW."organization_id", artifact_row."source_project_id", event_row."actor_person_id", event_row."actor_session_id"
  ) THEN RAISE EXCEPTION 'Controlled release requires an independent active controller and same-transaction audit'; END IF;
  SELECT * INTO review_row FROM "document_reviews" review
  WHERE review."organization_id" = NEW."organization_id"
    AND review."document_review_id"::text = event_row."details"->>'reviewId'
    AND review."document_revision_id" = NEW."document_revision_id"
    AND review."target_document_version" = NEW."version"
    AND review."status" = 'APPROVED' AND review."approved_at" IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Controlled release requires current approved review evidence'; END IF;
  SELECT COUNT(*) INTO assignment_count FROM "document_review_requirements"
    WHERE "organization_id" = NEW."organization_id" AND "document_review_id" = review_row."document_review_id";
  SELECT COUNT(*) INTO approved_count FROM "document_review_decisions" decision
  JOIN "document_review_requirements" assignment
    ON assignment."organization_id" = decision."organization_id"
    AND assignment."document_review_id" = decision."document_review_id"
    AND assignment."document_review_requirement_id" = decision."document_review_requirement_id"
  WHERE decision."organization_id" = NEW."organization_id"
    AND decision."document_review_id" = review_row."document_review_id"
    AND decision."decision" = 'APPROVE'
    AND decision."reviewed_document_version" = NEW."version"
    AND decision."reviewer_person_id" <> NEW."authored_by_person_id"
    AND (assignment."person_id" = decision."reviewer_person_id"
      OR (assignment."role_key" IS NOT NULL AND decision."authentication_context"->'roleKeys' ? assignment."role_key"));
  required_count := CASE WHEN review_row."review_mode" = 'QUORUM' THEN review_row."quorum" ELSE assignment_count END;
  IF assignment_count = 0 OR required_count IS NULL OR required_count < 1 OR approved_count < required_count
    OR EXISTS (SELECT 1 FROM "document_review_comments" WHERE "organization_id" = NEW."organization_id"
      AND "document_review_id" = review_row."document_review_id" AND "disposition" = 'OPEN')
    OR EXISTS (SELECT 1 FROM "document_review_decisions" WHERE "organization_id" = NEW."organization_id"
      AND "document_review_id" = review_row."document_review_id" AND ("decision" <> 'APPROVE'
        OR "reviewed_document_version" <> NEW."version" OR "reviewer_person_id" = NEW."authored_by_person_id")) THEN
    RAISE EXCEPTION 'Controlled release review requirements are not satisfied';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "document_revisions_controlled_release_integrity"
AFTER UPDATE ON "document_revisions" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_controlled_release_integrity"();

CREATE FUNCTION "forgeops_tail02_operation_integrity"()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE source_row "source_intakes"%ROWTYPE;
BEGIN
  SELECT * INTO source_row FROM "source_intakes" source
  WHERE source."organization_id" = NEW."organization_id"
    AND source."project_id" = NEW."project_id"
    AND source."source_intake_id" = NEW."source_intake_id"
  FOR UPDATE;
  IF NOT FOUND OR source_row."status" <> 'ACCEPTED'
    OR source_row."upload_state" <> 'COMPLETED' OR source_row."scan_state" <> 'CLEAN'
    OR source_row."storage_object_version" IS DISTINCT FROM NEW."source_object_version"
    OR source_row."storage_etag" IS DISTINCT FROM NEW."source_storage_etag"
    OR source_row."sha256" IS DISTINCT FROM NEW."original_source_file_sha256"
    OR source_row."extension" IS DISTINCT FROM NEW."source_extension"
    OR source_row."media_type" IS DISTINCT FROM NEW."source_media_type"
    OR source_row."byte_length" IS DISTINCT FROM NEW."source_byte_length"
    OR NEW."expires_at" <= clock_timestamp()
    OR NOT "forgeops_tail02_actor_authorized"(
      NEW."organization_id", NEW."project_id", NEW."created_by_person_id", NEW."created_session_id"
    )
  THEN RAISE EXCEPTION 'canonicalization operation requires exact accepted source and active authority'
    USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "source_canonicalization_operations" operation
    WHERE operation."organization_id" = NEW."organization_id"
      AND operation."project_id" = NEW."project_id"
      AND operation."source_intake_id" = NEW."source_intake_id"
      AND operation."source_canonicalization_operation_id" <> NEW."source_canonicalization_operation_id"
      AND operation."expires_at" > clock_timestamp()
      AND NOT EXISTS (
        SELECT 1 FROM "source_canonicalization_attempts" terminal
        WHERE terminal."organization_id" = operation."organization_id"
          AND terminal."operation_id" = operation."source_canonicalization_operation_id"
      )
  ) THEN RAISE EXCEPTION 'source already has an active canonicalization operation'
    USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    WHERE event."organization_id" = NEW."organization_id"
      AND event."actor_person_id" = NEW."created_by_person_id"
      AND event."actor_session_id" = NEW."created_session_id"
      AND event."object_type" = 'SourceCanonicalizationOperation'
      AND event."object_id" = NEW."source_canonicalization_operation_id"
      AND event."action" = 'tailoring.source_canonicalization.pending'
      AND event."details"->>'projectId' = NEW."project_id"::TEXT
      AND event."details"->>'sourceIntakeId' = NEW."source_intake_id"::TEXT
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN RAISE EXCEPTION 'pending canonicalization requires same-transaction audit'
    USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "source_canonicalization_operations_capture_transaction_id"
BEFORE INSERT ON "source_canonicalization_operations"
FOR EACH ROW EXECUTE FUNCTION "forgeops_wave1_capture_transaction_id"();
CREATE CONSTRAINT TRIGGER "source_canonicalization_operations_integrity_check"
AFTER INSERT ON "source_canonicalization_operations" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_operation_integrity"();
CREATE TRIGGER "source_canonicalization_operations_no_update"
BEFORE UPDATE ON "source_canonicalization_operations"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "source_canonicalization_operations_no_delete"
BEFORE DELETE ON "source_canonicalization_operations"
FOR EACH ROW EXECUTE FUNCTION "forgeops_reject_mutation"();
CREATE TRIGGER "source_canonicalization_operations_no_truncate"
BEFORE TRUNCATE ON "source_canonicalization_operations"
FOR EACH STATEMENT EXECUTE FUNCTION "forgeops_reject_mutation"();

CREATE FUNCTION "forgeops_tail02_terminal_operation_integrity"()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE operation "source_canonicalization_operations"%ROWTYPE;
BEGIN
  SELECT * INTO operation FROM "source_canonicalization_operations" pending
  WHERE pending."organization_id" = NEW."organization_id"
    AND pending."source_canonicalization_operation_id" = NEW."operation_id";
  IF NOT FOUND
    OR operation."project_id" <> NEW."project_id"
    OR operation."source_intake_id" <> NEW."source_intake_id"
    OR operation."idempotency_key" <> NEW."idempotency_key"
    OR operation."request_fingerprint" <> NEW."request_fingerprint"
    OR operation."source_object_version" <> NEW."source_object_version"
    OR operation."source_storage_etag" <> NEW."source_storage_etag"
    OR operation."source_extension" <> NEW."source_extension"
    OR operation."source_media_type" <> NEW."source_media_type"
    OR operation."source_byte_length" <> NEW."source_byte_length"
    OR operation."original_source_file_sha256" <> NEW."original_source_file_sha256"
    OR operation."canonicalization_profile_digest" <> NEW."canonicalization_profile_digest"
    OR operation."created_by_person_id" <> NEW."created_by_person_id"
    OR operation."created_session_id" <> NEW."created_session_id"
    OR operation."started_at" <> NEW."started_at"
    OR operation."expires_at" <= clock_timestamp()
    OR NEW."completed_at" > operation."expires_at"
    OR (NEW."state" = 'SUCCEEDED' AND (
      operation."parser_id" IS DISTINCT FROM NEW."parser_id"
      OR operation."parser_version" IS DISTINCT FROM NEW."parser_version"
    ))
    OR NOT "forgeops_tail02_actor_authorized"(
      NEW."organization_id", NEW."project_id", NEW."created_by_person_id", NEW."created_session_id"
    )
  THEN RAISE EXCEPTION 'terminal canonicalization must finish its exact live authorized operation'
    USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "source_canonicalization_attempts_operation_check"
AFTER INSERT ON "source_canonicalization_attempts" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "forgeops_tail02_terminal_operation_integrity"();
