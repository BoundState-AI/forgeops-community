// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ metadata: vi.fn(), proxy: vi.fn() }));
vi.mock('../../../../../source-intake-metadata', () => ({
  readBoundedSourceIntakeMetadata: mocks.metadata,
}));
vi.mock('../../../../../source-intake-proxy', () => ({ proxySourceIntake: mocks.proxy }));
vi.mock('server-only', () => ({}));
import { POST } from './route';

const projectId = '0190f000-0000-7000-8000-000000000001';
const sourceIntakeId = '0190f000-0000-7000-8000-000000000002';
const artifactId = '0190f000-0000-7000-8000-000000000003';
const revisionId = '0190f000-0000-7000-8000-000000000004';
const personId = '0190f000-0000-7000-8000-000000000005';
const reviewId = '0190f000-0000-7000-8000-000000000006';
const stamp = '2026-09-04T12:00:00.000Z';
const sha = 'a'.repeat(64);
const command = {
  action: 'REVIEW',
  canonicalSourceArtifactId: artifactId,
  expectedDocumentVersion: 1,
};

function attempt(state = 'DRAFT') {
  return {
    id: '0190f000-0000-7000-8000-000000000007',
    projectId,
    sourceIntakeId,
    state: 'SUCCEEDED',
    originalSourceFileSha256: sha,
    parserId: 'forgeops.tail02.txt',
    parserVersion: '1.0.0',
    failureCode: null,
    createdByPersonId: personId,
    createdAt: stamp,
    artifact: {
      id: artifactId,
      projectId,
      sourceIntakeId,
      documentRevision: {
        id: revisionId,
        documentId: '0190f000-0000-7000-8000-000000000008',
        documentNumber: 'SYN-WORKFLOW-1',
        title: 'Synthetic source',
        revisionLabel: 'A',
        state,
        version: 1,
      },
      originalSourceFileSha256: sha,
      canonicalContentSha256: sha,
      parserId: 'forgeops.tail02.txt',
      parserVersion: '1.0.0',
      formatVersion: 'forge-canonical-text/v1',
      encoding: 'UTF-8',
      unicodeNormalization: 'NFC',
      lineEndingRule: 'LF',
      ocrDisposition: 'NOT_APPLICABLE',
      ocrProvenance: null,
      accountingKind: 'LINE',
      accountingUnitCount: 1,
      sourceMapSpanCount: 1,
      createdByPersonId: personId,
      createdAt: stamp,
    },
  };
}
function request(key: string | null = 'synthetic-workflow-001'): Request {
  return new Request(
    `https://forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations/${sourceIntakeId}/workflow`,
    {
      method: 'POST',
      headers: key ? { 'idempotency-key': key } : {},
    },
  );
}
function run(input = request()): Promise<Response> {
  return POST(input, { params: Promise.resolve({ projectId, sourceIntakeId }) });
}
function collection(state = 'DRAFT'): Response {
  return Response.json({ items: [attempt(state)], complete: true });
}
function review(): Response {
  return Response.json({
    id: reviewId,
    organizationId: projectId,
    documentRevisionId: revisionId,
    revisionLabel: 'A',
    documentRevisionState: 'UNDER_REVIEW',
    targetDocumentVersion: 1,
    mode: 'ROLE_BASED',
    quorum: null,
    status: 'OPEN',
    version: 1,
    createdByPersonId: personId,
    createdAt: stamp,
    updatedAt: stamp,
    approvedAt: null,
    assignments: [],
    decisions: [],
    comments: [],
    approvedCount: 0,
    requiredApprovalCount: 1,
    openCommentCount: 0,
  });
}

