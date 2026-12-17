-- Restores the M1.2 duplicate-surfacing index.
--
-- It was created by the M1.2 migration in raw SQL and never declared in
-- schema.prisma, so `prisma migrate dev` read it as drift and dropped it while
-- adding the M2.1 tables. Nothing failed loudly: duplicate search simply became
-- a sequential scan. The plan assertion in the M1.2 suite is what caught it,
-- which is precisely the regression that test was written for.
--
-- The index is now also declared on the WorkItem model, so the differ knows it
-- is intended. This migration exists because the differ does not emit it for an
-- operator-class GIN index, and an index that only exists because someone ran a
-- command by hand is an index that will go missing again.
CREATE INDEX IF NOT EXISTS "work_items_normalized_title_trgm_idx"
    ON "work_items" USING GIN ("normalized_title" gin_trgm_ops);
