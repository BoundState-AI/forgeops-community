// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { hashPassword, verifyPassword } from './password-hasher';

describe('credentials password hashing', () => {
  it('hashes with a supplied salt and verifies only the correct password', async () => {
    const encoded = await hashPassword(
      'synthetic-only-change-me',
      Buffer.from('0123456789abcdef', 'utf8'),
    );

    expect(encoded).toMatch(/^scrypt\$16384\$8\$1\$/);
    await expect(verifyPassword('synthetic-only-change-me', encoded)).resolves.toBe(true);
    await expect(verifyPassword('incorrect-password-value', encoded)).resolves.toBe(false);
  });

  it('rejects malformed or unsupported hashes without throwing', async () => {
    await expect(verifyPassword('synthetic-only-change-me', 'not-a-hash')).resolves.toBe(false);
    await expect(
      verifyPassword(
        'synthetic-only-change-me',
        'scrypt$1$8$1$MDEyMzQ1Njc4OWFiY2RlZg$not-valid-key-material',
      ),
    ).resolves.toBe(false);
  });

  it('creates a verifiable hash with a random salt', async () => {
    const encoded = await hashPassword('synthetic-only-change-me');

    await expect(verifyPassword('synthetic-only-change-me', encoded)).resolves.toBe(true);
  });

  it('rejects every tampered encoding parameter of an otherwise valid hash', async () => {
    const password = 'synthetic-only-change-me';
    const encoded = await hashPassword(password, Buffer.from('0123456789abcdef', 'utf8'));
    const [algorithm, cost, blockSize, parallelization, salt, hash] = encoded.split('$') as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const reassemble = (parts: string[]): string => parts.join('$');

    const tampered = [
      reassemble(['bcrypt', cost, blockSize, parallelization, salt, hash]),
      reassemble([algorithm, '8192', blockSize, parallelization, salt, hash]),
      reassemble([algorithm, cost, '16', parallelization, salt, hash]),
      reassemble([algorithm, cost, blockSize, '2', salt, hash]),
      reassemble([algorithm, cost, blockSize, parallelization, `x${salt}`, hash]),
      reassemble([algorithm, cost, blockSize, parallelization, `${salt}x`, hash]),
      reassemble([algorithm, cost, blockSize, parallelization, salt.slice(1), hash]),
      reassemble([algorithm, cost, blockSize, parallelization, salt, `x${hash}`]),
      reassemble([algorithm, cost, blockSize, parallelization, salt, `${hash}x`]),
      reassemble([algorithm, cost, blockSize, parallelization, salt, hash.slice(1)]),
      reassemble([algorithm, cost, blockSize, parallelization, '', hash]),
      reassemble([algorithm, cost, blockSize, parallelization, salt, '']),
    ];

    for (const candidate of tampered) {
      await expect(verifyPassword(password, candidate)).resolves.toBe(false);
    }
  });

  it('rejects non-canonical base64url encodings that Node would otherwise decode', async () => {
    const password = 'synthetic-only-change-me';
    const encoded = await hashPassword(password, Buffer.from('0123456789abcdef', 'utf8'));
    const [algorithm, cost, blockSize, parallelization, salt, hash] = encoded.split('$') as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const emptySaltEncoding = await hashPassword(password, Buffer.alloc(0));
    const emptySaltHash = emptySaltEncoding.split('$')[5];
    if (emptySaltHash === undefined) {
      throw new Error('The empty-salt password fixture must include a derived hash.');
    }

    const reassemble = (saltValue: string, hashValue: string): string =>
      [algorithm, cost, blockSize, parallelization, saltValue, hashValue].join('$');
    const nonCanonical = [
      // Node silently ignores the exclamation point and would otherwise derive
      // the correct key from the original salt/hash bytes.
      reassemble(`!${salt}`, hash),
      reassemble(`${salt}!`, hash),
      reassemble(salt, `!${hash}`),
      reassemble(salt, `${hash}!`),
      // A single base64url character and an all-invalid alphabet both decode to
      // zero bytes. Pairing them with an empty-salt hash proves validation is
      // canonical rather than merely relying on derived-key mismatch.
      reassemble('A', emptySaltHash),
      reassemble('!'.repeat(22), emptySaltHash),
      reassemble(salt, 'A'),
      reassemble(salt, '!'.repeat(86)),
    ];

    for (const candidate of nonCanonical) {
      await expect(verifyPassword(password, candidate)).resolves.toBe(false);
    }
  });
});
