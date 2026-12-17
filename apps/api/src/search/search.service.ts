// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { type AuthenticatedPrincipal, type SearchPage, type SearchQuery } from '@forgeops/shared';

import { PolicyService } from '../policy/policy.service';
import { SEARCH_STORE, type SearchStore } from './search.store';

@Injectable()
export class SearchService {
  constructor(
    @Inject(SEARCH_STORE)
    private readonly store: SearchStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async query(principal: AuthenticatedPrincipal, query: SearchQuery): Promise<SearchPage> {
    this.policy.authorize({
      principal,
      action: 'search.read',
      resource: { organizationId: principal.organizationId },
    });

    return this.store.query(principal.organizationId, query);
  }
}
