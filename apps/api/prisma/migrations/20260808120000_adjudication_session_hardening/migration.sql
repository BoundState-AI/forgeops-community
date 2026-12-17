-- A provider process can disappear after reserving an adjudication advisor run.
-- Record that recovery as a distinct, visible terminal outcome so the run can
-- be retried without confusing a lease expiry with a provider failure.
ALTER TYPE "AssistantRunFailureCode" ADD VALUE 'ABANDONED';
