-- CS0 integrity hardening: authenticated approvals, content-bound review
-- revisions, immutable fixture-manifest revisions, and strict supersession.

ALTER TABLE "process_assurance_applicability_matrices"
    ADD COLUMN "review_revision" INTEGER NOT NULL DEFAULT 1;

-- A manifest referenced by an evaluation must belong to that evaluation's
-- pilot, not merely its organization.
CREATE UNIQUE INDEX "pa_manifests_org_pilot_id_key"
    ON "process_assurance_fixture_manifest_revisions" (
        "organization_id", "pilot_id", "process_assurance_fixture_manifest_id"
    );

-- These FKs are deliberately NOT VALID so installing the hardening migration
-- does not reinterpret historical generic audit rows. PostgreSQL still checks
-- every new non-null tuple, which is the integrity boundary for CS0 writes.
ALTER TABLE "approval_events"
    ADD CONSTRAINT "approval_events_actor_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
    NOT VALID;

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_evaluator_session_fkey"
    FOREIGN KEY ("organization_id", "evaluator_person_id", "evaluator_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
    NOT VALID,
    ADD CONSTRAINT "pa_evaluations_org_pilot_manifest_fkey"
    FOREIGN KEY ("organization_id", "pilot_id", "manifest_id")
    REFERENCES "process_assurance_fixture_manifest_revisions" (
        "organization_id", "pilot_id", "process_assurance_fixture_manifest_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE
    NOT VALID;

CREATE FUNCTION forgeops_pa_manifest_revision_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'Fixture manifest revisions are immutable';
END;
$$;

CREATE TRIGGER pa_manifest_revision_immutable
    BEFORE UPDATE OR DELETE ON "process_assurance_fixture_manifest_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_manifest_revision_immutable();

CREATE TRIGGER pa_manifest_revision_immutable_truncate
    BEFORE TRUNCATE ON "process_assurance_fixture_manifest_revisions"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_pa_manifest_revision_immutable();

CREATE FUNCTION forgeops_pa_pilot_current_manifest_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."current_manifest_id" IS NULL THEN
        RETURN NEW;
    END IF;

    PERFORM 1
      FROM "process_assurance_fixture_manifest_revisions" manifest
     WHERE manifest."organization_id" = NEW."organization_id"
       AND manifest."pilot_id" = NEW."process_assurance_pilot_id"
       AND manifest."process_assurance_fixture_manifest_id" = NEW."current_manifest_id"
     FOR KEY SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pilot current manifest must belong to the same pilot';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_pilot_current_manifest_guard
    BEFORE INSERT OR UPDATE OF "organization_id", "process_assurance_pilot_id", "current_manifest_id"
    ON "process_assurance_pilots"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_pilot_current_manifest_guard();

CREATE FUNCTION forgeops_pa_approval_event_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_owner UUID;
    matrix_state "process_assurance_matrix_state";
    matrix_review_revision INTEGER;
BEGIN
    IF NEW."target_type" <> 'ProcessAssuranceApplicabilityMatrix' THEN
        RETURN NEW;
    END IF;

    IF NEW."actor_session_id" IS NULL THEN
        RAISE EXCEPTION 'CS0 approval requires an authenticated actor session';
    END IF;

    PERFORM 1
      FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."actor_person_id"
       AND session."auth_session_id" = NEW."actor_session_id"
       AND session."revoked_at" IS NULL
       AND session."expires_at" > CURRENT_TIMESTAMP;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CS0 approval requires a current authenticated actor session';
    END IF;

    SELECT matrix."owner_person_id", matrix."state", matrix."review_revision"
      INTO matrix_owner, matrix_state, matrix_review_revision
      FROM "process_assurance_applicability_matrices" matrix
     WHERE matrix."organization_id" = NEW."organization_id"
       AND matrix."process_assurance_applicability_matrix_id" = NEW."target_id"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CS0 approval target matrix is unavailable';
    END IF;

    IF matrix_state NOT IN ('DRAFT', 'IN_REVIEW') THEN
        RAISE EXCEPTION 'CS0 approvals require a draft or in-review matrix';
    END IF;

    IF NEW."target_revision" <> matrix_review_revision THEN
        RAISE EXCEPTION 'CS0 approval must cite the matrix current review revision';
    END IF;

    IF NEW."actor_person_id" = matrix_owner THEN
        RAISE EXCEPTION 'CS0 matrix owner cannot approve their own matrix';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_approval_event_guard
    BEFORE INSERT ON "approval_events"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_approval_event_guard();

CREATE OR REPLACE FUNCTION forgeops_pa_matrix_release_requires_dual_review()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    approval_count INTEGER;
BEGIN
    -- review_revision is advanced only by the nested rule-change trigger. A
    -- direct matrix write cannot rewind it to make stale approvals current.
    IF NEW."review_revision" IS DISTINCT FROM OLD."review_revision"
       AND pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'Matrix review revision is managed by applicability rule changes';
    END IF;

    -- These fields define the identity and ownership of the reviewed object.
    -- They are fixed at creation so approvals cannot be repurposed by a draft
    -- row rewrite.
    IF NEW."process_assurance_applicability_matrix_id" IS DISTINCT FROM OLD."process_assurance_applicability_matrix_id"
       OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id"
       OR NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."owner_person_id" IS DISTINCT FROM OLD."owner_person_id" THEN
        RAISE EXCEPTION 'Applicability matrix identity and owner are immutable after creation';
    END IF;

    IF OLD."state" IN ('RELEASED', 'SUPERSEDED') THEN
        IF NEW."state" = 'SUPERSEDED' AND OLD."state" = 'RELEASED' THEN
            IF NEW."review_revision" IS DISTINCT FROM OLD."review_revision"
               OR NEW."first_reviewer_person_id" IS DISTINCT FROM OLD."first_reviewer_person_id"
               OR NEW."second_reviewer_person_id" IS DISTINCT FROM OLD."second_reviewer_person_id"
               OR NEW."published_at" IS DISTINCT FROM OLD."published_at"
               OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
                RAISE EXCEPTION 'Released applicability matrix is immutable apart from supersession state';
            END IF;
            RETURN NEW;
        END IF;

        IF NEW."state" IS DISTINCT FROM OLD."state"
           OR NEW."review_revision" IS DISTINCT FROM OLD."review_revision"
           OR NEW."first_reviewer_person_id" IS DISTINCT FROM OLD."first_reviewer_person_id"
           OR NEW."second_reviewer_person_id" IS DISTINCT FROM OLD."second_reviewer_person_id"
           OR NEW."published_at" IS DISTINCT FROM OLD."published_at"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
            RAISE EXCEPTION 'Released applicability matrix is immutable';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."state" <> 'RELEASED'
       AND (
           NEW."first_reviewer_person_id" IS DISTINCT FROM OLD."first_reviewer_person_id"
           OR NEW."second_reviewer_person_id" IS DISTINCT FROM OLD."second_reviewer_person_id"
           OR NEW."published_at" IS DISTINCT FROM OLD."published_at"
       ) THEN
        RAISE EXCEPTION 'Matrix review metadata may only be set when publishing';
    END IF;

    IF NEW."state" = 'RELEASED' AND OLD."state" <> 'RELEASED' THEN
        IF NEW."first_reviewer_person_id" IS NULL
           OR NEW."second_reviewer_person_id" IS NULL
           OR NEW."first_reviewer_person_id" = NEW."second_reviewer_person_id"
           OR NEW."first_reviewer_person_id" = NEW."owner_person_id"
           OR NEW."second_reviewer_person_id" = NEW."owner_person_id"
           OR NEW."published_at" IS NULL THEN
            RAISE EXCEPTION 'Applicability matrix release requires two distinct non-owner approvals';
        END IF;

        SELECT COUNT(DISTINCT event."actor_person_id")
          INTO approval_count
          FROM "approval_events" event
          JOIN "auth_sessions" session
            ON session."organization_id" = event."organization_id"
           AND session."person_id" = event."actor_person_id"
           AND session."auth_session_id" = event."actor_session_id"
         WHERE event."organization_id" = NEW."organization_id"
           AND event."target_type" = 'ProcessAssuranceApplicabilityMatrix'
           AND event."target_id" = NEW."process_assurance_applicability_matrix_id"
           AND event."target_revision" = NEW."review_revision"
           AND event."decision" = 'APPROVE'
           AND event."actor_person_id" <> NEW."owner_person_id";

        IF approval_count IS NULL OR approval_count < 2
           OR NOT EXISTS (
               SELECT 1
                 FROM "approval_events" event
                 JOIN "auth_sessions" session
                   ON session."organization_id" = event."organization_id"
                  AND session."person_id" = event."actor_person_id"
                  AND session."auth_session_id" = event."actor_session_id"
                WHERE event."organization_id" = NEW."organization_id"
                  AND event."target_type" = 'ProcessAssuranceApplicabilityMatrix'
                  AND event."target_id" = NEW."process_assurance_applicability_matrix_id"
                  AND event."target_revision" = NEW."review_revision"
                  AND event."decision" = 'APPROVE'
                  AND event."actor_person_id" = NEW."first_reviewer_person_id"
           )
           OR NOT EXISTS (
               SELECT 1
                 FROM "approval_events" event
                 JOIN "auth_sessions" session
                   ON session."organization_id" = event."organization_id"
                  AND session."person_id" = event."actor_person_id"
                  AND session."auth_session_id" = event."actor_session_id"
                WHERE event."organization_id" = NEW."organization_id"
                  AND event."target_type" = 'ProcessAssuranceApplicabilityMatrix'
                  AND event."target_id" = NEW."process_assurance_applicability_matrix_id"
                  AND event."target_revision" = NEW."review_revision"
                  AND event."decision" = 'APPROVE'
                  AND event."actor_person_id" = NEW."second_reviewer_person_id"
           ) THEN
            RAISE EXCEPTION 'Applicability matrix release requires two distinct non-owner approvals';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION forgeops_pa_rules_immutable_after_release()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_state "process_assurance_matrix_state";
BEGIN
    IF TG_OP <> 'INSERT' THEN
        SELECT matrix."state"
          INTO matrix_state
          FROM "process_assurance_applicability_matrices" matrix
         WHERE matrix."organization_id" = OLD."organization_id"
           AND matrix."process_assurance_applicability_matrix_id" = OLD."matrix_id"
         FOR UPDATE;

        IF FOUND AND matrix_state IN ('RELEASED', 'SUPERSEDED') THEN
            RAISE EXCEPTION 'Released applicability matrix rules are immutable';
        END IF;
    END IF;

    IF TG_OP <> 'DELETE' THEN
        SELECT matrix."state"
          INTO matrix_state
          FROM "process_assurance_applicability_matrices" matrix
         WHERE matrix."organization_id" = NEW."organization_id"
           AND matrix."process_assurance_applicability_matrix_id" = NEW."matrix_id"
         FOR UPDATE;

        IF FOUND AND matrix_state IN ('RELEASED', 'SUPERSEDED') THEN
            RAISE EXCEPTION 'Released applicability matrix rules are immutable';
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION forgeops_pa_rules_bump_review_revision()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        UPDATE "process_assurance_applicability_matrices"
           SET "review_revision" = "review_revision" + 1
         WHERE "organization_id" = OLD."organization_id"
           AND "process_assurance_applicability_matrix_id" = OLD."matrix_id";
        RETURN OLD;
    END IF;

    UPDATE "process_assurance_applicability_matrices"
       SET "review_revision" = "review_revision" + 1
     WHERE "organization_id" = NEW."organization_id"
       AND "process_assurance_applicability_matrix_id" = NEW."matrix_id";

    IF TG_OP = 'UPDATE'
       AND (OLD."organization_id", OLD."matrix_id")
           IS DISTINCT FROM (NEW."organization_id", NEW."matrix_id") THEN
        UPDATE "process_assurance_applicability_matrices"
           SET "review_revision" = "review_revision" + 1
         WHERE "organization_id" = OLD."organization_id"
           AND "process_assurance_applicability_matrix_id" = OLD."matrix_id";
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_rules_bump_review_revision
    AFTER INSERT OR UPDATE OR DELETE ON "process_assurance_applicability_rules"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_rules_bump_review_revision();

CREATE OR REPLACE FUNCTION forgeops_pa_evaluation_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_state "process_assurance_matrix_state";
    matrix_pilot UUID;
    matrix_version INTEGER;
    current_manifest_id UUID;
BEGIN
    IF NEW."evaluator_person_id" IS NULL OR NEW."evaluator_session_id" IS NULL THEN
        RAISE EXCEPTION 'Gate evaluation requires an authenticated evaluator';
    END IF;

    PERFORM 1
      FROM "auth_sessions" session
     WHERE session."organization_id" = NEW."organization_id"
       AND session."person_id" = NEW."evaluator_person_id"
       AND session."auth_session_id" = NEW."evaluator_session_id"
       AND session."revoked_at" IS NULL
       AND session."expires_at" > CURRENT_TIMESTAMP;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Gate evaluation requires a current authenticated evaluator session';
    END IF;

    IF NEW."gate" = 'G1' THEN
        IF NEW."matrix_id" IS NULL OR NEW."matrix_version" IS NULL
           OR NEW."manifest_id" IS NULL THEN
            RAISE EXCEPTION 'G1 evaluation must name the current released matrix and manifest';
        END IF;

        SELECT matrix."state", matrix."pilot_id", matrix."version"
          INTO matrix_state, matrix_pilot, matrix_version
          FROM "process_assurance_applicability_matrices" matrix
         WHERE matrix."organization_id" = NEW."organization_id"
           AND matrix."process_assurance_applicability_matrix_id" = NEW."matrix_id"
         FOR KEY SHARE;

        IF NOT FOUND OR matrix_state <> 'RELEASED' OR matrix_pilot <> NEW."pilot_id"
           OR matrix_version <> NEW."matrix_version" THEN
            RAISE EXCEPTION 'G1 evaluation must cite the current released matrix for its pilot';
        END IF;

        SELECT pilot."current_manifest_id"
          INTO current_manifest_id
          FROM "process_assurance_pilots" pilot
         WHERE pilot."organization_id" = NEW."organization_id"
           AND pilot."process_assurance_pilot_id" = NEW."pilot_id"
         FOR KEY SHARE;

        IF NOT FOUND OR current_manifest_id IS DISTINCT FROM NEW."manifest_id" THEN
            RAISE EXCEPTION 'G1 evaluation must cite the current fixture manifest for its pilot';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
