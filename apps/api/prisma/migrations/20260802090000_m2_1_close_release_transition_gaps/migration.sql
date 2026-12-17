-- Three holes in the previous remediation, all found in review. Amends [D-0040].
--
-- 1. CONTENT COULD CHANGE IN THE SAME STATEMENT AS THE RELEASE.
--    `content_immutable` froze content when OLD.released_at IS NOT NULL. On the
--    APPROVED -> RELEASED update OLD.released_at is still NULL, so
--        UPDATE … SET state='RELEASED', content_hash_digest='…'
--    released a revision whose content nobody approved. The freeze began one
--    statement too late: it protected what had been released and not the act of
--    releasing.
--
-- 2. A CALLER COULD WRITE RELEASE PROVENANCE ONTO A DRAFT.
--    [D-0040] deleted the provenance-immutability branch as unreachable, arguing
--    that `content_immutable` sorts first and already freezes `released_at`. That
--    argument only covers rows where OLD.released_at IS NOT NULL. On a DRAFT it
--    is NULL, nothing fired, and `UPDATE … SET released_at = now()` on a draft
--    both forged provenance and froze the row — because every guard here keys off
--    that column. The branch was reachable; the reasoning that deleted it checked
--    one direction and not the other.
--
--    The rule that was actually meant: the database stamps `released_at` on the
--    release transition, and it is the only writer. Restored below as that, not
--    as the weaker "cannot change once set".
--
-- 3. AN ARCHIVED DRAFT WAS CLASSIFIED AS RELEASED.
--    DRAFT, UNDER_REVIEW and APPROVED may all go straight to ARCHIVED without
--    ever being released, but the backfill stamped every ARCHIVED row. A draft
--    abandoned and archived became permanently frozen and undeletable, and its
--    audit trail claimed it had governed work. Only RELEASED and OBSOLETE imply
--    a prior release; ARCHIVED implies nothing on its own.
--
-- The common thread with the bugs this remediation set out to fix: a guard was
-- written for the state a record rests in, and the gap was the transition into
-- it. That is the third time in two days.

-- ---------------------------------------------------------------------------
-- 3 first, because the later triggers read this column.
--
-- A row that is ARCHIVED with no release time recorded by any path other than
-- the backfill cannot be distinguished retroactively, so this corrects only what
-- the backfill itself invented: ARCHIVED rows whose release time equals the
-- `updated_at` it copied from. Rows released and later archived keep a genuine
-- stamp from the release transition.
-- ---------------------------------------------------------------------------
UPDATE "document_revisions"
   SET "released_at" = NULL
 WHERE "state" = 'ARCHIVED'
   AND "released_at" IS NOT NULL
   AND "released_at" = "updated_at";

-- ---------------------------------------------------------------------------
-- 1. Freeze content across the release transition, not merely after it.
--
-- `released_at` is excluded from the comparison because the release transition
-- legitimately sets it; the provenance trigger below is what polices that column,
-- and it runs second by name order (content_immutable < release_provenance).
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

    -- Already released, OR being released by this very statement.
    IF OLD.released_at IS NOT NULL OR (OLD.state <> 'RELEASED' AND NEW.state = 'RELEASED') THEN
        old_frozen := to_jsonb(OLD) - 'state' - 'version' - 'updated_at' - 'released_at';
        new_frozen := to_jsonb(NEW) - 'state' - 'version' - 'updated_at' - 'released_at';

        IF new_frozen IS DISTINCT FROM old_frozen THEN
            RAISE EXCEPTION
                'DocumentRevision % is % and its content is immutable',
                OLD.document_revision_id, OLD.state;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. The database is the only writer of release provenance.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forgeops_document_revision_release_provenance() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'DRAFT' THEN
            RAISE EXCEPTION
                'DocumentRevision % must be created as DRAFT, not %: a revision reaches % only by transition',
                NEW.document_revision_id, NEW.state, NEW.state;
        END IF;

        IF NEW.released_at IS NOT NULL THEN
            RAISE EXCEPTION
                'DocumentRevision % cannot be created with a release time: release provenance is stamped by the database',
                NEW.document_revision_id;
        END IF;

        RETURN NEW;
    END IF;

    IF OLD.state <> 'RELEASED' AND NEW.state = 'RELEASED' THEN
        -- Stamped here, and whatever the caller supplied is discarded.
        NEW.released_at := now();
    ELSIF NEW.released_at IS DISTINCT FROM OLD.released_at THEN
        RAISE EXCEPTION
            'DocumentRevision % release provenance is written by the database alone',
            OLD.document_revision_id;
    END IF;

    RETURN NEW;
END;
$$;
