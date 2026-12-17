// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  ApiErrorSchema,
  BUILD_INITIATION_STEPS,
  BuildColdSprayApplicabilitySchema,
  BuildCriticalitySchema,
  BuildExportControlStatusSchema,
  BuildInitiationDraftSchema,
  BuildInitiationStepUpdateRequestSchema,
  BuildInitiationValidateRequestSchema,
  BuildItarStatusSchema,
  BuildMutationIdempotencyKeySchema,
  BuildPlannedSourceKindSchema,
  BuildSerialLotStrategySchema,
  BuildUnknownPathSchema,
  ProjectGovernanceClassificationSchema,
  type BuildControlsSection,
  type BuildInitiationDraft,
  type BuildInitiationStep,
  type BuildInitiationStepUpdateRequest,
  type BuildPlannedSource,
  type BuildProcessSection,
  type BuildProductSection,
  type BuildQualitySection,
  type BuildReviewReleaseSection,
  type BuildScopeSection,
  type BuildSourcesSection,
  type BuildTeamSection,
  type BuildUnknownDeclaration,
  type BuildUnknownPath,
  type Person,
} from '@forgeops/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  BrowserBuildCompletenessReportSchema,
  type BrowserBuildCompletenessReport,
  type BrowserReleasedBuildReceipt,
} from '../../../lib/build-initiations-api-contract';
import { BuildInitiationReleasePanel } from './build-initiation-release-panel';

const STEPS: ReadonlyArray<{
  id: BuildInitiationStep;
  label: string;
  description: string;
}> = [
  {
    id: 'SCOPE',
    label: 'Scope',
    description: 'Program, project purpose, customer, and criticality',
  },
  {
    id: 'PRODUCT',
    label: 'Product',
    description: 'Part identity, quantity, material, and references',
  },
  {
    id: 'CONTROLS',
    label: 'Controls',
    description: 'Classification, export, quality, and retention',
  },
  { id: 'TEAM', label: 'Team', description: 'Responsible functions, approvers, and deputies' },
  { id: 'SOURCES', label: 'Sources', description: 'Planned governing document set' },
  {
    id: 'PROCESS',
    label: 'Process',
    description: 'Route, equipment, outsourcing, and integrations',
  },
  {
    id: 'QUALITY',
    label: 'Quality',
    description: 'Acceptance, inspection, metrology, and evidence',
  },
  {
    id: 'REVIEW_RELEASE',
    label: 'Review',
    description: 'Explicit unknowns and release-readiness validation',
  },
];

const STEP_SECTION_KEY = {
  SCOPE: 'scope',
  PRODUCT: 'product',
  CONTROLS: 'controls',
  TEAM: 'team',
  SOURCES: 'sources',
  PROCESS: 'process',
  QUALITY: 'quality',
  REVIEW_RELEASE: 'reviewRelease',
} as const satisfies Record<BuildInitiationStep, keyof WizardSections>;

const fieldClass =
  'min-h-11 w-full rounded-sm border border-line bg-background px-3 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60';
const textAreaClass = `${fieldClass} min-h-28 py-3`;
const labelClass = 'font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted';
const secondaryButtonClass =
  'min-h-11 rounded-sm border border-line px-4 text-sm font-semibold hover:border-accent disabled:cursor-not-allowed disabled:opacity-50';
const primaryButtonClass =
  'min-h-11 rounded-sm bg-accent px-4 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50';

interface WizardSections {
  scope: BuildScopeSection;
  product: BuildProductSection;
  controls: BuildControlsSection;
  team: BuildTeamSection;
  sources: BuildSourcesSection;
  process: BuildProcessSection;
  quality: BuildQualitySection;
  reviewRelease: BuildReviewReleaseSection;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BuildWizardIdempotencyKeyStore {
  keyFor(
    draftId: string,
    version: number,
    step: BuildInitiationStep,
    requestFingerprint: string,
  ): string;
  clear(
    draftId: string,
    version: number,
    step: BuildInitiationStep,
    requestFingerprint: string,
  ): void;
}

interface SaveStepInput {
  draft: BuildInitiationDraft;
  step: BuildInitiationStep;
  currentStep: BuildInitiationStep;
  data: BuildInitiationStepUpdateRequest['data'];
  explicitUnknowns: BuildUnknownDeclaration[];
}

interface WizardRequestDependencies {
  fetchImpl?: typeof fetch;
  keyStore?: BuildWizardIdempotencyKeyStore;
}

interface ValidateDraftDependencies {
  fetchImpl?: typeof fetch;
  responseBinding: BuildInitiationResponseBinding;
}

interface SaveStepDependencies extends WizardRequestDependencies {
  responseBinding: BuildInitiationResponseBinding;
}

interface BuildInitiationResponseBinding {
  organizationId: string;
  personId: string;
}

interface WizardRecoveryAction {
  href: string;
  kind: 'CONFLICT' | 'SESSION';
}

export class BuildWizardApiError extends Error {
  override readonly name = 'BuildWizardApiError';

  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

export class BuildWizardAmbiguousTransportError extends Error {
  override readonly name = 'BuildWizardAmbiguousTransportError';
}

export class BuildWizardSessionExpiredError extends Error {
  override readonly name = 'BuildWizardSessionExpiredError';

