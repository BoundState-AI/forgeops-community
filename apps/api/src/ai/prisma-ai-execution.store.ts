// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  AiExecutionRecordInputSchema,
  AiExecutionRecordSchema,
  AiSecurityConfigurationSchema,
  type AiExecutionRecord,
  type AiExecutionRecordInput,
  type AiProviderKind,
  type AiTask,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { AiExecutionStore } from './ai-execution.store';

function toDomain(row: {
  id: string;
  organizationId: string;
  occurredAt: Date;
  actorPersonId: string | null;
  actorSessionId: string | null;
  correlationId: string | null;
  task: string;
  providerKind: string;
  model: string | null;
  engine: string;
  promptTemplateVersion: string;
  inputReference: unknown;
  retrievalScope: unknown;
  policyContext: unknown;
  outputHash: string | null;
  citations: unknown;
  tokenUsage: unknown;
  cost: unknown;
  latencyMs: number | null;
  limitations: string | null;
  outcome: string;
  failureCode: string | null;
  assistantRunId: string | null;
  extractionRunId: string | null;
  aiInteractionRunId: string | null;
}): AiExecutionRecord {
  return AiExecutionRecordSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    occurredAt: row.occurredAt,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    correlationId: row.correlationId,
    task: row.task as AiExecutionRecord['task'],
    providerKind: row.providerKind as AiExecutionRecord['providerKind'],
    model: row.model,
    engine: row.engine,
    promptTemplateVersion: row.promptTemplateVersion,
    inputReference: row.inputReference as AiExecutionRecord['inputReference'],
    retrievalScope: row.retrievalScope as AiExecutionRecord['retrievalScope'],
    policyContext: row.policyContext as AiExecutionRecord['policyContext'],
    outputHash: row.outputHash,
    citations: Array.isArray(row.citations)
      ? (row.citations as AiExecutionRecord['citations'])
      : [],
    tokenUsage: row.tokenUsage as AiExecutionRecord['tokenUsage'],
    cost: row.cost as AiExecutionRecord['cost'],
    latencyMs: row.latencyMs,
    limitations: row.limitations,
    outcome: row.outcome as AiExecutionRecord['outcome'],
    failureCode: row.failureCode,
    assistantRunId: row.assistantRunId,
    extractionRunId: row.extractionRunId,
    aiInteractionRunId: row.aiInteractionRunId,
  });
}

@Injectable()
export class PrismaAiExecutionStore implements AiExecutionStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async append(input: AiExecutionRecordInput): Promise<AiExecutionRecord> {
    const validated = AiExecutionRecordInputSchema.parse(input);
    const id = validated.id ?? uuidv7();
    const created = await this.prisma.aiExecutionRecord.create({
      data: {
        id,
        organizationId: validated.organizationId,
        actorPersonId: validated.actorPersonId,
        actorSessionId: validated.actorSessionId,
        correlationId: validated.correlationId,
        task: validated.task,
        providerKind: validated.providerKind,
        model: validated.model,
        engine: validated.engine,
        promptTemplateVersion: validated.promptTemplateVersion,
        inputReference: validated.inputReference as Prisma.InputJsonValue,
        retrievalScope: validated.retrievalScope as Prisma.InputJsonValue,
        policyContext: validated.policyContext as Prisma.InputJsonValue,
        outputHash: validated.outputHash,
        citations: validated.citations as Prisma.InputJsonValue,
        tokenUsage:
          validated.tokenUsage === null
            ? Prisma.DbNull
            : (validated.tokenUsage as Prisma.InputJsonValue),
        cost: validated.cost === null ? Prisma.DbNull : (validated.cost as Prisma.InputJsonValue),
        latencyMs: validated.latencyMs,
        limitations: validated.limitations,
        outcome: validated.outcome,
        failureCode: validated.failureCode,
        assistantRunId: validated.assistantRunId,
        extractionRunId: validated.extractionRunId,
        aiInteractionRunId: validated.aiInteractionRunId,
      },
    });
    return toDomain({
      id: created.id,
      organizationId: created.organizationId,
      occurredAt: created.occurredAt,
      actorPersonId: created.actorPersonId,
      actorSessionId: created.actorSessionId,
      correlationId: created.correlationId,
      task: created.task,
      providerKind: created.providerKind,
      model: created.model,
      engine: created.engine,
      promptTemplateVersion: created.promptTemplateVersion,
      inputReference: created.inputReference,
      retrievalScope: created.retrievalScope,
      policyContext: created.policyContext,
      outputHash: created.outputHash,
      citations: created.citations,
      tokenUsage: created.tokenUsage,
      cost: created.cost,
      latencyMs: created.latencyMs,
      limitations: created.limitations,
      outcome: created.outcome,
      failureCode: created.failureCode,
      assistantRunId: created.assistantRunId,
      extractionRunId: created.extractionRunId,
      aiInteractionRunId: created.aiInteractionRunId,
    });
  }

  async getAllowedProviderKinds(
    organizationId: string,
    task: AiTask,
  ): Promise<ReadonlyArray<AiProviderKind>> {
    const row = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { securityConfiguration: true },
    });
    if (
      row === null ||
      typeof row.securityConfiguration !== 'object' ||
      row.securityConfiguration === null ||
      Array.isArray(row.securityConfiguration)
    ) {
      return [];
    }
    const parsed = AiSecurityConfigurationSchema.safeParse(
      (row.securityConfiguration as Record<string, unknown>)['ai'],
    );
    if (!parsed.success) {
      return [];
    }
    return [
      ...new Set(
        parsed.data.allowedProviders
          .filter((entry) => entry.tasks === undefined || entry.tasks.includes(task))
          .map((entry) => entry.kind),
      ),
    ];
  }
}
