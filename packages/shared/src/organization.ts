// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const OrganizationStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type OrganizationStatus = z.infer<typeof OrganizationStatusSchema>;

export const OrganizationSchema = z.object({
  id: z.uuid(),
  legalName: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(100),
  status: OrganizationStatusSchema,
  timezone: z.string().trim().min(1).max(100),
  dataRetentionPolicy: z.record(z.string(), z.json()),
  securityConfiguration: z.record(z.string(), z.json()),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type Organization = z.infer<typeof OrganizationSchema>;

export const SYNTHETIC_ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
