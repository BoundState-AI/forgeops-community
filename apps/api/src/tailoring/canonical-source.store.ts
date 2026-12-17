// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  CanonicalSourceArtifactSchema,
  type CanonicalSourceArtifact,
  type FreezeCanonicalSourceArtifactRequest,
  type OcrDisposition,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import {
  assertOcrProvenance,
  canonicalizeSourceText,
  defaultCanonicalPin,
} from './canonical-source';

export interface FreezeCanonicalSourceArtifactWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: FreezeCanonicalSourceArtifactRequest;
}

export type FreezeCanonicalSourceArtifactResult =
  | { kind: 'FROZEN'; artifact: CanonicalSourceArtifact }
  | { kind: 'EXISTING'; artifact: CanonicalSourceArtifact }
  | { kind: 'SOURCE_MISMATCH' }
  | { kind: 'NOT_FOUND' };

function toArtifact(row: {
  id: string;
  organizationId: string;
  documentRevisionId: string;
  originalSourceFileSha256: string;
  formatVersion: string;
  extractorId: string;
  extractorVersion: string;
  encoding: string;
  unicodeNormalization: string;
  lineEndingRule: string;
  ocrDisposition: OcrDisposition;
  ocrProvenance: string | null;
  contentSha256: string;
  createdByPersonId: string;
  createdAt: Date;
}): CanonicalSourceArtifact {
  return CanonicalSourceArtifactSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    documentRevisionId: row.documentRevisionId,
    originalSourceFileSha256: row.originalSourceFileSha256,
    formatVersion: row.formatVersion,
    extractorId: row.extractorId,
    extractorVersion: row.extractorVersion,
    encoding: row.encoding,
    unicodeNormalization: row.unicodeNormalization,
    lineEndingRule: row.lineEndingRule,
    ocrDisposition: row.ocrDisposition,
    ocrProvenance: row.ocrProvenance,
    contentSha256: row.contentSha256,
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
  });
}

/**
 * Persistence for the FORGE-owned canonical-text freeze ([D-0047] T5a).
 * Content bytes are stored once and never rewritten; identity is the pair of
 * original-file SHA-256 and canonical-text SHA-256 under a pinned extractor.
 */
