// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type RequirementImportEnvelope,
} from '@forgeops/shared';
import { evaluateRevisionTransitionAuthorization } from '@forgeops/policy';
import { v7 as uuidv7 } from 'uuid';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { PrismaTailoringStore } from './prisma-tailoring.store';
import { TailoringService } from './tailoring.service';

const fixturePath = resolve(
  __dirname,
  '../../prisma/fixtures/synthetic-t2-tailoring-requirements.json',
);

const SYNTHETIC_T2_FIXTURE = {
  documentNumber: 'SYN-FORGEOPS-T2-TAILORING',
  documentTitle: 'Synthetic T2 tailoring demonstration source',
  revisionLabel: 'T2-DEMO-1',
  sourceFileName: 'synthetic-t2-tailoring-requirements.json',
  sourceExternalReference: 'synthetic://forgeops/t2/tailoring-requirements',
  schemeName: 'Synthetic T2 demonstration scheme',
  schemeDescription:
    'Synthetic-only tailoring vocabulary used to demonstrate the T2 operational acceptance path.',
  scopeSourceLabel: 'Synthetic T2 project scope',
  requirementScopeSourceLabel: 'Synthetic T2 requirement scope',
  evidenceSourceLabel: 'Synthetic T2 evidence',
  smokeSourceTag: 'SYN-T2-001',
  evidenceSourceTag: 'SYN-T2-002',
  evidenceAssessmentRationale:
    'The synthetic source revision is retained as the immutable artifact reference for this baseline fixture assessment.',
  codes: [
    {
      codeId: 'APPLY_AS_WRITTEN',
      label: 'Apply as written',
      definition: 'The synthetic requirement applies without changing its source wording.',
    },
    {
      codeId: 'TAILOR_TO_SYNTHETIC_SCOPE',
      label: 'Tailor to synthetic scope',
      definition: 'The synthetic requirement applies with an explicitly recorded scope rationale.',
    },
    {
      codeId: 'NOT_APPLICABLE_TO_SYNTHETIC_SCOPE',
      label: 'Not applicable to synthetic scope',
      definition: 'The synthetic requirement does not apply to the documented synthetic scope.',
    },
  ],
} as const;

export const SYNTHETIC_T2_TAILORING_FIXTURE = SYNTHETIC_T2_FIXTURE;

export interface SyntheticTailoringFixtureFile {
  readonly bytes: Buffer;
  readonly rows: readonly unknown[];
  readonly sourceFileSha256: string;
}

/**
 * The fixture deliberately derives both the parsed rows and their digest from
 * one byte sequence. This is the trusted seed boundary equivalent of a future
 * upload adapter; it cannot accidentally pair handwritten rows with a stale
 * hash.
 */
