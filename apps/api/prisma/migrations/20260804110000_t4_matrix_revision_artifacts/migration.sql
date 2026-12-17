-- T4b: exact, downloadable artifacts for a frozen MatrixRevision.
--
-- A MatrixRevision remains the authoritative immutable status report.  These
-- rows retain the exact CSV and XLSX bytes generated from that report; a later
-- download never re-renders against live data.  The parent revision's deferred
-- audit requirement remains the audit authority for this atomic freeze.  The
-- artifacts themselves intentionally have no separate ActivityEvent contract.

CREATE TYPE "MatrixRevisionArtifactFormat" AS ENUM ('CSV', 'XLSX');

CREATE TABLE "matrix_revision_artifacts" (
    "matrix_revision_artifact_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "matrix_revision_id" UUID NOT NULL,
    "format" "MatrixRevisionArtifactFormat" NOT NULL,
    "content" BYTEA NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matrix_revision_artifacts_pkey" PRIMARY KEY ("matrix_revision_artifact_id"),
    CONSTRAINT "matrix_revision_artifacts_content_sha256_format" CHECK (
        "content_sha256" ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT "matrix_revision_artifacts_renderer_version_not_blank" CHECK (
        btrim("renderer_version") <> ''
    )
);

-- The globally unique UUID remains the primary key, while this candidate key
-- permits all parent/child authorization to retain organization identity.
CREATE UNIQUE INDEX "matrix_revision_artifacts_organization_id_matrix_revision_artifact_id_key"
    ON "matrix_revision_artifacts" ("organization_id", "matrix_revision_artifact_id");
CREATE UNIQUE INDEX "matrix_revision_artifacts_organization_id_matrix_revision_id_format_key"
    ON "matrix_revision_artifacts" (
        "organization_id", "matrix_revision_id", "format"
    );

ALTER TABLE "matrix_revision_artifacts"
    ADD CONSTRAINT "matrix_revision_artifacts_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "matrix_revision_artifacts"
    ADD CONSTRAINT "matrix_revision_artifacts_matrix_revision_id_fkey"
    FOREIGN KEY ("organization_id", "matrix_revision_id")
    REFERENCES "matrix_revisions" ("organization_id", "matrix_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- `pgcrypto` was installed by T4a.  Check the application-supplied digest
-- against the exact BYTEA value before it can become the immutable download.
-- Recomputing rather than trusting the supplied string means casing, stale
-- hashes, and hashes for a different serialization all fail closed.
CREATE FUNCTION forgeops_matrix_revision_artifact_content_hash_validate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    expected_content_sha256 TEXT;
BEGIN
    IF octet_length(NEW."content") = 0 THEN
        RAISE EXCEPTION 'MatrixRevision artifact content cannot be empty';
    END IF;

    expected_content_sha256 := encode(digest(NEW."content", 'sha256'), 'hex');

    IF NEW."content_sha256" IS DISTINCT FROM expected_content_sha256 THEN
        RAISE EXCEPTION
            'MatrixRevision artifact content SHA-256 must exactly match the stored bytes';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER matrix_revision_artifacts_content_hash_validate
    BEFORE INSERT ON "matrix_revision_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_artifact_content_hash_validate();

-- Artifacts are byte-addressable evidence of a frozen report.  Neither a
-- correction nor a re-render mutates them: a later matrix revision creates its
-- own exact artifacts.
CREATE FUNCTION forgeops_matrix_revision_artifact_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION
        'MatrixRevisionArtifact % is immutable and cannot be changed or deleted',
        OLD."matrix_revision_artifact_id";
END;
$$;

CREATE TRIGGER matrix_revision_artifacts_immutable
    BEFORE UPDATE OR DELETE ON "matrix_revision_artifacts"
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_artifact_immutable();

CREATE FUNCTION forgeops_matrix_revision_artifacts_no_truncate()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% holds immutable MatrixRevision artifacts and cannot be truncated', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER matrix_revision_artifacts_no_truncate
    BEFORE TRUNCATE ON "matrix_revision_artifacts"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_matrix_revision_artifacts_no_truncate();

-- Only new MatrixRevision rows are subject to this T4b completeness rule.
-- Existing T4a history remains readable without retroactive artifact rows.  A
-- deferred constraint lets the single freezing transaction insert its parent,
-- both immutable artifacts, and its parent ActivityEvent in the order needed
-- by their foreign keys before commit.
CREATE FUNCTION forgeops_matrix_revision_requires_exact_export_artifacts()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    artifact_count BIGINT;
    csv_artifact_count BIGINT;
    xlsx_artifact_count BIGINT;
BEGIN
    SELECT
        count(*),
        count(*) FILTER (WHERE artifact."format" = 'CSV'),
        count(*) FILTER (WHERE artifact."format" = 'XLSX')
      INTO artifact_count, csv_artifact_count, xlsx_artifact_count
      FROM "matrix_revision_artifacts" artifact
     WHERE artifact."organization_id" = NEW."organization_id"
       AND artifact."matrix_revision_id" = NEW."matrix_revision_id";

    IF artifact_count <> 2
        OR csv_artifact_count <> 1
        OR xlsx_artifact_count <> 1
    THEN
        RAISE EXCEPTION
            'MatrixRevision requires exactly one CSV and one XLSX artifact in the same transaction';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER matrix_revisions_require_exact_export_artifacts
    AFTER INSERT ON "matrix_revisions"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_matrix_revision_requires_exact_export_artifacts();
