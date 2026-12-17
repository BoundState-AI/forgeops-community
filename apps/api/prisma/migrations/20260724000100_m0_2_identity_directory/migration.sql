-- CreateEnum
CREATE TYPE "directory_record_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "auth_provider_kind" AS ENUM ('CREDENTIALS', 'ENTRA_OIDC');

-- CreateTable
CREATE TABLE "sites" (
    "site_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "address" JSONB NOT NULL,
    "timezone" VARCHAR(100) NOT NULL,
    "operating_calendar" JSONB NOT NULL,
    "security_classification" VARCHAR(120),
    "status" "directory_record_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sites_pkey" PRIMARY KEY ("site_id")
);

-- CreateTable
CREATE TABLE "people" (
    "person_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "normalized_email" VARCHAR(320) NOT NULL,
    "title" VARCHAR(200),
    "department" VARCHAR(200),
    "manager_person_id" UUID,
    "site_id" UUID,
    "status" "directory_record_status" NOT NULL DEFAULT 'ACTIVE',
    "skills_and_qualifications" JSONB NOT NULL,
    "availability_rules" JSONB NOT NULL,
    "export_control_eligibility" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "people_pkey" PRIMARY KEY ("person_id")
);

-- CreateTable
CREATE TABLE "roles" (
    "role_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("role_id")
);

-- CreateTable
CREATE TABLE "role_assignments" (
    "role_assignment_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_by_person_id" UUID,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_assignments_pkey" PRIMARY KEY ("role_assignment_id")
);

-- CreateTable
CREATE TABLE "auth_identities" (
    "auth_identity_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "provider" "auth_provider_kind" NOT NULL,
    "subject" VARCHAR(320) NOT NULL,
    "normalized_email" VARCHAR(320) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("auth_identity_id")
);

-- CreateTable
CREATE TABLE "credential_secrets" (
    "auth_identity_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "password_hash" VARCHAR(512) NOT NULL,
    "requires_reset" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "credential_secrets_pkey" PRIMARY KEY ("auth_identity_id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "auth_session_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "auth_identity_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("auth_session_id")
);

-- CreateTable
CREATE TABLE "oidc_challenges" (
    "oidc_challenge_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "provider" "auth_provider_kind" NOT NULL,
    "state_hash" CHAR(64) NOT NULL,
    "nonce" VARCHAR(512) NOT NULL,
    "code_verifier" VARCHAR(512) NOT NULL,
    "return_to" VARCHAR(2048) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oidc_challenges_pkey" PRIMARY KEY ("oidc_challenge_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sites_organization_id_name_key" ON "sites"("organization_id", "name");
CREATE INDEX "sites_organization_id_status_idx" ON "sites"("organization_id", "status");
CREATE UNIQUE INDEX "people_organization_id_normalized_email_key" ON "people"("organization_id", "normalized_email");
CREATE INDEX "people_organization_id_status_idx" ON "people"("organization_id", "status");
CREATE INDEX "people_organization_id_site_id_idx" ON "people"("organization_id", "site_id");
CREATE UNIQUE INDEX "roles_organization_id_key_key" ON "roles"("organization_id", "key");
CREATE INDEX "roles_organization_id_active_idx" ON "roles"("organization_id", "active");
CREATE UNIQUE INDEX "role_assignments_organization_id_person_id_role_id_key" ON "role_assignments"("organization_id", "person_id", "role_id");
CREATE INDEX "role_assignments_organization_id_role_id_idx" ON "role_assignments"("organization_id", "role_id");
CREATE UNIQUE INDEX "auth_identities_organization_id_provider_subject_key" ON "auth_identities"("organization_id", "provider", "subject");
CREATE INDEX "auth_identities_organization_id_normalized_email_idx" ON "auth_identities"("organization_id", "normalized_email");
CREATE INDEX "credential_secrets_organization_id_idx" ON "credential_secrets"("organization_id");
CREATE UNIQUE INDEX "auth_sessions_token_hash_key" ON "auth_sessions"("token_hash");
CREATE INDEX "auth_sessions_organization_id_person_id_idx" ON "auth_sessions"("organization_id", "person_id");
CREATE INDEX "auth_sessions_organization_id_expires_at_idx" ON "auth_sessions"("organization_id", "expires_at");
CREATE UNIQUE INDEX "oidc_challenges_state_hash_key" ON "oidc_challenges"("state_hash");
CREATE INDEX "oidc_challenges_organization_id_provider_expires_at_idx" ON "oidc_challenges"("organization_id", "provider", "expires_at");

-- AddForeignKey
ALTER TABLE "sites" ADD CONSTRAINT "sites_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "people" ADD CONSTRAINT "people_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "people" ADD CONSTRAINT "people_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("site_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "people" ADD CONSTRAINT "people_manager_person_id_fkey" FOREIGN KEY ("manager_person_id") REFERENCES "people"("person_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "roles" ADD CONSTRAINT "roles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("person_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("role_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_assigned_by_person_id_fkey" FOREIGN KEY ("assigned_by_person_id") REFERENCES "people"("person_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("person_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credential_secrets" ADD CONSTRAINT "credential_secrets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "credential_secrets" ADD CONSTRAINT "credential_secrets_auth_identity_id_fkey" FOREIGN KEY ("auth_identity_id") REFERENCES "auth_identities"("auth_identity_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("person_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_auth_identity_id_fkey" FOREIGN KEY ("auth_identity_id") REFERENCES "auth_identities"("auth_identity_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "oidc_challenges" ADD CONSTRAINT "oidc_challenges_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
