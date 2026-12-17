// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import {
  RelationshipCreateRequestSchema,
  RelationshipRetireRequestSchema,
  type AuthenticatedPrincipal,
  type Relationship,
  type RelationshipListItem,
  type RelationshipStateEvent,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { RelationshipsService } from './relationships.service';

@Controller('relationships')
export class RelationshipsController {
  constructor(@Inject(RelationshipsService) private readonly rels: RelationshipsService) {}

  @Post()
  @RequireAction('relationship.create')
  async create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<Relationship> {
    const req = parseRequest(RelationshipCreateRequestSchema, body);
    return this.rels.create(principal, req);
  }

  @Get()
  @RequireAction('relationship.read')
  async list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<RelationshipListItem[]> {
    return this.rels.list(principal);
  }

  @Post(':id/retire')
  @RequireAction('relationship.retire')
  async retire(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<RelationshipStateEvent> {
    const req = parseRequest(RelationshipRetireRequestSchema, body);
    return this.rels.retire(principal, id, req);
  }
}
