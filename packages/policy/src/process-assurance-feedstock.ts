// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  ChemistryDistributionSchema,
  BokFactPayloadSchema,
  FeedstockG1SnapshotContextSchema,
  FeedstockG1SnapshotSchema,
  GateEvaluationResultSchema,
  GateEvidenceItemSchema,
  PsdDistributionSchema,
  type CharacterizationComparison,
  type CharacterizationResult,
  type EvidenceDomain,
  type FeedstockGenealogyEdge,
  type FeedstockG1SnapshotContext,
  type GateEvaluationResult,
  type GateEvidenceItem,
  type GateGap,
  type BuiltG1Snapshot,
} from '@forgeops/shared';

export interface GenealogyEdgeInput {
  ancestorLotId: string;
  descendantLotId: string;
}

export function isSelfGenealogyEdge(edge: GenealogyEdgeInput): boolean {
  return edge.ancestorLotId === edge.descendantLotId;
}

export function genealogyCreatesCycle(
  existing: readonly GenealogyEdgeInput[],
  incoming: readonly GenealogyEdgeInput[],
): boolean {
  const adjacency = new Map<string, Set<string>>();

  const addEdge = (ancestorLotId: string, descendantLotId: string): boolean => {
    if (ancestorLotId === descendantLotId) {
      return true;
    }

    const next = adjacency.get(ancestorLotId) ?? new Set<string>();
    next.add(descendantLotId);
    adjacency.set(ancestorLotId, next);

    const stack = [descendantLotId];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current || seen.has(current)) {
        continue;
      }
      if (current === ancestorLotId) {
        return true;
      }
      seen.add(current);
      for (const child of adjacency.get(current) ?? []) {
        stack.push(child);
      }
    }

    return false;
  };

  for (const edge of existing) {
    if (addEdge(edge.ancestorLotId, edge.descendantLotId)) {
      return true;
    }
  }

  for (const edge of incoming) {
    if (addEdge(edge.ancestorLotId, edge.descendantLotId)) {
      return true;
    }
  }

  return false;
}

export function collectAncestorLotIds(
  edges: readonly Pick<FeedstockGenealogyEdge, 'ancestorLotId' | 'descendantLotId'>[],
  lotId: string,
): string[] {
  const ancestors = new Set<string>();
  const stack = [lotId];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    for (const edge of edges) {
      if (edge.descendantLotId === current && !ancestors.has(edge.ancestorLotId)) {
        ancestors.add(edge.ancestorLotId);
        stack.push(edge.ancestorLotId);
      }
    }
  }
  return [...ancestors].sort();
}

export function compareCharacterizationMethods(
  left: Pick<CharacterizationResult, 'id' | 'domain' | 'methodFamily' | 'basis' | 'units'>,
  right: Pick<CharacterizationResult, 'id' | 'domain' | 'methodFamily' | 'basis' | 'units'>,
): CharacterizationComparison {
  if (left.domain !== right.domain) {
    return {
      leftResultId: left.id,
      rightResultId: right.id,
      comparability: 'NON_COMPARABLE',
      reasonCode: 'NON_COMPARABLE',
      message: 'Characterization results in different domains cannot be compared.',
    };
  }

  if (left.methodFamily !== right.methodFamily) {
    return {
      leftResultId: left.id,
      rightResultId: right.id,
      comparability: 'NON_COMPARABLE',
      reasonCode: 'NON_COMPARABLE',
      message: 'Incompatible characterization method families are NON_COMPARABLE.',
    };
  }

  if (left.basis !== right.basis || left.units !== right.units) {
    return {
      leftResultId: left.id,
      rightResultId: right.id,
      comparability: 'NON_COMPARABLE',
      reasonCode: 'NON_COMPARABLE',
      message: 'Results with different basis or units are NON_COMPARABLE.',
    };
  }

  return {
    leftResultId: left.id,
    rightResultId: right.id,
    comparability: 'COMPARABLE',
    reasonCode: 'COMPARABLE',
    message: 'Results share method family, domain, basis, and units.',
  };
}

