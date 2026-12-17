// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BuildInitiationDraftSchema, BuildInitiationStepSchema } from '@forgeops/shared';

import {
  invalidBuildInitiationSelector,
  proxyBuildInitiation,
} from '../../../build-initiations-proxy';

type Context = { params: Promise<{ buildInitiationId: string; step: string }> };

export async function PUT(request: Request, context: Context): Promise<Response> {
  const params = await context.params;
  const id = BuildInitiationDraftSchema.shape.id.safeParse(params.buildInitiationId);
  const step = BuildInitiationStepSchema.safeParse(params.step);
  if (!id.success || !step.success) {
    return invalidBuildInitiationSelector('Build initiation step selector is invalid.');
  }
  return proxyBuildInitiation(
    request,
    `/build-initiations/${encodeURIComponent(id.data.toLowerCase())}/steps/${encodeURIComponent(step.data)}`,
    { method: 'PUT', jsonBody: true, forwardIdempotency: true },
  );
}
