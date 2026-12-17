// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaSearchStore } from './prisma-search.store';
import { runSearchBenchmark, type SearchBenchmarkRunInput } from './search-benchmark.harness';

export interface LiveSearchBenchmarkInput extends Omit<
  SearchBenchmarkRunInput,
  'store' | 'organizationId' | 'corpusWorkItems' | 'livePath'
> {
  prisma: PrismaService;
}

export async function measureLiveSearchPath(input: LiveSearchBenchmarkInput) {
  const corpusWorkItems = await countActiveWorkItems(input.prisma);
  return runSearchBenchmark({
    ...input,
    store: new PrismaSearchStore(input.prisma),
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    corpusWorkItems,
    livePath: true,
  });
}

export async function countActiveWorkItems(prisma: PrismaService): Promise<number> {
  return prisma.workItem.count({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      state: { notIn: ['CLOSED', 'CANCELLED'] },
    },
  });
}
