// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';

import { z } from 'zod';

/** Spec §43.1 / Plan M4.4: GovCloud region for controlled-data posture. */
export const GOVCLOUD_REGION = 'us-gov-west-1';

/** Commercial production region used by the M4.4 reference profile. */
export const COMMERCIAL_REGION = 'us-east-1';

/** Spec §25.4 preliminary recovery-point objective. */
export const BACKUP_RPO_MINUTES = 15;

/** Spec §25.4 preliminary recovery-time objective. */
export const BACKUP_RTO_HOURS = 4;

export const AwsPartitionSchema = z.enum(['aws', 'aws-us-gov']);
export type AwsPartition = z.infer<typeof AwsPartitionSchema>;

export const AwsPortProfileNameSchema = z.enum(['commercial', 'govcloud']);
export type AwsPortProfileName = z.infer<typeof AwsPortProfileNameSchema>;

export const SearchBackendSchema = z.literal('POSTGRES_FTS');
export type SearchBackend = z.infer<typeof SearchBackendSchema>;

export const ComputeServiceSchema = z.literal('ecs-fargate');
export type ComputeService = z.infer<typeof ComputeServiceSchema>;

export const DatabaseServiceSchema = z.literal('rds-postgresql');
export type DatabaseService = z.infer<typeof DatabaseServiceSchema>;

export const ObjectLockDefaultSchema = z.enum(['DISABLED', 'GOVERNANCE']);
export type ObjectLockDefault = z.infer<typeof ObjectLockDefaultSchema>;

export const AuthorizationProfileSchema = z.enum(['commercial-standard', 'govcloud-fedramp-high']);
export type AuthorizationProfile = z.infer<typeof AuthorizationProfileSchema>;

export const SPEC_43_2_LAYERS = [
  'network',
  'identity',
  'runtime',
  'database',
  'storage',
  'search',
  'ai',
  'monitoring',
] as const;
export type Spec432Layer = (typeof SPEC_43_2_LAYERS)[number];

export const FORBIDDEN_AWS_SERVICES = [
  'opensearch',
  'elasticsearch',
  'bedrock',
  'sagemaker',
  'cognito',
  'elasticache',
] as const;

export const REQUIRED_REFERENCE_RESOURCE_TYPES = [
  'aws_vpc',
  'aws_subnet',
  'aws_security_group',
  'aws_vpc_endpoint',
  'aws_iam_role',
  'aws_iam_role_policy',
  'aws_iam_role_policy_attachment',
  'aws_iam_policy',
  'aws_ecs_cluster',
  'aws_ecs_service',
  'aws_ecs_task_definition',
  'aws_lb',
  'aws_db_instance',
  'aws_s3_bucket',
  'aws_s3_bucket_versioning',
  'aws_s3_bucket_server_side_encryption_configuration',
  'aws_s3_bucket_public_access_block',
  'aws_s3_bucket_policy',
  'aws_kms_key',
  'aws_secretsmanager_secret',
  'aws_cloudwatch_log_group',
  'aws_cloudtrail',
  'aws_backup_vault',
  'aws_backup_plan',
  'aws_backup_selection',
] as const;

export const REQUIRED_IAC_FILES = [
  'infra/versions.tf',
  'infra/providers.tf',
  'infra/variables.tf',
  'infra/main.tf',
  'infra/outputs.tf',
  'infra/modules/reference/versions.tf',
  'infra/modules/reference/variables.tf',
  'infra/modules/reference/outputs.tf',
  'infra/modules/reference/network.tf',
  'infra/modules/reference/identity.tf',
  'infra/modules/reference/runtime.tf',
  'infra/modules/reference/database.tf',
  'infra/modules/reference/storage.tf',
  'infra/modules/reference/search.tf',
  'infra/modules/reference/ai.tf',
  'infra/modules/reference/monitoring.tf',
  'infra/modules/reference/secrets.tf',
  'infra/modules/reference/backup.tf',
  'infra/profiles/commercial.json',
  'infra/profiles/govcloud.json',
  'infra/scripts/validate-static.ts',
  'infra/scripts/backup-restore-rehearse.ts',
] as const;

/**
 * Paths that may differ between the commercial and GovCloud profiles.
 * Everything else must stay identical so the profiles differ only in region,
 * service selection, and identity configuration.
 */
export const ALLOWED_PROFILE_DIFFERENCE_PATHS = [
  'name',
  'partition',
  'region',
  'serviceCatalog.dnsSuffix',
  'serviceCatalog.consoleHost',
  'serviceCatalog.authorizationProfile',
  'identity.issuerHost',
  'identity.graphHost',
] as const;

export const SECRET_VALUE_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'aws-access-key-id', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'aws-secret-access-key-assignment', pattern: /aws_secret_access_key\s*=\s*["'][^$]/i },
  { id: 'private-key-block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'secret-string-literal', pattern: /secret_string\s*=\s*["'][^$]/i },
  { id: 'password-literal', pattern: /password\s*=\s*["'][^$"'\s{]/i },
  { id: 'client-secret-literal', pattern: /client_secret\s*=\s*["'][^$"'\s{]/i },
];

export const LIVE_CLOUD_ACTION_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'terraform-apply', pattern: /\bterraform\s+apply\b/ },
  { id: 'tofu-apply', pattern: /\btofu\s+apply\b/ },
  { id: 'aws-cli', pattern: /\baws\s+[a-z0-9-]+\b/i },
  { id: 'create-access-key', pattern: /\baws_iam_access_key\b/ },
];

export const LIVE_CLOUD_SCRIPT_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'child-process-import', pattern: /(?:node:)?child_process/ },
  { id: 'aws-sdk-import', pattern: /@aws-sdk\// },
  { id: 'aws-http-endpoint', pattern: /https?:\/\/[a-z0-9.-]*amazonaws(?:-us-gov)?\.com/i },
];

