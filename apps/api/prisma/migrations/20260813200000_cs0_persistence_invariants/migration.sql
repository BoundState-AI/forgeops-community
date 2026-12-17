-- CS0 persistence invariants: draft-only matrix creation, released-rule
-- immutability, dual-review release, and evaluation provenance.

ALTER TABLE "process_assurance_gate_evaluations"
    ADD COLUMN "matrix_id" UUID,
    ADD COLUMN "matrix_version" INTEGER,
    ADD COLUMN "manifest_id" UUID,
    ADD COLUMN "evaluator_person_id" UUID,
    ADD COLUMN "evaluator_session_id" UUID;

ALTER TABLE "process_assurance_gate_evaluations"
    ALTER COLUMN "evaluator_person_id" SET NOT NULL;

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_org_evaluator_fkey"
    FOREIGN KEY ("organization_id", "evaluator_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_applicability_rules"
    ADD CONSTRAINT "pa_rules_require_domains"
    CHECK (
        "default_action" <> 'REQUIRE'
        OR jsonb_typeof("required_domains") = 'array'
           AND jsonb_array_length("required_domains") > 0
    );

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_sha256_format"
    CHECK ("snapshot_sha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_g1_pass_has_evidence"
    CHECK (
        NOT ("gate" = 'G1' AND "status" IN ('PASS', 'PASS_WITH_CONSTRAINT'))
        OR (
            jsonb_typeof("snapshot" -> 'evidence') = 'array'
            AND jsonb_array_length("snapshot" -> 'evidence') > 0
        )
    );

CREATE FUNCTION forgeops_pa_matrix_insert_draft_only()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."state" <> 'DRAFT' THEN
        RAISE EXCEPTION 'Applicability matrix must be created as DRAFT';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_matrix_insert_draft_only
    BEFORE INSERT ON "process_assurance_applicability_matrices"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_matrix_insert_draft_only();

CREATE FUNCTION forgeops_pa_matrix_release_requires_dual_review()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    approval_count INTEGER;
BEGIN
    IF OLD."state" IN ('RELEASED', 'SUPERSEDED') THEN
        IF NEW."state" = 'SUPERSEDED' AND OLD."state" = 'RELEASED' THEN
            RETURN NEW;
        END IF;
        IF NEW."state" IS DISTINCT FROM OLD."state"
           OR NEW."version" IS DISTINCT FROM OLD."version"
           OR NEW."owner_person_id" IS DISTINCT FROM OLD."owner_person_id"
           OR NEW."pilot_id" IS DISTINCT FROM OLD."pilot_id" THEN
            RAISE EXCEPTION 'Released applicability matrix is immutable';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."state" = 'RELEASED' AND OLD."state" <> 'RELEASED' THEN
        SELECT COUNT(DISTINCT event."actor_person_id")
          INTO approval_count
          FROM "approval_events" event
         WHERE event."organization_id" = NEW."organization_id"
           AND event."target_type" = 'ProcessAssuranceApplicabilityMatrix'
           AND event."target_id" = NEW."process_assurance_applicability_matrix_id"
           AND event."target_revision" = NEW."version"
           AND event."decision" = 'APPROVE'
           AND event."actor_person_id" <> NEW."owner_person_id";

        IF approval_count IS NULL OR approval_count < 2 THEN
            RAISE EXCEPTION 'Applicability matrix release requires two distinct non-owner approvals';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_matrix_release_requires_dual_review
    BEFORE UPDATE ON "process_assurance_applicability_matrices"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_matrix_release_requires_dual_review();

CREATE FUNCTION forgeops_pa_rules_immutable_after_release()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_state "process_assurance_matrix_state";
    matrix_org UUID;
    matrix_id UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        matrix_org := OLD."organization_id";
        matrix_id := OLD."matrix_id";
    ELSE
        matrix_org := NEW."organization_id";
        matrix_id := NEW."matrix_id";
    END IF;

    SELECT matrix."state"
      INTO matrix_state
      FROM "process_assurance_applicability_matrices" matrix
     WHERE matrix."organization_id" = matrix_org
       AND matrix."process_assurance_applicability_matrix_id" = matrix_id
     FOR KEY SHARE;

    IF FOUND AND matrix_state IN ('RELEASED', 'SUPERSEDED') THEN
        RAISE EXCEPTION 'Released applicability matrix rules are immutable';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_rules_immutable_after_release
    BEFORE INSERT OR UPDATE OR DELETE ON "process_assurance_applicability_rules"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_rules_immutable_after_release();

CREATE FUNCTION forgeops_pa_evaluation_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    matrix_state "process_assurance_matrix_state";
    matrix_pilot UUID;
    matrix_version INTEGER;
BEGIN
    IF NEW."evaluator_person_id" IS NULL THEN
        RAISE EXCEPTION 'Gate evaluation requires an evaluator';
    END IF;

    IF NEW."gate" = 'G1' THEN
        IF NEW."matrix_id" IS NULL OR NEW."matrix_version" IS NULL THEN
            RAISE EXCEPTION 'G1 evaluation must name a released matrix revision';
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
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER pa_evaluation_insert_guard
    BEFORE INSERT ON "process_assurance_gate_evaluations"
    FOR EACH ROW EXECUTE FUNCTION forgeops_pa_evaluation_insert_guard();
