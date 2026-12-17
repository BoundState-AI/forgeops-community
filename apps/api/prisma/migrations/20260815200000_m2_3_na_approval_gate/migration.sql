-- M2.3: NOT_APPLICABLE independent approval gate (bounded slice).
-- Per plan §4 and D-0059.
-- Two immutable tables + DB-level guards so direct SQL and assistant paths
-- cannot create an authoritative N/A without an independent approved request.
-- APPLICABLE and UNDETERMINED are unaffected.

-- ---------------------------------------------------------------------------
-- Request / approval tables
-- ---------------------------------------------------------------------------

CREATE TABLE "tailoring_applicability_requests" (
    "tailoring_applicability_request_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "proposed_applicability" VARCHAR(32) NOT NULL,
    "proposed_tailoring_scheme_id" UUID,
    "proposed_code" VARCHAR(60),
    "proposed_rationale" TEXT NOT NULL,
    "supersedes_assessment_id" UUID,
    "payload_digest" CHAR(64) NOT NULL,
    "requester_person_id" UUID NOT NULL,
    "requester_session_id" UUID,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "tailoring_applicability_requests_pkey" PRIMARY KEY ("tailoring_applicability_request_id")
);

CREATE UNIQUE INDEX "tailoring_applicability_requests_org_id_key"
    ON "tailoring_applicability_requests" ("organization_id", "tailoring_applicability_request_id");

CREATE UNIQUE INDEX "tailoring_applicability_requests_org_cell_version_key"
    ON "tailoring_applicability_requests" (
        "organization_id", "project_id", "source_requirement_id", "tailoring_applicability_request_id"
    );

CREATE INDEX "tailoring_applicability_requests_cell_idx"
    ON "tailoring_applicability_requests" ("organization_id", "project_id", "source_requirement_id");

