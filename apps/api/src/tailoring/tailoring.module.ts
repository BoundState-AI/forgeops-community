// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { CanonicalSourceArtifactStore } from './canonical-source.store';
import { CanonicalSourceIntakePersistence } from './canonical-source-intake.persistence';
import { ExtractionService } from './extraction.service';
import { ExtractionStore } from './extraction.store';
import { PrismaTailoringAssistantStore } from './prisma-tailoring-assistant.store';
import { PrismaTailoringStore } from './prisma-tailoring.store';
import { TailoringController } from './tailoring.controller';
import { TailoringAssistantService } from './tailoring-assistant.service';
import { TailoringService } from './tailoring.service';
import { TAILORING_ASSISTANT_STORE } from './tailoring-assistant.store';
import { TAILORING_STORE } from './tailoring.store';

@Module({
  imports: [AiModule, AuditModule, DatabaseModule, PolicyModule],
  controllers: [TailoringController],
  providers: [
    PrismaTailoringAssistantStore,
    {
      provide: TAILORING_ASSISTANT_STORE,
      useExisting: PrismaTailoringAssistantStore,
    },
    PrismaTailoringStore,
    {
      provide: TAILORING_STORE,
      useExisting: PrismaTailoringStore,
    },
    CanonicalSourceArtifactStore,
    CanonicalSourceIntakePersistence,
    ExtractionStore,
    ExtractionService,
    TailoringAssistantService,
    TailoringService,
  ],
  exports: [
    TailoringAssistantService,
    TailoringService,
    ExtractionService,
    CanonicalSourceIntakePersistence,
  ],
})
export class TailoringModule {}
