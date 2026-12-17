-- NCR-04: a proposal is not a signature. Each vote has its own authenticated
-- request transaction; final decisions refer to those immutable votes.
BEGIN;
ALTER TABLE mes_ncrs ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);

CREATE TABLE mes_ncr_board_proposals (
  mes_ncr_board_proposal_id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  project_id UUID NOT NULL,
  ncr_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  expected_ncr_version INTEGER NOT NULL CHECK (expected_ncr_version > 0),
  request JSONB NOT NULL,
  board_members JSONB NOT NULL,
  canonical_content TEXT NOT NULL,
  content_digest_sha256 CHAR(64) NOT NULL,
  actor_person_id UUID NOT NULL,
  actor_session_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  transaction_id BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT mes_ncr_board_proposals_org_id_key UNIQUE (organization_id, mes_ncr_board_proposal_id),
  CONSTRAINT mes_ncr_board_proposals_org_project_id_key UNIQUE (organization_id, project_id, mes_ncr_board_proposal_id),
  CONSTRAINT mes_ncr_board_proposals_ncr_revision_key UNIQUE (organization_id, ncr_id, revision),
  CONSTRAINT mes_ncr_board_proposals_ncr_fkey FOREIGN KEY (organization_id, project_id, ncr_id)
    REFERENCES mes_ncrs (organization_id, project_id, mes_ncr_id) ON DELETE RESTRICT,
  CONSTRAINT mes_ncr_board_proposals_actor_fkey FOREIGN KEY (organization_id, actor_person_id)
    REFERENCES people (organization_id, person_id) ON DELETE RESTRICT,
  CONSTRAINT mes_ncr_board_proposals_session_fkey FOREIGN KEY (organization_id, actor_person_id, actor_session_id)
    REFERENCES auth_sessions (organization_id, person_id, auth_session_id) ON DELETE RESTRICT,
  CONSTRAINT mes_ncr_board_proposals_digest_check CHECK
    (encode(digest(convert_to(canonical_content, 'UTF8'), 'sha256'), 'hex') = content_digest_sha256)
);
CREATE INDEX mes_ncr_board_proposals_ncr_idx ON mes_ncr_board_proposals (organization_id, project_id, ncr_id);

ALTER TABLE mes_ncr_board_decisions ADD COLUMN proposal_id UUID,
  ADD CONSTRAINT mes_ncr_board_decisions_proposal_fkey FOREIGN KEY (organization_id, project_id, proposal_id)
    REFERENCES mes_ncr_board_proposals (organization_id, project_id, mes_ncr_board_proposal_id) ON DELETE RESTRICT,
  ADD CONSTRAINT mes_ncr_board_decisions_proposal_key UNIQUE (organization_id, proposal_id);
ALTER TABLE mes_ncr_board_votes ALTER COLUMN decision_id DROP NOT NULL,
  ADD COLUMN proposal_id UUID,
  ADD CONSTRAINT mes_ncr_board_votes_parent_check CHECK ((decision_id IS NULL) <> (proposal_id IS NULL)),
  ADD CONSTRAINT mes_ncr_board_votes_proposal_fkey FOREIGN KEY (organization_id, project_id, proposal_id)
    REFERENCES mes_ncr_board_proposals (organization_id, project_id, mes_ncr_board_proposal_id) ON DELETE RESTRICT,
  ADD CONSTRAINT mes_ncr_board_votes_proposal_person_key UNIQUE (organization_id, proposal_id, person_id),
  ADD CONSTRAINT mes_ncr_board_votes_proposal_session_key UNIQUE (organization_id, proposal_id, session_id),
  ADD CONSTRAINT mes_ncr_board_votes_proposal_transaction_key UNIQUE (organization_id, proposal_id, transaction_id);

