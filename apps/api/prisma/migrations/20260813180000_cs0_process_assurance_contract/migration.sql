-- CS0 Process Assurance contract: pilots, identities, seats, applicability
-- matrix. No lot/container/sample/exposure/characterization tables.

CREATE TYPE "process_assurance_data_classification" AS ENUM ('SYNTHETIC', 'APPROVED_NON_CONTROLLED');
CREATE TYPE "process_assurance_authority_seat_key" AS ENUM ('TECHNICAL', 'MATERIALS', 'PROCESS', 'QUALITY', 'SAFETY', 'APPLICATION');
CREATE TYPE "process_assurance_matrix_state" AS ENUM ('DRAFT', 'IN_REVIEW', 'RELEASED', 'SUPERSEDED');
CREATE TYPE "process_assurance_evidence_requirement" AS ENUM ('REQUIRED', 'OPTIONAL', 'WAIVABLE');

CREATE TABLE "process_assurance_pilots" (
    "process_assurance_pilot_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "display_key" VARCHAR(120) NOT NULL,
    "data_classification" "process_assurance_data_classification" NOT NULL,
    "retention_method" VARCHAR(200) NOT NULL,
    "current_manifest_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "process_assurance_pilots_pkey" PRIMARY KEY ("process_assurance_pilot_id")
);

CREATE TABLE "process_assurance_fixture_manifest_revisions" (
    "process_assurance_fixture_manifest_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "format" VARCHAR(80) NOT NULL,
    "content_sha256" CHAR(64) NOT NULL,
    "pins" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "process_assurance_fixture_manifest_revisions_pkey" PRIMARY KEY ("process_assurance_fixture_manifest_id")
);

CREATE TABLE "process_assurance_material_identities" (
    "process_assurance_material_identity_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "identity_key" VARCHAR(120) NOT NULL,
    "designation_system" VARCHAR(40) NOT NULL,
    "designation" VARCHAR(80) NOT NULL,
    "grade_variant" VARCHAR(80),
    "governing_spec_family" VARCHAR(160),
    "governing_spec_revision" VARCHAR(80) NOT NULL,
    "product_form" VARCHAR(120),
    "condition" VARCHAR(120),
    "manufacturing_route" VARCHAR(160),
    "field_classifications" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "process_assurance_material_identities_pkey" PRIMARY KEY ("process_assurance_material_identity_id")
);

CREATE TABLE "process_assurance_authority_seats" (
    "process_assurance_authority_seat_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "seat" "process_assurance_authority_seat_key" NOT NULL,
    "holder_person_id" UUID NOT NULL,
    "deputy_person_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "process_assurance_authority_seats_pkey" PRIMARY KEY ("process_assurance_authority_seat_id")
);

CREATE TABLE "process_assurance_applicability_matrices" (
    "process_assurance_applicability_matrix_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "pilot_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "state" "process_assurance_matrix_state" NOT NULL DEFAULT 'DRAFT',
    "owner_person_id" UUID NOT NULL,
    "first_reviewer_person_id" UUID,
    "second_reviewer_person_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "process_assurance_applicability_matrices_pkey" PRIMARY KEY ("process_assurance_applicability_matrix_id")
);

CREATE TABLE "process_assurance_applicability_rules" (
    "process_assurance_applicability_rule_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "matrix_id" UUID NOT NULL,
    "rule_key" VARCHAR(80) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "predicates" JSONB NOT NULL,
    "required_domains" JSONB NOT NULL,
    "permitted_evidence_types" JSONB NOT NULL,
    "requirement" "process_assurance_evidence_requirement" NOT NULL DEFAULT 'REQUIRED',
    "default_action" VARCHAR(20) NOT NULL,
    CONSTRAINT "process_assurance_applicability_rules_pkey" PRIMARY KEY ("process_assurance_applicability_rule_id")
);

CREATE UNIQUE INDEX "pa_pilots_org_id_key"
  ON "process_assurance_pilots" ("organization_id", "process_assurance_pilot_id");
CREATE UNIQUE INDEX "pa_pilots_org_project_key_key"
  ON "process_assurance_pilots" ("organization_id", "project_id", "display_key");
CREATE INDEX "pa_pilots_org_project_idx"
  ON "process_assurance_pilots" ("organization_id", "project_id");

CREATE UNIQUE INDEX "pa_manifests_org_id_key"
  ON "process_assurance_fixture_manifest_revisions" ("organization_id", "process_assurance_fixture_manifest_id");
