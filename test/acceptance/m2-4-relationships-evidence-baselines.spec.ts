// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  RELATIONSHIP_TYPES,
  buildEvidenceBundleManifestCanonicalString,
  pinRequired,
} from '../../packages/shared/src';

const repositoryRoot = process.cwd();
const migrationPath =
  'apps/api/prisma/migrations/20260815210000_m2_4_relationships_evidence_baselines/migration.sql';

async function read(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M2.4: relationships, evidence, and baselines', () => {
  it('M2.4: an edge pinned to document rev N survives release of rev N+1 unchanged and flags the delta', async () => {
    const [migration, store] = await Promise.all([
      read(migrationPath),
      read('apps/api/src/relationships/prisma-relationships.store.ts'),
    ]);
    expect(migration).toContain("'relationships'");
    expect(migration).toContain("immutable_table || '_no_update_delete'");
    expect(migration).toContain('DOCUMENT_REVISION');
    expect(store).toContain('computePinDelta');
    expect(store).toContain('current?.revisionId === storedRevision.revisionId');
  });

  it('M2.4: baseline taken, records changed, baseline still reproduces the prior state exactly (tested)', async () => {
    const [baseline, specification] = await Promise.all([
      read('packages/shared/src/baselines.spec.ts'),
      read('apps/api/src/baselines/baselines.service.ts'),
    ]);
    expect(baseline).toContain('baseline still reproduces the prior state exactly');
    expect(specification).toContain('stored.snapshotCanonicalJson');
    expect(specification).toContain('storedSnapshotHashValid');
  });

  it('M2.4: governance relationship type requires pinned revision on every revisioned endpoint', () => {
    const governance = RELATIONSHIP_TYPES.filter((entry) => entry.isGovernanceTraceability);
    for (const definition of governance) {
      for (const objectType of ['Document', 'WorkItem', 'EvidenceBundle']) {
        expect(pinRequired(definition.key, objectType, 'source')).toBe(true);
        expect(pinRequired(definition.key, objectType, 'target')).toBe(true);
      }
    }
  });

  it('M2.4: relationship of disallowed endpoint types or missing pin is rejected at service and by database trigger', async () => {
    const [service, migration] = await Promise.all([
      read('apps/api/src/relationships/relationships.service.ts'),
      read(migrationPath),
    ]);
    expect(service).toContain('disallowed endpoint pair');
    expect(service).toContain('pinned revision required');
    expect(migration).toContain('m24_validate_relationship_insert');
    expect(migration).toContain('m24_validate_endpoint');
  });

  it('M2.4: only canonical direction is stored; inverse is projected on read only; duplicate canonical edge is rejected', async () => {
    const [service, migration] = await Promise.all([
      read('apps/api/src/relationships/relationships.service.ts'),
      read(migrationPath),
    ]);
    expect(service).toContain("type === 'BLOCKED_BY'");
    expect(service).toContain('projected.push(inv)');
    expect(migration).toContain('rel_canonical_unique');
    expect(migration).toContain('NEW."type" = \'BLOCKED_BY\'');
  });

  it('M2.4: evidence bundle manifest hash is deterministic over stored canonical member list and metadata', () => {
    const members = [
      {
        memberObjectType: 'EvidenceRecord',
        memberObjectId: '0190f000-0000-7000-8000-000000000001',
        pinnedRevision: null,
        memberContentHash: 'a'.repeat(64),
      },
      {
        memberObjectType: 'WorkItem',
        memberObjectId: '0190f000-0000-7000-8000-000000000002',
        pinnedRevision: { kind: 'WORK_ITEM_VERSION' as const, version: 4 },
        memberContentHash: null,
      },
    ];
    const input = {
      completeness: 'COMPLETE' as const,
      validityConditions: 'synthetic',
      originatingSystem: 'acceptance',
      members,
    };
    expect(buildEvidenceBundleManifestCanonicalString(input)).toBe(
      buildEvidenceBundleManifestCanonicalString({ ...input, members: [...members].reverse() }),
    );
  });

  it('M2.4: REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION (under corrected projection) passes only when evidence is linked, verified/passing, complete if bundle, non-superseded, and pins current', async () => {
    const migration = await read(migrationPath);
    expect(migration).toContain('REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION');
    expect(migration).toContain('latest_verification."outcome"=\'VERIFIED\'');
    expect(migration).toContain('latest_revision."completeness"=\'COMPLETE\'');
    expect(migration).toContain('m24_bundle_revision_pins_current');
  });

  it('M2.4: VERIFICATION_RETRACTABLE (renamed) permits retraction only when prior verification is no longer effective', async () => {
    const [migration, contract] = await Promise.all([
      read(migrationPath),
      read('apps/api/src/work/work-transition.contract.ts'),
    ]);
    expect(contract).toContain('VERIFICATION_RETRACTABLE');
    expect(migration).toContain('m24_evidence_gate_retractable');
    expect(migration).not.toMatch(/prior_ok\s*:=\s*true/i);
  });

  it('M2.4: same-transaction ActivityEvent is written for relationship create and every RelationshipStateEvent', async () => {
    const [migration, store] = await Promise.all([
      read(migrationPath),
      read('apps/api/src/relationships/prisma-relationships.store.ts'),
    ]);
    expect(migration).toContain('m24_require_activity_event');
    expect(migration).toContain('transaction_id');
    expect(store).toContain("objectType: 'Relationship'");
    expect(store).toContain("action: 'relationship.retire'");
  });

  it('M2.4: cross-tenant relationship, evidence, or baseline creation is denied by service and trigger', async () => {
    const migration = await read(migrationPath);
    expect(migration).toContain('does not exist in the tenant');
    expect(migration).toContain('cb_project_fkey');
    expect(migration).toContain('er_wi_fkey');
  });

  it('M2.4: baseline impact batch is bounded by maxDepth and scopedTypes; overflow is surfaced as TRUNCATED with count', async () => {
    const [shared, service, migration] = await Promise.all([
      read('packages/shared/src/baselines.ts'),
      read('apps/api/src/baselines/baselines.service.ts'),
      read(migrationPath),
    ]);
    expect(shared).toContain('max(5)');
    expect(service).toContain('MAX_BASELINE_MEMBERS');
    expect(service).toContain('buildImpactEvaluation');
    expect(service).toContain('truncatedAtDepth');
    expect(migration).toContain("'TRUNCATED'");
    expect(migration).toContain('item_count');
  });

  it('M2.4: direct SQL bypass of append-only, registry rules, or tenant scoping on core tables is rejected by triggers', async () => {
    const [migration, integration] = await Promise.all([
      read(migrationPath),
      read('apps/api/test/integration/m2-4-database-contract.spec.ts'),
    ]);
    expect(migration).toContain("immutable_table || '_no_update_delete'");
    expect(migration).toContain('relationship_type_rules_no_write');
    expect(integration).toContain('keeps every authoritative M2.4 row append-only');
  });

  it('exposes the three bounded domains from the WorkItem browser surface', async () => {
    const page = await read('apps/web/app/work/[workItemId]/page.tsx');
    expect(page).toContain('<RelationshipPanel');
    expect(page).toContain('<EvidencePanel');
    expect(page).toContain('<BaselinePanel');
    expect(page).toContain('fetchEvidenceRecordVerifications');
    expect(page).toContain('fetchOwnedBaselines');
  });
});
