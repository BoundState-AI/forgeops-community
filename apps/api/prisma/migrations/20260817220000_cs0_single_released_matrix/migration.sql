-- CS0 release lineage hardening: a pilot has exactly one current released
-- applicability matrix, and every persisted evaluation retains a database
-- foreign key to the immutable matrix revision it cites.

WITH released_versions AS (
    SELECT
        "process_assurance_applicability_matrix_id" AS matrix_id,
        ROW_NUMBER() OVER (
            PARTITION BY "organization_id", "pilot_id"
            ORDER BY "version" DESC, "published_at" DESC NULLS LAST,
                     "created_at" DESC,
                     "process_assurance_applicability_matrix_id" DESC
        ) AS release_rank
    FROM "process_assurance_applicability_matrices"
    WHERE "state" = 'RELEASED'
)
UPDATE "process_assurance_applicability_matrices" AS matrix
   SET "state" = 'SUPERSEDED'
  FROM released_versions
 WHERE matrix."process_assurance_applicability_matrix_id" = released_versions.matrix_id
   AND released_versions.release_rank > 1;

CREATE UNIQUE INDEX "pa_matrices_one_released_per_pilot_key"
    ON "process_assurance_applicability_matrices" ("organization_id", "pilot_id")
    WHERE "state" = 'RELEASED';

CREATE FUNCTION forgeops_pa_g1_pass_payload_is_well_formed(
    snapshot JSONB,
    result JSONB,
    gate_value TEXT,
    status_value TEXT
)
    RETURNS BOOLEAN
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
BEGIN
    IF gate_value <> 'G1' OR status_value NOT IN ('PASS', 'PASS_WITH_CONSTRAINT') THEN
        RETURN TRUE;
    END IF;

    IF jsonb_typeof(snapshot) IS DISTINCT FROM 'object'
       OR snapshot ->> 'gate' IS DISTINCT FROM 'G1'
       OR snapshot ->> 'targetMaterialIdentityKey' IS NULL
       OR snapshot ->> 'targetMaterialIdentityKey'
          IS DISTINCT FROM snapshot ->> 'evidenceMaterialIdentityKey'
       OR COALESCE(snapshot ->> 'criticality', '')
          NOT IN ('DEVELOPMENT', 'PRODUCTION_INTENT')
       OR COALESCE(snapshot ->> 'dataClassification', '')
          NOT IN ('SYNTHETIC', 'APPROVED_NON_CONTROLLED')
       OR NULLIF(BTRIM(snapshot ->> 'intendedEvidenceUse'), '') IS NULL
       OR jsonb_typeof(snapshot -> 'supplierManufacturingChange') IS DISTINCT FROM 'object'
       OR jsonb_typeof(snapshot -> 'supplierManufacturingChange' -> 'supplierChanged')
          IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(
              snapshot -> 'supplierManufacturingChange' -> 'manufacturingRouteChanged'
          ) IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(snapshot -> 'invokedRequirements') IS DISTINCT FROM 'array'
       OR jsonb_array_length(snapshot -> 'invokedRequirements') = 0
       OR jsonb_typeof(snapshot -> 'evidence') IS DISTINCT FROM 'array'
       OR jsonb_array_length(snapshot -> 'evidence') = 0
       OR jsonb_typeof(result) IS DISTINCT FROM 'object'
       OR result ->> 'gate' IS DISTINCT FROM 'G1'
       OR result ->> 'status' IS DISTINCT FROM status_value
       OR result ->> 'productionReleaseState' IS DISTINCT FROM 'NOT_AUTHORIZED'
       OR jsonb_typeof(result -> 'ruleIds') IS DISTINCT FROM 'array'
       OR jsonb_array_length(result -> 'ruleIds') = 0
       OR jsonb_typeof(result -> 'gaps') IS DISTINCT FROM 'array'
       OR jsonb_array_length(result -> 'gaps') <> 0 THEN
        RETURN FALSE;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(snapshot -> 'invokedRequirements') AS requirement
         WHERE jsonb_typeof(requirement) IS DISTINCT FROM 'object'
            OR NULLIF(BTRIM(requirement ->> 'id'), '') IS NULL
            OR NULLIF(BTRIM(requirement ->> 'revision'), '') IS NULL
    ) THEN
        RETURN FALSE;
    END IF;

    RETURN NOT EXISTS (
        SELECT 1
          FROM jsonb_array_elements(snapshot -> 'evidence') AS evidence
         WHERE jsonb_typeof(evidence) IS DISTINCT FROM 'object'
            OR COALESCE(evidence ->> 'domain', '') NOT IN (
                'SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY',
                'MANUFACTURING_ROUTE', 'MORPHOLOGY', 'DENSITY_FLOW',
                'INTERNAL_STATE', 'PHASES', 'INTERSTITIAL_SURFACE_MOISTURE',
                'PACKAGING'
            )
            OR COALESCE(evidence ->> 'evidenceType', '') NOT IN (
                'MEASURED', 'SUPPLIER_DECLARED', 'LITERATURE', 'MODELED',
                'HUMAN_APPROVED'
            )
            OR COALESCE(evidence ->> 'pinKind', '') NOT IN (
                'PUBLIC_MATERIAL', 'PUBLIC_SPEC', 'SYNTHETIC_IDENTITY', 'POLICY'
            )
            OR evidence ->> 'validity' IS DISTINCT FROM 'VERIFIED'
            OR evidence ->> 'dataClassification'
               IS DISTINCT FROM snapshot ->> 'dataClassification'
            OR evidence ->> 'materialIdentityKey'
               IS DISTINCT FROM snapshot ->> 'targetMaterialIdentityKey'
            OR NULLIF(BTRIM(evidence ->> 'methodId'), '') IS NULL
            OR NULLIF(BTRIM(evidence ->> 'instrumentId'), '') IS NULL
            OR NULLIF(BTRIM(evidence ->> 'laboratoryId'), '') IS NULL
            OR COALESCE(evidence ->> 'rawAssetSha256', '') !~ '^[0-9a-f]{64}$'
            OR COALESCE(evidence ->> 'reviewerPersonId', '')
               !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            OR evidence -> 'realWorldAuthority' IS DISTINCT FROM 'false'::jsonb
    );
END;
$$;

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_g1_pass_payload_well_formed"
    CHECK (
        forgeops_pa_g1_pass_payload_is_well_formed(
            "snapshot", "result", "gate", "status"
        )
    );

ALTER TABLE "process_assurance_gate_evaluations"
    ADD CONSTRAINT "pa_evaluations_org_matrix_fkey"
    FOREIGN KEY ("organization_id", "matrix_id")
    REFERENCES "process_assurance_applicability_matrices" (
        "organization_id", "process_assurance_applicability_matrix_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;
