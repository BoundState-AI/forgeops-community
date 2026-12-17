// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { DocumentReviewsModule } from '../document-reviews/document-reviews.module';
import { PolicyModule } from '../policy/policy.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { WorkModule } from '../work/work.module';
import { OperationalAnalysisController } from './operational-analysis.controller';
import {
  OPERATIONAL_ANALYSIS_SERVICE,
  OperationalAnalysisService,
} from './operational-analysis.service';

@Module({
  imports: [PolicyModule, WorkModule, RelationshipsModule, DocumentReviewsModule],
  controllers: [OperationalAnalysisController],
  providers: [
    OperationalAnalysisService,
    {
      provide: OPERATIONAL_ANALYSIS_SERVICE,
      useExisting: OperationalAnalysisService,
    },
  ],
  exports: [OPERATIONAL_ANALYSIS_SERVICE],
})
export class OperationalAnalysisModule {}
