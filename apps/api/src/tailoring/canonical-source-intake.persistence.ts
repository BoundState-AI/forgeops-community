// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Injectable } from '@nestjs/common';
import { SOURCE_CANONICALIZATION_FORMAT_VERSION } from '@forgeops/shared';
import { Prisma } from '../infrastructure/database/prisma.service';
import type { CanonicalizedSource } from '../source-canonicalization/source-canonicalization.contract';
type Transaction = { $executeRaw(query: Prisma.Sql): Promise<number> };
type TerminalCanonicalizationOutcome = {
  state: 'SUCCEEDED';
  canonicalSourceArtifactId: string;
  canonical: CanonicalizedSource;
};
type PersistTerminalCanonicalization = {
  organizationId: string;
  projectId: string;
  actorPersonId: string;
  createdSessionId: string;
  source: { id: string; sha256: string };
  profile: { id: string; version: string; digest: string };
  outcome: TerminalCanonicalizationOutcome;
};
@Injectable()
export class CanonicalSourceIntakePersistence {
  async persistArtifact(
    transaction: Transaction,
    write: PersistTerminalCanonicalization & {
      outcome: Extract<TerminalCanonicalizationOutcome, { state: 'SUCCEEDED' }>;
    },
    documentRevisionId: string,
  ): Promise<string> {
    const canonical = write.outcome.canonical;
    await transaction.$executeRaw(Prisma.sql`
      INSERT INTO "canonical_source_artifacts" (
        "canonical_source_artifact_id", "organization_id", "source_project_id",
        "source_intake_id", "document_revision_id", "original_source_file_sha256",
        "format_version", "canonicalization_profile_id", "canonicalization_profile_version",
        "canonicalization_profile_digest", "extractor_id",
        "extractor_version", "encoding", "unicode_normalization", "line_ending_rule",
        "ocr_disposition", "ocr_provenance", "content", "content_sha256",
        "provenance_state", "accounting_kind", "accounting_unit_count",
        "source_map_span_count", "created_by_person_id", "created_session_id", "transaction_id"
      ) VALUES (
        ${write.outcome.canonicalSourceArtifactId}::uuid, ${write.organizationId}::uuid,
        ${write.projectId}::uuid, ${write.source.id}::uuid, ${documentRevisionId}::uuid,
        ${write.source.sha256}, ${SOURCE_CANONICALIZATION_FORMAT_VERSION}, ${write.profile.id},
        ${write.profile.version}, ${write.profile.digest}, ${canonical.parserId},
        ${canonical.parserVersion}, 'UTF-8', 'NFC', 'LF',
        ${canonical.ocrDisposition}::ocr_disposition, ${canonical.ocrProvenance},
        ${Buffer.from(canonical.canonicalBytes)}, ${canonical.canonicalContentSha256},
        'CONTROLLED_SOURCE_INTAKE'::canonical_source_provenance_state,
        ${canonical.accountingKind}::canonical_source_accounting_kind,
        ${canonical.accounting.length},
        ${canonical.sourceMap.length}, ${write.actorPersonId}::uuid, ${write.createdSessionId}::uuid,
        txid_current()
      )
    `);

    if (canonical.accounting.length > 0) {
      const mappedPartsByUnit = new Map<number, number>();
      for (const span of canonical.sourceMap) {
        mappedPartsByUnit.set(span.unitOrdinal, (mappedPartsByUnit.get(span.unitOrdinal) ?? 0) + 1);
      }
      const units = JSON.stringify(
        canonical.accounting.map((unit) => ({
          ordinal: unit.ordinal,
          label: unit.label,
          kind: canonical.accountingKind,
          state: unit.state,
          partCount: unit.partCount,
          mappedPartCount: mappedPartsByUnit.get(unit.ordinal) ?? 0,
          confirmation: unit.confirmation ?? null,
        })),
      );
      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "canonical_source_accounting_units" (
          "canonical_source_accounting_unit_id", "organization_id",
          "canonical_source_artifact_id", "ordinal", "label", "kind", "state",
          "part_count", "mapped_part_count", "confirmation"
        )
        SELECT gen_random_uuid(), ${write.organizationId}::uuid,
          ${write.outcome.canonicalSourceArtifactId}::uuid, unit."ordinal", unit."label",
          unit."kind"::canonical_source_accounting_kind,
          unit."state"::canonical_source_unit_state,
          unit."partCount", unit."mappedPartCount",
          unit."confirmation"
        FROM jsonb_to_recordset(${units}::jsonb) AS unit(
          "ordinal" integer, "label" text, "kind" text, "state" text,
          "partCount" integer, "mappedPartCount" integer, "confirmation" text
        )
        ORDER BY unit."ordinal"
      `);
    }
    if (canonical.sourceMap.length > 0) {
      const spans = JSON.stringify(
        canonical.sourceMap.map((span) => ({
          ordinal: span.ordinal,
          unitOrdinal: span.unitOrdinal,
          canonicalByteStart: span.canonicalByteStart,
          canonicalByteEnd: span.canonicalByteEnd,
          locatorKind: span.locator.kind,
          locator: span.locator,
        })),
      );
      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "canonical_source_map_spans" (
          "canonical_source_map_span_id", "organization_id", "canonical_source_artifact_id",
          "ordinal", "unit_ordinal", "canonical_byte_start", "canonical_byte_end",
          "locator_kind", "locator"
        )
        SELECT gen_random_uuid(), ${write.organizationId}::uuid,
          ${write.outcome.canonicalSourceArtifactId}::uuid, span."ordinal", span."unitOrdinal",
          span."canonicalByteStart", span."canonicalByteEnd",
          span."locatorKind"::canonical_source_locator_kind, span."locator"
        FROM jsonb_to_recordset(${spans}::jsonb) AS span(
          "ordinal" integer, "unitOrdinal" integer, "canonicalByteStart" integer,
          "canonicalByteEnd" integer, "locatorKind" text, "locator" jsonb
        )
        ORDER BY span."ordinal"
      `);
    }
    return write.outcome.canonicalSourceArtifactId;
  }
}
