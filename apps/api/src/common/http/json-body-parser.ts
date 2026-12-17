// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { NestExpressApplication } from '@nestjs/platform-express';

export const API_JSON_BODY_LIMIT_BYTES = 1024 * 1024;

/** Registers only the JSON parser with one binary-megabyte request ceiling. */
export function configureJsonBodyParser(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: API_JSON_BODY_LIMIT_BYTES });
}
