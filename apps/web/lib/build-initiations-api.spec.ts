// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { BuildInitiationDraft } from '@forgeops/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  buildInitiationsApiOrigin,
  buildInitiationsApiRequest,
  fetchBuildInitiation,
  fetchBuildInitiationDirectory,
  fetchBuildInitiationPrograms,
  fetchBuildInitiationReleaseReceipt,
  fetchBuildInitiations,
} from './build-initiations-api';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const alternateOrganizationId = '0190f000-0000-7000-8000-000000000002';
const programId = '0190f000-0000-7000-8000-000000000080';
const draftId = '0190f000-0000-7000-8000-000000000180';
const personId = '0190f000-0000-7000-8000-000000000026';
const timestamp = '2026-08-30T22:00:00.000Z';

function draft(overrides: Partial<BuildInitiationDraft> = {}): BuildInitiationDraft {
  const fixture: BuildInitiationDraft = {
    id: draftId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT',
    currentStep: 'SCOPE',
    version: 1,
    sections: {
      scope: {
        programId,
        projectName: 'Synthetic build',
        projectDescription: null,
        customerReference: null,
        contractReference: null,
        intendedUse: null,
        criticality: null,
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
    createdAt: timestamp,
    updatedAt: timestamp,
    releasedAt: null,
  };
  return { ...fixture, ...overrides };
}

function releaseReceipt(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    contractVersion: 1,
    buildId: '0190f000-0000-7000-8000-000000000190',
    organizationId,
    programId,
    projectId: '0190f000-0000-7000-8000-000000000191',
    buildInitiationId: draftId,
    releasedInitiationVersion: 9,
    draftDigestSha256: 'a'.repeat(64),
    validationDigestSha256: 'b'.repeat(64),
    releasedByPersonId: personId,
    releasedAt: '2026-08-30T22:15:00.000Z',
    bindings: {
      sourceSetId: '0190f000-0000-7000-8000-000000000200',
      tailoringEffortId: '0190f000-0000-7000-8000-000000000201',
      processAssuranceCaseId: '0190f000-0000-7000-8000-000000000202',
      workPlanId: '0190f000-0000-7000-8000-000000000203',
      travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000204',
    },
    ...overrides,
  };
}

describe('BUILD-02 server API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('accepts an exact HTTPS origin and forwards only the host session with no-store', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));

    await buildInitiationsApiRequest('/build-initiations', 'synthetic-session', { method: 'GET' });

    expect(buildInitiationsApiOrigin()).toBe('https://api.forgeops.invalid');
    expect(fetchMock).toHaveBeenCalledWith(
      new URL('https://api.forgeops.invalid/api/v1/build-initiations'),
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: { cookie: 'forgeops_session=synthetic-session' },
      }),
    );
  });

  it('rejects insecure, credentialed, path-bearing, and protocol-relative origins or paths', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const origin of [
      'http://api.forgeops.invalid',
      'https://user:secret@api.forgeops.invalid',
      'https://api.forgeops.invalid/proxy',
    ]) {
      vi.stubEnv('FORGEOPS_API_ORIGIN', origin);
      expect(() => buildInitiationsApiOrigin()).toThrow('exact HTTPS origin');
    }

    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    await expect(buildInitiationsApiRequest('//evil.invalid', 'synthetic-session')).rejects.toThrow(
      'absolute application paths',
    );
    for (const unsafePath of [
      '/../auth/me',
      '/%2e%2e/auth/me',
      '/build-initiations?release=true',
      '/build-initiations#release',
      '/build-initiations\\..\\auth',
      '/build-initiations/%2fadmin',
    ]) {
      await expect(buildInitiationsApiRequest(unsafePath, 'synthetic-session')).rejects.toThrow(
        'absolute application paths',
      );
    }
  });

  it('allows loopback HTTP only behind the explicit local-verification flag', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'http://localhost:4000');
    vi.stubEnv('FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS', 'false');
    expect(() => buildInitiationsApiOrigin()).toThrow('exact HTTPS origin');

    vi.stubEnv('FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS', 'true');
    expect(buildInitiationsApiOrigin()).toBe('http://localhost:4000');
  });

  it('rejects an upstream success body that does not satisfy the strict draft contract', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ id: 'not-a-build-initiation-contract' }),
    );

    await expect(
      fetchBuildInitiation('synthetic-session', draftId, organizationId),
    ).rejects.toThrow();
  });

  it('canonicalizes an uppercase UUID selector before request and response binding', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    const canonicalId = '0190fabc-0000-7000-8000-000000000180';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json(draft({ id: canonicalId })));

    await expect(
      fetchBuildInitiation('synthetic-session', canonicalId.toUpperCase(), organizationId),
    ).resolves.toMatchObject({ id: canonicalId });
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(`https://api.forgeops.invalid/api/v1/build-initiations/${canonicalId}`),
      expect.any(Object),
    );
  });

  it.each([
    ['another requested resource', { id: '0190f000-0000-7000-8000-000000000181' }],
    ['another authenticated organization', { organizationId: alternateOrganizationId }],
  ] as const)('rejects a schema-valid detail response bound to %s', async (_case, mismatch) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(draft(mismatch)));

    await expect(
      fetchBuildInitiation('synthetic-session', draftId, organizationId),
    ).rejects.toThrow();
  });

  it('recovers only the exact tenant/program/version-bound immutable release receipt', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    const releasedDraft = draft({
      state: 'RELEASED',
      version: 9,
      releasedAt: '2026-08-30T22:15:00.000Z',
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json(releaseReceipt()));

    await expect(
      fetchBuildInitiationReleaseReceipt('synthetic-session', releasedDraft),
    ).resolves.toEqual(releaseReceipt());
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(`https://api.forgeops.invalid/api/v1/build-initiations/${draftId}/release-receipt`),
      expect.objectContaining({ cache: 'no-store' }),
    );

    fetchMock.mockResolvedValueOnce(
      Response.json(releaseReceipt({ programId: '0190f000-0000-7000-8000-000000000081' })),
    );
    await expect(
      fetchBuildInitiationReleaseReceipt('synthetic-session', releasedDraft),
    ).rejects.toThrow('different BUILD-02 revision');
  });

  it('rejects schema-valid list, program, and directory responses from another organization', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ drafts: [draft({ organizationId: alternateOrganizationId })] }),
      )
      .mockResolvedValueOnce(
        Response.json({
          programs: [
            {
              id: programId,
              organizationId: alternateOrganizationId,
              name: 'Other synthetic program',
              description: 'Synthetic cross-tenant contract fixture.',
              status: 'ACTIVE',
              createdAt: timestamp,
              updatedAt: timestamp,
              projects: [],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          sites: [],
          roles: [],
          people: [
            {
              id: personId,
              organizationId: alternateOrganizationId,
              displayName: 'Other Synthetic Person',
              email: 'other.person@example.invalid',
              title: null,
              department: null,
              managerPersonId: null,
              siteId: null,
              status: 'ACTIVE',
              skillsAndQualifications: {},
              availabilityRules: {},
              exportControlEligibility: null,
              roleKeys: ['ENGINEER'],
              createdAt: timestamp,
              updatedAt: timestamp,
            },
          ],
        }),
      );

    await expect(fetchBuildInitiations('synthetic-session', organizationId)).rejects.toThrow(
      'authenticated tenant',
    );
    await expect(fetchBuildInitiationPrograms('synthetic-session', organizationId)).rejects.toThrow(
      'authenticated tenant',
    );
    await expect(
      fetchBuildInitiationDirectory('synthetic-session', organizationId),
    ).rejects.toThrow('authenticated tenant');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
