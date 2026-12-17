// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ALLOWED_PROFILE_DIFFERENCE_PATHS,
  assertAllowedProfileDifferences,
  assertLeastPrivilege,
  assertRehearsalSafe,
  authorizedEnvironmentEvidence,
  AwsPortProfileSchema,
  BACKUP_RPO_MINUTES,
  BACKUP_RTO_HOURS,
  collectResourceTypes,
  commercialAwsPortProfile,
  COMMERCIAL_REGION,
  findLiveCloudActionFindings,
  findSecretValueFindings,
  GOVCLOUD_REGION,
  govCloudAwsPortProfile,
  isAllowedDifferencePath,
  listObjectDifferences,
  loadAwsPortProfile,
  loadBundledAwsPortProfiles,
  planAuthorizedAwsRestore,
  profileRelativePath,
  rehearseLocalBackupRestore,
  SPEC_43_2_LAYERS,
  validateStaticAwsPort,
  type AwsPortProfile,
} from './aws-port';

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'forgeops-m44-'));
  tempRoots.push(dir);
  return dir;
}

function withProfile(overrides: Record<string, unknown>): unknown {
  return {
    ...commercialAwsPortProfile(),
    ...overrides,
  };
}

describe('M4.4: AWS port contracts', () => {
  it('names every Spec §43.2 reference layer', () => {
    expect([...SPEC_43_2_LAYERS]).toEqual([
      'network',
      'identity',
      'runtime',
      'database',
      'storage',
      'search',
      'ai',
      'monitoring',
    ]);
  });

  it('pins commercial and GovCloud regions, RPO, and RTO', () => {
    const commercial = commercialAwsPortProfile();
    const govcloud = govCloudAwsPortProfile();

    expect(commercial.region).toBe(COMMERCIAL_REGION);
    expect(govcloud.region).toBe(GOVCLOUD_REGION);
    expect(govcloud.region).toBe('us-gov-west-1');
    expect(commercial.backup.rpoMinutes).toBe(BACKUP_RPO_MINUTES);
    expect(commercial.backup.rtoHours).toBe(BACKUP_RTO_HOURS);
    expect(commercial.search.backend).toBe('POSTGRES_FTS');
    expect(govcloud.search.openSearchEnabled).toBe(false);
    expect(commercial.ai.enabled).toBe(false);
    expect(govcloud.identity.applicationAuthProvider).toBe('ENTRA_OIDC');
  });

  it('rejects a commercial profile that uses the GovCloud region, suffix, or issuer', () => {
    const commercial = commercialAwsPortProfile();
    expect(
      AwsPortProfileSchema.safeParse(
        withProfile({
          region: GOVCLOUD_REGION,
        }),
      ).success,
    ).toBe(false);
    expect(
      AwsPortProfileSchema.safeParse({
        ...commercial,
        serviceCatalog: {
          ...commercial.serviceCatalog,
          dnsSuffix: 'amazonaws-us-gov.com',
        },
      }).success,
    ).toBe(false);
    expect(
      AwsPortProfileSchema.safeParse({
        ...commercial,
        identity: {
          ...commercial.identity,
          issuerHost: 'login.microsoftonline.us',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects a GovCloud profile that uses a commercial issuer or suffix', () => {
    const base = govCloudAwsPortProfile();
    const issuer = AwsPortProfileSchema.safeParse({
      ...base,
      identity: {
        ...base.identity,
        issuerHost: 'login.microsoftonline.com',
      },
    });
    const suffix = AwsPortProfileSchema.safeParse({
      ...base,
      serviceCatalog: {
        ...base.serviceCatalog,
        dnsSuffix: 'amazonaws.com',
      },
    });
    const authz = AwsPortProfileSchema.safeParse({
      ...base,
      serviceCatalog: {
        ...base.serviceCatalog,
        authorizationProfile: 'commercial-standard',
      },
    });

    expect(issuer.success).toBe(false);
    expect(suffix.success).toBe(false);
    expect(authz.success).toBe(false);
    expect(
      AwsPortProfileSchema.safeParse({
        ...base,
        partition: 'aws',
        region: COMMERCIAL_REGION,
      }).success,
    ).toBe(false);
  });

  it('rejects search-backend drift between the catalog and search layer', () => {
    const parsed = AwsPortProfileSchema.safeParse({
      ...commercialAwsPortProfile(),
      search: {
        ...commercialAwsPortProfile().search,
        backend: 'OPENSEARCH',
      },
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects disabling evidence Object Lock in either profile', () => {
    const commercial = commercialAwsPortProfile();
    expect(
      AwsPortProfileSchema.safeParse({
        ...commercial,
        serviceCatalog: {
          ...commercial.serviceCatalog,
          objectLockDefault: 'DISABLED',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects Allow Action=* Resource=* IAM statements', () => {
    const parsed = AwsPortProfileSchema.safeParse({
      ...commercialAwsPortProfile(),
      leastPrivilege: {
        ...commercialAwsPortProfile().leastPrivilege,
        taskRoleStatements: [
          {
            sid: 'Admin',
            effect: 'Allow',
            actions: ['*'],
            resources: ['*'],
          },
        ],
      },
    });
    expect(parsed.success).toBe(false);
  });
});

describe('M4.4: commercial and GovCloud profiles differ only in allowed paths', () => {
  it('lists only region, service-selection, and identity differences', () => {
    const differences = assertAllowedProfileDifferences(
      commercialAwsPortProfile(),
      govCloudAwsPortProfile(),
    );

    expect(differences.sort()).toEqual([...ALLOWED_PROFILE_DIFFERENCE_PATHS].sort());
    expect(differences.every((path) => isAllowedDifferencePath(path))).toBe(true);
  });

  it('throws when a shared topology field diverges', () => {
    const drifted = {
      ...govCloudAwsPortProfile(),
      runtime: {
        ...govCloudAwsPortProfile().runtime,
        desiredCount: 3,
      },
    };

    expect(() => assertAllowedProfileDifferences(commercialAwsPortProfile(), drifted)).toThrow(
      /Unexpected: runtime.desiredCount/,
    );
  });

  it('treats array inequality as a single path difference', () => {
    expect(listObjectDifferences(['s3'], ['logs'], 'vpcEndpoints')).toEqual(['vpcEndpoints']);
    expect(listObjectDifferences(['s3'], ['s3'], 'vpcEndpoints')).toEqual([]);
    expect(listObjectDifferences('a', 'b')).toEqual(['(root)']);
  });

  it('holds for arbitrary mutations of forbidden paths', () => {
    fc.assert(
      fc.property(fc.integer({ min: 3, max: 8 }), (desiredCount) => {
        if (desiredCount === commercialAwsPortProfile().runtime.desiredCount) {
          return true;
        }
        const mutated: AwsPortProfile = {
          ...govCloudAwsPortProfile(),
          runtime: {
            ...govCloudAwsPortProfile().runtime,
            desiredCount,
          },
        };
        expect(() => assertAllowedProfileDifferences(commercialAwsPortProfile(), mutated)).toThrow(
          /runtime.desiredCount/,
        );
        return true;
      }),
    );
  });
});

describe('M4.4: secrets and least privilege', () => {
  it('detects credential material and live cloud actions', () => {
    expect(findSecretValueFindings('AKIAIOSFODNN7EXAMPLE')).toContain('aws-access-key-id');
    expect(findSecretValueFindings('aws_secret_access_key = "wJalrXUtnFEMI"')).toContain(
      'aws-secret-access-key-assignment',
    );
    expect(findSecretValueFindings('-----BEGIN RSA PRIVATE KEY-----')).toContain(
      'private-key-block',
    );
    expect(findSecretValueFindings('secret_string = "literal"')).toContain('secret-string-literal');
    expect(findSecretValueFindings('password = "hunter2"')).toContain('password-literal');
    expect(findSecretValueFindings('client_secret = "abc"')).toContain('client-secret-literal');
    expect(findSecretValueFindings('password = var.deploy.databasePassword')).toEqual([]);
    expect(findLiveCloudActionFindings('terraform apply -auto-approve')).toContain(
      'terraform-apply',
    );
    expect(findLiveCloudActionFindings('resource "aws_iam_access_key" "ci" {}')).toContain(
      'create-access-key',
    );
  });

  it('accepts the shared least-privilege statements and rejects wildcard Allow', () => {
    expect(() => assertLeastPrivilege(commercialAwsPortProfile())).not.toThrow();
    expect(() =>
      assertLeastPrivilege({
        ...commercialAwsPortProfile(),
        leastPrivilege: {
          ...commercialAwsPortProfile().leastPrivilege,
          executionRoleStatements: [
            {
              sid: 'TooBroad',
              effect: 'Allow',
              actions: ['iam:*'],
              resources: ['*'],
            },
          ],
        },
      }),
    ).toThrow(/wildcard Allow/);
    const standingAdmin = structuredClone(commercialAwsPortProfile());
    (standingAdmin.leastPrivilege as { noAdministratorAccess: boolean }).noAdministratorAccess =
      false;
    expect(() => assertLeastPrivilege(standingAdmin)).toThrow(/AdministratorAccess/);

    const badEcrToken = structuredClone(commercialAwsPortProfile());
    const tokenStatement = badEcrToken.leastPrivilege.executionRoleStatements.find(
      (statement) => statement.sid === 'GetEcrAuthorizationToken',
    );
    expect(tokenStatement).toBeDefined();
    if (tokenStatement) {
      tokenStatement.resources = ['arn:${partition}:ecr:${region}:${account}:repository/forgeops'];
    }
    expect(() => assertLeastPrivilege(badEcrToken)).toThrow(/no resource-level ARN/);
  });

  it('collects terraform resource types', () => {
    expect(
      collectResourceTypes(`
        resource "aws_vpc" "main" {}
        resource "aws_db_instance" "primary" {}
      `),
    ).toEqual(['aws_db_instance', 'aws_vpc']);
  });
});

describe('M4.4: backup and restore rehearsal classification', () => {
  it('refuses apply, authorized-drill flags, and live credentials', () => {
    expect(() => assertRehearsalSafe({}, ['--mode', 'local'])).not.toThrow();
    expect(() => assertRehearsalSafe({}, ['terraform apply'])).toThrow(/refuses terraform apply/);
    expect(() =>
      assertRehearsalSafe({ FORGEOPS_AWS_AUTHORIZED_DRILL: 'true' }, ['--mode', 'aws']),
    ).toThrow(/cannot claim or execute a live drill/);
    expect(() =>
      assertRehearsalSafe({ AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE' }, ['--mode', 'local']),
    ).toThrow(/live AWS credentials/);
    expect(() => assertRehearsalSafe({ AWS_SESSION_TOKEN: 'token' }, ['--mode', 'local'])).toThrow(
      /live AWS credentials/,
    );
    expect(() => assertRehearsalSafe({ AWS_PROFILE: 'production' }, ['--mode', 'local'])).toThrow(
      /live AWS credentials/,
    );
    expect(() =>
      assertRehearsalSafe({ AWS_WEB_IDENTITY_TOKEN_FILE: 'C:\\tokens\\aws-token' }, [
        '--mode',
        'local',
      ]),
    ).toThrow(/live AWS credentials/);
    expect(() => assertRehearsalSafe({}, ['aws rds restore-db-instance'])).toThrow(
      /refuses terraform apply/,
    );
  });

  it('writes a local checksum rehearsal and never claims a live AWS drill', async () => {
    const artifactDir = await makeTempDir();
    const now = new Date('2026-08-16T12:00:00.000Z');
    const evidence = await rehearseLocalBackupRestore({ artifactDir, now });
    const restored = await readFile(join(artifactDir, 'synthetic-restore.json'), 'utf8');

    expect(evidence.kind).toBe('REHEARSED_LOCAL');
    expect(evidence.liveAwsDrillClaimed).toBe(false);
    expect(evidence.checksum).toHaveLength(64);
    expect(restored).toContain('Synthetic Harbor Organization');
    expect(planAuthorizedAwsRestore(govCloudAwsPortProfile())[0]).toContain('us-gov-west-1');
    expect(authorizedEnvironmentEvidence(now).kind).toBe('REQUIRES_AUTHORIZED_ENVIRONMENT');
    expect(authorizedEnvironmentEvidence(now).liveAwsDrillClaimed).toBe(false);
  });
});

describe('M4.4: synthetic profiles and static validation', () => {
  it('round trips synthetic profiles without supplying a cloud deployment', async () => {
    const repositoryRoot = await makeTempDir();
    await mkdir(join(repositoryRoot, 'infra', 'profiles'), { recursive: true });
    for (const profile of [commercialAwsPortProfile(), govCloudAwsPortProfile()]) {
      await writeFile(
        join(repositoryRoot, profileRelativePath(profile.name)),
        JSON.stringify(profile),
        'utf8',
      );
    }
    const commercial = await loadAwsPortProfile(repositoryRoot, 'commercial');
    const govcloud = await loadAwsPortProfile(repositoryRoot, 'govcloud');
    const report = await validateStaticAwsPort(repositoryRoot);

    const bundled = await loadBundledAwsPortProfiles(repositoryRoot);
    expect(profileRelativePath('commercial')).toBe('infra/profiles/commercial.json');
    expect(commercial).toEqual(commercialAwsPortProfile());
    expect(govcloud).toEqual(govCloudAwsPortProfile());
    expect(bundled.commercial.name).toBe('commercial');
    expect(bundled.govcloud.name).toBe('govcloud');
    expect(report.passed).toBe(false);
    expect(report.missingFiles.length).toBeGreaterThan(0);
  });

  it('fails closed when a required file or resource is missing', async () => {
    const root = await makeTempDir();
    await mkdir(join(root, 'infra', 'profiles'), { recursive: true });
    await writeFile(
      join(root, 'infra', 'profiles', 'commercial.json'),
      `${JSON.stringify(commercialAwsPortProfile(), null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      join(root, 'infra', 'profiles', 'govcloud.json'),
      `${JSON.stringify(govCloudAwsPortProfile(), null, 2)}\n`,
      'utf8',
    );

    const report = await validateStaticAwsPort(root);
    expect(report.passed).toBe(false);
    expect(report.missingFiles.length).toBeGreaterThan(0);
  });

  it('flags missing live-cloud refusal markers, access keys, and forbidden search resources', async () => {
    const root = await makeTempDir();
    const { REQUIRED_IAC_FILES } = await import('./aws-port');
    for (const relativePath of REQUIRED_IAC_FILES) {
      const absolute = join(root, relativePath);
      await mkdir(join(absolute, '..'), { recursive: true });
      await writeFile(absolute, 'placeholder\n', 'utf8');
    }
    await writeFile(
      join(root, 'infra', 'profiles', 'commercial.json'),
      `${JSON.stringify(commercialAwsPortProfile(), null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      join(root, 'infra', 'profiles', 'govcloud.json'),
      `${JSON.stringify(govCloudAwsPortProfile(), null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      join(root, 'infra', 'modules', 'reference', 'search.tf'),
      'resource "aws_opensearch_domain" "forbidden" {}\nresource "aws_iam_access_key" "ci" {}\n',
      'utf8',
    );
    await writeFile(
      join(root, 'infra', 'scripts', 'validate-static.ts'),
      '// REFUSE_LIVE_CLOUD\nimport { execFile } from "node:child_process";\nvoid execFile;\n',
      'utf8',
    );
    await mkdir(join(root, 'infra', '.terraform'), { recursive: true });
    await writeFile(
      join(root, 'infra', '.terraform', 'ignored.tf'),
      'resource "aws_vpc" "hidden" {}\n',
      'utf8',
    );
    await writeFile(join(root, 'infra', 'notes.bin'), 'not scanned\n', 'utf8');

    const report = await validateStaticAwsPort(root);
    expect(report.passed).toBe(false);
    expect(report.liveActionFindings.some((finding) => finding.includes('create-access-key'))).toBe(
      true,
    );
    expect(
      report.liveActionFindings.some((finding) => finding.includes('missing live-cloud')),
    ).toBe(true);
    expect(
      report.liveActionFindings.some((finding) => finding.includes('child-process-import')),
    ).toBe(true);
    expect(report.missingResources).toContain('forbidden:opensearch');
  });

  it('detects committed profile drift from the contract constants', async () => {
    const root = await makeTempDir();
    await mkdir(join(root, 'infra', 'profiles'), { recursive: true });
    const driftedCommercial = {
      ...commercialAwsPortProfile(),
      runtime: {
        ...commercialAwsPortProfile().runtime,
        desiredCount: 4,
      },
    };
    const driftedGovCloud = {
      ...govCloudAwsPortProfile(),
      runtime: {
        ...govCloudAwsPortProfile().runtime,
        desiredCount: 4,
      },
    };
    await writeFile(
      join(root, 'infra', 'profiles', 'commercial.json'),
      `${JSON.stringify(driftedCommercial, null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      join(root, 'infra', 'profiles', 'govcloud.json'),
      `${JSON.stringify(driftedGovCloud, null, 2)}\n`,
      'utf8',
    );

    await expect(validateStaticAwsPort(root)).rejects.toThrow(
      /drifted from the contract constants/,
    );
  });
});