export const AWS_CREDENTIAL_ENVIRONMENT_KEYS = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'AWS_DEFAULT_PROFILE',
  'AWS_SHARED_CREDENTIALS_FILE',
  'AWS_CONFIG_FILE',
  'AWS_WEB_IDENTITY_TOKEN_FILE',
  'AWS_ROLE_ARN',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
  'AWS_CONTAINER_CREDENTIALS_FULL_URI',
] as const;

export const REQUIRED_IAC_SECURITY_PATTERNS: ReadonlyArray<{
  id: string;
  pattern: RegExp;
}> = [
  { id: 'remote-s3-backend', pattern: /backend\s+"s3"/ },
  {
    id: 'permissions-boundary-allows-role-policies',
    pattern:
      /sid\s*=\s*"AllowRolePolicies"[\s\S]{0,300}actions\s*=\s*\["\*"\][\s\S]{0,160}resources\s*=\s*\["\*"\]/,
  },
  {
    id: 'ecr-token-resource-star',
    pattern:
      /sid\s*=\s*"GetEcrAuthorizationToken"[\s\S]{0,240}actions\s*=\s*\["ecr:GetAuthorizationToken"\][\s\S]{0,160}resources\s*=\s*\["\*"\]/,
  },
  {
    id: 'external-break-glass-broker',
    pattern: /identifiers\s*=\s*\[var\.breakGlassBrokerRoleArn\]/,
  },
  { id: 'runtime-staged-disabled', pattern: /desired_count\s*=\s*var\.runtimeEnabled\s*\?/ },
  { id: 'pinned-container-digest', pattern: /@sha256:\[0-9a-f\]\{64\}/ },
  { id: 'cloudtrail-log-role', pattern: /cloud_watch_logs_role_arn\s*=/ },
];

export const FORBIDDEN_IAC_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'local-state-backend', pattern: /backend\s+"local"/ },
  {
    id: 'secret-version-state-read',
    pattern: /data\s+"aws_secretsmanager_secret_version"(?!s)/,
  },
  { id: 'iam-oidc-provider', pattern: /resource\s+"aws_iam_openid_connect_provider"/ },
  { id: 'federated-mfa-condition', pattern: /aws:MultiFactorAuthPresent/ },
  { id: 'static-external-id', pattern: /sts:ExternalId/ },
  { id: 'unvalidated-acm-certificate', pattern: /resource\s+"aws_acm_certificate"/ },
];

export const ServiceCatalogSchema = z
  .object({
    computeService: ComputeServiceSchema,
    databaseService: DatabaseServiceSchema,
    storageService: z.literal('s3'),
    secretsService: z.literal('secrets-manager'),
    kmsService: z.literal('kms'),
    logsService: z.literal('cloudwatch-logs'),
    auditTrailService: z.literal('cloudtrail'),
    backupService: z.literal('aws-backup'),
    loadBalancerService: z.literal('elbv2'),
    searchBackend: SearchBackendSchema,
    dnsSuffix: z.enum(['amazonaws.com', 'amazonaws-us-gov.com']),
    consoleHost: z.enum(['console.aws.amazon.com', 'console.amazonaws-us-gov.com']),
    authorizationProfile: AuthorizationProfileSchema,
    objectLockDefault: ObjectLockDefaultSchema,
    vpcEndpoints: z
      .array(
        z.enum(['s3', 'secretsmanager', 'logs', 'ecr.api', 'ecr.dkr', 'sts', 'ecs', 'kms', 'ssm']),
      )
      .min(6),
  })
  .strict();
export type ServiceCatalog = z.infer<typeof ServiceCatalogSchema>;

export const NetworkBoundarySchema = z
  .object({
    dedicatedVpc: z.literal(true),
    privateSubnets: z.literal(true),
    publicDatabaseEndpoint: z.literal(false),
    publicStorageEndpoint: z.literal(false),
    publicIngressDefault: z.literal(false),
    securityGroups: z.literal(true),
    vpcEndpointsRequired: z.literal(true),
  })
  .strict();
export type NetworkBoundary = z.infer<typeof NetworkBoundarySchema>;

export const IdentityBoundarySchema = z
  .object({
    protocol: z.literal('OIDC'),
    identityProvider: z.literal('entra'),
    applicationAuthProvider: z.literal('ENTRA_OIDC'),
    mfaRequired: z.literal(true),
    leastPrivilegeRoles: z.literal(true),
    breakGlassDualControl: z.literal(true),
    breakGlassBrokerRequired: z.literal(true),
    credentialsFallbackInAws: z.literal(false),
    issuerHost: z.enum(['login.microsoftonline.com', 'login.microsoftonline.us']),
    graphHost: z.enum(['graph.microsoft.com', 'graph.microsoft.us']),
  })
  .strict();
export type IdentityBoundary = z.infer<typeof IdentityBoundarySchema>;

