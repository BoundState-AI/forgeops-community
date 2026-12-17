-- Admission checks count recent actor requests by tenant, actor, kind, and time.
-- Keep this query on a composite index so the cost-control boundary remains
-- bounded as immutable AssistantRun history grows.
CREATE INDEX "assistant_runs_org_actor_kind_requested_idx"
    ON "assistant_runs" ("organization_id", "actor_person_id", "kind", "requested_at");
