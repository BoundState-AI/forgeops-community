// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { resolve } from 'node:path';
import { v7 as uuidv7 } from 'uuid';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { PrismaSourceIntakeStore } from './prisma-source-intake.store';
import {
  EnvironmentSourceIntakeAdmission,
  SOURCE_INTAKE_ADMISSION,
  type SourceIntakeAdmission,
} from './source-intake-admission';
import { SourceIntakeController } from './source-intake.controller';
import {
  SOURCE_INTAKE_STORE,
  SOURCE_MALWARE_SCANNER,
  SOURCE_OBJECT_STORE,
  type SourceObjectStore,
} from './source-intake.ports';
import { SOURCE_INTAKE_BUCKET, SourceIntakeService } from './source-intake.service';
import {
  SourceUploadCapabilityController,
  SourceUploadContentController,
} from './source-upload-capability.controller';
import { SourceUploadCapabilityService } from './source-upload-capability.service';
import {
  SOURCE_UPLOAD_ALLOW_LOCAL_HTTP,
  SourceUploadCapabilityCodec,
} from './source-upload-capability';
import { sourceMalwareScannerFromEnvironment } from './source-malware-scanner';
import {
  AwsSdkS3CompatibleMultipartClient,
  LocalSourceObjectStore,
  S3CompatibleSourceObjectStore,
} from './source-object-stores';

type SourceIntakeEnvironment = Readonly<Record<string, string | undefined>>;

interface EnabledSourceIntakeConfiguration {
  mode: 'ENABLED';
  admission: SourceIntakeAdmission;
  allowLocalHttp: boolean;
  bucket: string;
  capabilities: SourceUploadCapabilityCodec;
  objects: SourceObjectStore;
}

interface DisabledSourceIntakeConfiguration {
  mode: 'DISABLED';
  admission: SourceIntakeAdmission;
}

type SourceIntakeConfiguration =
  EnabledSourceIntakeConfiguration | DisabledSourceIntakeConfiguration;

const SOURCE_INTAKE_CONTROLLERS = [
  SourceIntakeController,
  SourceUploadCapabilityController,
  SourceUploadContentController,
] as const;

@Module({})
export class SourceIntakeModule {
  static register(environment: SourceIntakeEnvironment = process.env): DynamicModule {
    const configuration = sourceIntakeConfiguration(environment);
    if (configuration.mode === 'DISABLED') {
      return {
        module: SourceIntakeModule,
        controllers: [...SOURCE_INTAKE_CONTROLLERS],
        providers: disabledProviders(configuration.admission),
        exports: [SourceIntakeService, SOURCE_INTAKE_ADMISSION],
      };
    }

    return {
      module: SourceIntakeModule,
      imports: [AuditModule, DatabaseModule, PolicyModule],
      controllers: [...SOURCE_INTAKE_CONTROLLERS],
      providers: enabledProviders(configuration, environment),
      exports: [
        SourceIntakeService,
        SOURCE_INTAKE_ADMISSION,
        SOURCE_INTAKE_STORE,
        SOURCE_OBJECT_STORE,
      ],
    };
  }
}

function disabledProviders(admission: SourceIntakeAdmission): Provider[] {
  return [
    { provide: SOURCE_INTAKE_ADMISSION, useValue: admission },
    {
      provide: SourceIntakeService,
      useFactory: () => new UnavailableSourceIntakeService(admission),
    },
    {
      provide: SourceUploadCapabilityService,
      useFactory: () => new UnavailableSourceUploadCapabilityService(admission),
    },
  ];
}

function enabledProviders(
  configuration: EnabledSourceIntakeConfiguration,
  environment: SourceIntakeEnvironment,
): Provider[] {
  return [
    PrismaSourceIntakeStore,
    { provide: SOURCE_INTAKE_STORE, useExisting: PrismaSourceIntakeStore },
    { provide: SOURCE_INTAKE_ADMISSION, useValue: configuration.admission },
    { provide: SOURCE_INTAKE_BUCKET, useValue: configuration.bucket },
    { provide: SOURCE_OBJECT_STORE, useValue: configuration.objects },
    {
      provide: SOURCE_MALWARE_SCANNER,
      useValue: sourceMalwareScannerFromEnvironment(configuration.objects, environment),
    },
    { provide: SOURCE_UPLOAD_ALLOW_LOCAL_HTTP, useValue: configuration.allowLocalHttp },
    { provide: SourceUploadCapabilityCodec, useValue: configuration.capabilities },
    SourceUploadCapabilityService,
    SourceIntakeService,
  ];
}

