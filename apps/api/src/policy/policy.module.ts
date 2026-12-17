// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { MarkingPolicyAdapter } from './marking-policy.adapter';
import { DEFAULT_POLICY_ENGINE, POLICY_ENGINE, PolicyService } from './policy.service';
import { PolicyGuard } from './policy.guard';

@Module({
  providers: [
    {
      provide: POLICY_ENGINE,
      useValue: DEFAULT_POLICY_ENGINE,
    },
    PolicyService,
    MarkingPolicyAdapter,
    {
      provide: APP_GUARD,
      useClass: PolicyGuard,
    },
  ],
  exports: [PolicyService, MarkingPolicyAdapter],
})
export class PolicyModule {}