export const RuntimeBoundarySchema = z
  .object({
    packaging: z.literal('containerized-modular-monolith'),
    computeService: ComputeServiceSchema,
    desiredCount: z.number().int().positive().max(8),
    readOnlyRootFilesystem: z.literal(true),
  })
  .strict();
export type RuntimeBoundary = z.infer<typeof RuntimeBoundarySchema>;

export const DatabaseBoundarySchema = z
  .object({
    engine: z.literal('postgres'),
    engineFamily: z.literal('16'),
    storageEncrypted: z.literal(true),
    customerManagedKey: z.literal(true),
    publiclyAccessible: z.literal(false),
    automaticBackups: z.literal(true),
    pointInTimeRecovery: z.literal(true),
    backupRetentionDays: z.number().int().min(7).max(35),
  })
  .strict();
export type DatabaseBoundary = z.infer<typeof DatabaseBoundarySchema>;

export const StorageBoundarySchema = z
  .object({
    versioning: z.literal(true),
    encryption: z.literal('aws:kms'),
    publicAccessBlocked: z.literal(true),
    legalHoldSupported: z.literal(true),
  })
  .strict();
export type StorageBoundary = z.infer<typeof StorageBoundarySchema>;

export const SearchBoundarySchema = z
  .object({
    backend: SearchBackendSchema,
    permissionVersioned: z.literal(true),
    failClosedOnStalePermissions: z.literal(true),
    openSearchEnabled: z.literal(false),
  })
  .strict();
export type SearchBoundary = z.infer<typeof SearchBoundarySchema>;

export const AiBoundarySchema = z
  .object({
    enabled: z.literal(false),
    denyByDefault: z.literal(true),
    controlledCorporaAdmitted: z.literal(false),
    forbiddenProviders: z.array(z.enum(['bedrock', 'sagemaker'])).min(2),
  })
  .strict();
export type AiBoundary = z.infer<typeof AiBoundarySchema>;

export const MonitoringBoundarySchema = z
  .object({
    logs: z.literal(true),
    metrics: z.literal(true),
    traces: z.literal(true),
    cloudTrailStyleActivity: z.literal(true),
    auditLogIntegrityChecks: z.literal(true),
    securityMonitoring: z.literal(true),
  })
  .strict();
export type MonitoringBoundary = z.infer<typeof MonitoringBoundarySchema>;

export const SecretBoundarySchema = z
  .object({
    manager: z.literal('secrets-manager'),
    valuesInRepository: z.literal(false),
    valuesAtDeployTimeOnly: z.literal(true),
    kmsCustomerManagedKey: z.literal(true),
    secretNames: z
      .array(z.enum(['database', 'session', 'oidc-client']))
      .min(3)
      .max(3),
  })
  .strict();
export type SecretBoundary = z.infer<typeof SecretBoundarySchema>;

export const IamStatementSchema = z
  .object({
    sid: z.string().trim().min(1).max(80),
    effect: z.enum(['Allow', 'Deny']),
    actions: z.array(z.string().trim().min(3).max(80)).min(1),
    resources: z.array(z.string().trim().min(1).max(300)).min(1),
  })
  .strict()
  .superRefine((statement, context) => {
    const wildcardAction = statement.actions.includes('*');
    const wildcardResource = statement.resources.includes('*');
    if (statement.effect === 'Allow' && wildcardAction && wildcardResource) {
      context.addIssue({
        code: 'custom',
        path: ['actions'],
        message: 'Allow statements may not use Action=* with Resource=*.',
      });
    }
  });
export type IamStatement = z.infer<typeof IamStatementSchema>;

export const LeastPrivilegeBoundarySchema = z
  .object({
    permissionsBoundaryRequired: z.literal(true),
    noAdministratorAccess: z.literal(true),
    noStandingAccessKeys: z.literal(true),
    taskRoleStatements: z.array(IamStatementSchema).min(3),
    executionRoleStatements: z.array(IamStatementSchema).min(5),
    breakGlassStatements: z.array(IamStatementSchema).min(3),
  })
  .strict();
export type LeastPrivilegeBoundary = z.infer<typeof LeastPrivilegeBoundarySchema>;

export const BackupBoundarySchema = z
  .object({
    automaticDatabaseBackups: z.literal(true),
    pointInTimeRecovery: z.literal(true),
    objectVersionRetention: z.literal(true),
    rpoMinutes: z.literal(BACKUP_RPO_MINUTES),
    rtoHours: z.literal(BACKUP_RTO_HOURS),
    continuousBackup: z.literal(true),
  })
  .strict();
export type BackupBoundary = z.infer<typeof BackupBoundarySchema>;

