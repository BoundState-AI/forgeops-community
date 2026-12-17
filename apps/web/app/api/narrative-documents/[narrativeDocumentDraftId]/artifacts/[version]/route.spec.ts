// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchNarrativeDocumentArtifact: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../../lib/forgeops-api');

  return {
    ...actual,
    fetchNarrativeDocumentArtifact: mocks.fetchNarrativeDocumentArtifact,
  };
});

import { ForgeOpsApiError } from '../../../../../../lib/forgeops-api';
import { GET } from './route';

const narrativeDocumentDraftId = '0190f000-0000-7000-8000-0000000000e0';
const docxContentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('narrative document artifact download proxy', () => {
  beforeEach(() => {
    mocks.fetchNarrativeDocumentArtifact.mockReset();
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('forwards the exact immutable DOCX bytes for the requested draft version', async () => {
    const content = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    mocks.fetchNarrativeDocumentArtifact.mockResolvedValue({
      content,
      contentType: docxContentType,
      contentDisposition: 'attachment; filename="guide.docx"',
    });

    const response = await GET(
      new Request('http://localhost/api/narrative-documents/x/artifacts/2'),
      {
        params: Promise.resolve({ narrativeDocumentDraftId, version: '2' }),
      },
    );

    expect(mocks.fetchNarrativeDocumentArtifact).toHaveBeenCalledWith(
      'synthetic-session',
      narrativeDocumentDraftId,
      2,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(docxContentType);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="guide.docx"');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
  });

  it('names the fallback attachment for the kind when the API sends no disposition', async () => {
    mocks.fetchNarrativeDocumentArtifact.mockResolvedValue({
      content: new Uint8Array([0x50, 0x4b]),
      contentType: null,
      contentDisposition: null,
    });

    const response = await GET(
      new Request(
        'http://localhost/api/narrative-documents/x/artifacts/3?kind=IMPLEMENTATION_GUIDE',
      ),
      {
        params: Promise.resolve({ narrativeDocumentDraftId, version: '3' }),
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(docxContentType);
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="forgeops-implementation-guide-${narrativeDocumentDraftId}-v3.docx"`,
    );
  });

  it('does not forward malformed selectors and retains safe API errors', async () => {
    const invalid = await GET(
      new Request('http://localhost/api/narrative-documents/x/artifacts/NOPE'),
      {
        params: Promise.resolve({ narrativeDocumentDraftId: 'not-a-uuid', version: 'NOPE' }),
      },
    );

    expect(invalid.status).toBe(400);
    expect(mocks.fetchNarrativeDocumentArtifact).not.toHaveBeenCalled();

    mocks.fetchNarrativeDocumentArtifact.mockRejectedValue(
      new ForgeOpsApiError(404, 'This narrative document version does not exist.', 'NOT_FOUND'),
    );
    const missing = await GET(
      new Request('http://localhost/api/narrative-documents/x/artifacts/9'),
      {
        params: Promise.resolve({ narrativeDocumentDraftId, version: '9' }),
      },
    );

    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toEqual({
      code: 'NOT_FOUND',
      message: 'This narrative document version does not exist.',
    });
  });
});
