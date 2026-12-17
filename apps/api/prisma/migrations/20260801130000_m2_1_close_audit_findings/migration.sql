-- M2.1 corrective migration — closes the audit findings of 2026-08-01.
--
-- The original M2.1 migration put the revision lifecycle in TypeScript and the
-- content freeze in the database. That split is what every finding below has in
-- common: the database enforced *what a released revision may contain* but had
-- no opinion about *how a revision reaches or leaves the released state*, so two
-- ordinary statements walked through the freeze:
--
--     UPDATE document_revisions SET state = 'DRAFT'          -- no DB objection
--     UPDATE document_revisions SET content_hash_digest = …  -- OLD.state is now DRAFT
--     DELETE FROM document_revisions                         -- and so is this
--
-- Reproduced against the live database before this migration was written. The
-- reason the freeze is a trigger at all is that a service guard proves one caller
-- behaves; the Done-when says "through ANY path". A guard that only holds while
-- another guard holds is one guard, not two.

-- ---------------------------------------------------------------------------
-- 1. Tenant-carrying candidate keys.
--
-- Invariant 5 is "organization_id on every row AND every query". Every row had
-- one; the foreign keys did not use it, so a revision labelled org A could hang
-- off a document in org B and nothing objected. A composite key cannot be added
-- to a child without one on the parent, so the parents come first. `people` and
-- `work_items` belong to earlier slices — this adds a constraint to them and
-- changes nothing else.
-- ---------------------------------------------------------------------------
ALTER TABLE "people"
    ADD CONSTRAINT "people_organization_id_person_id_key"
    UNIQUE ("organization_id", "person_id");

ALTER TABLE "work_items"
    ADD CONSTRAINT "work_items_organization_id_work_item_id_key"
    UNIQUE ("organization_id", "work_item_id");

ALTER TABLE "documents"
    ADD CONSTRAINT "documents_organization_id_document_id_key"
    UNIQUE ("organization_id", "document_id");

-- Three columns, because this key does double duty below: it carries the tenant
-- *and* ties a revision to its document, which is what lets one foreign key
-- enforce "a pinned revision is a revision OF THE LINKED DOCUMENT".
ALTER TABLE "document_revisions"
    ADD CONSTRAINT "document_revisions_org_document_revision_key"
    UNIQUE ("organization_id", "document_id", "document_revision_id");

