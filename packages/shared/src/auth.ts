// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { RoleKeySchema } from './directory';

export const AuthProviderKindSchema = z.enum(['CREDENTIALS', 'ENTRA_OIDC']);
export type AuthProviderKind = z.infer<typeof AuthProviderKindSchema>;

export const CredentialsLoginRequestSchema = z
  .object({
    email: z
      .email()
      .max(320)
      .transform((value) => value.trim().toLowerCase()),
    password: z.string().min(12).max(128),
  })
  .strict();
export type CredentialsLoginRequest = z.infer<typeof CredentialsLoginRequestSchema>;

export const OidcCallbackQuerySchema = z
  .object({
    code: z.string().trim().min(1).max(4096),
    state: z.string().trim().min(32).max(512),
    session_state: z.string().trim().min(1).max(512).optional(),
  })
  .strict();
export type OidcCallbackQuery = z.infer<typeof OidcCallbackQuerySchema>;

export const AuthenticatedPrincipalSchema = z.object({
  organizationId: z.uuid(),
  personId: z.uuid(),
  sessionId: z.uuid(),
  displayName: z.string().trim().min(1).max(200),
  email: z.email().max(320),
  roleKeys: z.array(RoleKeySchema),
  expiresAt: z.iso.datetime(),
});
export type AuthenticatedPrincipal = z.infer<typeof AuthenticatedPrincipalSchema>;
