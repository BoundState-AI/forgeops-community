-- Purpose: Adds the feedstock passport artifact kind in its own committed enum migration.
--
-- Spec Reference: CS2 Feedstock Passport; FORGEOPS-PRELIMINARY-SPEC-REV0.7 §22.1–§22.5

-- PostgreSQL requires a newly added enum value to commit before later
-- migrations can reference it from constraints, functions, or triggers.

ALTER TYPE "process_assurance_issued_artifact_kind"
  ADD VALUE IF NOT EXISTS 'FEEDSTOCK_PASSPORT';
