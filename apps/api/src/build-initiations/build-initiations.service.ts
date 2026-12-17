// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  BuildCompletenessReportSchema,
  BuildInitiationCreateRequestSchema,
  BuildInitiationReleaseReceiptSchema,
  BuildInitiationReleaseRequestSchema,
  BuildInitiationStepSchema,
  BuildInitiationStepUpdateRequestSchema,
  BuildInitiationValidateRequestSchema,
  BuildMutationIdempotencyKeySchema,
  collectBuildInitiationReferencedPeople,
  evaluateBuildInitiationReadiness,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type BuildCompletenessReport,
  type BuildInitiationDraft,
  type BuildInitiationList,
  type BuildInitiationReleaseReceipt,
  type BuildInitiationStep,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { BUILD_INITIATIONS_STORE, type BuildInitiationsStore } from './build-initiations.store';

const READ_ACTION = 'build.initiation.read' as PolicyAction;
const CREATE_ACTION = 'build.initiation.create' as PolicyAction;
const UPDATE_ACTION = 'build.initiation.update' as PolicyAction;
const VALIDATE_ACTION = 'build.initiation.validate' as PolicyAction;
const RELEASE_ACTION = 'build.initiation.release' as PolicyAction;
const UUID_SCHEMA = BuildInitiationCreateRequestSchema.shape.scope.shape.programId;

