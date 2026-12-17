-- Search state and documents are derived tenant-owned data.  Let the
-- organization cleanup path remove them atomically with the tenant.
ALTER TABLE "search_documents"
    DROP CONSTRAINT "search_documents_index_state_tenant_fkey",
    DROP CONSTRAINT "search_documents_organization_id_fkey";

ALTER TABLE "search_index_states"
    DROP CONSTRAINT "search_index_states_organization_id_fkey";

ALTER TABLE "search_index_states"
    ADD CONSTRAINT "search_index_states_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "search_documents"
    ADD CONSTRAINT "search_documents_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "search_documents"
    ADD CONSTRAINT "search_documents_index_state_tenant_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "search_index_states"("organization_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