export function parsePsdCsv(
  csvText: string,
):
  | { ok: true; distribution: ReturnType<typeof PsdDistributionSchema.parse> }
  | { ok: false; code: string; message: string } {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { ok: false, code: 'PSD_INCOMPLETE', message: 'PSD CSV is empty.' };
  }

  const metadata: Record<string, string> = {};
  const bins: Array<{ binLow: number; binHigh: number; fraction: number }> = [];
  const repeats: Array<{ repeatIndex: number; d10: number; d50: number; d90: number }> = [];
  let rowKind: 'BINS' | 'REPEATS' | null = null;

  for (const line of lines) {
    if (line.startsWith('#')) {
      const assignment = line.slice(1).trim();
      const separator = assignment.indexOf('=');
      if (separator > 0) {
        metadata[assignment.slice(0, separator).trim()] = assignment.slice(separator + 1).trim();
      }
      continue;
    }

    const cells = line.split(',').map((cell) => cell.trim());
    if (cells[0]?.toLowerCase() === 'bin_low') {
      rowKind = 'BINS';
      continue;
    }
    if (cells[0]?.toLowerCase() === 'repeat_index') {
      rowKind = 'REPEATS';
      continue;
    }

    if (
      rowKind === 'BINS' &&
      cells.length >= 3 &&
      Number.isFinite(Number(cells[0])) &&
      Number.isFinite(Number(cells[1])) &&
      Number.isFinite(Number(cells[2]))
    ) {
      bins.push({
        binLow: Number(cells[0]),
        binHigh: Number(cells[1]),
        fraction: Number(cells[2]),
      });
      continue;
    }

    if (
      rowKind === 'REPEATS' &&
      cells.length >= 4 &&
      cells.slice(0, 4).every((cell) => Number.isFinite(Number(cell)))
    ) {
      repeats.push({
        repeatIndex: Number(cells[0]),
        d10: Number(cells[1]),
        d50: Number(cells[2]),
        d90: Number(cells[3]),
      });
    }
  }

  const parsed = PsdDistributionSchema.safeParse({
    bins,
    basis: metadata.basis,
    methodKey: metadata.method_key,
    d10: Number(metadata.d10),
    d50: Number(metadata.d50),
    d90: Number(metadata.d90),
    lowerTailFraction: Number(metadata.lower_tail),
    upperTailFraction: Number(metadata.upper_tail),
    repeats,
    units: metadata.units,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: 'PSD_INCOMPLETE',
      message:
        'PSD import is incomplete. Raw bins, basis, method, D10/D50/D90, tails, and repeats are required. D50 alone cannot pass.',
    };
  }

  return { ok: true, distribution: parsed.data };
}

export function parseChemistryCsv(
  csvText: string,
):
  | { ok: true; distribution: ReturnType<typeof ChemistryDistributionSchema.parse> }
  | { ok: false; code: string; message: string } {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { ok: false, code: 'CHEMISTRY_INCOMPLETE', message: 'Chemistry CSV is empty.' };
  }

  const metadata: Record<string, string> = {};
  const analytes: Array<{ analyte: string; value: number; unit: string }> = [];

  for (const line of lines) {
    if (line.startsWith('#')) {
      const assignment = line.slice(1).trim();
      const separator = assignment.indexOf('=');
      if (separator > 0) {
        metadata[assignment.slice(0, separator).trim()] = assignment.slice(separator + 1).trim();
      }
      continue;
    }

    const cells = line.split(',').map((cell) => cell.trim());
    if (cells[0]?.toLowerCase() === 'analyte') {
      continue;
    }

    if (cells.length >= 3 && cells[0]) {
      analytes.push({
        analyte: cells[0],
        value: Number(cells[1]),
        unit: cells[2] || metadata.unit || metadata.units_basis || '',
      });
    }
  }

  const parsed = ChemistryDistributionSchema.safeParse({
    methodKey: metadata.method_key,
    analytes,
    unitsBasis: metadata.units_basis ?? metadata.unit,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: 'CHEMISTRY_INCOMPLETE',
      message: 'Chemistry import requires a method and at least one analyte with units.',
    };
  }

  return { ok: true, distribution: parsed.data };
}

function builderGap(domain: EvidenceDomain | null, code: string, message: string): GateGap {
  return { domain, code, message };
}

