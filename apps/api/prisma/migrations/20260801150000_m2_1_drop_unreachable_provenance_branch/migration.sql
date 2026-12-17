-- Removes a guard that cannot fire.
--
-- `forgeops_document_revision_release_provenance` carried a branch refusing to
-- change `released_at` once set. It is unreachable, and the reasoning is the
-- ordering: Postgres fires BEFORE UPDATE triggers in name order, so
-- `document_revisions_content_immutable` always runs first. That trigger compares
-- whole rows minus `state`, `version` and `updated_at` whenever `released_at` is
-- set, so any attempt to move `released_at` on a released revision is refused
-- there. And when `released_at` is NULL there is nothing for this branch to
-- protect, so it is skipped. Every path is covered before it is consulted.
--
-- Found by a test that asserted this branch's error message and got the content
-- guard's instead. The right response to "my guard reports the wrong message" was
-- not to loosen the assertion until both matched — this codebase has that bug
-- seven times over, and one of them was written this same session. It was to ask
-- which guard is doing the work, and delete the one that is not.
--
-- The two branches that remain are load-bearing and reachable: an INSERT may only
-- create a DRAFT with no release time, and the transition into RELEASED is what
-- stamps `released_at`.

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
        NEW.released_at := now();
    END IF;

    RETURN NEW;
END;
$$;