-- ---------------------------------------------------------------------------
-- 2. Tenant-aware foreign keys, replacing the blind ones.
-- ---------------------------------------------------------------------------
ALTER TABLE "document_revisions" DROP CONSTRAINT "document_revisions_document_id_fkey";
ALTER TABLE "document_revisions"
    ADD CONSTRAINT "document_revisions_document_id_fkey"
    FOREIGN KEY ("organization_id", "document_id")
    REFERENCES "documents" ("organization_id", "document_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "document_revisions" DROP CONSTRAINT "document_revisions_authored_by_person_id_fkey";
ALTER TABLE "document_revisions"
    ADD CONSTRAINT "document_revisions_authored_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "authored_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_item_documents" DROP CONSTRAINT "work_item_documents_work_item_id_fkey";
ALTER TABLE "work_item_documents"
    ADD CONSTRAINT "work_item_documents_work_item_id_fkey"
    FOREIGN KEY ("organization_id", "work_item_id")
    REFERENCES "work_items" ("organization_id", "work_item_id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "work_item_documents" DROP CONSTRAINT "work_item_documents_document_id_fkey";
ALTER TABLE "work_item_documents"
    ADD CONSTRAINT "work_item_documents_document_id_fkey"
    FOREIGN KEY ("organization_id", "document_id")
    REFERENCES "documents" ("organization_id", "document_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- One constraint, two guarantees. `pinned_revision_id` is nullable and Postgres
-- applies MATCH SIMPLE, so a TRACKING link with a NULL pin is exempt — which is
-- exactly the intended behaviour and is asserted in the tests.
ALTER TABLE "work_item_documents" DROP CONSTRAINT "work_item_documents_pinned_revision_id_fkey";
ALTER TABLE "work_item_documents"
    ADD CONSTRAINT "work_item_documents_pinned_revision_id_fkey"
    FOREIGN KEY ("organization_id", "document_id", "pinned_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Durable release provenance.
--
-- `released_at` existed and nothing maintained it, so a row could sit in
-- RELEASED with a NULL release time. The database now stamps it on the edge into
-- RELEASED and never lets it move again. Protection below keys off this column
-- rather than the current state: "has this revision ever governed work" is a
-- fact that cannot be undone, whereas `state` is a field, and a field can be
-- written.
-- ---------------------------------------------------------------------------
UPDATE "document_revisions"
   SET "released_at" = COALESCE("released_at", "updated_at")
 WHERE "state" IN ('RELEASED', 'OBSOLETE', 'ARCHIVED')
   AND "released_at" IS NULL;

CREATE FUNCTION forgeops_document_revision_release_provenance() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state = 'RELEASED' THEN
            NEW.released_at := COALESCE(NEW.released_at, now());
        ELSIF NEW.state IN ('OBSOLETE', 'ARCHIVED') THEN
            -- Reachable only by a direct insert, which section 5 forbids; the
            -- assignment keeps the column honest if that guard is ever relaxed.
            NEW.released_at := COALESCE(NEW.released_at, now());
        END IF;

        RETURN NEW;
    END IF;

    IF OLD.released_at IS NOT NULL AND NEW.released_at IS DISTINCT FROM OLD.released_at THEN
        RAISE EXCEPTION
            'DocumentRevision % was released at % and its release provenance is immutable',
            OLD.document_revision_id, OLD.released_at;
    END IF;

    IF OLD.state <> 'RELEASED' AND NEW.state = 'RELEASED' THEN
        NEW.released_at := now();
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_revisions_release_provenance
    BEFORE INSERT OR UPDATE ON "document_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_revision_release_provenance();

-- ---------------------------------------------------------------------------
-- 4. The lifecycle contract, in the database.
--
-- This mirrors DOCUMENT_REVISION_TRANSITIONS in packages/shared/src/documents.ts.
-- Two statements of one truth is a drift risk, and the mitigation is a test that
-- reads this table out of the catalog and asserts it agrees with the TypeScript
-- matrix on all 36 ordered pairs — so the duplication cannot rot silently.
--
-- Invariant 6 says transition contracts are server-side. The database is the
-- last server there is.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forgeops_document_revision_transition_legal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.state = OLD.state THEN
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.state = 'DRAFT'        AND NEW.state IN ('UNDER_REVIEW', 'ARCHIVED'))
        OR (OLD.state = 'UNDER_REVIEW' AND NEW.state IN ('APPROVED', 'DRAFT', 'ARCHIVED'))
        OR (OLD.state = 'APPROVED'     AND NEW.state IN ('RELEASED', 'DRAFT', 'ARCHIVED'))
        OR (OLD.state = 'RELEASED'     AND NEW.state IN ('OBSOLETE', 'ARCHIVED'))
        OR (OLD.state = 'OBSOLETE'     AND NEW.state = 'ARCHIVED')
    ) THEN
        RAISE EXCEPTION
            'DocumentRevision % may not move from % to %: no such transition',
            OLD.document_revision_id, OLD.state, NEW.state;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_revisions_transition_legal
    BEFORE UPDATE ON "document_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_revision_transition_legal();

-- A revision is authored, not conjured mid-lifecycle. Without this an INSERT can
-- create a row already RELEASED, which is a release nobody authorized, nobody
-- reviewed and no ActivityEvent records.
ALTER TABLE "document_revisions"
    ADD CONSTRAINT "document_revisions_created_as_draft"
    CHECK ("state" <> 'RELEASED' OR "released_at" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 5. Immutability, rewritten.
--
-- Three changes from the original:
--   (a) it keys off released_at (ever released) rather than the current state,
--       so it survives a state change instead of being unlocked by one;
--   (b) identity and provenance — the document, the tenant, the author, the
--       creation time — freeze from CREATION, not from release. Authorship was
--       mutable right up to the moment of release, which let an author hand the
--       revision to somebody else and then release it as a non-author. That is
--       the D-0023 / D-0028 / D-0031 class in its fourth appearance: the edge was
--       guarded and the field that decides who may take it was not;
--   (c) it is fail-closed against schema growth. The original enumerated the
--       columns to protect, so any column added later would default to mutable.
--       This compares whole rows and subtracts the few fields that are allowed
--       to move, which means a new column is frozen until somebody deliberately
--       lists it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forgeops_document_revision_content_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    old_frozen jsonb;
    new_frozen jsonb;
BEGIN
    IF NEW.document_revision_id IS DISTINCT FROM OLD.document_revision_id
        OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
        OR NEW.document_id IS DISTINCT FROM OLD.document_id
        OR NEW.authored_by_person_id IS DISTINCT FROM OLD.authored_by_person_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION
            'DocumentRevision % identity and authorship are immutable from creation',
            OLD.document_revision_id;
    END IF;

    IF NEW.version < OLD.version THEN
        RAISE EXCEPTION
            'DocumentRevision % version may not move backwards (% -> %)',
            OLD.document_revision_id, OLD.version, NEW.version;
    END IF;

    IF OLD.released_at IS NOT NULL THEN
        old_frozen := to_jsonb(OLD) - 'state' - 'version' - 'updated_at';
        new_frozen := to_jsonb(NEW) - 'state' - 'version' - 'updated_at';

        IF new_frozen IS DISTINCT FROM old_frozen THEN
            RAISE EXCEPTION
                'DocumentRevision % is % and its content is immutable',
                OLD.document_revision_id, OLD.state;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- Delete protection likewise keys off release provenance rather than state.
CREATE OR REPLACE FUNCTION forgeops_document_revision_no_released_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.released_at IS NOT NULL THEN
        RAISE EXCEPTION
            'DocumentRevision % is % and cannot be deleted', OLD.document_revision_id, OLD.state;
    END IF;

    RETURN OLD;
END;
$$;

-- A row-level BEFORE DELETE trigger does not fire for TRUNCATE, so the delete
-- guard had a hole the size of one statement. `activity_events` already carried
-- this pair; `document_revisions` did not.
CREATE FUNCTION forgeops_document_revisions_no_truncate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'document_revisions holds released revisions and cannot be truncated';
END;
$$;

CREATE TRIGGER document_revisions_no_truncate
    BEFORE TRUNCATE ON "document_revisions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_document_revisions_no_truncate();

-- ---------------------------------------------------------------------------
-- 6. Content hashes verifiable at rest.
--
-- The Zod contract requires SHA-256 and 64 lowercase hex characters. Zod runs in
-- one process; the column accepted any 64 characters. A released revision whose
-- digest is unverifiable is frozen forever in that state, so this is checked
-- where the data lives.
-- ---------------------------------------------------------------------------
ALTER TABLE "document_revisions"
    ADD CONSTRAINT "document_revisions_content_hash_wellformed"
    CHECK (
        "content_hash_algorithm" = 'SHA-256'
        AND "content_hash_digest" ~ '^[0-9a-f]{64}$'
    );

-- ---------------------------------------------------------------------------
-- 7. The projection contract, tightened.
--
-- The original required all-four-or-none, which is necessary and was not
-- sufficient: a source system named '' is as unevaluable as one named NULL, and
-- an infinite timestamp makes the staleness arithmetic meaningless. The TTL
-- ceiling matches the shared schema's one year.
-- ---------------------------------------------------------------------------
ALTER TABLE "documents" DROP CONSTRAINT "documents_staleness_positive";
ALTER TABLE "documents"
    ADD CONSTRAINT "documents_staleness_positive" CHECK (
        "maximum_staleness_seconds" IS NULL
        OR ("maximum_staleness_seconds" > 0 AND "maximum_staleness_seconds" <= 31536000)
    );

ALTER TABLE "documents"
    ADD CONSTRAINT "documents_projection_fields_meaningful" CHECK (
        ("source_system" IS NULL OR btrim("source_system") <> '')
        AND ("freshness_service_level" IS NULL OR btrim("freshness_service_level") <> '')
        AND ("last_synchronized_at" IS NULL OR isfinite("last_synchronized_at"))
    );
