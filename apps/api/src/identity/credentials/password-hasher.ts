// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as unknown as (
  password: string,
  salt: Buffer,
  length: number,
  options: {
    N: number;
    r: number;
    p: number;
    maxmem: number;
  },
) => Promise<Buffer>;

function passwordHashParameters() {
  return {
    algorithm: 'scrypt',
    cost: 16_384,
    blockSize: 8,
    parallelization: 1,
    keyLength: 64,
    maxMemory: 32 * 1024 * 1024,
  };
}

function isEncodedSalt(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}

function isEncodedHash(value: string): boolean {
  return /^[A-Za-z0-9_-]{86}$/.test(value);
}

async function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  const parameters = passwordHashParameters();

  return scryptAsync(password, salt, parameters.keyLength, {
    N: parameters.cost,
    r: parameters.blockSize,
    p: parameters.parallelization,
    maxmem: parameters.maxMemory,
  }) as Promise<Buffer>;
}

export async function hashPassword(
  password: string,
  salt: Buffer = randomBytes(16),
): Promise<string> {
  const parameters = passwordHashParameters();
  const derivedKey = await deriveKey(password, salt);

  return [
    parameters.algorithm,
    parameters.cost,
    parameters.blockSize,
    parameters.parallelization,
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const parameters = passwordHashParameters();
  const [encodedAlgorithm, encodedCost, encodedBlockSize, encodedParallelization, salt, hash] =
    encodedHash.split('$');

  if (
    encodedAlgorithm !== parameters.algorithm ||
    Number(encodedCost) !== parameters.cost ||
    Number(encodedBlockSize) !== parameters.blockSize ||
    Number(encodedParallelization) !== parameters.parallelization ||
    !salt ||
    !hash ||
    !isEncodedSalt(salt) ||
    !isEncodedHash(hash)
  ) {
    return false;
  }

  const expected = Buffer.from(hash, 'base64url');
  const actual = await deriveKey(password, Buffer.from(salt, 'base64url'));

  return timingSafeEqual(expected, actual);
}
