-- Synthetic fixture sessions provide stable actor references for seeded audit
-- records. They were never issued to a browser and must not be accepted as
-- bearer sessions. Revoke existing rows created by earlier seed versions.
UPDATE "auth_sessions"
SET "revoked_at" = COALESCE("revoked_at", TIMESTAMPTZ '2026-08-18 00:00:00+00')
WHERE "auth_session_id" IN (
  '0190f000-0000-7000-8000-0000000000a1',
  '0190f000-0000-7000-8000-0000000000a2',
  '0190f000-0000-7000-8000-0000000000a3',
  '0190f000-0000-7000-8000-0000000000a4',
  '0190f000-0000-7000-8000-0000000000a5',
  '0190f000-0000-7000-8000-0000000000a6',
  '0190f000-0000-7000-8000-0000000000a7',
  '0190f000-0000-7000-8000-0000000000a8',
  '0190f000-0000-7000-8000-0000000000a9',
  '0190f000-0000-7000-8000-0000000000aa',
  '0190f000-0000-7000-8000-0000000000c0',
  '0190f000-0000-7000-8000-0000000000c3',
  '0190f000-0000-7000-8000-0000000000c4'
);
