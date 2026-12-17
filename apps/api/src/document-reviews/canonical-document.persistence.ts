// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { AuditService, type AuditTransaction } from '../audit/audit.service';
import { Prisma } from '../infrastructure/database/prisma.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import type { ControlledDocumentRevisionSummary } from '@forgeops/shared';
import {
  releaseCanonicalDocument,
  type CanonicalDocumentRelease,
} from './canonical-document-release';
export type CanonicalizationDocumentSelection =
  | { kind: 'BIND'; documentRevisionId: string }
  | {
      kind: 'CREATE';
      documentNumber: string;
      title: string;
      revisionLabel: string;
      documentId: string;
      documentRevisionId: string;
    };
export type RevisionRow = {
  id: string;
  documentId: string;
  documentNumber: string;
  title: string;
  revisionLabel: string;
  state: ControlledDocumentRevisionSummary['state'];
  contentHashAlgorithm: string;
  contentHashDigest: string;
};
type Transaction = AuditTransaction & { $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T> };
type PersistTerminalCanonicalization = {
  organizationId: string;
  actorPersonId: string;
  createdSessionId: string;
  source: { sha256: string };
  document: CanonicalizationDocumentSelection;
};
type SourceRow = { canonicalDocumentRevisionId: string | null };
@Injectable()
export class CanonicalDocumentPersistence {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  releaseTx(
    transaction: Transaction & { $executeRaw(query: Prisma.Sql): Promise<number> },
    input: CanonicalDocumentRelease,
  ): Promise<void> {
    return releaseCanonicalDocument(transaction, this.audit, input);
  }
  async resolveRevision(
    transaction: Transaction,
    write: PersistTerminalCanonicalization,
    source: SourceRow,
  ): Promise<RevisionRow> {
    let revision: RevisionRow | null;
    if (write.document.kind === 'BIND') {
      revision = await this.findRevisionTx(
        transaction,
        write.organizationId,
        write.document.documentRevisionId,
      );
      if (!revision) {
        throw new ForgeOpsError('NOT_FOUND', 'The document revision was not found.');
      }
    } else {
      revision = await this.createOrFindRevision(transaction, {
        ...write,
        document: write.document,
      });
    }

    if (
      revision.contentHashAlgorithm !== 'SHA-256' ||
      revision.contentHashDigest !== write.source.sha256
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The document revision is not bound to the accepted source digest.',
      );
    }
    if (
      source.canonicalDocumentRevisionId !== null &&
      source.canonicalDocumentRevisionId !== revision.id
    ) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The source intake is already bound to a different document revision.',
      );
    }
    return revision;
  }

  private async createOrFindRevision(
    transaction: Transaction,
    write: PersistTerminalCanonicalization & {
      document: Extract<CanonicalizationDocumentSelection, { kind: 'CREATE' }>;
    },
  ): Promise<RevisionRow> {
    await transaction.$queryRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtextextended(
          ${`${write.organizationId}:controlled-document-number:${write.document.documentNumber}`},
          0
        )
      )::text AS "lock"
    `);
    const documents = await transaction.$queryRaw<
      { id: string; documentNumber: string; title: string }[]
    >(Prisma.sql`
      SELECT document."document_id" AS "id", document."document_number" AS "documentNumber",
        document."title"
      FROM "documents" document
      WHERE document."organization_id" = ${write.organizationId}::uuid
        AND document."document_number" = ${write.document.documentNumber}
      FOR UPDATE
    `);
    let document = documents[0] ?? null;
    if (document && document.title !== write.document.title) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The document number is already assigned to a different title.',
      );
    }
    if (!document) {
      const inserted = await transaction.$queryRaw<
        { id: string; documentNumber: string; title: string }[]
      >(Prisma.sql`
        INSERT INTO "documents" (
          "document_id", "organization_id", "document_number", "title", "updated_at"
        ) VALUES (
          ${write.document.documentId}::uuid, ${write.organizationId}::uuid,
          ${write.document.documentNumber}, ${write.document.title}, NOW()
        )
        RETURNING "document_id" AS "id", "document_number" AS "documentNumber", "title"
      `);
      document = inserted[0] ?? null;
      if (document)
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.createdSessionId,
          action: 'documents.created',
          objectType: 'Document',
          objectId: document.id,
          summary: 'Created a controlled source document.',
          details: { documentNumber: document.documentNumber },
        });
    }
    if (!document) throw new Error('The canonicalization document could not be created.');

    const revisions = await transaction.$queryRaw<RevisionRow[]>(Prisma.sql`
      ${selectRevision()}
      WHERE revision."organization_id" = ${write.organizationId}::uuid
        AND revision."document_id" = ${document.id}::uuid
        AND revision."revision_label" = ${write.document.revisionLabel}
      FOR UPDATE OF revision
    `);
    const existing = revisions[0] ?? null;
    if (existing) return existing;

    const inserted = await transaction.$queryRaw<RevisionRow[]>(Prisma.sql`
      INSERT INTO "document_revisions" (
        "document_revision_id", "organization_id", "document_id", "revision_label", "state",
        "content_hash_algorithm", "content_hash_digest", "authored_by_person_id", "updated_at"
      ) VALUES (
        ${write.document.documentRevisionId}::uuid, ${write.organizationId}::uuid,
        ${document.id}::uuid, ${write.document.revisionLabel}, 'DRAFT'::"DocumentRevisionState",
        'SHA-256', ${write.source.sha256}, ${write.actorPersonId}::uuid, NOW()
      )
      RETURNING "document_revision_id" AS "id", "document_id" AS "documentId",
        ${document.documentNumber} AS "documentNumber", ${document.title} AS "title",
        "revision_label" AS "revisionLabel", "state", "content_hash_algorithm" AS "contentHashAlgorithm",
        "content_hash_digest" AS "contentHashDigest"
    `);
    const revision = inserted[0] ?? null;
    if (!revision) throw new Error('The canonicalization document revision could not be created.');
    await this.audit.record(transaction, {
      organizationId: write.organizationId,
      actorPersonId: write.actorPersonId,
      actorSessionId: write.createdSessionId,
      action: 'documents.revisions.created',
      objectType: 'DocumentRevision',
      objectId: revision.id,
      summary: 'Created a draft controlled source revision.',
      details: {
        documentId: document.id,
        revisionLabel: revision.revisionLabel,
        contentHashDigest: write.source.sha256,
      },
    });
    return revision;
  }

  private async findRevisionTx(
    transaction: Transaction,
    organizationId: string,
    documentRevisionId: string,
  ): Promise<RevisionRow | null> {
    const rows = await transaction.$queryRaw<RevisionRow[]>(Prisma.sql`
      ${selectRevision()}
      WHERE revision."organization_id" = ${organizationId}::uuid
        AND revision."document_revision_id" = ${documentRevisionId}::uuid
      FOR UPDATE OF revision
    `);
    return rows[0] ?? null;
  }
}
function selectRevision(): Prisma.Sql {
  return Prisma.sql`
    SELECT revision."document_revision_id" AS "id", revision."document_id" AS "documentId",
      document."document_number" AS "documentNumber", document."title",
      revision."revision_label" AS "revisionLabel", revision."state",
      revision."content_hash_algorithm" AS "contentHashAlgorithm",
      revision."content_hash_digest" AS "contentHashDigest"
    FROM "document_revisions" revision
    JOIN "documents" document
      ON document."organization_id" = revision."organization_id"
     AND document."document_id" = revision."document_id"
  `;
}
