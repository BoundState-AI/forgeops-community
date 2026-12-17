// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { AiModule } from './ai/ai.module';
import { RelationshipSuggestionsModule } from './ai/relationship-suggestions.module';
import { AuditModule } from './audit/audit.module';
import { BuildInitiationsModule } from './build-initiations/build-initiations.module';
import { AdjudicationModule } from './adjudication/adjudication.module';
import { ObservabilityModule } from './common/observability/observability.module';
import { RequestLogInterceptor } from './common/http/request-log.interceptor';
import { DirectoryModule } from './directory/directory.module';
import { DocumentReviewsModule } from './document-reviews/document-reviews.module';
import { DatabaseModule } from './infrastructure/database/database.module';
import { HealthModule } from './health/health.module';
import { IdentityModule } from './identity/identity.module';
import { OperationalAnalysisModule } from './operational-analysis/operational-analysis.module';
import { PolicyModule } from './policy/policy.module';
import { ProgramsModule } from './programs/programs.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SearchModule } from './search/search.module';
import { SourceIntakeModule } from './source-intake/source-intake.module';
import { SourceCanonicalizationModule } from './source-canonicalization/source-canonicalization.module';
import { TailoringModule } from './tailoring/tailoring.module';
import { ProcessAssuranceModule } from './process-assurance/process-assurance.module';
import { WorkModule } from './work/work.module';
import { RelationshipsModule } from './relationships/relationships.module';
import { EvidenceModule } from './evidence/evidence.module';
import { BaselinesModule } from './baselines/baselines.module';
import { DecisionsModule } from './decisions/decisions.module';
import { RisksModule } from './risks/risks.module';
import { TraceabilityModule } from './traceability/traceability.module';
import { MesTravelerModule } from './mes-traveler/mes-traveler.module';
import { MesEquipmentModule } from './mes-equipment/mes-equipment.module';
import { MesExecutionModule } from './mes-execution/mes-execution.module';
import { MesNcrModule } from './mes-ncr/mes-ncr.module';
import { Mes5Module } from './mes5/mes5.module';
import { MesSupplierModule } from './mes-supplier/mes-supplier.module';
import { MesCompetencyModule } from './mes-competency/mes-competency.module';

@Module({
  imports: [
    DatabaseModule,
    ObservabilityModule,
    HealthModule,
    IdentityModule,
    PolicyModule,
    AiModule,
    RelationshipSuggestionsModule,
    AuditModule,
    BuildInitiationsModule,
    DirectoryModule,
    DocumentReviewsModule,
    ProgramsModule,
    NotificationsModule,
    SearchModule,
    // Register the literal /source-intakes/canonicalizations collection before
    // SourceIntakeController's /source-intakes/:sourceId route. Keep the direct
    // intake import so disabled production admission retains its fail-closed routes.
    SourceCanonicalizationModule.register(),
    SourceIntakeModule.register(),
    WorkModule,
    TailoringModule,
    AdjudicationModule,
    ProcessAssuranceModule,
    RelationshipsModule,
    EvidenceModule,
    BaselinesModule,
    DecisionsModule,
    RisksModule,
    TraceabilityModule,
    OperationalAnalysisModule,
    MesTravelerModule,
    MesCompetencyModule,
    MesEquipmentModule,
    MesExecutionModule,
    MesNcrModule,
    Mes5Module,
    MesSupplierModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLogInterceptor,
    },
  ],
})
export class AppModule {}