export const AwsPortProfileSchema = z
  .object({
    name: AwsPortProfileNameSchema,
    partition: AwsPartitionSchema,
    region: z.enum([COMMERCIAL_REGION, GOVCLOUD_REGION]),
    serviceCatalog: ServiceCatalogSchema,
    network: NetworkBoundarySchema,
    identity: IdentityBoundarySchema,
    runtime: RuntimeBoundarySchema,
    database: DatabaseBoundarySchema,
    storage: StorageBoundarySchema,
    search: SearchBoundarySchema,
    ai: AiBoundarySchema,
    monitoring: MonitoringBoundarySchema,
    secrets: SecretBoundarySchema,
    leastPrivilege: LeastPrivilegeBoundarySchema,
    backup: BackupBoundarySchema,
  })
  .strict()
  .superRefine((profile, context) => {
    if (profile.name === 'commercial') {
      if (profile.partition !== 'aws' || profile.region !== COMMERCIAL_REGION) {
        context.addIssue({
          code: 'custom',
          path: ['region'],
          message: 'Commercial profile must use partition aws and region us-east-1.',
        });
      }
      if (profile.serviceCatalog.dnsSuffix !== 'amazonaws.com') {
        context.addIssue({
          code: 'custom',
          path: ['serviceCatalog', 'dnsSuffix'],
          message: 'Commercial DNS suffix must be amazonaws.com.',
        });
      }
      if (profile.identity.issuerHost !== 'login.microsoftonline.com') {
        context.addIssue({
          code: 'custom',
          path: ['identity', 'issuerHost'],
          message: 'Commercial Entra issuer host must be login.microsoftonline.com.',
        });
      }
    }

    if (profile.name === 'govcloud') {
      if (profile.partition !== 'aws-us-gov' || profile.region !== GOVCLOUD_REGION) {
        context.addIssue({
          code: 'custom',
          path: ['region'],
          message: 'GovCloud profile must use partition aws-us-gov and region us-gov-west-1.',
        });
      }
      if (profile.serviceCatalog.dnsSuffix !== 'amazonaws-us-gov.com') {
        context.addIssue({
          code: 'custom',
          path: ['serviceCatalog', 'dnsSuffix'],
          message: 'GovCloud DNS suffix must be amazonaws-us-gov.com.',
        });
      }
      if (profile.identity.issuerHost !== 'login.microsoftonline.us') {
        context.addIssue({
          code: 'custom',
          path: ['identity', 'issuerHost'],
          message: 'GovCloud Entra issuer host must be login.microsoftonline.us.',
        });
      }
      if (profile.serviceCatalog.authorizationProfile !== 'govcloud-fedramp-high') {
        context.addIssue({
          code: 'custom',
          path: ['serviceCatalog', 'authorizationProfile'],
          message: 'GovCloud service selection must name the FedRAMP High authorization profile.',
        });
      }
    }

    if (profile.search.backend !== profile.serviceCatalog.searchBackend) {
      context.addIssue({
        code: 'custom',
        path: ['search', 'backend'],
        message: 'Search backend must match the service catalog.',
      });
    }

    if (profile.serviceCatalog.objectLockDefault !== 'GOVERNANCE') {
      context.addIssue({
        code: 'custom',
        path: ['serviceCatalog', 'objectLockDefault'],
        message: 'Both profiles require governance-mode Object Lock for evidence storage.',
      });
    }
  });
export type AwsPortProfile = z.infer<typeof AwsPortProfileSchema>;

export const BackupRestoreEvidenceKindSchema = z.enum([
  'REHEARSED_LOCAL',
  'REQUIRES_AUTHORIZED_ENVIRONMENT',
  'NOT_EXECUTED',
]);
export type BackupRestoreEvidenceKind = z.infer<typeof BackupRestoreEvidenceKindSchema>;

export const BackupRestoreEvidenceSchema = z
  .object({
    slice: z.literal('M4.4'),
    kind: BackupRestoreEvidenceKindSchema,
    rpoMinutes: z.literal(BACKUP_RPO_MINUTES),
    rtoHours: z.literal(BACKUP_RTO_HOURS),
    liveAwsDrillClaimed: z.literal(false),
    generatedAt: z.iso.datetime({ offset: true }),
    notes: z.string().trim().min(1).max(800),
    checksum: z.string().trim().min(32).max(128).nullable(),
  })
  .strict();
export type BackupRestoreEvidence = z.infer<typeof BackupRestoreEvidenceSchema>;

export const StaticAwsPortReportSchema = z
  .object({
    slice: z.literal('M4.4'),
    profiles: z.array(AwsPortProfileNameSchema).length(2),
    differencePaths: z.array(z.string()),
    secretFindings: z.array(z.string()),
    liveActionFindings: z.array(z.string()),
    iacFindings: z.array(z.string()),
    missingFiles: z.array(z.string()),
    missingResources: z.array(z.string()),
    passed: z.boolean(),
  })
  .strict();
export type StaticAwsPortReport = z.infer<typeof StaticAwsPortReportSchema>;

export const SHARED_NETWORK_BOUNDARY: NetworkBoundary = {
  dedicatedVpc: true,
  privateSubnets: true,
  publicDatabaseEndpoint: false,
  publicStorageEndpoint: false,
  publicIngressDefault: false,
  securityGroups: true,
  vpcEndpointsRequired: true,
};

export const SHARED_RUNTIME_BOUNDARY: RuntimeBoundary = {
  packaging: 'containerized-modular-monolith',
  computeService: 'ecs-fargate',
  desiredCount: 2,
  readOnlyRootFilesystem: true,
};

export const SHARED_DATABASE_BOUNDARY: DatabaseBoundary = {
  engine: 'postgres',
  engineFamily: '16',
  storageEncrypted: true,
  customerManagedKey: true,
  publiclyAccessible: false,
  automaticBackups: true,
  pointInTimeRecovery: true,
  backupRetentionDays: 7,
};

export const SHARED_STORAGE_BOUNDARY: StorageBoundary = {
  versioning: true,
  encryption: 'aws:kms',
  publicAccessBlocked: true,
  legalHoldSupported: true,
};

