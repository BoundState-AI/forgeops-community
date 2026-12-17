// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  buildG1SnapshotFromRecords,
  compareCharacterizationMethods,
  evaluateG1,
  mergeG1Evaluation,
  parseChemistryCsv,
  parsePsdCsv,
} from '@forgeops/policy';
import {
  BlendFeedstockLotsRequestSchema,
  BokFactPayloadSchema,
  ChemistryDistributionSchema,
  CompareCharacterizationRequestSchema,
  ConditionFeedstockLotRequestSchema,
  CreateFeedstockContainerRequestSchema,
  CreateFeedstockProductRequestSchema,
  CreateFeedstockWaiverRequestSchema,
  CreatePowderSampleRequestSchema,
  EvaluateFeedstockG1RequestSchema,
  FEEDSTOCK_PASSPORT_GENERATOR_VERSION,
  FeedstockG1SnapshotSchema,
  FeedstockPassportDetailSchema,
  ImportCharacterizationRequestSchema,
  IssueFeedstockPassportRequestSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceIdempotencyKeySchema,
  PsdDistributionSchema,
  ReceiveFeedstockLotRequestSchema,
  RecordContainerCustodyRequestSchema,
  RecordExposureEventRequestSchema,
  SplitFeedstockLotRequestSchema,
  hashCanonicalJson,
  selectCurrentPowderSample,
  type AuthenticatedPrincipal,
  type BlendFeedstockLotsRequest,
  type CharacterizationComparison,
  type CharacterizationResult,
  type CompareCharacterizationRequest,
  type ConditionFeedstockLotRequest,
  type CreateFeedstockContainerRequest,
  type CreateFeedstockProductRequest,
  type CreateFeedstockWaiverRequest,
  type CreatePowderSampleRequest,
  type EvaluateFeedstockG1Request,
  type ExposureEvent,
  type FeedstockContainer,
  type FeedstockLot,
  type FeedstockPassport,
  type FeedstockPassportDetail,
  type FeedstockProduct,
  type FeedstockWaiver,
  type FeedstockWorkbench,
  type ImportCharacterizationRequest,
  type IssueFeedstockPassportRequest,
  type IssuedFeedstockPassport,
  type PowderSample,
  type ReceiveFeedstockLotRequest,
  type RecordContainerCustodyRequest,
  type RecordExposureEventRequest,
  type SplitFeedstockLotRequest,
} from '@forgeops/shared';
import { createHash } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import {
  PROCESS_ASSURANCE_STORE,
  type ProcessAssuranceStore,
  type StoredIssuedArtifact,
  type StoredPilot,
} from './process-assurance.store';

@Injectable()
export class FeedstockService {
  constructor(
    @Inject(PROCESS_ASSURANCE_STORE)
    private readonly store: ProcessAssuranceStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
  ) {}

