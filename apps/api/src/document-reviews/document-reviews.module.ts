// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { DocumentReviewController } from './document-review.controller';
import { CanonicalDocumentPersistence } from './canonical-document.persistence';
import { DocumentReviewService } from './document-review.service';
import { DOCUMENT_REVIEW_STORE } from './document-review.store';
import { PrismaDocumentReviewStore } from './prisma-document-review.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [DocumentReviewController],
  providers: [
    CanonicalDocumentPersistence,
    PrismaDocumentReviewStore,
    {
      provide: DOCUMENT_REVIEW_STORE,
      useExisting: PrismaDocumentReviewStore,
    },
    DocumentReviewService,
  ],
  exports: [DocumentReviewService, CanonicalDocumentPersistence],
})
export class DocumentReviewsModule {}