export const SHARED_SEARCH_BOUNDARY: SearchBoundary = {
  backend: 'POSTGRES_FTS',
  permissionVersioned: true,
  failClosedOnStalePermissions: true,
  openSearchEnabled: false,
};

export const SHARED_AI_BOUNDARY: AiBoundary = {
  enabled: false,
  denyByDefault: true,
  controlledCorporaAdmitted: false,
  forbiddenProviders: ['bedrock', 'sagemaker'],
};

export const SHARED_MONITORING_BOUNDARY: MonitoringBoundary = {
  logs: true,
  metrics: true,
  traces: true,
  cloudTrailStyleActivity: true,
  auditLogIntegrityChecks: true,
  securityMonitoring: true,
};

export const SHARED_SECRET_BOUNDARY: SecretBoundary = {
  manager: 'secrets-manager',
  valuesInRepository: false,
  valuesAtDeployTimeOnly: true,
  kmsCustomerManagedKey: true,
  secretNames: ['database', 'session', 'oidc-client'],
};

export const SHARED_BACKUP_BOUNDARY: BackupBoundary = {
  automaticDatabaseBackups: true,
  pointInTimeRecovery: true,
  objectVersionRetention: true,
  rpoMinutes: BACKUP_RPO_MINUTES,
  rtoHours: BACKUP_RTO_HOURS,
  continuousBackup: true,
};

export const SHARED_LEAST_PRIVILEGE: LeastPrivilegeBoundary = {
  permissionsBoundaryRequired: true,
  noAdministratorAccess: true,
  noStandingAccessKeys: true,
  taskRoleStatements: [
    {
      sid: 'ObjectStorePrefix',
      effect: 'Allow',
      actions: ['s3:GetObject', 's3:PutObject', 's3:AbortMultipartUpload'],
      resources: ['arn:${partition}:s3:::${bucket}/organizations/*'],
    },
    {
      sid: 'ListEvidenceBucket',
      effect: 'Allow',
      actions: ['s3:ListBucket'],
      resources: ['arn:${partition}:s3:::${bucket}'],
    },
    {
      sid: 'DenyAiProviders',
      effect: 'Deny',
      actions: ['bedrock:*', 'sagemaker:*'],
      resources: ['*'],
    },
  ],
  executionRoleStatements: [
    {
      sid: 'GetEcrAuthorizationToken',
      effect: 'Allow',
      actions: ['ecr:GetAuthorizationToken'],
      resources: ['*'],
    },
    {
      sid: 'PullRuntimeImage',
      effect: 'Allow',
      actions: ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer'],
      resources: ['arn:${partition}:ecr:${region}:${account}:repository/forgeops'],
    },
    {
      sid: 'InjectSecrets',
      effect: 'Allow',
      actions: ['secretsmanager:GetSecretValue'],
      resources: ['arn:${partition}:secretsmanager:${region}:${account}:secret:forgeops/*'],
    },
    {
      sid: 'DecryptInjectedSecrets',
      effect: 'Allow',
      actions: ['kms:Decrypt'],
      resources: ['arn:${partition}:kms:${region}:${account}:key/secrets-key-id'],
    },
    {
      sid: 'WriteRuntimeLogs',
      effect: 'Allow',
      actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
      resources: ['arn:${partition}:logs:${region}:${account}:log-group:/forgeops/*:log-stream:*'],
    },
  ],
  breakGlassStatements: [
    {
      sid: 'DescribeDatabase',
      effect: 'Allow',
      actions: ['rds:DescribeDBInstances'],
      resources: ['*'],
    },
    {
      sid: 'ListEvidenceBucket',
      effect: 'Allow',
      actions: ['s3:ListBucket'],
      resources: ['arn:${partition}:s3:::${bucket}'],
    },
    {
      sid: 'DescribeBackupJobs',
      effect: 'Allow',
      actions: ['backup:DescribeBackupJob'],
      resources: ['arn:${partition}:backup:${region}:${account}:backup-job:*'],
    },
  ],
};

const SHARED_VPC_ENDPOINTS = [
  's3',
  'secretsmanager',
  'logs',
  'ecr.api',
  'ecr.dkr',
  'sts',
  'ecs',
  'kms',
  'ssm',
] as const;

export function commercialAwsPortProfile(): AwsPortProfile {
  return AwsPortProfileSchema.parse({
    name: 'commercial',
    partition: 'aws',
    region: COMMERCIAL_REGION,
    serviceCatalog: {
      computeService: 'ecs-fargate',
      databaseService: 'rds-postgresql',
      storageService: 's3',
      secretsService: 'secrets-manager',
      kmsService: 'kms',
      logsService: 'cloudwatch-logs',
      auditTrailService: 'cloudtrail',
      backupService: 'aws-backup',
      loadBalancerService: 'elbv2',
      searchBackend: 'POSTGRES_FTS',
      dnsSuffix: 'amazonaws.com',
      consoleHost: 'console.aws.amazon.com',
      authorizationProfile: 'commercial-standard',
      objectLockDefault: 'GOVERNANCE',
      vpcEndpoints: [...SHARED_VPC_ENDPOINTS],
    },
    network: SHARED_NETWORK_BOUNDARY,
    identity: {
      protocol: 'OIDC',
      identityProvider: 'entra',
      applicationAuthProvider: 'ENTRA_OIDC',
      mfaRequired: true,
      leastPrivilegeRoles: true,
      breakGlassDualControl: true,
      breakGlassBrokerRequired: true,
      credentialsFallbackInAws: false,
      issuerHost: 'login.microsoftonline.com',
      graphHost: 'graph.microsoft.com',
    },
    runtime: SHARED_RUNTIME_BOUNDARY,
    database: SHARED_DATABASE_BOUNDARY,
    storage: SHARED_STORAGE_BOUNDARY,
    search: SHARED_SEARCH_BOUNDARY,
    ai: SHARED_AI_BOUNDARY,
    monitoring: SHARED_MONITORING_BOUNDARY,
    secrets: SHARED_SECRET_BOUNDARY,
    leastPrivilege: SHARED_LEAST_PRIVILEGE,
    backup: SHARED_BACKUP_BOUNDARY,
  });
}

