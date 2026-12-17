// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const DirectoryRecordStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type DirectoryRecordStatus = z.infer<typeof DirectoryRecordStatusSchema>;

export const RoleKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9_]*$/);
export type RoleKey = z.infer<typeof RoleKeySchema>;

const JsonObjectSchema = z.record(z.string(), z.json());
const NullableUuidSchema = z.uuid().nullable();
const NullableTextSchema = z.string().trim().min(1).nullable();

export const SiteSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  address: JsonObjectSchema,
  timezone: z.string().trim().min(1).max(100),
  operatingCalendar: JsonObjectSchema,
  securityClassification: NullableTextSchema,
  status: DirectoryRecordStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Site = z.infer<typeof SiteSchema>;

export const PersonSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  displayName: z.string().trim().min(1).max(200),
  email: z.email().max(320),
  title: NullableTextSchema,
  department: NullableTextSchema,
  managerPersonId: NullableUuidSchema,
  siteId: NullableUuidSchema,
  status: DirectoryRecordStatusSchema,
  skillsAndQualifications: JsonObjectSchema,
  availabilityRules: JsonObjectSchema,
  exportControlEligibility: JsonObjectSchema.nullable(),
  roleKeys: z.array(RoleKeySchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Person = z.infer<typeof PersonSchema>;

export const RoleSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  key: RoleKeySchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  active: z.boolean(),
  system: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Role = z.infer<typeof RoleSchema>;

export const RoleAssignmentRequestSchema = z
  .object({
    personId: z.uuid(),
    roleId: z.uuid(),
  })
  .strict();
export type RoleAssignmentRequest = z.infer<typeof RoleAssignmentRequestSchema>;

export const RoleAssignmentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  personId: z.uuid(),
  roleId: z.uuid(),
  assignedByPersonId: z.uuid().nullable(),
  assignedAt: z.iso.datetime(),
});
export type RoleAssignment = z.infer<typeof RoleAssignmentSchema>;

export const DirectorySnapshotSchema = z.object({
  sites: z.array(SiteSchema),
  people: z.array(PersonSchema),
  roles: z.array(RoleSchema),
});
export type DirectorySnapshot = z.infer<typeof DirectorySnapshotSchema>;

export const INITIAL_ROLE_DEFINITIONS = [
  {
    key: 'ENGINEER',
    name: 'Engineer',
    description: 'Captures and executes engineering work with its governing context.',
  },
  {
    key: 'MANUFACTURING_ENGINEER',
    name: 'Manufacturing engineer',
    description: 'Coordinates process changes, trials, equipment, and qualification work.',
  },
  {
    key: 'QUALITY_ENGINEER',
    name: 'Quality engineer',
    description: 'Reviews traceability, evidence, controlled records, and audit history.',
  },
  {
    key: 'TECHNICIAN_OPERATOR',
    name: 'Technician or operator',
    description: 'Executes assigned operations and records results, evidence, and blockers.',
  },
  {
    key: 'FUNCTIONAL_MANAGER',
    name: 'Functional manager',
    description: 'Approves priorities, resolves conflicts, and allocates functional resources.',
  },
  {
    key: 'PROGRAM_PROJECT_MANAGER',
    name: 'Program or project manager',
    description: 'Coordinates status, schedule drivers, dependencies, and deliverables.',
  },
  {
    key: 'DOCUMENT_CONTROLLER_ADMIN',
    name: 'Document controller or administrator',
    description: 'Administers directory permissions and controlled-record configuration.',
  },
  {
    key: 'EXECUTIVE',
    name: 'Executive user',
    description: 'Reviews major risk, throughput, capacity, and delivery exposure.',
  },
] as const satisfies ReadonlyArray<{
  key: RoleKey;
  name: string;
  description: string;
}>;

export const DOCUMENT_CONTROLLER_ADMIN_ROLE = 'DOCUMENT_CONTROLLER_ADMIN' satisfies RoleKey;

export const SYNTHETIC_SITE_ID = '0190f000-0000-7000-8000-000000000010';
export const SYNTHETIC_ADMIN_PERSON_ID = '0190f000-0000-7000-8000-000000000020';
export const SYNTHETIC_ENGINEER_PERSON_ID = '0190f000-0000-7000-8000-000000000021';
export const SYNTHETIC_ADMIN_EMAIL = 'alex.admin@synthetic.invalid';
export const SYNTHETIC_ENGINEER_EMAIL = 'erin.engineer@synthetic.invalid';

