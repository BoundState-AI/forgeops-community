-- New extraction requests and exact replays require authority at the commit
-- boundary, not only at an earlier artifact read. Historical reads are unchanged.
CREATE FUNCTION forgeops_tail02_extraction_request_authorized(
  org UUID, artifact_id UUID, revision_id UUID, person_id_value UUID,
  session_id_value UUID, original_digest TEXT, canonical_digest TEXT
) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE source_project UUID;
BEGIN
  SELECT artifact.source_project_id INTO source_project
  FROM canonical_source_artifacts artifact
  JOIN source_intakes source ON source.organization_id = artifact.organization_id
    AND source.project_id = artifact.source_project_id
    AND source.source_intake_id = artifact.source_intake_id
  JOIN document_revisions revision ON revision.organization_id = artifact.organization_id
    AND revision.document_revision_id = artifact.document_revision_id
  WHERE artifact.organization_id = org AND artifact.canonical_source_artifact_id = artifact_id
    AND artifact.document_revision_id = revision_id
    AND artifact.provenance_state = 'CONTROLLED_SOURCE_INTAKE'
    AND artifact.original_source_file_sha256 = original_digest
    AND artifact.content_sha256 = canonical_digest
  FOR SHARE OF artifact, source, revision;
  IF NOT FOUND THEN RETURN FALSE; END IF;

  PERFORM 1 FROM auth_sessions s
  JOIN auth_identities i ON i.organization_id = s.organization_id AND i.auth_identity_id = s.auth_identity_id
    AND i.person_id = s.person_id AND i.active
  JOIN people p ON p.organization_id = s.organization_id AND p.person_id = s.person_id AND p.status = 'ACTIVE'
  JOIN projects pr ON pr.organization_id = p.organization_id AND pr.project_id = source_project AND pr.status = 'ACTIVE'
  JOIN project_memberships m ON m.organization_id = pr.organization_id AND m.project_id = pr.project_id AND m.person_id = p.person_id
  JOIN role_assignments a ON a.organization_id = m.organization_id AND a.person_id = m.person_id AND a.role_id = m.role_id
  JOIN roles r ON r.organization_id = a.organization_id AND r.role_id = a.role_id AND r.active
  WHERE s.organization_id = org AND s.person_id = person_id_value AND s.auth_session_id = session_id_value
    AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    AND r.key IN ('ENGINEER', 'QUALITY_ENGINEER')
  FOR SHARE OF s, i, p, pr, m, a, r;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  RETURN forgeops_tail02_artifact_is_extraction_eligible(org, artifact_id, revision_id);
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_tail02_guard_extraction_eligibility()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF forgeops_tail02_extraction_request_authorized(
    NEW.organization_id, NEW.canonical_source_artifact_id, NEW.document_revision_id,
    NEW.requested_by_person_id, NEW.requested_session_id,
    NEW.original_source_file_sha256::text, NEW.canonical_content_sha256::text
  ) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'extraction requires exact controlled provenance and current authenticated project authority'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
