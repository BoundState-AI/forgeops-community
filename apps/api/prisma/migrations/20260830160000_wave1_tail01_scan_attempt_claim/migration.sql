-- TAIL-01: bind asynchronous malware-scan completion to one durable attempt.

ALTER TABLE "source_intakes"
  ADD COLUMN "scan_attempt_id" UUID;

CREATE INDEX "source_intakes_org_scan_attempt_idx"
  ON "source_intakes" ("organization_id", "scan_attempt_id")
  WHERE "scan_attempt_id" IS NOT NULL;
