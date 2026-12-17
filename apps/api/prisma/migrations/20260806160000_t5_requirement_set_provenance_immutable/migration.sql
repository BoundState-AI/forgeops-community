-- A requirement set is the immutable import record that anchors source-file
-- provenance and structured-import idempotency.  Source requirements were
-- already immutable, but a direct UPDATE of their parent set could still
-- rewrite the file hash, origin, actor, count, or revision after commit.
--
-- There is no legitimate in-place correction path: a corrected corpus is a
-- separate import/promotion with its own provenance.  Keep the database
-- boundary consistent with that rule rather than relying on service callers.
CREATE TRIGGER requirement_sets_no_update
    BEFORE UPDATE ON "requirement_sets"
    FOR EACH ROW EXECUTE FUNCTION forgeops_reject_mutation();
