-- NCR-04 follow-up: retain the exact reviewed disposition across projection
-- updates, and reject malformed review evidence before immutable insertion.
-- Additive correction: the independently applied 130000 migration is unchanged.
BEGIN;

CREATE FUNCTION mes4b_ncr_disposition_binding_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Reopen/void retain the historical disposition. Only a new independently
  -- approved INVESTIGATING -> DISPOSITIONED transition may replace it; the
  -- existing projection guard binds that transition to its exact proposal.
  IF NEW.disposition IS DISTINCT FROM OLD.disposition
    AND NOT (OLD.state = 'INVESTIGATING' AND NEW.state = 'DISPOSITIONED') THEN
    RAISE EXCEPTION 'NCR disposition is immutable outside its exact independently approved transition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_ncr_disposition_binding_guard BEFORE UPDATE ON mes_ncrs
  FOR EACH ROW EXECUTE FUNCTION mes4b_ncr_disposition_binding_guard();

CREATE FUNCTION mes4b_board_review_text_valid(value TEXT, maximum INTEGER)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT (value IS NOT NULL AND length(value) BETWEEN 1 AND maximum
    -- JavaScript trim whitespace, matching the shared reviewed-text contract.
    AND value !~ U&'^[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]*$') IS TRUE;
$$;

CREATE FUNCTION mes4b_board_review_evidence_valid(evidence JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE entry JSONB; observed_at TEXT;
BEGIN
  IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN RETURN FALSE; END IF;
  IF jsonb_array_length(evidence) NOT BETWEEN 1 AND 100 THEN RETURN FALSE; END IF;
  FOR entry IN SELECT * FROM jsonb_array_elements(evidence) LOOP
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object'
      OR jsonb_typeof(entry->'reference') IS DISTINCT FROM 'string'
      OR jsonb_typeof(entry->'digestSha256') IS DISTINCT FROM 'string'
      OR jsonb_typeof(entry->'observedAt') IS DISTINCT FROM 'string'
      OR NOT mes4b_board_review_text_valid(entry->>'reference', 500)
      OR ((entry->>'digestSha256') ~ '^[0-9a-f]{64}$') IS NOT TRUE THEN RETURN FALSE; END IF;
    observed_at := entry->>'observedAt';
    -- The shared ISO datetime contract permits UTC minutes or seconds, with
    -- optional fractional seconds. Cast separately to reject impossible dates.
    IF (observed_at ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]+)?)?Z$') IS NOT TRUE THEN
      RETURN FALSE;
    END IF;
    BEGIN
      PERFORM observed_at::timestamp;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RETURN FALSE;
    END;
  END LOOP;
  RETURN TRUE;
END;
$$;

CREATE FUNCTION mes4b_board_approval_payload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'mes_ncr_board_proposals' THEN
    IF jsonb_typeof(NEW.request->'rationale') IS DISTINCT FROM 'string'
      OR NOT mes4b_board_review_text_valid(NEW.request->>'rationale', 2000)
      OR NOT mes4b_board_review_evidence_valid(NEW.request->'evidence') THEN
      RAISE EXCEPTION 'NCR board proposal requires typed review evidence and nonempty rationale';
    END IF;
  ELSIF TG_TABLE_NAME = 'mes_ncr_board_votes' THEN
    IF NOT mes4b_board_review_text_valid(NEW.rationale, 2000)
      OR NOT mes4b_board_review_evidence_valid(NEW.evidence) THEN
      RAISE EXCEPTION 'NCR board vote requires typed review evidence and nonempty rationale';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported NCR board review payload target';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_board_approval_payload_guard BEFORE INSERT ON mes_ncr_board_proposals
  FOR EACH ROW EXECUTE FUNCTION mes4b_board_approval_payload_guard();
CREATE TRIGGER mes4b_board_approval_payload_guard BEFORE INSERT ON mes_ncr_board_votes
  FOR EACH ROW EXECUTE FUNCTION mes4b_board_approval_payload_guard();
COMMIT;