function sourceIntakeConfiguration(
  environment: SourceIntakeEnvironment,
): SourceIntakeConfiguration {
  const admission = new EnvironmentSourceIntakeAdmission(environment);
  if (!admission.isAvailable()) return { mode: 'DISABLED', admission };

  const production = environment['NODE_ENV']?.trim().toLowerCase() === 'production';
  const test = environment['NODE_ENV']?.trim().toLowerCase() === 'test';
  const bucket =
    optionalEnvironment(environment, 'SOURCE_INTAKE_BUCKET') ??
    (test
      ? 'forgeops-source-intake-test'
      : requiredEnvironment(environment, 'SOURCE_INTAKE_BUCKET'));
  const allowLocalHttp =
    !production &&
    environment['FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS']?.trim().toLowerCase() === 'true';
  const capabilitySecret =
    environment['SOURCE_INTAKE_CAPABILITY_SECRET'] ??
    (test
      ? 'forgeops-source-upload-capability-test-secret'
      : requiredEnvironment(environment, 'SOURCE_INTAKE_CAPABILITY_SECRET'));
  const publicApiOrigin =
    optionalEnvironment(environment, 'SOURCE_INTAKE_PUBLIC_API_ORIGIN') ??
    (test
      ? 'http://localhost:4000'
      : requiredEnvironment(environment, 'SOURCE_INTAKE_PUBLIC_API_ORIGIN'));
  const capabilities = new SourceUploadCapabilityCodec(
    capabilitySecret,
    publicApiOrigin,
    () => new Date(),
    uuidv7,
    allowLocalHttp,
  );

  if (test) {
    return {
      mode: 'ENABLED',
      admission,
      allowLocalHttp,
      bucket,
      capabilities,
      objects: new LocalSourceObjectStore(
        environment['SOURCE_INTAKE_LOCAL_ROOT'] ?? resolve(process.cwd(), '.data/source-intake'),
      ),
    };
  }

  const region = requiredEnvironment(environment, 'SOURCE_INTAKE_S3_REGION');
  const endpointValue = optionalEnvironment(environment, 'SOURCE_INTAKE_S3_ENDPOINT');
  if (!production && !endpointValue) {
    throw new Error('SOURCE_INTAKE_S3_ENDPOINT is required outside production and test.');
  }
  const endpoint = endpointValue ? sourceStorageEndpoint(endpointValue, production) : undefined;
  const accessKeyId = optionalEnvironment(environment, 'SOURCE_INTAKE_S3_ACCESS_KEY_ID');
  const secretAccessKey = optionalEnvironment(environment, 'SOURCE_INTAKE_S3_SECRET_ACCESS_KEY');
  if ((accessKeyId && !secretAccessKey) || (!accessKeyId && secretAccessKey)) {
    throw new Error('Source intake S3 access-key credentials must be configured as a pair.');
  }
  if (!production && (!accessKeyId || !secretAccessKey)) {
    throw new Error('Nonproduction source intake storage requires explicit MinIO credentials.');
  }
  const forcePathStyle = strictBooleanEnvironment(
    environment,
    'SOURCE_INTAKE_S3_FORCE_PATH_STYLE',
    true,
  );
  const objects = new S3CompatibleSourceObjectStore(
    new AwsSdkS3CompatibleMultipartClient({
      region,
      ...(endpoint ? { endpoint } : {}),
      forcePathStyle,
      ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    }),
  );

  return {
    mode: 'ENABLED',
    admission,
    allowLocalHttp,
    bucket,
    capabilities,
    objects,
  };
}

function requiredEnvironment(environment: SourceIntakeEnvironment, name: string): string {
  const value = optionalEnvironment(environment, name);
  if (!value) throw new Error(`${name} is required when controlled source intake is enabled.`);
  return value;
}

function optionalEnvironment(
  environment: SourceIntakeEnvironment,
  name: string,
): string | undefined {
  const value = environment[name]?.trim();
  return value ? value : undefined;
}

function strictBooleanEnvironment(
  environment: SourceIntakeEnvironment,
  name: string,
  fallback: boolean,
): boolean {
  const value = optionalEnvironment(environment, name)?.toLowerCase();
  if (value === undefined) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`${name} must be either true or false.`);
}

function sourceStorageEndpoint(value: string, production: boolean): string {
  try {
    const parsed = new URL(value);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      (production && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      throw new Error('invalid endpoint');
    }
    return parsed.origin;
  } catch {
    throw new Error(
      production
        ? 'SOURCE_INTAKE_S3_ENDPOINT must be an exact HTTPS origin in production.'
        : 'SOURCE_INTAKE_S3_ENDPOINT must be an exact HTTP or HTTPS origin.',
    );
  }
}

class UnavailableSourceIntakeService {
  constructor(private readonly admission: SourceIntakeAdmission) {}

  async createIntent(): Promise<never> {
    return this.unavailable();
  }

  async uploadContent(): Promise<never> {
    return this.unavailable();
  }

  async list(): Promise<never> {
    return this.unavailable();
  }

  async detail(): Promise<never> {
    return this.unavailable();
  }

  async retryScan(): Promise<never> {
    return this.unavailable();
  }

  async reconcileInterruptedUploads(): Promise<never> {
    return this.unavailable();
  }

  async reapStaleMultipart(): Promise<never> {
    return this.unavailable();
  }

  private unavailable(): never {
    this.admission.assertAvailable();
    throw new Error('Disabled source intake provider was activated while admission was available.');
  }
}

class UnavailableSourceUploadCapabilityService {
  constructor(private readonly admission: SourceIntakeAdmission) {}

  assertAvailable(): never {
    this.admission.assertAvailable();
    throw new Error('Disabled source upload provider was activated while admission was available.');
  }

  async mint(): Promise<never> {
    return this.assertAvailable();
  }

  async upload(): Promise<never> {
    return this.assertAvailable();
  }
}