CREATE UNIQUE INDEX "pa_manifests_org_pilot_version_key"
  ON "process_assurance_fixture_manifest_revisions" ("organization_id", "pilot_id", "version");

CREATE UNIQUE INDEX "pa_identities_org_id_key"
  ON "process_assurance_material_identities" ("organization_id", "process_assurance_material_identity_id");
CREATE UNIQUE INDEX "pa_identities_org_key_key"
  ON "process_assurance_material_identities" ("organization_id", "identity_key");

CREATE UNIQUE INDEX "pa_seats_org_id_key"
  ON "process_assurance_authority_seats" ("organization_id", "process_assurance_authority_seat_id");
CREATE UNIQUE INDEX "pa_seats_org_pilot_seat_key"
  ON "process_assurance_authority_seats" ("organization_id", "pilot_id", "seat");

CREATE UNIQUE INDEX "pa_matrices_org_id_key"
  ON "process_assurance_applicability_matrices" ("organization_id", "process_assurance_applicability_matrix_id");
CREATE UNIQUE INDEX "pa_matrices_org_pilot_version_key"
  ON "process_assurance_applicability_matrices" ("organization_id", "pilot_id", "version");

CREATE UNIQUE INDEX "pa_rules_org_id_key"
  ON "process_assurance_applicability_rules" ("organization_id", "process_assurance_applicability_rule_id");
CREATE UNIQUE INDEX "pa_rules_org_matrix_key_key"
  ON "process_assurance_applicability_rules" ("organization_id", "matrix_id", "rule_key");
CREATE INDEX "pa_rules_org_matrix_order_idx"
  ON "process_assurance_applicability_rules" ("organization_id", "matrix_id", "sort_order");

ALTER TABLE "process_assurance_pilots"
  ADD CONSTRAINT "process_assurance_pilots_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_pilots"
  ADD CONSTRAINT "process_assurance_pilots_organization_id_project_id_fkey"
  FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects"("organization_id", "project_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_fixture_manifest_revisions"
  ADD CONSTRAINT "process_assurance_fixture_manifest_revisions_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_fixture_manifest_revisions"
  ADD CONSTRAINT "process_assurance_fixture_manifest_revisions_organization_id_pilot_id_fkey"
  FOREIGN KEY ("organization_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "process_assurance_pilot_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_pilots"
  ADD CONSTRAINT "process_assurance_pilots_organization_id_current_manifest_id_fkey"
  FOREIGN KEY ("organization_id", "current_manifest_id") REFERENCES "process_assurance_fixture_manifest_revisions"("organization_id", "process_assurance_fixture_manifest_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_material_identities"
  ADD CONSTRAINT "process_assurance_material_identities_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_authority_seats"
  ADD CONSTRAINT "process_assurance_authority_seats_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_authority_seats"
  ADD CONSTRAINT "process_assurance_authority_seats_organization_id_pilot_id_fkey"
  FOREIGN KEY ("organization_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "process_assurance_pilot_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_authority_seats"
  ADD CONSTRAINT "process_assurance_authority_seats_organization_id_holder_person_id_fkey"
  FOREIGN KEY ("organization_id", "holder_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_authority_seats"
  ADD CONSTRAINT "process_assurance_authority_seats_organization_id_deputy_person_id_fkey"
  FOREIGN KEY ("organization_id", "deputy_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_applicability_matrices"
  ADD CONSTRAINT "process_assurance_applicability_matrices_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_applicability_matrices"
  ADD CONSTRAINT "process_assurance_applicability_matrices_organization_id_pilot_id_fkey"
  FOREIGN KEY ("organization_id", "pilot_id") REFERENCES "process_assurance_pilots"("organization_id", "process_assurance_pilot_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_applicability_matrices"
  ADD CONSTRAINT "process_assurance_applicability_matrices_organization_id_owner_person_id_fkey"
  FOREIGN KEY ("organization_id", "owner_person_id") REFERENCES "people"("organization_id", "person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "process_assurance_applicability_rules"
  ADD CONSTRAINT "process_assurance_applicability_rules_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "process_assurance_applicability_rules"
  ADD CONSTRAINT "process_assurance_applicability_rules_organization_id_matrix_id_fkey"
  FOREIGN KEY ("organization_id", "matrix_id") REFERENCES "process_assurance_applicability_matrices"("organization_id", "process_assurance_applicability_matrix_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- No lot, container, sample, exposure, or characterization tables in CS0.
