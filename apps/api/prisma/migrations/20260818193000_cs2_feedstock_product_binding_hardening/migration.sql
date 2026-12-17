-- Purpose: Binds every feedstock lot to a product from the same project and pilot.
--
--
--
-- Spec Reference: CS-DES-SPEC-001 Rev 1.0; ForgeOps Cold Spray Process Assurance Pack Implementation Plan Rev 2.1, CS2

-- A product id is organization-scoped, but that alone is not sufficient to
-- prove that a lot belongs to the requested project and pilot. The composite
-- key below supplies the referenced target for the composite foreign key.
CREATE UNIQUE INDEX "feedstock_products_org_project_pilot_id_key"
  ON "feedstock_products" ("organization_id", "project_id", "pilot_id", "feedstock_product_id");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "feedstock_lots" AS lot
    JOIN "feedstock_products" AS product
      ON product."organization_id" = lot."organization_id"
     AND product."feedstock_product_id" = lot."product_id"
    WHERE lot."project_id" <> product."project_id"
       OR lot."pilot_id" <> product."pilot_id"
  ) THEN
    RAISE EXCEPTION
      'Cannot bind feedstock lots: existing lot/product project or pilot mismatch must be remediated first';
  END IF;
END
$$;

ALTER TABLE "feedstock_lots"
  DROP CONSTRAINT IF EXISTS "feedstock_lots_org_product_fkey";

ALTER TABLE "feedstock_lots"
  ADD CONSTRAINT "feedstock_lots_org_product_fkey"
  FOREIGN KEY ("organization_id", "project_id", "pilot_id", "product_id")
  REFERENCES "feedstock_products"(
    "organization_id", "project_id", "pilot_id", "feedstock_product_id"
  )
  ON DELETE RESTRICT;