-- This is deliberately a live directory check, including the role-specific
-- project membership. Row locks serialize membership/session/role revocation.
CREATE FUNCTION mes4b_board_authority_active(org UUID, project UUID, person UUID, session UUID, required_role TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM auth_sessions s
  JOIN auth_identities i ON i.organization_id = s.organization_id AND i.auth_identity_id = s.auth_identity_id
    AND i.person_id = s.person_id AND i.active
  JOIN people p ON p.organization_id = s.organization_id AND p.person_id = s.person_id AND p.status = 'ACTIVE'
  JOIN projects pr ON pr.organization_id = p.organization_id AND pr.project_id = project AND pr.status = 'ACTIVE'
  JOIN project_memberships m ON m.organization_id = pr.organization_id AND m.project_id = pr.project_id AND m.person_id = p.person_id
  JOIN role_assignments a ON a.organization_id = m.organization_id AND a.person_id = m.person_id AND a.role_id = m.role_id
  JOIN roles r ON r.organization_id = a.organization_id AND r.role_id = a.role_id AND r.active
  WHERE s.organization_id = org AND s.person_id = person AND s.auth_session_id = session
    AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    AND r.key IN ('QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER', 'ENGINEER')
    AND (required_role IS NULL OR r.key = required_role)
  FOR SHARE OF s, i, p, pr, m, a, r;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION mes4b_board_proposal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ncr mes_ncrs%ROWTYPE; member JSONB; prior_revision INTEGER; content JSONB; member_count INTEGER; member_name TEXT;
BEGIN
  SELECT * INTO STRICT ncr FROM mes_ncrs WHERE organization_id = NEW.organization_id
    AND project_id = NEW.project_id AND mes_ncr_id = NEW.ncr_id FOR UPDATE;
  IF ncr.state <> 'INVESTIGATING' OR ncr.version <> NEW.expected_ncr_version THEN
    RAISE EXCEPTION 'NCR proposal requires the current investigating version';
  END IF;
  IF NOT mes4b_board_authority_active(NEW.organization_id, NEW.project_id, NEW.actor_person_id, NEW.actor_session_id, NULL) THEN
    RAISE EXCEPTION 'NCR proposal requires current authenticated directory authority';
  END IF;
  SELECT GREATEST(COALESCE((SELECT MAX(revision) FROM mes_ncr_board_proposals WHERE organization_id = NEW.organization_id AND ncr_id = NEW.ncr_id), 0),
    COALESCE((SELECT MAX(revision) FROM mes_ncr_board_decisions WHERE organization_id = NEW.organization_id AND ncr_id = NEW.ncr_id), 0)) INTO prior_revision;
  IF NEW.revision <> prior_revision + 1 THEN RAISE EXCEPTION 'NCR proposal revision is stale'; END IF;
  content := NEW.canonical_content::jsonb;
  -- Positive shape predicates are intentional: SQL NULL must never pass a guard.
  IF jsonb_typeof(content) IS DISTINCT FROM 'object'
    OR jsonb_typeof(NEW.request) IS DISTINCT FROM 'object'
    OR jsonb_typeof(NEW.request->'boardMembers') IS DISTINCT FROM 'array'
    OR jsonb_typeof(NEW.board_members) IS DISTINCT FROM 'array'
    OR jsonb_typeof(NEW.request->'expectedVersion') IS DISTINCT FROM 'number'
    OR jsonb_typeof(NEW.request->'quorum') IS DISTINCT FROM 'number'
    OR jsonb_typeof(NEW.request->'votingRule') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.request->'disposition') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.request->'rationale') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.request->'evidence') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'NCR proposal requires complete typed request and board evidence';
  END IF;
  IF (NEW.request->>'disposition' IN ('USE_AS_IS', 'REWORK', 'REPAIR', 'SCRAP', 'RETURN')) IS NOT TRUE
    OR length(btrim(NEW.request->>'rationale')) NOT BETWEEN 1 AND 2000
    OR jsonb_array_length(NEW.request->'evidence') NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'NCR proposal disposition, rationale, or evidence is invalid';
  END IF;
  IF content->>'proposalId' IS DISTINCT FROM NEW.mes_ncr_board_proposal_id::text
    OR content->>'organizationId' IS DISTINCT FROM NEW.organization_id::text
    OR content->>'projectId' IS DISTINCT FROM NEW.project_id::text
    OR content->>'ncrId' IS DISTINCT FROM NEW.ncr_id::text
    OR content->>'snapshotSha256' IS DISTINCT FROM ncr.snapshot_sha256::text
    OR (content->>'revision')::integer IS DISTINCT FROM NEW.revision
    OR (content->>'expectedNcrVersion')::integer IS DISTINCT FROM NEW.expected_ncr_version
    OR content->'request' IS DISTINCT FROM NEW.request OR content->'boardMembers' IS DISTINCT FROM NEW.board_members
    OR (NEW.request->>'expectedVersion')::integer IS DISTINCT FROM ncr.version
    OR NEW.request->>'boardType' IS DISTINCT FROM ncr.board_type::text
    OR content->>'contractVersion' IS DISTINCT FROM 'forgeops-mes4b-ncr-disposition/1.0.0'
    OR NEW.request ? 'votes' THEN RAISE EXCEPTION 'NCR proposal content is not bound to the exact target'; END IF;
  member_count := jsonb_array_length(NEW.request->'boardMembers');
  IF member_count < 2 OR member_count > 20 OR (NEW.request->>'quorum')::integer < 2
    OR jsonb_array_length(NEW.board_members) <> member_count
    OR (SELECT COUNT(DISTINCT value->>'personId') FROM jsonb_array_elements(NEW.board_members)) <> member_count
    OR (NEW.request->>'quorum')::integer > member_count
    OR NEW.request->>'votingRule' NOT IN ('UNANIMOUS', 'QUORUM')
    OR (NEW.request->>'votingRule' = 'UNANIMOUS' AND (NEW.request->>'quorum')::integer <> member_count)
    OR (SELECT COUNT(DISTINCT value->>'personId') FROM jsonb_array_elements(NEW.request->'boardMembers')) <> member_count
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.request->'boardMembers') m WHERE m->>'role' = 'QUALITY_ENGINEER')
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.request->'boardMembers') m WHERE m->>'role' IN ('ENGINEER', 'MANUFACTURING_ENGINEER')) THEN
    RAISE EXCEPTION 'NCR proposal requires independent quality and technical seats and a supported quorum';
  END IF;
  FOR member IN SELECT * FROM jsonb_array_elements(NEW.request->'boardMembers') LOOP
    SELECT p.display_name INTO member_name FROM people p JOIN project_memberships m ON m.organization_id = p.organization_id AND m.person_id = p.person_id
      JOIN role_assignments a ON a.organization_id = m.organization_id AND a.person_id = m.person_id AND a.role_id = m.role_id
      JOIN roles r ON r.organization_id = a.organization_id AND r.role_id = a.role_id AND r.active
      WHERE p.organization_id = NEW.organization_id AND p.person_id = (member->>'personId')::uuid
        AND p.status = 'ACTIVE' AND m.project_id = NEW.project_id AND r.key = member->>'role'
        AND r.key IN ('QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER', 'ENGINEER')
      FOR SHARE OF p, m, a, r;
    IF NOT FOUND THEN RAISE EXCEPTION 'NCR board seat lacks current project directory authority'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.board_members) frozen
      WHERE frozen->>'personId' = member->>'personId' AND frozen->>'role' = member->>'role'
        AND frozen->>'authority' = member->>'role' AND frozen->>'identityLabel' = member_name
        AND frozen->'independentIdentity' = 'true'::jsonb) THEN
      RAISE EXCEPTION 'NCR frozen board roster must match current directory identities and roles';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_board_proposal_guard BEFORE INSERT ON mes_ncr_board_proposals FOR EACH ROW EXECUTE FUNCTION mes4b_board_proposal_guard();
