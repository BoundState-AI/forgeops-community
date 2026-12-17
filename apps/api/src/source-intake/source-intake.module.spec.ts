// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'reflect-metadata';

import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { SOURCE_OBJECT_STORE } from './source-intake.ports';
import { SOURCE_INTAKE_BUCKET, SourceIntakeService } from './source-intake.service';
import { SourceIntakeModule } from './source-intake.module';
import { SourceUploadCapabilityService } from './source-upload-capability.service';
import { SourceUploadCapabilityCodec } from './source-upload-capability';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const principal = {
  organizationId: '018f4d9a-7b2c-7e31-8f43-100000000001',
  personId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  sessionId: '018f4d9a-7b2c-7e31-8f43-100000000004',
  displayName: 'Synthetic DCA',
  email: 'synthetic-dca@forgeops.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  expiresAt: '2026-09-01T00:00:00.000Z',
} as AuthenticatedPrincipal;

const enabledProductionEnvironment = {
  NODE_ENV: 'production',
  FORGEOPS_SOURCE_INTAKE_PRODUCTION_ENABLED: 'true',
  SOURCE_INTAKE_BUCKET: 'forgeops-controlled-source',
  SOURCE_INTAKE_S3_REGION: 'us-east-1',
  SOURCE_INTAKE_CAPABILITY_SECRET: 'controlled-source-capability-secret-32-bytes',
  SOURCE_INTAKE_PUBLIC_API_ORIGIN: 'https://api.forgeops.invalid',
} as const;

describe('SourceIntakeModule production modes', () => {
  let application: INestApplicationContext | undefined;

  afterEach(async () => {
    await application?.close();
    application = undefined;
  });

  it('boots disabled production without constructing any source storage or capability provider', async () => {
    application = await NestFactory.createApplicationContext(
      SourceIntakeModule.register({
        NODE_ENV: 'production',
        SOURCE_INTAKE_S3_ENDPOINT: 'not a valid endpoint',
        SOURCE_INTAKE_S3_FORCE_PATH_STYLE: 'not-a-boolean',
      }),
      { logger: false },
    );

    const intake = application.get(SourceIntakeService);
    const capabilities = application.get(SourceUploadCapabilityService);

    await expect(intake.list(principal, projectId)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      statusCode: 503,
    });
    await expect(
      capabilities.mint(principal, projectId, sourceId, 'content-key-disabled', {
        contentDigestSha256: 'a'.repeat(64),
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(() => application?.get(SOURCE_INTAKE_BUCKET)).toThrow();
    expect(() => application?.get(SOURCE_OBJECT_STORE)).toThrow();
    expect(() => application?.get(SourceUploadCapabilityCodec)).toThrow();
  });

  it.each([
    ['SOURCE_INTAKE_BUCKET', /SOURCE_INTAKE_BUCKET is required/u],
    ['SOURCE_INTAKE_S3_REGION', /SOURCE_INTAKE_S3_REGION is required/u],
    ['SOURCE_INTAKE_CAPABILITY_SECRET', /SOURCE_INTAKE_CAPABILITY_SECRET is required/u],
    ['SOURCE_INTAKE_PUBLIC_API_ORIGIN', /SOURCE_INTAKE_PUBLIC_API_ORIGIN is required/u],
  ] as const)('fails fast when enabled production omits %s', (name, expected) => {
    const environment: Record<string, string | undefined> = {
      ...enabledProductionEnvironment,
      [name]: undefined,
    };

    expect(() => SourceIntakeModule.register(environment)).toThrow(expected);
  });

  it('accepts enabled production with an AWS workload-identity configuration', () => {
    expect(() => SourceIntakeModule.register(enabledProductionEnvironment)).not.toThrow();
  });

  it('accepts an exact HTTPS S3-compatible endpoint with paired credentials', () => {
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_S3_ENDPOINT: 'https://objects.forgeops.invalid',
        SOURCE_INTAKE_S3_ACCESS_KEY_ID: 'controlled-access-key',
        SOURCE_INTAKE_S3_SECRET_ACCESS_KEY: 'controlled-secret-key',
        SOURCE_INTAKE_S3_FORCE_PATH_STYLE: 'false',
      }),
    ).not.toThrow();
  });

  it('rejects incomplete credentials, insecure origins, and malformed booleans when enabled', () => {
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_S3_ACCESS_KEY_ID: 'controlled-access-key',
      }),
    ).toThrow(/credentials must be configured as a pair/u);
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_S3_ENDPOINT: 'http://objects.forgeops.invalid',
      }),
    ).toThrow(/exact HTTPS origin in production/u);
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_S3_FORCE_PATH_STYLE: 'sometimes',
      }),
    ).toThrow(/must be either true or false/u);
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_CAPABILITY_SECRET: 'too-short',
      }),
    ).toThrow(/at least 32 bytes/u);
    expect(() =>
      SourceIntakeModule.register({
        ...enabledProductionEnvironment,
        SOURCE_INTAKE_PUBLIC_API_ORIGIN: 'http://api.forgeops.invalid',
      }),
    ).toThrow(/exact HTTPS origin/u);
  });
});