ALTER TABLE "tailoring_applicability_requests"
    ADD CONSTRAINT "ta_requests_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_project_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_requirement_fkey"
    FOREIGN KEY ("organization_id", "source_requirement_id") REFERENCES "source_requirements" ("organization_id", "source_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_requester_fkey"
    FOREIGN KEY ("organization_id", "requester_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_scheme_fkey"
    FOREIGN KEY ("organization_id", "project_id", "proposed_tailoring_scheme_id")
    REFERENCES "tailoring_schemes" ("organization_id", "project_id", "tailoring_scheme_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_code_fkey"
    FOREIGN KEY ("organization_id", "proposed_tailoring_scheme_id", "proposed_code")
    REFERENCES "tailoring_codes" ("organization_id", "tailoring_scheme_id", "code_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_predecessor_fkey"
    FOREIGN KEY ("organization_id", "project_id", "source_requirement_id", "supersedes_assessment_id")
    REFERENCES "tailoring_assessments" ("organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_requester_session_fkey"
    FOREIGN KEY ("organization_id", "requester_person_id", "requester_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_requests_proposed_applicability_na" CHECK ("proposed_applicability" = 'NOT_APPLICABLE'),
    ADD CONSTRAINT "ta_requests_rationale_nonblank" CHECK (length(trim("proposed_rationale")) > 0),
    ADD CONSTRAINT "ta_requests_code_requires_scheme" CHECK (
        "proposed_code" IS NULL OR "proposed_tailoring_scheme_id" IS NOT NULL
    );

CREATE TABLE "tailoring_applicability_approvals" (
    "tailoring_applicability_approval_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "approver_person_id" UUID NOT NULL,
    "approver_session_id" UUID,
    "approved_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),

    CONSTRAINT "tailoring_applicability_approvals_pkey" PRIMARY KEY ("tailoring_applicability_approval_id")
);

CREATE UNIQUE INDEX "tailoring_applicability_approvals_org_id_key"
    ON "tailoring_applicability_approvals" ("organization_id", "tailoring_applicability_approval_id");

CREATE UNIQUE INDEX "tailoring_applicability_approvals_request_key"
    ON "tailoring_applicability_approvals" ("organization_id", "request_id");

CREATE INDEX "tailoring_applicability_approvals_request_idx"
    ON "tailoring_applicability_approvals" ("organization_id", "request_id");

ALTER TABLE "tailoring_applicability_approvals"
    ADD CONSTRAINT "ta_approvals_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_approvals_request_fkey"
    FOREIGN KEY ("organization_id", "request_id") REFERENCES "tailoring_applicability_requests" ("organization_id", "tailoring_applicability_request_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_approvals_approver_fkey"
    FOREIGN KEY ("organization_id", "approver_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ta_approvals_approver_session_fkey"
    FOREIGN KEY ("organization_id", "approver_person_id", "approver_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Assessment linkage + transaction capture for deferred N/A audit.
ALTER TABLE "tailoring_assessments"
    ADD COLUMN "applicability_request_id" UUID,
    ADD COLUMN "transaction_id" BIGINT NOT NULL DEFAULT txid_current();

CREATE UNIQUE INDEX "tailoring_assessments_org_applicability_request_key"
    ON "tailoring_assessments" ("organization_id", "applicability_request_id");

ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "ta_assessments_applicability_request_fkey"
    FOREIGN KEY ("organization_id", "applicability_request_id")
    REFERENCES "tailoring_applicability_requests" ("organization_id", "tailoring_applicability_request_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only guards for the request/approval tables.
CREATE FUNCTION forgeops_ta_request_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'tailoring_applicability_requests is append-only';
END;
$$;

CREATE TRIGGER ta_requests_no_update
    BEFORE UPDATE ON "tailoring_applicability_requests"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_request_immutable();

CREATE TRIGGER ta_requests_no_delete
    BEFORE DELETE ON "tailoring_applicability_requests"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_request_immutable();

CREATE TRIGGER ta_requests_no_truncate
    BEFORE TRUNCATE ON "tailoring_applicability_requests"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ta_request_immutable();

CREATE FUNCTION forgeops_ta_approval_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'tailoring_applicability_approvals is append-only';
END;
$$;

CREATE TRIGGER ta_approvals_no_update
    BEFORE UPDATE ON "tailoring_applicability_approvals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_approval_immutable();

CREATE TRIGGER ta_approvals_no_delete
    BEFORE DELETE ON "tailoring_applicability_approvals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_approval_immutable();

CREATE TRIGGER ta_approvals_no_truncate
    BEFORE TRUNCATE ON "tailoring_applicability_approvals"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_ta_approval_immutable();

-- Stamp transaction_id on insert (Prisma does not write this column).
CREATE FUNCTION forgeops_ta_capture_transaction_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."transaction_id" := txid_current();
    RETURN NEW;
END;
$$;

CREATE TRIGGER ta_requests_capture_transaction_id
    BEFORE INSERT ON "tailoring_applicability_requests"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_capture_transaction_id();

CREATE TRIGGER ta_approvals_capture_transaction_id
    BEFORE INSERT ON "tailoring_applicability_approvals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_capture_transaction_id();

CREATE TRIGGER tailoring_assessments_capture_transaction_id
    BEFORE INSERT ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_capture_transaction_id();

-- Active QUALITY_ENGINEER helper used by the approval write gate.
CREATE FUNCTION forgeops_ta_person_is_active_quality_engineer(
    target_organization_id UUID,
    target_person_id UUID
) RETURNS BOOLEAN
    LANGUAGE SQL
    STABLE
    AS $$
    SELECT EXISTS (
        SELECT 1
          FROM "role_assignments" assignment
          JOIN "roles" role
            ON role."organization_id" = assignment."organization_id"
           AND role."role_id" = assignment."role_id"
          JOIN "people" person
            ON person."organization_id" = assignment."organization_id"
           AND person."person_id" = assignment."person_id"
         WHERE assignment."organization_id" = target_organization_id
           AND assignment."person_id" = target_person_id
           AND role."key" = 'QUALITY_ENGINEER'
           AND role."active" = true
           AND person."status" = 'ACTIVE'
    )
    $$;

-- Approval insert gate: active person + active QE, self-approval impossible,
-- optional session bound to the same org/person composite auth-session key.
CREATE FUNCTION forgeops_ta_approval_write_gate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    req record;
BEGIN
    SELECT * INTO req
      FROM "tailoring_applicability_requests" r
     WHERE r."organization_id" = NEW."organization_id"
       AND r."tailoring_applicability_request_id" = NEW."request_id";

    IF req IS NULL THEN
        RAISE EXCEPTION 'Applicability approval requires a matching request in the same tenant';
    END IF;

    IF NEW."approver_person_id" = req."requester_person_id" THEN
        RAISE EXCEPTION 'Self-approval of NOT_APPLICABLE request is not permitted';
    END IF;

    IF NOT forgeops_ta_person_is_active_quality_engineer(
        NEW."organization_id",
        NEW."approver_person_id"
    ) THEN
        RAISE EXCEPTION 'NOT_APPLICABLE approval requires an active QUALITY_ENGINEER';
    END IF;

    IF NEW."approver_session_id" IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
              FROM "auth_sessions" session
             WHERE session."organization_id" = NEW."organization_id"
               AND session."person_id" = NEW."approver_person_id"
               AND session."auth_session_id" = NEW."approver_session_id"
               AND session."revoked_at" IS NULL
               AND session."expires_at" > CURRENT_TIMESTAMP
        ) THEN
            RAISE EXCEPTION 'NOT_APPLICABLE approval session is not a live session for the approver';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ta_approvals_write_gate
    BEFORE INSERT ON "tailoring_applicability_approvals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_approval_write_gate();

-- Core N/A gate on authoritative assessment insert.
-- Verifies: applicabilityRequestId = assessment id, exact tenant/project/
-- requirement/scheme/code/rationale/predecessor/digest, approval exists,
-- requester != approver, approver is active QUALITY_ENGINEER.
CREATE FUNCTION forgeops_tailoring_na_approval_gate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    req record;
    appr record;
    canonical text;
    computed_digest text;
BEGIN
    IF NEW."applicability" <> 'NOT_APPLICABLE' THEN
        -- Non-N/A paths must not carry an applicability request linkage.
        IF NEW."applicability_request_id" IS NOT NULL THEN
            RAISE EXCEPTION 'applicability_request_id is only valid for NOT_APPLICABLE assessments';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."rationale" IS NULL OR length(trim(NEW."rationale")) = 0 THEN
        RAISE EXCEPTION 'NOT_APPLICABLE requires a non-blank rationale';
    END IF;

    IF NEW."applicability_request_id" IS NULL
       OR NEW."applicability_request_id" IS DISTINCT FROM NEW."tailoring_assessment_id" THEN
        RAISE EXCEPTION 'NOT_APPLICABLE requires applicability_request_id equal to the assessment id';
    END IF;

    SELECT * INTO req
      FROM "tailoring_applicability_requests" r
     WHERE r."organization_id" = NEW."organization_id"
       AND r."tailoring_applicability_request_id" = NEW."applicability_request_id"
       AND r."project_id" = NEW."project_id"
       AND r."source_requirement_id" = NEW."source_requirement_id"
       AND r."proposed_applicability" = 'NOT_APPLICABLE'
     LIMIT 1;

    IF req IS NULL THEN
        RAISE EXCEPTION 'NOT_APPLICABLE requires an approved applicability request with matching version id';
    END IF;

    IF NEW."adjudicated_by_person_id" IS DISTINCT FROM req."requester_person_id" THEN
        RAISE EXCEPTION 'NOT_APPLICABLE assessment must be recorded by the original requester';
    END IF;

    IF req."proposed_tailoring_scheme_id" IS DISTINCT FROM NEW."tailoring_scheme_id"
       OR req."proposed_code" IS DISTINCT FROM NEW."code"
       OR trim(req."proposed_rationale") IS DISTINCT FROM trim(NEW."rationale")
       OR req."supersedes_assessment_id" IS DISTINCT FROM NEW."supersedes_assessment_id" THEN
        RAISE EXCEPTION 'NOT_APPLICABLE assessment payload does not match the approved request';
    END IF;

    SELECT * INTO appr
      FROM "tailoring_applicability_approvals" a
     WHERE a."organization_id" = req."organization_id"
       AND a."request_id" = req."tailoring_applicability_request_id"
     LIMIT 1;

    IF appr IS NULL THEN
        RAISE EXCEPTION 'NOT_APPLICABLE requires an independent approved applicability request';
    END IF;

    IF appr."approver_person_id" = req."requester_person_id" THEN
        RAISE EXCEPTION 'Self-approval of NOT_APPLICABLE request is not permitted';
    END IF;

    IF NOT forgeops_ta_person_is_active_quality_engineer(
        appr."organization_id",
        appr."approver_person_id"
    ) THEN
        RAISE EXCEPTION 'NOT_APPLICABLE approval requires an active QUALITY_ENGINEER';
    END IF;

    -- Canonical payload must match packages/shared canonicalNotApplicablePayload exactly:
    -- NOT_APPLICABLE|<scheme_uuid_lower|null>|<code|null>|<trim(rationale)>|<supersedes_uuid_lower|null>
    canonical := 'NOT_APPLICABLE' || '|' ||
                 COALESCE(lower(NEW."tailoring_scheme_id"::text), 'null') || '|' ||
                 COALESCE(NEW."code", 'null') || '|' ||
                 trim(NEW."rationale") || '|' ||
                 COALESCE(lower(NEW."supersedes_assessment_id"::text), 'null');
    computed_digest := encode(digest(convert_to(canonical, 'UTF8'), 'sha256'), 'hex');

    IF computed_digest <> req."payload_digest" THEN
        RAISE EXCEPTION 'NOT_APPLICABLE payload digest mismatch: request % vs assessment',
            req."tailoring_applicability_request_id";
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_assessments_na_approval_gate
    BEFORE INSERT ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_na_approval_gate();

-- Same-transaction ActivityEvent guards (UUID equality, no text cast).
CREATE FUNCTION forgeops_ta_request_same_tx_audit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "transaction_id" = NEW."transaction_id"
           AND "action" = 'tailoring.applicability.request'
           AND "object_type" = 'TailoringApplicabilityRequest'
           AND "object_id" = NEW."tailoring_applicability_request_id"
           AND "actor_person_id" = NEW."requester_person_id"
           AND "actor_session_id" IS NOT DISTINCT FROM NEW."requester_session_id"
    ) THEN
        RAISE EXCEPTION 'tailoring_applicability_requests requires a same-transaction ActivityEvent (tailoring.applicability.request)';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ta_request_requires_audit
    AFTER INSERT ON "tailoring_applicability_requests"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_request_same_tx_audit();

CREATE FUNCTION forgeops_ta_approval_same_tx_audit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "transaction_id" = NEW."transaction_id"
           AND "action" = 'tailoring.applicability.approve'
           AND "object_type" = 'TailoringApplicabilityApproval'
           AND "object_id" = NEW."tailoring_applicability_approval_id"
           AND "actor_person_id" = NEW."approver_person_id"
           AND "actor_session_id" IS NOT DISTINCT FROM NEW."approver_session_id"
    ) THEN
        RAISE EXCEPTION 'tailoring_applicability_approvals requires a same-transaction ActivityEvent (tailoring.applicability.approve)';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ta_approval_requires_audit
    AFTER INSERT ON "tailoring_applicability_approvals"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_approval_same_tx_audit();

-- Deferred same-transaction audit for authoritative NOT_APPLICABLE assessments
-- (covers service, assistant, and direct SQL writers).
CREATE FUNCTION forgeops_ta_na_assessment_same_tx_audit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."applicability" <> 'NOT_APPLICABLE' THEN
        RETURN NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "activity_events"
         WHERE "organization_id" = NEW."organization_id"
           AND "transaction_id" = NEW."transaction_id"
           AND "action" = 'tailoring.assessments.record'
           AND "object_type" = 'TailoringAssessment'
           AND "object_id" = NEW."tailoring_assessment_id"
           AND "actor_person_id" = NEW."adjudicated_by_person_id"
    ) THEN
        RAISE EXCEPTION 'NOT_APPLICABLE tailoring_assessments requires a same-transaction ActivityEvent (tailoring.assessments.record)';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ta_na_assessment_requires_audit
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_ta_na_assessment_same_tx_audit();

-- Tailoring assistant and frozen matrix snapshots already reconstruct the
-- complete active assessment. Extend those active definitions with the new
-- request lineage field without copying or weakening their existing bodies.
DO $$
DECLARE
    original_definition text;
    updated_definition text;
BEGIN
    SELECT pg_get_functiondef(
        to_regprocedure('forgeops_tailoring_assistant_run_input_matches_source()')
    ) INTO original_definition;
    updated_definition := replace(
        original_definition,
        $old$'assistantProposalId', assessment_row."assistant_proposal_id"::text$old$,
        $new$'assistantProposalId', assessment_row."assistant_proposal_id"::text,
            'applicabilityRequestId', assessment_row."applicability_request_id"::text$new$
    );
    IF updated_definition IS NULL OR updated_definition = original_definition THEN
        RAISE EXCEPTION 'M2.3 could not add applicability request lineage to assistant snapshots';
    END IF;
    EXECUTE updated_definition;

    SELECT pg_get_functiondef(
        to_regprocedure('forgeops_matrix_revision_snapshot(uuid,uuid,uuid)')
    ) INTO original_definition;
    updated_definition := replace(
        original_definition,
        $old$'assistantProposalId', assessment."assistant_proposal_id"::text$old$,
        $new$'assistantProposalId', assessment."assistant_proposal_id"::text,
                    'applicabilityRequestId', assessment."applicability_request_id"::text$new$
    );
    IF updated_definition IS NULL OR updated_definition = original_definition THEN
        RAISE EXCEPTION 'M2.3 could not add applicability request lineage to matrix snapshots';
    END IF;
    EXECUTE updated_definition;
END;
$$;
