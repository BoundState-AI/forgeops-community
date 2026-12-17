// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { DocumentReviewsModule } from '../document-reviews/document-reviews.module';
import { TailoringModule } from '../tailoring/tailoring.module';
import { SourceIntakeModule } from '../source-intake/source-intake.module';
import { EnvironmentSourceIntakeAdmission } from '../source-intake/source-intake-admission';
import { SourceCanonicalizationController } from './source-canonicalization.controller';
import { SourceCanonicalizationService } from './source-canonicalization.service';
import {
  PrismaSourceCanonicalizationStore,
  SOURCE_CANONICALIZATION_STORE,
} from './prisma-source-canonicalization.store';
import {
  SOURCE_CANONICALIZATION_PARSER_REGISTRY,
  createSourceCanonicalizationParserRegistry,
} from './source-canonicalization.registry';
import { PdfJsNativeSourceParser } from './pdfjs-source-parser';

@Module({})
export class SourceCanonicalizationModule {
  static register(
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): DynamicModule {
    const admission = new EnvironmentSourceIntakeAdmission(environment);
    if (!admission.isAvailable()) {
      const unavailable = async (): Promise<never> => {
        admission.assertAvailable();
        throw new Error('Disabled canonicalization provider invoked.');
      };
      return {
        module: SourceCanonicalizationModule,
        controllers: [SourceCanonicalizationController],
        providers: [
          {
            provide: SourceCanonicalizationService,
            useValue: { create: unavailable, list: unavailable, release: unavailable },
          },
        ],
      };
    }
    return {
      module: SourceCanonicalizationModule,
      imports: [
        AuditModule,
        DatabaseModule,
        PolicyModule,
        DocumentReviewsModule,
        TailoringModule,
        SourceIntakeModule.register(environment),
      ],
      controllers: [SourceCanonicalizationController],
      providers: [
        PrismaSourceCanonicalizationStore,
        { provide: SOURCE_CANONICALIZATION_STORE, useExisting: PrismaSourceCanonicalizationStore },
        {
          provide: SOURCE_CANONICALIZATION_PARSER_REGISTRY,
          useFactory: () =>
            createSourceCanonicalizationParserRegistry({
              pdfParser: new PdfJsNativeSourceParser(),
            }),
        },
        SourceCanonicalizationService,
      ],
      exports: [SourceCanonicalizationService],
    };
  }
}