function resultQualifies(result: CharacterizationResult, targetIdentityKey: string): boolean {
  if (result.materialIdentityKey !== targetIdentityKey) {
    return false;
  }
  if (result.pinKind === 'FIXTURE_ASSUMPTION' || result.evidenceType === 'ASSUMED') {
    return false;
  }
  if (result.validity !== 'VERIFIED') {
    return false;
  }
  if (result.realWorldAuthority !== false) {
    return false;
  }
  return true;
}

function toEvidenceItem(result: CharacterizationResult): GateEvidenceItem {
  return GateEvidenceItemSchema.parse({
    domain: result.domain,
    evidenceType: result.evidenceType,
    pinKind: result.pinKind,
    validity: result.validity,
    dataClassification: result.dataClassification,
    materialIdentityKey: result.materialIdentityKey,
    methodId: result.methodKey,
    instrumentId: result.instrumentId,
    laboratoryId: result.laboratoryId,
    rawAssetSha256: result.rawAssetSha256,
    reviewerPersonId: result.reviewerPersonId,
    realWorldAuthority: false,
  });
}

export function mergeG1Evaluation(
  evaluated: GateEvaluationResult,
  builderGaps: GateGap[],
): GateEvaluationResult {
  const gaps = [...builderGaps, ...evaluated.gaps];
  const unique = gaps.filter(
    (gap, index) =>
      gaps.findIndex(
        (candidate) => candidate.code === gap.code && candidate.domain === gap.domain,
      ) === index,
  );
  if (evaluated.status === 'PROHIBITED') {
    return GateEvaluationResultSchema.parse({
      ...evaluated,
      gaps: unique.length > 0 ? unique : evaluated.gaps,
    });
  }
  if (unique.length > 0) {
    return GateEvaluationResultSchema.parse({
      ...evaluated,
      status: 'FAIL',
      gaps: unique,
    });
  }
  return evaluated;
}

