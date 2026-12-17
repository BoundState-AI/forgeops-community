// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export const DATABASE_HEALTH = Symbol('DATABASE_HEALTH');

export interface DatabaseHealthPort {
  ping(): Promise<void>;
}