  async readWorkbench(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<FeedstockWorkbench> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.read',
      resource: { organizationId: principal.organizationId },
    });
    await this.requirePilot(principal, projectId, pilotId);
    const [products, lots, containers, methods, passports] = await Promise.all([
      this.store.listProducts(principal.organizationId, pilotId),
      this.store.listLots(principal.organizationId, pilotId),
      this.store.listContainers(principal.organizationId, pilotId),
      this.store.listCharacterizationMethods(principal.organizationId),
      this.store.listPassports(principal.organizationId, pilotId),
    ]);
    const samples = (
      await Promise.all(
        containers.map((container) =>
          this.store.listSamples(principal.organizationId, container.id),
        ),
      )
    ).flat();
    return { products, lots, containers, samples, methods, passports };
  }

  async createProduct(
    principal: AuthenticatedPrincipal,
    request: CreateFeedstockProductRequest,
    idempotencyKey: string,
  ): Promise<FeedstockProduct> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateFeedstockProductRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const identity = identities.find((item) => item.id === parsed.materialIdentityId);
    if (!identity) {
      throw new ForgeOpsError('NOT_FOUND', 'The material identity is unavailable.');
    }
    return this.store.createProduct({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      materialIdentityId: identity.id,
      materialIdentityKey: identity.identityKey,
      designation: identity.designation,
      displayKey: parsed.displayKey,
      supplierName: parsed.supplierName,
      supplierSite: parsed.supplierSite,
      packaging: parsed.packaging,
      dataRights: parsed.dataRights,
      isCandidate: parsed.isCandidate,
      isNewProduct: parsed.isNewProduct,
      supplierChanged: parsed.supplierManufacturingChange.supplierChanged,
      manufacturingRouteChanged: parsed.supplierManufacturingChange.manufacturingRouteChanged,
      fieldClassifications: parsed.fieldClassifications,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async receiveLot(
    principal: AuthenticatedPrincipal,
    request: ReceiveFeedstockLotRequest,
    idempotencyKey: string,
  ): Promise<FeedstockLot> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ReceiveFeedstockLotRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    return this.store.receiveLot({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      productId: parsed.productId,
      displayKey: parsed.displayKey,
      supplierLotCode: parsed.supplierLotCode,
      receivedAt: new Date(parsed.receivedAt),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async splitLot(
    principal: AuthenticatedPrincipal,
    lotId: string,
    request: SplitFeedstockLotRequest,
    idempotencyKey: string,
  ): Promise<FeedstockLot[]> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = SplitFeedstockLotRequestSchema.parse(request);
    const parent = await this.requireLot(principal, lotId);
    if (parent.version !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Lot revision does not match.');
    }
    return this.store.mintGenealogyLots({
      organizationId: principal.organizationId,
      projectId: parent.projectId,
      pilotId: parent.pilotId,
      operationType: 'SPLIT',
      operationId: uuidv7(),
      operationPayload: { parentLotId: parent.id, displayKeys: parsed.displayKeys },
      inputLotIds: [parent.id],
      outputLots: parsed.displayKeys.map((displayKey) => ({
        id: uuidv7(),
        productId: parent.productId,
        materialIdentityId: parent.materialIdentityId,
        materialIdentityKey: parent.materialIdentityKey,
        displayKey,
        supplierLotCode: `${parent.supplierLotCode}-${displayKey}`,
        receivedAt: new Date(),
      })),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ lotId, ...parsed }),
    });
  }

  async blendLots(
    principal: AuthenticatedPrincipal,
    request: BlendFeedstockLotsRequest,
    idempotencyKey: string,
  ): Promise<FeedstockLot[]> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = BlendFeedstockLotsRequestSchema.parse(request);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    const parents = await Promise.all(
      parsed.inputLotIds.map((id) => this.requireLot(principal, id)),
    );
    const identity = new Set(parents.map((lot) => lot.materialIdentityId));
    if (identity.size !== 1) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'Blend operations cannot mix distinct material identities.',
      );
    }
    const parent = parents[0];
    if (!parent) {
      throw new ForgeOpsError('NOT_FOUND', 'Input lots are unavailable.');
    }
    return this.store.mintGenealogyLots({
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      operationType: 'BLEND',
      operationId: uuidv7(),
      operationPayload: { inputLotIds: parsed.inputLotIds, displayKey: parsed.displayKey },
      inputLotIds: parsed.inputLotIds,
      outputLots: [
        {
          id: uuidv7(),
          productId: parent.productId,
          materialIdentityId: parent.materialIdentityId,
          materialIdentityKey: parent.materialIdentityKey,
          displayKey: parsed.displayKey,
          supplierLotCode: `BLEND-${parsed.displayKey}`,
          receivedAt: new Date(),
        },
      ],
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async conditionLot(
    principal: AuthenticatedPrincipal,
    lotId: string,
    request: ConditionFeedstockLotRequest,
    idempotencyKey: string,
  ): Promise<FeedstockLot[]> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ConditionFeedstockLotRequestSchema.parse(request);
    const parent = await this.requireLot(principal, lotId);
    if (parent.version !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Lot revision does not match.');
    }
    return this.store.mintGenealogyLots({
      organizationId: principal.organizationId,
      projectId: parent.projectId,
      pilotId: parent.pilotId,
      operationType: 'CONDITION',
      operationId: uuidv7(),
      operationPayload: { parentLotId: parent.id, conditionNote: parsed.conditionNote },
      inputLotIds: [parent.id],
      outputLots: [
        {
          id: uuidv7(),
          productId: parent.productId,
          materialIdentityId: parent.materialIdentityId,
          materialIdentityKey: parent.materialIdentityKey,
          displayKey: parsed.displayKey,
          supplierLotCode: `${parent.supplierLotCode}-COND`,
          receivedAt: new Date(),
        },
      ],
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ lotId, ...parsed }),
    });
  }

  async createContainer(
    principal: AuthenticatedPrincipal,
    request: CreateFeedstockContainerRequest,
    idempotencyKey: string,
  ): Promise<FeedstockContainer> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateFeedstockContainerRequestSchema.parse(request);
    const lot = await this.requireLot(principal, parsed.lotId);
    return this.store.createContainer({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: lot.projectId,
      pilotId: lot.pilotId,
      lotId: lot.id,
      displayKey: parsed.displayKey,
      status: parsed.status,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async recordCustody(
    principal: AuthenticatedPrincipal,
    containerId: string,
    request: RecordContainerCustodyRequest,
    idempotencyKey: string,
  ): Promise<FeedstockContainer> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = RecordContainerCustodyRequestSchema.parse(request);
    const container = await this.requireContainer(principal, containerId);
    return this.store.recordCustody({
      eventId: uuidv7(),
      organizationId: principal.organizationId,
      containerId: container.id,
      expectedRevision: parsed.expectedRevision,
      custodyHolderPersonId: parsed.custodyHolderPersonId,
      custodyLocation: parsed.custodyLocation,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ containerId, ...parsed }),
    });
  }

  async recordExposure(
    principal: AuthenticatedPrincipal,
    containerId: string,
    request: RecordExposureEventRequest,
    idempotencyKey: string,
  ): Promise<ExposureEvent> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = RecordExposureEventRequestSchema.parse(request);
    const container = await this.requireContainer(principal, containerId);
    return this.store.recordExposure({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: container.projectId,
      pilotId: container.pilotId,
      containerId: container.id,
      kind: parsed.kind,
      occurredAt: new Date(parsed.occurredAt),
      details: parsed.details,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ containerId, ...parsed }),
    });
  }

  async createSample(
    principal: AuthenticatedPrincipal,
    request: CreatePowderSampleRequest,
    idempotencyKey: string,
  ): Promise<PowderSample> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreatePowderSampleRequestSchema.parse(request);
    const container = await this.requireContainer(principal, parsed.containerId);
    return this.store.createSample({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: container.projectId,
      pilotId: container.pilotId,
      containerId: container.id,
      displayKey: parsed.displayKey,
      representative: parsed.representative,
      samplingEventAt: new Date(parsed.samplingEventAt),
      methodId: parsed.methodId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async importCharacterization(
    principal: AuthenticatedPrincipal,
    request: ImportCharacterizationRequest,
    idempotencyKey: string,
  ): Promise<CharacterizationResult> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.characterize',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = ImportCharacterizationRequestSchema.parse(request);
    const sample = await this.store.findSample(principal.organizationId, parsed.sampleId);
    if (!sample) {
      throw new ForgeOpsError('NOT_FOUND', 'The powder sample is unavailable.');
    }
    const method = (await this.store.listCharacterizationMethods(principal.organizationId)).find(
      (candidate) => candidate.id === parsed.methodId,
    );
    if (!method) {
      throw new ForgeOpsError('NOT_FOUND', 'The characterization method is unavailable.');
    }
    if (method.domain !== parsed.domain) {
      throw new ForgeOpsError(
        'NON_COMPARABLE',
        'The characterization method domain does not match the result domain.',
      );
    }
    if (parsed.reviewerPersonId !== null && parsed.reviewerPersonId !== principal.personId) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'A caller cannot attribute characterization review to another person.',
      );
    }
    if (parsed.reviewerPersonId !== null) {
      const reviewerSeats = await Promise.all(
        (['MATERIALS', 'QUALITY'] as const).map((seat) =>
          this.store.findSeat(principal.organizationId, sample.pilotId, seat),
        ),
      );
      if (
        !reviewerSeats.some(
          (seat) =>
            seat?.holderPersonId === principal.personId ||
            seat?.deputyPersonId === principal.personId,
        )
      ) {
        throw new ForgeOpsError(
          'FORBIDDEN',
          'Verified characterization review requires the named MATERIALS or QUALITY authority seat.',
        );
      }
    }
    if (
      parsed.sourcePath === 'PSD_CSV' &&
      (parsed.domain !== 'PSD_RAW' || !method.family.startsWith('PSD_'))
    ) {
      throw new ForgeOpsError(
        'NON_COMPARABLE',
        'PSD CSV imports require a registered PSD method in the PSD_RAW domain.',
      );
    }
    if (
      parsed.sourcePath === 'CHEMISTRY_CSV' &&
      (parsed.domain !== 'CHEMISTRY' || !method.family.startsWith('CHEMISTRY_'))
    ) {
      throw new ForgeOpsError(
        'NON_COMPARABLE',
        'Chemistry CSV imports require a registered chemistry method in the CHEMISTRY domain.',
      );
    }
    let payload: Record<string, unknown> = parsed.manualPayload ?? {};
    let basis = null;
    let units: string | null = null;
    let validity: CharacterizationResult['validity'] = parsed.reviewerPersonId
      ? 'VERIFIED'
      : 'PENDING_REVIEW';

    if (parsed.sourcePath === 'PSD_CSV') {
      if (!parsed.csvText) {
        throw new ForgeOpsError('MISSING_REQUIRED_INPUT', 'PSD CSV text is required.');
      }
      const parsedCsv = parsePsdCsv(parsed.csvText);
      if (!parsedCsv.ok) {
        throw new ForgeOpsError('GATE_FAILED', parsedCsv.message, { code: parsedCsv.code });
      }
      payload = parsedCsv.distribution;
      if (parsedCsv.distribution.methodKey !== method.methodKey) {
        throw new ForgeOpsError(
          'NON_COMPARABLE',
          'PSD CSV method key does not match the registered method.',
        );
      }
      basis = parsedCsv.distribution.basis;
      units = parsedCsv.distribution.units;
    } else if (parsed.sourcePath === 'CHEMISTRY_CSV') {
      if (!parsed.csvText) {
        throw new ForgeOpsError('MISSING_REQUIRED_INPUT', 'Chemistry CSV text is required.');
      }
      const parsedCsv = parseChemistryCsv(parsed.csvText);
      if (!parsedCsv.ok) {
        throw new ForgeOpsError('GATE_FAILED', parsedCsv.message, { code: parsedCsv.code });
      }
      payload = parsedCsv.distribution;
      if (parsedCsv.distribution.methodKey !== method.methodKey) {
        throw new ForgeOpsError(
          'NON_COMPARABLE',
          'Chemistry CSV method key does not match the registered method.',
        );
      }
      units = parsedCsv.distribution.unitsBasis;
    } else if (parsed.domain === 'PSD_RAW') {
      const parsedPsd = PsdDistributionSchema.safeParse(payload);
      if (!parsedPsd.success) {
        validity = 'INVALID';
      } else {
        payload = parsedPsd.data;
        if (parsedPsd.data.methodKey !== method.methodKey) {
          throw new ForgeOpsError(
            'NON_COMPARABLE',
            'PSD payload method key does not match the registered method.',
          );
        }
        basis = parsedPsd.data.basis;
        units = parsedPsd.data.units;
      }
    } else if (parsed.domain === 'CHEMISTRY') {
      const parsedChemistry = ChemistryDistributionSchema.safeParse(payload);
      if (!parsedChemistry.success) {
        validity = 'INVALID';
      } else {
        payload = parsedChemistry.data;
        if (parsedChemistry.data.methodKey !== method.methodKey) {
          throw new ForgeOpsError(
            'NON_COMPARABLE',
            'Chemistry payload method key does not match the registered method.',
          );
        }
        units = parsedChemistry.data.unitsBasis;
      }
    } else {
      const parsedFacts = BokFactPayloadSchema.safeParse(payload);
      if (!parsedFacts.success || parsedFacts.data.methodKey !== method.methodKey) {
        validity = 'INVALID';
      } else {
        payload = parsedFacts.data;
        units = method.defaultUnits;
      }
    }

    if (parsed.evidenceType === 'ASSUMED') {
      validity = validity === 'VERIFIED' ? 'PENDING_REVIEW' : validity;
    }
    if (parsed.pinKind === 'FIXTURE_ASSUMPTION') {
      validity = 'INVALID';
    }

    const rawSource = parsed.csvText ?? hashCanonicalJson(payload);
    return this.store.createCharacterizationResult({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: sample.projectId,
      pilotId: sample.pilotId,
      methodId: parsed.methodId,
      sampleId: sample.id,
      domain: parsed.domain,
      evidenceType: parsed.evidenceType,
      pinKind: parsed.pinKind,
      validity,
      sourcePath: parsed.sourcePath,
      rawAssetSha256: createHash('sha256').update(rawSource).digest('hex'),
      instrumentId: parsed.instrumentId,
      laboratoryId: parsed.laboratoryId,
      payload,
      basis,
      units,
      confidence: parsed.confidence,
      reviewerPersonId: parsed.reviewerPersonId,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async compareCharacterization(
    principal: AuthenticatedPrincipal,
    request: CompareCharacterizationRequest,
  ): Promise<CharacterizationComparison> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.read',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = CompareCharacterizationRequestSchema.parse(request);
    const left = await this.store.findResult(principal.organizationId, parsed.leftResultId);
    const right = await this.store.findResult(principal.organizationId, parsed.rightResultId);
    if (!left || !right) {
      throw new ForgeOpsError('NOT_FOUND', 'One or both characterization results are unavailable.');
    }
    return compareCharacterizationMethods(left, right);
  }

  async evaluateG1(
    principal: AuthenticatedPrincipal,
    request: EvaluateFeedstockG1Request,
    idempotencyKey: string,
  ): Promise<FeedstockPassportDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = EvaluateFeedstockG1RequestSchema.parse(request);
    const container = await this.requireContainer(principal, parsed.containerId);
    if (container.version !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Container revision does not match.');
    }
    const lot = await this.requireLot(principal, container.lotId);
    const product = await this.store.findProduct(principal.organizationId, lot.productId);
    if (!product) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock product is unavailable.');
    }
    const samples = await this.store.listSamples(principal.organizationId, container.id);
    const sample = selectCurrentPowderSample(samples);
    const [exposures, custodyEvents] = await Promise.all([
      this.store.listExposures(principal.organizationId, container.id),
      this.store.listCustodyEvents(principal.organizationId, container.id),
    ]);
    const results = sample ? await this.store.listResults(principal.organizationId, sample.id) : [];
    const [methods, released, pilot, identities, materialsAuthority, qualityAuthority] =
      await Promise.all([
        this.store.listCharacterizationMethods(principal.organizationId),
        this.store.findReleasedMatrix(principal.organizationId, lot.pilotId),
        this.store.findPilot(principal.organizationId, lot.pilotId),
        this.store.listMaterialIdentities(principal.organizationId),
        this.store.findSeat(principal.organizationId, lot.pilotId, 'MATERIALS'),
        this.store.findSeat(principal.organizationId, lot.pilotId, 'QUALITY'),
      ]);
    if (!released) {
      throw new ForgeOpsError('GATE_FAILED', 'A released applicability matrix is required for G1.');
    }
    if (!pilot) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.');
    }
    const materialIdentity = identities.find((identity) => identity.id === lot.materialIdentityId);
    if (!materialIdentity) {
      throw new ForgeOpsError('NOT_FOUND', 'The governed material identity is unavailable.');
    }
    const built = buildG1SnapshotFromRecords({
      product,
      lot,
      container,
      custodyEvents,
      sample,
      exposures,
      results,
      methods,
      criticality: parsed.criticality,
      intendedEvidenceUse: parsed.intendedEvidenceUse,
      invokedRequirements: parsed.invokedRequirements,
      dataClassification: pilot.dataClassification,
      governingSpecRevision: materialIdentity.governingSpecRevision,
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: materialsAuthority !== null,
      qualityAuthorityPresent: qualityAuthority !== null,
      asOf: new Date().toISOString(),
    });
    const evaluated = mergeG1Evaluation(
      evaluateG1({ snapshot: built.snapshot, rules: released.rules }),
      built.builderGaps,
    );
    const seats = await Promise.all(
      (['MATERIALS', 'QUALITY', 'TECHNICAL', 'APPLICATION'] as const).map(async (seat) => {
        const assignment = await this.store.findSeat(principal.organizationId, lot.pilotId, seat);
        return [seat, assignment?.holderPersonId ?? null] as const;
      }),
    );
    await this.store.persistG1Result({
      organizationId: principal.organizationId,
      projectId: lot.projectId,
      pilotId: lot.pilotId,
      lotId: lot.id,
      containerId: container.id,
      sampleId: sample?.id ?? null,
      evaluation: {
        id: uuidv7(),
        matrixId: released.id,
        matrixVersion: released.version,
        manifestId: pilot?.currentManifestId ?? null,
        evaluatorPersonId: principal.personId,
        evaluatorSessionId: this.requireSession(principal),
        snapshot: built.snapshot,
        snapshotSha256: hashCanonicalJson(built.snapshot),
        result: evaluated,
      },
      persistGaps: parsed.persistGaps,
      gapOwnerPersonIds: Object.fromEntries(seats),
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readContainerDetail(principal, container.id);
  }

  async issuePassport(
    principal: AuthenticatedPrincipal,
    request: IssueFeedstockPassportRequest,
    idempotencyKey: string,
  ): Promise<FeedstockPassportDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.passport.issue',
      resource: { organizationId: principal.organizationId },
    });
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = IssueFeedstockPassportRequestSchema.parse(request);
    const container = await this.requireContainer(principal, parsed.containerId);
    if (container.version !== parsed.expectedRevision) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'Container revision does not match.');
    }
    const evaluation = await this.store.findEvaluation(
      principal.organizationId,
      container.pilotId,
      parsed.evaluationId,
    );
    if (!evaluation || evaluation.result.gate !== 'G1') {
      throw new ForgeOpsError('NOT_FOUND', 'The G1 evaluation is unavailable.');
    }
    if (evaluation.containerId !== container.id) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The G1 evaluation is not bound to the requested container.',
      );
    }
    if (evaluation.validity === 'INVALIDATED') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'A late exposure or stale snapshot invalidated this G1 evaluation.',
      );
    }
    if (
      evaluation.result.status !== 'PASS' &&
      evaluation.result.status !== 'PASS_WITH_CONSTRAINT'
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'A feedstock passport cannot be issued unless G1 is PASS or PASS_WITH_CONSTRAINT.',
      );
    }
    const lot = await this.requireLot(principal, container.lotId);
    if (evaluation.lotId !== lot.id) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The G1 evaluation is not bound to the requested lot.',
      );
    }
    const product = await this.store.findProduct(principal.organizationId, lot.productId);
    if (!product) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock product is unavailable.');
    }
    const samples = await this.store.listSamples(principal.organizationId, container.id);
    const sample = selectCurrentPowderSample(samples);
    if (evaluation.sampleId !== (sample?.id ?? null)) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The G1 evaluation is not bound to the current representative sample.',
      );
    }
    const [exposures, custodyEvents] = await Promise.all([
      this.store.listExposures(principal.organizationId, container.id),
      this.store.listCustodyEvents(principal.organizationId, container.id),
    ]);
    if (!container.custodyHolderPersonId) {
      throw new ForgeOpsError('GATE_FAILED', 'Current container custody is required.');
    }
    const results = sample ? await this.store.listResults(principal.organizationId, sample.id) : [];
    const storedSnapshot = FeedstockG1SnapshotSchema.safeParse(evaluation.snapshot);
    if (!storedSnapshot.success || storedSnapshot.data.intendedEvidenceUse === null) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The stored G1 snapshot is not a complete feedstock snapshot.',
      );
    }
    const [methods, released, pilot, identities, materialsAuthority, qualityAuthority] =
      await Promise.all([
        this.store.listCharacterizationMethods(principal.organizationId),
        this.store.findReleasedMatrix(principal.organizationId, lot.pilotId),
        this.store.findPilot(principal.organizationId, lot.pilotId),
        this.store.listMaterialIdentities(principal.organizationId),
        this.store.findSeat(principal.organizationId, lot.pilotId, 'MATERIALS'),
        this.store.findSeat(principal.organizationId, lot.pilotId, 'QUALITY'),
      ]);
    const materialIdentity = identities.find((identity) => identity.id === lot.materialIdentityId);
    if (
      !released ||
      !pilot ||
      !materialIdentity ||
      evaluation.matrixId !== released.id ||
      evaluation.matrixVersion !== released.version
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The current authority pack no longer matches the G1 evaluation.',
      );
    }
    const currentBuilt = buildG1SnapshotFromRecords({
      product,
      lot,
      container,
      custodyEvents,
      sample,
      exposures,
      results,
      methods,
      criticality: storedSnapshot.data.criticality,
      intendedEvidenceUse: storedSnapshot.data.intendedEvidenceUse,
      invokedRequirements: storedSnapshot.data.invokedRequirements,
      dataClassification: pilot.dataClassification,
      governingSpecRevision: materialIdentity.governingSpecRevision,
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: materialsAuthority !== null,
      qualityAuthorityPresent: qualityAuthority !== null,
      asOf: storedSnapshot.data.feedstockContext.asOf,
    });
    const currentEvaluation = mergeG1Evaluation(
      evaluateG1({ snapshot: currentBuilt.snapshot, rules: released.rules }),
      currentBuilt.builderGaps,
    );
    if (
      currentEvaluation.status !== 'PASS' &&
      currentEvaluation.status !== 'PASS_WITH_CONSTRAINT'
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Current feedstock records no longer satisfy G1.',
      );
    }
    if (
      hashCanonicalJson(currentBuilt.snapshot) !== evaluation.snapshotSha256 ||
      hashCanonicalJson(currentEvaluation) !== hashCanonicalJson(evaluation.result)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'Current feedstock records do not match the named G1 decision lineage.',
      );
    }
    const packet = {
      generatorVersion: FEEDSTOCK_PASSPORT_GENERATOR_VERSION,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      product,
      lot,
      container,
      custodyEvents,
      sample,
      exposures,
      results: results.map((result) => ({
        id: result.id,
        domain: result.domain,
        evidenceType: result.evidenceType,
        validity: result.validity,
        rawAssetSha256: result.rawAssetSha256,
        methodKey: result.methodKey,
        methodFamily: result.methodFamily,
        instrumentId: result.instrumentId,
        laboratoryId: result.laboratoryId,
        basis: result.basis,
        units: result.units,
        payload: result.payload,
        reviewerPersonId: result.reviewerPersonId,
        reviewedAt: result.reviewedAt,
        createdAt: result.createdAt,
        confidenceDisplayOnly: result.confidence,
      })),
      evaluation: evaluation.result,
      snapshot: evaluation.snapshot,
      snapshotSha256: evaluation.snapshotSha256,
      uncertainty: {
        confidenceIsDisplayOnly: true,
        confidenceNeverAuthorizes: true,
      },
    };
    const bytes = Buffer.from(toCanonicalJson(packet), 'utf8');
    await this.store.issuePassport({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: lot.projectId,
      pilotId: lot.pilotId,
      productId: product.id,
      lotId: lot.id,
      containerId: container.id,
      sampleId: sample?.id ?? null,
      evaluationId: evaluation.id,
      displayKey: `${lot.displayKey}-PASSPORT`,
      snapshot: packet,
      snapshotSha256: hashCanonicalJson(packet),
      artifactId: uuidv7(),
      generatorVersion: FEEDSTOCK_PASSPORT_GENERATOR_VERSION,
      content: bytes,
      contentSha256: createHash('sha256').update(bytes).digest('hex'),
      inputSnapshot: packet,
      inputSnapshotSha256: hashCanonicalJson(packet),
      approvalState: evaluation.result.status,
      dataClassification: pilot.dataClassification,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
    return this.readContainerDetail(principal, container.id);
  }

  async createWaiver(
    principal: AuthenticatedPrincipal,
    request: CreateFeedstockWaiverRequest,
    idempotencyKey: string,
  ): Promise<FeedstockWaiver> {
    this.authorizeManage(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = CreateFeedstockWaiverRequestSchema.parse(request);
    const lot = parsed.lotId ? await this.requireLot(principal, parsed.lotId) : null;
    const container = parsed.containerId
      ? await this.requireContainer(principal, parsed.containerId)
      : null;
    const projectId = lot?.projectId ?? container?.projectId;
    const pilotId = lot?.pilotId ?? container?.pilotId;
    if (!projectId || !pilotId) {
      throw new ForgeOpsError('BAD_REQUEST', 'A waiver must name a lot or container.');
    }
    return this.store.createWaiver({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId,
      pilotId,
      lotId: parsed.lotId,
      containerId: parsed.containerId,
      sampleId: parsed.sampleId,
      domain: parsed.domain,
      rationale: parsed.rationale,
      residualRisk: parsed.residualRisk,
      expiry: new Date(parsed.expiry),
      reopeningTriggers: parsed.reopeningTriggers,
      actorPersonId: principal.personId,
      actorSessionId: this.requireSession(principal),
      idempotencyKey,
      requestFingerprint: hashCanonicalJson(parsed),
    });
  }

  async readPassport(
    principal: AuthenticatedPrincipal,
    passportId: string,
  ): Promise<FeedstockPassportDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.read',
      resource: { organizationId: principal.organizationId },
    });
    const passport = await this.store.findPassport(principal.organizationId, passportId);
    if (!passport) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock passport is unavailable.');
    }
    return this.buildPassportDetail(principal, passport);
  }

  async readContainerDetail(
    principal: AuthenticatedPrincipal,
    containerId: string,
  ): Promise<FeedstockPassportDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.read',
      resource: { organizationId: principal.organizationId },
    });
    const passports = await this.store.listPassports(
      principal.organizationId,
      (await this.requireContainer(principal, containerId)).pilotId,
    );
    const existing = passports.find((passport) => passport.containerId === containerId);
    if (existing) {
      return this.buildPassportDetail(principal, existing);
    }
    return this.buildContainerPreview(principal, containerId);
  }

  async readArtifact(
    principal: AuthenticatedPrincipal,
    artifactId: string,
  ): Promise<StoredIssuedArtifact> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    const artifact = await this.store.findArtifact(principal.organizationId, artifactId);
    if (!artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The issued artifact is unavailable.');
    }
    return artifact;
  }

  private async buildPassportDetail(
    principal: AuthenticatedPrincipal,
    passport: FeedstockPassport,
  ): Promise<FeedstockPassportDetail> {
    return this.assembleDetail(principal, passport.containerId, passport);
  }

  private async buildContainerPreview(
    principal: AuthenticatedPrincipal,
    containerId: string,
  ): Promise<FeedstockPassportDetail> {
    return this.assembleDetail(principal, containerId, null);
  }

  private async assembleDetail(
    principal: AuthenticatedPrincipal,
    containerId: string,
    passport: FeedstockPassport | null,
  ): Promise<FeedstockPassportDetail> {
    const container = await this.requireContainer(principal, containerId);
    const lot = await this.requireLot(principal, container.lotId);
    const product = await this.store.findProduct(principal.organizationId, lot.productId);
    if (!product) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock product is unavailable.');
    }
    const sampleRows = await this.store.listSamples(principal.organizationId, container.id);
    const sample = selectCurrentPowderSample(sampleRows);
    const [exposures, custodyEvents] = await Promise.all([
      this.store.listExposures(principal.organizationId, container.id),
      this.store.listCustodyEvents(principal.organizationId, container.id),
    ]);
    const results = sample ? await this.store.listResults(principal.organizationId, sample.id) : [];
    const ancestors = await this.store.listGenealogyEdges(principal.organizationId, lot.id);
    const evaluation = await this.store.findLatestG1ForContainer(
      principal.organizationId,
      container.id,
    );
    const gaps = await this.store.listGapsForContainer(principal.organizationId, container.id);
    const workItems = await this.store.listGapWorkItemsForContainer(
      principal.organizationId,
      container.id,
    );
    const artifactRow = passport
      ? await this.store.findPassportArtifact(principal.organizationId, passport.id)
      : null;
    const currentEligibility = !evaluation
      ? 'NOT_EVALUATED'
      : evaluation.validity === 'INVALIDATED' || passport?.validity === 'INVALIDATED'
        ? 'INVALIDATED'
        : 'CURRENT';
    const artifact: IssuedFeedstockPassport | null = artifactRow
      ? {
          id: artifactRow.id,
          organizationId: artifactRow.organizationId,
          projectId: artifactRow.projectId,
          pilotId: artifactRow.pilotId,
          passportId: passport?.id ?? artifactRow.passportId ?? '',
          lotId: lot.id,
          containerId: container.id,
          kind: 'FEEDSTOCK_PASSPORT',
          generatorVersion: FEEDSTOCK_PASSPORT_GENERATOR_VERSION,
          contentSha256: artifactRow.contentSha256,
          inputSnapshotSha256: artifactRow.inputSnapshotSha256,
          approvalState: artifactRow.approvalState,
          dataClassification: artifactRow.dataClassification,
          productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
          productionReleaseState: 'NOT_AUTHORIZED',
          createdAt: artifactRow.createdAt,
        }
      : null;
    return FeedstockPassportDetailSchema.parse({
      id: passport?.id ?? container.id,
      organizationId: container.organizationId,
      projectId: container.projectId,
      pilotId: container.pilotId,
      productId: product.id,
      lotId: lot.id,
      containerId: container.id,
      sampleId: sample?.id ?? null,
      displayKey: passport?.displayKey ?? container.displayKey,
      revision: passport?.revision ?? 1,
      snapshotSha256:
        evaluation?.snapshotSha256 ?? passport?.snapshotSha256 ?? hashCanonicalJson({}),
      validity:
        passport?.validity ?? (evaluation?.validity === 'INVALIDATED' ? 'INVALIDATED' : 'VALID'),
      productionReleaseState: 'NOT_AUTHORIZED',
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      createdAt: passport?.createdAt ?? container.createdAt,
      product,
      lot,
      container,
      custodyEvents,
      sample,
      ancestors,
      exposures,
      results,
      evaluation: evaluation?.result ?? null,
      evaluationId: evaluation?.id ?? null,
      evaluationSnapshotSha256: evaluation?.snapshotSha256 ?? null,
      currentEligibility,
      gaps: gaps.map((gap) => ({
        id: gap.id,
        code: gap.code,
        message: gap.message,
        domain: gap.domain,
        ownerSeat: gap.ownerSeat,
        ownerPersonId: gap.ownerPersonId,
        origin: gap.origin,
        state: gap.state,
      })),
      gapWorkItems: workItems,
      artifact,
      failedPredicates: gaps
        .filter((gap) => gap.state === 'OPEN')
        .map((gap) => ({
          code: gap.code,
          message: gap.message,
          ownerSeat: gap.ownerSeat,
          ownerPersonId: gap.ownerPersonId,
          workItemDisplayId:
            workItems.find((item) => item.gapId === gap.id)?.workItemDisplayId ?? null,
        })),
      authorityStrip: {
        gate: 'G1',
        gateStatus: evaluation?.result.status ?? null,
        snapshotHash: evaluation?.snapshotSha256 ?? null,
        validity: passport?.validity ?? evaluation?.validity ?? 'VALID',
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId: null,
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  private authorizeManage(principal: AuthenticatedPrincipal): void {
    this.policy.authorize({
      principal,
      action: 'processAssurance.feedstock.manage',
      resource: { organizationId: principal.organizationId },
    });
  }

  private requireIdempotencyKey(idempotencyKey: string): void {
    if (!ProcessAssuranceIdempotencyKeySchema.safeParse(idempotencyKey).success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating process-assurance commands require an Idempotency-Key.',
      );
    }
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'An authenticated session is required.');
    }
    return principal.sessionId;
  }

  private async requirePilot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredPilot> {
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const pilot = await this.store.findPilot(principal.organizationId, pilotId);
    if (!pilot || pilot.projectId !== projectId) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.', {
        pilotId,
        projectId,
      });
    }
    return pilot;
  }

  private async requireLot(
    principal: AuthenticatedPrincipal,
    lotId: string,
  ): Promise<FeedstockLot> {
    const lot = await this.store.findLot(principal.organizationId, lotId);
    if (!lot) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock lot is unavailable.', { lotId });
    }
    return lot;
  }

  private async requireContainer(
    principal: AuthenticatedPrincipal,
    containerId: string,
  ): Promise<FeedstockContainer> {
    const container = await this.store.findContainer(principal.organizationId, containerId);
    if (!container) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock container is unavailable.', {
        containerId,
      });
    }
    return container;
  }
}

function toCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => toCanonicalJson(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${toCanonicalJson(record[key])}`)
    .join(',')}}`;
}
