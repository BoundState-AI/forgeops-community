-- T1 follow-up: `locator_page` is exposed as a positive PostgreSQL INTEGER in
-- the shared contract. The original applied migration cannot be rewritten, so
-- enforce the same invariant here for direct writers and repair scripts.
ALTER TABLE "source_requirements"
    ADD CONSTRAINT "source_requirements_locator_page_positive" CHECK (
        locator_page IS NULL OR locator_page > 0
    );
