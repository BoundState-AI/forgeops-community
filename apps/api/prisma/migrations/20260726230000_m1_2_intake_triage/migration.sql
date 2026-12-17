-- M1.2 intake and triage.
--
-- Adds the normalized title that duplicate-candidate surfacing compares
-- against, and the trigram index that makes comparing it a search rather than
-- a sequential scan over an organization's work items.

-- pg_trgm ships with the standard PostgreSQL image and is the extension the
-- similarity() function and the GIN operator class below come from. Declared
-- here rather than in schema.prisma because expressing it there would require
-- the postgresqlExtensions preview feature, and a preview feature is a heavier
-- commitment than one line of SQL.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Added nullable, backfilled, then made NOT NULL, so the migration is safe on a
-- table that already holds rows. It does today: the M1.1 lifecycle fixture
-- leaves work items behind on an aborted run.
ALTER TABLE "work_items" ADD COLUMN "normalized_title" VARCHAR(200);

-- Must agree with normalizeWorkItemTitle in packages/shared/src/work.ts, which
-- is what writes the column from the application. This backfill is the only
-- place the rule is expressed twice; an acceptance test pins them together.
--   unaccent() is deliberately not used — it is a separate extension, and
--   PostgreSQL cannot fold diacritics without one, so rows written before this
--   migration keep whatever accents they had. Every row written afterwards is
--   normalized by the application, which does fold them.
UPDATE "work_items"
SET "normalized_title" =
  btrim(regexp_replace(lower("title"), '[^[:alnum:]]+', ' ', 'g'));

ALTER TABLE "work_items" ALTER COLUMN "normalized_title" SET NOT NULL;

-- GIN + gin_trgm_ops is what turns similarity() into an index scan. The index
-- is organization-agnostic on purpose: every duplicate query already filters
-- organization_id, and PostgreSQL combines that with this index rather than
-- needing a composite it cannot build from a trigram operator class.
CREATE INDEX "work_items_normalized_title_trgm_idx"
  ON "work_items" USING GIN ("normalized_title" gin_trgm_ops);

-- A blank normalized title would match everything at low similarity and
-- nothing usefully; a title that is entirely punctuation is a data error.
ALTER TABLE "work_items"
  ADD CONSTRAINT "work_items_normalized_title_present"
  CHECK (length(btrim("normalized_title")) > 0);