@Injectable()
export class BuildInitiationsService {
  constructor(
    @Inject(BUILD_INITIATIONS_STORE)
    private readonly store: BuildInitiationsStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async list(principal: AuthenticatedPrincipal): Promise<BuildInitiationList> {
    this.authorize(principal, READ_ACTION);
    return { drafts: await this.store.list(principal.organizationId) };
  }

  async get(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
  ): Promise<BuildInitiationDraft> {
    this.authorize(principal, READ_ACTION);
    const id = this.requireUuid(buildInitiationId);
    return this.requireDraft(await this.store.get(principal.organizationId, id));
  }

  async getReleaseReceipt(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
  ): Promise<BuildInitiationReleaseReceipt> {
    this.authorize(principal, READ_ACTION);
    const id = this.requireUuid(buildInitiationId);
    const [draft, receipt] = await Promise.all([
      this.store.get(principal.organizationId, id),
      this.store.getReleaseReceipt(principal.organizationId, id),
    ]);
    if (!draft || !receipt) {
      throw new ForgeOpsError('NOT_FOUND', 'The released build receipt is unavailable.');
    }
    const parsed = BuildInitiationReleaseReceiptSchema.safeParse(receipt);
    if (
      draft.state !== 'RELEASED' ||
      !parsed.success ||
      parsed.data.organizationId !== principal.organizationId ||
      parsed.data.programId !== draft.programId ||
      parsed.data.buildInitiationId !== draft.id ||
      parsed.data.releasedInitiationVersion !== draft.version ||
      parsed.data.releasedAt !== draft.releasedAt
    ) {
      throw new ForgeOpsError('INTERNAL', 'The persisted BUILD-02 release receipt is invalid.');
    }
    return parsed.data;
  }

  async create(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ): Promise<BuildInitiationDraft> {
    this.authorize(principal, CREATE_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(BuildInitiationCreateRequestSchema, request);
    const draft = await this.store.create({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      buildInitiationId: uuidv7(),
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
      request: parsed,
    });

    if (!draft) {
      throw new ForgeOpsError('NOT_FOUND', 'The selected program is unavailable.');
    }
    return draft;
  }

  async updateStep(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
    routeStep: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<BuildInitiationDraft> {
    this.authorize(principal, UPDATE_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const id = this.requireUuid(buildInitiationId);
    const step = this.requireStep(routeStep);
    const parsed = parseRequest(BuildInitiationStepUpdateRequestSchema, request);

    if (parsed.step !== step) {
      throw new ForgeOpsError('BAD_REQUEST', 'The route step must match the request step.');
    }

    const result = await this.store.updateStep({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      buildInitiationId: id,
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({ buildInitiationId: id, step, request: parsed }),
      request: parsed,
    });

    switch (result.status) {
      case 'UPDATED':
        return result.draft;
      case 'NOT_FOUND':
        throw new ForgeOpsError('NOT_FOUND', 'The build initiation is unavailable.');
      case 'VERSION_CONFLICT':
        throw new ForgeOpsError('VERSION_CONFLICT', 'The build initiation version is stale.', {
          expectedVersion: parsed.expectedVersion,
          currentVersion: result.currentVersion,
        });
      case 'NOT_DRAFT':
        throw new ForgeOpsError('CONFLICT', 'Released build initiations are immutable.');
    }
  }

  async validate(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
    request: unknown,
  ): Promise<BuildCompletenessReport> {
    this.authorize(principal, VALIDATE_ACTION);
    const id = this.requireUuid(buildInitiationId);
    const parsed = parseRequest(BuildInitiationValidateRequestSchema, request);
    const draft = this.requireDraft(await this.store.get(principal.organizationId, id));

    if (draft.state !== 'DRAFT') {
      throw new ForgeOpsError('CONFLICT', 'Released build initiations cannot be validated.');
    }

    if (draft.version !== parsed.expectedVersion) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'The build initiation version is stale.', {
        expectedVersion: parsed.expectedVersion,
        currentVersion: draft.version,
      });
    }

    const releaseAuthorized =
      this.policy.decide({
        principal,
        action: RELEASE_ACTION,
        resource: { organizationId: principal.organizationId },
      }).effect === 'ALLOW';

    const referencedPersonIds = collectBuildInitiationReferencedPeople(draft).map(
      ({ personId }) => personId,
    );
    const referenceAvailability = await this.store.getReferenceAvailability({
      organizationId: principal.organizationId,
      programId: draft.programId,
      personIds: referencedPersonIds,
    });

    return evaluateBuildInitiationReadiness({
      draft,
      validatedByPersonId: principal.personId,
      releaseAuthorized,
      referenceAvailability,
      hashCanonicalJson,
    });
  }

  async release(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<BuildInitiationReleaseReceipt> {
    // Authorize before identifier parsing or persistence so denied callers
    // cannot distinguish missing, cross-tenant, released, or stale records.
    this.authorize(principal, RELEASE_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const id = this.requireUuid(buildInitiationId);
    const parsed = parseRequest(BuildInitiationReleaseRequestSchema, request);
    const result = await this.store.release({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      buildInitiationId: id,
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        buildInitiationId: id,
        request: parsed,
      }),
      request: parsed,
    });

    switch (result.status) {
      case 'RELEASED': {
        const persistedInitiation = this.requireDraft(
          await this.store.get(principal.organizationId, id),
        );
        return this.requireReleaseReceiptCorrespondence(
          principal,
          id,
          persistedInitiation,
          parsed,
          result.receipt,
        );
      }
      case 'NOT_FOUND':
        throw new ForgeOpsError('NOT_FOUND', 'The build initiation is unavailable.');
      case 'NOT_DRAFT':
        throw new ForgeOpsError('CONFLICT', 'Only draft build initiations can be released.', {
          rejectionCode: 'NOT_DRAFT',
        });
      case 'PROJECT_CONFLICT':
        throw new ForgeOpsError(
          'CONFLICT',
          'A project with the requested BUILD-02 project identity already exists.',
          { rejectionCode: 'PROJECT_NAME_CONFLICT' },
        );
      case 'VERSION_CONFLICT':
        throw new ForgeOpsError('VERSION_CONFLICT', 'The build initiation version is stale.', {
          expectedVersion: parsed.expectedVersion,
          currentVersion: result.currentVersion,
        });
      case 'NOT_READY': {
        const report = BuildCompletenessReportSchema.safeParse(result.report);
        if (
          !report.success ||
          report.data.organizationId !== principal.organizationId ||
          report.data.buildInitiationId !== id ||
          report.data.validatedByPersonId !== principal.personId ||
          report.data.validatedVersion !== parsed.expectedVersion ||
          report.data.draftDigestSha256 !== parsed.draftDigestSha256
        ) {
          throw new ForgeOpsError(
            'INTERNAL',
            'The persisted BUILD-02 readiness report is invalid.',
          );
        }
        throw new ForgeOpsError('VALIDATION', 'The build initiation is not ready for release.', {
          rejectionCode: 'NOT_READY',
          report: report.data,
        });
      }
      case 'DIGEST_MISMATCH':
        throw new ForgeOpsError(
          'VALIDATION',
          'The validated build initiation no longer matches the release request.',
          { rejectionCode: 'DIGEST_MISMATCH', digest: result.digest },
        );
      case 'IDEMPOTENCY_MISMATCH':
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'The Idempotency-Key was already used for a different BUILD-02 release request.',
        );
      case 'IDEMPOTENCY_INCOMPLETE':
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The idempotent BUILD-02 release is incomplete.',
          { rejectionCode: 'IDEMPOTENCY_INCOMPLETE' },
        );
    }
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    // Wizard team assignments are draft content, never an authorization source.
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private requireIdempotencyKey(key: string): string {
    const parsed = BuildMutationIdempotencyKeySchema.safeParse(key);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'BUILD-02 mutations require an Idempotency-Key between 8 and 200 safe characters.',
      );
    }
    return parsed.data;
  }

  private requireUuid(value: string): string {
    const parsed = UUID_SCHEMA.safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'Build initiation must be a UUID.');
    }
    return parsed.data.toLowerCase();
  }

  private requireStep(value: string): BuildInitiationStep {
    const parsed = BuildInitiationStepSchema.safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'Build initiation step is invalid.');
    }
    return parsed.data;
  }

  private requireDraft(draft: BuildInitiationDraft | null): BuildInitiationDraft {
    if (!draft) {
      throw new ForgeOpsError('NOT_FOUND', 'The build initiation is unavailable.');
    }
    return draft;
  }

  private requireReleaseReceiptCorrespondence(
    principal: AuthenticatedPrincipal,
    buildInitiationId: string,
    persistedInitiation: BuildInitiationDraft,
    request: ReturnType<typeof BuildInitiationReleaseRequestSchema.parse>,
    receipt: BuildInitiationReleaseReceipt,
  ): BuildInitiationReleaseReceipt {
    const parsed = BuildInitiationReleaseReceiptSchema.safeParse(receipt);
    if (
      !parsed.success ||
      persistedInitiation.state !== 'RELEASED' ||
      parsed.data.organizationId !== principal.organizationId ||
      parsed.data.programId !== persistedInitiation.programId ||
      parsed.data.buildInitiationId !== buildInitiationId ||
      parsed.data.releasedByPersonId !== principal.personId ||
      parsed.data.releasedInitiationVersion !== request.expectedVersion + 1 ||
      parsed.data.releasedInitiationVersion !== persistedInitiation.version ||
      parsed.data.releasedAt !== persistedInitiation.releasedAt ||
      parsed.data.draftDigestSha256 !== request.draftDigestSha256 ||
      parsed.data.validationDigestSha256 !== request.validationDigestSha256
    ) {
      throw new ForgeOpsError('INTERNAL', 'The persisted BUILD-02 release receipt is invalid.');
    }
    return parsed.data;
  }
}
