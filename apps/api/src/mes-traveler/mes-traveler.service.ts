// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES3_SYNTHETIC_VISIBILITY,
  Mes3AssociateErpObservationRequestSchema,
  Mes3CreateTravelerRequestSchema,
  Mes3InstantiateTravelerRequestSchema,
  Mes3ObserveErpRequestSchema,
  Mes3RecordSupersessionDispositionRequestSchema,
  Mes3ReleaseTravelerRevisionRequestSchema,
  Mes3SupersedeTravelerRevisionRequestSchema,
  Mes3UpdateDraftRevisionRequestSchema,
  computeMes3RevisionContentDigest,
  evaluateMes3Cardinality,
  evaluateMes3ErpObservationGate,
  evaluateMes3OperationSequence,
  evaluateMes3ReleasedImmutability,
  evaluateMes3SupersessionDisposition,
  hashCanonicalJson,
  mes3Sha256,
  refuseMes3ErpWrite,
  type AuthenticatedPrincipal,
  type Mes3CreateTravelerRequest,
  type Mes3ErpWorkOrderAssociation,
  type Mes3ErpWorkOrderObservation,
  type Mes3InstantiateTravelerRequest,
  type Mes3ObserveErpRequest,
  type Mes3RecordSupersessionDispositionRequest,
  type Mes3RefusalCode,
  type Mes3ReleaseTravelerRevisionRequest,
  type Mes3SupersedeTravelerRevisionRequest,
  type Mes3SupersessionDisposition,
  type Mes3TravelerDefinition,
  type Mes3TravelerInstance,
  type Mes3TravelerOperationDraft,
  type Mes3TravelerRevision,
  type Mes3TravelerRevisionBinding,
  type Mes3UpdateDraftRevisionRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import {
  MES_ERP_WORK_ORDER_ADAPTER,
  type MesErpWorkOrderAdapterBinding,
} from './mes-erp-adapter.port';
import {
  MES_TRAVELER_STORE,
  type MesTravelerDefinitionDetail,
  type MesTravelerInstanceDetail,
  type MesTravelerStore,
} from './mes-traveler.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

const MES_TRAVELER_SCOPES = {
  create: 'mes.traveler.draft.create',
  update: 'mes.traveler.draft.update',
  release: 'mes.traveler.release',
  successor: 'mes.traveler.successor.create',
  instantiate: 'mes.traveler.instantiate',
  observe: 'mes.traveler.observe_erp',
  associate: 'mes.traveler.associate_erp',
  disposition: 'mes.traveler.disposition',
} as const;

function refusalToError(code: Mes3RefusalCode, message: string): ForgeOpsError {
  if (code === 'SCOPE_MISMATCH') {
    return new ForgeOpsError('NOT_FOUND', 'The traveler resource was not found.', { code });
  }
  if (code === 'IDEMPOTENCY_CONFLICT') {
    return new ForgeOpsError('IDEMPOTENCY_KEY_REUSED', message, { code });
  }
  if (
    code === 'PRODUCTION_RELEASE_FORBIDDEN' ||
    code === 'UNKNOWN_MARKING' ||
    code === 'SEQUENCE_INVALID' ||
    code === 'CARDINALITY_VIOLATION' ||
    code === 'DISPOSITION_INVALID'
  ) {
    return new ForgeOpsError('BAD_REQUEST', message, { code });
  }
  return new ForgeOpsError('CONFLICT', message, { code });
}

function withOperationIds(
  operations: readonly Mes3TravelerOperationDraft[],
): Array<Mes3TravelerOperationDraft & { id: string }> {
  return operations.map((operation) => ({ ...operation, id: uuidv7() }));
}

@Injectable()
export class MesTravelerService {
  constructor(
    @Inject(MES_TRAVELER_STORE) private readonly store: MesTravelerStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(ProgramsService) private readonly programs: ProgramsService,
    @Inject(MES_ERP_WORK_ORDER_ADAPTER)
    private readonly erpBinding: MesErpWorkOrderAdapterBinding,
  ) {}