export function govCloudAwsPortProfile(): AwsPortProfile {
  const commercial = commercialAwsPortProfile();
  return AwsPortProfileSchema.parse({
    ...commercial,
    name: 'govcloud',
    partition: 'aws-us-gov',
    region: GOVCLOUD_REGION,
    serviceCatalog: {
      ...commercial.serviceCatalog,
      dnsSuffix: 'amazonaws-us-gov.com',
      consoleHost: 'console.amazonaws-us-gov.com',
      authorizationProfile: 'govcloud-fedramp-high',
    },
    identity: {
      ...commercial.identity,
      issuerHost: 'login.microsoftonline.us',
      graphHost: 'graph.microsoft.us',
    },
  });
}

export function profileFileName(name: AwsPortProfileName): string {
  return `${name}.json`;
}

export function profileRelativePath(name: AwsPortProfileName): string {
  return `infra/profiles/${profileFileName(name)}`;
}

export async function loadAwsPortProfile(
  repositoryRoot: string,
  name: AwsPortProfileName,
): Promise<AwsPortProfile> {
  const raw = await readFile(join(repositoryRoot, profileRelativePath(name)), 'utf8');
  return AwsPortProfileSchema.parse(JSON.parse(raw));
}

export async function loadBundledAwsPortProfiles(
  repositoryRoot: string,
): Promise<Record<AwsPortProfileName, AwsPortProfile>> {
  const commercial = await loadAwsPortProfile(repositoryRoot, 'commercial');
  const govcloud = await loadAwsPortProfile(repositoryRoot, 'govcloud');
  return { commercial, govcloud };
}

export function listObjectDifferences(left: unknown, right: unknown, prefix = ''): string[] {
  if (Object.is(left, right)) {
    return [];
  }

  const leftIsObject = isPlainObject(left);
  const rightIsObject = isPlainObject(right);
  if (leftIsObject && rightIsObject) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    return [...keys].flatMap((key) =>
      listObjectDifferences(left[key], right[key], prefix ? `${prefix}.${key}` : key),
    );
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    if (JSON.stringify(left) === JSON.stringify(right)) {
      return [];
    }
    return [prefix || '(root)'];
  }

  return [prefix || '(root)'];
}

export function assertAllowedProfileDifferences(
  commercial: AwsPortProfile,
  govcloud: AwsPortProfile,
): string[] {
  const differences = listObjectDifferences(commercial, govcloud);
  const unexpected = differences.filter((path) => !isAllowedDifferencePath(path));
  if (unexpected.length > 0) {
    throw new Error(
      `GovCloud profile may differ only in region, service selection, and identity config. Unexpected: ${unexpected.join(', ')}`,
    );
  }
  return differences;
}

export function isAllowedDifferencePath(path: string): boolean {
  return ALLOWED_PROFILE_DIFFERENCE_PATHS.some(
    (allowed) => path === allowed || path.startsWith(`${allowed}.`),
  );
}

export function findSecretValueFindings(content: string): string[] {
  return SECRET_VALUE_PATTERNS.filter((entry) => entry.pattern.test(content)).map(
    (entry) => entry.id,
  );
}

export function findLiveCloudActionFindings(content: string): string[] {
  return LIVE_CLOUD_ACTION_PATTERNS.filter((entry) => entry.pattern.test(content)).map(
    (entry) => entry.id,
  );
}

export function collectResourceTypes(hcl: string): string[] {
  const types = new Set<string>();
  const resourcePattern = /resource\s+"([a-z0-9_]+)"\s+"/g;
  for (const match of hcl.matchAll(resourcePattern)) {
    const resourceType = match[1];
    if (resourceType) {
      types.add(resourceType);
    }
  }
  return [...types].sort();
}