export function buildG1SnapshotFromRecords(input: unknown): BuiltG1Snapshot {
  const parsed = FeedstockG1SnapshotContextSchema.parse(input);
  const context: FeedstockG1SnapshotContext = parsed;
  const gaps: GateGap[] = [];
  const evidence: GateEvidenceItem[] = [];
  const evidenceResultIds: string[] = [];
  const identityKey = context.lot.materialIdentityKey;

  if (!context.requirementsAuthorityPresent) {
    gaps.push(
      builderGap(
        null,
        'AUTHORITY_PACK_MISSING',
        'G1 requires a released requirements/applicability authority pack.',
      ),
    );
  }
  if (!context.materialsAuthorityPresent || !context.qualityAuthorityPresent) {
    gaps.push(
      builderGap(
        null,
        'AUTHORITY_SEAT_MISSING',
        'G1 requires named MATERIALS and QUALITY authority seats.',
      ),
    );
  }

  if (context.product.materialIdentityKey !== identityKey) {
    gaps.push(
      builderGap(null, 'EQUIVALENCE_REFUSED', 'Product and lot material identities must match.'),
    );
  }

  if (context.container.status !== 'SEALED' && context.container.status !== 'OPEN') {
    gaps.push(
      builderGap(
        'EXPOSURE_CUSTODY',
        'CONTAINER_STATUS_INELIGIBLE',
        'G1 requires a usable SEALED or OPEN container; quarantined, depleted, or invalidated containers fail closed.',
      ),
    );
  }

  if (!context.sample || !context.sample.representative) {
    gaps.push(
      builderGap(
        'SAMPLING',
        'SAMPLING_NOT_REPRESENTATIVE',
        'G1 requires a traceable representative sampling event on the current container.',
      ),
    );
  } else if (context.sample.containerId !== context.container.id) {
    gaps.push(
      builderGap(
        'SAMPLING',
        'EQUIVALENCE_REFUSED',
        'The sample is not from the evaluated container.',
      ),
    );
  } else if (context.sample.lotId !== context.lot.id) {
    gaps.push(
      builderGap(
        'SAMPLING',
        'EQUIVALENCE_REFUSED',
        'The sample lot does not match the container lot.',
      ),
    );
  } else {
    const samplingMethod = context.methods.find((method) => method.id === context.sample?.methodId);
    if (
      !samplingMethod ||
      samplingMethod.family !== 'SAMPLING_RECORD' ||
      samplingMethod.domain !== 'SAMPLING'
    ) {
      gaps.push(
        builderGap(
          'SAMPLING',
          'SAMPLING_METHOD_INVALID',
          'Representative sampling must cite a registered SAMPLING_RECORD method in the SAMPLING domain.',
        ),
      );
    }
  }

  const latestCustody = [...context.custodyEvents].sort((left, right) =>
    right.recordedAt.localeCompare(left.recordedAt),
  )[0];

  if (!context.container.custodyHolderPersonId || !context.container.custodyRecordedAt) {
    gaps.push(
      builderGap(
        'EXPOSURE_CUSTODY',
        'CUSTODY_MISSING',
        'Current container custody must be recorded on the container and is never inferred from the lot.',
      ),
    );
  } else {
    if (
      !latestCustody ||
      latestCustody.containerId !== context.container.id ||
      latestCustody.custodyHolderPersonId !== context.container.custodyHolderPersonId ||
      latestCustody.custodyLocation !== context.container.custodyLocation ||
      latestCustody.recordedAt !== context.container.custodyRecordedAt
    ) {
      gaps.push(
        builderGap(
          'EXPOSURE_CUSTODY',
          'CUSTODY_HISTORY_MISSING',
          'Current custody must be backed by the latest immutable container custody event.',
        ),
      );
    }
  }

  const latestExposure = [...context.exposures].sort((left, right) => {
    const rightEffectiveAt = Math.max(
      new Date(right.occurredAt).getTime(),
      new Date(right.recordedAt).getTime(),
    );
    const leftEffectiveAt = Math.max(
      new Date(left.occurredAt).getTime(),
      new Date(left.recordedAt).getTime(),
    );
    return rightEffectiveAt - leftEffectiveAt || right.id.localeCompare(left.id);
  })[0];

  if (!latestExposure) {
    gaps.push(
      builderGap(
        'EXPOSURE_CUSTODY',
        'EXPOSURE_MISSING',
        'Current container exposure must be recorded on the container.',
      ),
    );
  }

  const sampleResults = context.sample
    ? [...context.results]
        .filter((result) => result.sampleId === context.sample?.id)
        .sort((left, right) =>
          `${right.createdAt}${right.id}`.localeCompare(`${left.createdAt}${left.id}`),
        )
        .filter(
          (result, index, results) =>
            results.findIndex((candidate) => candidate.domain === result.domain) === index,
        )
    : [];

  for (const result of sampleResults) {
    const method = context.methods.find((candidate) => candidate.id === result.methodId);
    if (
      !method ||
      method.methodKey !== result.methodKey ||
      method.family !== result.methodFamily ||
      method.domain !== result.domain
    ) {
      gaps.push(
        builderGap(
          result.domain,
          'METHOD_RECORD_MISMATCH',
          'Characterization evidence must match its registered method key, family, and domain.',
        ),
      );
      continue;
    }

    if (result.lotId !== context.lot.id || result.containerId !== context.container.id) {
      gaps.push(
        builderGap(
          result.domain,
          'EQUIVALENCE_REFUSED',
          'Characterization result lot/container/sample identity is inconsistent.',
        ),
      );
      continue;
    }

    if (result.materialIdentityKey !== identityKey) {
      gaps.push(
        builderGap(
          result.domain,
          'EQUIVALENCE_REFUSED',
          'Characterization result material identity does not match the target lot.',
        ),
      );
      continue;
    }

    if (result.domain === 'PSD_RAW') {
      const psd = PsdDistributionSchema.safeParse(result.payload);
      if (
        !psd.success ||
        psd.data.methodKey !== result.methodKey ||
        psd.data.basis !== result.basis ||
        psd.data.units !== result.units
      ) {
        gaps.push(
          builderGap(
            'PSD_RAW',
            'PSD_INCOMPLETE',
            'D50-only or otherwise incomplete PSD cannot satisfy G1. Raw bins, basis, method, D10/D50/D90, tails, and repeats are required.',
          ),
        );
        continue;
      }
    }

    if (result.domain === 'CHEMISTRY') {
      const chemistry = ChemistryDistributionSchema.safeParse(result.payload);
      if (
        !chemistry.success ||
        chemistry.data.methodKey !== result.methodKey ||
        chemistry.data.unitsBasis !== result.units
      ) {
        gaps.push(
          builderGap(
            'CHEMISTRY',
            'CHEMISTRY_INCOMPLETE',
            'Qualification chemistry must include the registered method, analytes, and units.',
          ),
        );
        continue;
      }
    }

    if (result.domain !== 'PSD_RAW' && result.domain !== 'CHEMISTRY') {
      const factPayload = BokFactPayloadSchema.safeParse(result.payload);
      if (!factPayload.success || factPayload.data.methodKey !== result.methodKey) {
        gaps.push(
          builderGap(
            result.domain,
            'BOK_FACT_INCOMPLETE',
            'Required feedstock facts must include a registered method key and at least one typed fact.',
          ),
        );
        continue;
      }
    }

    if (result.domain === 'EXPOSURE_CUSTODY' && latestExposure) {
      const evidenceTime = new Date(result.createdAt).getTime();
      const requiredTime = Math.max(
        new Date(latestExposure.occurredAt).getTime(),
        new Date(latestExposure.recordedAt).getTime(),
        context.container.custodyRecordedAt
          ? new Date(context.container.custodyRecordedAt).getTime()
          : Number.POSITIVE_INFINITY,
      );
      if (evidenceTime < requiredTime) {
        gaps.push(
          builderGap(
            'EXPOSURE_CUSTODY',
            'EXPOSURE_EVIDENCE_STALE',
            'Exposure/custody evidence must be reviewed after the latest exposure and custody event.',
          ),
        );
        continue;
      }
    }

    if (result.validity === 'NON_COMPARABLE') {
      gaps.push(
        builderGap(
          result.domain,
          'NON_COMPARABLE',
          'Incompatible or insufficient characterization methods are NON_COMPARABLE and fail closed.',
        ),
      );
      continue;
    }

    if (!resultQualifies(result, identityKey) || !result.reviewerPersonId) {
      continue;
    }

    evidence.push(toEvidenceItem(result));
    evidenceResultIds.push(result.id);
  }

  const snapshot = FeedstockG1SnapshotSchema.parse({
    gate: 'G1',
    targetMaterialIdentityKey: identityKey,
    evidenceMaterialIdentityKey: identityKey,
    criticality: context.criticality,
    isCandidate: context.product.isCandidate,
    isNewProduct: context.product.isNewProduct,
    designation: context.product.designation,
    intendedEvidenceUse: context.intendedEvidenceUse,
    supplierManufacturingChange: context.product.supplierManufacturingChange,
    invokedRequirements: context.invokedRequirements,
    dataClassification: context.dataClassification,
    governingSpecRevision: context.governingSpecRevision,
    requestedDisposition: 'NONE',
    requirementsBaselinePresent: context.requirementsAuthorityPresent,
    technicalApproverPresent: context.materialsAuthorityPresent && context.qualityAuthorityPresent,
    intakeComplete: true,
    analoguesRecorded: true,
    baselineFrozen: true,
    baselineReleased: true,
    citedFixtureAssumptions: [],
    evidence,
    feedstockContext: {
      productId: context.product.id,
      lotId: context.lot.id,
      containerId: context.container.id,
      sampleId: context.sample?.id ?? null,
      evidenceResultIds,
      latestExposureId: latestExposure?.id ?? null,
      latestCustodyEventId: latestCustody?.id ?? null,
      custodyHolderPersonId: context.container.custodyHolderPersonId,
      custodyRecordedAt: context.container.custodyRecordedAt,
      asOf: context.asOf,
    },
  });

  return {
    snapshot,
    builderGaps: gaps,
    evidenceResultIds,
    latestExposureId: latestExposure?.id ?? null,
    latestCustodyEventId: latestCustody?.id ?? null,
    custodyHolderPersonId: context.container.custodyHolderPersonId,
  };
}