CREATE TRIGGER mes4b_board_proposal_capture_tx BEFORE INSERT ON mes_ncr_board_proposals FOR EACH ROW EXECUTE FUNCTION mes4b_capture_transaction_id();
CREATE TRIGGER mes4b_board_proposal_immutable BEFORE UPDATE OR DELETE ON mes_ncr_board_proposals FOR EACH ROW EXECUTE FUNCTION mes4b_reject_immutable_mutation();
CREATE TRIGGER mes4b_board_proposal_no_truncate BEFORE TRUNCATE ON mes_ncr_board_proposals FOR EACH STATEMENT EXECUTE FUNCTION mes4b_reject_immutable_mutation();

CREATE FUNCTION mes4b_board_proposal_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM activity_events e WHERE e.organization_id = NEW.organization_id
    AND e.object_type = 'MesNcrBoardProposal' AND e.object_id = NEW.mes_ncr_board_proposal_id
    AND e.action = 'mes.ncr.decision' AND e.actor_person_id = NEW.actor_person_id
    AND e.actor_session_id = NEW.actor_session_id AND e.transaction_id = NEW.transaction_id) THEN
    RAISE EXCEPTION 'NCR proposal requires its exact same-transaction audit';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER mes4b_board_proposal_audit AFTER INSERT ON mes_ncr_board_proposals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4b_board_proposal_audit();

