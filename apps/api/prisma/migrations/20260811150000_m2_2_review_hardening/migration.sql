-- M2.2 review hardening.
--
-- New reviews must enter the workflow OPEN.  The completion guard previously
-- ran only for updates, which let a direct SQL/Prisma insert manufacture an
-- already-approved review without any approval evidence.

CREATE OR REPLACE FUNCTION forgeops_document_review_completion_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    current_document_version INTEGER;
    approved_count INTEGER;
    assignment_count INTEGER;
    open_comment_count INTEGER;
    required_count INTEGER;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'OPEN' THEN
            RAISE EXCEPTION 'DocumentReview % must start OPEN', NEW.document_review_id;
        END IF;

        RETURN NEW;
    END IF;

    IF NEW.status = 'APPROVED' AND OLD.status <> 'APPROVED' THEN
        SELECT revision."version"
          INTO current_document_version
          FROM "document_revisions" AS revision
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."document_revision_id" = NEW."document_revision_id";

        IF current_document_version IS NULL OR current_document_version <> NEW."target_document_version" THEN
            RAISE EXCEPTION 'DocumentReview % targets a stale document revision version', NEW.document_review_id;
        END IF;

        SELECT COUNT(*)::INTEGER INTO approved_count
          FROM "document_review_decisions"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id"
           AND "decision" = 'APPROVE';
        SELECT COUNT(*)::INTEGER INTO assignment_count
          FROM "document_review_requirements"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id";
        SELECT COUNT(*)::INTEGER INTO open_comment_count
          FROM "document_review_comments"
         WHERE "organization_id" = NEW."organization_id"
           AND "document_review_id" = NEW."document_review_id"
           AND "disposition" = 'OPEN';

        required_count := CASE
            WHEN NEW."review_mode" = 'QUORUM' THEN COALESCE(NEW."quorum", assignment_count + 1)
            ELSE assignment_count
        END;

        IF approved_count < required_count
            OR (NEW."review_mode" <> 'QUORUM' AND approved_count <> assignment_count)
            OR open_comment_count > 0
        THEN
            RAISE EXCEPTION 'DocumentReview % has not satisfied its approval or comment-disposition requirements', NEW.document_review_id;
        END IF;
    ELSIF NEW.status = 'CHANGES_REQUESTED' AND OLD.status <> 'CHANGES_REQUESTED' THEN
        IF NOT EXISTS (
            SELECT 1 FROM "document_review_decisions"
             WHERE "organization_id" = NEW."organization_id"
               AND "document_review_id" = NEW."document_review_id"
               AND "decision" = 'REQUEST_CHANGES'
        ) THEN
            RAISE EXCEPTION 'DocumentReview % cannot request changes without a decision', NEW.document_review_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER document_reviews_completion_guard ON "document_reviews";

CREATE TRIGGER document_reviews_completion_guard
    BEFORE INSERT OR UPDATE ON "document_reviews"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_review_completion_guard();
