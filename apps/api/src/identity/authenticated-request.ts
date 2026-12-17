// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Request } from 'express';

export interface AuthenticatedRequest extends Request {
  principal?: AuthenticatedPrincipal;
}
