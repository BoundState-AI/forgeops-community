// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import {
  RoleAssignmentRequestSchema,
  type AuthenticatedPrincipal,
  type DirectorySnapshot,
  type RoleAssignment,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { DirectoryService } from './directory.service';

type DirectoryOperations = Pick<DirectoryService, 'assignRole' | 'snapshot'>;

@Controller('directory')
export class DirectoryController {
  constructor(
    @Inject(DirectoryService)
    private readonly directory: DirectoryOperations,
  ) {}

  @Get()
  @RequireAction('directory.snapshot.read')
  snapshot(@CurrentPrincipal() principal: AuthenticatedPrincipal): Promise<DirectorySnapshot> {
    return this.directory.snapshot(principal);
  }

  @Post('role-assignments')
  @RequireAction('directory.role_assignment.assign')
  assignRole(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RoleAssignment> {
    return this.directory.assignRole(principal, parseRequest(RoleAssignmentRequestSchema, body));
  }
}