export function assertLeastPrivilege(profile: AwsPortProfile): void {
  const statements = [
    ...profile.leastPrivilege.taskRoleStatements,
    ...profile.leastPrivilege.executionRoleStatements,
    ...profile.leastPrivilege.breakGlassStatements,
  ];

  for (const statement of statements) {
    IamStatementSchema.parse(statement);
    if (
      statement.effect === 'Allow' &&
      statement.actions.some((action) => action === '*' || action.endsWith(':*')) &&
      statement.resources.includes('*')
    ) {
      throw new Error(`Least-privilege violation in ${statement.sid}: wildcard Allow.`);
    }
  }

  if (
    !profile.leastPrivilege.noAdministratorAccess ||
    !profile.leastPrivilege.noStandingAccessKeys
  ) {
    throw new Error('AdministratorAccess and standing access keys are forbidden.');
  }

  const tokenStatements = profile.leastPrivilege.executionRoleStatements.filter((statement) =>
    statement.actions.includes('ecr:GetAuthorizationToken'),
  );
  if (
    tokenStatements.length !== 1 ||
    tokenStatements[0]?.actions.length !== 1 ||
    !tokenStatements[0].resources.includes('*')
  ) {
    throw new Error(
      'ECR authorization must be isolated in one Resource=* statement because the action has no resource-level ARN.',
    );
  }

  const scopedImagePull = profile.leastPrivilege.executionRoleStatements.some(
    (statement) =>
      statement.actions.includes('ecr:BatchGetImage') &&
      statement.actions.includes('ecr:GetDownloadUrlForLayer') &&
      !statement.resources.includes('*'),
  );
  if (!scopedImagePull) {
    throw new Error('ECR image-layer reads must be scoped to an exact repository ARN.');
  }

  const misplacedTaskPermission = profile.leastPrivilege.taskRoleStatements.some((statement) =>
    statement.actions.some(
      (action) => action.startsWith('secretsmanager:') || action.startsWith('logs:'),
    ),
  );
  if (misplacedTaskPermission) {
    throw new Error(
      'Secret injection and log-driver permissions belong to the ECS execution role.',
    );
  }
}

export function assertRehearsalSafe(env: NodeJS.Dict<string>, args: readonly string[]): void {
  const joinedArgs = args.join(' ');
  if (/\bapply\b/i.test(joinedArgs) || findLiveCloudActionFindings(joinedArgs).length > 0) {
    throw new Error('Backup/restore rehearsal refuses terraform apply and live AWS actions.');
  }

  if (env['FORGEOPS_AWS_AUTHORIZED_DRILL'] === 'true') {
    throw new Error(
      'Authorized AWS drill is documented only. This workflow cannot claim or execute a live drill.',
    );
  }

  if (AWS_CREDENTIAL_ENVIRONMENT_KEYS.some((key) => Boolean(env[key]))) {
    throw new Error(
      'Rehearsal refuses to run when live AWS credentials are present in the environment.',
    );
  }
}

export function planAuthorizedAwsRestore(profile: AwsPortProfile): string[] {
  return [
    `Use an authorized ${profile.partition} account in ${profile.region} only after the §29.0 determination.`,
    'Restore the RDS PostgreSQL instance from a continuous AWS Backup / PITR recovery point no older than 15 minutes.',
    'Restore object versions from the versioned evidence bucket; retain legal-hold objects.',
    'Replay Secrets Manager references; never paste secret values into command history or tickets.',
    'Confirm application health checks, audit-log integrity, and permission-versioned search before traffic.',
    'Record evidence as REQUIRES_AUTHORIZED_ENVIRONMENT until that drill actually occurs. Do not claim it passed here.',
  ];
}

export async function rehearseLocalBackupRestore(options: {
  artifactDir: string;
  now?: Date;
}): Promise<BackupRestoreEvidence> {
  const now = options.now ?? new Date();
  const snapshot = {
    organizationId: '0190f000-0000-7000-8000-000000000001',
    displayName: 'Synthetic Harbor Organization',
    activityEvent: 'synthetic-activity-event-not-customer-data',
    rpoMinutes: BACKUP_RPO_MINUTES,
    rtoHours: BACKUP_RTO_HOURS,
  };
  const serialized = `${JSON.stringify(snapshot, null, 2)}\n`;
  const checksum = createHash('sha256').update(serialized).digest('hex');

  await mkdir(options.artifactDir, { recursive: true });
  const backupPath = join(options.artifactDir, 'synthetic-backup.json');
  const restorePath = join(options.artifactDir, 'synthetic-restore.json');
  await writeFile(backupPath, serialized, 'utf8');
  const restored = await readFile(backupPath, 'utf8');
  await writeFile(restorePath, restored, 'utf8');

  if (createHash('sha256').update(restored).digest('hex') !== checksum) {
    throw new Error('Local backup rehearsal failed checksum verification.');
  }

  const evidence = BackupRestoreEvidenceSchema.parse({
    slice: 'M4.4',
    kind: 'REHEARSED_LOCAL',
    rpoMinutes: BACKUP_RPO_MINUTES,
    rtoHours: BACKUP_RTO_HOURS,
    liveAwsDrillClaimed: false,
    generatedAt: now.toISOString(),
    notes:
      'Synthetic local checksum rehearsal only. An authorized AWS PITR and object-version restore was not executed.',
    checksum,
  });
  await writeFile(
    join(options.artifactDir, 'evidence.json'),
    `${JSON.stringify(evidence, null, 2)}\n`,
    'utf8',
  );
  return evidence;
}

export function authorizedEnvironmentEvidence(now = new Date()): BackupRestoreEvidence {
  return BackupRestoreEvidenceSchema.parse({
    slice: 'M4.4',
    kind: 'REQUIRES_AUTHORIZED_ENVIRONMENT',
    rpoMinutes: BACKUP_RPO_MINUTES,
    rtoHours: BACKUP_RTO_HOURS,
    liveAwsDrillClaimed: false,
    generatedAt: now.toISOString(),
    notes:
      'AWS backup/restore remains a documented rehearsal path. It requires an authorized account, signed preconditions, and an operator. This workflow does not execute or pass that drill.',
    checksum: null,
  });
}

