-- Harden the persisted G1 PASS boundary without rewriting the already-applied
-- CS0 release-lineage migration. Re-adding the CHECK revalidates existing rows.

ALTER TABLE "process_assurance_gate_evaluations"
    DROP CONSTRAINT "pa_evaluations_g1_pass_payload_well_formed";

CREATE OR REPLACE FUNCTION forgeops_pa_g1_pass_payload_is_well_formed(
    snapshot JSONB,
    result JSONB,
    gate_value TEXT,
    status_value TEXT
)
    RETURNS BOOLEAN
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
DECLARE
    required_domains TEXT[] := ARRAY[
        'SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY'
    ]::TEXT[];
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
       OR jsonb_typeof(snapshot -> 'isCandidate') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(snapshot -> 'isNewProduct') IS DISTINCT FROM 'boolean'
       OR (
          snapshot -> 'isNewProduct' = 'true'::jsonb
          AND snapshot -> 'isCandidate' IS DISTINCT FROM 'true'::jsonb
       )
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

    IF snapshot -> 'isCandidate' = 'true'::jsonb THEN
        required_domains := required_domains || ARRAY[
            'MORPHOLOGY', 'DENSITY_FLOW',
            'INTERSTITIAL_SURFACE_MOISTURE', 'PACKAGING'
        ]::TEXT[];
    END IF;

    IF snapshot -> 'isNewProduct' = 'true'::jsonb THEN
        required_domains := required_domains || ARRAY[
            'MANUFACTURING_ROUTE', 'INTERNAL_STATE', 'PHASES'
        ]::TEXT[];
    END IF;

    IF EXISTS (
        SELECT 1
          FROM unnest(required_domains) AS required_domain(domain_name)
         WHERE NOT EXISTS (
             SELECT 1
               FROM jsonb_array_elements(snapshot -> 'evidence') AS evidence
              WHERE evidence ->> 'domain' = required_domain.domain_name
         )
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
            OR COALESCE(evidence ->> 'evidenceType', '')
               NOT IN ('MEASURED', 'HUMAN_APPROVED')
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
