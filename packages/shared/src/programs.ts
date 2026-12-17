// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { DirectoryRecordStatusSchema } from './directory';

export const ProgramSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(500),
  status: DirectoryRecordStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Program = z.infer<typeof ProgramSchema>;

export const ProjectSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  programId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(500),
  status: DirectoryRecordStatusSchema,
  leadPersonId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ProgramWithProjectsSchema = ProgramSchema.extend({
  projects: z.array(ProjectSchema),
});
export type ProgramWithProjects = z.infer<typeof ProgramWithProjectsSchema>;

export const ProgramPortfolioSchema = z.object({
  programs: z.array(ProgramWithProjectsSchema),
});
export type ProgramPortfolio = z.infer<typeof ProgramPortfolioSchema>;

/**
 * BUILD-01 deliberately admits only classifications whose meaning ForgeOps can
 * prove in this synthetic environment. Customer-specific or export-controlled
 * classifications remain UNKNOWN until a governed source supplies them.
 */
export const ProjectGovernanceClassificationSchema = z.enum(['SYNTHETIC', 'UNKNOWN']);
export type ProjectGovernanceClassification = z.infer<typeof ProjectGovernanceClassificationSchema>;

const ExplicitReferenceSchema = z.string().trim().min(1).max(200).nullable();

export const ProgramCreateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(500),
  })
  .strict();
export type ProgramCreateRequest = z.infer<typeof ProgramCreateRequestSchema>;

export const ProjectCreateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(500),
    leadPersonId: z.uuid().nullable(),
    customerReference: ExplicitReferenceSchema,
    contractReference: ExplicitReferenceSchema,
    governanceClassification: ProjectGovernanceClassificationSchema,
  })
  .strict();
export type ProjectCreateRequest = z.infer<typeof ProjectCreateRequestSchema>;

/**
 * A project membership scopes an existing organization role. It is not a new
 * role definition and must never be interpreted as an organization-wide grant.
 */
export const ProjectMembershipCreateRequestSchema = z
  .object({
    personId: z.uuid(),
    roleId: z.uuid(),
  })
  .strict();
export type ProjectMembershipCreateRequest = z.infer<typeof ProjectMembershipCreateRequestSchema>;

export const ProjectMembershipSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  personId: z.uuid(),
  roleId: z.uuid(),
  assignedByPersonId: z.uuid(),
  assignedAt: z.iso.datetime(),
});
export type ProjectMembership = z.infer<typeof ProjectMembershipSchema>;

export const ProjectSetupSchema = ProjectSchema.extend({
  customerReference: ExplicitReferenceSchema,
  contractReference: ExplicitReferenceSchema,
  governanceClassification: ProjectGovernanceClassificationSchema,
  memberships: z.array(ProjectMembershipSchema),
});
export type ProjectSetup = z.infer<typeof ProjectSetupSchema>;

export const ProgramSetupPortfolioSchema = z.object({
  programs: z.array(
    ProgramSchema.extend({
      projects: z.array(ProjectSetupSchema),
    }),
  ),
});
export type ProgramSetupPortfolio = z.infer<typeof ProgramSetupPortfolioSchema>;

export const ProgramMutationIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(200)
  .regex(/^[A-Za-z0-9_.:-]+$/);

export const SYNTHETIC_PROGRAM_ID = '0190f000-0000-7000-8000-000000000080';
export const SYNTHETIC_PROJECT_ID = '0190f000-0000-7000-8000-000000000090';
