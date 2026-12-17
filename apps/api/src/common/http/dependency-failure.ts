// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForgeOpsError } from './forgeops-error';

const DEFAULT_UNAVAILABLE_MESSAGE = 'A required dependency is temporarily unavailable.';

const PRISMA_CONNECTIVITY_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1003',
  'P1008',
  'P1009',
  'P1010',
  'P1011',
  'P1017',
]);

function readErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = Reflect.get(error, 'code');
  return typeof code === 'string' ? code : null;
}

function readErrorName(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const name = Reflect.get(error, 'name');
  return typeof name === 'string' ? name : null;
}

export function isDependencyUnavailable(error: unknown): boolean {
  const code = readErrorCode(error);
  if (code !== null && PRISMA_CONNECTIVITY_CODES.has(code)) return true;

  const name = readErrorName(error);
  if (
    name === 'PrismaClientInitializationError' ||
    name === 'PrismaClientRustPanicError' ||
    name === 'FetchError' ||
    name === 'AbortError' ||
    name === 'TimeoutError'
  ) {
    return true;
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return (
      message.includes('econnrefused') ||
      message.includes('econnreset') ||
      message.includes('etimedout') ||
      message.includes('socket hang up') ||
      message.includes('connect econnrefused')
    );
  }

  return false;
}

export function toServiceUnavailableError(
  error: unknown,
  message: string = DEFAULT_UNAVAILABLE_MESSAGE,
): ForgeOpsError | null {
  if (!isDependencyUnavailable(error)) return null;
  return new ForgeOpsError('SERVICE_UNAVAILABLE', message);
}

export function rethrowAsServiceUnavailable(
  error: unknown,
  message: string = DEFAULT_UNAVAILABLE_MESSAGE,
): never {
  const mapped = toServiceUnavailableError(error, message);
  if (mapped) throw mapped;
  throw error;
}
