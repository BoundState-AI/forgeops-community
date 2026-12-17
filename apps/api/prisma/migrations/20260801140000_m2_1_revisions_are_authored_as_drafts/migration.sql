-- A revision is authored, not conjured mid-lifecycle.
--
-- This corrects a guard added one migration ago that could not fire. It read:
--
--     CHECK (state <> 'RELEASED' OR released_at IS NOT NULL)
--
-- and the intent was "an INSERT may not create an already-released revision".
-- But `forgeops_document_revision_release_provenance` is a BEFORE INSERT trigger
-- that stamps `released_at` when it sees state RELEASED — so by the time the
-- CHECK was evaluated the row always satisfied it. The trigger fixed up the row
-- and the constraint congratulated it. An insert straight into RELEASED still
-- succeeded, which was the one thing the constraint existed to stop.
--
-- The rule was also wrong in kind. "A released row has a release time" is a
-- consistency property, and consistency was never the risk; the risk is a
-- release that no one authorized, no one reviewed, and no ActivityEvent records.
-- What has to be true is stronger: a revision begins as a DRAFT and reaches
-- RELEASED only by taking transitions, each of which is authorized.
--
-- This cannot be a CHECK constraint, because CHECK sees only the candidate row
-- and cannot tell an INSERT from an UPDATE — and on UPDATE the state must be
-- free to move. It belongs in the INSERT branch of the trigger.

ALTER TABLE "document_revisions" DROP CONSTRAINT "document_revisions_created_as_draft";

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
