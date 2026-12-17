// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  MES2A_DISPLAY,
  MES2A_SYNTHETIC_VISIBILITY,
  Mes2aCreateEquipmentAssetRequestSchema,
  Mes2aCreateMethodRevisionRequestSchema,
  Mes2aEvaluateReadinessRequestSchema,
  Mes2aLifecycleTransitionRequestSchema,
  Mes2aObserveAdapterRequestSchema,
  Mes2aOpenHoldRequestSchema,
  Mes2aRecordCalibrationRequestSchema,
  Mes2aRecordMaintenanceRequestSchema,
  Mes2aRecordQualificationRequestSchema,
  Mes2aRecordSetupVerificationRequestSchema,
  Mes2aRecordSubstitutionRequestSchema,
  Mes2aReleaseHoldRequestSchema,
  evaluateMes2aOperationReadiness,
  hashCanonicalJson,
  mes2aAdapterContractVersion,
  refuseMes2aControllerMutation,
  refuseMes2aErpMutation,
  type AuthenticatedPrincipal,
  type Mes2aCreateEquipmentAssetRequest,
  type Mes2aCreateMethodRevisionRequest,
  type Mes2aEvaluateReadinessRequest,
  type Mes2aLifecycleTransitionRequest,
  type Mes2aObserveAdapterRequest,
  type Mes2aOpenHoldRequest,
  type Mes2aReadinessEvaluationInput,
  type Mes2aRecordCalibrationRequest,
  type Mes2aRecordMaintenanceRequest,
  type Mes2aRecordQualificationRequest,
  type Mes2aRecordSetupVerificationRequest,
  type Mes2aRecordSubstitutionRequest,
  type Mes2aReleaseHoldRequest,
  type Mes2aRefusalCode,
  type Mes0EquipmentSnapshot,
  type Mes0FixtureSnapshot,
  type Mes0MetrologySnapshot,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import { MES_EQUIPMENT_STORE, type MesEquipmentStore } from './mes-equipment.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

function refusalToError(code: Mes2aRefusalCode | string, message: string): ForgeOpsError {
  if (code === 'TENANT_PROJECT_MISMATCH' || code === 'UNKNOWN_IDENTITY') {
    return new ForgeOpsError('NOT_FOUND', message, { code });
  }
  return new ForgeOpsError('CONFLICT', message, { code });
}

@Injectable()
export class MesEquipmentService {
  constructor(
    @Inject(MES_EQUIPMENT_STORE) private readonly store: MesEquipmentStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(ProgramsService) private readonly programs: ProgramsService,
  ) {}

  async listAssets(principal: AuthenticatedPrincipal, projectId: string | undefined) {
    this.authorize(principal, 'mes.equipment.read');
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    return this.store.listAssets(principal.organizationId, scopedProjectId);
  }

  async getAsset(principal: AuthenticatedPrincipal, assetId: string) {
    this.authorize(principal, 'mes.equipment.read');
    const detail = await this.store.loadAsset(
      principal.organizationId,
      this.requireUuid(assetId, 'Asset'),
    );
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return detail.asset;
  }

  async createEquipmentAsset(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.manage');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aCreateEquipmentAssetRequestSchema,
      request,
    ) as Mes2aCreateEquipmentAssetRequest;
    const assetId = uuidv7();
    const created = await this.store.createEquipmentAsset({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      assetId,
      configRevisionId: uuidv7(),
      request: parsed,
      visibility: parsed.visibility ?? MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!created) throw new ForgeOpsError('NOT_FOUND', 'The referenced project was not found.');
    return created;
  }