describe('controlled source workflow proxy', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.metadata.mockResolvedValue(JSON.stringify(command));
  });
  it('requires a replay key before reading metadata or proxying', async () => {
    expect((await run(request(null))).status).toBe(400);
    expect(mocks.metadata).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
  });
  it.each([{ sourceText: 'forged' }, { actorPersonId: personId }, { approved: true }])(
    'rejects caller authority %j',
    async (extra) => {
      mocks.metadata.mockResolvedValue(JSON.stringify({ ...command, ...extra }));
      expect((await run()).status).toBe(400);
      expect(mocks.proxy).not.toHaveBeenCalled();
    },
  );
  it('preserves bounded metadata and authentication refusals', async () => {
    const oversized = Response.json({ code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
    mocks.metadata.mockResolvedValueOnce(oversized);
    expect(await run()).toBe(oversized);
    mocks.proxy.mockResolvedValueOnce(
      Response.json({ code: 'FORBIDDEN', message: 'Denied', secret: 'hidden' }, { status: 403 }),
    );
    const denied = await run();
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ code: 'FORBIDDEN', message: 'Denied' });
  });
  it('requires a successful source-bound artifact', async () => {
    mocks.proxy.mockResolvedValueOnce(Response.json({ items: [], complete: true }));
    expect((await run()).status).toBe(404);
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });
  it('looks up the requested source without depending on its position in the project collection', async () => {
    mocks.proxy.mockImplementation(async (_request: Request, path: string) => {
      if (path.endsWith(`/canonicalizations?sourceIntakeIds=${sourceIntakeId}`)) {
        return collection();
      }
      if (path === '/document-reviews') return review();
      return Response.json({ items: [], complete: false });
    });
    expect((await run()).status).toBe(200);
    expect(mocks.proxy).toHaveBeenCalledTimes(2);
  });
  it('rejects foreign-project lineage before a mutation', async () => {
    const foreign = attempt();
    foreign.projectId = personId;
    foreign.artifact.projectId = personId;
    mocks.proxy.mockResolvedValueOnce(Response.json({ items: [foreign], complete: true }));
    expect((await run()).status).toBe(502);
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });
  it.each([
    { ...command, expectedDocumentVersion: 2 },
    { ...command, canonicalSourceArtifactId: personId },
  ])('rejects stale target %j', async (body) => {
    mocks.metadata.mockResolvedValueOnce(JSON.stringify(body));
    mocks.proxy.mockResolvedValueOnce(collection());
    expect((await run()).status).toBe(409);
    expect(mocks.proxy).toHaveBeenCalledTimes(1);
  });
  it('creates an existing quality review without submitting an approval', async () => {
    mocks.proxy.mockResolvedValueOnce(collection()).mockResolvedValueOnce(review());
    const response = await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ nextPath: `/document-reviews#review-${reviewId}` });
    expect(mocks.proxy.mock.calls[1]?.[1]).toBe('/document-reviews');
    expect(JSON.parse(mocks.proxy.mock.calls[1]?.[2].body as string)).toEqual({
      documentRevisionId: revisionId,
      mode: 'ROLE_BASED',
      assignments: [{ sequence: 1, roleKey: 'QUALITY_ENGINEER' }],
    });
  });
  it('requires approved state before delegating independent release', async () => {
    mocks.metadata.mockResolvedValue(JSON.stringify({ ...command, action: 'RELEASE' }));
    mocks.proxy.mockResolvedValueOnce(collection());
    expect((await run()).status).toBe(409);
    mocks.proxy
      .mockResolvedValueOnce(collection('APPROVED'))
      .mockResolvedValueOnce(Response.json({ outcome: 'REPLAYED', attempt: attempt('RELEASED') }));
    expect((await run()).status).toBe(200);
    expect(mocks.proxy.mock.lastCall?.[1]).toBe(
      `/projects/${projectId}/source-intakes/canonicalizations/${sourceIntakeId}/release`,
    );
    expect(JSON.parse(mocks.proxy.mock.lastCall?.[2].body as string)).toEqual({
      canonicalSourceArtifactId: artifactId,
      expectedDocumentVersion: 1,
    });
  });
  it('does not forward malformed successful workflow payloads to the browser', async () => {
    mocks.proxy
      .mockResolvedValueOnce(collection())
      .mockResolvedValueOnce(Response.json({ documentRevisionId: revisionId, secret: 'hidden' }));
    const response = await run();
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('hidden');
  });
});
