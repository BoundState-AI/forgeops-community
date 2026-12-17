// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { SearchQuerySchema, type AuthenticatedPrincipal, type SearchPage } from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { SearchService } from './search.service';

type SearchOperations = Pick<SearchService, 'query'>;

@Controller('search')
export class SearchController {
  constructor(
    @Inject(SearchService)
    private readonly search: SearchOperations,
  ) {}

  @Get()
  @RequireAction('search.read')
  query(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<SearchPage> {
    return this.search.query(principal, parseRequest(SearchQuerySchema, query ?? {}));
  }
}
