-- Preserve the already-applied TAIL-02 migration and strengthen revocation checks.
CREATE OR REPLACE FUNCTION "forgeops_tail02_actor_authorized"(
  org_id UUID, project_id_value UUID, person_id_value UUID, session_id_value UUID
) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "auth_sessions" session
  JOIN "auth_identities" identity
    ON identity."organization_id" = session."organization_id"
   AND identity."auth_identity_id" = session."auth_identity_id"
   AND identity."person_id" = session."person_id" AND identity."active" = TRUE
  JOIN "people" person
    ON person."organization_id" = session."organization_id"
   AND person."person_id" = session."person_id" AND person."status" = 'ACTIVE'
  JOIN "project_memberships" membership
    ON membership."organization_id" = session."organization_id"
   AND membership."person_id" = session."person_id"
   AND membership."project_id" = project_id_value
  JOIN "projects" project
    ON project."organization_id" = membership."organization_id"
   AND project."project_id" = membership."project_id" AND project."status" = 'ACTIVE'
  JOIN "role_assignments" assignment
    ON assignment."organization_id" = membership."organization_id"
   AND assignment."person_id" = membership."person_id"
   AND assignment."role_id" = membership."role_id"
  JOIN "roles" role
    ON role."organization_id" = assignment."organization_id"
   AND role."role_id" = assignment."role_id"
   AND role."key" = 'DOCUMENT_CONTROLLER_ADMIN' AND role."active" = TRUE
  WHERE session."organization_id" = org_id AND session."person_id" = person_id_value
    AND session."auth_session_id" = session_id_value
    AND session."revoked_at" IS NULL AND session."expires_at" > clock_timestamp()
  FOR SHARE OF session, identity, person, membership, project, assignment, role;
  RETURN FOUND;
END;
$$;
