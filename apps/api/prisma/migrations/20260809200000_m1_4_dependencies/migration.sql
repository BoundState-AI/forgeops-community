-- M1.4 typed work-item dependencies.
CREATE TYPE "work_dependency_type" AS ENUM (
    'FINISH_TO_START',
    'APPROVAL',
    'EVIDENCE',
    'EXTERNAL'
);

ALTER TABLE "work_item_transitions"
    ADD COLUMN "cancellation_reference_work_item_id" UUID;

CREATE TABLE "work_dependencies" (
    "work_dependency_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "predecessor_work_item_id" UUID NOT NULL,
    "successor_work_item_id" UUID NOT NULL,
    "type" "work_dependency_type" NOT NULL,
    "rationale" VARCHAR(2000),
    "external_reference" VARCHAR(200),
    "created_by_person_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_dependencies_pkey" PRIMARY KEY ("work_dependency_id"),
    CONSTRAINT "work_dependencies_not_self_check" CHECK (
        "predecessor_work_item_id" <> "successor_work_item_id"
    ),
    CONSTRAINT "work_dependencies_external_reference_check" CHECK (
        "type" = 'EXTERNAL' OR "external_reference" IS NULL
    ),
    CONSTRAINT "work_dependencies_text_fields_nonblank" CHECK (
        ("rationale" IS NULL OR btrim("rationale") <> '')
        AND ("external_reference" IS NULL OR btrim("external_reference") <> '')
    )
);

CREATE UNIQUE INDEX "work_dependencies_organization_id_work_dependency_id_key"
    ON "work_dependencies" ("organization_id", "work_dependency_id");

CREATE UNIQUE INDEX "work_dependencies_unique_edge"
    ON "work_dependencies" (
        "organization_id",
        "predecessor_work_item_id",
        "successor_work_item_id",
        "type"
    );

CREATE INDEX "work_dependencies_successor_idx"
    ON "work_dependencies" ("organization_id", "successor_work_item_id");

CREATE INDEX "work_dependencies_predecessor_idx"
    ON "work_dependencies" ("organization_id", "predecessor_work_item_id");

ALTER TABLE "work_dependencies"
    ADD CONSTRAINT "work_dependencies_organization_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_dependencies"
    ADD CONSTRAINT "work_dependencies_predecessor_fkey"
    FOREIGN KEY ("organization_id", "predecessor_work_item_id")
    REFERENCES "work_items"("organization_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_dependencies"
    ADD CONSTRAINT "work_dependencies_successor_fkey"
    FOREIGN KEY ("organization_id", "successor_work_item_id")
    REFERENCES "work_items"("organization_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_dependencies"
    ADD CONSTRAINT "work_dependencies_creator_fkey"
    FOREIGN KEY ("organization_id", "created_by_person_id")
    REFERENCES "people"("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_item_transitions"
    ADD CONSTRAINT "work_item_transitions_cancellation_reference_fkey"
    FOREIGN KEY ("organization_id", "cancellation_reference_work_item_id")
    REFERENCES "work_items"("organization_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
