// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

import {
  ApiErrorSchema,
  AuthenticatedPrincipalSchema,
  BuildInitiationDraftSchema,
  BuildInitiationListSchema,
  BuildInitiationReleaseReceiptSchema,
  DirectorySnapshotSchema,
  ProgramPortfolioSchema,
  type AuthenticatedPrincipal,
  type BuildInitiationDraft,
  type BuildInitiationList,
  type BuildInitiationReleaseReceipt,
  type DirectorySnapshot,
  type ProgramPortfolio,
} from '@forgeops/shared';

import { ForgeOpsApiError } from './forgeops-api';

export async function buildInitiationsApiRequest(
  path: string,
  sessionToken: string,
  init?: RequestInit,
): Promise<Response> {
  if (!isSafeBuildInitiationsApiPath(path)) {
    throw new Error('BUILD-02 API paths must be absolute application paths.');
  }

  const origin = buildInitiationsApiOrigin();
  const target = new URL(`/api/v1${path}`, `${origin}/`);
  if (target.origin !== origin || !target.pathname.startsWith('/api/v1/')) {
    throw new Error('BUILD-02 API paths must remain beneath /api/v1/.');
  }

  return fetch(target, {
    ...init,
    cache: 'no-store',
    headers: {
      ...init?.headers,
      cookie: `forgeops_session=${sessionToken}`,
    },
  });
}

function isSafeBuildInitiationsApiPath(path: string): boolean {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('?') ||
    path.includes('#')
  ) {
    return false;
  }

  return path
    .slice(1)
    .split('/')
    .every((segment) => {
      try {
        const decoded = decodeURIComponent(segment);
        return (
          decoded !== '.' && decoded !== '..' && !decoded.includes('/') && !decoded.includes('\\')
        );
      } catch {
        return false;
      }
    });
}

export function buildInitiationsApiOrigin(): string {
  const configured =
    process.env['FORGEOPS_API_ORIGIN'] ??
    process.env['NEXT_PUBLIC_API_ORIGIN'] ??
    (process.env['NODE_ENV'] === 'production' ? '' : 'http://localhost:4000');

  try {
    const parsed = new URL(configured);
    const localHttp =
      process.env['FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS'] === 'true' &&
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (
      (parsed.protocol !== 'https:' && !localHttp) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error('invalid origin');
    }
    return parsed.origin;
  } catch {
    throw new Error('FORGEOPS_API_ORIGIN must be an exact HTTPS origin.');
  }
}

export async function fetchBuildInitiations(
  sessionToken: string,
  expectedOrganizationId: string,
): Promise<BuildInitiationList> {
  const list = BuildInitiationListSchema.parse(
    await readApiJson(await buildInitiationsApiRequest('/build-initiations', sessionToken)),
  );
  assertOrganizationBound(
    list.drafts.every(({ organizationId }) => organizationId === expectedOrganizationId),
  );
  return list;
}

export async function fetchBuildInitiationPrincipal(
  sessionToken: string,
): Promise<AuthenticatedPrincipal> {
  return AuthenticatedPrincipalSchema.parse(
    await readApiJson(await buildInitiationsApiRequest('/auth/me', sessionToken)),
  );
}

export async function fetchBuildInitiationPrograms(
  sessionToken: string,
  expectedOrganizationId: string,
): Promise<ProgramPortfolio> {
  const portfolio = ProgramPortfolioSchema.parse(
    await readApiJson(await buildInitiationsApiRequest('/programs', sessionToken)),
  );
  assertOrganizationBound(
    portfolio.programs.every(
      (program) =>
        program.organizationId === expectedOrganizationId &&
        program.projects.every(
          (project) =>
            project.organizationId === expectedOrganizationId && project.programId === program.id,
        ),
    ),
  );
  return portfolio;
}

export async function fetchBuildInitiationDirectory(
  sessionToken: string,
  expectedOrganizationId: string,
): Promise<DirectorySnapshot> {
  const directory = DirectorySnapshotSchema.parse(
    await readApiJson(await buildInitiationsApiRequest('/directory', sessionToken)),
  );
  assertOrganizationBound(
    [...directory.sites, ...directory.people, ...directory.roles].every(
      ({ organizationId }) => organizationId === expectedOrganizationId,
    ),
  );
  return directory;
}

export async function fetchBuildInitiation(
  sessionToken: string,
  buildInitiationId: string,
  expectedOrganizationId: string,
): Promise<BuildInitiationDraft> {
  const canonicalBuildInitiationId = BuildInitiationDraftSchema.shape.id
    .parse(buildInitiationId)
    .toLowerCase();
  const draft = BuildInitiationDraftSchema.parse(
    await readApiJson(
      await buildInitiationsApiRequest(
        `/build-initiations/${encodeURIComponent(canonicalBuildInitiationId)}`,
        sessionToken,
      ),
    ),
  );
  if (draft.id !== canonicalBuildInitiationId) {
    throw new Error('ForgeOps API returned a BUILD-02 response for a different resource.');
  }
  assertOrganizationBound(draft.organizationId === expectedOrganizationId);
  return draft;
}

export async function fetchBuildInitiationReleaseReceipt(
  sessionToken: string,
  draft: BuildInitiationDraft,
): Promise<BuildInitiationReleaseReceipt> {
  const receipt = BuildInitiationReleaseReceiptSchema.parse(
    await readApiJson(
      await buildInitiationsApiRequest(
        `/build-initiations/${encodeURIComponent(draft.id)}/release-receipt`,
        sessionToken,
      ),
    ),
  );
  assertOrganizationBound(receipt.organizationId === draft.organizationId);
  if (
    receipt.buildInitiationId !== draft.id ||
    receipt.programId !== draft.programId ||
    receipt.releasedInitiationVersion !== draft.version ||
    receipt.releasedAt !== draft.releasedAt
  ) {
    throw new Error('ForgeOps API returned a release receipt for a different BUILD-02 revision.');
  }
  return receipt;
}

function assertOrganizationBound(bound: boolean): asserts bound {
  if (!bound) {
    throw new Error('ForgeOps API returned a BUILD-02 response outside the authenticated tenant.');
  }
}

async function readApiJson(response: Response): Promise<unknown> {
  const body = await response.json().catch(() => null);
  if (response.ok) return body;

  const parsed = ApiErrorSchema.safeParse(body);
  if (parsed.success) {
    throw new ForgeOpsApiError(
      response.status,
      parsed.data.message,
      parsed.data.code,
      parsed.data.details,
    );
  }
  throw new ForgeOpsApiError(response.status, `ForgeOps API returned ${String(response.status)}.`);
}