  async transitionLifecycle(
    principal: AuthenticatedPrincipal,
    assetId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.manage');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2aLifecycleTransitionRequestSchema,
      request,
    ) as Mes2aLifecycleTransitionRequest;
    const scopedAssetId = this.requireUuid(assetId, 'Asset');
    const detail = await this.store.transitionLifecycle({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      assetId: scopedAssetId,
      eventId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ assetId: scopedAssetId, request: parsed }),
    });
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return detail;
  }

  async recordCalibration(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.calibrate');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aRecordCalibrationRequestSchema,
      request,
    ) as Mes2aRecordCalibrationRequest;
    const record = await this.store.recordCalibration({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      recordId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!record) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return record;
  }

  async recordMaintenance(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.maintain');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aRecordMaintenanceRequestSchema,
      request,
    ) as Mes2aRecordMaintenanceRequest;
    const record = await this.store.recordMaintenance({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      recordId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!record) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return record;
  }

  async recordQualification(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.qualify');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aRecordQualificationRequestSchema,
      request,
    ) as Mes2aRecordQualificationRequest;
    const record = await this.store.recordQualification({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      recordId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!record) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return record;
  }

  async openHold(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.hold');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(Mes2aOpenHoldRequestSchema, request) as Mes2aOpenHoldRequest;
    const hold = await this.store.openHold({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      holdId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!hold) throw new ForgeOpsError('NOT_FOUND', 'The MES2A asset was not found.');
    return hold;
  }

  async releaseHold(
    principal: AuthenticatedPrincipal,
    holdId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.hold');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2aReleaseHoldRequestSchema, request) as Mes2aReleaseHoldRequest;
    const scopedHoldId = this.requireUuid(holdId, 'Hold');
    const hold = await this.store.releaseHold({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      holdId: scopedHoldId,
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ holdId: scopedHoldId, request: parsed }),
    });
    if (!hold) throw new ForgeOpsError('NOT_FOUND', 'The MES2A quality hold was not found.');
    return hold;
  }

  async createMethodRevision(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.manage');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aCreateMethodRevisionRequestSchema,
      request,
    ) as Mes2aCreateMethodRevisionRequest;
    const method = await this.store.createMethodRevision({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      methodId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!method) throw new ForgeOpsError('NOT_FOUND', 'The MES2A metrology asset was not found.');
    return method;
  }

  async recordSetupVerification(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.readiness');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aRecordSetupVerificationRequestSchema,
      request,
    ) as Mes2aRecordSetupVerificationRequest;
    const verification = await this.store.recordSetupVerification({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      verificationId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!verification)
      throw new ForgeOpsError('NOT_FOUND', 'The MES2A fixture/tooling was not found.');
    return verification;
  }

  async recordSubstitution(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.substitute');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aRecordSubstitutionRequestSchema,
      request,
    ) as Mes2aRecordSubstitutionRequest;
    const disposition = await this.store.recordSubstitution({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      dispositionId: uuidv7(),
      request: parsed,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!disposition) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES2A substitution assets were not found.');
    }
    return disposition;
  }

  async observeAdapter(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.observe_adapter');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    this.refuseMutationClaims(request);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aObserveAdapterRequestSchema,
      request,
    ) as Mes2aObserveAdapterRequest;
    const observation = await this.store.observeAdapter({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      observationId: uuidv7(),
      request: parsed,
      adapterContractVersion: mes2aAdapterContractVersion(parsed.adapterKind),
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!observation) throw new ForgeOpsError('NOT_FOUND', 'The referenced project was not found.');
    return observation;
  }

  async getAdapterObservation(principal: AuthenticatedPrincipal, observationId: string) {
    this.authorize(principal, 'mes.equipment.read');
    const observation = await this.store.loadAdapterObservation(
      principal.organizationId,
      this.requireUuid(observationId, 'Observation'),
    );
    if (!observation) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES2A adapter observation was not found.');
    }
    return observation;
  }

  async evaluateReadiness(
    principal: AuthenticatedPrincipal,
    projectId: string | undefined,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.equipment.readiness');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    await this.programs.assertProjectInOrganization(principal.organizationId, scopedProjectId);
    const parsed = parseRequest(
      Mes2aEvaluateReadinessRequestSchema,
      request,
    ) as Mes2aEvaluateReadinessRequest;
    const evaluation = await this.buildReadinessEvaluation(
      principal.organizationId,
      scopedProjectId,
      parsed,
    );
    const readiness = await this.store.evaluateReadiness({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      readinessId: uuidv7(),
      request: parsed,
      status: evaluation.status,
      refusals: [...evaluation.refusals],
      visibility: MES2A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!readiness) throw new ForgeOpsError('NOT_FOUND', 'The referenced project was not found.');
    return readiness;
  }

  async getReadiness(principal: AuthenticatedPrincipal, readinessId: string) {
    this.authorize(principal, 'mes.equipment.read');
    const readiness = await this.store.loadReadiness(
      principal.organizationId,
      this.requireUuid(readinessId, 'Readiness'),
    );
    if (!readiness) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES2A readiness evaluation was not found.');
    }
    return readiness;
  }

  async hasMasters(organizationId: string, projectId: string): Promise<boolean> {
    return this.store.hasEquipmentMasters(organizationId, projectId);
  }

  async evaluateStartReadiness(input: {
    organizationId: string;
    projectId: string;
    operationKind: string;
    equipment: Mes0EquipmentSnapshot;
    fixture: Mes0FixtureSnapshot;
    metrology: Mes0MetrologySnapshot;
    evaluatedAt?: string;
  }): Promise<{
    status: 'PASS' | 'REFUSED';
    refusals: ReturnType<typeof evaluateMes2aOperationReadiness>['refusals'];
  }> {
    const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
    const context = await this.store.loadReadinessContext(input.organizationId, input.projectId, {
      equipmentDisplayId: input.equipment.equipmentId,
      gunDisplayId: MES2A_DISPLAY.gun,
      nozzleDisplayId: MES2A_DISPLAY.nozzle,
      fixtureDisplayId: input.fixture.fixtureId,
      toolingDisplayId: MES2A_DISPLAY.tooling,
      instrumentDisplayId: input.metrology.instrumentId,
      methodDisplayId: MES2A_DISPLAY.method,
      evaluatedAt,
    });
    const expectedGunDisplayId = context.gun ? MES2A_DISPLAY.gun : null;
    const expectedNozzleDisplayId = context.nozzle ? MES2A_DISPLAY.nozzle : null;
    const expectedToolingDisplayId = context.tooling ? MES2A_DISPLAY.tooling : null;
    const expectedMethodDisplayId = context.method?.displayId ?? MES2A_DISPLAY.method;
    const evaluationInput: Mes2aReadinessEvaluationInput = {
      organizationId: input.organizationId,
      projectId: input.projectId,
      operationKind: input.operationKind,
      evaluatedAt,
      equipment: context.equipment,
      gun: context.gun,
      nozzle: context.nozzle,
      fixture: context.fixture,
      tooling: context.tooling,
      instrument: context.instrument,
      method: context.method,
      calibrationByDisplayId: context.calibrationByDisplayId,
      qualificationByDisplayId: context.qualificationByDisplayId,
      openHoldDisplayIds: context.openHoldDisplayIds,
      maintenanceDueDisplayIds: context.maintenanceDueDisplayIds,
      setupVerifiedDisplayIds: context.setupVerifiedDisplayIds,
      evidenceGapDisplayIds: context.missingAdapterObservationIds,
      adapterObservations: context.adapterObservations,
      requireSetupVerification: false,
      requireAdapterObservation: false,
      expectedEquipmentDisplayId: input.equipment.equipmentId,
      expectedFixtureDisplayId: input.fixture.fixtureId,
      expectedInstrumentDisplayId: input.metrology.instrumentId,
      expectedMethodDisplayId,
      expectedGunDisplayId,
      expectedNozzleDisplayId,
      expectedToolingDisplayId,
    };
    return evaluateMes2aOperationReadiness(evaluationInput);
  }

  private async buildReadinessEvaluation(
    organizationId: string,
    projectId: string,
    request: Mes2aEvaluateReadinessRequest,
  ) {
    const context = await this.store.loadReadinessContext(organizationId, projectId, {
      equipmentDisplayId: request.equipmentDisplayId,
      gunDisplayId: request.gunDisplayId ?? null,
      nozzleDisplayId: request.nozzleDisplayId ?? null,
      fixtureDisplayId: request.fixtureDisplayId,
      toolingDisplayId: request.toolingDisplayId ?? null,
      instrumentDisplayId: request.instrumentDisplayId,
      methodDisplayId: request.methodDisplayId,
      evaluatedAt: request.evaluatedAt,
      adapterObservationIds: request.adapterObservationIds,
    });
    return evaluateMes2aOperationReadiness({
      organizationId,
      projectId,
      operationKind: request.operationKind,
      evaluatedAt: request.evaluatedAt,
      equipment: context.equipment,
      gun: context.gun,
      nozzle: context.nozzle,
      fixture: context.fixture,
      tooling: context.tooling,
      instrument: context.instrument,
      method: context.method,
      calibrationByDisplayId: context.calibrationByDisplayId,
      qualificationByDisplayId: context.qualificationByDisplayId,
      openHoldDisplayIds: context.openHoldDisplayIds,
      maintenanceDueDisplayIds: context.maintenanceDueDisplayIds,
      setupVerifiedDisplayIds: context.setupVerifiedDisplayIds,
      evidenceGapDisplayIds: context.missingAdapterObservationIds,
      adapterObservations: context.adapterObservations,
      requireSetupVerification: request.requireSetupVerification,
      requireAdapterObservation: request.requireAdapterObservation,
      expectedEquipmentDisplayId: request.equipmentDisplayId,
      expectedFixtureDisplayId: request.fixtureDisplayId,
      expectedInstrumentDisplayId: request.instrumentDisplayId,
      expectedMethodDisplayId: request.methodDisplayId,
      expectedGunDisplayId: request.gunDisplayId ?? null,
      expectedNozzleDisplayId: request.nozzleDisplayId ?? null,
      expectedToolingDisplayId: request.toolingDisplayId ?? null,
    });
  }

  private refuseMutationClaims(request: unknown): void {
    if (typeof request !== 'object' || request === null) return;
    const raw = request as Record<string, unknown>;
    if (raw.erpInventoryMutated === true) {
      const refused = refuseMes2aErpMutation();
      if (!refused.ok) throw refusalToError(refused.code, refused.message);
    }
    if (raw.controllerCommandIssued === true) {
      const refused = refuseMes2aControllerMutation();
      if (!refused.ok) throw refusalToError(refused.code, refused.message);
    }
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

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError(
        'UNAUTHENTICATED',
        'A bound session is required for MES2A mutations.',
      );
    }
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES2A mutations require an Idempotency-Key.',
      );
    }
  }

  private requireUuid(value: string | undefined, label: string): string {
    if (!value || !z.uuid().safeParse(value).success) {
      throw new ForgeOpsError('BAD_REQUEST', `${label} must be a UUID.`);
    }
    return value;
  }
}
