// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import {
  G2GateSnapshotSchema,
  GateEvaluationResultSchema,
  TRANSFER_REQUIRED_DOMAINS,
  TransferSnapshotSchema,
  TransferEvaluationResultSchema,
  generatedNarrativeContainsBannedPhrase,
  type G2GateSnapshot,
  type GateEvaluationResult,
  type GateGap,
  type ProcessEnvelopeState,
  type TransferDomain,
  type TransferDomainComparison,
  type TransferEvaluationResult,
  type TransferSnapshot,
} from '@forgeops/shared';

import { deny, type PolicyDecision } from './policy';

const EnvelopePromotionInputSchema = z.object({
  from: z
    .enum([
      'OBSERVED_POINT',
      'DEVELOPMENT_REGION',
      'QUALIFICATION_CANDIDATE',
      'APPROVED_PROCESS_REGION',
      'INVALIDATED',
    ])
    .nullable(),
  to: z.enum([
    'OBSERVED_POINT',
    'DEVELOPMENT_REGION',
    'QUALIFICATION_CANDIDATE',
    'APPROVED_PROCESS_REGION',
    'INVALIDATED',
  ]),
  couponCount: z.number().int().nonnegative(),
  g2Status: z
    .enum([
      'DRAFT',
      'IN_REVIEW',
      'PASS',
      'PASS_WITH_CONSTRAINT',
      'FAIL',
      'INVALIDATED',
      'SUPERSEDED',
      'PROHIBITED',
    ])
    .nullable(),
  safetySeatOccupied: z.boolean(),
  empiricalOrCouponAnchorsPresent: z.boolean(),
  literatureOrModelOnly: z.boolean(),
  doePlanOnly: z.boolean(),
});