export async function readSyntheticTailoringFixtureFile(): Promise<SyntheticTailoringFixtureFile> {
  const bytes = await readFile(fixturePath);
  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    throw new Error('The synthetic T2 tailoring fixture is not valid JSON.');
  }

  if (typeof parsedJson !== 'object' || parsedJson === null) {
    throw new Error('The synthetic T2 tailoring fixture does not contain import rows.');
  }

  const parsedFixture = parsedJson as { rows?: unknown };
  if (
    !('rows' in parsedFixture) ||
    !Array.isArray(parsedFixture.rows) ||
    parsedFixture.rows.length === 0
  ) {
    throw new Error('The synthetic T2 tailoring fixture does not contain import rows.');
  }

  return {
    bytes,
    rows: (parsedJson as { rows: unknown[] }).rows,
    sourceFileSha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

const FIXTURE_SESSIONS = {
  AUTHOR: '0190f000-0000-7000-8000-0000000000f1',
  REVIEWER: '0190f000-0000-7000-8000-0000000000f2',
  RELEASER: '0190f000-0000-7000-8000-0000000000f3',
  IMPORTER: '0190f000-0000-7000-8000-0000000000f4',
  CONFIGURER: '0190f000-0000-7000-8000-0000000000f5',
} as const;

function principalFor(
  role: 'ENGINEER' | 'QUALITY_ENGINEER' | 'DOCUMENT_CONTROLLER_ADMIN',
  sessionId: string,
): AuthenticatedPrincipal {
  const person = SYNTHETIC_ROLE_PEOPLE[role];

  return {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    personId: person.personId,
    sessionId,
    displayName: person.displayName,
    email: person.email,
    roleKeys: [role],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function assertFixture(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`Synthetic T2 tailoring fixture conflict: ${message}`);
  }
}

/**
 * A server-only seed service. There is intentionally no controller for this:
 * callers must not submit separately supplied rows and hashes. Its production
 * import step uses TailoringService, while the absent document/configuration
 * product services are represented here by an auditable, lifecycle-aware
 * fixture bootstrapper.
 */
export class TailoringDemoFixtureService {
  private readonly policy = new PolicyService(DEFAULT_POLICY_ENGINE);

  constructor(
    private readonly database: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async seed(): Promise<void> {
    const file = await readSyntheticTailoringFixtureFile();
    const sourceRevision = await this.ensureReleasedSourceRevision(file.sourceFileSha256);
    const importer = principalFor('QUALITY_ENGINEER', FIXTURE_SESSIONS.IMPORTER);
    const importService = new TailoringService(
      new PrismaTailoringStore(this.database, this.audit),
      this.policy,
    );
    const importRequest: RequirementImportEnvelope = {
      documentRevisionId: sourceRevision.id,
      sourceFileSha256: file.sourceFileSha256,
      sourceFileName: SYNTHETIC_T2_FIXTURE.sourceFileName,
      rows: [...file.rows],
    };
    const result = await importService.importRequirements(importer, importRequest);

    assertFixture(result.accepted, 'the byte-derived requirement import was refused.');

    const requirementSet = await this.database.requirementSet.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentRevisionId: sourceRevision.id,
        sourceFileSha256: file.sourceFileSha256,
      },
      include: {
        requirements: {
          orderBy: { ordinal: 'asc' },
        },
      },
    });

    assertFixture(
      requirementSet !== null,
      'the service import returned without a requirement set.',
    );
    assertFixture(
      requirementSet.requirements.length === file.rows.length,
      'the imported requirement count does not match the fixture bytes.',
    );

    const smokeRequirement = requirementSet.requirements.find(
      (requirement) => requirement.sourceTag === SYNTHETIC_T2_FIXTURE.smokeSourceTag,
    );
    assertFixture(smokeRequirement !== undefined, 'the smoke-test requirement is missing.');

    const evidenceRequirement = requirementSet.requirements.find(
      (requirement) => requirement.sourceTag === SYNTHETIC_T2_FIXTURE.evidenceSourceTag,
    );
    assertFixture(
      evidenceRequirement !== undefined,
      'the evidence fixture requirement is missing.',
    );

    await this.ensureProjectContext({
      smokeRequirementId: smokeRequirement.id,
      evidenceRequirementId: evidenceRequirement.id,
      evidenceArtifactDocumentRevisionId: sourceRevision.id,
    });
  }

  private async ensureReleasedSourceRevision(sourceFileSha256: string): Promise<{ id: string }> {
    const existingDocument = await this.database.document.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentNumber: SYNTHETIC_T2_FIXTURE.documentNumber,
      },
      include: {
        revisions: {
          where: { revisionLabel: SYNTHETIC_T2_FIXTURE.revisionLabel },
        },
      },
    });

    if (existingDocument) {
      assertFixture(
        existingDocument.title === SYNTHETIC_T2_FIXTURE.documentTitle,
        'the source document title differs from the seeded fixture.',
      );
      const existingRevision = existingDocument.revisions[0];
      assertFixture(existingRevision !== undefined, 'the source document has no seeded revision.');
      assertFixture(
        existingRevision.state === 'RELEASED' &&
          existingRevision.contentHashAlgorithm === 'SHA-256' &&
          existingRevision.contentHashDigest === sourceFileSha256 &&
          existingRevision.externalReference === SYNTHETIC_T2_FIXTURE.sourceExternalReference &&
          existingRevision.releasedAt !== null,
        'the seeded source revision is not the expected released byte-derived revision.',
      );

      return { id: existingRevision.id };
    }

    const author = principalFor('ENGINEER', FIXTURE_SESSIONS.AUTHOR);
    const reviewer = principalFor('QUALITY_ENGINEER', FIXTURE_SESSIONS.REVIEWER);
    const releaser = principalFor('DOCUMENT_CONTROLLER_ADMIN', FIXTURE_SESSIONS.RELEASER);

    await this.database.$transaction(async (transaction) => {
      const document = await transaction.document.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          documentNumber: SYNTHETIC_T2_FIXTURE.documentNumber,
          title: SYNTHETIC_T2_FIXTURE.documentTitle,
        },
      });
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: author.personId,
        actorSessionId: author.sessionId,
        action: 'tailoring.demo.source_document.create',
        objectType: 'Document',
        objectId: document.id,
        summary: 'Synthetic T2 source document created.',
        details: { fixture: 'synthetic-t2' },
      });

      let revision = await transaction.documentRevision.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          documentId: document.id,
          revisionLabel: SYNTHETIC_T2_FIXTURE.revisionLabel,
          state: 'DRAFT',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: sourceFileSha256,
          externalReference: SYNTHETIC_T2_FIXTURE.sourceExternalReference,
          authoredByPersonId: author.personId,
        },
      });
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: author.personId,
        actorSessionId: author.sessionId,
        action: 'tailoring.demo.source_revision.create',
        objectType: 'DocumentRevision',
        objectId: revision.id,
        summary: 'Synthetic T2 source revision created as a draft.',
        details: { fixture: 'synthetic-t2', state: 'DRAFT' },
      });

      const transition = async (
        actor: AuthenticatedPrincipal,
        to: 'UNDER_REVIEW' | 'APPROVED' | 'RELEASED',
      ): Promise<void> => {
        const decision = evaluateRevisionTransitionAuthorization({
          from: revision.state,
          to,
          actorRoleKeys: actor.roleKeys,
          actorIsAuthor: revision.authoredByPersonId === actor.personId,
        });
        assertFixture(
          decision.effect === 'ALLOW',
          `the ${revision.state} -> ${to} fixture transition was not authorized.`,
        );

        const from = revision.state;
        revision = await transaction.documentRevision.update({
          where: { id: revision.id },
          data: {
            state: to,
            version: { increment: 1 },
          },
        });
        await this.audit.record(transaction, {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: actor.personId,
          actorSessionId: actor.sessionId,
          action: 'tailoring.demo.source_revision.transition',
          objectType: 'DocumentRevision',
          objectId: revision.id,
          summary: `Synthetic T2 source revision moved from ${from} to ${to}.`,
          details: { fixture: 'synthetic-t2', from, to },
        });
      };

      await transition(author, 'UNDER_REVIEW');
      await transition(reviewer, 'APPROVED');
      await transition(releaser, 'RELEASED');
    });

    const released = await this.database.documentRevision.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        revisionLabel: SYNTHETIC_T2_FIXTURE.revisionLabel,
        document: { documentNumber: SYNTHETIC_T2_FIXTURE.documentNumber },
        state: 'RELEASED',
      },
      select: { id: true, releasedAt: true, contentHashDigest: true },
    });
    assertFixture(
      released !== null &&
        released.releasedAt !== null &&
        released.contentHashDigest === sourceFileSha256,
      'the source revision was not released with the byte-derived hash.',
    );

    return { id: released.id };
  }

  private async ensureProjectContext(input: {
    smokeRequirementId: string;
    evidenceRequirementId: string;
    evidenceArtifactDocumentRevisionId: string;
  }): Promise<void> {
    const activeSchemes = await this.database.tailoringScheme.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        isActive: true,
      },
    });
    const existingScheme = activeSchemes.find(
      (scheme) => scheme.name === SYNTHETIC_T2_FIXTURE.schemeName,
    );

    assertFixture(
      existingScheme !== undefined || activeSchemes.length === 0,
      'another active scheme already exists for the synthetic project.',
    );

    const scheme =
      existingScheme ??
      (await this.database.$transaction(async (transaction) => {
        const created = await transaction.tailoringScheme.create({
          data: {
            id: uuidv7(),
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: SYNTHETIC_PROJECT_ID,
            name: SYNTHETIC_T2_FIXTURE.schemeName,
            description: SYNTHETIC_T2_FIXTURE.schemeDescription,
            isActive: true,
          },
        });

        for (const definition of SYNTHETIC_T2_FIXTURE.codes) {
          await transaction.tailoringCode.create({
            data: {
              id: uuidv7(),
              organizationId: SYNTHETIC_ORGANIZATION_ID,
              tailoringSchemeId: created.id,
              ...definition,
            },
          });
        }

        const actor = principalFor('DOCUMENT_CONTROLLER_ADMIN', FIXTURE_SESSIONS.CONFIGURER);
        await this.audit.record(transaction, {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: actor.personId,
          actorSessionId: actor.sessionId,
          action: 'tailoring.demo.scheme.create',
          objectType: 'TailoringScheme',
          objectId: created.id,
          summary: 'Synthetic T2 tailoring scheme and codes created.',
          details: {
            fixture: 'synthetic-t2',
            codeIds: SYNTHETIC_T2_FIXTURE.codes.map((definition) => definition.codeId),
          },
        });

        return created;
      }));

    assertFixture(
      scheme.description === SYNTHETIC_T2_FIXTURE.schemeDescription,
      'the active fixture scheme has a different description.',
    );
    const codes = await this.database.tailoringCode.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        tailoringSchemeId: scheme.id,
      },
    });
    for (const expected of SYNTHETIC_T2_FIXTURE.codes) {
      const actual = codes.find((code) => code.codeId === expected.codeId);
      assertFixture(
        actual?.label === expected.label && actual.definition === expected.definition,
        `the fixture tailoring code ${expected.codeId} differs from the expected definition.`,
      );
    }

    await this.ensureScopeClaim({
      sourceRequirementId: null,
      sourceLabel: SYNTHETIC_T2_FIXTURE.scopeSourceLabel,
      statement:
        'This project is an obviously fictional bench demonstrator with no controlled data, external customer, or production release.',
    });
    await this.ensureScopeClaim({
      sourceRequirementId: input.smokeRequirementId,
      sourceLabel: SYNTHETIC_T2_FIXTURE.requirementScopeSourceLabel,
      statement:
        'The dated calibration note in this synthetic demonstration is reviewed only inside the fictional project boundary.',
    });
    const assessment = await this.ensureEvidenceAssessment({
      sourceRequirementId: input.evidenceRequirementId,
      tailoringSchemeId: scheme.id,
    });
    await this.ensureEvidenceLink({
      sourceRequirementId: input.evidenceRequirementId,
      tailoringAssessmentId: assessment.id,
      artifactDocumentRevisionId: input.evidenceArtifactDocumentRevisionId,
      sourceLabel: SYNTHETIC_T2_FIXTURE.evidenceSourceLabel,
      summary:
        'Synthetic fixture evidence: the released synthetic source revision is retained as a stable artifact reference for the baseline assessment.',
    });
  }

  private async ensureEvidenceAssessment(input: {
    sourceRequirementId: string;
    tailoringSchemeId: string;
  }): Promise<{ id: string }> {
    const existing = await this.database.tailoringAssessment.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceRequirementId: input.sourceRequirementId,
        supersededAt: null,
      },
    });

    if (existing) {
      assertFixture(
        existing.tailoringSchemeId === input.tailoringSchemeId &&
          existing.code === 'APPLY_AS_WRITTEN' &&
          existing.applicability === 'APPLICABLE' &&
          existing.rationale === SYNTHETIC_T2_FIXTURE.evidenceAssessmentRationale,
        'the baseline evidence assessment differs from the expected fixture decision.',
      );
      return { id: existing.id };
    }

    return this.database.$transaction(async (transaction) => {
      const actor = principalFor('QUALITY_ENGINEER', FIXTURE_SESSIONS.CONFIGURER);
      const assessment = await transaction.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: input.sourceRequirementId,
          applicability: 'APPLICABLE',
          tailoringSchemeId: input.tailoringSchemeId,
          code: 'APPLY_AS_WRITTEN',
          rationale: SYNTHETIC_T2_FIXTURE.evidenceAssessmentRationale,
          adjudicatedByPersonId: actor.personId,
        },
      });
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: actor.personId,
        actorSessionId: actor.sessionId,
        action: 'tailoring.demo.assessment.create',
        objectType: 'TailoringAssessment',
        objectId: assessment.id,
        summary: 'Synthetic baseline assessment created for artifact-bound evidence.',
        details: {
          fixture: 'synthetic-t2',
          projectId: SYNTHETIC_PROJECT_ID,
          sourceRequirementId: input.sourceRequirementId,
          tailoringSchemeId: input.tailoringSchemeId,
          code: 'APPLY_AS_WRITTEN',
        },
      });
      return { id: assessment.id };
    });
  }

  private async ensureScopeClaim(input: {
    sourceRequirementId: string | null;
    sourceLabel: string;
    statement: string;
  }): Promise<void> {
    const existing = await this.database.projectScopeClaim.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceRequirementId: input.sourceRequirementId,
        sourceLabel: input.sourceLabel,
      },
    });

    if (existing) {
      assertFixture(
        existing.statement === input.statement,
        `scope claim ${input.sourceLabel} differs.`,
      );
      return;
    }

    await this.database.$transaction(async (transaction) => {
      const created = await transaction.projectScopeClaim.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          ...input,
        },
      });
      const actor = principalFor('DOCUMENT_CONTROLLER_ADMIN', FIXTURE_SESSIONS.CONFIGURER);
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: actor.personId,
        actorSessionId: actor.sessionId,
        action: 'tailoring.demo.scope_claim.create',
        objectType: 'ProjectScopeClaim',
        objectId: created.id,
        summary: 'Synthetic T2 scope claim created.',
        details: { fixture: 'synthetic-t2', sourceRequirementId: input.sourceRequirementId },
      });
    });
  }

  private async ensureEvidenceLink(input: {
    sourceRequirementId: string;
    tailoringAssessmentId: string;
    artifactDocumentRevisionId: string;
    sourceLabel: string;
    summary: string;
  }): Promise<void> {
    const existing = await this.database.tailoringEvidenceLink.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceRequirementId: input.sourceRequirementId,
        tailoringAssessmentId: input.tailoringAssessmentId,
        artifactDocumentRevisionId: input.artifactDocumentRevisionId,
        sourceLabel: input.sourceLabel,
      },
    });

    if (existing) {
      assertFixture(
        existing.summary === input.summary,
        `evidence link ${input.sourceLabel} differs.`,
      );
      return;
    }

    await this.database.$transaction(async (transaction) => {
      const created = await transaction.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          ...input,
        },
      });
      const actor = principalFor('DOCUMENT_CONTROLLER_ADMIN', FIXTURE_SESSIONS.CONFIGURER);
      await this.audit.record(transaction, {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: actor.personId,
        actorSessionId: actor.sessionId,
        action: 'tailoring.demo.evidence_link.create',
        objectType: 'TailoringEvidenceLink',
        objectId: created.id,
        summary: 'Synthetic T2 evidence link created.',
        details: {
          fixture: 'synthetic-t2',
          sourceRequirementId: input.sourceRequirementId,
          tailoringAssessmentId: input.tailoringAssessmentId,
          artifactDocumentRevisionId: input.artifactDocumentRevisionId,
        },
      });
    });
  }
}
