-- BUILD-02 resumable initiation drafts. These records intentionally precede
-- Project creation: release will create the Project and common Build identity
-- only after the eight governed sections validate.

CREATE OR REPLACE FUNCTION "forgeops_build02_object_has_exact_keys"(
  value JSONB,
  expected_keys TEXT[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  actual_keys TEXT[];
  normalized_expected TEXT[];
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'object' THEN
    RETURN FALSE;
  END IF;

  SELECT COALESCE(array_agg(key ORDER BY key), ARRAY[]::TEXT[])
    INTO actual_keys
    FROM jsonb_object_keys(value) AS key;
  SELECT COALESCE(array_agg(key ORDER BY key), ARRAY[]::TEXT[])
    INTO normalized_expected
    FROM unnest(expected_keys) AS key;
  RETURN actual_keys = normalized_expected;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_text_is_valid"(
  value JSONB,
  maximum_length INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  decoded TEXT;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'string' THEN
    RETURN FALSE;
  END IF;
  decoded := value #>> '{}';
  RETURN length(btrim(decoded)) BETWEEN 1 AND maximum_length;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_nullable_text_is_valid"(
  value JSONB,
  maximum_length INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF value IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN jsonb_typeof(value) = 'null'
    OR "forgeops_build02_text_is_valid"(value, maximum_length);
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_uuid_is_valid"(value JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN value IS NOT NULL
    AND jsonb_typeof(value) = 'string'
    AND (value #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_nullable_uuid_is_valid"(value JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF value IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN jsonb_typeof(value) = 'null' OR "forgeops_build02_uuid_is_valid"(value);
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_nullable_positive_int_is_valid"(
  value JSONB,
  maximum_value BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  decoded TEXT;
BEGIN
  IF value IS NULL THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(value) = 'null' THEN
    RETURN TRUE;
  END IF;
  IF jsonb_typeof(value) <> 'number' THEN
    RETURN FALSE;
  END IF;
  decoded := value #>> '{}';
  IF decoded !~ '^[0-9]+$' THEN
    RETURN FALSE;
  END IF;
  RETURN decoded::NUMERIC BETWEEN 1 AND maximum_value;
EXCEPTION
  WHEN numeric_value_out_of_range THEN RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_text_array_is_valid"(
  value JSONB,
  maximum_items INTEGER,
  maximum_item_length INTEGER,
  require_unique BOOLEAN DEFAULT FALSE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  item JSONB;
  item_count INTEGER;
  distinct_count INTEGER;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'array' THEN
    RETURN FALSE;
  END IF;
  item_count := jsonb_array_length(value);
  IF item_count > maximum_items THEN
    RETURN FALSE;
  END IF;
  FOR item IN SELECT entry FROM jsonb_array_elements(value) AS elements(entry) LOOP
    IF NOT "forgeops_build02_text_is_valid"(item, maximum_item_length) THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  IF require_unique THEN
    SELECT count(DISTINCT entry #>> '{}') INTO distinct_count
      FROM jsonb_array_elements(value) AS elements(entry);
    IF distinct_count <> item_count THEN
      RETURN FALSE;
    END IF;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_uuid_array_is_valid"(
  value JSONB,
  maximum_items INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  item JSONB;
  item_count INTEGER;
  distinct_count INTEGER;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'array' THEN
    RETURN FALSE;
  END IF;
  item_count := jsonb_array_length(value);
  IF item_count > maximum_items THEN
    RETURN FALSE;
  END IF;
  FOR item IN SELECT entry FROM jsonb_array_elements(value) AS elements(entry) LOOP
    IF NOT "forgeops_build02_uuid_is_valid"(item) THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  SELECT count(DISTINCT entry #>> '{}') INTO distinct_count
    FROM jsonb_array_elements(value) AS elements(entry);
  RETURN distinct_count = item_count;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_unknown_path_is_valid"(value TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT value = ANY (ARRAY[
    'scope.projectName', 'scope.projectDescription', 'scope.customerReference',
    'scope.contractReference', 'scope.intendedUse', 'scope.criticality',
    'product.partNumber', 'product.revision', 'product.quantity',
    'product.serialLotStrategy', 'product.material', 'product.drawingReferences',
    'product.specificationReferences', 'controls.governanceClassification',
    'controls.exportControlStatus', 'controls.itarStatus', 'controls.qualityRegimes',
    'controls.retentionPolicy', 'team.responsibleEngineerPersonId',
    'team.qualityEngineerPersonId', 'team.manufacturingEngineerPersonId',
    'team.materialsEngineerPersonId', 'team.approverPersonIds', 'team.deputyPersonIds',
    'sources.plannedSources', 'process.routeSummary', 'process.coldSprayApplicability',
    'process.equipmentFamilies', 'process.outsourcedOperations', 'process.integrations',
    'quality.acceptanceBasis', 'quality.specialProcesses', 'quality.inspectionRequirements',
    'quality.ndtRequirements', 'quality.metrologyRequirements', 'quality.evidenceRequirements'
  ]::TEXT[]);
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_unknowns_json_is_valid"(value JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  item JSONB;
  item_count INTEGER;
  distinct_path_count INTEGER;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) <> 'array' THEN
    RETURN FALSE;
  END IF;
  item_count := jsonb_array_length(value);
  IF item_count > 300 THEN
    RETURN FALSE;
  END IF;
  FOR item IN SELECT entry FROM jsonb_array_elements(value) AS elements(entry) LOOP
    IF NOT "forgeops_build02_object_has_exact_keys"(
      item,
      ARRAY['path', 'reason', 'resolutionOwnerPersonId', 'resolutionPlan']
    )
      OR NOT "forgeops_build02_unknown_path_is_valid"(item ->> 'path')
      OR NOT "forgeops_build02_text_is_valid"(item -> 'reason', 500)
      OR NOT "forgeops_build02_nullable_uuid_is_valid"(item -> 'resolutionOwnerPersonId')
      OR NOT "forgeops_build02_nullable_text_is_valid"(item -> 'resolutionPlan', 500) THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  SELECT count(DISTINCT entry ->> 'path') INTO distinct_path_count
    FROM jsonb_array_elements(value) AS elements(entry);
  RETURN distinct_path_count = item_count;
END;
$$;

CREATE OR REPLACE FUNCTION "forgeops_build02_draft_json_is_valid"(value JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  section JSONB;
  item JSONB;
  unknown_path TEXT;
BEGIN
  IF NOT "forgeops_build02_object_has_exact_keys"(
    value,
    ARRAY['scope', 'product', 'controls', 'team', 'sources', 'process', 'quality', 'reviewRelease']
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'scope';
  IF NOT "forgeops_build02_object_has_exact_keys"(
    section,
    ARRAY['programId', 'projectName', 'projectDescription', 'customerReference',
      'contractReference', 'intendedUse', 'criticality']
  )
    OR NOT "forgeops_build02_uuid_is_valid"(section -> 'programId')
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'projectName', 160)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'projectDescription', 500)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'customerReference', 200)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'contractReference', 200)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'intendedUse', 500)
    OR NOT (
      jsonb_typeof(section -> 'criticality') = 'null'
      OR section ->> 'criticality' IN ('LOW', 'MEDIUM', 'HIGH', 'MISSION_CRITICAL')
    ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'product';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' AND (
    NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['partNumber', 'revision', 'quantity', 'serialLotStrategy', 'material',
        'drawingReferences', 'specificationReferences']
    )
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'partNumber', 160)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'revision', 80)
    OR NOT "forgeops_build02_nullable_positive_int_is_valid"(section -> 'quantity', 10000000)
    OR NOT (
      jsonb_typeof(section -> 'serialLotStrategy') = 'null'
      OR section ->> 'serialLotStrategy' IN (
        'SERIALIZED', 'LOT_CONTROLLED', 'SERIAL_AND_LOT', 'NOT_APPLICABLE', 'UNKNOWN'
      )
    )
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'material', 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'drawingReferences', 100, 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'specificationReferences', 100, 300)
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'controls';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' AND (
    NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['governanceClassification', 'exportControlStatus', 'itarStatus',
        'qualityRegimes', 'retentionPolicy']
    )
    OR section ->> 'governanceClassification' NOT IN ('SYNTHETIC', 'UNKNOWN')
    OR section ->> 'exportControlStatus' NOT IN (
      'NOT_EVALUATED', 'NOT_CONTROLLED', 'CONTROLLED', 'UNKNOWN'
    )
    OR section ->> 'itarStatus' NOT IN ('NOT_EVALUATED', 'NOT_ITAR', 'ITAR', 'UNKNOWN')
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'qualityRegimes', 30, 160)
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'retentionPolicy', 300)
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'team';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' AND (
    NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['responsibleEngineerPersonId', 'qualityEngineerPersonId',
        'manufacturingEngineerPersonId', 'materialsEngineerPersonId',
        'approverPersonIds', 'deputyPersonIds']
    )
    OR NOT "forgeops_build02_nullable_uuid_is_valid"(section -> 'responsibleEngineerPersonId')
    OR NOT "forgeops_build02_nullable_uuid_is_valid"(section -> 'qualityEngineerPersonId')
    OR NOT "forgeops_build02_nullable_uuid_is_valid"(section -> 'manufacturingEngineerPersonId')
    OR NOT "forgeops_build02_nullable_uuid_is_valid"(section -> 'materialsEngineerPersonId')
    OR NOT "forgeops_build02_uuid_array_is_valid"(section -> 'approverPersonIds', 20)
    OR NOT "forgeops_build02_uuid_array_is_valid"(section -> 'deputyPersonIds', 20)
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'sources';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' THEN
    IF NOT "forgeops_build02_object_has_exact_keys"(section, ARRAY['plannedSources'])
      OR COALESCE(jsonb_typeof(section -> 'plannedSources'), 'missing') <> 'array'
      OR jsonb_array_length(section -> 'plannedSources') > 200 THEN
      RETURN FALSE;
    END IF;
    FOR item IN
      SELECT entry FROM jsonb_array_elements(section -> 'plannedSources') AS elements(entry)
    LOOP
      IF NOT "forgeops_build02_object_has_exact_keys"(
        item,
        ARRAY['kind', 'title', 'reference', 'notes']
      )
        OR item ->> 'kind' NOT IN (
          'DRAWING', 'SPECIFICATION', 'STATEMENT_OF_WORK', 'PROCESS_PLAN',
          'INSPECTION_PLAN', 'CUSTOMER_DOCUMENT', 'OTHER'
        )
        OR NOT "forgeops_build02_text_is_valid"(item -> 'title', 300)
        OR NOT "forgeops_build02_nullable_text_is_valid"(item -> 'reference', 300)
        OR NOT "forgeops_build02_nullable_text_is_valid"(item -> 'notes', 500) THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END IF;

  section := value -> 'process';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' AND (
    NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['routeSummary', 'coldSprayApplicability', 'equipmentFamilies',
        'outsourcedOperations', 'integrations']
    )
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'routeSummary', 2000)
    OR section ->> 'coldSprayApplicability' NOT IN ('APPLICABLE', 'NOT_APPLICABLE', 'UNKNOWN')
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'equipmentFamilies', 50, 200)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'outsourcedOperations', 50, 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'integrations', 50, 200)
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'quality';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' AND (
    NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['acceptanceBasis', 'specialProcesses', 'inspectionRequirements',
        'ndtRequirements', 'metrologyRequirements', 'evidenceRequirements']
    )
    OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'acceptanceBasis', 2000)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'specialProcesses', 50, 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'inspectionRequirements', 100, 500)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'ndtRequirements', 50, 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'metrologyRequirements', 50, 300)
    OR NOT "forgeops_build02_text_array_is_valid"(section -> 'evidenceRequirements', 100, 500)
  ) THEN
    RETURN FALSE;
  END IF;

  section := value -> 'reviewRelease';
  IF section IS NULL OR COALESCE(jsonb_typeof(section), 'missing') NOT IN ('object', 'null') THEN
    RETURN FALSE;
  END IF;
  IF jsonb_typeof(section) = 'object' THEN
    IF NOT "forgeops_build02_object_has_exact_keys"(
      section,
      ARRAY['reviewNotes', 'acknowledgedUnknownPaths']
    )
      OR NOT "forgeops_build02_nullable_text_is_valid"(section -> 'reviewNotes', 2000)
      OR NOT "forgeops_build02_text_array_is_valid"(
        section -> 'acknowledgedUnknownPaths', 300, 180, TRUE
      ) THEN
      RETURN FALSE;
    END IF;
    FOR unknown_path IN
      SELECT entry
        FROM jsonb_array_elements_text(section -> 'acknowledgedUnknownPaths') AS elements(entry)
    LOOP
      IF NOT "forgeops_build02_unknown_path_is_valid"(unknown_path) THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END IF;

  RETURN TRUE;