@Injectable()
export class CanonicalSourceArtifactStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async findById(
    organizationId: string,
    canonicalSourceArtifactId: string,
  ): Promise<CanonicalSourceArtifact | null> {
    const row = await this.prisma.canonicalSourceArtifact.findFirst({
      where: { organizationId, id: canonicalSourceArtifactId },
    });
    if (row === null || !(await this.isBoundToReleasedRevision(organizationId, row))) {
      return null;
    }
    return toArtifact(row as never);
  }

  async findContent(
    organizationId: string,
    canonicalSourceArtifactId: string,
    controlledAccess?: { actorPersonId: string; actorSessionId: string | null },
  ): Promise<{ artifact: CanonicalSourceArtifact; content: Uint8Array } | null> {
    const row = await this.prisma.canonicalSourceArtifact.findFirst({
      where: { organizationId, id: canonicalSourceArtifactId },
    });
    if (row === null || !(await this.isBoundToReleasedRevision(organizationId, row))) {
      return null;
    }
    if (controlledAccess) {
      if (row.provenanceState !== 'CONTROLLED_SOURCE_INTAKE' || !controlledAccess.actorSessionId)
        return null;
      const authority = await this.prisma.$queryRaw<{ allowed: boolean }[]>(Prisma.sql`
        SELECT EXISTS (
          SELECT 1 FROM "auth_sessions" session
          JOIN "auth_identities" identity ON identity."organization_id" = session."organization_id"
            AND identity."auth_identity_id" = session."auth_identity_id" AND identity."person_id" = session."person_id" AND identity."active" = TRUE
          JOIN "people" person ON person."organization_id" = session."organization_id" AND person."person_id" = session."person_id" AND person."status" = 'ACTIVE'
          JOIN "project_memberships" membership ON membership."organization_id" = session."organization_id" AND membership."person_id" = session."person_id"
          JOIN "projects" project ON project."organization_id" = membership."organization_id" AND project."project_id" = membership."project_id" AND project."status" = 'ACTIVE'
          JOIN "role_assignments" assignment ON assignment."organization_id" = membership."organization_id" AND assignment."person_id" = membership."person_id" AND assignment."role_id" = membership."role_id"
          JOIN "roles" role ON role."organization_id" = assignment."organization_id" AND role."role_id" = assignment."role_id"
            AND role."active" = TRUE AND role."key" IN ('ENGINEER', 'QUALITY_ENGINEER')
          WHERE session."organization_id" = ${organizationId}::uuid AND session."person_id" = ${controlledAccess.actorPersonId}::uuid
            AND session."auth_session_id" = ${controlledAccess.actorSessionId}::uuid
            AND session."revoked_at" IS NULL AND session."expires_at" > clock_timestamp()
            AND membership."project_id" = ${row.sourceProjectId}::uuid
        ) AND "forgeops_tail02_artifact_is_extraction_eligible"(
          ${organizationId}::uuid, ${canonicalSourceArtifactId}::uuid, ${row.documentRevisionId}::uuid
        ) AS "allowed"
      `);
      if (authority[0]?.allowed !== true) return null;
    }
    return {
      artifact: toArtifact(row as never),
      content: new Uint8Array(row.content),
    };
  }

  private async isBoundToReleasedRevision(
    organizationId: string,
    row: { documentRevisionId: string; originalSourceFileSha256: string },
  ): Promise<boolean> {
    const revision = await this.prisma.documentRevision.findFirst({
      where: {
        organizationId,
        id: row.documentRevisionId,
        state: { in: ['RELEASED', 'OBSOLETE', 'ARCHIVED'] },
        releasedAt: { not: null },
      },
      select: { contentHashAlgorithm: true, contentHashDigest: true },
    });
    return (
      revision !== null &&
      revision.contentHashAlgorithm === 'SHA-256' &&
      revision.contentHashDigest === row.originalSourceFileSha256
    );
  }

  async freeze(
    write: FreezeCanonicalSourceArtifactWrite,
  ): Promise<FreezeCanonicalSourceArtifactResult> {
    assertOcrProvenance(write.request.ocrDisposition, write.request.ocrProvenance);
    const pin = defaultCanonicalPin();
    const canonical = canonicalizeSourceText(write.request.sourceText);

    const revision = await this.prisma.documentRevision.findFirst({
      where: {
        organizationId: write.organizationId,
        id: write.request.documentRevisionId,
        // Canonical source may only be frozen against content that has passed
        // document control. APPROVED and earlier revisions remain mutable.
        state: { in: ['RELEASED', 'OBSOLETE', 'ARCHIVED'] },
        releasedAt: { not: null },
      },
      select: { id: true, contentHashAlgorithm: true, contentHashDigest: true },
    });
    if (revision === null) {
      return { kind: 'NOT_FOUND' };
    }
    if (
      revision.contentHashAlgorithm !== 'SHA-256' ||
      revision.contentHashDigest !== write.request.originalSourceFileSha256
    ) {
      return { kind: 'SOURCE_MISMATCH' };
    }

    const existing = await this.prisma.canonicalSourceArtifact.findFirst({
      where: {
        organizationId: write.organizationId,
        documentRevisionId: write.request.documentRevisionId,
        extractorId: pin.extractorId,
        extractorVersion: pin.extractorVersion,
        originalSourceFileSha256: write.request.originalSourceFileSha256,
        contentSha256: canonical.contentSha256,
      },
    });
    if (existing !== null) {
      return { kind: 'EXISTING', artifact: toArtifact(existing as never) };
    }

    // Legacy rows predate the provenance binding and share the historical
    // uniqueness key. Never reuse one whose source digest cannot be proven
    // against the released revision; surface it for quarantine/migration.
    const legacy = await this.prisma.canonicalSourceArtifact.findFirst({
      where: {
        organizationId: write.organizationId,
        documentRevisionId: write.request.documentRevisionId,
        extractorId: pin.extractorId,
        extractorVersion: pin.extractorVersion,
        contentSha256: canonical.contentSha256,
      },
      select: { originalSourceFileSha256: true },
    });
    if (
      legacy !== null &&
      legacy.originalSourceFileSha256 !== write.request.originalSourceFileSha256
    ) {
      return { kind: 'SOURCE_MISMATCH' };
    }

    const id = uuidv7();
    return this.prisma.$transaction(async (transaction) => {
      const row = await transaction.canonicalSourceArtifact.create({
        data: {
          id,
          organizationId: write.organizationId,
          documentRevisionId: write.request.documentRevisionId,
          originalSourceFileSha256: write.request.originalSourceFileSha256,
          formatVersion: pin.formatVersion,
          extractorId: pin.extractorId,
          extractorVersion: pin.extractorVersion,
          encoding: pin.encoding,
          unicodeNormalization: pin.unicodeNormalization,
          lineEndingRule: pin.lineEndingRule,
          ocrDisposition: write.request.ocrDisposition,
          ocrProvenance: write.request.ocrProvenance,
          content: Buffer.from(canonical.content),
          contentSha256: canonical.contentSha256,
          createdByPersonId: write.actorPersonId,
          createdSessionId: write.actorSessionId,
        },
      });

      const artifact = toArtifact(row as never);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.canonical_source_artifacts.frozen',
        objectType: 'CanonicalSourceArtifact',
        objectId: artifact.id,
        summary: `Froze canonical source text for document revision ${artifact.documentRevisionId}`,
        details: {
          documentRevisionId: artifact.documentRevisionId,
          originalSourceFileSha256: artifact.originalSourceFileSha256,
          contentSha256: artifact.contentSha256,
          formatVersion: artifact.formatVersion,
          extractorId: artifact.extractorId,
          extractorVersion: artifact.extractorVersion,
          // Deliberately no content body and no credential material.
        },
      });

      return { kind: 'FROZEN', artifact } as const;
    });
  }
}
