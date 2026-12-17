// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BuildInitiationDraftSchema } from '@forgeops/shared';

import {
  invalidBuildInitiationSelector,
  proxyBuildInitiationRelease,
} from '../../build-initiations-proxy';

type Context = { params: Promise<{ buildInitiationId: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { buildInitiationId } = await context.params;
  const parsed = BuildInitiationDraftSchema.shape.id.safeParse(buildInitiationId);
  if (!parsed.success) return invalidBuildInitiationSelector('Build initiation must be a UUID.');
  return proxyBuildInitiationRelease(request, parsed.data);
}
