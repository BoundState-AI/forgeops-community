// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import {
  ORACLE_EXTRACTION_PROVIDER,
  oracleExtractionProviderFromEnvironment,
} from '../tailoring/oracle-extraction.provider';
import {
  TAILORING_ASSISTANT_PROVIDER,
  tailoringAssistantProviderFromEnvironment,
} from '../tailoring/tailoring-assistant.provider';
import { AiProviderGateway } from './ai-provider.gateway';
import { ConversationalAiController } from './conversational-ai.controller';
import { CONVERSATIONAL_AI_SERVICE, ConversationalAiService } from './conversational-ai.service';
import { AI_INTERACTION_STORE } from './ai-interaction.store';
import { AI_PROPOSAL_VALIDATOR } from './ai-proposal.validator';
import { PrismaAiInteractionStore } from './prisma-ai-interaction.store';
import { PrismaAiExecutionStore } from './prisma-ai-execution.store';
import { AI_EXECUTION_STORE } from './ai-execution.store';
import { AI_CITATION_RESOLVER, PrismaAiCitationResolver } from './ai-citation.resolver';
import { AI_RETRIEVAL_RANKER, DeterministicAiRetrievalRanker } from './ai-retrieval.ranker';
import {
  AI_RETRIEVAL_SERVICE,
  AiRetrievalService,
  RETRIEVAL_CONFIG,
  retrievalConfigFromEnvironment,
} from './ai-retrieval.service';
import { PrismaAiRetrievalStore } from './prisma-ai-retrieval.store';
import { AI_RETRIEVAL_STORE } from './ai-retrieval.store';

@Module({
  imports: [DatabaseModule, PolicyModule],
  controllers: [ConversationalAiController],
  providers: [
    {
      provide: TAILORING_ASSISTANT_PROVIDER,
      useFactory: () => tailoringAssistantProviderFromEnvironment(),
    },
    {
      provide: ORACLE_EXTRACTION_PROVIDER,
      useFactory: () => oracleExtractionProviderFromEnvironment(),
    },
    PrismaAiExecutionStore,
    {
      provide: AI_EXECUTION_STORE,
      useExisting: PrismaAiExecutionStore,
    },
    AiProviderGateway,
    PrismaAiInteractionStore,
    {
      provide: AI_INTERACTION_STORE,
      useExisting: PrismaAiInteractionStore,
    },
    PrismaAiRetrievalStore,
    {
      provide: AI_RETRIEVAL_STORE,
      useExisting: PrismaAiRetrievalStore,
    },
    {
      provide: AI_RETRIEVAL_RANKER,
      useClass: DeterministicAiRetrievalRanker,
    },
    {
      provide: RETRIEVAL_CONFIG,
      useFactory: retrievalConfigFromEnvironment,
    },
    AiRetrievalService,
    {
      provide: AI_RETRIEVAL_SERVICE,
      useExisting: AiRetrievalService,
    },
    PrismaAiCitationResolver,
    {
      provide: AI_CITATION_RESOLVER,
      useExisting: PrismaAiCitationResolver,
    },
    ConversationalAiService,
    {
      provide: CONVERSATIONAL_AI_SERVICE,
      useExisting: ConversationalAiService,
    },
    {
      provide: AI_PROPOSAL_VALIDATOR,
      useExisting: ConversationalAiService,
    },
  ],
  exports: [AiProviderGateway, AI_RETRIEVAL_SERVICE, AI_INTERACTION_STORE, AI_PROPOSAL_VALIDATOR],
})
export class AiModule {}