export async function validateStaticAwsPort(repositoryRoot: string): Promise<StaticAwsPortReport> {
  const profiles = await loadBundledAwsPortProfiles(repositoryRoot);
  assertAllowedProfileDifferences(profiles.commercial, profiles.govcloud);
  assertLeastPrivilege(profiles.commercial);
  assertLeastPrivilege(profiles.govcloud);

  const expectedCommercial = commercialAwsPortProfile();
  const expectedGovCloud = govCloudAwsPortProfile();
  const commercialDrift = listObjectDifferences(profiles.commercial, expectedCommercial);
  const govcloudDrift = listObjectDifferences(profiles.govcloud, expectedGovCloud);
  if (commercialDrift.length > 0 || govcloudDrift.length > 0) {
    throw new Error(
      `Committed profiles drifted from the contract constants: commercial=${commercialDrift.join(', ') || 'ok'}; govcloud=${govcloudDrift.join(', ') || 'ok'}`,
    );
  }

  const missingFiles: string[] = [];
  for (const relativePath of REQUIRED_IAC_FILES) {
    try {
      await readFile(join(repositoryRoot, relativePath), 'utf8');
    } catch {
      missingFiles.push(relativePath);
    }
  }

  const scanned = await readInfraTextFiles(repositoryRoot);
  const secretFindings: string[] = [];
  const liveActionFindings: string[] = [];
  const hclParts: string[] = [];

  for (const file of scanned) {
    const posixPath = file.relativePath.split(sep).join('/');
    const secrets = findSecretValueFindings(file.content);
    if (secrets.length > 0) {
      secretFindings.push(`${posixPath}: ${secrets.join(', ')}`);
    }

    if (posixPath.startsWith('infra/scripts/')) {
      if (
        !file.content.includes('refuses terraform apply') &&
        !file.content.includes('REFUSE_LIVE_CLOUD')
      ) {
        liveActionFindings.push(`${posixPath}: missing live-cloud refusal marker`);
      }
      const executableCloudPatterns = LIVE_CLOUD_SCRIPT_PATTERNS.filter((entry) =>
        entry.pattern.test(file.content),
      ).map((entry) => entry.id);
      if (executableCloudPatterns.length > 0) {
        liveActionFindings.push(`${posixPath}: ${executableCloudPatterns.join(', ')}`);
      }
    } else if (posixPath.endsWith('.tf')) {
      const actions = findLiveCloudActionFindings(file.content).filter(
        (id) => id === 'create-access-key',
      );
      if (actions.length > 0) {
        liveActionFindings.push(`${posixPath}: ${actions.join(', ')}`);
      }
    }

    if (posixPath.endsWith('.tf')) {
      hclParts.push(file.content);
    }
  }

  const presentResources = new Set(collectResourceTypes(hclParts.join('\n')));
  const missingResources: string[] = REQUIRED_REFERENCE_RESOURCE_TYPES.filter(
    (resourceType) => !presentResources.has(resourceType),
  );

  const hclText = hclParts.join('\n');
  const forbiddenMentions = FORBIDDEN_AWS_SERVICES.filter((service) => {
    const enabledPattern = new RegExp(`resource\\s+"aws_${service.replace('.', '_')}`, 'i');
    return enabledPattern.test(hclText);
  });
  if (forbiddenMentions.length > 0) {
    missingResources.push(...forbiddenMentions.map((service) => `forbidden:${service}`));
  }

  const iacFindings = [
    ...REQUIRED_IAC_SECURITY_PATTERNS.filter((control) => !control.pattern.test(hclText)).map(
      (control) => `missing:${control.id}`,
    ),
    ...FORBIDDEN_IAC_PATTERNS.filter((control) => control.pattern.test(hclText)).map(
      (control) => `forbidden:${control.id}`,
    ),
  ];

  const differencePaths = listObjectDifferences(profiles.commercial, profiles.govcloud);
  const passed =
    missingFiles.length === 0 &&
    missingResources.length === 0 &&
    secretFindings.length === 0 &&
    liveActionFindings.length === 0 &&
    iacFindings.length === 0;

  return StaticAwsPortReportSchema.parse({
    slice: 'M4.4',
    profiles: ['commercial', 'govcloud'],
    differencePaths,
    secretFindings,
    liveActionFindings,
    iacFindings,
    missingFiles,
    missingResources,
    passed,
  });
}

async function readInfraTextFiles(
  repositoryRoot: string,
): Promise<Array<{ relativePath: string; content: string }>> {
  const infraRoot = join(repositoryRoot, 'infra');
  const files: Array<{ relativePath: string; content: string }> = [];
  await walkTextFiles(infraRoot, repositoryRoot, files);
  return files;
}

async function walkTextFiles(
  directory: string,
  repositoryRoot: string,
  files: Array<{ relativePath: string; content: string }>,
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.terraform' || entry.name === 'node_modules') {
        continue;
      }
      await walkTextFiles(absolute, repositoryRoot, files);
      continue;
    }

    const extension = extname(entry.name);
    if (
      !['.tf', '.json', '.ts', '.md', '.example'].includes(extension) &&
      entry.name !== 'README.md'
    ) {
      continue;
    }
    files.push({
      relativePath: relative(repositoryRoot, absolute),
      content: await readFile(absolute, 'utf8'),
    });
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