  async listInstances(principal: AuthenticatedPrincipal, projectId?: string) {
    this.authorize(principal, 'mes.traveler.read');
    const scopedProjectId =
      projectId === undefined ? undefined : this.requireUuid(projectId, 'Project');
    if (scopedProjectId !== undefined) {
      await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    }
    return this.store.listInstances(principal.organizationId, scopedProjectId);
  }

  async createDraft(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ): Promise<{ definition: Mes3TravelerDefinition; revision: Mes3TravelerRevision }> {
    this.authorize(principal, 'mes.traveler.draft');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3CreateTravelerRequestSchema,
      request,
    ) as Mes3CreateTravelerRequest;
    await this.programs.assertProjectInOrganization(principal.organizationId, parsed.projectId);
    const sequence = evaluateMes3OperationSequence(parsed.operations);
    if (!sequence.ok) throw refusalToError(sequence.code, sequence.message);
    const digest = computeMes3RevisionContentDigest({
      processBaselineId: parsed.processBaselineId,
      operations: sequence.value,
    });
    if (!digest.ok) throw refusalToError(digest.code, digest.message);

    const fingerprint = hashCanonicalJson(parsed);
    await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.create,
      idempotencyKey,
      fingerprint,
    );
    return this.store.createDraft({
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      definitionId: uuidv7(),
      revisionId: uuidv7(),
      displayId: parsed.displayId,
      processFamily: parsed.processFamily,
      processBaselineId: parsed.processBaselineId,
      contentDigestSha256: digest.value,
      operations: withOperationIds(sequence.value),
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
  }

  async getDefinition(
    principal: AuthenticatedPrincipal,
    definitionId: string,
  ): Promise<MesTravelerDefinitionDetail> {
    this.authorize(principal, 'mes.traveler.read');
    const detail = await this.store.loadDefinition(principal.organizationId, definitionId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The traveler definition was not found.');
    return detail;
  }

  async getRevision(
    principal: AuthenticatedPrincipal,
    revisionId: string,
  ): Promise<Mes3TravelerRevision> {
    this.authorize(principal, 'mes.traveler.read');
    return this.requireRevision(principal, revisionId);
  }

  async updateDraftRevision(
    principal: AuthenticatedPrincipal,
    revisionId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes3TravelerRevision> {
    this.authorize(principal, 'mes.traveler.draft');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3UpdateDraftRevisionRequestSchema,
      request,
    ) as Mes3UpdateDraftRevisionRequest;
    const fingerprint = hashCanonicalJson({ revisionId, ...parsed });
    const replayRevisionId = await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.update,
      idempotencyKey,
      fingerprint,
    );
    if (replayRevisionId) return this.requireRevision(principal, replayRevisionId);
    const existing = await this.store.loadDraftSeed(principal.organizationId, revisionId);
    if (!existing) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    const immutable = evaluateMes3ReleasedImmutability(existing.state);
    if (!immutable.ok) throw refusalToError(immutable.code, immutable.message);

    if (
      parsed.processFamily !== undefined &&
      existing.processFamily !== null &&
      parsed.processFamily !== existing.processFamily
    ) {
      throw new ForgeOpsError(
        'CONFLICT',
        'Traveler process family is immutable once established.',
        {
          code: 'PROCESS_FAMILY_IMMUTABLE',
        },
      );
    }

    const processFamily = parsed.processFamily ?? existing.processFamily;
    const processBaselineId = parsed.processBaselineId ?? existing.processBaselineId;
    const establishingProcessFamily =
      parsed.processFamily !== undefined && existing.processFamily === null;
    const isBuildIntake =
      existing.originType === 'BUILD_INITIATION' &&
      (existing.processFamily === null ||
        existing.processBaselineId === null ||
        existing.operations.length === 0);
    if (isBuildIntake && (!processFamily || !processBaselineId || !parsed.operations)) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'A build-intake traveler requires processFamily, processBaselineId, and operations before it can enter MES control.',
        { code: 'BUILD_TRAVELER_INTAKE_INCOMPLETE' },
      );
    }
    if (!processBaselineId) {
      throw new ForgeOpsError('BAD_REQUEST', 'Traveler process baseline is required.', {
        code: 'PROCESS_BASELINE_REQUIRED',
      });
    }

    const draftOperations = parsed.operations ?? this.toDraftOperations(existing);
    const sequence = evaluateMes3OperationSequence(draftOperations);
    if (!sequence.ok) throw refusalToError(sequence.code, sequence.message);
    const digest = computeMes3RevisionContentDigest({
      processBaselineId,
      operations: sequence.value,
    });
    if (!digest.ok) throw refusalToError(digest.code, digest.message);

    const updated = await this.store.updateDraftRevision({
      organizationId: principal.organizationId,
      revisionId,
      ...(establishingProcessFamily && parsed.processFamily !== undefined
        ? { processFamily: parsed.processFamily }
        : {}),
      ...(parsed.processBaselineId === undefined
        ? {}
        : { processBaselineId: parsed.processBaselineId }),
      ...(parsed.operations === undefined ? {} : { operations: withOperationIds(sequence.value) }),
      ...(isBuildIntake ? { visibility: MES3_SYNTHETIC_VISIBILITY } : {}),
      contentDigestSha256: digest.value,
      ...(parsed.expectedContentDigestSha256 === undefined
        ? {}
        : { expectedContentDigestSha256: parsed.expectedContentDigestSha256 }),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!updated) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    return updated;
  }

  async releaseRevision(
    principal: AuthenticatedPrincipal,
    revisionId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes3TravelerRevision> {
    this.authorize(principal, 'mes.traveler.release');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3ReleaseTravelerRevisionRequestSchema,
      request,
    ) as Mes3ReleaseTravelerRevisionRequest;
    const fingerprint = hashCanonicalJson({ revisionId, ...parsed });
    const replayRevisionId = await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.release,
      idempotencyKey,
      fingerprint,
    );
    if (replayRevisionId) return this.requireRevision(principal, replayRevisionId);
    const revision = await this.requireRevision(principal, revisionId);
    if (revision.state !== 'DRAFT') {
      throw refusalToError('REVISION_NOT_DRAFT', 'Only draft traveler revisions can be released.');
    }
    if (revision.contentDigestSha256 !== parsed.expectedContentDigestSha256) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Traveler release digest mismatch.');
    }

    const released = await this.store.releaseRevision({
      organizationId: principal.organizationId,
      revisionId,
      expectedContentDigestSha256: parsed.expectedContentDigestSha256,
      relationshipId: uuidv7(),
      relationshipStateEventId: uuidv7(),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!released) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    return released;
  }

  async supersedeRevision(
    principal: AuthenticatedPrincipal,
    revisionId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<{ predecessor: Mes3TravelerRevision; draft: Mes3TravelerRevision }> {
    this.authorize(principal, 'mes.traveler.supersede');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3SupersedeTravelerRevisionRequestSchema,
      request,
    ) as Mes3SupersedeTravelerRevisionRequest;
    const fingerprint = hashCanonicalJson({ revisionId, ...parsed });
    const replayDraftId = await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.successor,
      idempotencyKey,
      fingerprint,
    );
    if (replayDraftId) {
      const [replayPredecessor, replayDraft] = await Promise.all([
        this.requireRevision(principal, revisionId),
        this.requireRevision(principal, replayDraftId),
      ]);
      return { predecessor: replayPredecessor, draft: replayDraft };
    }
    const predecessor = await this.requireRevision(principal, revisionId);
    if (predecessor.state !== 'RELEASED') {
      throw refusalToError(
        'REVISION_NOT_RELEASED',
        'Only a released traveler revision can seed a successor draft.',
      );
    }
    const operations = this.toDraftOperations(predecessor);
    const digest = computeMes3RevisionContentDigest({
      processBaselineId: predecessor.processBaselineId,
      operations,
    });
    if (!digest.ok) throw refusalToError(digest.code, digest.message);
    const result = await this.store.createSuccessorDraft({
      organizationId: principal.organizationId,
      predecessorRevisionId: revisionId,
      newRevisionId: uuidv7(),
      rationale: parsed.rationale,
      contentDigestSha256: digest.value,
      operations: withOperationIds(operations),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    return result;
  }

  async instantiate(
    principal: AuthenticatedPrincipal,
    revisionId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes3TravelerInstance> {
    this.authorize(principal, 'mes.traveler.instantiate');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3InstantiateTravelerRequestSchema,
      request,
    ) as Mes3InstantiateTravelerRequest;
    const cardinality = evaluateMes3Cardinality(parsed);
    if (!cardinality.ok) throw refusalToError(cardinality.code, cardinality.message);
    const fingerprint = hashCanonicalJson({ revisionId, ...parsed });
    const replayInstanceId = await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.instantiate,
      idempotencyKey,
      fingerprint,
    );
    if (replayInstanceId) {
      return (await this.requireInstance(principal, replayInstanceId)).instance;
    }
    const revision = await this.requireRevision(principal, revisionId);
    if (revision.state !== 'RELEASED') {
      throw refusalToError(
        'REVISION_NOT_RELEASED',
        'Traveler instances may only bind a released revision.',
      );
    }
    const instance = await this.store.instantiate({
      organizationId: principal.organizationId,
      revisionId,
      instanceId: uuidv7(),
      bindingId: uuidv7(),
      displayId: parsed.displayId,
      cardinality: parsed.cardinality,
      serializedUnitIdentityId: parsed.serializedUnitIdentityId,
      serializedUnitDisplayId: parsed.serializedUnitDisplayId,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!instance) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    return instance;
  }

  async observeErp(
    principal: AuthenticatedPrincipal,
    instanceId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes3ErpWorkOrderObservation> {
    this.authorize(principal, 'mes.traveler.observe_erp');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes3ObserveErpRequestSchema, request) as Mes3ObserveErpRequest;
    const detail = await this.requireInstance(principal, instanceId);
    const forgeopsCommitTime = new Date().toISOString();
    const writeRefusal = refuseMes3ErpWrite('writeWorkOrder');
    if (writeRefusal.ok !== false || writeRefusal.code !== 'ERP_WRITE_FORBIDDEN') {
      const refused = refuseMes3ErpWrite('writeWorkOrder');
      throw refusalToError(refused.code, refused.message);
    }
    const observation = this.erpBinding.adapter.observeWorkOrder({
      contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'ERP_WORK_ORDER',
      sourceShape: parsed.sourceShape,
      mode: 'READ_ONLY',
      correlationId: uuidv7(),
      idempotencyKey,
      organizationId: principal.organizationId,
      projectId: detail.instance.projectId,
      expectedExternalWorkOrderId: parsed.expectedExternalWorkOrderId,
      forgeopsCommitTime,
    });
    const synchronizationStatus = this.deriveSynchronizationStatus(
      observation.status,
      observation.observedRevision,
      parsed.expectedObservedRevision,
    );
    const fingerprint = hashCanonicalJson({ instanceId, ...parsed });
    await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.observe,
      idempotencyKey,
      fingerprint,
    );
    const persisted = await this.store.observeErp({
      organizationId: principal.organizationId,
      instanceId,
      observationId: uuidv7(),
      adapterContractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      sourceShape: parsed.sourceShape,
      sourceSystem: this.erpBinding.sourceSystem,
      externalWorkOrderId: observation.externalWorkOrderId,
      expectedObservedRevision: parsed.expectedObservedRevision ?? null,
      observedRevision: observation.observedRevision,
      observedStatus: observation.observedStatus,
      observedPartDisplayId: observation.partDisplayId,
      observedQuantity: observation.quantity,
      observedQuantityUnit: observation.quantityUnit,
      observationTime: observation.observationTime.value,
      observationTimeSource: observation.observationTime.source,
      forgeopsCommittedAt: forgeopsCommitTime,
      synchronizationStatus,
      adapterStatus: observation.status,
      snapshotDigestSha256: observation.snapshotDigestSha256,
      correlationId: observation.correlationId,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!persisted) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return persisted;
  }

  async associateErpObservation(
    principal: AuthenticatedPrincipal,
    instanceId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes3ErpWorkOrderAssociation> {
    this.authorize(principal, 'mes.traveler.observe_erp');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes3AssociateErpObservationRequestSchema, request);
    await this.requireInstance(principal, instanceId);
    const observation = await this.store.loadErpObservation(
      principal.organizationId,
      parsed.observationId,
    );
    if (!observation || observation.travelerInstanceId !== instanceId) {
      throw new ForgeOpsError('NOT_FOUND', 'The ERP observation was not found.');
    }
    const gate = evaluateMes3ErpObservationGate({
      adapterStatus: observation.adapterStatus,
      synchronizationStatus: observation.synchronizationStatus,
      externalWorkOrderId: observation.externalWorkOrderId,
      expectedExternalWorkOrderId: parsed.expectedExternalWorkOrderId,
      observedRevision: observation.observedRevision,
      expectedObservedRevision: parsed.expectedObservedRevision,
    });
    if (!gate.ok) throw refusalToError(gate.code, gate.message);

    const fingerprint = hashCanonicalJson({ instanceId, ...parsed });
    await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.associate,
      idempotencyKey,
      fingerprint,
    );
    const association = await this.store.associateErpObservation({
      organizationId: principal.organizationId,
      instanceId,
      observationId: parsed.observationId,
      associationId: uuidv7(),
      expectedExternalWorkOrderId: parsed.expectedExternalWorkOrderId,
      expectedObservedRevision: parsed.expectedObservedRevision ?? null,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!association) throw new ForgeOpsError('NOT_FOUND', 'The ERP observation was not found.');
    return association;
  }

  async recordDisposition(
    principal: AuthenticatedPrincipal,
    instanceId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<{
    disposition: Mes3SupersessionDisposition;
    migrationBinding: Mes3TravelerRevisionBinding | null;
  }> {
    this.authorize(principal, 'mes.traveler.disposition');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes3RecordSupersessionDispositionRequestSchema,
      request,
    ) as Mes3RecordSupersessionDispositionRequest;
    const fingerprint = hashCanonicalJson({ instanceId, ...parsed });
    const replayDispositionId = await this.idempotentResultRef(
      principal.organizationId,
      MES_TRAVELER_SCOPES.disposition,
      idempotencyKey,
      fingerprint,
    );
    if (replayDispositionId) {
      const replayDetail = await this.requireInstance(principal, instanceId);
      const disposition = replayDetail.dispositions.find(
        (candidate) => candidate.id === replayDispositionId,
      );
      if (!disposition) {
        throw new ForgeOpsError('INTERNAL', 'Idempotent disposition result is missing.');
      }
      return {
        disposition,
        migrationBinding:
          replayDetail.revisionBindings.find(
            (binding) => binding.supersessionDispositionId === replayDispositionId,
          ) ?? null,
      };
    }
    const detail = await this.requireInstance(principal, instanceId);
    const fromRevision = await this.requireRevision(principal, parsed.fromRevisionId);
    if (detail.currentBinding.travelerRevisionId !== parsed.fromRevisionId) {
      throw new ForgeOpsError(
        'CONFLICT',
        'Disposition source must equal the current immutable revision binding.',
        { code: 'DISPOSITION_INVALID' },
      );
    }
    const targetRevision = parsed.targetRevisionId
      ? await this.store.loadRevision(principal.organizationId, parsed.targetRevisionId)
      : null;
    const dispositionGate = evaluateMes3SupersessionDisposition({
      disposition: parsed.disposition,
      targetRevisionId: parsed.targetRevisionId,
      fromRevisionState: fromRevision.state,
      fromRevisionDefinitionId: fromRevision.definitionId,
      instanceBoundRevisionId: detail.currentBinding.travelerRevisionId,
      fromRevisionId: parsed.fromRevisionId,
      targetRevisionExists: targetRevision !== null,
      targetRevisionState: targetRevision?.state ?? null,
      targetRevisionDefinitionId: targetRevision?.definitionId ?? null,
    });
    if (!dispositionGate.ok) {
      throw refusalToError(dispositionGate.code, dispositionGate.message);
    }
    const contentDigestSha256 = mes3Sha256({
      disposition: parsed.disposition,
      fromRevisionId: parsed.fromRevisionId,
      targetRevisionId: parsed.targetRevisionId ?? null,
      rationale: parsed.rationale,
      inputDigestSha256: parsed.inputDigestSha256,
    });
    const recorded = await this.store.recordDisposition({
      organizationId: principal.organizationId,
      instanceId,
      dispositionId: uuidv7(),
      migrationBindingId: parsed.disposition === 'MIGRATE_TO_NEW_REVISION' ? uuidv7() : null,
      disposition: parsed.disposition,
      fromRevisionId: parsed.fromRevisionId,
      targetRevisionId: parsed.targetRevisionId ?? null,
      rationale: parsed.rationale,
      authorityRoleKeys: principal.roleKeys,
      inputDigestSha256: parsed.inputDigestSha256,
      contentDigestSha256,
      visibility: MES3_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!recorded) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return recorded;
  }

  async getInstance(
    principal: AuthenticatedPrincipal,
    instanceId: string,
  ): Promise<MesTravelerInstanceDetail> {
    this.authorize(principal, 'mes.traveler.read');
    return this.requireInstance(principal, instanceId);
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const decision = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'forbidden');
    }
  }

  private requireIdempotencyKey(idempotencyKey: string): void {
    const length = idempotencyKey.trim().length;
    if (length < IDEMPOTENCY_KEY_MIN || length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating traveler commands require an Idempotency-Key.',
      );
    }
  }

  private requireUuid(value: string, label: string): string {
    const parsed = z.uuid().safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', `${label} must be a valid UUID.`);
    }
    return parsed.data;
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError(
        'UNAUTHENTICATED',
        'A bound session is required for traveler mutations.',
      );
    }
    return principal.sessionId;
  }

  private async requireRevision(
    principal: AuthenticatedPrincipal,
    revisionId: string,
  ): Promise<Mes3TravelerRevision> {
    const revision = await this.store.loadRevision(principal.organizationId, revisionId);
    if (!revision) throw new ForgeOpsError('NOT_FOUND', 'The traveler revision was not found.');
    return revision;
  }

  private async requireInstance(
    principal: AuthenticatedPrincipal,
    instanceId: string,
  ): Promise<MesTravelerInstanceDetail> {
    const detail = await this.store.loadInstance(principal.organizationId, instanceId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return detail;
  }

  private toDraftOperations(
    revision: Pick<Mes3TravelerRevision, 'operations'>,
  ): Mes3TravelerOperationDraft[] {
    return revision.operations.map((operation) => ({
      sequence: operation.sequence,
      operationKind: operation.operationKind,
      displayId: operation.displayId,
      instructionDocumentId: operation.instructionDocumentId,
      instructionRevisionId: operation.instructionRevisionId,
      mandatory: operation.mandatory,
      predecessorSequences: operation.predecessorSequences,
      processBaseline: operation.processBaseline,
      ...(operation.executionContract ? { executionContract: operation.executionContract } : {}),
    }));
  }

  private async idempotentResultRef(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<string | null> {
    const existing = await this.store.findIdempotentResult(organizationId, scope, key, fingerprint);
    if (existing === 'mismatch') {
      throw new ForgeOpsError(
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different command.',
        { idempotencyKey: key },
      );
    }
    return existing?.resultRef ?? null;
  }

  private deriveSynchronizationStatus(
    adapterStatus: string,
    observedRevision: string | null,
    expectedObservedRevision?: string,
  ): 'CURRENT' | 'STALE' | 'UNRESOLVED' | 'CONTRADICTORY' {
    if (adapterStatus === 'STALE') return 'STALE';
    if (adapterStatus !== 'OK' || !observedRevision) return 'UNRESOLVED';
    if (expectedObservedRevision !== undefined && observedRevision !== expectedObservedRevision) {
      return 'CONTRADICTORY';
    }
    return 'CURRENT';
  }
}