  constructor(
    readonly loginHref: string,
    message: string,
  ) {
    super(message);
  }
}

export function buildInitiationDraftHref(draftId: string): string {
  return `/projects/builds/${encodeURIComponent(draftId)}`;
}

export function buildInitiationLoginHref(draftId: string): string {
  return `/login?next=${encodeURIComponent(buildInitiationDraftHref(draftId))}`;
}

export function buildInitiationStepEndpoint(draftId: string, step: BuildInitiationStep): string {
  return `/api/build-initiations/${encodeURIComponent(draftId)}/steps/${encodeURIComponent(step)}`;
}

export function buildInitiationValidateEndpoint(draftId: string): string {
  return `/api/build-initiations/${encodeURIComponent(draftId)}/validate`;
}

export function createBuildWizardIdempotencyKeyStore(options?: {
  storage?: StorageLike;
  idFactory?: () => string;
}): BuildWizardIdempotencyKeyStore {
  const memory = new Map<string, string>();
  const idFactory = options?.idFactory ?? (() => globalThis.crypto.randomUUID());

  function storage(): StorageLike | null {
    if (options?.storage) return options.storage;
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }

  function storageKey(
    draftId: string,
    version: number,
    step: BuildInitiationStep,
    requestFingerprint: string,
  ): string {
    if (!/^[a-f0-9]{64}$/u.test(requestFingerprint)) {
      throw new Error('A canonical SHA-256 request fingerprint is required.');
    }
    return `forgeops:build02:${draftId}:${String(version)}:${step}:${requestFingerprint}`;
  }

  return {
    keyFor(draftId, version, step, requestFingerprint) {
      const identity = storageKey(draftId, version, step, requestFingerprint);
      const remembered = memory.get(identity);
      if (remembered) return remembered;

      const persisted = safeStorageRead(storage(), identity);
      if (persisted && BuildMutationIdempotencyKeySchema.safeParse(persisted).success) {
        memory.set(identity, persisted);
        return persisted;
      }

      const created = BuildMutationIdempotencyKeySchema.parse(
        `build02-step-${String(version)}-${step.toLowerCase()}-${idFactory()}`,
      );
      memory.set(identity, created);
      safeStorageWrite(storage(), identity, created);
      return created;
    },
    clear(draftId, version, step, requestFingerprint) {
      const identity = storageKey(draftId, version, step, requestFingerprint);
      memory.delete(identity);
      safeStorageRemove(storage(), identity);
    },
  };
}

export async function buildWizardCanonicalRequestDigest(value: unknown): Promise<string> {
  const cryptoProvider = globalThis.crypto;
  if (!cryptoProvider?.subtle) {
    throw new Error('WebCrypto is required to protect BUILD-02 mutation identity.');
  }
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await cryptoProvider.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function saveBuildInitiationStep(
  input: SaveStepInput,
  dependencies: SaveStepDependencies,
): Promise<BuildInitiationDraft> {
  const endpoint = buildInitiationStepEndpoint(input.draft.id, input.step);
  const request = BuildInitiationStepUpdateRequestSchema.parse({
    expectedVersion: input.draft.version,
    currentStep: input.currentStep,
    explicitUnknowns: input.explicitUnknowns,
    step: input.step,
    data: normalizeStepData(input.step, input.data, input.explicitUnknowns),
  });
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const keyStore = dependencies.keyStore ?? createBuildWizardIdempotencyKeyStore();
  const requestFingerprint = await buildWizardCanonicalRequestDigest({
    body: request,
    method: 'PUT',
    path: endpoint,
  });
  const idempotencyKey = keyStore.keyFor(
    input.draft.id,
    input.draft.version,
    input.step,
    requestFingerprint,
  );
  let response: Response;

  try {
    response = await fetchImpl(endpoint, {
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(request),
    });
  } catch {
    throw new BuildWizardAmbiguousTransportError(
      'The connection ended before ForgeOps confirmed the save. Retry to reuse the same request identity.',
    );
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    const href = buildInitiationLoginHref(input.draft.id);
    throw new BuildWizardSessionExpiredError(
      href,
      'Your session expired. Unsaved changes remain on this page; reauthenticate in a new tab, then retry.',
    );
  }

  if (isAmbiguousHttpStatus(response.status)) {
    throw new BuildWizardAmbiguousTransportError(
      `ForgeOps returned ${String(response.status)} before confirming the save. Retry to reuse the same request identity.`,
    );
  }

  if (!response.ok) {
    keyStore.clear(input.draft.id, input.draft.version, input.step, requestFingerprint);
    throwConfirmedResponse(response, body);
  }

  const parsed = BuildInitiationDraftSchema.safeParse(body);
  if (
    !parsed.success ||
    !saveConfirmationMatchesRequest(parsed.data, input.draft, request, dependencies.responseBinding)
  ) {
    throw new BuildWizardAmbiguousTransportError(
      'ForgeOps returned an invalid save confirmation. Retry to reuse the same request identity.',
    );
  }

  keyStore.clear(input.draft.id, input.draft.version, input.step, requestFingerprint);
  return parsed.data;
}

export async function validateBuildInitiationDraft(
  draft: BuildInitiationDraft,
  dependencies: ValidateDraftDependencies,
): Promise<BrowserBuildCompletenessReport> {
  const request = BuildInitiationValidateRequestSchema.parse({ expectedVersion: draft.version });
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  let response: Response;

  try {
    response = await fetchImpl(buildInitiationValidateEndpoint(draft.id), {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    });
  } catch {
    throw new BuildWizardAmbiguousTransportError(
      'The validation request was interrupted. The draft remains saved; try validation again.',
    );
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    const href = buildInitiationLoginHref(draft.id);
    throw new BuildWizardSessionExpiredError(
      href,
      'Your session expired. This draft remains open; reauthenticate in a new tab, then retry validation.',
    );
  }
  if (!response.ok) throwConfirmedResponse(response, body);
  const parsed = BrowserBuildCompletenessReportSchema.safeParse(body);
  if (
    !parsed.success ||
    parsed.data.contractVersion !== draft.contractVersion ||
    parsed.data.buildInitiationId !== draft.id ||
    parsed.data.organizationId !== draft.organizationId ||
    parsed.data.organizationId !== dependencies.responseBinding.organizationId ||
    parsed.data.programId !== draft.programId ||
    parsed.data.validatedVersion !== draft.version ||
    parsed.data.validatedByPersonId !== dependencies.responseBinding.personId ||
    parsed.data.explicitUnknownCount !== draft.explicitUnknowns.length ||
    canonicalJson(parsed.data.acknowledgedUnknownPaths) !==
      canonicalJson(draft.sections.reviewRelease?.acknowledgedUnknownPaths ?? [])
  ) {
    throw new BuildWizardAmbiguousTransportError(
      'ForgeOps returned an invalid validation confirmation. The saved draft is unchanged; retry validation.',
    );
  }
  return parsed.data;
}

export function BuildInitiationWizard({
  initialDraft,
  people,
  principalOrganizationId,
  principalPersonId,
}: {
  readonly initialDraft: BuildInitiationDraft;
  readonly people: ReadonlyArray<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>>;
  readonly principalOrganizationId: string;
  readonly principalPersonId: string;
}) {
  const [draft, setDraft] = useState(() => BuildInitiationDraftSchema.parse(initialDraft));
  const [activeStep, setActiveStep] = useState<BuildInitiationStep>(draft.currentStep);
  const [sections, setSections] = useState<WizardSections>(() => sectionsForDraft(draft));
  const [explicitUnknowns, setExplicitUnknowns] = useState<BuildUnknownDeclaration[]>(() =>
    draft.explicitUnknowns.map((unknown) => ({ ...unknown })),
  );
  const [report, setReport] = useState<BrowserBuildCompletenessReport | null>(null);
  const [pending, setPending] = useState(false);
  const [releasePending, setReleasePending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState<WizardRecoveryAction | null>(null);
  const keyStore = useRef<BuildWizardIdempotencyKeyStore | null>(null);
  const stepPanel = useRef<HTMLDivElement | null>(null);
  const focusStepAfterNavigation = useRef(false);
  keyStore.current ??= createBuildWizardIdempotencyKeyStore();
  const activeIndex = BUILD_INITIATION_STEPS.indexOf(activeStep);
  const readOnly = draft.state !== 'DRAFT';
  const busy = pending || releasePending;

  useEffect(() => {
    if (!focusStepAfterNavigation.current) return;
    focusStepAfterNavigation.current = false;
    stepPanel.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [activeStep]);

  function updateSection<Key extends keyof WizardSections>(key: Key, value: WizardSections[Key]) {
    setSections((current) => ({ ...current, [key]: value }));
    setReport(null);
    setMessage('Unsaved changes.');
  }

  function captureRecovery(caught: unknown) {
    if (caught instanceof BuildWizardSessionExpiredError) {
      setRecovery({ href: caught.loginHref, kind: 'SESSION' });
      return;
    }
    if (caught instanceof BuildWizardApiError && caught.code === 'VERSION_CONFLICT') {
      setRecovery({ href: buildInitiationDraftHref(draft.id), kind: 'CONFLICT' });
    }
  }

  function navigateToStep(target: BuildInitiationStep) {
    if (target === activeStep || busy) return;
    focusStepAfterNavigation.current = true;
    if (readOnly) {
      setActiveStep(target);
      setError('');
      setMessage(`Viewing ${stepLabel(target)} from the released build initiation.`);
      return;
    }
    void persist(target);
  }

  async function persist(target: BuildInitiationStep, closeAfterSave = false) {
    if (readOnly || busy) return null;
    setPending(true);
    setError('');
    setMessage('');
    setRecovery(null);
    try {
      const saved = await saveBuildInitiationStep(
        {
          draft,
          step: activeStep,
          currentStep: target,
          data: sections[STEP_SECTION_KEY[activeStep]],
          explicitUnknowns,
        },
        {
          keyStore: keyStore.current!,
          responseBinding: {
            organizationId: principalOrganizationId,
            personId: principalPersonId,
          },
        },
      );
      setDraft(saved);
      setSections(sectionsForDraft(saved));
      setExplicitUnknowns(saved.explicitUnknowns.map((unknown) => ({ ...unknown })));
      setActiveStep(saved.currentStep);
      setReport(null);
      setMessage(`Saved ${stepLabel(activeStep)} at version ${String(saved.version)}.`);
      if (closeAfterSave) defaultNavigate('/projects/builds');
      return saved;
    } catch (caught) {
      focusStepAfterNavigation.current = false;
      captureRecovery(caught);
      setError(wizardErrorMessage(caught));
      return null;
    } finally {
      setPending(false);
    }
  }

  async function validateReadiness() {
    if (readOnly || busy) return;
    setPending(true);
    setError('');
    setMessage('');
    setRecovery(null);
    try {
      const saved = await saveBuildInitiationStep(
        {
          draft,
          step: activeStep,
          currentStep: 'REVIEW_RELEASE',
          data: sections[STEP_SECTION_KEY[activeStep]],
          explicitUnknowns,
        },
        {
          keyStore: keyStore.current!,
          responseBinding: {
            organizationId: principalOrganizationId,
            personId: principalPersonId,
          },
        },
      );
      setDraft(saved);
      setSections(sectionsForDraft(saved));
      setExplicitUnknowns(saved.explicitUnknowns.map((unknown) => ({ ...unknown })));
      setActiveStep(saved.currentStep);
      const validated = await validateBuildInitiationDraft(saved, {
        responseBinding: {
          organizationId: principalOrganizationId,
          personId: principalPersonId,
        },
      });
      setReport(validated);
      setMessage(
        validated.readyForRelease
          ? 'Validation passed. Confirm the exact report below to perform the controlled release.'
          : 'Validation completed. Resolve or explicitly acknowledge the reported issues before release.',
      );
    } catch (caught) {
      captureRecovery(caught);
      setError(wizardErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-busy={busy} aria-labelledby="build-wizard-heading" className="grid gap-6">
      <header className="grid gap-2 border-b border-line pb-5">
        <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.16em] text-accent">
          BUILD-02 · Draft version {draft.version}
        </p>
        <h1 className="m-0 text-3xl font-semibold" id="build-wizard-heading">
          Start build
        </h1>
        <p className="m-0 max-w-3xl text-sm text-muted">
          Save each planning section as information becomes available. Blank governed values must be
          declared explicitly as unknown before validation can mark the draft ready.
        </p>
      </header>

      <nav aria-label="Build initiation steps">
        <ol className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li key={step.id}>
              <button
                aria-current={step.id === activeStep ? 'step' : undefined}
                className={`min-h-11 w-full rounded-sm border px-3 py-3 text-left ${
                  step.id === activeStep ? 'border-accent bg-accent-soft' : 'border-line bg-surface'
                }`}
                disabled={busy || step.id === activeStep}
                onClick={() => navigateToStep(step.id)}
                type="button"
              >
                <span className="block font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                  Step {index + 1}
                </span>
                <span className="mt-1 block font-semibold">{step.label}</span>
                <span className="mt-1 block text-xs text-muted">{step.description}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <form
        className="grid gap-5 rounded-md border border-line bg-surface p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void persist(activeStep);
        }}
      >
        <fieldset className="m-0 grid gap-5 border-0 p-0" disabled={busy || readOnly}>
          <legend className="sr-only">{stepLabel(activeStep)}</legend>
          <div ref={stepPanel}>
            <StepFields
              activeStep={activeStep}
              explicitUnknowns={explicitUnknowns}
              people={people}
              sections={sections}
              setExplicitUnknowns={(unknowns) => {
                setExplicitUnknowns(unknowns);
                setReport(null);
                setMessage('Unsaved changes.');
              }}
              updateSection={updateSection}
            />
          </div>
        </fieldset>

        {readOnly ? (
          <p className="m-0 rounded-sm border border-line bg-background p-3 text-sm text-muted">
            This build initiation is released and read-only.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3 border-t border-line pt-5">
          <button
            className={secondaryButtonClass}
            disabled={busy || activeIndex <= 0}
            onClick={() => navigateToStep(BUILD_INITIATION_STEPS[activeIndex - 1] ?? activeStep)}
            type="button"
          >
            Back
          </button>
          <button className={primaryButtonClass} disabled={busy || readOnly} type="submit">
            {pending ? 'Saving…' : 'Save'}
          </button>
          <button
            className={secondaryButtonClass}
            disabled={busy || activeIndex >= BUILD_INITIATION_STEPS.length - 1}
            onClick={() => navigateToStep(BUILD_INITIATION_STEPS[activeIndex + 1] ?? activeStep)}
            type="button"
          >
            Next
          </button>
          <button
            className={secondaryButtonClass}
            disabled={busy}
            onClick={() => {
              if (readOnly) defaultNavigate('/projects/builds');
              else void persist(activeStep, true);
            }}
            type="button"
          >
            Close
          </button>
          {activeStep === 'REVIEW_RELEASE' ? (
            <button
              className={primaryButtonClass}
              disabled={busy || readOnly}
              onClick={() => void validateReadiness()}
              type="button"
            >
              {pending ? 'Validating…' : 'Validate readiness'}
            </button>
          ) : null}
        </div>
      </form>

      <div aria-live="polite" className="min-h-6">
        {message ? <p className="m-0 text-sm text-muted">{message}</p> : null}
      </div>
      <div aria-live="assertive" className="min-h-6">
        {error ? (
          <p className="m-0 text-sm text-warning" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {recovery ? <RecoveryAction action={recovery} /> : null}
      {report ? (
        <>
          <ValidationReport report={report} />
          <BuildInitiationReleasePanel
            key={`${report.draftDigestSha256}:${report.validationDigestSha256}`}
            draft={draft}
            onReleased={(receipt) => {
              setDraft(releasedDraft(draft, receipt));
              setMessage(
                `Released build ${receipt.buildId} at initiation version ${String(receipt.releasedInitiationVersion)}.`,
              );
              setError('');
              setRecovery(null);
            }}
            onPendingChange={setReleasePending}
            onRequestValidation={() => {
              setReport(null);
              void validateReadiness();
            }}
            onReturnToScope={() => {
              focusStepAfterNavigation.current = true;
              setActiveStep('SCOPE');
              setReport(null);
              setError('');
              setRecovery(null);
              setMessage('Edit the project name, save Scope, then validate readiness again.');
            }}
            principalOrganizationId={principalOrganizationId}
            principalPersonId={principalPersonId}
            report={report}
          />
        </>
      ) : null}
    </section>
  );
}

function StepFields({
  activeStep,
  sections,
  explicitUnknowns,
  people,
  updateSection,
  setExplicitUnknowns,
}: {
  activeStep: BuildInitiationStep;
  sections: WizardSections;
  explicitUnknowns: BuildUnknownDeclaration[];
  people: ReadonlyArray<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>>;
  updateSection: <Key extends keyof WizardSections>(key: Key, value: WizardSections[Key]) => void;
  setExplicitUnknowns: (unknowns: BuildUnknownDeclaration[]) => void;
}) {
  switch (activeStep) {
    case 'SCOPE':
      return (
        <ScopeFields value={sections.scope} onChange={(value) => updateSection('scope', value)} />
      );
    case 'PRODUCT':
      return (
        <ProductFields
          value={sections.product}
          onChange={(value) => updateSection('product', value)}
        />
      );
    case 'CONTROLS':
      return (
        <ControlsFields
          value={sections.controls}
          onChange={(value) => updateSection('controls', value)}
        />
      );
    case 'TEAM':
      return (
        <TeamFields
          people={people}
          value={sections.team}
          onChange={(value) => updateSection('team', value)}
        />
      );
    case 'SOURCES':
      return (
        <SourcesFields
          value={sections.sources}
          onChange={(value) => updateSection('sources', value)}
        />
      );
    case 'PROCESS':
      return (
        <ProcessFields
          value={sections.process}
          onChange={(value) => updateSection('process', value)}
        />
      );
    case 'QUALITY':
      return (
        <QualityFields
          value={sections.quality}
          onChange={(value) => updateSection('quality', value)}
        />
      );
    case 'REVIEW_RELEASE':
      return (
        <ReviewFields
          explicitUnknowns={explicitUnknowns}
          people={people}
          onChange={(value) => updateSection('reviewRelease', value)}
          setExplicitUnknowns={setExplicitUnknowns}
          value={sections.reviewRelease}
        />
      );
  }
}

function ScopeFields({ value, onChange }: SectionProps<BuildScopeSection>) {
  return (
    <StepSection heading="1. Scope" detail="Define the governed project context and intended use.">
      <TextField label="Program ID" readOnly value={value.programId} />
      <TextField
        label="Project name"
        value={text(value.projectName)}
        onChange={(next) => onChange({ ...value, projectName: nullable(next) })}
      />
      <TextAreaField
        label="Project description"
        value={text(value.projectDescription)}
        onChange={(next) => onChange({ ...value, projectDescription: nullable(next) })}
      />
      <TextField
        label="Customer reference"
        value={text(value.customerReference)}
        onChange={(next) => onChange({ ...value, customerReference: nullable(next) })}
      />
      <TextField
        label="Contract reference"
        value={text(value.contractReference)}
        onChange={(next) => onChange({ ...value, contractReference: nullable(next) })}
      />
      <TextAreaField
        label="Intended use"
        value={text(value.intendedUse)}
        onChange={(next) => onChange({ ...value, intendedUse: nullable(next) })}
      />
      <SelectField
        label="Criticality"
        options={BuildCriticalitySchema.options}
        value={value.criticality ?? ''}
        onChange={(next) =>
          onChange({
            ...value,
            criticality: next === '' ? null : BuildCriticalitySchema.parse(next),
          })
        }
      />
    </StepSection>
  );
}

function ProductFields({ value, onChange }: SectionProps<BuildProductSection>) {
  return (
    <StepSection
      heading="2. Product"
      detail="Capture product identity without inventing unknown values."
    >
      <TextField
        label="Part number"
        value={text(value.partNumber)}
        onChange={(next) => onChange({ ...value, partNumber: nullable(next) })}
      />
      <TextField
        label="Revision"
        value={text(value.revision)}
        onChange={(next) => onChange({ ...value, revision: nullable(next) })}
      />
      <label className="grid gap-2">
        <span className={labelClass}>Quantity</span>
        <input
          className={fieldClass}
          min="1"
          name="quantity"
          onChange={(event) =>
            onChange({
              ...value,
              quantity: event.target.value === '' ? null : Number(event.target.value),
            })
          }
          step="1"
          type="number"
          value={value.quantity ?? ''}
        />
      </label>
      <SelectField
        label="Serial / lot strategy"
        options={BuildSerialLotStrategySchema.options}
        value={value.serialLotStrategy ?? ''}
        onChange={(next) =>
          onChange({
            ...value,
            serialLotStrategy: next === '' ? null : BuildSerialLotStrategySchema.parse(next),
          })
        }
      />
      <TextField
        label="Material"
        value={text(value.material)}
        onChange={(next) => onChange({ ...value, material: nullable(next) })}
      />
      <ListField
        label="Drawing references"
        value={value.drawingReferences}
        onChange={(drawingReferences) => onChange({ ...value, drawingReferences })}
      />
      <ListField
        label="Specification references"
        value={value.specificationReferences}
        onChange={(specificationReferences) => onChange({ ...value, specificationReferences })}
      />
    </StepSection>
  );
}

function ControlsFields({ value, onChange }: SectionProps<BuildControlsSection>) {
  return (
    <StepSection
      heading="3. Controls"
      detail="Record control decisions as facts, unknowns, or not evaluated."
    >
      <SelectField
        label="Governance classification"
        options={ProjectGovernanceClassificationSchema.options}
        value={value.governanceClassification}
        onChange={(next) =>
          onChange({
            ...value,
            governanceClassification: ProjectGovernanceClassificationSchema.parse(next),
          })
        }
      />
      <SelectField
        label="Export control"
        options={BuildExportControlStatusSchema.options}
        value={value.exportControlStatus}
        onChange={(next) =>
          onChange({ ...value, exportControlStatus: BuildExportControlStatusSchema.parse(next) })
        }
      />
      <SelectField
        label="ITAR status"
        options={BuildItarStatusSchema.options}
        value={value.itarStatus}
        onChange={(next) => onChange({ ...value, itarStatus: BuildItarStatusSchema.parse(next) })}
      />
      <ListField
        label="Quality regimes"
        value={value.qualityRegimes}
        onChange={(qualityRegimes) => onChange({ ...value, qualityRegimes })}
      />
      <TextAreaField
        label="Retention policy"
        value={text(value.retentionPolicy)}
        onChange={(next) => onChange({ ...value, retentionPolicy: nullable(next) })}
      />
    </StepSection>
  );
}

function TeamFields({
  value,
  onChange,
  people,
}: SectionProps<BuildTeamSection> & {
  people: ReadonlyArray<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>>;
}) {
  const activePeople = people.filter(({ status }) => status === 'ACTIVE');
  return (
    <StepSection
      heading="4. Team"
      detail="Select accountable people from the active organization directory."
    >
      <PersonSelectField
        label="Responsible engineer"
        people={activePeople.filter(({ roleKeys }) => roleKeys.includes('ENGINEER'))}
        value={value.responsibleEngineerPersonId}
        onChange={(responsibleEngineerPersonId) =>
          onChange({ ...value, responsibleEngineerPersonId })
        }
      />
      <PersonSelectField
        label="Quality engineer"
        people={activePeople.filter(({ roleKeys }) => roleKeys.includes('QUALITY_ENGINEER'))}
        value={value.qualityEngineerPersonId}
        onChange={(qualityEngineerPersonId) => onChange({ ...value, qualityEngineerPersonId })}
      />
      <PersonSelectField
        label="Manufacturing engineer"
        people={activePeople.filter(({ roleKeys }) => roleKeys.includes('MANUFACTURING_ENGINEER'))}
        value={value.manufacturingEngineerPersonId}
        onChange={(manufacturingEngineerPersonId) =>
          onChange({ ...value, manufacturingEngineerPersonId })
        }
      />
      <PersonSelectField
        label="Materials engineer"
        people={activePeople.filter(({ roleKeys }) => roleKeys.includes('ENGINEER'))}
        value={value.materialsEngineerPersonId}
        onChange={(materialsEngineerPersonId) => onChange({ ...value, materialsEngineerPersonId })}
      />
      <PersonMultiSelectField
        label="Approvers"
        people={activePeople}
        value={value.approverPersonIds}
        onChange={(approverPersonIds) => onChange({ ...value, approverPersonIds })}
      />
      <PersonMultiSelectField
        label="Deputies"
        people={activePeople}
        value={value.deputyPersonIds}
        onChange={(deputyPersonIds) => onChange({ ...value, deputyPersonIds })}
      />
    </StepSection>
  );
}

function SourcesFields({ value, onChange }: SectionProps<BuildSourcesSection>) {
  function updateSource(index: number, patch: Partial<BuildPlannedSource>) {
    onChange({
      plannedSources: value.plannedSources.map((source, sourceIndex) =>
        sourceIndex === index ? { ...source, ...patch } : source,
      ),
    });
  }

  return (
    <StepSection
      heading="5. Sources"
      detail="Plan the governed source set; file ingestion follows its own controlled path."
    >
      <div className="grid gap-4 lg:col-span-2">
        {value.plannedSources.map((source, index) => (
          <article
            className="grid gap-3 rounded-sm border border-line bg-background p-4"
            key={index}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="m-0 text-base font-semibold">Planned source {index + 1}</h3>
              <button
                className={secondaryButtonClass}
                onClick={() =>
                  onChange({
                    plannedSources: value.plannedSources.filter((_, item) => item !== index),
                  })
                }
                type="button"
              >
                Remove
              </button>
            </div>
            <SelectField
              label="Source kind"
              options={BuildPlannedSourceKindSchema.options}
              value={source.kind}
              onChange={(next) =>
                updateSource(index, { kind: BuildPlannedSourceKindSchema.parse(next) })
              }
            />
            <TextField
              label="Title"
              value={source.title}
              onChange={(title) => updateSource(index, { title })}
            />
            <TextField
              label="Reference"
              value={text(source.reference)}
              onChange={(next) => updateSource(index, { reference: nullable(next) })}
            />
            <TextAreaField
              label="Notes"
              value={text(source.notes)}
              onChange={(next) => updateSource(index, { notes: nullable(next) })}
            />
          </article>
        ))}
        {value.plannedSources.length === 0 ? (
          <p className="m-0 rounded-sm border border-line bg-background p-4 text-sm text-muted">
            No sources are planned yet. Add a source or declare the source-set gap explicitly in
            Review.
          </p>
        ) : null}
        <button
          className={secondaryButtonClass}
          onClick={() =>
            onChange({
              plannedSources: [
                ...value.plannedSources,
                { kind: 'OTHER', title: '', reference: null, notes: null },
              ],
            })
          }
          type="button"
        >
          Add planned source
        </button>
      </div>
    </StepSection>
  );
}

function ProcessFields({ value, onChange }: SectionProps<BuildProcessSection>) {
  return (
    <StepSection
      heading="6. Process"
      detail="Describe the planned route and adapter boundaries without claiming readiness."
    >
      <TextAreaField
        label="Route summary"
        value={text(value.routeSummary)}
        onChange={(next) => onChange({ ...value, routeSummary: nullable(next) })}
      />
      <SelectField
        label="Cold-spray applicability"
        options={BuildColdSprayApplicabilitySchema.options}
        value={value.coldSprayApplicability}
        onChange={(next) =>
          onChange({
            ...value,
            coldSprayApplicability: BuildColdSprayApplicabilitySchema.parse(next),
          })
        }
      />
      <ListField
        label="Equipment families"
        value={value.equipmentFamilies}
        onChange={(equipmentFamilies) => onChange({ ...value, equipmentFamilies })}
      />
      <ListField
        label="Outsourced operations"
        value={value.outsourcedOperations}
        onChange={(outsourcedOperations) => onChange({ ...value, outsourcedOperations })}
      />
      <ListField
        label="Integrations"
        value={value.integrations}
        onChange={(integrations) => onChange({ ...value, integrations })}
      />
    </StepSection>
  );
}

function QualityFields({ value, onChange }: SectionProps<BuildQualitySection>) {
  return (
    <StepSection
      heading="7. Quality"
      detail="Capture acceptance and objective-evidence expectations."
    >
      <TextAreaField
        label="Acceptance basis"
        value={text(value.acceptanceBasis)}
        onChange={(next) => onChange({ ...value, acceptanceBasis: nullable(next) })}
      />
      <ListField
        label="Special processes"
        value={value.specialProcesses}
        onChange={(specialProcesses) => onChange({ ...value, specialProcesses })}
      />
      <ListField
        label="Inspection requirements"
        value={value.inspectionRequirements}
        onChange={(inspectionRequirements) => onChange({ ...value, inspectionRequirements })}
      />
      <ListField
        label="NDT requirements"
        value={value.ndtRequirements}
        onChange={(ndtRequirements) => onChange({ ...value, ndtRequirements })}
      />
      <ListField
        label="Metrology requirements"
        value={value.metrologyRequirements}
        onChange={(metrologyRequirements) => onChange({ ...value, metrologyRequirements })}
      />
      <ListField
        label="Evidence requirements"
        value={value.evidenceRequirements}
        onChange={(evidenceRequirements) => onChange({ ...value, evidenceRequirements })}
      />
    </StepSection>
  );
}

function ReviewFields({
  value,
  onChange,
  explicitUnknowns,
  people,
  setExplicitUnknowns,
}: SectionProps<BuildReviewReleaseSection> & {
  explicitUnknowns: BuildUnknownDeclaration[];
  people: ReadonlyArray<Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>>;
  setExplicitUnknowns: (unknowns: BuildUnknownDeclaration[]) => void;
}) {
  function updateUnknown(index: number, patch: Partial<BuildUnknownDeclaration>) {
    setExplicitUnknowns(
      explicitUnknowns.map((unknown, unknownIndex) =>
        unknownIndex === index ? { ...unknown, ...patch } : unknown,
      ),
    );
  }

  function updateUnknownPath(index: number, nextPath: BuildUnknownPath) {
    const previous = explicitUnknowns[index];
    if (!previous || previous.path === nextPath) return;
    const nextUnknowns = explicitUnknowns.map((unknown, unknownIndex) =>
      unknownIndex === index ? { ...unknown, path: nextPath } : unknown,
    );
    setExplicitUnknowns(nextUnknowns);
    if (value.acknowledgedUnknownPaths.includes(previous.path)) {
      onChange({
        ...value,
        acknowledgedUnknownPaths: orderBuildWizardAcknowledgements(
          reconcileBuildWizardAcknowledgement(
            value.acknowledgedUnknownPaths,
            previous.path,
            nextPath,
          ),
          nextUnknowns,
        ),
      });
    }
  }

  function toggleAcknowledgement(path: BuildUnknownPath) {
    onChange({
      ...value,
      acknowledgedUnknownPaths: toggleBuildWizardAcknowledgement(
        value.acknowledgedUnknownPaths,
        explicitUnknowns,
        path,
      ),
    });
  }

  const claimedPaths = new Set(explicitUnknowns.map(({ path }) => path));
  const nextAvailablePath = BuildUnknownPathSchema.options.find((path) => !claimedPaths.has(path));

  return (
    <StepSection
      heading="8. Review and release readiness"
      detail="Declare unknowns, acknowledge them explicitly, request a completeness report, and confirm the exact report before controlled release."
    >
      <TextAreaField
        label="Review notes"
        value={text(value.reviewNotes)}
        onChange={(next) => onChange({ ...value, reviewNotes: nullable(next) })}
      />
      <div className="grid gap-4 lg:col-span-2">
        <div>
          <h3 className="m-0 text-lg font-semibold">Explicit unknowns</h3>
          <p className="mb-0 mt-1 text-sm text-muted">
            Use a governed field path such as product.material or quality.acceptanceBasis.
          </p>
        </div>
        {explicitUnknowns.map((unknown, index) => (
          <article
            className="grid gap-3 rounded-sm border border-line bg-background p-4"
            key={index}
          >
            <div className="flex items-center justify-between gap-3">
              <h4 className="m-0 text-base font-semibold">Unknown {index + 1}</h4>
              <button
                className={secondaryButtonClass}
                onClick={() => {
                  const removed = explicitUnknowns[index];
                  setExplicitUnknowns(explicitUnknowns.filter((_, item) => item !== index));
                  if (removed) {
                    onChange({
                      ...value,
                      acknowledgedUnknownPaths: value.acknowledgedUnknownPaths.filter(
                        (path) => path !== removed.path,
                      ),
                    });
                  }
                }}
                type="button"
              >
                Remove
              </button>
            </div>
            <label className="grid gap-2">
              <span className={labelClass}>Field path</span>
              <select
                className={fieldClass}
                onChange={(event) =>
                  updateUnknownPath(index, BuildUnknownPathSchema.parse(event.target.value))
                }
                value={unknown.path}
              >
                {BuildUnknownPathSchema.options
                  .filter((path) => path === unknown.path || !claimedPaths.has(path))
                  .map((path) => (
                    <option key={path} value={path}>
                      {path}
                    </option>
                  ))}
              </select>
            </label>
            <TextAreaField
              label="Reason"
              value={unknown.reason}
              onChange={(reason) => updateUnknown(index, { reason })}
            />
            <PersonSelectField
              label="Resolution owner"
              people={people.filter(({ status }) => status === 'ACTIVE')}
              value={unknown.resolutionOwnerPersonId}
              onChange={(resolutionOwnerPersonId) =>
                updateUnknown(index, { resolutionOwnerPersonId })
              }
            />
            <TextAreaField
              label="Resolution plan"
              value={text(unknown.resolutionPlan)}
              onChange={(next) => updateUnknown(index, { resolutionPlan: nullable(next) })}
            />
            <label className="flex items-start gap-3 text-sm">
              <input
                checked={value.acknowledgedUnknownPaths.includes(unknown.path)}
                className="mt-1"
                onChange={() => toggleAcknowledgement(unknown.path)}
                type="checkbox"
              />
              <span>Acknowledge this unknown for release-readiness review</span>
            </label>
          </article>
        ))}
        <button
          className={secondaryButtonClass}
          disabled={!nextAvailablePath}
          onClick={() =>
            nextAvailablePath
              ? setExplicitUnknowns([
                  ...explicitUnknowns,
                  {
                    path: nextAvailablePath,
                    reason: '',
                    resolutionOwnerPersonId: null,
                    resolutionPlan: null,
                  },
                ])
              : undefined
          }
          type="button"
        >
          Add explicit unknown
        </button>
      </div>
    </StepSection>
  );
}

function RecoveryAction({ action }: { action: WizardRecoveryAction }) {
  const session = action.kind === 'SESSION';
  return (
    <section
      aria-labelledby="build-recovery-heading"
      className="grid gap-3 rounded-sm border border-warning bg-surface p-4"
    >
      <h2 className="m-0 text-lg font-semibold" id="build-recovery-heading">
        {session ? 'Reauthentication required' : 'A newer draft version exists'}
      </h2>
      <p className="m-0 text-sm text-muted">
        {session
          ? 'Your unsaved fields remain in this tab. Reauthenticate in a new tab, return here, and retry to reuse the exact request identity.'
          : 'Your unsaved fields remain in this tab. Open the latest saved version separately to compare before reconciling your changes.'}
      </p>
      <div>
        <a className={secondaryButtonClass} href={action.href} rel="noreferrer" target="_blank">
          {session ? 'Reauthenticate in a new tab' : 'Open latest draft in a new tab'}
        </a>
      </div>
    </section>
  );
}

export function ValidationReport({ report }: { report: BrowserBuildCompletenessReport }) {
  return (
    <section
      aria-labelledby="build-validation-heading"
      className="grid gap-3 rounded-md border border-line bg-surface p-5"
    >
      <div>
        <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">
          Validated draft version {report.validatedVersion}
        </p>
        <h2 className="mb-0 mt-2 text-xl font-semibold" id="build-validation-heading">
          {report.readyForRelease ? 'Ready for authorized release' : 'Not ready for release'}
        </h2>
      </div>
      <p className="m-0 text-sm text-muted">
        {report.completedSteps.length} of {BUILD_INITIATION_STEPS.length} steps complete ·{' '}
        {report.explicitUnknownCount} explicit unknowns
      </p>
      <p className="m-0 text-sm text-muted">
        <span className="font-semibold text-foreground">Release authority:</span>{' '}
        {report.releaseAuthorized
          ? 'The current user is authorized to perform the controlled release.'
          : 'Program or project manager authority is required; validation does not grant it.'}
      </p>
      {report.issues.length > 0 ? (
        <ul className="m-0 grid gap-2 pl-5 text-sm">
          {report.issues.map((issue, index) => (
            <li key={`${issue.code}:${issue.path}:${String(index)}`}>
              <span className="font-semibold">{humanize(issue.code)}</span> · {issue.path} ·{' '}
              {issue.message}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">
          Validation found no completeness issues. Release still requires an explicit confirmation
          of this exact report.
        </p>
      )}
      <dl className="m-0 grid gap-3 text-sm">
        <div className="min-w-0">
          <dt className="font-semibold">Draft digest</dt>
          <dd className="m-0 break-all font-mono text-xs">{report.draftDigestSha256}</dd>
        </div>
        <div className="min-w-0">
          <dt className="font-semibold">Validation digest</dt>
          <dd className="m-0 break-all font-mono text-xs">{report.validationDigestSha256}</dd>
        </div>
      </dl>
    </section>
  );
}

interface SectionProps<Value> {
  value: Value;
  onChange: (value: Value) => void;
}

type DirectoryPersonOption = Pick<Person, 'id' | 'displayName' | 'roleKeys' | 'status'>;

function StepSection({
  heading,
  detail,
  children,
}: {
  heading: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-4">
      <div>
        <h2 className="m-0 text-2xl font-semibold" tabIndex={-1}>
          {heading}
        </h2>
        <p className="mb-0 mt-1 text-sm text-muted">{detail}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function PersonSelectField({
  label,
  people,
  value,
  onChange,
}: {
  label: string;
  people: ReadonlyArray<DirectoryPersonOption>;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const selectedIsUnavailable = value !== null && !people.some(({ id }) => id === value);
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <select
        className={fieldClass}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
        value={value ?? ''}
      >
        <option value="">Not assigned</option>
        {selectedIsUnavailable ? (
          <option value={value}>Unavailable directory assignment</option>
        ) : null}
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {directoryPersonLabel(person)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PersonMultiSelectField({
  label,
  people,
  value,
  onChange,
}: {
  label: string;
  people: ReadonlyArray<DirectoryPersonOption>;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const availableIds = new Set(people.map(({ id }) => id));
  const unavailableIds = value.filter((id) => !availableIds.has(id));
  const toggle = (personId: string) => {
    onChange(
      value.includes(personId)
        ? value.filter((candidate) => candidate !== personId)
        : [...value, personId],
    );
  };

  return (
    <fieldset className="grid gap-2 rounded-sm border border-line p-3">
      <legend className={labelClass}>{label}</legend>
      {people.map((person) => (
        <label className="flex min-h-11 items-center gap-3 text-sm" key={person.id}>
          <input
            checked={value.includes(person.id)}
            disabled={!value.includes(person.id) && value.length >= 20}
            onChange={() => toggle(person.id)}
            type="checkbox"
          />
          <span>{directoryPersonLabel(person)}</span>
        </label>
      ))}
      {unavailableIds.map((personId) => (
        <label className="flex min-h-11 items-center gap-3 text-sm text-warning" key={personId}>
          <input checked onChange={() => toggle(personId)} type="checkbox" />
          <span>Unavailable directory assignment — clear before release</span>
        </label>
      ))}
      {people.length === 0 && unavailableIds.length === 0 ? (
        <p className="m-0 text-sm text-muted">No eligible active directory people are available.</p>
      ) : null}
    </fieldset>
  );
}

function directoryPersonLabel(person: DirectoryPersonOption): string {
  const roles = person.roleKeys.map(humanize).join(', ');
  return roles.length > 0 ? `${person.displayName} — ${roles}` : person.displayName;
}

function TextField({
  label,
  value,
  onChange,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
}) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <input
        className={fieldClass}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        readOnly={readOnly}
        type="text"
        value={value}
      />
    </label>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <textarea
        className={textAreaClass}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      />
    </label>
  );
}

function ListField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label} · one per line</span>
      <textarea
        className={textAreaClass}
        onChange={(event) => onChange(lines(event.target.value))}
        value={value.join('\n')}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <select
        className={fieldClass}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {value === '' ? <option value="">Not provided</option> : null}
        {options.map((option) => (
          <option key={option} value={option}>
            {humanize(option)}
          </option>
        ))}
      </select>
    </label>
  );
}

function sectionsForDraft(draft: BuildInitiationDraft): WizardSections {
  return {
    scope: { ...draft.sections.scope },
    product: draft.sections.product
      ? {
          ...draft.sections.product,
          drawingReferences: [...draft.sections.product.drawingReferences],
          specificationReferences: [...draft.sections.product.specificationReferences],
        }
      : {
          partNumber: null,
          revision: null,
          quantity: null,
          serialLotStrategy: null,
          material: null,
          drawingReferences: [],
          specificationReferences: [],
        },
    controls: draft.sections.controls
      ? { ...draft.sections.controls, qualityRegimes: [...draft.sections.controls.qualityRegimes] }
      : {
          governanceClassification: 'UNKNOWN',
          exportControlStatus: 'NOT_EVALUATED',
          itarStatus: 'NOT_EVALUATED',
          qualityRegimes: [],
          retentionPolicy: null,
        },
    team: draft.sections.team
      ? {
          ...draft.sections.team,
          approverPersonIds: [...draft.sections.team.approverPersonIds],
          deputyPersonIds: [...draft.sections.team.deputyPersonIds],
        }
      : {
          responsibleEngineerPersonId: null,
          qualityEngineerPersonId: null,
          manufacturingEngineerPersonId: null,
          materialsEngineerPersonId: null,
          approverPersonIds: [],
          deputyPersonIds: [],
        },
    sources: draft.sections.sources
      ? { plannedSources: draft.sections.sources.plannedSources.map((source) => ({ ...source })) }
      : { plannedSources: [] },
    process: draft.sections.process
      ? {
          ...draft.sections.process,
          equipmentFamilies: [...draft.sections.process.equipmentFamilies],
          outsourcedOperations: [...draft.sections.process.outsourcedOperations],
          integrations: [...draft.sections.process.integrations],
        }
      : {
          routeSummary: null,
          coldSprayApplicability: 'UNKNOWN',
          equipmentFamilies: [],
          outsourcedOperations: [],
          integrations: [],
        },
    quality: draft.sections.quality
      ? {
          ...draft.sections.quality,
          specialProcesses: [...draft.sections.quality.specialProcesses],
          inspectionRequirements: [...draft.sections.quality.inspectionRequirements],
          ndtRequirements: [...draft.sections.quality.ndtRequirements],
          metrologyRequirements: [...draft.sections.quality.metrologyRequirements],
          evidenceRequirements: [...draft.sections.quality.evidenceRequirements],
        }
      : {
          acceptanceBasis: null,
          specialProcesses: [],
          inspectionRequirements: [],
          ndtRequirements: [],
          metrologyRequirements: [],
          evidenceRequirements: [],
        },
    reviewRelease: draft.sections.reviewRelease
      ? {
          ...draft.sections.reviewRelease,
          acknowledgedUnknownPaths: [...draft.sections.reviewRelease.acknowledgedUnknownPaths],
        }
      : { reviewNotes: null, acknowledgedUnknownPaths: [] },
  };
}

function throwConfirmedResponse(response: Response, body: unknown): never {
  const parsed = ApiErrorSchema.safeParse(body);
  const code = parsed.success ? parsed.data.code : null;
  const safeMessage =
    parsed.success && response.status < 500
      ? parsed.data.message
      : `ForgeOps could not complete the request (${String(response.status)}).`;
  if (code === 'VERSION_CONFLICT') {
    throw new BuildWizardApiError(
      response.status,
      code,
      'This draft changed in another session. Unsaved changes remain on this page for reconciliation.',
    );
  }
  throw new BuildWizardApiError(response.status, code, safeMessage);
}

function saveConfirmationMatchesRequest(
  saved: BuildInitiationDraft,
  previous: BuildInitiationDraft,
  request: BuildInitiationStepUpdateRequest,
  responseBinding: BuildInitiationResponseBinding,
): boolean {
  const expectedProgramId = request.step === 'SCOPE' ? request.data.programId : previous.programId;
  const expectedSections = {
    ...previous.sections,
    [STEP_SECTION_KEY[request.step]]: request.data,
  };

  return (
    saved.id === previous.id &&
    saved.organizationId === previous.organizationId &&
    saved.organizationId === responseBinding.organizationId &&
    saved.programId === expectedProgramId &&
    saved.state === 'DRAFT' &&
    saved.releasedAt === null &&
    saved.version === request.expectedVersion + 1 &&
    saved.currentStep === request.currentStep &&
    saved.createdByPersonId === previous.createdByPersonId &&
    saved.updatedByPersonId === responseBinding.personId &&
    saved.createdAt === previous.createdAt &&
    canonicalJson(saved.sections) === canonicalJson(expectedSections) &&
    canonicalJson(saved.explicitUnknowns) === canonicalJson(request.explicitUnknowns)
  );
}

function releasedDraft(
  draft: BuildInitiationDraft,
  receipt: BrowserReleasedBuildReceipt,
): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    ...draft,
    state: 'RELEASED',
    version: receipt.releasedInitiationVersion,
    updatedByPersonId: receipt.releasedByPersonId,
    updatedAt: receipt.releasedAt,
    releasedAt: receipt.releasedAt,
  });
}

function wizardErrorMessage(error: unknown): string {
  if (
    error instanceof BuildWizardApiError ||
    error instanceof BuildWizardAmbiguousTransportError ||
    error instanceof BuildWizardSessionExpiredError
  ) {
    return error.message;
  }
  return 'The build draft could not be saved. Review the fields and try again.';
}

function safeStorageRead(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageWrite(storage: StorageLike | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // The in-memory copy still preserves exact retries for this mounted wizard.
  }
}

function safeStorageRemove(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // A stale browser-storage key is version-scoped and cannot cross into a later mutation.
  }
}

function defaultNavigate(href: string): void {
  window.location.assign(href);
}

export function preserveBuildWizardNullableText(value: string): string | null {
  return value.trim().length === 0 ? null : value;
}

function text(value: string | null): string {
  return value ?? '';
}

export function preserveBuildWizardEditableLines(value: string): string[] {
  return value === '' ? [] : value.split(/\r?\n/u);
}

export function normalizeBuildWizardTextList(value: readonly string[]): string[] {
  return value.map((item) => item.trim()).filter((item) => item.length > 0);
}

export function reconcileBuildWizardAcknowledgement(
  acknowledgedPaths: readonly BuildUnknownPath[],
  previousPath: BuildUnknownPath,
  nextPath: BuildUnknownPath,
): BuildUnknownPath[] {
  return [...new Set(acknowledgedPaths.map((path) => (path === previousPath ? nextPath : path)))];
}

export function orderBuildWizardAcknowledgements(
  acknowledgedPaths: readonly BuildUnknownPath[],
  explicitUnknowns: readonly BuildUnknownDeclaration[],
): BuildUnknownPath[] {
  const acknowledged = new Set(acknowledgedPaths);
  return explicitUnknowns.map(({ path }) => path).filter((path) => acknowledged.has(path));
}

export function toggleBuildWizardAcknowledgement(
  acknowledgedPaths: readonly BuildUnknownPath[],
  explicitUnknowns: readonly BuildUnknownDeclaration[],
  toggledPath: BuildUnknownPath,
): BuildUnknownPath[] {
  const acknowledged = new Set(acknowledgedPaths);
  if (acknowledged.has(toggledPath)) acknowledged.delete(toggledPath);
  else acknowledged.add(toggledPath);
  return orderBuildWizardAcknowledgements([...acknowledged], explicitUnknowns);
}

function nullable(value: string): string | null {
  return preserveBuildWizardNullableText(value);
}

function lines(value: string): string[] {
  return preserveBuildWizardEditableLines(value);
}

function normalizeStepData(
  step: BuildInitiationStep,
  data: BuildInitiationStepUpdateRequest['data'],
  explicitUnknowns: readonly BuildUnknownDeclaration[],
): BuildInitiationStepUpdateRequest['data'] {
  switch (step) {
    case 'SCOPE':
      return data as BuildScopeSection;
    case 'PRODUCT': {
      const product = data as BuildProductSection;
      return {
        ...product,
        drawingReferences: normalizeBuildWizardTextList(product.drawingReferences),
        specificationReferences: normalizeBuildWizardTextList(product.specificationReferences),
      };
    }
    case 'CONTROLS': {
      const controls = data as BuildControlsSection;
      return {
        ...controls,
        qualityRegimes: normalizeBuildWizardTextList(controls.qualityRegimes),
      };
    }
    case 'TEAM': {
      const team = data as BuildTeamSection;
      return {
        ...team,
        approverPersonIds: normalizeBuildWizardTextList(team.approverPersonIds),
        deputyPersonIds: normalizeBuildWizardTextList(team.deputyPersonIds),
      };
    }
    case 'SOURCES':
      return data as BuildSourcesSection;
    case 'PROCESS': {
      const process = data as BuildProcessSection;
      return {
        ...process,
        equipmentFamilies: normalizeBuildWizardTextList(process.equipmentFamilies),
        integrations: normalizeBuildWizardTextList(process.integrations),
        outsourcedOperations: normalizeBuildWizardTextList(process.outsourcedOperations),
      };
    }
    case 'QUALITY': {
      const quality = data as BuildQualitySection;
      return {
        ...quality,
        evidenceRequirements: normalizeBuildWizardTextList(quality.evidenceRequirements),
        inspectionRequirements: normalizeBuildWizardTextList(quality.inspectionRequirements),
        metrologyRequirements: normalizeBuildWizardTextList(quality.metrologyRequirements),
        ndtRequirements: normalizeBuildWizardTextList(quality.ndtRequirements),
        specialProcesses: normalizeBuildWizardTextList(quality.specialProcesses),
      };
    }
    case 'REVIEW_RELEASE': {
      const reviewRelease = data as BuildReviewReleaseSection;
      return {
        ...reviewRelease,
        acknowledgedUnknownPaths: orderBuildWizardAcknowledgements(
          reviewRelease.acknowledgedUnknownPaths,
          explicitUnknowns,
        ),
      };
    }
  }
}

function isAmbiguousHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new Error('Canonical JSON cannot encode a non-finite number.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new Error(`Canonical JSON cannot encode ${typeof value}.`);
}

function humanize(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}

function stepLabel(step: BuildInitiationStep): string {
  return STEPS.find((candidate) => candidate.id === step)?.label ?? humanize(step);
}