function closedFail(gaps: GateGap[]): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate: 'G2',
    status: 'FAIL',
    ruleIds: ['g2-envelope'],
    gaps,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function passingG2(gaps: GateGap[]): GateEvaluationResult {
  return GateEvaluationResultSchema.parse({
    gate: 'G2',
    status: gaps.length > 0 ? 'PASS_WITH_CONSTRAINT' : 'PASS',
    ruleIds: ['g2-envelope'],
    gaps,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

function siblingVariantPair(left: string, right: string): boolean {
  const pair = [left, right].sort().join('|');
  return pair === '4330|4330M' || pair === '4330|4330V' || pair === '4330M|4330V';
}

function domainEvidence(
  snapshot: TransferSnapshot,
  domain: TransferDomain,
  side: 'REFERENCE' | 'CANDIDATE',
) {
  return snapshot.evidence.filter((item) => item.domain === domain && item.side === side);
}

function compareTransferDomain(
  snapshot: TransferSnapshot,
  domain: TransferDomain,
): TransferDomainComparison {
  const reference = domainEvidence(snapshot, domain, 'REFERENCE');
  const candidate = domainEvidence(snapshot, domain, 'CANDIDATE');

  if (reference.length === 0 || candidate.length === 0) {
    return {
      domain,
      comparability: 'GAP',
      referenceEvidenceType: reference[0]?.evidenceType ?? null,
      candidateEvidenceType: candidate[0]?.evidenceType ?? null,
      methodFamily: reference[0]?.methodFamily ?? candidate[0]?.methodFamily ?? null,
      reasonCode: 'TRANSFER_DOMAIN_GAP',
      message: `Required ${domain} evidence is missing on one or both identities.`,
    };
  }

  if (
    [...reference, ...candidate].some(
      (item) => item.pinKind === 'FIXTURE_ASSUMPTION' || item.evidenceType === 'ASSUMED',
    )
  ) {
    return {
      domain,
      comparability: 'UNSUPPORTED',
      referenceEvidenceType: reference[0]?.evidenceType ?? null,
      candidateEvidenceType: candidate[0]?.evidenceType ?? null,
      methodFamily: reference[0]?.methodFamily ?? null,
      reasonCode: 'TRANSFER_ASSUMED_NOT_EVIDENCE',
      message: `FIXTURE_ASSUMPTION or ASSUMED cannot satisfy ${domain} transfer comparability.`,
    };
  }

  const referenceMethods = [...new Set(reference.map((item) => item.methodFamily))].sort();
  const candidateMethods = [...new Set(candidate.map((item) => item.methodFamily))].sort();
  if (JSON.stringify(referenceMethods) !== JSON.stringify(candidateMethods)) {
    return {
      domain,
      comparability: 'NON_COMPARABLE',
      referenceEvidenceType: reference[0]?.evidenceType ?? null,
      candidateEvidenceType: candidate[0]?.evidenceType ?? null,
      methodFamily: reference[0]?.methodFamily ?? null,
      reasonCode: 'NON_COMPARABLE',
      message: `${domain} methods are incompatible across the two identities.`,
    };
  }

  const usable = [...reference, ...candidate].every(
    (item) =>
      (item.evidenceType === 'MEASURED' || item.evidenceType === 'HUMAN_APPROVED') &&
      item.validity === 'VERIFIED',
  );

  if (!usable) {
    return {
      domain,
      comparability: 'UNSUPPORTED',
      referenceEvidenceType: reference[0]?.evidenceType ?? null,
      candidateEvidenceType: candidate[0]?.evidenceType ?? null,
      methodFamily: reference[0]?.methodFamily ?? null,
      reasonCode: 'TRANSFER_UNAPPROVED',
      message: `${domain} evidence is not approved measured development evidence.`,
    };
  }

  return {
    domain,
    comparability: 'COMPARABLE',
    referenceEvidenceType: reference[0]?.evidenceType ?? null,
    candidateEvidenceType: candidate[0]?.evidenceType ?? null,
    methodFamily: reference[0]?.methodFamily ?? null,
    reasonCode: 'TRANSFER_DOMAIN_COMPARABLE',
    message: `${domain} is method-comparable for screening only; it does not authorize parameter copy.`,
  };
}

export function evaluateTransferAssessment(input: unknown): TransferEvaluationResult {
  const parsed = TransferSnapshotSchema.safeParse(input);
  if (!parsed.success) {
    return TransferEvaluationResultSchema.parse({
      conclusion: 'UNSUPPORTED',
      domainComparisons: [],
      gaps: [
        {
          domain: null,
          code: 'SNAPSHOT_INVALID',
          message: 'Transfer snapshot failed validation.',
        },
      ],
      generatedNarrative:
        'Transfer assessment is unsupported because the frozen snapshot failed validation.',
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  }

  const snapshot = parsed.data;
  if (snapshot.referenceMaterialIdentityKey === snapshot.candidateMaterialIdentityKey) {
    return TransferEvaluationResultSchema.parse({
      conclusion: 'UNSUPPORTED',
      domainComparisons: [],
      gaps: [
        {
          domain: null,
          code: 'TRANSFER_SAME_IDENTITY',
          message: 'A transfer assessment requires two distinct MaterialIdentity keys.',
        },
      ],
      generatedNarrative:
        'Transfer assessment is unsupported because the reference and candidate identities are the same object.',
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  }

  const domainComparisons = TRANSFER_REQUIRED_DOMAINS.map((domain) =>
    compareTransferDomain(snapshot, domain),
  );
  const gaps: TransferEvaluationResult['gaps'] = domainComparisons
    .filter((item) => item.comparability !== 'COMPARABLE')
    .map((item) => ({
      domain: item.domain,
      code: item.reasonCode,
      message: item.message,
    }));

  let conclusion: TransferEvaluationResult['conclusion'] = 'DEVELOPMENT_REQUIRED';
  if (siblingVariantPair(snapshot.referenceDesignation, snapshot.candidateDesignation)) {
    conclusion = 'NON_COMPARABLE';
    gaps.unshift({
      domain: null,
      code: 'EQUIVALENCE_REFUSED',
      message:
        'Cross-identity evidence use among 4330, 4330M, and 4330V is refused without an explicit later transfer rule.',
    });
  } else if (domainComparisons.every((item) => item.comparability === 'NON_COMPARABLE')) {
    conclusion = 'NON_COMPARABLE';
  } else if (domainComparisons.every((item) => item.comparability === 'UNSUPPORTED')) {
    conclusion = 'UNSUPPORTED';
  } else if (domainComparisons.every((item) => item.comparability === 'COMPARABLE')) {
    conclusion = 'TRANSFER_SCREENABLE';
  }

  const generatedNarrative =
    conclusion === 'TRANSFER_SCREENABLE'
      ? `Transfer assessment from ${snapshot.referenceDesignation} to ${snapshot.candidateDesignation} is screenable only. Parameter copying remains refused.`
      : `Transfer assessment from ${snapshot.referenceDesignation} to ${snapshot.candidateDesignation} concludes ${conclusion}. Analogue evidence does not authorize candidate process settings.`;

  const banned = generatedNarrativeContainsBannedPhrase(
    generatedNarrative,
    snapshot.evidence.filter((item) => item.quotedTitle).map((item) => item.title),
  );
  if (banned) {
    return TransferEvaluationResultSchema.parse({
      conclusion: 'UNSUPPORTED',
      domainComparisons,
      gaps: [
        {
          domain: null,
          code: 'BANNED_GENERATED_PHRASE',
          message: `Generated transfer narrative contained a banned phrase: ${banned}.`,
        },
      ],
      generatedNarrative:
        'Transfer assessment is unsupported because the generated narrative failed the language rule.',
      productionReleaseState: 'NOT_AUTHORIZED',
    });
  }

  return TransferEvaluationResultSchema.parse({
    conclusion,
    domainComparisons,
    gaps,
    generatedNarrative,
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

export function evaluateG2(input: unknown): GateEvaluationResult {
  try {
    const rawSnapshot =
      input && typeof input === 'object' && 'snapshot' in input
        ? (input as { snapshot: unknown }).snapshot
        : input;
    const parsed = G2GateSnapshotSchema.safeParse(rawSnapshot);
    if (!parsed.success) {
      return closedFail([
        { domain: null, code: 'SNAPSHOT_INVALID', message: 'G2 input failed validation.' },
      ]);
    }

    const snapshot = parsed.data;
    const gaps: GateGap[] = [];

    if (snapshot.targetMaterialIdentityKey !== snapshot.evidenceMaterialIdentityKey) {
      gaps.push({
        domain: null,
        code: 'EQUIVALENCE_REFUSED',
        message: 'Process evidence from a different material identity cannot satisfy G2.',
      });
    }

    if (
      snapshot.evidence.some(
        (item) => item.materialIdentityKey !== snapshot.targetMaterialIdentityKey,
      )
    ) {
      gaps.push({
        domain: null,
        code: 'G2_EVIDENCE_IDENTITY_MISMATCH',
        message: 'Every G2 evidence item must share the target material identity.',
      });
    }

    if (snapshot.evidence.some((item) => item.validity !== 'VERIFIED')) {
      gaps.push({
        domain: null,
        code: 'G2_EVIDENCE_NOT_VERIFIED',
        message: 'Draft, pending, invalid, expired, or superseded evidence cannot satisfy G2.',
      });
    }

    if (
      snapshot.evidence.some(
        (item) => item.pinKind === 'FIXTURE_ASSUMPTION' || item.evidenceType === 'ASSUMED',
      )
    ) {
      gaps.push({
        domain: null,
        code: 'G2_UNGROUNDED_EVIDENCE',
        message: 'Assumed or fixture evidence cannot satisfy G2.',
      });
    }

    if (snapshot.copiesParametersAcrossIdentities) {
      gaps.push({
        domain: null,
        code: 'G2_PARAMETER_COPY_REFUSED',
        message: 'Process parameters cannot be copied across distinct MaterialIdentity keys.',
      });
    }

    if (snapshot.treatsFixtureAssumptionAsMeasured) {
      gaps.push({
        domain: null,
        code: 'FIXTURE_ASSUMPTION_NOT_EVIDENCE',
        message: 'A fixture assumption cannot be treated as measured process evidence.',
      });
    }

    if (snapshot.productionReleaseRequested) {
      gaps.push({
        domain: null,
        code: 'PRODUCTION_RELEASE_NOT_AUTHORIZED',
        message: 'Production release remains NOT_AUTHORIZED for this increment.',
      });
    }

    if (snapshot.g2InputsStale) {
      gaps.push({
        domain: null,
        code: 'G2_STALE',
        message: 'G2 backing records are stale and must be re-evaluated.',
      });
    }

    if (snapshot.g1Status !== 'PASS' && snapshot.g1Status !== 'PASS_WITH_CONSTRAINT') {
      gaps.push({
        domain: null,
        code: 'G2_G1_MISSING',
        message: 'G2 requires current G1 PASS or PASS_WITH_CONSTRAINT for the bound container.',
      });
    }

    if (snapshot.g1Stale) {
      gaps.push({
        domain: null,
        code: 'G2_G1_STALE',
        message: 'The G1 backing evaluation is stale.',
      });
    }

    if (!snapshot.hasApprovedReferenceOrDevelopmentEvidence) {
      gaps.push({
        domain: null,
        code: 'G2_EVIDENCE_MISSING',
        message: 'G2 requires approved reference or development evidence.',
      });
    }

    if (!snapshot.scopeIdentified) {
      gaps.push({
        domain: null,
        code: 'G2_SCOPE_MISSING',
        message: 'G2 requires an explicit process scope.',
      });
    }

    if (!snapshot.empiricalBoundsPresent) {
      gaps.push({
        domain: null,
        code: 'G2_BOUNDS_MISSING',
        message: 'G2 requires explicit empirical bounds; numeric limits are never inferred.',
      });
    }

    if (!snapshot.responsesPresent) {
      gaps.push({
        domain: null,
        code: 'G2_RESPONSES_MISSING',
        message: 'G2 requires recorded process responses.',
      });
    }

    if (!snapshot.gapsIdentified) {
      gaps.push({
        domain: null,
        code: 'G2_GAPS_MISSING',
        message: 'G2 requires explicit gap identification, including an empty owned list.',
      });
    }

    if (!snapshot.allowedUseIdentified) {
      gaps.push({
        domain: null,
        code: 'G2_ALLOWED_USE_MISSING',
        message: 'G2 requires an explicit allowed-use statement.',
      });
    }

    if (snapshot.literatureOrModelOnly) {
      gaps.push({
        domain: null,
        code: 'G2_LITERATURE_NOT_RUN_AUTHORITY',
        message: 'Literature or model-only evidence is NOT RUN AUTHORITY.',
      });
    }

    if (snapshot.doePlanOnly) {
      gaps.push({
        domain: null,
        code: 'G2_DOE_NOT_RUN_AUTHORITY',
        message: 'A DOE plan is not run authority.',
      });
    }

    if (snapshot.physicalSettingsPresent && !snapshot.safetySeatOccupied) {
      gaps.push({
        domain: null,
        code: 'G2_SAFETY_MISSING',
        message: 'Physical settings require an occupied SAFETY seat.',
      });
    }

    if (snapshot.physicalSettingsPresent && !snapshot.empiricalOrCouponAnchorsPresent) {
      gaps.push({
        domain: null,
        code: 'G2_EMPIRICAL_ANCHOR_MISSING',
        message: 'Physical settings require empirical or coupon anchors.',
      });
    }

    if (
      snapshot.claimedEnvelopeState !== 'OBSERVED_POINT' &&
      snapshot.claimedEnvelopeState !== 'INVALIDATED' &&
      snapshot.couponCount < 2
    ) {
      gaps.push({
        domain: null,
        code: 'G2_SINGLE_COUPON_NOT_REGION',
        message: 'A single coupon may create only OBSERVED_POINT.',
      });
    }

    if (
      snapshot.claimedEnvelopeState === 'QUALIFICATION_CANDIDATE' ||
      snapshot.claimedEnvelopeState === 'APPROVED_PROCESS_REGION'
    ) {
      gaps.push({
        domain: null,
        code: 'G2_HIGHER_ENVELOPE_REFUSED',
        message:
          'QUALIFICATION_CANDIDATE and APPROVED_PROCESS_REGION are not authorized in the CS3 first pass.',
      });
    }

    if (snapshot.evidence.some((item) => item.evidenceType === 'ASSUMED' && item.approved)) {
      gaps.push({
        domain: null,
        code: 'ASSUMED_NOT_EVIDENCE',
        message: 'ASSUMED evidence cannot authorize a G2 pass.',
      });
    }

    if (gaps.length > 0) {
      return closedFail(gaps);
    }

    return passingG2([]);
  } catch {
    return closedFail([
      { domain: null, code: 'EVALUATOR_FAULT', message: 'G2 evaluation failed closed.' },
    ]);
  }
}

export function evaluateEnvelopePromotion(input: unknown): PolicyDecision {
  try {
    const parsed = EnvelopePromotionInputSchema.safeParse(input);
    if (!parsed.success) {
      return deny('envelope-promotion-input-invalid');
    }

    const {
      from,
      to,
      couponCount,
      g2Status,
      safetySeatOccupied,
      empiricalOrCouponAnchorsPresent,
      literatureOrModelOnly,
      doePlanOnly,
    } = parsed.data;

    if (to === 'INVALIDATED') {
      if (from === null) {
        return deny('envelope-cannot-start-invalidated');
      }
      return { effect: 'ALLOW' };
    }

    if (from === 'INVALIDATED') {
      return deny('envelope-invalidated');
    }

    if (to === 'QUALIFICATION_CANDIDATE' || to === 'APPROVED_PROCESS_REGION') {
      return deny('envelope-higher-claim-refused');
    }

    if (literatureOrModelOnly || doePlanOnly) {
      return deny('envelope-not-run-authority');
    }

    if (to === 'OBSERVED_POINT') {
      if (from !== null) {
        return deny('envelope-promotion-not-allowed');
      }
      if (couponCount < 1) {
        return deny('envelope-coupon-required');
      }
      return { effect: 'ALLOW' };
    }

    if (to === 'DEVELOPMENT_REGION') {
      if (couponCount < 2) {
        return deny('envelope-single-coupon-not-region');
      }
      if (g2Status !== 'PASS' && g2Status !== 'PASS_WITH_CONSTRAINT') {
        return deny('envelope-requires-g2');
      }
      if (!safetySeatOccupied || !empiricalOrCouponAnchorsPresent) {
        return deny('envelope-requires-safety-and-empirical');
      }
      if (from !== 'OBSERVED_POINT') {
        return deny('envelope-promotion-not-allowed');
      }
      return { effect: 'ALLOW' };
    }

    return deny('envelope-promotion-not-allowed');
  } catch {
    return deny('envelope-promotion-fault');
  }
}

export function mergeG2Evaluation(
  evaluation: GateEvaluationResult,
  builderGaps: readonly GateGap[],
): GateEvaluationResult {
  if (builderGaps.length === 0) {
    return evaluation;
  }

  return GateEvaluationResultSchema.parse({
    ...evaluation,
    status: 'FAIL',
    gaps: [...evaluation.gaps, ...builderGaps],
    productionReleaseState: 'NOT_AUTHORIZED',
  });
}

export function isPassingG2(status: GateEvaluationResult['status'] | null): boolean {
  return status === 'PASS' || status === 'PASS_WITH_CONSTRAINT';
}

export function buildG2SnapshotFromRecords(input: {
  targetMaterialIdentityKey: string;
  evidenceMaterialIdentityKey: string;
  claimedEnvelopeState: G2GateSnapshot['claimedEnvelopeState'];
  couponCount: number;
  testResultCount: number;
  scope: string;
  empiricalBounds: readonly { value: string | null }[];
  responses: readonly string[];
  identifiedGaps: readonly string[] | null;
  allowedUse: string;
  safetySeatOccupied: boolean;
  literatureOrModelOnly: boolean;
  doePlanOnly: boolean;
  physicalSettingsPresent: boolean;
  g1Status: G2GateSnapshot['g1Status'];
  g1Stale: boolean;
  g2InputsStale: boolean;
  copiesParametersAcrossIdentities: boolean;
  treatsFixtureAssumptionAsMeasured: boolean;
  productionReleaseRequested: boolean;
  dataClassification: G2GateSnapshot['dataClassification'];
  evidence: G2GateSnapshot['evidence'];
}): { snapshot: G2GateSnapshot; builderGaps: GateGap[] } {
  const builderGaps: GateGap[] = [];
  if (input.targetMaterialIdentityKey !== input.evidenceMaterialIdentityKey) {
    builderGaps.push({
      domain: null,
      code: 'EQUIVALENCE_REFUSED',
      message: 'Process evidence must share the envelope material identity.',
    });
  }
  const snapshot = G2GateSnapshotSchema.parse({
    gate: 'G2',
    targetMaterialIdentityKey: input.targetMaterialIdentityKey,
    evidenceMaterialIdentityKey: input.evidenceMaterialIdentityKey,
    claimedEnvelopeState: input.claimedEnvelopeState,
    couponCount: input.couponCount,
    testResultCount: input.testResultCount,
    hasApprovedReferenceOrDevelopmentEvidence: input.evidence.some(
      (item) =>
        item.approved &&
        item.validity === 'VERIFIED' &&
        item.pinKind !== 'FIXTURE_ASSUMPTION' &&
        item.evidenceType !== 'ASSUMED' &&
        item.materialIdentityKey === input.targetMaterialIdentityKey,
    ),
    scopeIdentified: input.scope.trim().length > 0,
    empiricalBoundsPresent: input.empiricalBounds.some(
      (bound) =>
        bound.value !== null &&
        !['TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED'].includes(
          bound.value.trim().toUpperCase(),
        ),
    ),
    responsesPresent: input.responses.length > 0,
    gapsIdentified: input.identifiedGaps !== null,
    allowedUseIdentified: input.allowedUse.trim().length > 0,
    safetySeatOccupied: input.safetySeatOccupied,
    empiricalOrCouponAnchorsPresent: input.couponCount > 0 && input.testResultCount > 0,
    literatureOrModelOnly: input.literatureOrModelOnly,
    doePlanOnly: input.doePlanOnly,
    physicalSettingsPresent: input.physicalSettingsPresent,
    g1Status: input.g1Status,
    g1Stale: input.g1Stale,
    g2InputsStale: input.g2InputsStale,
    copiesParametersAcrossIdentities: input.copiesParametersAcrossIdentities,
    treatsFixtureAssumptionAsMeasured: input.treatsFixtureAssumptionAsMeasured,
    productionReleaseRequested: input.productionReleaseRequested,
    dataClassification: input.dataClassification,
    evidence: input.evidence,
  });
  return { snapshot, builderGaps };
}

export function allowedEnvelopeStates(from: ProcessEnvelopeState | null): ProcessEnvelopeState[] {
  if (from === null) {
    return ['OBSERVED_POINT'];
  }
  if (from === 'OBSERVED_POINT') {
    return ['DEVELOPMENT_REGION', 'INVALIDATED'];
  }
  if (from === 'DEVELOPMENT_REGION') {
    return ['INVALIDATED'];
  }
  return [];
}
