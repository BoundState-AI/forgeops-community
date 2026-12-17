// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForgeOpsError } from '../common/http/forgeops-error';

export const SOURCE_INTAKE_ADMISSION = Symbol('SOURCE_INTAKE_ADMISSION');
export const SOURCE_INTAKE_PRODUCTION_ENABLE_ENV = 'FORGEOPS_SOURCE_INTAKE_PRODUCTION_ENABLED';

export interface SourceIntakeAdmission {
  isAvailable(): boolean;
  assertAvailable(): void;
}

type SourceIntakeEnvironment = Readonly<Record<string, string | undefined>>;

export class EnvironmentSourceIntakeAdmission implements SourceIntakeAdmission {
  private readonly production: boolean;
  private readonly productionEnabled: boolean;

  constructor(environment: SourceIntakeEnvironment) {
    this.production = environment['NODE_ENV']?.trim().toLowerCase() === 'production';
    this.productionEnabled =
      environment[SOURCE_INTAKE_PRODUCTION_ENABLE_ENV]?.trim().toLowerCase() === 'true';
  }

  isAvailable(): boolean {
    return !this.production || this.productionEnabled;
  }

  assertAvailable(): void {
    if (this.isAvailable()) return;
    throw new ForgeOpsError(
      'SERVICE_UNAVAILABLE',
      'Controlled source intake is unavailable in this environment.',
    );
  }
}
