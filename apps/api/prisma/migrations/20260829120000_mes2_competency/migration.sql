-- MES2 competency and authorization (TRN-01..05).
-- Synthetic/read-only capability pack. No ERP write, no production authority.

CREATE TYPE "mes2_qualification_status" AS ENUM (
  'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED'
);
CREATE TYPE "mes2_lifecycle_action" AS ENUM (
  'SUSPEND', 'REVOKE', 'REINSTATE', 'CORRECT_EXPIRY'
);
CREATE TYPE "mes2_authorization_purpose" AS ENUM (
  'EXECUTION_START', 'BUYOFF', 'ASSIGNMENT_PREVIEW'
);

CREATE TABLE "mes2_skills" (
  "mes2_skill_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "description" VARCHAR(1000) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_skills_pkey" PRIMARY KEY ("mes2_skill_id"),
  CONSTRAINT "mes2_skills_org_id_key" UNIQUE ("organization_id", "mes2_skill_id"),
  CONSTRAINT "mes2_skills_display_key" UNIQUE ("organization_id", "display_id"),
  CONSTRAINT "mes2_skills_text_check" CHECK (
    length(trim("display_id")) > 0 AND length(trim("name")) > 0 AND length(trim("description")) > 0
  ),
  CONSTRAINT "mes2_skills_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_skills_person_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_skills_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_certifications" (
  "mes2_certification_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "issuing_body" VARCHAR(160) NOT NULL,
  "description" VARCHAR(1000) NOT NULL,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_certifications_pkey" PRIMARY KEY ("mes2_certification_id"),
  CONSTRAINT "mes2_certifications_org_id_key" UNIQUE ("organization_id", "mes2_certification_id"),
  CONSTRAINT "mes2_certifications_display_key" UNIQUE ("organization_id", "display_id"),
  CONSTRAINT "mes2_certifications_text_check" CHECK (
    length(trim("display_id")) > 0 AND length(trim("name")) > 0
    AND length(trim("issuing_body")) > 0 AND length(trim("description")) > 0
  ),
  CONSTRAINT "mes2_certifications_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_certifications_person_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_certifications_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_qualification_scopes" (
  "mes2_qualification_scope_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "display_id" VARCHAR(80) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "current_revision_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_qualification_scopes_pkey" PRIMARY KEY ("mes2_qualification_scope_id"),
  CONSTRAINT "mes2_qualification_scopes_org_id_key" UNIQUE ("organization_id", "mes2_qualification_scope_id"),
  CONSTRAINT "mes2_qualification_scopes_org_project_id_key"
    UNIQUE ("organization_id", "project_id", "mes2_qualification_scope_id"),
  CONSTRAINT "mes2_qualification_scopes_display_key"
    UNIQUE ("organization_id", "project_id", "display_id"),
  CONSTRAINT "mes2_qualification_scopes_text_check" CHECK (
    length(trim("display_id")) > 0 AND length(trim("name")) > 0
  ),
  CONSTRAINT "mes2_qualification_scopes_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_scopes_project_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_scopes_person_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_scopes_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_qualification_scope_revisions" (
  "mes2_qualification_scope_revision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "scope_id" UUID NOT NULL,
  "revision_number" INTEGER NOT NULL,
  "operation_kinds" TEXT[] NOT NULL,
  "process_family" VARCHAR(120) NOT NULL,
  "buyoff_roles" TEXT[] NOT NULL,
  "skill_ids" UUID[] NOT NULL DEFAULT '{}',
  "certification_ids" UUID[] NOT NULL DEFAULT '{}',
  "requires_evidence" BOOLEAN NOT NULL DEFAULT TRUE,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "effective_at" TIMESTAMPTZ(6) NOT NULL,
  "supersedes_revision_id" UUID,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_qualification_scope_revisions_pkey"
    PRIMARY KEY ("mes2_qualification_scope_revision_id"),
  CONSTRAINT "mes2_qualification_scope_revisions_org_id_key"
    UNIQUE ("organization_id", "mes2_qualification_scope_revision_id"),
  CONSTRAINT "mes2_qualification_scope_revisions_org_project_id_key"
    UNIQUE ("organization_id", "project_id", "mes2_qualification_scope_revision_id"),
  CONSTRAINT "mes2_qualification_scope_revisions_scope_rev_key"
    UNIQUE ("organization_id", "scope_id", "revision_number"),
  CONSTRAINT "mes2_qualification_scope_revisions_revision_check" CHECK ("revision_number" > 0),
  CONSTRAINT "mes2_qualification_scope_revisions_kinds_check" CHECK (cardinality("operation_kinds") > 0),
  CONSTRAINT "mes2_qualification_scope_revisions_roles_check" CHECK (cardinality("buyoff_roles") > 0),
  CONSTRAINT "mes2_qualification_scope_revisions_digest_check"
    CHECK ("content_digest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes2_qualification_scope_revisions_scope_fkey"
    FOREIGN KEY ("organization_id", "project_id", "scope_id")
    REFERENCES "mes2_qualification_scopes" ("organization_id", "project_id", "mes2_qualification_scope_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_scope_revisions_person_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_scope_revisions_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "mes2_qualification_scopes"
  ADD CONSTRAINT "mes2_qualification_scopes_current_revision_fkey"
  FOREIGN KEY ("organization_id", "project_id", "current_revision_id")
  REFERENCES "mes2_qualification_scope_revisions"
    ("organization_id", "project_id", "mes2_qualification_scope_revision_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mes2_person_qualifications" (
  "mes2_person_qualification_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "scope_revision_id" UUID NOT NULL,
  "skill_id" UUID,
  "certification_id" UUID,
  "status" "mes2_qualification_status" NOT NULL DEFAULT 'ACTIVE',
  "effective_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "evidence_required" BOOLEAN NOT NULL DEFAULT TRUE,
  "evidence_satisfied" BOOLEAN NOT NULL DEFAULT FALSE,
  "visibility_json" JSONB NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_person_qualifications_pkey" PRIMARY KEY ("mes2_person_qualification_id"),
  CONSTRAINT "mes2_person_qualifications_org_id_key"
    UNIQUE ("organization_id", "mes2_person_qualification_id"),
  CONSTRAINT "mes2_person_qualifications_org_project_id_key"
    UNIQUE ("organization_id", "project_id", "mes2_person_qualification_id"),
  CONSTRAINT "mes2_person_qualifications_person_scope_key"
    UNIQUE ("organization_id", "person_id", "scope_revision_id"),
  CONSTRAINT "mes2_person_qualifications_time_check" CHECK (
    "expires_at" IS NULL OR "expires_at" > "effective_at"
  ),
  CONSTRAINT "mes2_person_qualifications_scope_fkey"
    FOREIGN KEY ("organization_id", "project_id", "scope_revision_id")
    REFERENCES "mes2_qualification_scope_revisions"
      ("organization_id", "project_id", "mes2_qualification_scope_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_person_qualifications_person_fkey"
    FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_person_qualifications_skill_fkey"
    FOREIGN KEY ("organization_id", "skill_id")
    REFERENCES "mes2_skills" ("organization_id", "mes2_skill_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_person_qualifications_cert_fkey"
    FOREIGN KEY ("organization_id", "certification_id")
    REFERENCES "mes2_certifications" ("organization_id", "mes2_certification_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_person_qualifications_actor_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "mes2_person_qualifications_person_idx"
  ON "mes2_person_qualifications" ("organization_id", "project_id", "person_id", "status");

CREATE TABLE "mes2_qualification_lifecycle_events" (
  "mes2_qualification_lifecycle_event_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "qualification_id" UUID NOT NULL,
  "action" "mes2_lifecycle_action" NOT NULL,
  "effective_at" TIMESTAMPTZ(6) NOT NULL,
  "rationale" VARCHAR(2000) NOT NULL,
  "authority_person_id" UUID NOT NULL,
  "authority_session_id" UUID NOT NULL,
  "corrected_expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_qualification_lifecycle_events_pkey"
    PRIMARY KEY ("mes2_qualification_lifecycle_event_id"),
  CONSTRAINT "mes2_qualification_lifecycle_events_org_id_key"
    UNIQUE ("organization_id", "mes2_qualification_lifecycle_event_id"),
  CONSTRAINT "mes2_qualification_lifecycle_events_text_check" CHECK (length(trim("rationale")) > 0),
  CONSTRAINT "mes2_qualification_lifecycle_events_time_check" CHECK (
    "effective_at" <= "created_at" + INTERVAL '1 minute'
  ),
  CONSTRAINT "mes2_qualification_lifecycle_events_qual_fkey"
    FOREIGN KEY ("organization_id", "project_id", "qualification_id")
    REFERENCES "mes2_person_qualifications"
      ("organization_id", "project_id", "mes2_person_qualification_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_lifecycle_events_session_fkey"
    FOREIGN KEY ("organization_id", "authority_person_id", "authority_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_deputy_delegations" (
  "mes2_deputy_delegation_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "principal_person_id" UUID NOT NULL,
  "deputy_person_id" UUID NOT NULL,
  "scope_revision_id" UUID NOT NULL,
  "effective_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "rationale" VARCHAR(2000) NOT NULL,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_deputy_delegations_pkey" PRIMARY KEY ("mes2_deputy_delegation_id"),
  CONSTRAINT "mes2_deputy_delegations_org_id_key"
    UNIQUE ("organization_id", "mes2_deputy_delegation_id"),
  CONSTRAINT "mes2_deputy_delegations_org_project_id_key"
    UNIQUE ("organization_id", "project_id", "mes2_deputy_delegation_id"),
  CONSTRAINT "mes2_deputy_delegations_distinct_check"
    CHECK ("principal_person_id" <> "deputy_person_id"),
  CONSTRAINT "mes2_deputy_delegations_text_check" CHECK (length(trim("rationale")) > 0),
  CONSTRAINT "mes2_deputy_delegations_time_check" CHECK (
    ("expires_at" IS NULL OR "expires_at" > "effective_at")
    AND ("revoked_at" IS NULL OR "revoked_at" <= CURRENT_TIMESTAMP + INTERVAL '1 minute')
  ),
  CONSTRAINT "mes2_deputy_delegations_scope_fkey"
    FOREIGN KEY ("organization_id", "project_id", "scope_revision_id")
    REFERENCES "mes2_qualification_scope_revisions"
      ("organization_id", "project_id", "mes2_qualification_scope_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_deputy_delegations_principal_fkey"
    FOREIGN KEY ("organization_id", "principal_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_deputy_delegations_deputy_fkey"
    FOREIGN KEY ("organization_id", "deputy_person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_deputy_delegations_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "mes2_deputy_delegations_active_key"
  ON "mes2_deputy_delegations" (
    "organization_id", "principal_person_id", "deputy_person_id", "scope_revision_id"
  )
  WHERE "revoked_at" IS NULL;

CREATE TABLE "mes2_qualification_evidence" (
  "mes2_qualification_evidence_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "qualification_id" UUID NOT NULL,
  "evidence_record_id" UUID NOT NULL,
  "content_digest_sha256" CHAR(64) NOT NULL,
  "bound_at" TIMESTAMPTZ(6) NOT NULL,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_qualification_evidence_pkey" PRIMARY KEY ("mes2_qualification_evidence_id"),
  CONSTRAINT "mes2_qualification_evidence_org_id_key"
    UNIQUE ("organization_id", "mes2_qualification_evidence_id"),
  CONSTRAINT "mes2_qualification_evidence_qual_record_key"
    UNIQUE ("organization_id", "qualification_id", "evidence_record_id"),
  CONSTRAINT "mes2_qualification_evidence_digest_check"
    CHECK ("content_digest_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes2_qualification_evidence_qual_fkey"
    FOREIGN KEY ("organization_id", "project_id", "qualification_id")
    REFERENCES "mes2_person_qualifications"
      ("organization_id", "project_id", "mes2_person_qualification_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_evidence_record_fkey"
    FOREIGN KEY ("organization_id", "evidence_record_id")
    REFERENCES "evidence_records" ("organization_id", "evidence_record_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_qualification_evidence_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_operation_competency_requirements" (
  "mes2_operation_competency_requirement_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "traveler_revision_operation_id" UUID NOT NULL,
  "operation_kind" VARCHAR(40) NOT NULL,
  "purpose" "mes2_authorization_purpose" NOT NULL,
  "buyoff_role" VARCHAR(16),
  "required_scope_revision_ids" UUID[] NOT NULL,
  "allow_deputy" BOOLEAN NOT NULL DEFAULT FALSE,
  "independence_required" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_by_person_id" UUID NOT NULL,
  "created_by_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_operation_competency_requirements_pkey"
    PRIMARY KEY ("mes2_operation_competency_requirement_id"),
  CONSTRAINT "mes2_operation_competency_requirements_org_id_key"
    UNIQUE ("organization_id", "mes2_operation_competency_requirement_id"),
  CONSTRAINT "mes2_operation_competency_requirements_unique"
    UNIQUE ("organization_id", "traveler_revision_operation_id", "purpose", "buyoff_role"),
  CONSTRAINT "mes2_operation_competency_requirements_scopes_check"
    CHECK (cardinality("required_scope_revision_ids") > 0),
  CONSTRAINT "mes2_operation_competency_requirements_buyoff_check" CHECK (
    ("purpose" = 'BUYOFF' AND "buyoff_role" IS NOT NULL)
    OR ("purpose" <> 'BUYOFF' AND "buyoff_role" IS NULL)
  ),
  CONSTRAINT "mes2_operation_competency_requirements_op_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_revision_operation_id")
    REFERENCES "traveler_revision_operations"
      ("organization_id", "project_id", "traveler_revision_operation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_operation_competency_requirements_session_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id", "created_by_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_assignment_eligibility_snapshots" (
  "mes2_assignment_eligibility_snapshot_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "traveler_revision_operation_id" UUID NOT NULL,
  "requirement_id" UUID NOT NULL,
  "as_of" TIMESTAMPTZ(6) NOT NULL,
  "authorized" BOOLEAN NOT NULL,
  "refusal_code" VARCHAR(64),
  "refusal_message" VARCHAR(1000),
  "qualification_ids" UUID[] NOT NULL DEFAULT '{}',
  "deputy_delegation_id" UUID,
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_pkey"
    PRIMARY KEY ("mes2_assignment_eligibility_snapshot_id"),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_org_id_key"
    UNIQUE ("organization_id", "mes2_assignment_eligibility_snapshot_id"),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_idempotency_key"
    UNIQUE ("organization_id", "idempotency_key"),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_fingerprint_check"
    CHECK ("request_fingerprint" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_result_check" CHECK (
    ("authorized" AND "refusal_code" IS NULL AND "refusal_message" IS NULL)
    OR (NOT "authorized" AND "refusal_code" IS NOT NULL AND "refusal_message" IS NOT NULL)
  ),
  CONSTRAINT "mes2_assignment_eligibility_snapshots_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_assignment_eligibility_snapshots_person_fkey"
    FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_assignment_eligibility_snapshots_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_revision_operation_id")
    REFERENCES "traveler_revision_operations"
      ("organization_id", "project_id", "traveler_revision_operation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_assignment_eligibility_snapshots_req_fkey"
    FOREIGN KEY ("organization_id", "requirement_id")
    REFERENCES "mes2_operation_competency_requirements"
      ("organization_id", "mes2_operation_competency_requirement_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_assignment_eligibility_snapshots_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "mes2_authorization_decisions" (
  "mes2_authorization_decision_id" UUID NOT NULL,
  "organization_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "purpose" "mes2_authorization_purpose" NOT NULL,
  "operation_kind" VARCHAR(40) NOT NULL,
  "traveler_revision_operation_id" UUID,
  "operation_instance_id" UUID,
  "buyoff_role" VARCHAR(16),
  "as_of" TIMESTAMPTZ(6) NOT NULL,
  "authorized" BOOLEAN NOT NULL,
  "refusal_code" VARCHAR(64),
  "refusal_message" VARCHAR(1000),
  "qualification_ids" UUID[] NOT NULL DEFAULT '{}',
  "deputy_delegation_id" UUID,
  "requirement_ids" UUID[] NOT NULL DEFAULT '{}',
  "actor_person_id" UUID NOT NULL,
  "actor_session_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(200) NOT NULL,
  "request_fingerprint" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "transaction_id" BIGINT NOT NULL DEFAULT txid_current(),
  CONSTRAINT "mes2_authorization_decisions_pkey" PRIMARY KEY ("mes2_authorization_decision_id"),
  CONSTRAINT "mes2_authorization_decisions_org_id_key"
    UNIQUE ("organization_id", "mes2_authorization_decision_id"),
  CONSTRAINT "mes2_authorization_decisions_idempotency_key"
    UNIQUE ("organization_id", "idempotency_key"),
  CONSTRAINT "mes2_authorization_decisions_fingerprint_check"
    CHECK ("request_fingerprint" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "mes2_authorization_decisions_result_check" CHECK (
    ("authorized" AND "refusal_code" IS NULL AND "refusal_message" IS NULL)
    OR (NOT "authorized" AND "refusal_code" IS NOT NULL AND "refusal_message" IS NOT NULL)
  ),
  CONSTRAINT "mes2_authorization_decisions_buyoff_check" CHECK (
    ("purpose" = 'BUYOFF' AND "buyoff_role" IS NOT NULL)
    OR ("purpose" <> 'BUYOFF' AND "buyoff_role" IS NULL)
  ),
  CONSTRAINT "mes2_authorization_decisions_project_fkey"
    FOREIGN KEY ("organization_id", "project_id")
    REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_authorization_decisions_person_fkey"
    FOREIGN KEY ("organization_id", "person_id")
    REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_authorization_decisions_revision_operation_fkey"
    FOREIGN KEY ("organization_id", "project_id", "traveler_revision_operation_id")
    REFERENCES "traveler_revision_operations"
      ("organization_id", "project_id", "traveler_revision_operation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_authorization_decisions_operation_instance_fkey"
    FOREIGN KEY ("organization_id", "project_id", "operation_instance_id")
    REFERENCES "mes_operation_instances"
      ("organization_id", "project_id", "mes_operation_instance_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "mes2_authorization_decisions_session_fkey"
    FOREIGN KEY ("organization_id", "actor_person_id", "actor_session_id")
    REFERENCES "auth_sessions" ("organization_id", "person_id", "auth_session_id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "mes2_authorization_decisions_person_idx"
  ON "mes2_authorization_decisions" ("organization_id", "project_id", "person_id", "as_of");

ALTER TABLE "mes2_assignment_eligibility_snapshots"
  ADD CONSTRAINT "mes2_assignment_eligibility_snapshots_deputy_fkey"
    FOREIGN KEY ("organization_id", "project_id", "deputy_delegation_id")
    REFERENCES "mes2_deputy_delegations"
      ("organization_id", "project_id", "mes2_deputy_delegation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mes2_authorization_decisions"
  ADD CONSTRAINT "mes2_authorization_decisions_deputy_fkey"
    FOREIGN KEY ("organization_id", "project_id", "deputy_delegation_id")
    REFERENCES "mes2_deputy_delegations"
      ("organization_id", "project_id", "mes2_deputy_delegation_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Governed execution records retain the exact competency decision that
-- authorized them. MES0 fallback remains explicit as NULL for operations
-- without a pinned MES2 requirement.
ALTER TABLE "mes_operation_start_checks"
  ADD COLUMN "competency_authorization_decision_id" UUID;
ALTER TABLE "mes_operation_buyoffs"
  ADD COLUMN "competency_authorization_decision_id" UUID;

ALTER TABLE "mes_operation_start_checks"
  ADD CONSTRAINT "mes_operation_start_checks_competency_decision_key"
    UNIQUE ("organization_id", "competency_authorization_decision_id"),
  ADD CONSTRAINT "mes_operation_start_checks_competency_decision_fkey"
    FOREIGN KEY ("organization_id", "competency_authorization_decision_id")
    REFERENCES "mes2_authorization_decisions"
      ("organization_id", "mes2_authorization_decision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "mes_operation_buyoffs"
  ADD CONSTRAINT "mes_operation_buyoffs_competency_decision_key"
    UNIQUE ("organization_id", "competency_authorization_decision_id"),
  ADD CONSTRAINT "mes_operation_buyoffs_competency_decision_fkey"
    FOREIGN KEY ("organization_id", "competency_authorization_decision_id")
    REFERENCES "mes2_authorization_decisions"
      ("organization_id", "mes2_authorization_decision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION mes2_validate_execution_decision_link()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  decision RECORD;
  delegation RECORD;
  delegation_scope_revision_id UUID;
  operation RECORD;
  qualification_person_id UUID;
  execution_time TIMESTAMPTZ;
BEGIN
  IF NEW."competency_authorization_decision_id" IS NULL THEN
    IF TG_TABLE_NAME = 'mes_operation_start_checks' THEN
      IF EXISTS (
        SELECT 1
        FROM "mes_operation_instances" operation_row
        JOIN "mes2_operation_competency_requirements" requirement
          ON requirement."organization_id" = operation_row."organization_id"
         AND requirement."project_id" = operation_row."project_id"
         AND requirement."traveler_revision_operation_id" = operation_row."revision_operation_id"
        WHERE operation_row."organization_id" = NEW."organization_id"
          AND operation_row."project_id" = NEW."project_id"
          AND operation_row."mes_operation_instance_id" = NEW."operation_instance_id"
          AND requirement."purpose" = 'EXECUTION_START'
      ) THEN
        RAISE EXCEPTION 'MES2 competency decision is required for this operation start';
      END IF;
    ELSIF TG_TABLE_NAME = 'mes_operation_buyoffs' THEN
      IF EXISTS (
        SELECT 1
        FROM "mes_operation_instances" operation_row
        JOIN "mes2_operation_competency_requirements" requirement
          ON requirement."organization_id" = operation_row."organization_id"
         AND requirement."project_id" = operation_row."project_id"
         AND requirement."traveler_revision_operation_id" = operation_row."revision_operation_id"
        WHERE operation_row."organization_id" = NEW."organization_id"
          AND operation_row."project_id" = NEW."project_id"
          AND operation_row."mes_operation_instance_id" = NEW."operation_instance_id"
          AND requirement."purpose" = 'BUYOFF'
          AND requirement."buyoff_role" = NEW."role"
      ) THEN
        RAISE EXCEPTION 'MES2 competency decision is required for this operation buyoff';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO decision
  FROM "mes2_authorization_decisions"
  WHERE "organization_id" = NEW."organization_id"
    AND "mes2_authorization_decision_id" = NEW."competency_authorization_decision_id";

  SELECT * INTO operation
  FROM "mes_operation_instances"
  WHERE "organization_id" = NEW."organization_id"
    AND "project_id" = NEW."project_id"
    AND "mes_operation_instance_id" = NEW."operation_instance_id"
  FOR UPDATE;

  IF decision."mes2_authorization_decision_id" IS NULL
    OR operation."mes_operation_instance_id" IS NULL
    OR NOT decision."authorized"
    OR decision."project_id" <> NEW."project_id"
    OR decision."traveler_revision_operation_id" IS DISTINCT FROM operation."revision_operation_id"
  THEN
    RAISE EXCEPTION 'MES2 competency decision does not authorize this execution record';
  END IF;

  qualification_person_id := decision."person_id";
  IF decision."deputy_delegation_id" IS NOT NULL THEN
    SELECT * INTO delegation
    FROM "mes2_deputy_delegations"
    WHERE "organization_id" = NEW."organization_id"
      AND "project_id" = NEW."project_id"
      AND "mes2_deputy_delegation_id" = decision."deputy_delegation_id"
    FOR UPDATE;

    IF delegation."mes2_deputy_delegation_id" IS NULL
      OR delegation."deputy_person_id" <> decision."person_id"
    THEN
      RAISE EXCEPTION 'MES2 competency decision references an invalid delegation';
    END IF;
    qualification_person_id := delegation."principal_person_id";
    delegation_scope_revision_id := delegation."scope_revision_id";
  END IF;

  IF TG_TABLE_NAME = 'mes_operation_start_checks' THEN
    IF decision."purpose" <> 'EXECUTION_START'
      OR decision."person_id" <> NEW."person_id"
      OR decision."operation_instance_id" IS NOT NULL
    THEN
      RAISE EXCEPTION 'MES2 competency decision is invalid for this operation start';
    END IF;
  ELSIF TG_TABLE_NAME = 'mes_operation_buyoffs' THEN
    IF decision."purpose" <> 'BUYOFF'
      OR decision."person_id" <> NEW."actor_person_id"
      OR decision."operation_instance_id" IS DISTINCT FROM NEW."operation_instance_id"
      OR decision."buyoff_role" IS DISTINCT FROM NEW."role"
    THEN
      RAISE EXCEPTION 'MES2 competency decision is invalid for this operation buyoff';
    END IF;
  END IF;

  IF cardinality(decision."requirement_ids") = 0
    OR cardinality(decision."qualification_ids") = 0
    OR cardinality(decision."requirement_ids") <> (
      SELECT count(DISTINCT value) FROM unnest(decision."requirement_ids") value
    )
    OR cardinality(decision."qualification_ids") <> (
      SELECT count(DISTINCT value) FROM unnest(decision."qualification_ids") value
    )
  THEN
    RAISE EXCEPTION 'MES2 competency decision has invalid execution reference arrays';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(decision."requirement_ids") used("requirement_id")
    WHERE NOT EXISTS (
      SELECT 1
      FROM "mes2_operation_competency_requirements" requirement
      WHERE requirement."organization_id" = NEW."organization_id"
        AND requirement."project_id" = NEW."project_id"
        AND requirement."mes2_operation_competency_requirement_id" = used."requirement_id"
        AND requirement."traveler_revision_operation_id" = operation."revision_operation_id"
        AND requirement."operation_kind" = decision."operation_kind"
        AND requirement."purpose" = decision."purpose"
        AND requirement."buyoff_role" IS NOT DISTINCT FROM decision."buyoff_role"
        AND (decision."deputy_delegation_id" IS NULL OR requirement."allow_deputy")
    )
  ) OR EXISTS (
    SELECT 1
    FROM "mes2_operation_competency_requirements" requirement
    WHERE requirement."organization_id" = NEW."organization_id"
      AND requirement."project_id" = NEW."project_id"
      AND requirement."traveler_revision_operation_id" = operation."revision_operation_id"
      AND requirement."operation_kind" = decision."operation_kind"
      AND requirement."purpose" = decision."purpose"
      AND requirement."buyoff_role" IS NOT DISTINCT FROM decision."buyoff_role"
      AND NOT requirement."mes2_operation_competency_requirement_id" = ANY(decision."requirement_ids")
  ) THEN
    RAISE EXCEPTION 'MES2 competency decision requirements do not match this execution context';
  END IF;

  IF TG_TABLE_NAME = 'mes_operation_buyoffs' THEN
    IF EXISTS (
      SELECT 1
      FROM unnest(decision."requirement_ids") used("requirement_id")
      JOIN "mes2_operation_competency_requirements" requirement
        ON requirement."organization_id" = NEW."organization_id"
       AND requirement."project_id" = NEW."project_id"
       AND requirement."mes2_operation_competency_requirement_id" = used."requirement_id"
      WHERE requirement."independence_required"
    ) AND EXISTS (
      SELECT 1
      FROM "mes_operation_buyoffs" prior_buyoff
      WHERE prior_buyoff."organization_id" = NEW."organization_id"
        AND prior_buyoff."project_id" = NEW."project_id"
        AND prior_buyoff."operation_instance_id" = NEW."operation_instance_id"
        AND prior_buyoff."actor_person_id" = NEW."actor_person_id"
    ) THEN
      RAISE EXCEPTION 'MES2 independent buyoff cannot reuse a prior buyoff actor';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(decision."qualification_ids") used("qualification_id")
    WHERE NOT EXISTS (
      SELECT 1
      FROM "mes2_person_qualifications" qualification
      WHERE qualification."organization_id" = NEW."organization_id"
        AND qualification."project_id" = NEW."project_id"
        AND qualification."mes2_person_qualification_id" = used."qualification_id"
        AND qualification."person_id" = qualification_person_id
        AND (
          decision."deputy_delegation_id" IS NULL
          OR qualification."scope_revision_id" = delegation_scope_revision_id
        )
        AND EXISTS (
          SELECT 1
          FROM unnest(decision."requirement_ids") used_requirement("requirement_id")
          JOIN "mes2_operation_competency_requirements" requirement
            ON requirement."organization_id" = NEW."organization_id"
           AND requirement."project_id" = NEW."project_id"
           AND requirement."mes2_operation_competency_requirement_id" =
             used_requirement."requirement_id"
          WHERE qualification."scope_revision_id" = ANY(requirement."required_scope_revision_ids")
        )
    )
  ) OR EXISTS (
    SELECT 1
    FROM unnest(decision."requirement_ids") used_requirement("requirement_id")
    JOIN "mes2_operation_competency_requirements" requirement
      ON requirement."organization_id" = NEW."organization_id"
     AND requirement."project_id" = NEW."project_id"
     AND requirement."mes2_operation_competency_requirement_id" = used_requirement."requirement_id"
    CROSS JOIN LATERAL unnest(requirement."required_scope_revision_ids") required("scope_revision_id")
    WHERE NOT EXISTS (
      SELECT 1
      FROM unnest(decision."qualification_ids") used_qualification("qualification_id")
      JOIN "mes2_person_qualifications" qualification
        ON qualification."organization_id" = NEW."organization_id"
       AND qualification."project_id" = NEW."project_id"
       AND qualification."mes2_person_qualification_id" = used_qualification."qualification_id"
      WHERE qualification."person_id" = qualification_person_id
        AND qualification."scope_revision_id" = required."scope_revision_id"
        AND (
          decision."deputy_delegation_id" IS NULL
          OR qualification."scope_revision_id" = delegation_scope_revision_id
        )
    )
  ) THEN
    RAISE EXCEPTION 'MES2 competency decision qualifications do not match its requirements';
  END IF;

  -- Serialize execution against lifecycle changes to every qualification used
  -- by the immutable decision, then re-check the projection at the database
  -- execution boundary. A stale/replayed authorization must not outlive a
  -- suspension, revocation, expiry, or loss of required evidence.
  PERFORM qualification."mes2_person_qualification_id"
  FROM "mes2_person_qualifications" qualification
  WHERE qualification."organization_id" = NEW."organization_id"
    AND qualification."project_id" = NEW."project_id"
    AND qualification."mes2_person_qualification_id" = ANY(decision."qualification_ids")
  FOR UPDATE;

  execution_time := clock_timestamp();

  IF decision."deputy_delegation_id" IS NOT NULL THEN
    IF delegation."effective_at" > execution_time
      OR (delegation."expires_at" IS NOT NULL AND delegation."expires_at" <= execution_time)
      OR delegation."revoked_at" IS NOT NULL
    THEN
      RAISE EXCEPTION 'MES2 competency decision references a delegation that is no longer current';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(decision."qualification_ids") used("qualification_id")
    WHERE NOT EXISTS (
      SELECT 1
      FROM "mes2_person_qualifications" qualification
      WHERE qualification."organization_id" = NEW."organization_id"
        AND qualification."project_id" = NEW."project_id"
        AND qualification."mes2_person_qualification_id" = used."qualification_id"
        AND qualification."status" = 'ACTIVE'
        AND qualification."effective_at" <= execution_time
        AND (
          qualification."expires_at" IS NULL
          OR qualification."expires_at" > execution_time
        )
        AND (
          NOT qualification."evidence_required"
          OR qualification."evidence_satisfied"
        )
    )
  ) THEN
    RAISE EXCEPTION 'MES2 competency decision references a qualification that is no longer current';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_start_check_decision_guard
BEFORE INSERT ON "mes_operation_start_checks"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_execution_decision_link();

CREATE TRIGGER mes2_buyoff_decision_guard
BEFORE INSERT ON "mes_operation_buyoffs"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_execution_decision_link();

-- Array-backed references are validated in the database so direct SQL cannot
-- fabricate cross-tenant catalog, scope, or operation bindings.
CREATE FUNCTION mes2_validate_scope_revision_refs()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF cardinality(NEW."skill_ids") <> (
    SELECT count(DISTINCT value) FROM unnest(NEW."skill_ids") value
  ) OR EXISTS (
    SELECT 1 FROM unnest(NEW."skill_ids") value
    WHERE NOT EXISTS (
      SELECT 1 FROM "mes2_skills" skill
      WHERE skill."organization_id" = NEW."organization_id"
        AND skill."mes2_skill_id" = value
    )
  ) THEN
    RAISE EXCEPTION 'MES2 scope revision contains an invalid or duplicate skill reference';
  END IF;
  IF cardinality(NEW."certification_ids") <> (
    SELECT count(DISTINCT value) FROM unnest(NEW."certification_ids") value
  ) OR EXISTS (
    SELECT 1 FROM unnest(NEW."certification_ids") value
    WHERE NOT EXISTS (
      SELECT 1 FROM "mes2_certifications" certification
      WHERE certification."organization_id" = NEW."organization_id"
        AND certification."mes2_certification_id" = value
    )
  ) THEN
    RAISE EXCEPTION 'MES2 scope revision contains an invalid or duplicate certification reference';
  END IF;
  IF NEW."supersedes_revision_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "mes2_qualification_scope_revisions" prior
    WHERE prior."organization_id" = NEW."organization_id"
      AND prior."project_id" = NEW."project_id"
      AND prior."scope_id" = NEW."scope_id"
      AND prior."mes2_qualification_scope_revision_id" = NEW."supersedes_revision_id"
  ) THEN
    RAISE EXCEPTION 'MES2 superseded scope revision must belong to the same tenant, project, and scope';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_scope_revision_refs_guard
BEFORE INSERT ON "mes2_qualification_scope_revisions"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_scope_revision_refs();

CREATE FUNCTION mes2_validate_qualification_credential()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE revision RECORD;
BEGIN
  SELECT "skill_ids", "certification_ids", "requires_evidence"
    INTO revision
  FROM "mes2_qualification_scope_revisions"
  WHERE "organization_id" = NEW."organization_id"
    AND "project_id" = NEW."project_id"
    AND "mes2_qualification_scope_revision_id" = NEW."scope_revision_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MES2 qualification scope revision is outside the tenant or project';
  END IF;
  IF cardinality(revision."skill_ids") > 0 AND (
    NEW."skill_id" IS NULL OR NOT NEW."skill_id" = ANY(revision."skill_ids")
  ) THEN
    RAISE EXCEPTION 'MES2 qualification skill does not satisfy its scope revision';
  END IF;
  IF cardinality(revision."certification_ids") > 0 AND (
    NEW."certification_id" IS NULL
    OR NOT NEW."certification_id" = ANY(revision."certification_ids")
  ) THEN
    RAISE EXCEPTION 'MES2 qualification certification does not satisfy its scope revision';
  END IF;
  IF revision."requires_evidence" AND NOT NEW."evidence_required" THEN
    RAISE EXCEPTION 'MES2 qualification cannot weaken required evidence';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_qualification_credential_guard
BEFORE INSERT ON "mes2_person_qualifications"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_qualification_credential();

CREATE FUNCTION mes2_validate_evidence_digest()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "evidence_records" evidence
    WHERE evidence."organization_id" = NEW."organization_id"
      AND evidence."evidence_record_id" = NEW."evidence_record_id"
      AND evidence."content_hash" = NEW."content_digest_sha256"
  ) THEN
    RAISE EXCEPTION 'MES2 evidence digest must match the immutable EvidenceRecord';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_evidence_digest_guard
BEFORE INSERT ON "mes2_qualification_evidence"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_evidence_digest();

CREATE FUNCTION mes2_validate_operation_requirement()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "traveler_revision_operations" operation
    WHERE operation."organization_id" = NEW."organization_id"
      AND operation."project_id" = NEW."project_id"
      AND operation."traveler_revision_operation_id" = NEW."traveler_revision_operation_id"
      AND operation."operation_kind" = NEW."operation_kind"
  ) THEN
    RAISE EXCEPTION 'MES2 requirement operation tenant, project, or kind mismatch';
  END IF;
  IF cardinality(NEW."required_scope_revision_ids") <> (
    SELECT count(DISTINCT value) FROM unnest(NEW."required_scope_revision_ids") value
  ) OR EXISTS (
    SELECT 1 FROM unnest(NEW."required_scope_revision_ids") value
    WHERE NOT EXISTS (
      SELECT 1 FROM "mes2_qualification_scope_revisions" revision
      WHERE revision."organization_id" = NEW."organization_id"
        AND revision."project_id" = NEW."project_id"
        AND revision."mes2_qualification_scope_revision_id" = value
        AND NEW."operation_kind" = ANY(revision."operation_kinds")
        AND (NEW."purpose" <> 'BUYOFF' OR NEW."buyoff_role" = ANY(revision."buyoff_roles"))
    )
  ) THEN
    RAISE EXCEPTION 'MES2 requirement contains an invalid, duplicate, or scope-mismatched revision';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_operation_requirement_refs_guard
BEFORE INSERT ON "mes2_operation_competency_requirements"
FOR EACH ROW EXECUTE FUNCTION mes2_validate_operation_requirement();

-- Transaction stamping
CREATE FUNCTION mes2_capture_transaction_id()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."transaction_id" := txid_current();
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2_skills', 'mes2_certifications', 'mes2_qualification_scopes',
    'mes2_qualification_scope_revisions', 'mes2_person_qualifications',
    'mes2_qualification_lifecycle_events', 'mes2_deputy_delegations',
    'mes2_qualification_evidence', 'mes2_operation_competency_requirements',
    'mes2_assignment_eligibility_snapshots', 'mes2_authorization_decisions'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mes2_capture_transaction_id()',
      'mes2_' || table_name || '_txid', table_name
    );
  END LOOP;
END;
$$;

-- Append-only / no-delete protections
CREATE FUNCTION mes2_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is immutable/append-only in MES2', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2_skills', 'mes2_certifications', 'mes2_qualification_scope_revisions',
    'mes2_qualification_lifecycle_events', 'mes2_qualification_evidence',
    'mes2_operation_competency_requirements',
    'mes2_assignment_eligibility_snapshots', 'mes2_authorization_decisions'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mes2_reject_immutable_mutation()',
      'mes2_' || table_name || '_immutable', table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mes2_reject_immutable_mutation()',
      'mes2_' || table_name || '_no_truncate', table_name
    );
  END LOOP;
END;
$$;

CREATE FUNCTION mes2_qualification_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES2 person qualifications cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes2_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES2 qualification projection can only be changed by the controlled service';
  END IF;
  IF to_jsonb(NEW) - 'status' - 'expires_at' - 'evidence_satisfied' - 'updated_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'status' - 'expires_at' - 'evidence_satisfied' - 'updated_at' - 'transaction_id'
  THEN
    RAISE EXCEPTION 'MES2 qualification identity and scope fields are immutable';
  END IF;
  IF (NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."expires_at" IS DISTINCT FROM OLD."expires_at")
     AND NOT EXISTS (
       SELECT 1
       FROM "mes2_qualification_lifecycle_events" event
       WHERE event."organization_id" = NEW."organization_id"
         AND event."project_id" = NEW."project_id"
         AND event."qualification_id" = NEW."mes2_person_qualification_id"
         AND event."transaction_id" = txid_current()
         AND (
           (event."action" = 'SUSPEND' AND NEW."status" = 'SUSPENDED')
           OR (event."action" = 'REVOKE' AND NEW."status" = 'REVOKED')
           OR (event."action" = 'REINSTATE' AND NEW."status" = 'ACTIVE')
           OR (
             event."action" = 'CORRECT_EXPIRY'
             AND event."corrected_expires_at" IS NOT DISTINCT FROM NEW."expires_at"
           )
         )
     )
  THEN
    RAISE EXCEPTION 'MES2 qualification lifecycle projection requires its immutable lifecycle event in the same transaction';
  END IF;
  IF NEW."evidence_satisfied" IS DISTINCT FROM OLD."evidence_satisfied" THEN
    IF OLD."evidence_satisfied" OR NOT NEW."evidence_satisfied" THEN
      RAISE EXCEPTION 'MES2 qualification evidence satisfaction cannot be cleared';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM "mes2_qualification_evidence" evidence
      WHERE evidence."organization_id" = NEW."organization_id"
        AND evidence."project_id" = NEW."project_id"
        AND evidence."qualification_id" = NEW."mes2_person_qualification_id"
        AND evidence."transaction_id" = txid_current()
    ) THEN
      RAISE EXCEPTION 'MES2 qualification evidence projection requires its immutable evidence link in the same transaction';
    END IF;
  END IF;
  NEW."updated_at" := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_person_qualifications_projection_guard
BEFORE UPDATE ON "mes2_person_qualifications"
FOR EACH ROW EXECUTE FUNCTION mes2_qualification_projection_guard();

CREATE TRIGGER mes2_person_qualifications_no_delete
BEFORE DELETE ON "mes2_person_qualifications"
FOR EACH ROW EXECUTE FUNCTION mes2_reject_immutable_mutation();

CREATE TRIGGER mes2_person_qualifications_no_truncate
BEFORE TRUNCATE ON "mes2_person_qualifications"
FOR EACH STATEMENT EXECUTE FUNCTION mes2_reject_immutable_mutation();

CREATE FUNCTION mes2_scope_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES2 qualification scopes cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes2_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES2 scope projection can only be changed by the controlled service';
  END IF;
  IF to_jsonb(NEW) - 'current_revision_id' - 'updated_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'current_revision_id' - 'updated_at' - 'transaction_id'
  THEN
    RAISE EXCEPTION 'MES2 scope identity fields are immutable';
  END IF;
  IF NEW."current_revision_id" IS DISTINCT FROM OLD."current_revision_id"
     AND (
       NEW."current_revision_id" IS NULL
       OR NOT EXISTS (
         SELECT 1
         FROM "mes2_qualification_scope_revisions" revision
         WHERE revision."organization_id" = NEW."organization_id"
           AND revision."project_id" = NEW."project_id"
           AND revision."scope_id" = NEW."mes2_qualification_scope_id"
           AND revision."mes2_qualification_scope_revision_id" = NEW."current_revision_id"
           AND revision."transaction_id" = txid_current()
       )
     )
  THEN
    RAISE EXCEPTION 'MES2 scope projection requires its immutable revision in the same transaction';
  END IF;
  NEW."updated_at" := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_qualification_scopes_projection_guard
BEFORE UPDATE ON "mes2_qualification_scopes"
FOR EACH ROW EXECUTE FUNCTION mes2_scope_projection_guard();

CREATE TRIGGER mes2_qualification_scopes_no_delete
BEFORE DELETE ON "mes2_qualification_scopes"
FOR EACH ROW EXECUTE FUNCTION mes2_reject_immutable_mutation();

CREATE TRIGGER mes2_qualification_scopes_no_truncate
BEFORE TRUNCATE ON "mes2_qualification_scopes"
FOR EACH STATEMENT EXECUTE FUNCTION mes2_reject_immutable_mutation();

CREATE FUNCTION mes2_deputy_projection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MES2 deputy delegations cannot be deleted';
  END IF;
  IF current_setting('forgeops.mes2_projection', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'MES2 deputy projection can only be changed by the controlled service';
  END IF;
  IF to_jsonb(NEW) - 'revoked_at' - 'updated_at' - 'transaction_id'
     <> to_jsonb(OLD) - 'revoked_at' - 'updated_at' - 'transaction_id'
  THEN
    RAISE EXCEPTION 'MES2 deputy identity fields are immutable';
  END IF;
  IF OLD."revoked_at" IS NOT NULL THEN
    RAISE EXCEPTION 'MES2 revoked deputy delegations are immutable';
  END IF;
  NEW."updated_at" := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER mes2_deputy_delegations_projection_guard
BEFORE UPDATE ON "mes2_deputy_delegations"
FOR EACH ROW EXECUTE FUNCTION mes2_deputy_projection_guard();

CREATE TRIGGER mes2_deputy_delegations_no_delete
BEFORE DELETE ON "mes2_deputy_delegations"
FOR EACH ROW EXECUTE FUNCTION mes2_reject_immutable_mutation();

CREATE TRIGGER mes2_deputy_delegations_no_truncate
BEFORE TRUNCATE ON "mes2_deputy_delegations"
FOR EACH STATEMENT EXECUTE FUNCTION mes2_reject_immutable_mutation();

-- Same-transaction ActivityEvent requirement
CREATE FUNCTION mes2_require_activity_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_action TEXT; expected_type TEXT; expected_id UUID;
        row_actor UUID; row_session UUID; projection BOOLEAN := FALSE;
BEGIN
  expected_action := CASE TG_TABLE_NAME
    WHEN 'mes2_skills' THEN 'mes.competency.manage'
    WHEN 'mes2_certifications' THEN 'mes.competency.manage'
    WHEN 'mes2_qualification_scopes' THEN 'mes.competency.manage'
    WHEN 'mes2_qualification_scope_revisions' THEN 'mes.competency.manage'
    WHEN 'mes2_person_qualifications' THEN 'mes.competency.attain'
    WHEN 'mes2_qualification_lifecycle_events' THEN 'mes.competency.lifecycle'
    WHEN 'mes2_deputy_delegations' THEN 'mes.competency.delegate'
    WHEN 'mes2_qualification_evidence' THEN 'mes.competency.attain'
    WHEN 'mes2_operation_competency_requirements' THEN 'mes.competency.assign'
    WHEN 'mes2_assignment_eligibility_snapshots' THEN 'mes.competency.assign'
    WHEN 'mes2_authorization_decisions' THEN 'mes.competency.authorize'
  END;
  IF TG_TABLE_NAME = 'mes2_person_qualifications' AND TG_OP = 'UPDATE'
     AND ((to_jsonb(NEW) -> 'status') IS DISTINCT FROM (to_jsonb(OLD) -> 'status')
       OR (to_jsonb(NEW) -> 'expires_at') IS DISTINCT FROM (to_jsonb(OLD) -> 'expires_at')) THEN
    expected_action := 'mes.competency.lifecycle';
  END IF;
  expected_type := CASE TG_TABLE_NAME
    WHEN 'mes2_skills' THEN 'Mes2Skill'
    WHEN 'mes2_certifications' THEN 'Mes2Certification'
    WHEN 'mes2_qualification_scopes' THEN 'Mes2QualificationScope'
    WHEN 'mes2_qualification_scope_revisions' THEN 'Mes2QualificationScopeRevision'
    WHEN 'mes2_person_qualifications' THEN 'Mes2PersonQualification'
    WHEN 'mes2_qualification_lifecycle_events' THEN 'Mes2QualificationLifecycleEvent'
    WHEN 'mes2_deputy_delegations' THEN 'Mes2DeputyDelegation'
    WHEN 'mes2_qualification_evidence' THEN 'Mes2QualificationEvidence'
    WHEN 'mes2_operation_competency_requirements' THEN 'Mes2OperationCompetencyRequirement'
    WHEN 'mes2_assignment_eligibility_snapshots' THEN 'Mes2AssignmentEligibilitySnapshot'
    WHEN 'mes2_authorization_decisions' THEN 'Mes2AuthorizationDecision'
  END;
  expected_id := (
    to_jsonb(NEW) ->> CASE TG_TABLE_NAME
      WHEN 'mes2_skills' THEN 'mes2_skill_id'
      WHEN 'mes2_certifications' THEN 'mes2_certification_id'
      WHEN 'mes2_qualification_scopes' THEN 'mes2_qualification_scope_id'
      WHEN 'mes2_qualification_scope_revisions' THEN 'mes2_qualification_scope_revision_id'
      WHEN 'mes2_person_qualifications' THEN 'mes2_person_qualification_id'
      WHEN 'mes2_qualification_lifecycle_events' THEN 'mes2_qualification_lifecycle_event_id'
      WHEN 'mes2_deputy_delegations' THEN 'mes2_deputy_delegation_id'
      WHEN 'mes2_qualification_evidence' THEN 'mes2_qualification_evidence_id'
      WHEN 'mes2_operation_competency_requirements' THEN 'mes2_operation_competency_requirement_id'
      WHEN 'mes2_assignment_eligibility_snapshots' THEN 'mes2_assignment_eligibility_snapshot_id'
      WHEN 'mes2_authorization_decisions' THEN 'mes2_authorization_decision_id'
    END
  )::uuid;

  IF TG_TABLE_NAME IN (
    'mes2_person_qualifications', 'mes2_qualification_scopes', 'mes2_deputy_delegations'
  ) AND TG_OP = 'UPDATE' THEN
    projection := TRUE;
  END IF;

  IF TG_TABLE_NAME IN (
    'mes2_skills', 'mes2_certifications', 'mes2_qualification_scopes',
    'mes2_qualification_scope_revisions', 'mes2_person_qualifications',
    'mes2_deputy_delegations', 'mes2_operation_competency_requirements'
  ) AND TG_OP = 'INSERT' THEN
    row_actor := (to_jsonb(NEW) ->> 'created_by_person_id')::uuid;
    row_session := (to_jsonb(NEW) ->> 'created_by_session_id')::uuid;
  ELSIF TG_TABLE_NAME = 'mes2_qualification_lifecycle_events' THEN
    row_actor := NEW."authority_person_id";
    row_session := NEW."authority_session_id";
  ELSIF TG_TABLE_NAME IN (
    'mes2_qualification_evidence',
    'mes2_assignment_eligibility_snapshots',
    'mes2_authorization_decisions'
  ) THEN
    row_actor := NEW."actor_person_id";
    row_session := NEW."actor_session_id";
  END IF;

  IF projection THEN
    IF NOT EXISTS (
      SELECT 1 FROM "activity_events" event
      JOIN "auth_sessions" session ON session."organization_id" = event."organization_id"
        AND session."person_id" = event."actor_person_id"
        AND session."auth_session_id" = event."actor_session_id"
      WHERE event."organization_id" = NEW."organization_id"
        AND event."action" = expected_action AND event."object_type" = expected_type
        AND event."object_id" = expected_id AND event."actor_person_id" IS NOT NULL
        AND event."actor_session_id" IS NOT NULL AND event."transaction_id" = NEW."transaction_id"
    ) THEN
      RAISE EXCEPTION '% projection requires an authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM "activity_events" event
    JOIN "auth_sessions" session ON session."organization_id" = event."organization_id"
      AND session."person_id" = event."actor_person_id"
      AND session."auth_session_id" = event."actor_session_id"
    WHERE event."organization_id" = NEW."organization_id"
      AND event."action" = expected_action AND event."object_type" = expected_type
      AND event."object_id" = expected_id AND event."actor_person_id" = row_actor
      AND event."actor_session_id" = row_session AND event."transaction_id" = NEW."transaction_id"
  ) THEN
    RAISE EXCEPTION '% requires the exact authenticated ActivityEvent in the same transaction', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mes2_skills', 'mes2_certifications', 'mes2_qualification_scopes',
    'mes2_qualification_scope_revisions', 'mes2_person_qualifications',
    'mes2_qualification_lifecycle_events', 'mes2_deputy_delegations',
    'mes2_qualification_evidence', 'mes2_operation_competency_requirements',
    'mes2_assignment_eligibility_snapshots', 'mes2_authorization_decisions'
  ] LOOP
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER %I AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mes2_require_activity_event()',
      'mes2_' || table_name || '_require_activity', table_name
    );
  END LOOP;
END;
$$;
