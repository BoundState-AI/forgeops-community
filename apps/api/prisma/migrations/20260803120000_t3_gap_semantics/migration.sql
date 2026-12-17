-- T3: administrable tailoring semantics, durable gaps, assessment-bound
-- evidence, and typed closure-action links.
--
-- This migration deliberately leaves prior T2 evidence summaries readable:
-- they have no trustworthy assessment or artifact identity to backfill. New
-- inserts are stricter and must carry both anchors.

CREATE TYPE "GapState" AS ENUM ('OPEN', 'CLOSED', 'SUPERSEDED');
CREATE TYPE "GapWorkItemLinkType" AS ENUM ('CLOSURE_ACTION');

ALTER TABLE "tailoring_codes"
    ADD COLUMN "requires_rationale" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "requires_evidence" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "counts_as_gap" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "requires_external_acceptance" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "is_terminal" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "tailoring_codes_gap_requires_rationale" CHECK (
        NOT "counts_as_gap" OR "requires_rationale"
    ),
    ADD CONSTRAINT "tailoring_codes_external_acceptance_requires_gap" CHECK (
        NOT "requires_external_acceptance" OR "counts_as_gap"
    );

-- The T1/T2 checks can see only assessment/proposal columns. T3's rule is
-- code-definition data, so retaining them would silently impose the wrong
-- rule after `requires_rationale` exists.
ALTER TABLE "tailoring_assessments"
    DROP CONSTRAINT "tailoring_assessments_judgement_has_rationale";
ALTER TABLE "assistant_proposals"
    DROP CONSTRAINT "assistant_proposals_judgement_has_rationale";

-- A self-reference satisfies a same-cell foreign key but does not describe a
-- historical transition. Keep that impossible at the row boundary.
ALTER TABLE "tailoring_assessments"
    ADD CONSTRAINT "tailoring_assessments_not_self_superseding" CHECK (
        "supersedes_assessment_id" IS NULL
        OR "supersedes_assessment_id" <> "tailoring_assessment_id"
    );

ALTER TABLE "tailoring_evidence_links"
    ADD COLUMN "tailoring_assessment_id" UUID,
    ADD COLUMN "artifact_document_revision_id" UUID;
CREATE INDEX "tailoring_evidence_links_organization_id_tailoring_assessment_id_idx"
    ON "tailoring_evidence_links" ("organization_id", "tailoring_assessment_id");

