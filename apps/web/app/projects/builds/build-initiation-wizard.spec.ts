// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  BuildInitiationDraftSchema,
  type BuildInitiationDraft,
  type BuildInitiationStep,
  type Person,
} from '@forgeops/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  BuildInitiationWizard,
  BuildWizardAmbiguousTransportError,
  BuildWizardApiError,
  ValidationReport,
  buildInitiationDraftHref,
  buildInitiationLoginHref,
  buildInitiationStepEndpoint,
  buildInitiationValidateEndpoint,
  buildWizardCanonicalRequestDigest,
  createBuildWizardIdempotencyKeyStore,
  normalizeBuildWizardTextList,
  preserveBuildWizardEditableLines,
  preserveBuildWizardNullableText,
  reconcileBuildWizardAcknowledgement,
  saveBuildInitiationStep,
  toggleBuildWizardAcknowledgement,
  validateBuildInitiationDraft,
} from './build-initiation-wizard';

const draftId = '0190f000-0000-7000-8000-000000000101';
const organizationId = '0190f000-0000-7000-8000-000000000102';
const programId = '0190f000-0000-7000-8000-000000000103';
const personId = '0190f000-0000-7000-8000-000000000104';
const now = '2026-08-30T22:30:00.000Z';
const responseBinding = { organizationId, personId };
const people: Array<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>> = [
  {
    id: personId,
    displayName: 'Synthetic Engineer',
    roleKeys: ['ENGINEER'],
    status: 'ACTIVE',
  },
  {
    id: '0190f000-0000-7000-8000-000000000105',
    displayName: 'Synthetic Quality Engineer',
    roleKeys: ['QUALITY_ENGINEER'],
    status: 'ACTIVE',
  },
  {
    id: '0190f000-0000-7000-8000-000000000106',
    displayName: 'Synthetic Manufacturing Engineer',
    roleKeys: ['MANUFACTURING_ENGINEER'],
    status: 'ACTIVE',
  },
];

function draft(currentStep: BuildInitiationStep = 'SCOPE', version = 1): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    id: draftId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT',
    currentStep,
    version,
    sections: {
      scope: {
        programId,
        projectName: 'Synthetic build project',
        projectDescription: 'Synthetic BUILD-02 verification only.',
        customerReference: null,
        contractReference: null,
        intendedUse: 'Verify resumable build initiation.',
        criticality: 'LOW',
      },
      product: null,
      controls: null,
      team: null,
      sources: null,
      process: null,
      quality: null,
      reviewRelease: null,
    },
    explicitUnknowns: [],
    createdByPersonId: personId,
    updatedByPersonId: personId,
    createdAt: now,
    updatedAt: now,
    releasedAt: null,
  });
}

function releasedDraft(currentStep: BuildInitiationStep = 'REVIEW_RELEASE'): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    ...draft(currentStep),
    state: 'RELEASED',
    releasedAt: now,
  });
}

function reviewDraft(): BuildInitiationDraft {
  const initial = draft('REVIEW_RELEASE');
  return BuildInitiationDraftSchema.parse({
    ...initial,
    sections: {
      ...initial.sections,
      reviewRelease: {
        reviewNotes: null,
        acknowledgedUnknownPaths: ['scope.intendedUse'],
      },
    },
    explicitUnknowns: [
      {
        path: 'scope.intendedUse',
        reason: 'Synthetic value is pending.',
        resolutionOwnerPersonId: null,
        resolutionPlan: null,
      },
    ],
  });
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  };
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockFetch(
  implementation: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>,
): typeof fetch {
  return vi.fn(implementation) as unknown as typeof fetch;
}