CREATE FUNCTION mes4b_independent_board_vote_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE proposal mes_ncr_board_proposals%ROWTYPE; ncr mes_ncrs%ROWTYPE; approval approval_events%ROWTYPE; member JSONB;
BEGIN
  IF NEW.proposal_id IS NULL OR NEW.decision_id IS NOT NULL THEN RAISE EXCEPTION 'New NCR votes require an independently reviewed proposal'; END IF;
  SELECT * INTO STRICT proposal FROM mes_ncr_board_proposals WHERE organization_id = NEW.organization_id
    AND project_id = NEW.project_id AND ncr_id = NEW.ncr_id AND mes_ncr_board_proposal_id = NEW.proposal_id;
  SELECT * INTO STRICT ncr FROM mes_ncrs WHERE organization_id = NEW.organization_id AND mes_ncr_id = NEW.ncr_id FOR UPDATE;
  IF ncr.state <> 'INVESTIGATING' OR ncr.version <> proposal.expected_ncr_version
    OR EXISTS (SELECT 1 FROM mes_ncr_board_proposals p WHERE p.organization_id = NEW.organization_id AND p.ncr_id = NEW.ncr_id AND p.revision > proposal.revision)
    OR EXISTS (SELECT 1 FROM mes_ncr_board_decisions d WHERE d.organization_id = NEW.organization_id AND d.proposal_id = NEW.proposal_id) THEN
    RAISE EXCEPTION 'NCR vote target is stale or already decided';
  END IF;
  SELECT m INTO member FROM jsonb_array_elements(proposal.request->'boardMembers') m WHERE m->>'personId' = NEW.person_id::text;
  IF member IS NULL OR member->>'role' IS DISTINCT FROM NEW.authority
    OR NOT mes4b_board_authority_active(NEW.organization_id, NEW.project_id, NEW.person_id, NEW.session_id, NEW.authority) THEN
    RAISE EXCEPTION 'NCR vote lacks its own current authenticated board authority';
  END IF;
  SELECT * INTO STRICT approval FROM approval_events WHERE organization_id = NEW.organization_id AND approval_event_id = NEW.approval_event_id;
  IF approval.actor_person_id <> NEW.person_id OR approval.actor_session_id IS DISTINCT FROM NEW.session_id
    OR approval.target_type <> 'MES4B_NCR_DISPOSITION' OR approval.target_id <> NEW.ncr_id
    OR approval.target_revision <> proposal.revision OR approval.decision::text <> NEW.vote::text
    OR approval.role_context IS DISTINCT FROM NEW.authority
    OR approval.seat::text IS DISTINCT FROM (CASE WHEN NEW.authority = 'QUALITY_ENGINEER' THEN 'QUALITY' ELSE 'TECHNICAL' END)
    OR approval.authentication_context->'authenticated' IS DISTINCT FROM 'true'::jsonb
    OR approval.authentication_context->>'source' IS DISTINCT FROM 'SESSION_BOUND_COMMAND'
    OR approval.authentication_context->>'ncrId' IS DISTINCT FROM NEW.ncr_id::text
    OR approval.authentication_context->>'roleKey' IS DISTINCT FROM NEW.authority
    OR approval.authentication_context->>'proposalId' IS DISTINCT FROM NEW.proposal_id::text
    OR approval.authentication_context->>'contentDigestSha256' IS DISTINCT FROM proposal.content_digest_sha256::text
    OR approval.authentication_context->>'rationale' IS DISTINCT FROM NEW.rationale
    OR approval.authentication_context->'evidence' IS DISTINCT FROM NEW.evidence THEN
    RAISE EXCEPTION 'NCR approval does not bind this exact signer, target, decision, and evidence';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_independent_board_vote_guard BEFORE INSERT ON mes_ncr_board_votes FOR EACH ROW EXECUTE FUNCTION mes4b_independent_board_vote_guard();