ALTER TABLE "tailoring_evidence_links"
    ADD CONSTRAINT "tailoring_evidence_links_assessment_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id"
    ) REFERENCES "tailoring_assessments" (
        "organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tailoring_evidence_links"
    ADD CONSTRAINT "tailoring_evidence_links_artifact_revision_id_fkey"
    FOREIGN KEY ("organization_id", "artifact_document_revision_id")
    REFERENCES "document_revisions" ("organization_id", "document_revision_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- A same-project key is needed before a closure action can be constrained to
-- the same project as its gap rather than merely to the same tenant.
CREATE UNIQUE INDEX "work_items_org_project_work_item_key"
    ON "work_items" ("organization_id", "project_id", "work_item_id");

CREATE TABLE "gaps" (
    "gap_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "source_requirement_id" UUID NOT NULL,
    "tailoring_assessment_id" UUID NOT NULL,
    "condition" TEXT NOT NULL,
    "requires_external_acceptance" BOOLEAN NOT NULL DEFAULT false,
    "state" "GapState" NOT NULL DEFAULT 'OPEN',
    "supersedes_gap_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "closed_by_person_id" UUID,
    "closure_rationale" TEXT,
    "external_acceptance_reference" VARCHAR(500),
    "external_accepted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gaps_pkey" PRIMARY KEY ("gap_id"),
    CONSTRAINT "gaps_condition_nonempty" CHECK (btrim("condition") <> ''),
    CONSTRAINT "gaps_not_self_superseding" CHECK (
        "supersedes_gap_id" IS NULL OR "supersedes_gap_id" <> "gap_id"
    ),
    CONSTRAINT "gaps_state_shape" CHECK (
        (
            "state" = 'OPEN'
            AND "superseded_at" IS NULL
            AND "closed_at" IS NULL
            AND "closed_by_person_id" IS NULL
            AND "closure_rationale" IS NULL
            AND "external_acceptance_reference" IS NULL
            AND "external_accepted_at" IS NULL
        )
        OR (
            "state" = 'SUPERSEDED'
            AND "superseded_at" IS NOT NULL
            AND "closed_at" IS NULL
            AND "closed_by_person_id" IS NULL
            AND "closure_rationale" IS NULL
            AND "external_acceptance_reference" IS NULL
            AND "external_accepted_at" IS NULL
        )
        OR (
            "state" = 'CLOSED'
            AND "superseded_at" IS NULL
            AND "closed_at" IS NOT NULL
            AND "closed_by_person_id" IS NOT NULL
            AND "closure_rationale" IS NOT NULL
            AND btrim("closure_rationale") <> ''
        )
    )
);

CREATE TABLE "gap_work_items" (
    "gap_work_item_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "gap_id" UUID NOT NULL,
    "work_item_id" UUID NOT NULL,
    "link_type" "GapWorkItemLinkType" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gap_work_items_pkey" PRIMARY KEY ("gap_work_item_id")
);

CREATE UNIQUE INDEX "gaps_organization_id_gap_id_key"
    ON "gaps" ("organization_id", "gap_id");
CREATE UNIQUE INDEX "gaps_organization_id_tailoring_assessment_id_key"
    ON "gaps" ("organization_id", "tailoring_assessment_id");
-- A superseded gap can have one durable successor. Nullable roots remain
-- legal; a non-null predecessor may not branch.
CREATE UNIQUE INDEX "gaps_organization_id_supersedes_gap_id_key"
    ON "gaps" ("organization_id", "supersedes_gap_id");
-- One decision can be superseded once. The existing partial current-row index
-- prevents parallel current rows; this key also prevents a raw writer from
-- forking history by retiring the current decision while naming an older
-- ancestor as a new successor's predecessor.
CREATE UNIQUE INDEX "tailoring_assessments_organization_id_supersedes_assessment_id_key"
    ON "tailoring_assessments" ("organization_id", "supersedes_assessment_id");
CREATE UNIQUE INDEX "gaps_org_project_gap_key"
    ON "gaps" ("organization_id", "project_id", "gap_id");
CREATE UNIQUE INDEX "gaps_org_project_requirement_gap_key"
    ON "gaps" ("organization_id", "project_id", "source_requirement_id", "gap_id");
CREATE INDEX "gaps_organization_id_project_id_source_requirement_id_state_idx"
    ON "gaps" ("organization_id", "project_id", "source_requirement_id", "state");

CREATE UNIQUE INDEX "gap_work_items_organization_id_gap_id_work_item_id_link_type_key"
    ON "gap_work_items" ("organization_id", "gap_id", "work_item_id", "link_type");
CREATE UNIQUE INDEX "gap_work_items_organization_id_gap_work_item_id_key"
    ON "gap_work_items" ("organization_id", "gap_work_item_id");
CREATE INDEX "gap_work_items_organization_id_project_id_work_item_id_idx"
    ON "gap_work_items" ("organization_id", "project_id", "work_item_id");

ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_project_id_fkey"
    FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "project_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_assessment_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id"
    ) REFERENCES "tailoring_assessments" (
        "organization_id", "project_id", "source_requirement_id", "tailoring_assessment_id"
    ) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_closed_by_person_id_fkey"
    FOREIGN KEY ("organization_id", "closed_by_person_id") REFERENCES "people" ("organization_id", "person_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gaps"
    ADD CONSTRAINT "gaps_supersedes_gap_id_fkey"
    FOREIGN KEY (
        "organization_id", "project_id", "source_requirement_id", "supersedes_gap_id"
    ) REFERENCES "gaps" (
        "organization_id", "project_id", "source_requirement_id", "gap_id"
    )
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "gap_work_items"
    ADD CONSTRAINT "gap_work_items_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations" ("organization_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gap_work_items"
    ADD CONSTRAINT "gap_work_items_gap_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "gap_id")
    REFERENCES "gaps" ("organization_id", "project_id", "gap_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gap_work_items"
    ADD CONSTRAINT "gap_work_items_work_item_id_fkey"
    FOREIGN KEY ("organization_id", "project_id", "work_item_id")
    REFERENCES "work_items" ("organization_id", "project_id", "work_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Schemes are versioned configuration. Only the active flag may move; name
-- and description are input to immutable assistant snapshots and must not be
-- silently rewritten.
CREATE FUNCTION forgeops_tailoring_scheme_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Tailoring schemes are immutable and cannot be deleted';
    END IF;

    IF (to_jsonb(OLD) - 'is_active') IS DISTINCT FROM (to_jsonb(NEW) - 'is_active') THEN
        RAISE EXCEPTION 'Tailoring scheme definitions are immutable; create a successor scheme instead';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_schemes_immutable
    BEFORE UPDATE OR DELETE ON "tailoring_schemes"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_scheme_immutable();

-- `requires_rationale` is a code-definition lookup, so this must be a
-- tenant-scoped trigger rather than a same-row CHECK.
CREATE FUNCTION forgeops_tailoring_assessment_code_semantics() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    code_requires_rationale BOOLEAN;
    scheme_is_active BOOLEAN;
BEGIN
    IF NEW."applicability" = 'NOT_APPLICABLE'
        AND COALESCE(btrim(NEW."rationale"), '') = '' THEN
        RAISE EXCEPTION 'A not-applicable tailoring assessment requires a rationale';
    END IF;

    -- A manual write can deliberately have no code, but a non-null scheme is
    -- still a claim to use that vocabulary. Resolve the scheme before the
    -- code-specific early return so a retired scheme cannot be attached to a
    -- new code-free human assessment.
    IF NEW."tailoring_scheme_id" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT scheme."is_active"
      INTO scheme_is_active
      FROM "tailoring_schemes" scheme
     WHERE scheme."organization_id" = NEW."organization_id"
       AND scheme."project_id" = NEW."project_id"
       AND scheme."tailoring_scheme_id" = NEW."tailoring_scheme_id";

    -- The tenant-carrying foreign key reports an undefined scheme. This trigger
    -- owns semantics only and must not disguise that independent invariant.
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    -- A newly-written manual assessment normally uses the active project
    -- vocabulary. The one deliberate exception preserves a current
    -- assessment's exact historical pair when it is superseded: the service
    -- retires that row and gives the successor the same timestamp. Assistant
    -- dispositions are bound to their immutable run/proposal snapshot and are
    -- governed by their separate deferred integrity trigger.
    IF NOT scheme_is_active
        AND NEW."assistant_run_id" IS NULL
        AND NOT EXISTS (
            SELECT 1
              FROM "tailoring_assessments" predecessor
             WHERE predecessor."organization_id" = NEW."organization_id"
               AND predecessor."project_id" = NEW."project_id"
               AND predecessor."source_requirement_id" = NEW."source_requirement_id"
               AND predecessor."tailoring_assessment_id" = NEW."supersedes_assessment_id"
               AND predecessor."tailoring_scheme_id" IS NOT DISTINCT FROM NEW."tailoring_scheme_id"
               AND predecessor."code" IS NOT DISTINCT FROM NEW."code"
               AND NEW."code" IS NOT NULL
               AND predecessor."superseded_at" = NEW."adjudicated_at"
        )
    THEN
        RAISE EXCEPTION 'A manual assessment must use the active tailoring scheme or retain its exact predecessor code';
    END IF;

    IF NEW."code" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT code."requires_rationale"
      INTO code_requires_rationale
      FROM "tailoring_codes" code
     WHERE code."organization_id" = NEW."organization_id"
       AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
       AND code."code_id" = NEW."code";

    -- The tenant-carrying foreign key reports an undefined code. This trigger
    -- owns semantics only and must not disguise that independent invariant.
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    IF code_requires_rationale AND COALESCE(btrim(NEW."rationale"), '') = '' THEN
        RAISE EXCEPTION 'The selected tailoring code requires a rationale';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_assessments_code_semantics
    BEFORE INSERT OR UPDATE OF "applicability", "tailoring_scheme_id", "code", "rationale"
    ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_code_semantics();

-- History is created by retiring a current assessment, never by manufacturing
-- an already-retired row. Apart from making the chain readable, this prevents
-- a raw writer from attaching an OPEN gap to an assessment that was never
-- current.
CREATE FUNCTION forgeops_tailoring_assessment_starts_current() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."superseded_at" IS NOT NULL THEN
        RAISE EXCEPTION 'A tailoring assessment must be created current and superseded only by a later assessment';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_assessments_start_current
    BEFORE INSERT ON "tailoring_assessments"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_starts_current();

-- The partial current-row key says there is only one current assessment. This
-- deferred graph rule says what replaces it: once a cell has history, its
-- current row must name the retired predecessor. Together with the unique
-- successor key, a raw writer cannot sever or fork a supersession chain.
CREATE FUNCTION forgeops_tailoring_assessment_successor_graph() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."superseded_at" IS NULL
        AND EXISTS (
            SELECT 1
              FROM "tailoring_assessments" predecessor
             WHERE predecessor."organization_id" = NEW."organization_id"
               AND predecessor."project_id" = NEW."project_id"
               AND predecessor."source_requirement_id" = NEW."source_requirement_id"
               AND predecessor."tailoring_assessment_id" <> NEW."tailoring_assessment_id"
               AND predecessor."superseded_at" IS NOT NULL
        )
        AND NEW."supersedes_assessment_id" IS NULL
    THEN
        RAISE EXCEPTION 'A successor tailoring assessment must name the retired assessment it replaces';
    END IF;

    IF NEW."supersedes_assessment_id" IS NOT NULL
        AND NOT EXISTS (
            SELECT 1
              FROM "tailoring_assessments" predecessor
             WHERE predecessor."organization_id" = NEW."organization_id"
               AND predecessor."project_id" = NEW."project_id"
               AND predecessor."source_requirement_id" = NEW."source_requirement_id"
               AND predecessor."tailoring_assessment_id" = NEW."supersedes_assessment_id"
               AND predecessor."superseded_at" IS NOT NULL
        )
    THEN
        RAISE EXCEPTION 'A successor tailoring assessment must reference a retired predecessor in its own matrix cell';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER tailoring_assessments_successor_graph
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_successor_graph();

-- Retiring the current assessment is half of a supersession, never a complete
-- state transition. This paired deferred guard lets the ordinary transaction
-- retire then insert, while refusing a raw update that would leave a cell with
-- no current human judgement.
CREATE FUNCTION forgeops_superseded_tailoring_assessment_requires_successor() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD."superseded_at" IS NULL
        AND NEW."superseded_at" IS NOT NULL
        AND NOT EXISTS (
            SELECT 1
              FROM "tailoring_assessments" successor
             WHERE successor."organization_id" = NEW."organization_id"
               AND successor."project_id" = NEW."project_id"
               AND successor."source_requirement_id" = NEW."source_requirement_id"
               AND successor."supersedes_assessment_id" = NEW."tailoring_assessment_id"
               AND successor."superseded_at" IS NULL
        )
    THEN
        RAISE EXCEPTION 'A superseded tailoring assessment requires a current successor in the same matrix cell';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER tailoring_assessments_superseded_requires_successor
    AFTER UPDATE OF "superseded_at" ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_superseded_tailoring_assessment_requires_successor();

CREATE FUNCTION forgeops_assistant_proposal_code_semantics() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    code_requires_rationale BOOLEAN;
BEGIN
    IF NEW."proposed_applicability" = 'NOT_APPLICABLE'
        AND COALESCE(btrim(NEW."proposed_rationale"), '') = '' THEN
        RAISE EXCEPTION 'A not-applicable tailoring proposal requires a rationale';
    END IF;

    IF NEW."proposed_tailoring_code_id" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT code."requires_rationale" INTO code_requires_rationale
      FROM "tailoring_codes" code
     WHERE code."organization_id" = NEW."organization_id"
       AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
       AND code."code_id" = NEW."proposed_tailoring_code_id";

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    IF code_requires_rationale AND COALESCE(btrim(NEW."proposed_rationale"), '') = '' THEN
        RAISE EXCEPTION 'The selected tailoring code requires a rationale';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assistant_proposals_code_semantics
    BEFORE INSERT ON "assistant_proposals"
    FOR EACH ROW EXECUTE FUNCTION forgeops_assistant_proposal_code_semantics();

-- Old T2 links remain immutable but cannot satisfy new evidence semantics. A
-- new link must cite a frozen artifact and the exact assessment it supports.
CREATE FUNCTION forgeops_tailoring_evidence_link_requires_anchor() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    artifact_state "DocumentRevisionState";
    artifact_released_at TIMESTAMPTZ;
BEGIN
    IF NEW."tailoring_assessment_id" IS NULL
        OR NEW."artifact_document_revision_id" IS NULL THEN
        RAISE EXCEPTION 'New tailoring evidence must identify both its assessment and frozen artifact revision';
    END IF;

    SELECT revision."state", revision."released_at"
      INTO artifact_state, artifact_released_at
      FROM "document_revisions" revision
     WHERE revision."organization_id" = NEW."organization_id"
       AND revision."document_revision_id" = NEW."artifact_document_revision_id";

    -- ARCHIVED alone is not release provenance: a DRAFT may be archived without
    -- ever being released, and remains editable. Only a release timestamp
    -- proves that an archived artifact is durable evidence.
    IF NOT FOUND
        OR NOT (
            artifact_state IN ('RELEASED', 'OBSOLETE')
            OR (artifact_state = 'ARCHIVED' AND artifact_released_at IS NOT NULL)
        ) THEN
        RAISE EXCEPTION 'Tailoring evidence must cite a frozen document revision with release provenance';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER tailoring_evidence_links_requires_anchor
    BEFORE INSERT ON "tailoring_evidence_links"
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_evidence_link_requires_anchor();

-- Evidence references the assessment, so it is inserted after that row. A
-- deferred trigger sees the final transaction state and rejects direct writes
-- that try to commit an evidence-required assessment without its evidence.
CREATE FUNCTION forgeops_tailoring_assessment_requires_evidence() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    code_requires_evidence BOOLEAN;
BEGIN
    IF NEW."code" IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT code."requires_evidence" INTO code_requires_evidence
      FROM "tailoring_codes" code
     WHERE code."organization_id" = NEW."organization_id"
       AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
       AND code."code_id" = NEW."code";

    IF NOT FOUND OR NOT code_requires_evidence THEN
        RETURN NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "tailoring_evidence_links" evidence
         WHERE evidence."organization_id" = NEW."organization_id"
           AND evidence."project_id" = NEW."project_id"
           AND evidence."source_requirement_id" = NEW."source_requirement_id"
           AND evidence."tailoring_assessment_id" = NEW."tailoring_assessment_id"
           AND evidence."artifact_document_revision_id" IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'The selected tailoring code requires assessment-bound evidence';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER tailoring_assessments_requires_evidence
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_requires_evidence();

-- A gap's condition is the human assessment rationale. This makes a Gap a
-- durable consequence of a human decision, never a copy of model prose.
CREATE FUNCTION forgeops_gap_matches_assessment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    assessment_rationale TEXT;
    code_counts_as_gap BOOLEAN;
    code_requires_external_acceptance BOOLEAN;
    assessment_supersedes_id UUID;
    assessment_superseded_at TIMESTAMPTZ;
BEGIN
    -- Closing is a transition, never an initial write. Without this guard a
    -- raw INSERT could satisfy the row-shape CHECK and bypass the closure
    -- action and external-acceptance checks that run only on UPDATE.
    IF NEW."state" <> 'OPEN' THEN
        RAISE EXCEPTION 'A new gap must start OPEN and may close only through its transition guard';
    END IF;

    SELECT
        assessment."rationale",
        code."counts_as_gap",
        code."requires_external_acceptance",
        assessment."supersedes_assessment_id",
        assessment."superseded_at"
      INTO
        assessment_rationale,
        code_counts_as_gap,
        code_requires_external_acceptance,
        assessment_supersedes_id,
        assessment_superseded_at
      FROM "tailoring_assessments" assessment
      JOIN "tailoring_codes" code
        ON code."organization_id" = assessment."organization_id"
       AND code."tailoring_scheme_id" = assessment."tailoring_scheme_id"
       AND code."code_id" = assessment."code"
     WHERE assessment."organization_id" = NEW."organization_id"
       AND assessment."project_id" = NEW."project_id"
       AND assessment."source_requirement_id" = NEW."source_requirement_id"
       AND assessment."tailoring_assessment_id" = NEW."tailoring_assessment_id";

    IF NOT FOUND OR NOT code_counts_as_gap THEN
        RAISE EXCEPTION 'A gap must be caused by an assessment whose code counts as a gap';
    END IF;

    IF assessment_superseded_at IS NOT NULL THEN
        RAISE EXCEPTION 'A gap must be caused by a current tailoring assessment';
    END IF;

    IF NEW."condition" IS DISTINCT FROM assessment_rationale THEN
        RAISE EXCEPTION 'A gap condition must exactly record its human assessment rationale';
    END IF;

    IF NEW."requires_external_acceptance" IS DISTINCT FROM code_requires_external_acceptance THEN
        RAISE EXCEPTION 'A gap external-acceptance rule must match its selected tailoring code';
    END IF;

    -- If the assessment superseded an OPEN gap, the new gap must name it. The
    -- composite key is a first line of defence; these paired checks bind the
    -- durable history graph rather than accepting an arbitrary old same-cell
    -- gap, or silently dropping the predecessor relation altogether.
    IF NEW."supersedes_gap_id" IS NULL
        AND EXISTS (
            SELECT 1
              FROM "gaps" predecessor
             WHERE predecessor."organization_id" = NEW."organization_id"
               AND predecessor."project_id" = NEW."project_id"
               AND predecessor."source_requirement_id" = NEW."source_requirement_id"
               AND predecessor."tailoring_assessment_id" = assessment_supersedes_id
               AND predecessor."state" = 'SUPERSEDED'
        )
    THEN
        RAISE EXCEPTION 'A successor gap must retain the superseded gap from its predecessor assessment';
    END IF;

    IF NEW."supersedes_gap_id" IS NOT NULL
        AND NOT EXISTS (
            SELECT 1
              FROM "gaps" predecessor
             WHERE predecessor."organization_id" = NEW."organization_id"
               AND predecessor."project_id" = NEW."project_id"
               AND predecessor."source_requirement_id" = NEW."source_requirement_id"
               AND predecessor."gap_id" = NEW."supersedes_gap_id"
               AND predecessor."tailoring_assessment_id" = assessment_supersedes_id
               AND predecessor."state" = 'SUPERSEDED'
        )
    THEN
        RAISE EXCEPTION 'A successor gap must cite the superseded gap from its predecessor assessment';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER gaps_match_assessment
    BEFORE INSERT ON "gaps"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gap_matches_assessment();

-- A direct assessment insert cannot silently skip its Gap. Service paths add
-- both rows in their existing human-authorized transaction.
CREATE FUNCTION forgeops_tailoring_assessment_requires_gap() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    code_counts_as_gap BOOLEAN;
BEGIN
    IF NEW."code" IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT code."counts_as_gap" INTO code_counts_as_gap
      FROM "tailoring_codes" code
     WHERE code."organization_id" = NEW."organization_id"
       AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
       AND code."code_id" = NEW."code";

    IF NOT FOUND OR NOT code_counts_as_gap THEN
        RETURN NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "gaps" gap
         WHERE gap."organization_id" = NEW."organization_id"
           AND gap."tailoring_assessment_id" = NEW."tailoring_assessment_id"
    ) THEN
        RAISE EXCEPTION 'A gap-counting tailoring assessment requires a durable gap';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER tailoring_assessments_requires_gap
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_tailoring_assessment_requires_gap();

-- Retiring a human decision must retire its still-open consequence in the
-- same transaction. Deferral permits the ordinary write order (retire the
-- assessment, then its gap) without ever committing an orphaned open gap.
CREATE FUNCTION forgeops_superseded_assessment_requires_retired_gap() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW."superseded_at" IS NOT NULL
        AND EXISTS (
            SELECT 1
              FROM "gaps" gap
             WHERE gap."organization_id" = NEW."organization_id"
               AND gap."project_id" = NEW."project_id"
               AND gap."source_requirement_id" = NEW."source_requirement_id"
               AND gap."tailoring_assessment_id" = NEW."tailoring_assessment_id"
               AND gap."state" = 'OPEN'
        )
    THEN
        RAISE EXCEPTION 'A superseded tailoring assessment cannot retain an open gap';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER tailoring_assessments_superseded_gap_is_retired
    AFTER UPDATE OF "superseded_at" ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_superseded_assessment_requires_retired_gap();

-- This is deliberately separate from the update trigger above. New rows must
-- start current, but keeping the deferred guard on INSERT makes a later
-- lifecycle relaxation unable to recreate an OPEN gap on historical data.
CREATE CONSTRAINT TRIGGER tailoring_assessments_inserted_gap_is_current
    AFTER INSERT ON "tailoring_assessments"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_superseded_assessment_requires_retired_gap();

CREATE FUNCTION forgeops_gap_transition_is_valid() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD."state" <> 'OPEN' THEN
        RAISE EXCEPTION 'A closed or superseded gap is immutable';
    END IF;

    IF (to_jsonb(OLD) - ARRAY[
        'state', 'superseded_at', 'closed_at', 'closed_by_person_id',
        'closure_rationale', 'external_acceptance_reference', 'external_accepted_at'
    ]) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY[
        'state', 'superseded_at', 'closed_at', 'closed_by_person_id',
        'closure_rationale', 'external_acceptance_reference', 'external_accepted_at'
    ]) THEN
        RAISE EXCEPTION 'A gap may not be rewritten; record a successor assessment instead';
    END IF;

    IF NEW."state" = 'SUPERSEDED' THEN
        -- A gap can leave OPEN because the human assessment that caused it was
        -- retired. Merely writing a gap state must not hide an unresolved
        -- current assessment from the matrix.
        IF NOT EXISTS (
            SELECT 1
              FROM "tailoring_assessments" assessment
             WHERE assessment."organization_id" = NEW."organization_id"
               AND assessment."project_id" = NEW."project_id"
               AND assessment."source_requirement_id" = NEW."source_requirement_id"
               AND assessment."tailoring_assessment_id" = NEW."tailoring_assessment_id"
               AND assessment."superseded_at" IS NOT NULL
        ) THEN
            RAISE EXCEPTION 'A gap may be superseded only after its originating assessment is superseded';
        END IF;

        RETURN NEW;
    END IF;

    IF NEW."state" <> 'CLOSED' THEN
        RAISE EXCEPTION 'An open gap may only close or become superseded';
    END IF;

    IF NEW."requires_external_acceptance"
        AND (
            NEW."external_acceptance_reference" IS NULL
            OR btrim(NEW."external_acceptance_reference") = ''
            OR NEW."external_accepted_at" IS NULL
        ) THEN
        RAISE EXCEPTION 'This gap requires a durable external acceptance reference before closure';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM "gap_work_items" link
         WHERE link."organization_id" = NEW."organization_id"
           AND link."gap_id" = NEW."gap_id"
           AND link."link_type" = 'CLOSURE_ACTION'
    ) THEN
        RAISE EXCEPTION 'A gap requires at least one typed closure action before closure';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM "gap_work_items" link
          JOIN "work_items" work
            ON work."organization_id" = link."organization_id"
           AND work."project_id" = link."project_id"
           AND work."work_item_id" = link."work_item_id"
         WHERE link."organization_id" = NEW."organization_id"
           AND link."gap_id" = NEW."gap_id"
           AND link."link_type" = 'CLOSURE_ACTION'
           AND work."state" <> 'CLOSED'
    ) THEN
        RAISE EXCEPTION 'Every linked closure action must be closed before the gap can close';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER gaps_transition_is_valid
    BEFORE UPDATE ON "gaps"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gap_transition_is_valid();

-- A reassessment changes the meaning of an OPEN gap; it does not prove the
-- original closure actions succeeded. This deferred check sees both orders of
-- a same-transaction close/supersede pair and requires the open gap to become
-- SUPERSEDED instead. A gap closed in an earlier committed transaction remains
-- valid history when its originating assessment is later superseded.
CREATE FUNCTION forgeops_closed_gap_requires_current_assessment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD."state" = 'OPEN'
        AND NEW."state" = 'CLOSED'
        AND EXISTS (
            SELECT 1
              FROM "tailoring_assessments" assessment
             WHERE assessment."organization_id" = NEW."organization_id"
               AND assessment."project_id" = NEW."project_id"
               AND assessment."source_requirement_id" = NEW."source_requirement_id"
               AND assessment."tailoring_assessment_id" = NEW."tailoring_assessment_id"
               AND assessment."superseded_at" IS NOT NULL
        )
    THEN
        RAISE EXCEPTION 'An open gap whose assessment is superseded must become SUPERSEDED, not CLOSED';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER gaps_closed_origin_assessment_is_current
    AFTER UPDATE OF "state" ON "gaps"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION forgeops_closed_gap_requires_current_assessment();

CREATE FUNCTION forgeops_gap_immutable_record() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% is immutable and cannot be changed or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER gaps_no_delete
    BEFORE DELETE ON "gaps"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gap_immutable_record();
CREATE TRIGGER gap_work_items_immutable
    BEFORE UPDATE OR DELETE ON "gap_work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gap_immutable_record();

-- Closure actions describe an open condition. Once a gap has been closed or
-- superseded, its evidence of closure stays historical rather than accepting
-- a late link that would rewrite what the close decision meant.
CREATE FUNCTION forgeops_gap_work_item_requires_open_gap() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    gap_state "GapState";
BEGIN
    -- Lock the parent row while deciding whether a closure action may be
    -- linked. This serializes link-versus-close: a linker either commits
    -- before a closer validates all actions, or waits and then sees CLOSED.
    SELECT gap."state" INTO gap_state
      FROM "gaps" gap
      WHERE gap."organization_id" = NEW."organization_id"
        AND gap."project_id" = NEW."project_id"
        AND gap."gap_id" = NEW."gap_id"
      FOR UPDATE;

    IF NOT FOUND OR gap_state <> 'OPEN' THEN
        RAISE EXCEPTION 'Closure actions may be linked only to an open gap';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER gap_work_items_require_open_gap
    BEFORE INSERT ON "gap_work_items"
    FOR EACH ROW EXECUTE FUNCTION forgeops_gap_work_item_requires_open_gap();

CREATE TRIGGER gaps_no_truncate
    BEFORE TRUNCATE ON "gaps"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();
CREATE TRIGGER gap_work_items_no_truncate
    BEFORE TRUNCATE ON "gap_work_items"
    FOR EACH STATEMENT EXECUTE FUNCTION forgeops_tailoring_no_truncate();

-- T2 already reconstructs every AssistantRun context in the database. Keep
-- that invariant while extending the scheme snapshot with code semantics and
-- accepting only assessment-bound, artifact-backed evidence in a new run.
CREATE OR REPLACE FUNCTION forgeops_assistant_run_input_matches_source() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    source_row "source_requirements"%ROWTYPE;
    source_snapshot JSONB;
    scheme_row "tailoring_schemes"%ROWTYPE;
    scheme_snapshot JSONB;
    scope_claims_snapshot JSONB;
    evidence_summaries_snapshot JSONB;
    assessment_row "tailoring_assessments"%ROWTYPE;
    assessment_snapshot JSONB;
BEGIN
    IF forgeops_assistant_contains_transport_secret(
        (NEW."input_snapshot" - 'requirement' - 'currentAssessment')::text
    ) THEN
        RAISE EXCEPTION 'AssistantRun input snapshot must not persist credentials or presigned URLs';
    END IF;

    SELECT * INTO source_row
      FROM "source_requirements"
     WHERE "organization_id" = NEW."organization_id"
       AND "requirement_set_id" = NEW."requirement_set_id"
       AND "source_requirement_id" = NEW."source_requirement_id";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'AssistantRun source requirement is unavailable in its stated tenant and set';
    END IF;

    source_snapshot := jsonb_build_object(
        'id', source_row."source_requirement_id"::text,
        'organizationId', source_row."organization_id"::text,
        'documentRevisionId', source_row."document_revision_id"::text,
        'sourceTag', source_row."source_tag",
        'verbatimText', source_row."verbatim_text",
        'sourceModality', source_row."source_modality",
        'locator', jsonb_build_object(
            'page', source_row."locator_page",
            'section', source_row."locator_section",
            'additional', source_row."locator_additional"
        ),
        'parentId', source_row."parent_source_requirement_id"::text,
        'ordinal', source_row."ordinal",
        'provenance', source_row."provenance"::text,
        'createdAt', to_char(
            date_trunc('milliseconds', source_row."created_at" AT TIME ZONE 'UTC'),
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        )
    );

    IF NEW."input_snapshot" #>> '{organizationId}' IS DISTINCT FROM NEW."organization_id"::text
        OR NEW."input_snapshot" #>> '{programId}' IS DISTINCT FROM NEW."program_id"::text
        OR NEW."input_snapshot" #>> '{projectId}' IS DISTINCT FROM NEW."project_id"::text
        OR NEW."input_snapshot" #>> '{requirementSetId}' IS DISTINCT FROM NEW."requirement_set_id"::text
        OR NEW."input_snapshot" #>> '{sourceRequirementId}' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" #>> '{requirement,id}' IS DISTINCT FROM NEW."source_requirement_id"::text
        OR NEW."input_snapshot" #>> '{tailoringScheme,id}' IS DISTINCT FROM NEW."tailoring_scheme_id"::text
        OR NEW."input_snapshot" #>> '{currentAssessment,id}' IS DISTINCT FROM NEW."input_assessment_id"::text
    THEN
        RAISE EXCEPTION 'AssistantRun input snapshot identity does not match its persisted references';
    END IF;

    IF NEW."input_snapshot" -> 'requirement' IS DISTINCT FROM source_snapshot THEN
        RAISE EXCEPTION 'AssistantRun requirement snapshot must exactly match immutable SourceRequirement %', NEW."source_requirement_id";
    END IF;

    SELECT * INTO scheme_row
      FROM "tailoring_schemes"
     WHERE "organization_id" = NEW."organization_id"
       AND "project_id" = NEW."project_id"
       AND "tailoring_scheme_id" = NEW."tailoring_scheme_id";

    IF NOT FOUND OR NOT scheme_row."is_active" THEN
        RAISE EXCEPTION 'AssistantRun must use the active tailoring scheme for its project';
    END IF;

    SELECT jsonb_build_object(
        'id', scheme_row."tailoring_scheme_id"::text,
        'projectId', scheme_row."project_id"::text,
        'name', scheme_row."name",
        'description', scheme_row."description",
        'codes', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', code."code_id",
                    'label', code."label",
                    'definition', code."definition",
                    'requiresRationale', code."requires_rationale",
                    'requiresEvidence', code."requires_evidence",
                    'countsAsGap', code."counts_as_gap",
                    'requiresExternalAcceptance', code."requires_external_acceptance",
                    'isTerminal', code."is_terminal"
                ) ORDER BY code."code_id", code."tailoring_code_id"
            )
              FROM "tailoring_codes" code
             WHERE code."organization_id" = NEW."organization_id"
               AND code."tailoring_scheme_id" = NEW."tailoring_scheme_id"
        ), '[]'::jsonb)
    ) INTO scheme_snapshot;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', claim."project_scope_claim_id"::text,
            'projectId', claim."project_id"::text,
            'sourceRequirementId', claim."source_requirement_id"::text,
            'statement', claim."statement",
            'sourceLabel', claim."source_label"
        ) ORDER BY claim."created_at", claim."project_scope_claim_id"
    ), '[]'::jsonb) INTO scope_claims_snapshot
      FROM "project_scope_claims" claim
     WHERE claim."organization_id" = NEW."organization_id"
       AND claim."project_id" = NEW."project_id"
       AND (
           claim."source_requirement_id" IS NULL
           OR claim."source_requirement_id" = NEW."source_requirement_id"
       );

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', evidence."tailoring_evidence_link_id"::text,
            'projectId', evidence."project_id"::text,
            'sourceRequirementId', evidence."source_requirement_id"::text,
            'tailoringAssessmentId', evidence."tailoring_assessment_id"::text,
            'artifactDocumentRevisionId', evidence."artifact_document_revision_id"::text,
            'summary', evidence."summary",
            'sourceLabel', evidence."source_label"
        ) ORDER BY evidence."created_at", evidence."tailoring_evidence_link_id"
    ), '[]'::jsonb) INTO evidence_summaries_snapshot
      FROM "tailoring_evidence_links" evidence
     WHERE evidence."organization_id" = NEW."organization_id"
       AND evidence."project_id" = NEW."project_id"
       AND evidence."source_requirement_id" = NEW."source_requirement_id"
       AND evidence."tailoring_assessment_id" = NEW."input_assessment_id"
       AND evidence."artifact_document_revision_id" IS NOT NULL;

    IF NEW."input_snapshot" -> 'tailoringScheme' IS DISTINCT FROM scheme_snapshot
        OR NEW."input_snapshot" -> 'scopeClaims' IS DISTINCT FROM scope_claims_snapshot
        OR NEW."input_snapshot" -> 'evidenceSummaries' IS DISTINCT FROM evidence_summaries_snapshot
    THEN
        RAISE EXCEPTION 'AssistantRun context snapshot must exactly match the selected scheme, scope claims, and evidence summaries';
    END IF;

    IF NEW."input_assessment_id" IS NULL THEN
        IF NEW."input_snapshot" -> 'currentAssessment' IS DISTINCT FROM 'null'::jsonb THEN
            RAISE EXCEPTION 'AssistantRun input snapshot falsely names a current assessment';
        END IF;

        IF EXISTS (
            SELECT 1 FROM "tailoring_assessments"
             WHERE "organization_id" = NEW."organization_id"
               AND "project_id" = NEW."project_id"
               AND "source_requirement_id" = NEW."source_requirement_id"
               AND "superseded_at" IS NULL
        ) THEN
            RAISE EXCEPTION 'AssistantRun input snapshot omitted the current matrix assessment';
        END IF;
    ELSE
        SELECT * INTO assessment_row
          FROM "tailoring_assessments"
         WHERE "organization_id" = NEW."organization_id"
           AND "project_id" = NEW."project_id"
           AND "source_requirement_id" = NEW."source_requirement_id"
           AND "tailoring_assessment_id" = NEW."input_assessment_id"
           AND "superseded_at" IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'AssistantRun input assessment must be the current assessment for its matrix cell';
        END IF;

        assessment_snapshot := jsonb_build_object(
            'id', assessment_row."tailoring_assessment_id"::text,
            'organizationId', assessment_row."organization_id"::text,
            'projectId', assessment_row."project_id"::text,
            'sourceRequirementId', assessment_row."source_requirement_id"::text,
            'applicability', assessment_row."applicability"::text,
            'tailoringSchemeId', assessment_row."tailoring_scheme_id"::text,
            'code', assessment_row."code",
            'rationale', assessment_row."rationale",
            'adjudicatedByPersonId', assessment_row."adjudicated_by_person_id"::text,
            'adjudicatedAt', to_char(
                date_trunc('milliseconds', assessment_row."adjudicated_at" AT TIME ZONE 'UTC'),
                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
            ),
            'supersedesAssessmentId', assessment_row."supersedes_assessment_id"::text,
            'supersededAt', NULL,
            'assistantRunId', assessment_row."assistant_run_id"::text,
            'assistantProposalId', assessment_row."assistant_proposal_id"::text
        );

        IF NEW."input_snapshot" -> 'currentAssessment' IS DISTINCT FROM assessment_snapshot THEN
            RAISE EXCEPTION 'AssistantRun current-assessment snapshot must exactly match the current matrix assessment';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