END;
$$;

CREATE TYPE "build_initiation_state" AS ENUM ('DRAFT', 'RELEASED');
CREATE TYPE "build_initiation_step" AS ENUM (
  'SCOPE',
  'PRODUCT',
  'CONTROLS',
  'TEAM',
  'SOURCES',
  'PROCESS',
  'QUALITY',
  'REVIEW_RELEASE'
);

CREATE TABLE "build_initiations" (
  "build_initiation_id" UUID PRIMARY KEY,
  "contract_version" INTEGER NOT NULL DEFAULT 1,
  "organization_id" UUID NOT NULL,
  "program_id" UUID NOT NULL,
  "state" "build_initiation_state" NOT NULL DEFAULT 'DRAFT',
  "current_step" "build_initiation_step" NOT NULL DEFAULT 'SCOPE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "draft_json" JSONB NOT NULL,
  "explicit_unknowns_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "updated_by_person_id" UUID NOT NULL,
  "updated_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "released_at" TIMESTAMPTZ(6),
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "build_initiations_contract_version_check" CHECK ("contract_version" = 1),
  CONSTRAINT "build_initiations_version_check" CHECK ("version" >= 1),
  CONSTRAINT "build_initiations_draft_json_check" CHECK (
    "forgeops_build02_draft_json_is_valid"("draft_json")
  ),
  CONSTRAINT "build_initiations_scope_program_check" CHECK (
    (
      jsonb_typeof("draft_json" -> 'scope') = 'object'
      AND "draft_json" #>> '{scope,programId}' = "program_id"::text
    ) IS TRUE
  ),
  CONSTRAINT "build_initiations_unknowns_json_check" CHECK (
    "forgeops_build02_unknowns_json_is_valid"("explicit_unknowns_json")
  ),
  CONSTRAINT "build_initiations_release_timestamp_check" CHECK (
    ("state" = 'DRAFT' AND "released_at" IS NULL)
    OR ("state" = 'RELEASED' AND "released_at" IS NOT NULL)
  ),
  CONSTRAINT "build_initiations_timestamp_order_check" CHECK ("updated_at" >= "created_at"),
  CONSTRAINT "build_initiations_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiations_program_fkey" FOREIGN KEY ("organization_id", "program_id")
    REFERENCES "programs"("organization_id", "program_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiations_created_person_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiations_created_session_fkey" FOREIGN KEY (
    "organization_id", "created_by_person_id", "created_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiations_updated_person_fkey" FOREIGN KEY (
    "organization_id", "updated_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiations_updated_session_fkey" FOREIGN KEY (
    "organization_id", "updated_by_person_id", "updated_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "build_initiations_org_id_key"
  ON "build_initiations"("organization_id", "build_initiation_id");
CREATE INDEX "build_initiations_org_state_updated_idx"
  ON "build_initiations"("organization_id", "state", "updated_at" DESC);
CREATE INDEX "build_initiations_org_program_state_idx"
  ON "build_initiations"("organization_id", "program_id", "state");

CREATE TABLE "build_initiation_revisions" (
  "build_initiation_revision_id" UUID PRIMARY KEY,
  "organization_id" UUID NOT NULL,
  "build_initiation_id" UUID NOT NULL,
  "contract_version" INTEGER NOT NULL,
  "program_id" UUID NOT NULL,
  "state" "build_initiation_state" NOT NULL,
  "current_step" "build_initiation_step" NOT NULL,
  "version" INTEGER NOT NULL,
  "draft_json" JSONB NOT NULL,
  "explicit_unknowns_json" JSONB NOT NULL,
  "updated_by_person_id" UUID NOT NULL,
  "updated_by_session_id" UUID NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "released_at" TIMESTAMPTZ(6),
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "build_initiation_revisions_contract_version_check" CHECK ("contract_version" = 1),
  CONSTRAINT "build_initiation_revisions_version_check" CHECK ("version" >= 1),
  CONSTRAINT "build_initiation_revisions_draft_json_check" CHECK (
    "forgeops_build02_draft_json_is_valid"("draft_json")
  ),
  CONSTRAINT "build_initiation_revisions_unknowns_json_check" CHECK (
    "forgeops_build02_unknowns_json_is_valid"("explicit_unknowns_json")
  ),
  CONSTRAINT "build_initiation_revisions_scope_program_check" CHECK (
    (
      jsonb_typeof("draft_json" -> 'scope') = 'object'
      AND "draft_json" #>> '{scope,programId}' = "program_id"::text
    ) IS TRUE
  ),
  CONSTRAINT "build_initiation_revisions_release_timestamp_check" CHECK (
    ("state" = 'DRAFT' AND "released_at" IS NULL)
    OR ("state" = 'RELEASED' AND "released_at" IS NOT NULL)
  ),
  CONSTRAINT "build_initiation_revisions_org_fkey" FOREIGN KEY ("organization_id")
    REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiation_revisions_initiation_fkey" FOREIGN KEY (
    "organization_id", "build_initiation_id"
  ) REFERENCES "build_initiations"("organization_id", "build_initiation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiation_revisions_program_fkey" FOREIGN KEY (
    "organization_id", "program_id"
  ) REFERENCES "programs"("organization_id", "program_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiation_revisions_updated_person_fkey" FOREIGN KEY (
    "organization_id", "updated_by_person_id"
  ) REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "build_initiation_revisions_updated_session_fkey" FOREIGN KEY (
    "organization_id", "updated_by_person_id", "updated_by_session_id"
  ) REFERENCES "auth_sessions"("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "build_initiation_revisions_org_build_version_key"
  ON "build_initiation_revisions"("organization_id", "build_initiation_id", "version");
CREATE INDEX "build_initiation_revisions_org_build_version_idx"
  ON "build_initiation_revisions"("organization_id", "build_initiation_id", "version" DESC);

CREATE OR REPLACE FUNCTION "forgeops_guard_build_initiation_revision_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."transaction_id" := txid_current();

  IF NOT EXISTS (
    SELECT 1
    FROM "build_initiations" AS draft
    WHERE draft."organization_id" = NEW."organization_id"
      AND draft."build_initiation_id" = NEW."build_initiation_id"
      AND draft."contract_version" = NEW."contract_version"
      AND draft."program_id" = NEW."program_id"
      AND draft."state" = NEW."state"
      AND draft."current_step" = NEW."current_step"
      AND draft."version" = NEW."version"
      AND draft."draft_json" = NEW."draft_json"
      AND draft."explicit_unknowns_json" = NEW."explicit_unknowns_json"
      AND draft."updated_by_person_id" = NEW."updated_by_person_id"
      AND draft."updated_by_session_id" = NEW."updated_by_session_id"
      AND draft."updated_at" = NEW."updated_at"
      AND draft."released_at" IS NOT DISTINCT FROM NEW."released_at"
      AND draft."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'Build initiation revisions must exactly snapshot a same-transaction mutation.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "build_initiation_revisions_guard_insert"
BEFORE INSERT ON "build_initiation_revisions"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_guard_build_initiation_revision_insert"();

CREATE OR REPLACE FUNCTION "forgeops_reject_build_initiation_revision_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Build initiation revision snapshots are immutable retained records.'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "build_initiation_revisions_no_update"
BEFORE UPDATE ON "build_initiation_revisions"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_reject_build_initiation_revision_mutation"();

CREATE TRIGGER "build_initiation_revisions_no_delete"
BEFORE DELETE ON "build_initiation_revisions"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_reject_build_initiation_revision_mutation"();

CREATE TRIGGER "build_initiation_revisions_no_truncate"
BEFORE TRUNCATE ON "build_initiation_revisions"
FOR EACH STATEMENT
EXECUTE FUNCTION "forgeops_reject_build_initiation_revision_mutation"();

CREATE OR REPLACE FUNCTION "forgeops_guard_build_initiation_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."state" <> 'DRAFT'
     OR NEW."version" <> 1
     OR NEW."released_at" IS NOT NULL
     OR NEW."updated_by_person_id" IS DISTINCT FROM NEW."created_by_person_id"
     OR NEW."updated_by_session_id" IS DISTINCT FROM NEW."created_by_session_id"
     OR NEW."updated_at" IS DISTINCT FROM NEW."created_at" THEN
    RAISE EXCEPTION 'Build initiations must be inserted as an unreleased version-one draft.'
      USING ERRCODE = '23514';
  END IF;

  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "build_initiations_guard_insert"
BEFORE INSERT ON "build_initiations"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_guard_build_initiation_insert"();

CREATE OR REPLACE FUNCTION "forgeops_guard_build_initiation_transition"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."build_initiation_id" IS DISTINCT FROM OLD."build_initiation_id"
     OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."contract_version" IS DISTINCT FROM OLD."contract_version"
     OR NEW."created_by_person_id" IS DISTINCT FROM OLD."created_by_person_id"
     OR NEW."created_by_session_id" IS DISTINCT FROM OLD."created_by_session_id"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Build initiation identity and creation provenance are immutable.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD."state" = 'RELEASED' THEN
    RAISE EXCEPTION 'Released build initiations are immutable.' USING ERRCODE = '23514';
  END IF;

  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Build initiation updates must increment version exactly once.'
      USING ERRCODE = '23514';
  END IF;

  -- The draft foundation must fail closed until the release migration can
  -- prove every required common-build binding in this same transaction.
  IF NEW."state" IS DISTINCT FROM OLD."state" THEN
    RAISE EXCEPTION 'Build initiation release requires the atomic BUILD-02 binding transaction.'
      USING ERRCODE = '23514';
  END IF;

  NEW."updated_at" := clock_timestamp();
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "build_initiations_guard_transition"
BEFORE UPDATE ON "build_initiations"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_guard_build_initiation_transition"();

CREATE OR REPLACE FUNCTION "forgeops_reject_build_initiation_delete"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Build initiations are retained records and cannot be deleted.'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "build_initiations_no_delete"
BEFORE DELETE ON "build_initiations"
FOR EACH ROW
EXECUTE FUNCTION "forgeops_reject_build_initiation_delete"();

CREATE TRIGGER "build_initiations_no_truncate"
BEFORE TRUNCATE ON "build_initiations"
FOR EACH STATEMENT
EXECUTE FUNCTION "forgeops_reject_build_initiation_delete"();

CREATE OR REPLACE FUNCTION "forgeops_build_initiation_requires_activity_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  expected_action TEXT;
BEGIN
  expected_action := CASE
    WHEN TG_OP = 'INSERT' THEN 'build.initiation.created'
    WHEN OLD."state" = 'DRAFT' AND NEW."state" = 'RELEASED' THEN 'build.initiation.released'
    ELSE 'build.initiation.saved'
  END;

  IF NOT EXISTS (
    SELECT 1
    FROM "build_initiation_revisions" AS revision
    WHERE revision."organization_id" = NEW."organization_id"
      AND revision."build_initiation_id" = NEW."build_initiation_id"
      AND revision."contract_version" = NEW."contract_version"
      AND revision."program_id" = NEW."program_id"
      AND revision."state" = NEW."state"
      AND revision."current_step" = NEW."current_step"
      AND revision."version" = NEW."version"
      AND revision."draft_json" = NEW."draft_json"
      AND revision."explicit_unknowns_json" = NEW."explicit_unknowns_json"
      AND revision."updated_by_person_id" = CASE
        WHEN TG_OP = 'INSERT' THEN NEW."created_by_person_id"
        ELSE NEW."updated_by_person_id"
      END
      AND revision."updated_by_session_id" = CASE
        WHEN TG_OP = 'INSERT' THEN NEW."created_by_session_id"
        ELSE NEW."updated_by_session_id"
      END
      AND revision."updated_at" = NEW."updated_at"
      AND revision."released_at" IS NOT DISTINCT FROM NEW."released_at"
      AND revision."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'Build initiation mutation requires a same-transaction immutable revision snapshot.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "activity_events" AS event
    WHERE event."organization_id" = NEW."organization_id"
      AND event."object_type" = 'BuildInitiation'
      AND event."object_id" = NEW."build_initiation_id"
      AND event."action" = expected_action
      AND event."actor_person_id" = CASE
        WHEN TG_OP = 'INSERT' THEN NEW."created_by_person_id"
        ELSE NEW."updated_by_person_id"
      END
      AND event."actor_session_id" = CASE
        WHEN TG_OP = 'INSERT' THEN NEW."created_by_session_id"
        ELSE NEW."updated_by_session_id"
      END
      AND event."details" ->> 'version' = NEW."version"::text
      AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION 'Build initiation mutation requires a same-transaction ActivityEvent.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "build_initiations_transition_requires_activity_event"
AFTER INSERT OR UPDATE ON "build_initiations"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "forgeops_build_initiation_requires_activity_event"();
