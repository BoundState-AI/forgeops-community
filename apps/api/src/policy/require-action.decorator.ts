// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SetMetadata } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';

export const REQUIRED_ACTION_METADATA = 'forgeops:required-action';

export const RequireAction = (action: PolicyAction) =>
  SetMetadata(REQUIRED_ACTION_METADATA, action);
