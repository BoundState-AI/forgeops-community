# Workshop guide

All examples use fictional records. This guide describes what the software checks.
No example supplies a process setting, engineering acceptance limit or release authority.

## Intake, ownership and scheduling

When creating work, record the expected outcome, the requester and any
`externalReference`. Describe the result so another person can verify it.

M1.3a separates the requester's `requesterUrgency` from the schedule a
`FUNCTIONAL_MANAGER` reviews. M1.3b records a `WorkPriorityConflict` when different requester people
compete for the same capacity. Review both synthetic requests with the manager.
Recording a conflict does not silently reprioritize the queue.

The cancellation reason must match one of these codes exactly.

<!-- cancellation-codes -->

- INVALID
- DUPLICATE
- SUPERSEDED
- NO_LONGER_REQUIRED
- BLOCKER_UNRESOLVABLE
- FUNDING_WITHDRAWN
- CUSTOMER_CANCELLED
- PROGRAM_CANCELLED

<!-- /cancellation-codes -->

## Following work

M1.5a provides personal and manager dashboards. Use drill-down links to inspect
the underlying work. Notifications/digests and Postgres FTS have their own permission checks.

M1.5b covers the in-app notification inbox. A durable dispatch job supports
idempotent processing. Workers claim rows with `SKIP LOCKED`. A digest is read-only.
External email/Teams delivery is outside the local workshop.

M1.5c supports exact phrase search. If the permission version is stale, the index
must fail closed. Older work results cannot establish access to M2.1–M2.5 records
or M3 documents. Follow the result to check the current record.

### M4.2 benchmark scope

See the 25.3 load targets in [performance-search.ts](../packages/shared/src/performance-search.ts).
The scenarios include 10,000 active work items, 50 concurrent sessions and bulk import.
These are targets. Performance in a particular installation is unverified.
Distinguish MEASURED observations from ENVIRONMENT_LIMITED attempts and PENDING cases.
The keyword budget is 2000 ms. The default with no qualifying measurements is
`RETAIN_POSTGRES_FTS`. See [the benchmark harness](../apps/api/src/search/search-benchmark.harness.ts).

## Requirement review

For each tailoring disposition inspect `requiresRationale`, `requiresEvidence`,
`countsAsGap`, `requiresExternalAcceptance` and `isTerminal`. Compare
`t3-gap-semantics.spec.ts` with `test/acceptance/t3-tailoring-gap-semantics.spec.ts`
before changing any of these rules.

Try adjudication on SYN-T2-003. The session brings together three independently authoritative native judgments.
Starting the session does **not** create a WorkItem. Follow each decision back to its owner.

## Process assurance

`productionReleaseState` remains `NOT_AUTHORIZED`. In the training workflow,
production release is permanently disabled. Leave unknowns open. Missing evidence or
authority blocks the decision. Never infer numerical limits from these examples.
The review roles are `TECHNICAL`, `MATERIALS`, `PROCESS`, `QUALITY`, `SAFETY`, and `APPLICATION`.
When a record requires two distinct authenticated reviewer approvals, repeating
a single approval cannot substitute for the second identity.

The synthetic pump cover uses a record-only handoff. Check the `idempotencyKey` for
retries and the `forgeopsCommitTime` for ordering. There are no machine commands or
live equipment links in this exercise.

## MES2 — Competency and Authorization

TRN-01 through TRN-05 cover competency records, checks and display. Never write TRN state into
`Person.skillsAndQualifications` or `WorkItem.requiredSkills`. Use the training records.

TRN-04 uses `evaluateMes2Authorization` in the mes-execution workflow at start and
buyoff. Snapshots ≠ authorization. A past EvidenceRecord cannot authorize a new operation.
Use **Competency matrix + blocked-work alerts** to identify the missing evidence.

## Changes affecting access

For marking / classification logic, an exception-zone review by a human is required before merge.
Check the resulting policy decision and the retained audit marking together.
