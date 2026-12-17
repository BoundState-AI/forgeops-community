-- A Gap is a durable, readable projection of one human rationale. Its shared
-- output contract is intentionally bounded, so reject an invalid direct write
-- instead of committing a row that later matrix or gap reads cannot deserialize.
ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_condition_max_length"
    CHECK (char_length("condition") <= 12000);

-- A scheme's vocabulary is immutable as a set, not merely row-by-row. Record
-- the transaction that created the scheme so initial scheme-plus-code creation
-- remains atomic while all later direct code INSERTs are rejected. Existing
-- schemes receive this migration transaction's identifier and are sealed.
ALTER TABLE "tailoring_schemes"
    ADD COLUMN "code_set_creation_xid" BIGINT NOT NULL DEFAULT txid_current();

CREATE FUNCTION forgeops_tailoring_code_insert_only_during_scheme_creation()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    scheme_creation_xid BIGINT;
BEGIN
    SELECT scheme."code_set_creation_xid"
      INTO scheme_creation_xid
      FROM "tailoring_schemes" scheme
     WHERE scheme."organization_id" = NEW."organization_id"
       AND scheme."tailoring_scheme_id" = NEW."tailoring_scheme_id"
     FOR KEY SHARE;

    -- The tenant-carrying foreign key owns the missing-parent diagnostic.
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    IF scheme_creation_xid <> txid_current() THEN
        RAISE EXCEPTION 'Tailoring scheme code set is sealed; create a successor scheme instead';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_codes_insert_only_during_scheme_creation
    BEFORE INSERT ON "tailoring_codes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_code_insert_only_during_scheme_creation();
