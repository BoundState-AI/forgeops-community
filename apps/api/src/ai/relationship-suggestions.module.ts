// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DecisionsModule } from '../decisions/decisions.module';
import { DocumentReviewsModule } from '../document-reviews/document-reviews.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { WorkModule } from '../work/work.module';
import { AiModule } from './ai.module';
import { SuggestionsAiController } from './suggestions-ai.controller';
import { SUGGESTIONS_AI_SERVICE, SuggestionsAiService } from './suggestions-ai.service';

@Module({
  imports: [AiModule, DecisionsModule, DocumentReviewsModule, RelationshipsModule, WorkModule],
  controllers: [SuggestionsAiController],
  providers: [
    SuggestionsAiService,
    {
      provide: SUGGESTIONS_AI_SERVICE,
      useExisting: SuggestionsAiService,
    },
  ],
})
export class RelationshipSuggestionsModule {}