export const SYNTHETIC_ROLE_IDS = {
  ENGINEER: '0190f000-0000-7000-8000-000000000030',
  MANUFACTURING_ENGINEER: '0190f000-0000-7000-8000-000000000031',
  QUALITY_ENGINEER: '0190f000-0000-7000-8000-000000000032',
  TECHNICIAN_OPERATOR: '0190f000-0000-7000-8000-000000000033',
  FUNCTIONAL_MANAGER: '0190f000-0000-7000-8000-000000000034',
  PROGRAM_PROJECT_MANAGER: '0190f000-0000-7000-8000-000000000035',
  DOCUMENT_CONTROLLER_ADMIN: '0190f000-0000-7000-8000-000000000036',
  EXECUTIVE: '0190f000-0000-7000-8000-000000000037',
} as const satisfies Record<(typeof INITIAL_ROLE_DEFINITIONS)[number]['key'], string>;

export const SYNTHETIC_ADMIN_IDENTITY_ID = '0190f000-0000-7000-8000-000000000040';
export const SYNTHETIC_ADMIN_ROLE_ASSIGNMENT_ID = '0190f000-0000-7000-8000-000000000050';
export const SYNTHETIC_ENGINEER_ROLE_ASSIGNMENT_ID = '0190f000-0000-7000-8000-000000000051';

export interface SyntheticRolePerson {
  personId: string;
  identityId: string;
  roleAssignmentId: string;
  displayName: string;
  email: string;
  title: string;
}

/**
 * One obviously fictional, credentialed person per Spec §5 role. Alex Admin
 * and Erin Engineer keep their original M0.2 identifiers.
 */
export const SYNTHETIC_ROLE_PEOPLE = {
  ENGINEER: {
    personId: SYNTHETIC_ENGINEER_PERSON_ID,
    identityId: '0190f000-0000-7000-8000-000000000041',
    roleAssignmentId: SYNTHETIC_ENGINEER_ROLE_ASSIGNMENT_ID,
    displayName: 'Erin Engineer',
    email: SYNTHETIC_ENGINEER_EMAIL,
    title: 'Synthetic engineer',
  },
  MANUFACTURING_ENGINEER: {
    personId: '0190f000-0000-7000-8000-000000000022',
    identityId: '0190f000-0000-7000-8000-000000000042',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000052',
    displayName: 'Manny Manufacturing',
    email: 'manny.manufacturing@synthetic.invalid',
    title: 'Synthetic manufacturing engineer',
  },
  QUALITY_ENGINEER: {
    personId: '0190f000-0000-7000-8000-000000000023',
    identityId: '0190f000-0000-7000-8000-000000000043',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000053',
    displayName: 'Quinn Quality',
    email: 'quinn.quality@synthetic.invalid',
    title: 'Synthetic quality engineer',
  },
  TECHNICIAN_OPERATOR: {
    personId: '0190f000-0000-7000-8000-000000000024',
    identityId: '0190f000-0000-7000-8000-000000000044',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000054',
    displayName: 'Tess Technician',
    email: 'tess.technician@synthetic.invalid',
    title: 'Synthetic technician',
  },
  FUNCTIONAL_MANAGER: {
    personId: '0190f000-0000-7000-8000-000000000025',
    identityId: '0190f000-0000-7000-8000-000000000045',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000055',
    displayName: 'Frank Functional',
    email: 'frank.functional@synthetic.invalid',
    title: 'Synthetic functional manager',
  },
  PROGRAM_PROJECT_MANAGER: {
    personId: '0190f000-0000-7000-8000-000000000026',
    identityId: '0190f000-0000-7000-8000-000000000046',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000056',
    displayName: 'Pat Program',
    email: 'pat.program@synthetic.invalid',
    title: 'Synthetic program manager',
  },
  DOCUMENT_CONTROLLER_ADMIN: {
    personId: SYNTHETIC_ADMIN_PERSON_ID,
    identityId: SYNTHETIC_ADMIN_IDENTITY_ID,
    roleAssignmentId: SYNTHETIC_ADMIN_ROLE_ASSIGNMENT_ID,
    displayName: 'Alex Admin',
    email: SYNTHETIC_ADMIN_EMAIL,
    title: 'Synthetic directory administrator',
  },
  EXECUTIVE: {
    personId: '0190f000-0000-7000-8000-000000000027',
    identityId: '0190f000-0000-7000-8000-000000000047',
    roleAssignmentId: '0190f000-0000-7000-8000-000000000057',
    displayName: 'Evan Executive',
    email: 'evan.executive@synthetic.invalid',
    title: 'Synthetic executive user',
  },
} as const satisfies Record<(typeof INITIAL_ROLE_DEFINITIONS)[number]['key'], SyntheticRolePerson>;