describe('BUILD-02 build initiation wizard', () => {
  it.each([
    ['SCOPE', 'Project name'],
    ['PRODUCT', 'Part number'],
    ['CONTROLS', 'Export control'],
    ['TEAM', 'Responsible engineer'],
    ['SOURCES', 'Add planned source'],
    ['PROCESS', 'Cold-spray applicability'],
    ['QUALITY', 'Acceptance basis'],
    ['REVIEW_RELEASE', 'Explicit unknowns'],
  ] as const)('renders field-level %s controls', (step, expectedLabel) => {
    const markup = renderToStaticMarkup(
      createElement(BuildInitiationWizard, {
        initialDraft: draft(step),
        people,
        principalOrganizationId: organizationId,
        principalPersonId: personId,
      }),
    );

    expect(markup).toContain(expectedLabel);
    expect(markup).not.toContain('Raw JSON');
    expect(markup).not.toContain('textarea name="json"');
    if (step === 'TEAM') {
      expect(markup).toContain('Synthetic Engineer');
      expect(markup).toContain('Synthetic Quality Engineer');
      expect(markup).toContain('Synthetic Manufacturing Engineer');
      expect(markup).not.toContain('person ID');
    }
  });

  it('shows save/navigation/validation controls without releasing before readiness', () => {
    const markup = renderToStaticMarkup(
      createElement(BuildInitiationWizard, {
        initialDraft: draft('REVIEW_RELEASE'),
        people,
        principalOrganizationId: organizationId,
        principalPersonId: personId,
      }),
    );

    expect(markup).toContain('Back');
    expect(markup).toContain('Save');
    expect(markup).toContain('Close');
    expect(markup).toContain('Validate readiness');
    expect(markup).not.toContain('Release build');
    expect(markup).toContain('confirm the exact report before controlled release');
  });

  it('builds exact same-origin endpoints and an encoded session return destination', () => {
    expect(buildInitiationDraftHref(draftId)).toBe(`/projects/builds/${draftId}`);
    expect(buildInitiationLoginHref(draftId)).toBe(
      `/login?next=${encodeURIComponent(`/projects/builds/${draftId}`)}`,
    );
    expect(buildInitiationStepEndpoint(draftId, 'PRODUCT')).toBe(
      `/api/build-initiations/${draftId}/steps/PRODUCT`,
    );
    expect(buildInitiationValidateEndpoint(draftId)).toBe(
      `/api/build-initiations/${draftId}/validate`,
    );
  });

  it('preserves in-progress spaces and line breaks until save normalization', () => {
    expect(preserveBuildWizardNullableText('Cold spray ')).toBe('Cold spray ');
    expect(preserveBuildWizardNullableText('   ')).toBeNull();
    expect(preserveBuildWizardEditableLines('AS 9100\n')).toEqual(['AS 9100', '']);
    expect(preserveBuildWizardEditableLines('first item\nsecond item')).toEqual([
      'first item',
      'second item',
    ]);
    expect(normalizeBuildWizardTextList([' AS 9100 ', '', '  ', 'NADCAP weld'])).toEqual([
      'AS 9100',
      'NADCAP weld',
    ]);
  });

  it('uses a canonical WebCrypto digest that binds the exact request', async () => {
    const first = await buildWizardCanonicalRequestDigest({
      body: { expectedVersion: 1, projectName: 'Synthetic build' },
      method: 'PUT',
    });
    const reordered = await buildWizardCanonicalRequestDigest({
      method: 'PUT',
      body: { projectName: 'Synthetic build', expectedVersion: 1 },
    });
    const changed = await buildWizardCanonicalRequestDigest({
      body: { expectedVersion: 1, projectName: 'Changed build' },
      method: 'PUT',
    });

    expect(first).toMatch(/^[a-f0-9]{64}$/u);
    expect(reordered).toBe(first);
    expect(changed).not.toBe(first);
  });

  it('renders released drafts with traversal controls still enabled', () => {
    const markup = renderToStaticMarkup(
      createElement(BuildInitiationWizard, {
        initialDraft: releasedDraft('PRODUCT'),
        people,
        principalOrganizationId: organizationId,
        principalPersonId: personId,
      }),
    );
    const backButton = markup.match(/<button[^>]*>Back<\/button>/u)?.[0];
    const nextButton = markup.match(/<button[^>]*>Next<\/button>/u)?.[0];

    expect(markup).toContain('released and read-only');
    expect(backButton).toBeTruthy();
    expect(nextButton).toBeTruthy();
    expect(backButton).not.toContain(' disabled=""');
    expect(nextButton).not.toContain(' disabled=""');
  });

  it('reconciles acknowledgements when a canonical unknown path changes', () => {
    expect(
      reconcileBuildWizardAcknowledgement(
        ['scope.intendedUse', 'product.material'],
        'scope.intendedUse',
        'quality.acceptanceBasis',
      ),
    ).toEqual(['quality.acceptanceBasis', 'product.material']);
    expect(
      reconcileBuildWizardAcknowledgement(
        ['scope.intendedUse', 'product.material'],
        'scope.intendedUse',
        'product.material',
      ),
    ).toEqual(['product.material']);
  });

  it('keeps acknowledgements in explicit declaration order regardless of click order', () => {
    const explicitUnknowns = [
      {
        path: 'scope.intendedUse' as const,
        reason: 'Synthetic intended use is pending.',
        resolutionOwnerPersonId: null,
        resolutionPlan: null,
      },
      {
        path: 'product.material' as const,
        reason: 'Synthetic material is pending.',
        resolutionOwnerPersonId: null,
        resolutionPlan: null,
      },
    ];

    const secondFirst = toggleBuildWizardAcknowledgement([], explicitUnknowns, 'product.material');
    expect(
      toggleBuildWizardAcknowledgement(secondFirst, explicitUnknowns, 'scope.intendedUse'),
    ).toEqual(['scope.intendedUse', 'product.material']);
  });

  it('renders unknown paths as a governed selector instead of free text', () => {
    const markup = renderToStaticMarkup(
      createElement(BuildInitiationWizard, {
        initialDraft: reviewDraft(),
        people,
        principalOrganizationId: organizationId,
        principalPersonId: personId,
      }),
    );

    expect(markup).toContain('<span class="font-mono');
    expect(markup).toContain('Field path</span><select');
    expect(markup).toContain('<option value="scope.intendedUse" selected="">');
  });

  it('renders the validation authority decision explicitly', () => {
    const markup = renderToStaticMarkup(
      createElement(ValidationReport, {
        report: {
          contractVersion: 1,
          buildInitiationId: draftId,
          organizationId,
          programId,
          validatedVersion: 1,
          validatedByPersonId: personId,
          readyForRelease: false,
          releaseAuthorized: false,
          completedSteps: [],
          explicitUnknownCount: 0,
          issues: [
            {
              code: 'AUTHORITY_REQUIRED',
              path: 'reviewRelease.authority',
              message: 'Program or project manager authority is required.',
            },
          ],
          acknowledgedUnknownPaths: [],
          draftDigestSha256: 'a'.repeat(64),
          validationDigestSha256: 'b'.repeat(64),
        },
      }),
    );

    expect(markup).toContain('Release authority:');
    expect(markup).toContain('Program or project manager authority is required');
  });

  it('persists a fingerprint-bound key in session storage and clears only that request', () => {
    const { storage } = memoryStorage();
    const ids = ['0190f000-0000-7000-8000-000000000201', '0190f000-0000-7000-8000-000000000202'];
    const fingerprint = 'a'.repeat(64);
    const changedFingerprint = 'b'.repeat(64);
    const first = createBuildWizardIdempotencyKeyStore({
      storage,
      idFactory: () => ids.shift() ?? '0190f000-0000-7000-8000-000000000299',
    });
    const key = first.keyFor(draftId, 1, 'SCOPE', fingerprint);

    expect(first.keyFor(draftId, 1, 'SCOPE', fingerprint)).toBe(key);
    expect(first.keyFor(draftId, 1, 'SCOPE', changedFingerprint)).not.toBe(key);
    const reopened = createBuildWizardIdempotencyKeyStore({ storage });
    expect(reopened.keyFor(draftId, 1, 'SCOPE', fingerprint)).toBe(key);

    first.clear(draftId, 1, 'SCOPE', fingerprint);
    expect(first.keyFor(draftId, 1, 'SCOPE', fingerprint)).not.toBe(key);
  });

  it('reuses the exact key after ambiguous transport and rotates after a confirmed save', async () => {
    const { storage, values } = memoryStorage();
    const ids = ['0190f000-0000-7000-8000-000000000203', '0190f000-0000-7000-8000-000000000204'];
    const keyStore = createBuildWizardIdempotencyKeyStore({
      storage,
      idFactory: () => ids.shift() ?? '0190f000-0000-7000-8000-000000000299',
    });
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      attempt += 1;
      if (attempt === 1) throw new TypeError('synthetic connection reset');
      return response({ ...draft('SCOPE', 2), updatedAt: '2026-08-30T22:31:00.000Z' });
    });
    const input = {
      draft: draft(),
      step: 'SCOPE' as const,
      currentStep: 'SCOPE' as const,
      data: draft().sections.scope,
      explicitUnknowns: [],
    };

    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).resolves.toMatchObject({ version: 2 });

    const firstKey = new Headers(requests[0]?.headers).get('idempotency-key');
    const retryKey = new Headers(requests[1]?.headers).get('idempotency-key');
    expect(requests[0]?.method).toBe('PUT');
    expect(requests[1]?.method).toBe('PUT');
    expect(firstKey).toBeTruthy();
    expect(retryKey).toBe(firstKey);
    expect(values.size).toBe(0);
  });

  it('normalizes editable list buffers only when constructing the saved request', async () => {
    let submittedBody: { data: unknown } | undefined;
    const fetchImpl = mockFetch(async (_input, init) => {
      submittedBody = JSON.parse(String(init?.body)) as { data: unknown };
      const saved = draft('PRODUCT', 2);
      return response({
        ...saved,
        sections: { ...saved.sections, product: submittedBody.data },
        updatedAt: '2026-08-30T22:31:00.000Z',
      });
    });
    const initial = draft('PRODUCT');

    await saveBuildInitiationStep(
      {
        draft: initial,
        step: 'PRODUCT',
        currentStep: 'PRODUCT',
        data: {
          partNumber: null,
          revision: null,
          quantity: null,
          serialLotStrategy: null,
          material: null,
          drawingReferences: [' Drawing 100 ', ''],
          specificationReferences: ['Specification with spaces', '  '],
        },
        explicitUnknowns: [],
      },
      {
        fetchImpl,
        keyStore: createBuildWizardIdempotencyKeyStore({ storage: memoryStorage().storage }),
        responseBinding,
      },
    );

    expect(submittedBody).toMatchObject({
      data: {
        drawingReferences: ['Drawing 100'],
        specificationReferences: ['Specification with spaces'],
      },
    });
  });

  it('treats schema-valid save confirmations that do not match the command as ambiguous', async () => {
    const initial = draft();
    const valid = {
      ...draft('PRODUCT', 2),
      updatedAt: '2026-08-30T22:31:00.000Z',
    };
    const alternateId = '0190f000-0000-7000-8000-000000000301';
    const alternateOrganizationId = '0190f000-0000-7000-8000-000000000302';
    const alternatePersonId = '0190f000-0000-7000-8000-000000000303';
    const alternateProgramId = '0190f000-0000-7000-8000-000000000304';
    const mismatches = [
      { ...valid, id: alternateId },
      { ...valid, organizationId: alternateOrganizationId },
      { ...valid, updatedByPersonId: alternatePersonId },
      {
        ...valid,
        programId: alternateProgramId,
        sections: {
          ...valid.sections,
          scope: { ...valid.sections.scope, programId: alternateProgramId },
        },
      },
      { ...valid, version: 3 },
      { ...valid, currentStep: 'SCOPE' as const },
      {
        ...valid,
        sections: {
          ...valid.sections,
          scope: { ...valid.sections.scope, projectName: 'Unrequested server value' },
        },
      },
      {
        ...valid,
        explicitUnknowns: [
          {
            path: 'scope.customerReference' as const,
            reason: 'Unrequested unknown.',
            resolutionOwnerPersonId: alternatePersonId,
            resolutionPlan: null,
          },
        ],
      },
    ];

    for (const mismatch of mismatches) {
      const { storage, values } = memoryStorage();
      const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
      const fetchImpl = mockFetch(async () => response(mismatch));

      await expect(
        saveBuildInitiationStep(
          {
            draft: initial,
            step: 'SCOPE',
            currentStep: 'PRODUCT',
            data: initial.sections.scope,
            explicitUnknowns: [],
          },
          { fetchImpl, keyStore, responseBinding },
        ),
      ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
      expect(values.size).toBe(1);
    }
  });

  it('retains the save key after a mismatched success and reuses it for an exact retry', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      attempt += 1;
      const saved = { ...draft('PRODUCT', 2), updatedAt: '2026-08-30T22:31:00.000Z' };
      return response(attempt === 1 ? { ...saved, currentStep: 'SCOPE' } : saved);
    });
    const initial = draft();
    const input = {
      draft: initial,
      step: 'SCOPE' as const,
      currentStep: 'PRODUCT' as const,
      data: initial.sections.scope,
      explicitUnknowns: [],
    };

    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).resolves.toMatchObject({ currentStep: 'PRODUCT', version: 2 });
    expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
    expect(values.size).toBe(0);
  });

  it('uses a different key when an ambiguous request body changes', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
    const requests: RequestInit[] = [];
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      throw new TypeError('synthetic connection reset');
    });
    const initial = draft();
    const firstInput = {
      draft: initial,
      step: 'SCOPE' as const,
      currentStep: 'SCOPE' as const,
      data: initial.sections.scope,
      explicitUnknowns: [],
    };
    const changedInput = {
      ...firstInput,
      data: { ...initial.sections.scope, projectName: 'Changed unsaved project' },
    };

    await expect(
      saveBuildInitiationStep(firstInput, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
    await expect(
      saveBuildInitiationStep(changedInput, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).not.toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
    expect(values.size).toBe(2);
  });

  it('preserves the exact key after a retriable server response', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
    const requests: RequestInit[] = [];
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      return response({ message: 'synthetic upstream timeout' }, 503);
    });
    const initial = draft();
    const input = {
      draft: initial,
      step: 'SCOPE' as const,
      currentStep: 'SCOPE' as const,
      data: initial.sections.scope,
      explicitUnknowns: [],
    };

    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
    expect(values.size).toBe(1);
  });

  it('keeps a stale draft mounted on VERSION_CONFLICT and does not misreport success', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
    const fetchImpl = mockFetch(async () =>
      response(
        {
          statusCode: 409,
          code: 'VERSION_CONFLICT',
          message: 'The submitted draft version is stale.',
          correlationId: null,
          details: {},
        },
        409,
      ),
    );

    await expect(
      saveBuildInitiationStep(
        {
          draft: draft(),
          step: 'SCOPE',
          currentStep: 'PRODUCT',
          data: draft().sections.scope,
          explicitUnknowns: [],
        },
        { fetchImpl, keyStore, responseBinding },
      ),
    ).rejects.toMatchObject({
      name: 'BuildWizardApiError',
      code: 'VERSION_CONFLICT',
      message: expect.stringContaining('remain on this page'),
    });
    expect(values.size).toBe(0);
  });

  it('keeps unsaved state and exact request identity across reauthentication', async () => {
    const { storage } = memoryStorage();
    const keyStore = createBuildWizardIdempotencyKeyStore({ storage });
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      attempt += 1;
      if (attempt === 1) {
        return response(
          {
            statusCode: 401,
            code: 'UNAUTHENTICATED',
            message: 'Session expired.',
            correlationId: null,
            details: {},
          },
          401,
        );
      }
      return response({ ...draft('SCOPE', 2), updatedAt: '2026-08-30T22:31:00.000Z' });
    });
    const input = {
      draft: draft(),
      step: 'SCOPE' as const,
      currentStep: 'SCOPE' as const,
      data: draft().sections.scope,
      explicitUnknowns: [],
    };

    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).rejects.toMatchObject({
      name: 'BuildWizardSessionExpiredError',
      loginHref: `/login?next=${encodeURIComponent(`/projects/builds/${draftId}`)}`,
    });
    await expect(
      saveBuildInitiationStep(input, { fetchImpl, keyStore, responseBinding }),
    ).resolves.toMatchObject({ version: 2 });
    expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
  });

  it('parses validation readiness without invoking a release endpoint', async () => {
    const fetchImpl = mockFetch(async (input, init) => {
      expect(String(input)).toBe(`/api/build-initiations/${draftId}/validate`);
      expect(init?.method).toBe('POST');
      return response({
        contractVersion: 1,
        buildInitiationId: draftId,
        organizationId,
        programId,
        validatedVersion: 1,
        validatedByPersonId: personId,
        readyForRelease: true,
        releaseAuthorized: true,
        completedSteps: [
          'SCOPE',
          'PRODUCT',
          'CONTROLS',
          'TEAM',
          'SOURCES',
          'PROCESS',
          'QUALITY',
          'REVIEW_RELEASE',
        ],
        explicitUnknownCount: 0,
        issues: [],
        acknowledgedUnknownPaths: [],
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
      });
    });

    await expect(
      validateBuildInitiationDraft(draft(), { fetchImpl, responseBinding }),
    ).resolves.toMatchObject({ readyForRelease: true, validatedVersion: 1 });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it.each([
    ['another draft', '0190f000-0000-7000-8000-000000000399', 1],
    ['another version', draftId, 2],
  ] as const)('rejects a validation confirmation for %s', async (_case, responseId, version) => {
    const fetchImpl = mockFetch(async () =>
      response({
        contractVersion: 1,
        buildInitiationId: responseId,
        organizationId,
        programId,
        validatedVersion: version,
        validatedByPersonId: personId,
        readyForRelease: false,
        releaseAuthorized: true,
        completedSteps: ['SCOPE'],
        explicitUnknownCount: 0,
        issues: [
          {
            code: 'MISSING_SECTION',
            path: 'product',
            message: 'Complete the product section.',
          },
        ],
        acknowledgedUnknownPaths: [],
        draftDigestSha256: 'a'.repeat(64),
        validationDigestSha256: 'b'.repeat(64),
      }),
    );

    await expect(
      validateBuildInitiationDraft(draft(), { fetchImpl, responseBinding }),
    ).rejects.toBeInstanceOf(BuildWizardAmbiguousTransportError);
  });

  it('keeps typed confirmed API errors distinct from ambiguous transport', () => {
    const error = new BuildWizardApiError(403, 'FORBIDDEN', 'Not authorized.');
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN', message: 'Not authorized.' });
    expect(error).not.toBeInstanceOf(BuildWizardAmbiguousTransportError);
  });
});