CREATE FUNCTION mes4b_independent_approval_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.target_type <> 'MES4B_NCR_DISPOSITION' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM mes_ncr_board_votes v JOIN activity_events e
      ON e.organization_id = v.organization_id AND e.actor_person_id = v.person_id AND e.actor_session_id = v.session_id
    WHERE v.organization_id = NEW.organization_id AND v.approval_event_id = NEW.approval_event_id
      AND v.proposal_id IS NOT NULL AND v.person_id = NEW.actor_person_id AND v.session_id = NEW.actor_session_id
      AND v.transaction_id = txid_current() AND e.transaction_id = v.transaction_id
      AND e.object_type = 'ApprovalEvent' AND e.object_id = NEW.approval_event_id AND e.action = 'mes.ncr.decision') THEN
    RAISE EXCEPTION 'NCR ApprovalEvent requires an individually submitted vote and exact same-transaction audit';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER mes4b_independent_approval_audit AFTER INSERT ON approval_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes4b_independent_approval_audit();

CREATE FUNCTION mes4b_independent_board_decision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE proposal mes_ncr_board_proposals%ROWTYPE; ncr mes_ncrs%ROWTYPE; vote mes_ncr_board_votes%ROWTYPE; total INTEGER := 0;
  quality INTEGER := 0; technical INTEGER := 0; rejected BOOLEAN := FALSE; expected_approval BOOLEAN;
BEGIN
  IF NEW.proposal_id IS NULL THEN RAISE EXCEPTION 'New NCR decisions require an independently reviewed proposal'; END IF;
  SELECT * INTO STRICT proposal FROM mes_ncr_board_proposals WHERE organization_id = NEW.organization_id
    AND project_id = NEW.project_id AND ncr_id = NEW.ncr_id AND mes_ncr_board_proposal_id = NEW.proposal_id;
  SELECT * INTO STRICT ncr FROM mes_ncrs WHERE organization_id = NEW.organization_id
    AND project_id = NEW.project_id AND mes_ncr_id = NEW.ncr_id FOR UPDATE;
  IF ncr.state <> 'INVESTIGATING' OR ncr.version <> proposal.expected_ncr_version
    OR EXISTS (SELECT 1 FROM mes_ncr_board_proposals p WHERE p.organization_id = NEW.organization_id
      AND p.ncr_id = NEW.ncr_id AND p.revision > proposal.revision) THEN
    RAISE EXCEPTION 'NCR final decision requires the current investigating version and latest proposal';
  END IF;
  IF jsonb_typeof(NEW.authority) IS DISTINCT FROM 'object'
    OR jsonb_typeof(NEW.authority->'approvalEventIds') IS DISTINCT FROM 'array'
    OR NEW.authority->>'proposalId' IS DISTINCT FROM NEW.proposal_id::text
    OR NEW.authority->>'contentDigestSha256' IS DISTINCT FROM proposal.content_digest_sha256::text
    OR NEW.authority->'quorum' IS DISTINCT FROM proposal.request->'quorum'
    OR NEW.authority->'votingRule' IS DISTINCT FROM proposal.request->'votingRule' THEN
    RAISE EXCEPTION 'NCR final authority must identify the exact proposal and immutable vote set';
  END IF;
  IF NEW.revision <> proposal.revision OR NEW.content_digest_sha256 <> proposal.content_digest_sha256
    OR NEW.board_members <> proposal.board_members OR NEW.board_type::text IS DISTINCT FROM proposal.request->>'boardType'
    OR NEW.disposition::text IS DISTINCT FROM proposal.request->>'disposition'
    OR NEW.quorum IS DISTINCT FROM (proposal.request->>'quorum')::integer
    OR NEW.voting_rule IS DISTINCT FROM proposal.request->>'votingRule'
    OR NEW.rationale IS DISTINCT FROM proposal.request->>'rationale' OR NEW.evidence IS DISTINCT FROM proposal.request->'evidence' THEN
    RAISE EXCEPTION 'NCR decision changed the reviewed proposal';
  END IF;
  FOR vote IN SELECT * FROM mes_ncr_board_votes v WHERE v.organization_id = NEW.organization_id AND v.proposal_id = NEW.proposal_id ORDER BY person_id LOOP
    IF NOT mes4b_board_authority_active(vote.organization_id, vote.project_id, vote.person_id, vote.session_id, vote.authority)
      OR (NEW.authority->'approvalEventIds' @> jsonb_build_array(vote.approval_event_id::text)) IS NOT TRUE THEN
      RAISE EXCEPTION 'NCR quorum contains stale authority or omits an immutable vote';
    END IF;
    total := total + 1;
    rejected := rejected OR vote.vote = 'REJECT';
    IF vote.authority = 'QUALITY_ENGINEER' THEN quality := quality + 1; ELSE technical := technical + 1; END IF;
  END LOOP;
  expected_approval := NOT rejected AND total >= NEW.quorum AND quality > 0 AND technical > 0;
  IF NEW.approved IS DISTINCT FROM expected_approval OR (NOT NEW.approved AND NOT rejected)
    OR jsonb_array_length(NEW.authority->'approvalEventIds') <> total
    OR NOT EXISTS (SELECT 1 FROM mes_ncr_board_votes v WHERE v.organization_id = NEW.organization_id
      AND v.proposal_id = NEW.proposal_id AND v.person_id = NEW.actor_person_id AND v.session_id = NEW.actor_session_id
      AND v.transaction_id = txid_current()) THEN
    RAISE EXCEPTION 'NCR disposition requires independently authenticated quality and technical quorum';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mes4b_independent_board_decision_guard BEFORE INSERT ON mes_ncr_board_decisions FOR EACH ROW EXECUTE FUNCTION mes4b_independent_board_decision_guard();

