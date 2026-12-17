-- Keep immutable proposal JSON readable through the strict shared command DTO.
-- Additive follow-up; previously applied board migrations remain unchanged.
BEGIN;
CREATE FUNCTION mes4b_board_proposal_strict_shape_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE member JSONB;
BEGIN
  IF jsonb_typeof(NEW.request) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'NCR proposal requires a complete typed request';
  END IF;
  IF NEW.request - ARRAY['expectedVersion', 'boardType', 'disposition', 'boardMembers',
      'quorum', 'votingRule', 'rationale', 'evidence']::text[] <> '{}'::jsonb THEN
    RAISE EXCEPTION 'NCR proposal request contains unsupported fields';
  END IF;
  IF jsonb_typeof(NEW.request->'boardMembers') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'NCR proposal requires a complete typed request';
  END IF;
  FOR member IN SELECT * FROM jsonb_array_elements(NEW.request->'boardMembers') LOOP
    IF jsonb_typeof(member) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'NCR proposal board member requires a typed identity and role';
    END IF;
    IF member - ARRAY['personId', 'role']::text[] <> '{}'::jsonb THEN
      RAISE EXCEPTION 'NCR proposal board member contains unsupported fields';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_board_proposal_strict_shape_guard BEFORE INSERT ON mes_ncr_board_proposals
  FOR EACH ROW EXECUTE FUNCTION mes4b_board_proposal_strict_shape_guard();
COMMIT;
