-- CreateEnum
CREATE TYPE "DocumentRevisionState" AS ENUM ('DRAFT', 'UNDER_REVIEW', 'APPROVED', 'RELEASED', 'OBSOLETE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DocumentLinkKind" AS ENUM ('TRACKING', 'PINNED');

-- DropIndex
DROP INDEX "work_items_normalized_title_trgm_idx";

-- CreateTable
CREATE TABLE "documents" (
    "document_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_number" VARCHAR(120) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "source_system" VARCHAR(200),
    "freshness_service_level" VARCHAR(200),
    "maximum_staleness_seconds" INTEGER,
    "last_synchronized_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("document_id")
);

-- CreateTable
CREATE TABLE "document_revisions" (
    "document_revision_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "revision_label" VARCHAR(60) NOT NULL,
    "state" "DocumentRevisionState" NOT NULL DEFAULT 'DRAFT',
    "content_hash_algorithm" VARCHAR(20) NOT NULL,
    "content_hash_digest" VARCHAR(64) NOT NULL,
    "external_reference" VARCHAR(500),
    "authored_by_person_id" UUID NOT NULL,
    "released_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "document_revisions_pkey" PRIMARY KEY ("document_revision_id")
);

-- CreateTable
CREATE TABLE "work_item_documents" (
    "work_item_document_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "link_kind" "DocumentLinkKind" NOT NULL,
    "pinned_revision_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_item_documents_pkey" PRIMARY KEY ("work_item_document_id")
);

-- CreateIndex
CREATE INDEX "documents_organization_id_idx" ON "documents"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "documents_organization_id_document_number_key" ON "documents"("organization_id", "document_number");

-- CreateIndex
CREATE INDEX "document_revisions_organization_id_document_id_state_idx" ON "document_revisions"("organization_id", "document_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "document_revisions_organization_id_document_id_revision_lab_key" ON "document_revisions"("organization_id", "document_id", "revision_label");

-- CreateIndex
CREATE INDEX "work_item_documents_organization_id_document_id_idx" ON "work_item_documents"("organization_id", "document_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_item_documents_organization_id_work_item_id_document_i_key" ON "work_item_documents"("organization_id", "work_item_id", "document_id");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("document_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_authored_by_person_id_fkey" FOREIGN KEY ("authored_by_person_id") REFERENCES "people"("person_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_documents" ADD CONSTRAINT "work_item_documents_work_item_id_fkey" FOREIGN KEY ("work_item_id") REFERENCES "work_items"("work_item_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_documents" ADD CONSTRAINT "work_item_documents_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("document_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_item_documents" ADD CONSTRAINT "work_item_documents_pinned_revision_id_fkey" FOREIGN KEY ("pinned_revision_id") REFERENCES "document_revisions"("document_revision_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- §6.10 / §13: a released revision's content is immutable.
--
-- Enforced here and not only in the service, because the Done-when says
-- mutation must be impossible "through ANY API path". A service guard proves
-- one caller behaves; it says nothing about a migration, a repair script, an
-- admin console or a future service that forgets. The seed reached round the
-- work service for weeks (D-0030), which is the same shape of gap.
--
-- Content only. The lifecycle continues after release — a released revision
-- still becomes obsolete when superseded and is eventually archived — so state,
-- version and the timestamps stay writable. Freezing the whole row would make
-- superseding impossible and force it to become an edit, which is precisely
-- what immutability exists to prevent.
CREATE FUNCTION forgeops_document_revision_content_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.state IN ('RELEASED', 'OBSOLETE', 'ARCHIVED') THEN
        IF NEW.content_hash_digest IS DISTINCT FROM OLD.content_hash_digest
            OR NEW.content_hash_algorithm IS DISTINCT FROM OLD.content_hash_algorithm
            OR NEW.revision_label IS DISTINCT FROM OLD.revision_label
            OR NEW.external_reference IS DISTINCT FROM OLD.external_reference
            OR NEW.document_id IS DISTINCT FROM OLD.document_id
            OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
            OR NEW.authored_by_person_id IS DISTINCT FROM OLD.authored_by_person_id
        THEN
            RAISE EXCEPTION
                'DocumentRevision % is % and its content is immutable', OLD.document_revision_id, OLD.state;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER document_revisions_content_immutable
    BEFORE UPDATE ON "document_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_revision_content_immutable();

-- A released revision is never deleted. Superseding withdraws it; it does not
-- remove the record that something was once governing.
CREATE FUNCTION forgeops_document_revision_no_released_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.state IN ('RELEASED', 'OBSOLETE', 'ARCHIVED') THEN
        RAISE EXCEPTION
            'DocumentRevision % is % and cannot be deleted', OLD.document_revision_id, OLD.state;
    END IF;

    RETURN OLD;
END;
$$;

CREATE TRIGGER document_revisions_no_released_delete
    BEFORE DELETE ON "document_revisions"
    FOR EACH ROW EXECUTE FUNCTION forgeops_document_revision_no_released_delete();

-- §24.0 freshness contract: all four fields or none. A TTL with no source, or a
-- source with no TTL, cannot be evaluated — and a half-configured projection
-- would silently evaluate as CURRENT, which is the outcome §13 forbids.
ALTER TABLE "documents"
    ADD CONSTRAINT "documents_projection_contract_complete" CHECK (
        (source_system IS NULL
            AND freshness_service_level IS NULL
            AND maximum_staleness_seconds IS NULL
            AND last_synchronized_at IS NULL)
        OR (source_system IS NOT NULL
            AND freshness_service_level IS NOT NULL
            AND maximum_staleness_seconds IS NOT NULL
            AND last_synchronized_at IS NOT NULL)
    );

ALTER TABLE "documents"
    ADD CONSTRAINT "documents_staleness_positive" CHECK (
        maximum_staleness_seconds IS NULL OR maximum_staleness_seconds > 0
    );

-- A pinned link carries a revision; a tracking link must not. A tracking link
-- holding one would silently stop tracking.
ALTER TABLE "work_item_documents"
    ADD CONSTRAINT "work_item_documents_pin_matches_kind" CHECK (
        (link_kind = 'PINNED' AND pinned_revision_id IS NOT NULL)
        OR (link_kind = 'TRACKING' AND pinned_revision_id IS NULL)
    );