-- Preserve the existing immutable snapshot and lifecycle checks while making
-- every projection update invalidate proposals for the previous version.
CREATE OR REPLACE FUNCTION mes4b_ncr_projection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
     - 'disposition' - 'acceptance_blocked' - 'genealogy_revision' - 'accepted_affected_items'
     - 'closure_work_item_id' - 'closure_waiver' - 'escaped' - 'updated_at' - 'closed_at' - 'transaction_id' - 'version'
     <> to_jsonb(OLD) - 'state' - 'record_hold_state' - 'physical_quarantine_state'
     - 'disposition' - 'acceptance_blocked' - 'genealogy_revision' - 'accepted_affected_items'
     - 'closure_work_item_id' - 'closure_waiver' - 'escaped' - 'updated_at' - 'closed_at' - 'transaction_id' - 'version' THEN
    RAISE EXCEPTION 'MES4B NCR source and snapshot fields are immutable';
  END IF;
  IF NOT (
    (OLD.state = 'OPEN' AND NEW.state IN ('CONTAINED', 'VOIDED')) OR
    (OLD.state = 'CONTAINED' AND NEW.state IN ('INVESTIGATING', 'VOIDED')) OR
    (OLD.state = 'INVESTIGATING' AND NEW.state IN ('DISPOSITIONED', 'VOIDED')) OR
    (OLD.state = 'DISPOSITIONED' AND NEW.state IN ('VERIFIED', 'VOIDED')) OR
    (OLD.state = 'VERIFIED' AND NEW.state IN ('CLOSED', 'VOIDED')) OR
    (OLD.state = 'CLOSED' AND NEW.state = 'REOPENED') OR
    (OLD.state = 'REOPENED' AND NEW.state IN ('CONTAINED', 'INVESTIGATING', 'VOIDED')) OR
    OLD.state = NEW.state
  ) THEN RAISE EXCEPTION 'MES4B NCR transition % -> % is not allowed', OLD.state, NEW.state; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'NCR version is server owned'; END IF;
  IF NEW.state = 'DISPOSITIONED' AND OLD.state <> NEW.state AND NOT EXISTS (
    SELECT 1 FROM mes_ncr_board_decisions d JOIN mes_ncr_board_proposals p ON p.organization_id = d.organization_id AND p.mes_ncr_board_proposal_id = d.proposal_id
    WHERE d.organization_id = NEW.organization_id AND d.ncr_id = NEW.mes_ncr_id AND d.approved
      AND d.disposition = NEW.disposition AND d.transaction_id = txid_current() AND p.expected_ncr_version = OLD.version
  ) THEN RAISE EXCEPTION 'NCR disposition must commit with the exact independently approved proposal'; END IF;
  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$$;
COMMIT;
