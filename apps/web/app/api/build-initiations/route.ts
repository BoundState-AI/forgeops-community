// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { proxyBuildInitiation } from './build-initiations-proxy';

export async function GET(request: Request): Promise<Response> {
  return proxyBuildInitiation(request, '/build-initiations', { method: 'GET' });
}

export async function POST(request: Request): Promise<Response> {
  return proxyBuildInitiation(request, '/build-initiations', {
    method: 'POST',
    jsonBody: true,
    forwardIdempotency: true,
  });
}
